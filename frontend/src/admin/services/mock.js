/*
 * Datos de prueba en memoria. Se usan para todo lo que tu backend aún no expone
 * (ver los flags LIVE de api.js). Mantiene exactamente la misma forma de datos
 * que devuelve api.js, así que el resto del panel no nota la diferencia.
 */

const latency = (value, ms = 150) =>
  new Promise((resolve) => setTimeout(() => resolve(value), ms));

let nextId = 100;

/* ---------- Datos de prueba ---------- */
const db = {
  driverPct: 20,
  types: [
    { id: 1, name: 'Pasaje Escolar', price: 500, active: true, order: 1 },
    { id: 2, name: 'Pasaje Adulto', price: 1500, active: true, order: 2 },
    { id: 3, name: 'Adulto Mayor', price: 1000, active: true, order: 3 },
  ],
  drivers: ['Juan Pérez', 'María Soto', 'Luis Rojas', 'Ana Vera', 'Pedro Díaz', 'Sofía Mella'].map(
    (name, i) => ({
      id: i + 1, name, rut: '', email: '', account: '',
      // El último no tiene datos bancarios (queda pendiente en la nómina)
      bank: i < 5 ? 'bancoestado' : '', accountType: i < 5 ? 'vista' : '', accountNumber: i < 5 ? String(10000000 + i) : '',
      active: i !== 4, removed: false,
    })
  ),
  buses: ['BXRT 11', 'BXRT 12', 'BXRT 13', 'BXRT 14', 'BXRT 15', 'BXRT 16'].map((plate, i) => ({
    id: i + 1,
    plate,
    name: `Bus ${plate}`,
    externalId: plate.replace(/\s/g, ''),
    driverId: i + 1,
    active: i !== 4,
  })),
  tickets: [],
};

(function seedTickets() {
  let seed = 11;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const now = Date.now();
  const list = [];
  for (const bus of db.buses) {
    for (let day = 0; day < 30; day++) {
      if (!bus.active && day < 3) continue;
      const count = 45 + Math.floor(rnd() * 35);
      for (let i = 0; i < count; i++) {
        const p = rnd();
        const hour = p < 0.3 ? 6.5 + rnd() * 2.5 : p < 0.6 ? 16.5 + rnd() * 2.5 : 7 + rnd() * 14;
        const d = new Date(now);
        d.setDate(d.getDate() - day);
        d.setHours(Math.floor(hour), Math.floor((hour % 1) * 60), 0, 0);
        if (d.getTime() > now) continue;
        const q = rnd();
        const type = db.types[q < 0.6 ? 0 : q < 0.85 ? 1 : 2];
        const driverAmount = Math.round((type.price * db.driverPct) / 100);
        list.push({
          ts: d.getTime(),
          busId: bus.id,
          driverId: bus.driverId,
          typeId: type.id,
          amount: type.price,
          driverAmount,
          companyAmount: type.price - driverAmount,
        });
      }
    }
  }
  db.tickets = list.sort((a, b) => a.ts - b.ts).map((t, i) => ({ id: 823301 + i * 7, ...t }));
})();

/* ---------- Lecturas ---------- */
export const getTypes = () => latency(structuredClone(db.types)); //            GET /tipos-pasaje
export const getDrivers = () => latency(structuredClone(db.drivers)); //        GET /choferes
export const getBuses = () => latency(structuredClone(db.buses)); //            GET /buses
export const getDriverPct = () => latency(db.driverPct); //                     GET /reparto

/** GET /boletos?desde=&hasta=&chofer=&bus=  (filtra en el servidor si el volumen es grande) */
export function getTickets({ from, to, driverId, busId }) {
  const list = db.tickets.filter(
    (t) =>
      t.ts >= from &&
      t.ts <= to &&
      (!driverId || t.driverId === Number(driverId)) &&
      (!busId || t.busId === Number(busId))
  );
  return latency(list);
}

/* ---------- Escrituras ---------- */
/** POST /tipos-pasaje: queda activo y al final. */
export function createType({ name, price }) {
  const type = { id: nextId++, name, price, active: true, order: Math.max(0, ...db.types.map((t) => t.order)) + 1 };
  db.types.push(type);
  return latency(structuredClone(type));
}

/** PUT /tipos-pasaje/:id: solo cambia los campos que vengan definidos. */
export function updateType(id, { name, price, active }) {
  const type = db.types.find((t) => t.id === id);
  for (const [key, value] of Object.entries({ name, price, active })) if (value !== undefined) type[key] = value;
  return latency(structuredClone(type));
}

/** PUT /tipos-pasaje/orden: recibe todos los IDs en el orden nuevo y devuelve la lista ordenada. */
export function reorderTypes(ids) {
  ids.forEach((id, i) => {
    db.types.find((t) => t.id === id).order = i + 1;
  });
  db.types.sort((a, b) => a.order - b.order);
  return latency(structuredClone(db.types));
}

/** PUT /reparto: porcentaje que recibe el chofer (el resto va a la empresa). */
export function saveDriverPct(pct) {
  db.driverPct = pct;
  return latency(pct);
}

/** POST /choferes */
export function createDriver({ name, rut, email, account, bank, accountType, accountNumber }) {
  const driver = { id: nextId++, name, rut, email, account: account || '', bank, accountType, accountNumber, active: true, removed: false };
  db.drivers.push(driver);
  return latency(structuredClone(driver));
}

/** PUT /choferes/:id: solo cambia los campos que vengan definidos; removed:false reactiva (y deja activo). */
export function updateDriver(id, { name, rut, email, account, bank, accountType, accountNumber, active, removed }) {
  const driver = db.drivers.find((d) => d.id === id);
  const reactivating = driver.removed && removed === false;
  const patch = { name, rut, email, account, bank, accountType, accountNumber, active };
  for (const [key, value] of Object.entries(patch)) if (value !== undefined) driver[key] = value;
  if (reactivating) {
    driver.removed = false;
    driver.active = active ?? true;
  }
  return latency(structuredClone(driver));
}

