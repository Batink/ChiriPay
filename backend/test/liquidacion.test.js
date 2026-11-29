const { test, beforeEach, afterEach, mock } = require("node:test");
const assert = require("node:assert/strict");
const Pago = require("../modelos/Pago");
const Chofer = require("../modelos/Chofer");
const Liquidacion = require("../modelos/Liquidacion");
const BoletoLiquidado = require("../modelos/BoletoLiquidado");
const liquidacion = require("../controladores/liquidacion");
const { validarChofer, validarLiquidacion } = require("../util/validar");
const { respuestaFalsa, consulta, errorDuplicado } = require("./ayudas");

const BUS = "64b0000000000000000000b1";
const ANA = "64b0000000000000000000c1";
const LUIS = "64b0000000000000000000c2";
const SIN_BANCO = "64b0000000000000000000c3";
const LIQ = "64b0000000000000000000d1";

const CORTE = Date.parse("2026-10-30T23:59:59.999Z");

// Un webhook guardado en "pagos"
let n = 0;
const webhook = (id, status, fecha, choferId, monto, montoChofer) => ({
    _id: `64c0000000000000000${String(++n).padStart(5, "0")}`,
    date_created: fecha,
    busId: BUS,
    choferId,
    monto_chofer: montoChofer,
    monto_empresa: monto - montoChofer,
    data: { id, status, external_reference: `TP-${id}`, total_paid_amount: String(monto) }
});

const chofer = (id, nombre, conBanco = true) => ({
    _id: id, nombre, rut: "12345678-5", correo: `${nombre.toLowerCase()}@correo.cl`,
    ...(conBanco ? { banco: "bancoestado", tipo_cuenta: "vista", numero_cuenta: "12345678" } : {})
});

let pagos, marcas, choferes;

beforeEach(() => {
    n = 0;
    pagos = [
        webhook("A1", "processed", "2026-10-28T10:00:00Z", ANA, 1000, 200),
        webhook("A2", "processed", "2026-10-29T10:00:00Z", ANA, 500, 100),
        webhook("A3", "processed", "2026-10-31T10:00:00Z", ANA, 1000, 200),   // después del corte
        webhook("L1", "processed", "2026-10-28T11:00:00Z", LUIS, 1500, 300),
        webhook("L2", "processed", "2026-10-28T12:00:00Z", LUIS, 1500, 300),
        webhook("L2", "refunded", "2026-10-28T13:00:00Z", LUIS, 1500, 300),  // reembolsado antes de liquidar
        webhook("S1", "processed", "2026-10-28T14:00:00Z", SIN_BANCO, 1000, 200)
    ];
    marcas = [];
    choferes = [chofer(ANA, "Ana"), chofer(LUIS, "Luis"), chofer(SIN_BANCO, "Sofía", false)];

    mock.method(Pago, "find", () => consulta(pagos));
    mock.method(BoletoLiquidado, "find", () => consulta(marcas));
    mock.method(Chofer, "find", ({ _id }) => consulta(choferes.filter((c) => _id.$in.includes(c._id))));
});
afterEach(() => mock.restoreAll());

// ---------------------------------------------------------------------------
// Cálculo
// ---------------------------------------------------------------------------

test("suma la parte de cada chofer hasta la fecha de corte", async () => {
    const nomina = await liquidacion.calcular(CORTE);

    const porNombre = Object.fromEntries(nomina.items.map((i) => [i.nombre, i]));
    assert.deepEqual(Object.keys(porNombre), ["Ana", "Luis"]); // ordenados por nombre
    assert.equal(porNombre.Ana.boletos, 2);          // A3 queda fuera (después del corte)
    assert.equal(porNombre.Ana.monto_vendido, 1500);
    assert.equal(porNombre.Ana.monto_a_pagar, 300);
    assert.equal(porNombre.Luis.boletos, 1);         // L2 se reembolsó: no se paga
    assert.equal(porNombre.Luis.monto_a_pagar, 300);
    assert.equal(porNombre.Ana.banco, "bancoestado");
    assert.equal(porNombre.Ana.numero_cuenta, "12345678");

    assert.equal(nomina.total, 600);
    assert.equal(nomina.cantidad_boletos, 3);
    assert.deepEqual(nomina.marcas.map((m) => m.ordenId).sort(), ["A1", "A2", "L1"]);
    assert.ok(nomina.marcas.every((m) => m.tipo === "pago"));
});

