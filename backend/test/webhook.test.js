const { test, beforeEach, afterEach, mock } = require("node:test");
const assert = require("node:assert/strict");
const { createHmac } = require("crypto");
const Orden = require("../modelos/Orden");
const Pago = require("../modelos/Pago");
const { textoFirmado, firmar, leerEncabezadoFirma, verificarFirma } = require("../util/firmaWebhook");
const webhook = require("../controladores/webhook");
const { respuestaFalsa } = require("./ayudas");

const SECRETO = "clave-de-prueba";
const BUS = "64b0000000000000000000b1";
const CHOFER = "64b0000000000000000000c1";

// Petición de Express falsa
const peticion = ({ encabezados = {}, query = {}, body = {} } = {}) => {
    const normalizados = Object.fromEntries(Object.entries(encabezados).map(([k, v]) => [k.toLowerCase(), v]));
    return { get: (nombre) => normalizados[nombre.toLowerCase()], query, body };
};

// Petición firmada como lo haría Mercado Pago
const peticionFirmada = ({ dataId = "ORD01ABC", requestId = "req-1", ts = "1764430000000", secreto = SECRETO, body } = {}) => peticion({
    encabezados: { "x-signature": `ts=${ts},v1=${firmar(secreto, { dataId, requestId, ts })}`, "x-request-id": requestId },
    query: { "data.id": dataId, type: "order" },
    body: body ?? { type: "order", data: { id: dataId, external_reference: "PE-ref", status: "processed", total_paid_amount: "500" } }
});

// ---------------------------------------------------------------------------
// Firma
// ---------------------------------------------------------------------------

test("texto firmado: formato de Mercado Pago, id alfanumérico en minúsculas", () => {
    assert.equal(textoFirmado({ dataId: "ORD01ABC", requestId: "req-1", ts: "123" }), "id:ord01abc;request-id:req-1;ts:123;");
    assert.equal(textoFirmado({ dataId: "a-B_1", requestId: "r", ts: "1" }), "id:a-B_1;request-id:r;ts:1;");
    assert.equal(textoFirmado({ requestId: "r", ts: "1" }), "request-id:r;ts:1;"); // se omite lo que no viene
});

test("la firma es el HMAC-SHA256 en hexadecimal del texto firmado", () => {
    const esperado = createHmac("sha256", SECRETO).update("id:ord01abc;request-id:req-1;ts:123;").digest("hex");
    assert.equal(firmar(SECRETO, { dataId: "ORD01ABC", requestId: "req-1", ts: "123" }), esperado);
});

test("lee el encabezado x-signature", () => {
    assert.deepEqual(leerEncabezadoFirma("ts=123,v1=abc"), { ts: "123", v1: "abc" });
    assert.deepEqual(leerEncabezadoFirma(" ts=1 , v1=f "), { ts: "1", v1: "f" });
    assert.deepEqual(leerEncabezadoFirma(undefined), {});
});

test("firma válida", () => {
    assert.deepEqual(verificarFirma(peticionFirmada(), SECRETO), { valida: true });
});

test("si no viene data.id en la query usa el del cuerpo", () => {
    const req = peticionFirmada();
    req.query = {};
    assert.equal(verificarFirma(req, SECRETO).valida, true);
});

const casosInvalidos = [
    ["sin clave configurada", () => verificarFirma(peticionFirmada(), undefined)],
    ["otra clave", () => verificarFirma(peticionFirmada({ secreto: "otra" }), SECRETO)],
    ["sin encabezado", () => verificarFirma(peticion({ query: { "data.id": "ORD01ABC" } }), SECRETO)],
    ["encabezado mal formado", () => verificarFirma(peticion({ encabezados: { "x-signature": "v1=xyz" } }), SECRETO)],
    ["id cambiado", () => { const r = peticionFirmada(); r.query["data.id"] = "ORD99"; return verificarFirma(r, SECRETO); }],
    ["ts cambiado", () => {
        const r = peticionFirmada();
        const { v1 } = leerEncabezadoFirma(r.get("x-signature"));
        return verificarFirma(peticion({ encabezados: { "x-signature": `ts=999,v1=${v1}`, "x-request-id": "req-1" }, query: r.query, body: r.body }), SECRETO);
    }],
    ["request-id cambiado", () => {
        const r = peticionFirmada();
        return verificarFirma(peticion({ encabezados: { "x-signature": r.get("x-signature"), "x-request-id": "otro" }, query: r.query, body: r.body }), SECRETO);
    }]
];
for (const [nombre, caso] of casosInvalidos) {
    test(`firma inválida: ${nombre}`, () => {
        const resultado = caso();
        assert.equal(resultado.valida, false);
        assert.ok(resultado.motivo);
    });
}

