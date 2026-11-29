// Simula que Mercado Pago avisa que se cobró (o cambió de estado) una orden,
// con un webhook FIRMADO con tu MP_WEBHOOK_SECRET, igual que lo haría
// Mercado Pago. Sirve para probar sin pagar de verdad ni abrir el túnel ngrok.
//
// Uso (desde backend/, con el backend corriendo):
//   npm run simular-pago -- <external_reference> <monto> [estado] [id_orden]
//
//   external_reference  la de la orden (respuesta de POST /api/pasaje, o la pantalla /qr)
//   monto               pesos cobrados (ej: 500)
//   estado              processed (cobrado, por defecto), refunded, expired...
//   id_orden            id de la orden en Mercado Pago (por defecto uno inventado)
//
// Lee PORT y MP_WEBHOOK_SECRET de backend/.env. No llama a Mercado Pago.
require("dotenv").config({ path: require("path").join(__dirname, "..", ".env"), quiet: true });
const { randomUUID } = require("crypto");
const { firmar } = require("../util/firmaWebhook");

const [referencia, montoTexto, estado = "processed", idOrden = `ORDSIM${Date.now()}`] = process.argv.slice(2);
const monto = Number(montoTexto);

if (!referencia || !Number.isFinite(monto) || monto <= 0) {
    console.error("Uso: npm run simular-pago -- <external_reference> <monto> [estado] [id_orden]");
    process.exit(1);
}

const secreto = process.env.MP_WEBHOOK_SECRET;
if (!secreto) {
    console.error("Falta MP_WEBHOOK_SECRET en backend/.env (el backend rechazaría el webhook).");
    process.exit(1);
}

const puerto = process.env.PORT || 3600;
const ts = String(Date.now());
const requestId = randomUUID();
const firma = firmar(secreto, { dataId: idOrden, requestId, ts });

const cuerpo = {
    action: `order.${estado}`,
    api_version: "v1",
    date_created: new Date().toISOString(),
    type: "order",
    user_id: 1,
    data: {
        id: idOrden,
        external_reference: referencia,
        status: estado,
        status_detail: estado === "processed" ? "accredited" : estado,
        total_paid_amount: String(monto),
        type: "qr",
        transactions: { payments: [{ amount: String(monto), paid_amount: String(monto), status: estado }] }
    }
};

(async () => {
    const url = `http://localhost:${puerto}/webhook?data.id=${encodeURIComponent(idOrden)}&type=order`;
    const respuesta = await fetch(url, {
        method: "POST",
        headers: {
            "Content-Type": "application/json",
            "x-signature": `ts=${ts},v1=${firma}`,
            "x-request-id": requestId
        },
        body: JSON.stringify(cuerpo)
    });
    console.log(`Webhook enviado a ${url}: HTTP ${respuesta.status}`);
    if (respuesta.status !== 200) process.exitCode = 1;
})().catch((error) => {
    console.error(`No se pudo enviar el webhook (¿está corriendo el backend en el puerto ${puerto}?): ${error.message}`);
    process.exit(1);
});