test("el chofer sin datos bancarios queda pendiente y sus boletos no se reservan", async () => {
    const nomina = await liquidacion.calcular(CORTE);
    assert.equal(nomina.pendientes.length, 1);
    assert.equal(nomina.pendientes[0].nombre, "Sofía");
    assert.equal(nomina.pendientes[0].monto_a_pagar, 200);
    assert.match(nomina.pendientes[0].motivo, /datos bancarios/);
    assert.ok(!nomina.marcas.some((m) => m.ordenId === "S1"));
});

test("boletos de un chofer que ya no existe: pendientes con su motivo", async () => {
    choferes = choferes.filter((c) => c._id !== LUIS);
    const nomina = await liquidacion.calcular(CORTE);
    const luis = nomina.pendientes.find((p) => p.choferId === LUIS);
    assert.equal(luis.nombre, "Chofer eliminado");
    assert.match(luis.motivo, /no existe/);
    assert.ok(!nomina.marcas.some((m) => m.ordenId === "L1"));
});

test("los boletos ya liquidados no se vuelven a pagar", async () => {
    marcas = [{ ordenId: "A1", tipo: "pago", choferId: ANA, monto: 200 }];
    const nomina = await liquidacion.calcular(CORTE);
    const ana = nomina.items.find((i) => i.nombre === "Ana");
    assert.equal(ana.boletos, 1);
    assert.equal(ana.monto_a_pagar, 100);
    assert.ok(!nomina.marcas.some((m) => m.ordenId === "A1"));
});

test("un boleto pagado y reembolsado después se descuenta una sola vez", async () => {
    // A1 ya se pagó en una liquidación anterior y después se reembolsó
    pagos.push(webhook("A1", "refunded", "2026-10-30T09:00:00Z", ANA, 1000, 200));
    pagos.push(webhook("A4", "processed", "2026-10-30T10:00:00Z", ANA, 2000, 400));
    marcas = [{ ordenId: "A1", tipo: "pago", choferId: ANA, monto: 200 }];

    let nomina = await liquidacion.calcular(CORTE);
    const ana = nomina.items.find((i) => i.nombre === "Ana");
    assert.equal(ana.monto_ganado, 500);      // A2 (100) + A4 (400)
    assert.equal(ana.ajustes, -200);          // lo que se le pagó por A1
    assert.equal(ana.monto_a_pagar, 300);
    assert.ok(nomina.marcas.some((m) => m.ordenId === "A1" && m.tipo === "ajuste" && m.monto === -200));

    // Ya descontado: no se vuelve a descontar
    marcas.push({ ordenId: "A1", tipo: "ajuste", choferId: ANA, monto: -200 });
    nomina = await liquidacion.calcular(CORTE);
    assert.equal(nomina.items.find((i) => i.nombre === "Ana").ajustes, 0);
});

test("saldo cero o negativo: el chofer queda pendiente y no se reserva nada", async () => {
    pagos = [
        webhook("A1", "processed", "2026-10-28T10:00:00Z", ANA, 1000, 200),
        webhook("A1", "refunded", "2026-10-29T10:00:00Z", ANA, 1000, 200),
        webhook("A2", "processed", "2026-10-29T11:00:00Z", ANA, 500, 100)
    ];
    marcas = [{ ordenId: "A1", tipo: "pago", choferId: ANA, monto: 200 }];

    const nomina = await liquidacion.calcular(CORTE);
    assert.equal(nomina.items.length, 0);
    assert.equal(nomina.pendientes[0].monto_a_pagar, -100);
    assert.match(nomina.pendientes[0].motivo, /negativo/);
    assert.equal(nomina.marcas.length, 0);
});