// ---------------------------------------------------------------------------
// Controlador POST /webhook
// ---------------------------------------------------------------------------

let guardados;
beforeEach(() => {
    process.env.MP_WEBHOOK_SECRET = SECRETO;
    guardados = [];
    mock.method(Orden, "findOne", async ({ externalReference }) =>
        (externalReference === "PE-ref" ? { busId: BUS, choferId: CHOFER, porcentaje_chofer: 20 } : null));
    mock.method(Pago.prototype, "save", async function () { guardados.push(this.toObject()); return this; });
    for (const metodo of ["log", "warn", "error"]) mock.method(console, metodo, () => {});
});
afterEach(() => {
    mock.restoreAll();
    delete process.env.MP_WEBHOOK_SECRET;
});

const enviar = async (req) => {
    const res = respuestaFalsa();
    res.sendStatus = (codigo) => { res.codigo = codigo; return res; };
    await webhook.recibir(req, res);
    return res;
};

test("webhook sin firma: 401 y no guarda nada", async () => {
    const res = await enviar(peticion({ body: { data: { external_reference: "PE-ref", status: "processed" } } }));
    assert.equal(res.codigo, 401);
    assert.equal(guardados.length, 0);
    assert.equal(Orden.findOne.mock.callCount(), 0);
});

test("webhook con firma de otra clave: 401 y no guarda nada", async () => {
    const res = await enviar(peticionFirmada({ secreto: "falsa" }));
    assert.equal(res.codigo, 401);
    assert.equal(guardados.length, 0);
});

test("sin MP_WEBHOOK_SECRET se rechaza todo (falla cerrado)", async () => {
    delete process.env.MP_WEBHOOK_SECRET;
    const res = await enviar(peticionFirmada());
    assert.equal(res.codigo, 401);
    assert.equal(guardados.length, 0);
});

test("webhook firmado: guarda el pago con el bus, chofer y reparto de la orden", async () => {
    const res = await enviar(peticionFirmada({
        body: {
            type: "order",
            busId: "64b0000000000000000000ff", monto_chofer: 999999, // se ignoran
            data: { id: "ORD01ABC", external_reference: "PE-ref", status: "processed", total_paid_amount: "500" }
        }
    }));

    assert.equal(res.codigo, 200);
    assert.equal(guardados.length, 1);
    const pago = guardados[0];
    assert.equal(String(pago.busId), BUS);
    assert.equal(String(pago.choferId), CHOFER);
    assert.equal(pago.porcentaje_chofer, 20);
    assert.equal(pago.monto_chofer, 100);
    assert.equal(pago.monto_empresa, 400);
});

test("webhook firmado de una orden desconocida: se guarda sin atribuir", async () => {
    const res = await enviar(peticionFirmada({ body: { type: "order", data: { id: "ORD01ABC", external_reference: "XX-otra", status: "processed" } } }));
    assert.equal(res.codigo, 200);
    assert.equal(guardados.length, 1);
    assert.equal(guardados[0].busId, undefined);
});

test("webhook firmado que no se puede guardar: responde 200 igual (como antes)", async () => {
    Pago.prototype.save.mock.mockImplementation(async () => { throw new Error("sin base"); });
    const res = await enviar(peticionFirmada());
    assert.equal(res.codigo, 200);
});

test("ya no existe la ruta pública POST /api/guardar-pago", () => {
    const router = require("../rutas/pago");
    const rutas = router.stack.map((capa) => capa.route && `${Object.keys(capa.route.methods)[0]} ${capa.route.path}`);
    assert.ok(!rutas.includes("post /guardar-pago"));
    assert.ok(rutas.includes("post /pasaje"));
});
