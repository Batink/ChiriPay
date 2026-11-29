const { test, beforeEach, afterEach, mock } = require("node:test");
const assert = require("node:assert/strict");
const {
    DURACION_SESION_MS, hashClave, verificarClave, crearToken, verificarToken, requiereAdmin
} = require("../util/sesionAdmin");
const sesion = require("../controladores/sesion");
const { respuestaFalsa, consulta } = require("./ayudas");

const CLAVE = "una clave larga de prueba";
const SECRETO = "secreto-de-sesion-de-prueba";

const peticion = ({ autorizacion, body, ip = "1.2.3.4" } = {}) => ({
    get: (nombre) => (nombre.toLowerCase() === "authorization" ? autorizacion : undefined),
    body,
    ip
});

beforeEach(() => {
    process.env.ADMIN_CLAVE_HASH = hashClave(CLAVE);
    process.env.ADMIN_SESION_SECRETO = SECRETO;
    sesion.reiniciarIntentos();
    mock.method(console, "warn", () => {});
});
afterEach(() => {
    mock.restoreAll();
    delete process.env.ADMIN_CLAVE_HASH;
    delete process.env.ADMIN_SESION_SECRETO;
});

// ---------------------------------------------------------------------------
// Contraseña y token
// ---------------------------------------------------------------------------

test("el hash no contiene la contraseña y se verifica bien", () => {
    const hash = hashClave(CLAVE);
    assert.match(hash, /^scrypt\$[\w-]+\$[\w-]+$/);
    assert.ok(!hash.includes(CLAVE));
    assert.notEqual(hashClave(CLAVE), hash); // sal distinta cada vez
    assert.equal(verificarClave(CLAVE, hash), true);
    assert.equal(verificarClave("otra clave", hash), false);
    assert.equal(verificarClave(CLAVE, "basura"), false);
    assert.equal(verificarClave(undefined, hash), false);
});

test("token válido hasta que vence (8 horas)", () => {
    const ahora = 1_000_000;
    const { token, expira } = crearToken(SECRETO, ahora);
    assert.equal(expira, ahora + DURACION_SESION_MS);
    assert.equal(verificarToken(token, SECRETO, ahora + 1000).rol, "admin");
    assert.equal(verificarToken(token, SECRETO, expira), null);
});

test("token alterado, de otro secreto o mal formado: no vale", () => {
    const { token } = crearToken(SECRETO);
    const [datos, firma] = token.split(".");
    const datosFalsos = Buffer.from(JSON.stringify({ rol: "admin", exp: Date.now() + 9e9 })).toString("base64url");

    assert.equal(verificarToken(token, "otro secreto"), null);
    assert.equal(verificarToken(`${datosFalsos}.${firma}`, SECRETO), null);
    assert.equal(verificarToken(`${datos}.x`, SECRETO), null);
    assert.equal(verificarToken(`${datos}.${firma}.extra`, SECRETO), null);
    assert.equal(verificarToken("", SECRETO), null);
    assert.equal(verificarToken(token, undefined), null);
});

// ---------------------------------------------------------------------------
// Middleware
// ---------------------------------------------------------------------------

const pasar = (req) => {
    const res = respuestaFalsa();
    let siguio = false;
    requiereAdmin(req, res, () => { siguio = true; });
    return { res, siguio };
};

test("requiereAdmin deja pasar con una sesión válida", () => {
    const { token } = crearToken(SECRETO);
    const req = peticion({ autorizacion: `Bearer ${token}` });
    const { siguio } = pasar(req);
    assert.equal(siguio, true);
    assert.equal(req.sesion.rol, "admin");
});

test("requiereAdmin: sin sesión, con token inválido o vencido responde 401", () => {
    const vencido = crearToken(SECRETO, Date.now() - DURACION_SESION_MS - 1).token;
    for (const autorizacion of [undefined, "Bearer", "Bearer abc", `Basic ${crearToken(SECRETO).token}`, `Bearer ${vencido}`]) {
        const { res, siguio } = pasar(peticion({ autorizacion }));
        assert.equal(siguio, false, String(autorizacion));
        assert.equal(res.codigo, 401);
    }
});

test("requiereAdmin sin configuración responde 503 (falla cerrado)", () => {
    delete process.env.ADMIN_SESION_SECRETO;
    const { res, siguio } = pasar(peticion({ autorizacion: `Bearer ${crearToken(SECRETO).token}` }));
    assert.equal(siguio, false);
    assert.equal(res.codigo, 503);
});

// ---------------------------------------------------------------------------
// POST /sesion
// ---------------------------------------------------------------------------

const iniciar = (body, ip) => {
    const res = respuestaFalsa();
    sesion.iniciar(peticion({ body, ip }), res);
    return res;
};

test("contraseña correcta: entrega un token que vale para requiereAdmin", () => {
    const res = iniciar({ clave: CLAVE });
    assert.equal(res.codigo, 200);
    assert.equal(res.cuerpo.status, "éxito");
    assert.ok(verificarToken(res.cuerpo.token, SECRETO));
    assert.ok(res.cuerpo.expira > Date.now());
});

test("contraseña incorrecta: 401 sin token", () => {
    const res = iniciar({ clave: "no es" });
    assert.equal(res.codigo, 401);
    assert.equal(res.cuerpo.token, undefined);
});

