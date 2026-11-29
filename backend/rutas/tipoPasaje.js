const express = require("express");
const router = express.Router();
const { requiereAdmin } = require("../util/sesionAdmin");
const TipoPasajeControlador = require("../controladores/tipoPasaje");

// Panel de administración
router.get("/tipos-pasaje", requiereAdmin, TipoPasajeControlador.listar);
router.post("/tipos-pasaje", requiereAdmin, TipoPasajeControlador.crear);
// Antes que /:id, para que "orden" no se tome como un ID
router.put("/tipos-pasaje/orden", requiereAdmin, TipoPasajeControlador.ordenar);
router.put("/tipos-pasaje/:id", requiereAdmin, TipoPasajeControlador.editar);

// Pantalla del conductor
router.get("/pasajes", TipoPasajeControlador.listarActivos);

module.exports = router;
