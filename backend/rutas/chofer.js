const express = require("express");
const router = express.Router();
const { requiereAdmin } = require("../util/sesionAdmin");
const ChoferControlador = require("../controladores/chofer");

router.post("/choferes", requiereAdmin, ChoferControlador.crear);
router.get("/choferes", requiereAdmin, ChoferControlador.listar);
router.get("/choferes/:id", requiereAdmin, ChoferControlador.listar_uno);
router.put("/choferes/:id", requiereAdmin, ChoferControlador.editar);
router.delete("/choferes/:id", requiereAdmin, ChoferControlador.borrar);

module.exports = router;
