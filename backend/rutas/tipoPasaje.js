const express = require("express");
const router = express.Router();
const TipoPasajeControlador = require("../controladores/tipoPasaje");

// Panel de administración
router.get("/tipos-pasaje", TipoPasajeControlador.listar);
router.post("/tipos-pasaje", TipoPasajeControlador.crear);
// Antes que /:id, para que "orden" no se tome como un ID
router.put("/tipos-pasaje/orden", TipoPasajeControlador.ordenar);
router.put("/tipos-pasaje/:id", TipoPasajeControlador.editar);

// Pantalla del conductor
router.get("/pasajes", TipoPasajeControlador.listarActivos);

module.exports = router;
