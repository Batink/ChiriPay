const express = require("express");
const router = express.Router();
const SesionControlador = require("../controladores/sesion");
const { requiereAdmin } = require("../util/sesionAdmin");

router.post("/sesion", SesionControlador.iniciar);
router.get("/sesion", requiereAdmin, SesionControlador.verificar);

module.exports = router;