// ---------------------------------------------------------------------------
// Endpoints
// ---------------------------------------------------------------------------

const llamar = async (accion, req) => {
    const res = respuestaFalsa();
    await liquidacion[accion]({ params: {}, body: {}, ...req }, res);
    return res;
};

test("vista previa: no guarda nada", async () => {
    mock.method(Liquidacion, "create", async () => { throw new Error("no debe guardar"); });
    mock.method(BoletoLiquidado, "insertMany", async () => { throw new Error("no debe reservar"); });

    const res = await llamar("vistaPrevia", { body: { hasta: new Date(CORTE).toISOString() } });
    assert.equal(res.codigo, 200);
    assert.equal(res.cuerpo.vista_previa.total, 600);
    assert.equal(res.cuerpo.vista_previa.marcas, undefined);
});

test("fecha de corte inválida o futura: 400", async () => {
    assert.equal((await llamar("vistaPrevia", { body: {} })).codigo, 400);
    assert.equal((await llamar("crear", { body: { hasta: "ayer" } })).codigo, 400);
    assert.throws(() => validarLiquidacion({ hasta: "2026-11-10T00:00:00Z" }, CORTE), /futura/);
    assert.equal(validarLiquidacion({ hasta: "2026-10-30T23:59:59.999Z" }, CORTE).hasta, CORTE);
});

test("generar: guarda la nómina y reserva sus boletos", async () => {
    let guardada, reservadas;
    mock.method(Liquidacion, "create", async (datos) => { guardada = datos; return { _id: LIQ, ...datos }; });
    mock.method(BoletoLiquidado, "insertMany", async (docs) => { reservadas = docs; });

    const res = await llamar("crear", { body: { hasta: CORTE } });

    assert.equal(res.codigo, 201);
    assert.equal(guardada.total, 600);
    assert.equal(guardada.items.length, 2);
    assert.equal(guardada.marcas, undefined);
    assert.equal(reservadas.length, 3);
    assert.ok(reservadas.every((m) => m.liquidacionId === LIQ));
});

test("generar sin nada que pagar: 400 sin guardar", async () => {
    pagos = [];
    mock.method(Liquidacion, "create", async () => { throw new Error("no debe guardar"); });
    const res = await llamar("crear", { body: { hasta: CORTE } });
    assert.equal(res.codigo, 400);
    assert.match(res.cuerpo.mensaje, /No hay boletos pendientes/);
});

test("generar a la vez que otra: 409 y se deshace todo", async () => {
    mock.method(Liquidacion, "create", async (datos) => ({ _id: LIQ, ...datos }));
    mock.method(BoletoLiquidado, "insertMany", async () => { throw errorDuplicado(); });
    const borradas = [];
    mock.method(BoletoLiquidado, "deleteMany", async (filtro) => { borradas.push(filtro); return { deletedCount: 1 }; });
    const liquidacionesBorradas = [];
    mock.method(Liquidacion, "deleteOne", async (filtro) => { liquidacionesBorradas.push(filtro); });

    const res = await llamar("crear", { body: { hasta: CORTE } });

    assert.equal(res.codigo, 409);
    assert.deepEqual(borradas, [{ liquidacionId: LIQ }]);
    assert.deepEqual(liquidacionesBorradas, [{ _id: LIQ }]);
});

const conLiquidacion = (estado) => {
    mock.method(Liquidacion, "findById", async () => ({ _id: LIQ, estado }));
};

test("marcar como pagada: solo desde generada", async () => {
    conLiquidacion("generada");
    mock.method(Liquidacion, "findOneAndUpdate", async (filtro, cambios) => {
        assert.deepEqual(filtro, { _id: LIQ, estado: "generada" });
        return { _id: LIQ, ...cambios };
    });
    let res = await llamar("marcarPagada", { params: { id: LIQ } });
    assert.equal(res.codigo, 200);
    assert.equal(res.cuerpo.liquidacion.estado, "pagada");
    assert.ok(res.cuerpo.liquidacion.fecha_pago instanceof Date);

    for (const estado of ["pagada", "anulada"]) {
        mock.restoreAll();
        conLiquidacion(estado);
        res = await llamar("marcarPagada", { params: { id: LIQ } });
        assert.equal(res.codigo, 409, estado);
    }
});