/** DELETE /choferes/:id: baja lógica y desvincula al chofer de sus buses. */
export function removeDriver(id) {
  const driver = db.drivers.find((d) => d.id === id);
  driver.removed = true;
  driver.active = false;
  let unlinked = 0;
  for (const bus of db.buses) {
    if (bus.driverId === id) {
      bus.driverId = null;
      unlinked += 1;
    }
  }
  return latency({ driver: structuredClone(driver), unlinked });
}

/** POST /buses */
export function createBus({ plate, name, externalId }) {
  const bus = { id: nextId++, plate, name, externalId, driverId: null, active: true };
  db.buses.push(bus);
  return latency(structuredClone(bus));
}

/** PUT /buses/:id: solo cambia los campos que vengan definidos. */
export function updateBus(id, { plate, name, externalId, active }) {
  const bus = db.buses.find((b) => b.id === id);
  const patch = { plate, name, externalId, active };
  for (const [key, value] of Object.entries(patch)) if (value !== undefined) bus[key] = value;
  return latency(structuredClone(bus));
}

/** DELETE /buses/:id: baja lógica; el bus queda sin chofer. */
export function removeBus(id) {
  const bus = db.buses.find((b) => b.id === id);
  bus.driverId = null;
  return updateBus(id, { active: false });
}

/** PUT /buses/:id/chofer: reemplaza al chofer anterior y deja activo al nuevo. */
export function assignDriver(busId, driverId) {
  const bus = db.buses.find((b) => b.id === busId);
  const driver = db.drivers.find((d) => d.id === driverId);
  bus.driverId = driverId;
  driver.active = true;
  return latency({ bus: structuredClone(bus), driver: structuredClone(driver) });
}

/** DELETE /buses/:id/chofer */
export function unassignDriver(busId) {
  const bus = db.buses.find((b) => b.id === busId);
  bus.driverId = null;
  return latency(structuredClone(bus));
}
/* ---------- Liquidaciones (nómina de pagos a choferes) ----------
   Versión simple del backend: liquida la parte del chofer de los boletos hasta la fecha de corte que no estén
   en otra liquidación (no simula reembolsos). Los choferes sin datos bancarios quedan pendientes. */
const BANKS = {
  bancoestado: 'BancoEstado', 'banco-de-chile': 'Banco de Chile', santander: 'Banco Santander', bci: 'Banco BCI',
  'mercado-pago': 'Mercado Pago', tenpo: 'Tenpo',
};
const ACCOUNT_TYPES = { corriente: 'Cuenta corriente', vista: 'Cuenta vista / Cuenta RUT', ahorro: 'Cuenta de ahorro' };
export const getBanks = () => latency({ banks: { ...BANKS }, accountTypes: { ...ACCOUNT_TYPES } }); // GET /bancos

db.payouts = [];
const liquidated = new Set(); // ids de boletos en liquidaciones no anuladas

function computePayout(to) {
  const byDriver = new Map();
  for (const t of db.tickets) {
    if (t.ts > to || !t.driverId || liquidated.has(t.id)) continue;
    if (!byDriver.has(t.driverId)) byDriver.set(t.driverId, []);
    byDriver.get(t.driverId).push(t);
  }
  const items = [];
  const pending = [];
  for (const [driverId, tickets] of byDriver) {
    const d = db.drivers.find((x) => x.id === driverId);
    const amount = tickets.reduce((s, t) => s + t.driverAmount, 0);
    if (!d.bank || !d.accountType || !d.accountNumber) {
      pending.push({ driverId, name: d.name, amount, reason: 'Faltan sus datos bancarios' });
      continue;
    }
    items.push({
      driverId, name: d.name, rut: d.rut, email: d.email, bank: d.bank, accountType: d.accountType,
      accountNumber: d.accountNumber, tickets: tickets.length, sold: tickets.reduce((s, t) => s + t.amount, 0),
      earned: amount, adjustments: 0, amount, ticketIds: tickets.map((t) => t.id),
    });
  }
  const total = items.reduce((s, i) => s + i.amount, 0);
  return { id: null, to, status: 'vista previa', total, tickets: items.reduce((s, i) => s + i.tickets, 0), createdAt: null, paidAt: null, items, pending };
}

export const previewPayout = (to) => latency(structuredClone(computePayout(to)));
export function createPayout(to) {
  const payout = computePayout(to);
  if (payout.items.length === 0) return Promise.reject(Object.assign(new Error('No hay boletos pendientes de pago hasta esa fecha'), { fromServer: true }));
  payout.items.forEach((i) => i.ticketIds.forEach((id) => liquidated.add(id)));
  Object.assign(payout, { id: nextId++, status: 'generada', createdAt: Date.now() });
  db.payouts.unshift(payout);
  return latency(structuredClone(payout));
}
export const getPayouts = () => latency(db.payouts.map(({ items, pending, ...p }) => structuredClone(p)));
export const getPayout = (id) => latency(structuredClone(db.payouts.find((p) => p.id === id)));
export function markPayoutPaid(id) {
  const p = db.payouts.find((x) => x.id === id);
  Object.assign(p, { status: 'pagada', paidAt: Date.now() });
  return latency(structuredClone(p));
}
export function cancelPayout(id) {
  const p = db.payouts.find((x) => x.id === id);
  p.status = 'anulada';
  p.items.forEach((i) => i.ticketIds.forEach((t) => liquidated.delete(t)));
  return latency(structuredClone(p));
}
