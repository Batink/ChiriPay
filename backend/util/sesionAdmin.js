const { createHmac, randomBytes, scryptSync, timingSafeEqual } = require("crypto");

// Sesión del panel de administración: un solo administrador, sin dependencias.
//
// Configuración en backend/.env (la genera `npm run crear-clave-admin`):
//   ADMIN_CLAVE_HASH      hash scrypt de la contraseña ("scrypt$<sal>$<hash>", en base64url).
//                         La contraseña nunca se guarda en texto plano.
//   ADMIN_SESION_SECRETO  clave aleatoria con que se firman las sesiones. Si se
//                         cambia, todas las sesiones abiertas dejan de valer.
//
// Al iniciar sesión el backend entrega un token "<datos>.<firma>" (HMAC-SHA256)
// que vence a las 8 horas. El panel lo manda en cada petición:
//   Authorization: Bearer <token>

const DURACION_SESION_MS = 8 * 60 * 60 * 1000;

const b64url = (buffer) => Buffer.from(buffer).toString("base64url");

// ---------------------------------------------------------------------------
// Contraseña
// ---------------------------------------------------------------------------

const hashClave = (clave) => {
    const sal = randomBytes(16);
    return `scrypt$${b64url(sal)}$${b64url(scryptSync(String(clave), sal, 64))}`;
};

const verificarClave = (clave, guardado) => {
    const [algoritmo, sal, hash] = String(guardado || "").split("$");
    if (algoritmo !== "scrypt" || !sal || !hash || typeof clave !== "string") return false;

    const esperado = Buffer.from(hash, "base64url");
    const calculado = scryptSync(clave, Buffer.from(sal, "base64url"), esperado.length);
    return esperado.length > 0 && timingSafeEqual(esperado, calculado);
};

// ---------------------------------------------------------------------------
// Token de sesión
// ---------------------------------------------------------------------------

const firmarTexto = (texto, secreto) => createHmac("sha256", secreto).update(texto).digest("base64url");

// Devuelve { token, expira } (expira en milisegundos)
const crearToken = (secreto, ahora = Date.now()) => {
    const expira = ahora + DURACION_SESION_MS;
    const datos = b64url(JSON.stringify({ rol: "admin", exp: expira }));
    return { token: `${datos}.${firmarTexto(datos, secreto)}`, expira };
};

// Devuelve los datos del token si la firma es correcta y no venció; si no, null.
const verificarToken = (token, secreto, ahora = Date.now()) => {
    if (!secreto || typeof token !== "string") return null;

    const [datos, firma, ...resto] = token.split(".");
    if (!datos || !firma || resto.length > 0) return null;

    const esperada = Buffer.from(firmarTexto(datos, secreto));
    const recibida = Buffer.from(firma);
    if (esperada.length !== recibida.length || !timingSafeEqual(esperada, recibida)) return null;

    try {
        const contenido = JSON.parse(Buffer.from(datos, "base64url").toString("utf8"));
        if (contenido.rol !== "admin" || !Number.isFinite(contenido.exp) || contenido.exp <= ahora) return null;
        return contenido;
    } catch (error) {
        return null;
    }
};

// ---------------------------------------------------------------------------
// Middleware para las rutas del panel
// ---------------------------------------------------------------------------

const configuracion = () => ({
    hash: process.env.ADMIN_CLAVE_HASH,
    secreto: process.env.ADMIN_SESION_SECRETO
});

const faltaConfiguracion = (res) => res.status(503).json({
    status: "error",
    mensaje: "Falta configurar ADMIN_CLAVE_HASH y ADMIN_SESION_SECRETO en el .env del backend (npm run crear-clave-admin)"
});

// Se pone en cada ruta de administración: router.get("/buses", requiereAdmin, ...).
// No se usa router.use(): todos los routers se montan en /api y un router.use
// también bloquearía las rutas públicas de los otros routers.
const requiereAdmin = (req, res, next) => {
    const { hash, secreto } = configuracion();
    if (!hash || !secreto) {
        return faltaConfiguracion(res);
    }

    const [tipo, token] = String(req.get("authorization") || "").split(" ");
    const sesion = tipo === "Bearer" ? verificarToken(token, secreto) : null;

    if (!sesion) {
        return res.status(401).json({
            status: "error",
            mensaje: "Inicia sesión en el panel de administración (o tu sesión venció)"
        });
    }

    req.sesion = sesion;
    return next();
};

module.exports = {
    DURACION_SESION_MS,
    hashClave,
    verificarClave,
    crearToken,
    verificarToken,
    configuracion,
    faltaConfiguracion,
    requiereAdmin
};
