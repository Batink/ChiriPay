const { test, beforeEach, afterEach, mock } = require("node:test");
const assert = require("node:assert/strict");
const { respuestaFalsa } = require("./ayudas");

// controladores/pago.js usa node-fetch: se reemplaza ANTES de cargarlo, para
// que ninguna prueba llame a Mercado Pago de verdad.
const llamadasMP = [];
let respuestaMP;
const fetchFalso = async (url, opciones) => {
    llamadasMP.push({ url, cuerpo: JSON.parse(opciones.body) });
    return { json: async () => respuestaMP };
};
require.cache[require.resolve("node-fetch")] = {
    id: require.resolve("node-fetch"), filename: require.resolve("node-fetch"), loaded: true, exports: fetchFalso
};

const Bus = require("../modelos/Bus");
const TipoPasaje = require("../modelos/TipoPasaje");
const Orden = require("../modelos/Orden");
const OrdenActual = require("../modelos/OrdenActual");
const Reparto = require("../modelos/Reparto");
const pago = require("../controladores/pago");

const ID_BUS = "64b0000000000000000000b1";
const ID_CHOFER = "64b0000000000000000000c1";
const ID_TIPO = "64b0000000000000000000a1";

let bus, tipos, ordenesCreadas, ordenesBorradas, ordenesActuales;

beforeEach(() => {
    llamadasMP.length = 0;
    ordenesCreadas = [];
    ordenesBorradas = [];
    ordenesActuales = [];
    bus = { _id: ID_BUS, patente: "AB1234", external_id: "BUS1POS", choferId: ID_CHOFER, activo: true };
    tipos = {
        [ID_TIPO]: { _id: ID_TIPO, nombre: "Adulto Mayor", precio: 1000, activo: true },
        PE: { _id: "64b0000000000000000000a2", codigo: "PE", nombre: "Pasaje Escolar", precio: 450, activo: true },
        PA: { _id: "64b0000000000000000000a3", codigo: "PA", nombre: "Pasaje Adulto", precio: 1500, activo: false }
    };
    respuestaMP = {
        id: "ORD123",
        total_amount: "1000",
        type_response: { qr_data: "000201..." }
    };

    mock.method(Bus, "findOne", async ({ patente }) => (patente === bus.patente ? bus : null));
    mock.method(TipoPasaje, "findById", async (id) => tipos[id] ?? null);
    mock.method(TipoPasaje, "findOne", async ({ codigo }) => tipos[codigo] ?? null);
    mock.method(Orden, "create", async (datos) => { ordenesCreadas.push(datos); return datos; });
    mock.method(Orden, "deleteOne", async (filtro) => { ordenesBorradas.push(filtro); });
    mock.method(OrdenActual, "findOneAndUpdate", async (filtro, datos) => { ordenesActuales.push(datos); });
    mock.method(Reparto, "findOne", async () => ({ porcentajeChofer: 30 }));
    mock.method(console, "log", () => {});
});
afterEach(() => mock.restoreAll());

const vender = async (body) => {
    const res = respuestaFalsa();
    await pago.venderPasaje({ body }, res);
    return res;
};

test("el precio y el nombre salen de la base, no del body", async () => {
    const res = await vender({ patente: "ab-1234", tipoPasajeId: ID_TIPO, monto: 1, precio: 1, titulo: "Gratis" });

    assert.equal(res.codigo, 200);
    assert.equal(res.cuerpo.id, "ORD123");

    assert.equal(ordenesCreadas.length, 1);
    const orden = ordenesCreadas[0];
    assert.equal(orden.monto, "1000");
    assert.equal(orden.titulo, "Adulto Mayor");
    assert.equal(orden.tipoPasajeId, ID_TIPO);
    assert.match(orden.externalReference, /^TP-[0-9a-f-]{36}$/);

    const cuerpoMP = llamadasMP[0].cuerpo;
    assert.equal(cuerpoMP.total_amount, "1000");
    assert.equal(cuerpoMP.transactions.payments[0].amount, "1000");
    assert.equal(cuerpoMP.items[0].unit_price, "1000");
    assert.equal(cuerpoMP.items[0].title, "Adulto Mayor");
    assert.equal(cuerpoMP.external_reference, orden.externalReference);
});

test("se conserva la asociación con bus, chofer y reparto vigente", async () => {
    await vender({ patente: "AB1234", tipoPasajeId: ID_TIPO });

    const orden = ordenesCreadas[0];
    assert.equal(orden.busId, ID_BUS);
    assert.equal(orden.choferId, ID_CHOFER);
    assert.equal(orden.porcentaje_chofer, 30);
    assert.equal(llamadasMP[0].cuerpo.config.qr.external_pos_id, "BUS1POS");

    assert.equal(ordenesActuales.length, 1);
    assert.equal(ordenesActuales[0].busId, ID_BUS);
    assert.equal(ordenesActuales[0].titulo, "Adulto Mayor");
});