test("sin contraseña: 400", () => {
    assert.equal(iniciar({}).codigo, 400);
    assert.equal(iniciar(undefined).codigo, 400);
    assert.equal(iniciar({ clave: 12345 }).codigo, 400);
});

test("sin configuración: 503", () => {
    delete process.env.ADMIN_CLAVE_HASH;
    assert.equal(iniciar({ clave: CLAVE }).codigo, 503);
});

test("después de 5 intentos fallidos se bloquea esa IP (429), aun con la clave correcta", () => {
    for (let i = 0; i < sesion.MAX_FALLOS; i++) {
        assert.equal(iniciar({ clave: "mal" }, "9.9.9.9").codigo, 401);
    }
    assert.equal(iniciar({ clave: CLAVE }, "9.9.9.9").codigo, 429);
    // Otra IP no se ve afectada
    assert.equal(iniciar({ clave: CLAVE }, "8.8.8.8").codigo, 200);
});

test("un inicio correcto reinicia el contador de fallos", () => {
    for (let i = 0; i < sesion.MAX_FALLOS - 1; i++) iniciar({ clave: "mal" }, "7.7.7.7");
    assert.equal(iniciar({ clave: CLAVE }, "7.7.7.7").codigo, 200);
    for (let i = 0; i < sesion.MAX_FALLOS - 1; i++) iniciar({ clave: "mal" }, "7.7.7.7");
    assert.equal(iniciar({ clave: CLAVE }, "7.7.7.7").codigo, 200);
});

// ---------------------------------------------------------------------------
// Qué rutas piden sesión
// ---------------------------------------------------------------------------

const rutasDe = (archivo) => require(`../rutas/${archivo}`).stack
    .filter((capa) => capa.route)
    .map((capa) => ({
        ruta: `${Object.keys(capa.route.methods)[0].toUpperCase()} ${capa.route.path}`,
        protegida: capa.route.stack.some((paso) => paso.handle === requiereAdmin)
    }));

const todas = ["bus", "chofer", "reparto", "boleto", "tipoPasaje", "pago", "sesion", "liquidacion"].flatMap(rutasDe);

const PUBLICAS = [
    "GET /pasajes", "POST /pasaje", "POST /pasaje-escolar", "POST /pasaje-adulto",
    "GET /orden-actual", "GET /pago-estado/:referencia", "GET /pagos-bus", "POST /sesion"
];

test("solo las rutas de los dispositivos y el inicio de sesión son públicas", () => {
    const publicas = todas.filter((r) => !r.protegida).map((r) => r.ruta).sort();
    assert.deepEqual(publicas, [...PUBLICAS].sort());
});

test("las rutas de administración piden sesión", () => {
    const protegidas = todas.filter((r) => r.protegida).map((r) => r.ruta);
    for (const ruta of [
        "GET /buses", "POST /buses", "DELETE /buses/:id", "PUT /buses/:id/chofer", "GET /choferes", "PUT /choferes/:id",
        "GET /reparto", "PUT /reparto", "GET /boletos", "GET /tipos-pasaje", "POST /tipos-pasaje",
        "PUT /tipos-pasaje/orden", "PUT /tipos-pasaje/:id", "GET /pagos", "GET /ver-pos", "GET /sesion",
        "GET /bancos", "GET /liquidaciones", "POST /liquidaciones", "POST /liquidaciones/vista-previa",
        "GET /liquidaciones/:id", "PUT /liquidaciones/:id/pagada", "DELETE /liquidaciones/:id"
    ]) {
        assert.ok(protegidas.includes(ruta), ruta);
    }
});

// ---------------------------------------------------------------------------
// GET /pagos-bus (público)
// ---------------------------------------------------------------------------

test("GET /pagos-bus: solo los pagos de ese bus y solo los campos de la tabla", async () => {
    const Bus = require("../modelos/Bus");
    const Pago = require("../modelos/Pago");
    const pago = require("../controladores/pago");
    const BUS = "64b0000000000000000000b1";

    mock.method(Bus, "findOne", async ({ patente }) => (patente === "AB1234" ? { _id: BUS, activo: true } : null));
    let filtro;
    const q = consulta([{
        _id: "p1", date_created: "2026-11-29T10:00:00Z", busId: BUS, monto_chofer: 100,
        data: { id: "ORD1", status: "processed", total_paid_amount: "500", payer: { email: "x@y.cl" } }
    }]);
    q.limit = (n) => { q.llamadas.limit = [n]; return q; };
    mock.method(Pago, "find", (f) => { filtro = f; return q; });

    let res = respuestaFalsa();
    await pago.listarPagosBus({ query: { patente: "ab-1234" } }, res);
    assert.equal(res.codigo, 200);
    assert.deepEqual(filtro, { busId: BUS });
    assert.deepEqual(q.llamadas.limit, [20]);
    assert.deepEqual(res.cuerpo.pagos, [{
        _id: "p1", date_created: "2026-11-29T10:00:00Z",
        data: { id: "ORD1", status: "processed", total_paid_amount: "500" }
    }]);

    res = respuestaFalsa();
    await pago.listarPagosBus({ query: { patente: "ZZ9999" } }, res);
    assert.equal(res.codigo, 404);

    res = respuestaFalsa();
    await pago.listarPagosBus({ query: {} }, res);
    assert.equal(res.codigo, 400);
});
