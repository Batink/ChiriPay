const { test, beforeEach, afterEach, mock } = require("node:test");
const assert = require("node:assert/strict");
const Pago = require("../modelos/Pago");
const Orden = require("../modelos/Orden");
const TipoPasaje = require("../modelos/TipoPasaje");
const boleto = require("../controladores/boleto");
const { respuestaFalsa, consulta } = require("./ayudas");

const BUS = "64b0000000000000000000b1";
const CHOFER = "64b0000000000000000000c1";
const TIPO_NUEVO = "64b0000000000000000000a1";
const TIPO_PE = "64b0000000000000000000a2";
const TIPO_PA = "64b0000000000000000000a3";

// Un webhook guardado en "pagos"
const webhook = (id, referencia, status, fecha, extra = {}) => ({
    _id: `64c00000000000000000000${id}`,
    date_created: fecha,
    data: { id: `ORD${id}`, status, external_reference: referencia, total_paid_amount: "1000" },
    ...extra
});

let pagos, consultasOrden;

beforeEach(() => {
    consultasOrden = [];
    pagos = [
        // Venta nueva: su orden tiene tipo
        webhook(1, "TP-nuevo", "processed", "2026-11-28T10:00:00Z", { busId: BUS, choferId: CHOFER, monto_chofer: 200, monto_empresa: 800 }),
        // Venta anterior a los tipos: su orden existe pero sin tipo -> por prefijo
        webhook(2, "PA-antiguo", "processed", "2026-11-28T11:00:00Z", { busId: BUS, choferId: CHOFER, monto_chofer: 200, monto_empresa: 800 }),
        // Pago "sin atribuir" (sin orden): se reconoce igual por prefijo
        webhook(3, "PE-sinorden", "processed", "2026-11-28T12:00:00Z"),
        // Prefijo desconocido
        webhook(4, "XX-raro", "processed", "2026-11-28T13:00:00Z"),
        // Cobrada y después reembolsada: no es un boleto
        webhook(5, "TP-reembolso", "processed", "2026-11-28T14:00:00Z"),
        webhook(5, "TP-reembolso", "refunded", "2026-11-28T15:00:00Z")
    ];
    pagos[5]._id = "64c0000000000000000000ff";

    mock.method(Pago, "find", () => consulta(pagos));
    mock.method(Orden, "find", (filtro) => {
        consultasOrden.push(filtro);
        return consulta([
            { externalReference: "TP-nuevo", tipoPasajeId: TIPO_NUEVO },
            { externalReference: "PA-antiguo", tipoPasajeId: null }
        ]);
    });
    mock.method(TipoPasaje, "find", () => consulta([{ _id: TIPO_PE, codigo: "PE" }, { _id: TIPO_PA, codigo: "PA" }]));
});
afterEach(() => mock.restoreAll());

test("cada boleto trae su tipo de pasaje", async () => {
    const res = respuestaFalsa();
    await boleto.listar({ query: {} }, res);

    assert.equal(res.codigo, 200);
    const porReferencia = Object.fromEntries(res.cuerpo.resultado.map((b) => [b.referencia, b.tipoPasajeId]));
    assert.deepEqual(porReferencia, {
        "TP-nuevo": TIPO_NUEVO,
        "PA-antiguo": TIPO_PA,
        "PE-sinorden": TIPO_PE,
        "XX-raro": null
    });
    // Una sola consulta de órdenes, solo con las referencias de los boletos
    assert.equal(consultasOrden.length, 1);
    assert.deepEqual(consultasOrden[0].externalReference.$in.sort(), ["PA-antiguo", "PE-sinorden", "TP-nuevo", "XX-raro"]);
});

test("el resto de la respuesta no cambia", async () => {
    const res = respuestaFalsa();
    await boleto.listar({ query: {} }, res);

    assert.equal(res.cuerpo.status, "éxito");
    assert.equal(res.cuerpo.contador, 4);
    const [primero] = res.cuerpo.resultado;
    assert.deepEqual(Object.keys(primero).sort(),
        ["busId", "choferId", "fecha", "id", "monto", "monto_chofer", "monto_empresa", "referencia", "tipoPasajeId"]);
    assert.deepEqual(primero, {
        id: "ORD1", busId: BUS, choferId: CHOFER, referencia: "TP-nuevo",
        monto: 1000, monto_chofer: 200, monto_empresa: 800,
        fecha: "2026-11-28T10:00:00.000Z", tipoPasajeId: TIPO_NUEVO
    });
    // El sin atribuir sigue igual: todo para la empresa
    const sinAtribuir = res.cuerpo.resultado.find((b) => b.referencia === "PE-sinorden");
    assert.equal(sinAtribuir.busId, null);
    assert.equal(sinAtribuir.monto_empresa, 1000);
});

test("sin boletos no consulta órdenes ni tipos", async () => {
    pagos = [];
    const res = respuestaFalsa();
    await boleto.listar({ query: {} }, res);
    assert.equal(res.codigo, 200);
    assert.deepEqual(res.cuerpo.resultado, []);
    assert.equal(Orden.find.mock.callCount(), 0);
    assert.equal(TipoPasaje.find.mock.callCount(), 0);
});

test("los filtros siguen validándose igual", async () => {
    const res = respuestaFalsa();
    await boleto.listar({ query: { busId: "malo" } }, res);
    assert.equal(res.codigo, 400);
});
