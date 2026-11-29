const TipoPasaje = require("../modelos/TipoPasaje");
const { COLACION_NOMBRE } = require("../modelos/TipoPasaje");
const { validarTipoPasaje, validarIdTipoPasaje, validarOrdenTipos } = require("../util/validar");

// Tipos de pasaje: los administra el panel (Ajustes) y los vende la pantalla del
// conductor. No se borran nunca (las órdenes antiguas apuntan a ellos): se
// desactivan con PUT { activo: false }.
//
//   GET  /tipos-pasaje         todos, en el orden de la pantalla del conductor (panel)
//   POST /tipos-pasaje         crear: queda activo y al final de la lista
//   PUT  /tipos-pasaje/orden   { ids } en el orden nuevo (tienen que estar todos)
//   PUT  /tipos-pasaje/:id     nombre, precio y/o activo
//   GET  /pasajes              solo los activos, con lo justo para venderlos (pantalla del conductor)

const ORDEN_LISTA = { orden: 1, fecha: 1 };

const errorDuplicado = (res) => res.status(409).json({
    status: "error",
    mensaje: "Ya existe un tipo de pasaje con ese nombre"
});

// Otro tipo con el mismo nombre, sin distinguir mayúsculas ni tildes
const buscarDuplicado = (nombre, excluirId) => {
    const filtro = { nombre };
    if (excluirId) filtro._id = { $ne: excluirId };
    return TipoPasaje.findOne(filtro).collation(COLACION_NOMBRE);
};

const listar = async (req, res) => {

    try {
        const tipos = await TipoPasaje.find({}).sort(ORDEN_LISTA);

        return res.status(200).json({
            status: "éxito",
            contador: tipos.length,
            tipos
        });

    } catch (error) {
        return res.status(500).json({
            status: "error",
            mensaje: "Error al listar los tipos de pasaje",
            error: error.message
        });
    }
}

// Pantalla del conductor: no entrega estado, orden, código ni fechas.
const listarActivos = async (req, res) => {

    try {
        const tipos = await TipoPasaje.find({ activo: true }, "nombre precio").sort(ORDEN_LISTA).lean();

        return res.status(200).json({
            status: "éxito",
            contador: tipos.length,
            tipos: tipos.map(({ _id, nombre, precio }) => ({ _id, nombre, precio }))
        });

    } catch (error) {
        return res.status(500).json({
            status: "error",
            mensaje: "Error al obtener los tipos de pasaje",
            error: error.message
        });
    }
}

const crear = async (req, res) => {

    let datos;
    try {
        datos = validarTipoPasaje(req.body || {});
    } catch (error) {
        return res.status(400).json({
            status: "error",
            mensaje: error.message
        });
    }

    try {
        if (await buscarDuplicado(datos.nombre)) {
            return errorDuplicado(res);
        }

        // Al final de la lista
        const ultimo = await TipoPasaje.findOne({}, "orden").sort({ orden: -1 });
        const orden = ultimo ? ultimo.orden + 1 : 1;

        const tipo = await TipoPasaje.create({ ...datos, orden, activo: true });

        return res.status(201).json({
            status: "éxito",
            tipo,
            mensaje: "Tipo de pasaje creado!!"
        });

    } catch (error) {
        // Dos altas con el mismo nombre a la vez: la segunda la frena el índice único
        if (error && error.code === 11000) {
            return errorDuplicado(res);
        }
        return res.status(500).json({
            status: "error",
            mensaje: "Error al crear el tipo de pasaje",
            error: error.message
        });
    }
}

// Acepta cambios parciales: nombre, precio y/o activo. Las órdenes ya
// generadas guardan su propio nombre y precio, así que no cambian.
const editar = async (req, res) => {

    const tipoId = req.params.id;

    let cambios;
    try {
        validarIdTipoPasaje(tipoId);
        cambios = validarTipoPasaje(req.body || {}, { parcial: true });
    } catch (error) {
        return res.status(400).json({
            status: "error",
            mensaje: error.message
        });
    }

    try {
        const tipo = await TipoPasaje.findById(tipoId);

        if (!tipo) {
            return res.status(404).json({
                status: "error",
                mensaje: "No se ha encontrado el tipo de pasaje"
            });
        }

        if (cambios.nombre && await buscarDuplicado(cambios.nombre, tipo._id)) {
            return errorDuplicado(res);
        }

        const resultado = await TipoPasaje.findByIdAndUpdate(tipoId, {
            ...cambios,
            fecha_actualizacion: new Date()
        }, {
            returnDocument: "after",
            runValidators: true
        });

        return res.status(200).json({
            status: "éxito",
            tipo: resultado,
            mensaje: "Tipo de pasaje actualizado!!"
        });

    } catch (error) {
        if (error && error.code === 11000) {
            return errorDuplicado(res);
        }
        return res.status(500).json({
            status: "error",
            mensaje: "Error al actualizar el tipo de pasaje",
            error: error.message
        });
    }
}

// Recibe TODOS los tipos (activos e inactivos) en el orden nuevo, para que no
// queden dos con la misma posición. Sin transacciones: si falla a la mitad,
// repetir la misma petición deja el orden completo.
const ordenar = async (req, res) => {

    let datos;
    try {
        datos = validarOrdenTipos(req.body || {});
    } catch (error) {
        return res.status(400).json({
            status: "error",
            mensaje: error.message
        });
    }

    try {
        const existentes = await TipoPasaje.find({}, "_id").lean();
        const ids = new Set(existentes.map((tipo) => String(tipo._id)));

        if (ids.size !== datos.ids.length || !datos.ids.every((id) => ids.has(id))) {
            return res.status(400).json({
                status: "error",
                mensaje: "La lista debe incluir todos los tipos de pasaje, cada uno una vez (recarga la página e intenta de nuevo)"
            });
        }

        const ahora = new Date();
        await TipoPasaje.bulkWrite(datos.ids.map((id, i) => ({
            updateOne: {
                filter: { _id: id },
                update: { $set: { orden: i + 1, fecha_actualizacion: ahora } }
            }
        })));

        const tipos = await TipoPasaje.find({}).sort(ORDEN_LISTA);

        return res.status(200).json({
            status: "éxito",
            contador: tipos.length,
            tipos,
            mensaje: "Orden guardado!!"
        });

    } catch (error) {
        return res.status(500).json({
            status: "error",
            mensaje: "Error al ordenar los tipos de pasaje",
            error: error.message
        });
    }
}

module.exports = {
    listar,
    listarActivos,
    crear,
    editar,
    ordenar
}
