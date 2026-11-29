const express = require("express");
const router = express.Router();
const { requiereAdmin } = require("../util/sesionAdmin");
const LiquidacionControlador = require("../controladores/liquidacion");

// Nómina de pagos a choferes: todo pide sesión de administrador
router.get("/bancos", requiereAdmin, LiquidacionControlador.bancos);
router.get("/liquidaciones", requiereAdmin, LiquidacionControlador.listar);
// Antes que /:id, para que "vista-previa" no se tome como un ID
router.post("/liquidaciones/vista-previa", requiereAdmin, LiquidacionControlador.vistaPrevia);
router.post("/liquidaciones", requiereAdmin, LiquidacionControlador.crear);
router.get("/liquidaciones/:id", requiereAdmin, LiquidacionControlador.listarUna);
router.put("/liquidaciones/:id/pagada", requiereAdmin, LiquidacionControlador.marcarPagada);
router.delete("/liquidaciones/:id", requiereAdmin, LiquidacionControlador.anular);

module.exports = router;