test("anular: libera sus boletos; una pagada no se puede anular", async () => {
    conLiquidacion("generada");
    mock.method(Liquidacion, "findOneAndUpdate", async (filtro, cambios) => ({ _id: LIQ, ...cambios }));
    mock.method(BoletoLiquidado, "deleteMany", async (filtro) => {
        assert.deepEqual(filtro, { liquidacionId: LIQ });
        return { deletedCount: 3 };
    });
    let res = await llamar("anular", { params: { id: LIQ } });
    assert.equal(res.codigo, 200);
    assert.equal(res.cuerpo.liquidacion.estado, "anulada");
    assert.equal(res.cuerpo.boletos_liberados, 3);

    // Repetir sobre una anulada solo termina de liberar (por si falló a medias)
    mock.restoreAll();
    conLiquidacion("anulada");
    mock.method(BoletoLiquidado, "deleteMany", async () => ({ deletedCount: 0 }));
    res = await llamar("anular", { params: { id: LIQ } });
    assert.equal(res.codigo, 200);

    mock.restoreAll();
    conLiquidacion("pagada");
    mock.method(BoletoLiquidado, "deleteMany", async () => { throw new Error("no debe liberar"); });
    res = await llamar("anular", { params: { id: LIQ } });
    assert.equal(res.codigo, 409);
});

test("ID inválido 400, inexistente 404", async () => {
    assert.equal((await llamar("listarUna", { params: { id: "abc" } })).codigo, 400);
    mock.method(Liquidacion, "findById", async () => null);
    assert.equal((await llamar("listarUna", { params: { id: LIQ } })).codigo, 404);
});

// ---------------------------------------------------------------------------
// Datos bancarios del chofer
// ---------------------------------------------------------------------------

const CHOFER_VALIDO = { nombre: "Ana Pérez", rut: "12.345.678-5", correo: "ana@correo.cl", banco: "bancoestado", tipo_cuenta: "vista", numero_cuenta: "1234-5678" };

test("registrar un chofer pide los datos bancarios; la cuenta de Mercado Pago es opcional", () => {
    const limpio = validarChofer(CHOFER_VALIDO);
    assert.equal(limpio.numero_cuenta, "12345678");
    assert.equal(limpio.cuenta, undefined);

    for (const campo of ["banco", "tipo_cuenta", "numero_cuenta"]) {
        const { [campo]: _, ...sinCampo } = CHOFER_VALIDO;
        assert.throws(() => validarChofer(sinCampo), undefined, campo);
    }
    assert.throws(() => validarChofer({ ...CHOFER_VALIDO, banco: "banco-inventado" }), /banco/);
    assert.throws(() => validarChofer({ ...CHOFER_VALIDO, tipo_cuenta: "cripto" }), /tipo de cuenta/);
    assert.throws(() => validarChofer({ ...CHOFER_VALIDO, numero_cuenta: "12A45" }), /número de cuenta/);
    assert.throws(() => validarChofer({ ...CHOFER_VALIDO, cuenta: "12" }), /Mercado Pago/);
    assert.equal(validarChofer({ ...CHOFER_VALIDO, cuenta: "123456789" }).cuenta, "123456789");
});

test("editar: se pueden agregar los datos bancarios a un chofer antiguo y borrar la cuenta de MP", () => {
    assert.deepEqual(validarChofer({ banco: "santander", tipo_cuenta: "corriente", numero_cuenta: "000123" }, { parcial: true }),
        { banco: "santander", tipo_cuenta: "corriente", numero_cuenta: "000123" });
    assert.deepEqual(validarChofer({ cuenta: "" }, { parcial: true }), { cuenta: null });
    assert.deepEqual(validarChofer({ cuenta: null }, { parcial: true }), { cuenta: null });
});
