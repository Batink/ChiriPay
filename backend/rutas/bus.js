const express = require("express");
const router = express.Router();
const { requiereAdmin } = require("../util/sesionAdmin");
const BusControlador = require("../controladores/bus");
const AsignacionControlador = require("../controladores/asignacion");

router.post("/buses", requiereAdmin, BusControlador.crear);
router.get("/buses", requiereAdmin, BusControlador.listar);
router.get("/buses/:id", requiereAdmin, BusControlador.listar_uno);
router.put("/buses/:id", requiereAdmin, BusControlador.editar);
router.delete("/buses/:id", requiereAdmin, BusControlador.borrar);

// Vinculación con el chofer
router.get("/buses/:id/asignaciones", requiereAdmin, AsignacionControlador.historial);
router.put("/buses/:id/chofer", requiereAdmin, AsignacionControlador.asignar);
router.delete("/buses/:id/chofer", requiereAdmin, AsignacionControlador.desasignar);

module.exports = router;