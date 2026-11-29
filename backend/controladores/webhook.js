const { verificarFirma } = require("../util/firmaWebhook");
const { registrarPago } = require("./pago");

// POST /webhook (en la raíz, es la URL configurada en Mercado Pago).
//
// Solo se aceptan notificaciones con la firma de Mercado Pago (util/firmaWebhook.js):
// sin firma válida se responde 401 y no se guarda nada. Las válidas se
// registran en "pagos" llamando directo a registrarPago (antes se reenviaban
// por HTTP a una ruta pública, /api/guardar-pago, que ya no existe).
// A una notificación válida se le responde 200 aunque no se pueda guardar
// (como antes): el error queda en la consola.
const recibir = async (req, res) => {
    console.log("=== WEBHOOK RECIBIDO ===");

    const firma = verificarFirma(req, process.env.MP_WEBHOOK_SECRET);
    if (!firma.valida) {
        console.warn(`⚠️  Webhook rechazado (401): ${firma.motivo}`);
        return res.status(401).json({
            status: "error",
            mensaje: "Firma inválida"
        });
    }

    try {
        const pago = await registrarPago(req.body);
        console.log("Pago registrado:", pago.data && pago.data.external_reference, pago.data && pago.data.status);
    } catch (error) {
        console.error("Error al guardar pago:", error.message);
    }

    return res.sendStatus(200);
};

module.exports = {
    recibir
};
