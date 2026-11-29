const { verificarClave, crearToken, configuracion, faltaConfiguracion } = require("../util/sesionAdmin");

// POST /sesion { clave }   inicia sesión: { token, expira }
// GET  /sesion             (con requiereAdmin) confirma que la sesión sigue vigente
//
// Contra la adivinación de contraseñas: después de MAX_FALLOS intentos fallidos
// desde una misma IP en VENTANA_MS, se responde 429 hasta que pase la ventana.
// Por el túnel ngrok todas las peticiones llegan desde 127.0.0.1, así que en
// la práctica el límite es común para todo el que entra por internet.
const MAX_FALLOS = 5;
const VENTANA_MS = 15 * 60 * 1000;
const fallos = new Map(); // ip -> { cantidad, desde }

const bloqueado = (ip, ahora) => {
    const registro = fallos.get(ip);
    if (!registro) return false;
    if (ahora - registro.desde > VENTANA_MS) {
        fallos.delete(ip);
        return false;
    }
    return registro.cantidad >= MAX_FALLOS;
};

const anotarFallo = (ip, ahora) => {
    const registro = fallos.get(ip);
    if (!registro || ahora - registro.desde > VENTANA_MS) {
        fallos.set(ip, { cantidad: 1, desde: ahora });
    } else {
        registro.cantidad++;
    }
};

const iniciar = (req, res) => {
    const { hash, secreto } = configuracion();
    if (!hash || !secreto) {
        return faltaConfiguracion(res);
    }

    const ip = req.ip || "desconocida";
    const ahora = Date.now();

    if (bloqueado(ip, ahora)) {
        return res.status(429).json({
            status: "error",
            mensaje: "Demasiados intentos fallidos. Espera 15 minutos e intenta de nuevo."
        });
    }

    const clave = req.body && req.body.clave;
    if (typeof clave !== "string" || clave.length === 0 || clave.length > 200) {
        return res.status(400).json({
            status: "error",
            mensaje: "Falta la contraseña (clave)"
        });
    }

    if (!verificarClave(clave, hash)) {
        anotarFallo(ip, ahora);
        console.warn("⚠️  Intento fallido de inicio de sesión en el panel");
        return res.status(401).json({
            status: "error",
            mensaje: "Contraseña incorrecta"
        });
    }

    fallos.delete(ip);
    const { token, expira } = crearToken(secreto, ahora);

    return res.status(200).json({
        status: "éxito",
        token,
        expira,
        mensaje: "Sesión iniciada"
    });
};

const verificar = (req, res) => res.status(200).json({
    status: "éxito",
    expira: req.sesion.exp
});

// Solo para las pruebas
const reiniciarIntentos = () => fallos.clear();

module.exports = {
    MAX_FALLOS,
    iniciar,
    verificar,
    reiniciarIntentos
};
