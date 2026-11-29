const express = require("express");
const router = express.Router();
const { requiereAdmin } = require("../util/sesionAdmin");
const RepartoControlador = require("../controladores/reparto");

router.get("/reparto", requiereAdmin, RepartoControlador.obtener);
router.put("/reparto", requiereAdmin, RepartoControlador.guardar);

module.exports = router;