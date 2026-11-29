const { createHmac, timingSafeEqual } = require("crypto");

// Verificación de la firma de los webhooks de Mercado Pago.
//
// Mercado Pago firma cada notificación con la clave secreta de la aplicación
// (panel de Mercado Pago -> Tus integraciones -> Webhooks), que va en el .env
// como MP_WEBHOOK_SECRET. Manda dos encabezados:
//   x-signature:  "ts=<marca de tiempo>,v1=<firma>"
//   x-request-id: identificador de la notificación
// y el id del recurso en la query: /webhook?data.id=<id>&type=...
//
// La firma es un HMAC-SHA256 (en hexadecimal), con la clave secreta, de:
//   "id:<data.id>;request-id:<x-request-id>;ts:<ts>;"
// donde data.id va en minúsculas si es alfanumérico, y se omite cada parte
// cuyo valor no venga en la notificación.

// Arma el texto firmado. Exportado para el script que simula pagos.
const textoFirmado = ({ dataId, requestId, ts }) => {
    let texto = "";
    if (dataId) {
        const id = String(dataId);
        texto += `id:${/^[a-z0-9]+$/i.test(id) ? id.toLowerCase() : id};`;
    }
    if (requestId) texto += `request-id:${requestId};`;
    if (ts) texto += `ts:${ts};`;
    return texto;
};

const firmar = (secreto, datos) => createHmac("sha256", secreto).update(textoFirmado(datos)).digest("hex");

// "ts=123,v1=abc" -> { ts: "123", v1: "abc" }
const leerEncabezadoFirma = (valor) => {
    const partes = {};
    for (const parte of String(valor || "").split(",")) {
        const [clave, ...resto] = parte.split("=");
        if (clave && resto.length > 0) partes[clave.trim()] = resto.join("=").trim();
    }
    return partes;
};

// Revisa la firma de una petición de Express. Devuelve { valida: true } o
// { valida: false, motivo } (el motivo es para la consola, no para responderlo).
const verificarFirma = (req, secreto) => {
    if (!secreto) {
        return { valida: false, motivo: "falta MP_WEBHOOK_SECRET en el .env" };
    }

    const { ts, v1 } = leerEncabezadoFirma(req.get("x-signature"));
    if (!ts || !v1 || !/^[0-9a-f]{64}$/i.test(v1)) {
        return { valida: false, motivo: "falta el encabezado x-signature o tiene un formato incorrecto" };
    }

    // El id viene en la query (?data.id=...); si no, el del cuerpo
    const dataId = (req.query && req.query["data.id"]) || (req.body && req.body.data && req.body.data.id);

    const esperada = Buffer.from(firmar(secreto, { dataId, requestId: req.get("x-request-id"), ts }), "hex");
    const recibida = Buffer.from(v1, "hex");

    if (!timingSafeEqual(esperada, recibida)) {
        return { valida: false, motivo: "la firma no coincide" };
    }

    return { valida: true };
};

module.exports = {
    textoFirmado,
    firmar,
    leerEncabezadoFirma,
    verificarFirma
};
