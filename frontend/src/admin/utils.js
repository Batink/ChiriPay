export const pad = (n) => String(n).padStart(2, '0');
export const money = (n) => '$' + Math.round(n).toLocaleString('es-CL');
export const num = (n) => Math.round(n).toLocaleString('es-CL');

export const fmtDate = (ts) => {
  const d = new Date(ts);
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}`;
};
export const fmtTime = (ts) => {
  const d = new Date(ts);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

export const sumBy = (list, key) => list.reduce((acc, item) => acc + item[key], 0);

export const RANGES = [
  { id: '0', label: 'Hoy' },
  { id: '7', label: '7 días' },
  { id: '30', label: '30 días' },
  { id: 'c', label: 'Personalizado' },
];

/** Devuelve [inicio, fin] en milisegundos según el rango elegido. */
export function getSpan({ range, from, to }) {
  const end = Date.now();
  const start = new Date();
  start.setHours(0, 0, 0, 0);
  if (range === 'c') {
    return [
      from ? new Date(`${from}T00:00`).getTime() : start.getTime(),
      to ? new Date(`${to}T23:59:59`).getTime() : end,
    ];
  }
  start.setDate(start.getDate() - (range === '0' ? 0 : Number(range) - 1));
  return [start.getTime(), end];
}

export function rangeLabel({ range }, [start, end]) {
  if (range === '0') return 'Hoy';
  if (range === '7' || range === '30') return `Últimos ${range} días`;
  return `${fmtDate(start)} al ${fmtDate(end)}`;
}

const cell = (v) => `"${String(v).replace(/"/g, '""')}"`;

/** CSV con las columnas pedidas en HU-15. El BOM inicial hace que Excel respete las tildes. */
export function ticketsToCsv(tickets, drivers, types) {
  const driverName = new Map(drivers.map((d) => [d.id, d.name]));
  const typeName = new Map(types.map((t) => [t.id, t.name]));
  const header = ['fecha', 'hora', 'conductor', 'tipo de pasaje', 'monto total', 'monto conductor', 'monto empresa'];
  const lines = tickets.map((t) =>
    [
      fmtDate(t.ts),
      fmtTime(t.ts),
      cell(driverName.get(t.driverId) ?? 'Sin atribuir'),
      cell(typeName.get(t.typeId) ?? ''),
      t.amount,
      t.driverAmount,
      t.companyAmount,
    ].join(',')
  );
  return '\ufeff' + [header.join(','), ...lines].join('\n');
}

/* ---------- Nómina de pagos a choferes ----------
   Plantilla genérica (todavía no está atada a un banco en particular): una fila por chofer.
   Separador ";" porque es el que Excel usa con la configuración regional de Chile. El monto va en pesos
   enteros, sin puntos. Si una celda empieza con = + - @ se antepone un apóstrofo, para que Excel no la
   ejecute como fórmula. Ojo: si se abre y se guarda en Excel, los números de cuenta con ceros a la
   izquierda pueden perderlos; para el banco conviene subir el archivo tal como se descargó. */
/** Código corto de una liquidación (ej: "L-3F2A9C"): va en el nombre del archivo, en la glosa de cada pago y en la
    lista del panel, para reconocer en la cartola del banco si un mismo archivo se pagó dos veces. */
export const payoutCode = (id) => (id == null ? '' : `L-${String(id).slice(-6).toUpperCase()}`);

/** Nombre del archivo de la nómina: nomina_choferes_L-3F2A9C_2026-11-29.csv */
export function payoutFileName(payout) {
  const day = new Date(payout.to);
  const date = `${day.getFullYear()}-${pad(day.getMonth() + 1)}-${pad(day.getDate())}`;
  return `nomina_choferes_${payoutCode(payout.id)}_${date}.csv`;
}

export const PAYOUT_CSV_HEADER = ['RUT', 'Nombre', 'Banco', 'Tipo de cuenta', 'Número de cuenta', 'Monto', 'Correo', 'Glosa'];

const safeCell = (v) => {
  const text = String(v ?? '');
  return cell(/^[=+\-@\t\r]/.test(text) ? `'${text}` : text);
};

export function payoutToCsv(payout, banks = {}, accountTypes = {}) {
  const gloss = `Pago ChiriPay ${payoutCode(payout.id)} hasta ${fmtDate(payout.to)}`;
  const lines = (payout.items ?? []).map((i) =>
    [
      safeCell(i.rut),
      safeCell(i.name),
      safeCell(banks[i.bank] ?? i.bank),
      safeCell(accountTypes[i.accountType] ?? i.accountType),
      safeCell(i.accountNumber),
      Math.round(i.amount),
      safeCell(i.email),
      safeCell(gloss),
    ].join(';')
  );
  return '﻿' + [PAYOUT_CSV_HEADER.join(';'), ...lines].join('\r\n');
}

export function downloadFile(filename, content, mime = 'text/csv;charset=utf-8') {
  const url = URL.createObjectURL(new Blob([content], { type: mime }));
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}