const express = require("express");
const router = express.Router();
const { requiereAdmin } = require("../util/sesionAdmin");
const BoletoControlador = require("../controladores/boleto");

router.get("/boletos", requiereAdmin, BoletoControlador.listar);

module.exports = router;