test("bus sin chofer: 0 % para el chofer (como antes)", async () => {
    bus.choferId = null;
    await vender({ patente: "AB1234", tipoPasajeId: ID_TIPO });
    assert.equal(ordenesCreadas[0].choferId, null);
    assert.equal(ordenesCreadas[0].porcentaje_chofer, 0);
});

test("la orden se guarda antes de pedir el QR", async () => {
    let llamadasMPAlGuardar = null;
    Orden.create.mock.mockImplementation(async (datos) => { llamadasMPAlGuardar = llamadasMP.length; return datos; });
    await vender({ patente: "AB1234", tipoPasajeId: ID_TIPO });
    assert.equal(llamadasMPAlGuardar, 0);
    assert.equal(llamadasMP.length, 1);
});

test("si la orden no se puede guardar, no se pide el QR", async () => {
    Orden.create.mock.mockImplementation(async () => { throw new Error("sin base"); });
    const res = await vender({ patente: "AB1234", tipoPasajeId: ID_TIPO });
    assert.equal(res.codigo, 500);
    assert.equal(llamadasMP.length, 0);
});

const casosSinOrden = [
    ["sin tipoPasajeId", { patente: "AB1234" }, 400],
    ["tipoPasajeId con formato inválido", { patente: "AB1234", tipoPasajeId: "123" }, 400],
    ["sin patente", { tipoPasajeId: ID_TIPO }, 400],
    ["bus inexistente", { patente: "ZZ9999", tipoPasajeId: ID_TIPO }, 404],
    ["tipo inexistente", { patente: "AB1234", tipoPasajeId: "64b0000000000000000000ff" }, 404]
];
for (const [nombre, body, codigo] of casosSinOrden) {
    test(`${nombre}: responde ${codigo} sin crear orden ni pedir QR`, async () => {
        const res = await vender(body);
        assert.equal(res.codigo, codigo);
        assert.equal(res.cuerpo.status, "error");
        assert.equal(ordenesCreadas.length, 0);
        assert.equal(llamadasMP.length, 0);
    });
}

test("bus dado de baja: 409 sin orden ni QR", async () => {
    bus.activo = false;
    const res = await vender({ patente: "AB1234", tipoPasajeId: ID_TIPO });
    assert.equal(res.codigo, 409);
    assert.equal(ordenesCreadas.length, 0);
    assert.equal(llamadasMP.length, 0);
});

test("tipo desactivado: 409 sin orden ni QR", async () => {
    tipos[ID_TIPO].activo = false;
    const res = await vender({ patente: "AB1234", tipoPasajeId: ID_TIPO });
    assert.equal(res.codigo, 409);
    assert.match(res.cuerpo.mensaje, /desactivado/);
    assert.equal(ordenesCreadas.length, 0);
    assert.equal(llamadasMP.length, 0);
});

test("si Mercado Pago no genera el QR se borra la orden (como antes)", async () => {
    respuestaMP = { message: "error de MP" };
    const res = await vender({ patente: "AB1234", tipoPasajeId: ID_TIPO });
    assert.equal(res.codigo, 200);
    assert.deepEqual(res.cuerpo, { message: "error de MP" });
    assert.equal(ordenesBorradas.length, 1);
    assert.equal(ordenesBorradas[0].externalReference, ordenesCreadas[0].externalReference);
    assert.equal(ordenesActuales.length, 0);
});

test("orden histórica: editar el tipo después no cambia la orden creada", async () => {
    await vender({ patente: "AB1234", tipoPasajeId: ID_TIPO });
    tipos[ID_TIPO].precio = 9999;
    tipos[ID_TIPO].nombre = "Otro nombre";
    assert.equal(ordenesCreadas[0].monto, "1000");
    assert.equal(ordenesCreadas[0].titulo, "Adulto Mayor");
});

test("alias /pasaje-escolar: usa el tipo PE con su precio actual de la base", async () => {
    const res = respuestaFalsa();
    await pago.pasajeEscolar({ body: { patente: "AB1234", monto: 1 } }, res);

    assert.equal(res.codigo, 200);
    const orden = ordenesCreadas[0];
    assert.equal(orden.monto, "450");
    assert.equal(orden.titulo, "Pasaje Escolar");
    assert.equal(orden.tipoPasajeId, tipos.PE._id);
    assert.match(orden.externalReference, /^PE-/);
    assert.equal(llamadasMP[0].cuerpo.total_amount, "450");
});

test("alias /pasaje-adulto: respeta que el tipo esté desactivado", async () => {
    const res = respuestaFalsa();
    await pago.pasajeAdulto({ body: { patente: "AB1234" } }, res);
    assert.equal(res.codigo, 409);
    assert.equal(ordenesCreadas.length, 0);
    assert.equal(llamadasMP.length, 0);
});

test("alias sin tipo por defecto en la base: 404 sin orden", async () => {
    delete tipos.PE;
    const res = respuestaFalsa();
    await pago.pasajeEscolar({ body: { patente: "AB1234" } }, res);
    assert.equal(res.codigo, 404);
    assert.equal(llamadasMP.length, 0);
});
