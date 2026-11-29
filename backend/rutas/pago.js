const express = require("express");
const router = express.Router();
const { requiereAdmin } = require("../util/sesionAdmin");
const PagoControlador = require("../controladores/pago");
 
router.get("/ver-pos", requiereAdmin, PagoControlador.verMiPOS);
router.get("/pagos", requiereAdmin, PagoControlador.listarPagos);

// Públicas: las usan los dispositivos y pantallas de cada bus (sin sesión)
router.get("/pagos-bus", PagoControlador.listarPagosBus);
router.get("/pago-estado/:referencia", PagoControlador.consultarEstadoPago);
router.get("/orden-actual", PagoControlador.obtenerOrdenActual);
 
router.post("/pasaje", PagoControlador.venderPasaje);
// Antiguos, por compatibilidad: venden el tipo por defecto PE / PA
router.post("/pasaje-escolar", PagoControlador.pasajeEscolar);
router.post("/pasaje-adulto", PagoControlador.pasajeAdulto);
// Ya no existe POST /guardar-pago: los pagos solo entran por POST /webhook
// (en la raíz, con la firma de Mercado Pago verificada: controladores/webhook.js).
 
module.exports = router;
 
