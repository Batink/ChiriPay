const Liquidacion = require("../modelos/Liquidacion");
const BoletoLiquidado = require("../modelos/BoletoLiquidado");
const Chofer = require("../modelos/Chofer");
const { ultimosEstados } = require("../util/estadoOrdenes");
const { validarLiquidacion, validarIdLiquidacion } = require("../util/validar");
const { BANCOS, TIPOS_CUENTA } = require("../util/bancos");

// Liquidaciones: la nómina de pagos a choferes (todas piden sesión de administrador).
//
//   POST   /liquidaciones/vista-previa { hasta }  calcula sin guardar nada
//   POST   /liquidaciones { hasta }               genera la nómina y reserva sus boletos
//   GET    /liquidaciones                         lista (sin el detalle por chofer)
//   GET    /liquidaciones/:id                     detalle
//   PUT    /liquidaciones/:id/pagada              el dueño confirma que pagó en su banco
//   DELETE /liquidaciones/:id                     anula (solo si no está pagada)
//   GET    /bancos                                bancos y tipos de cuenta (para el registro del chofer)
//
// Qué entra en una nómina, por chofer:
//   + su parte (monto_chofer) de cada boleto cobrado hasta la fecha de corte
//     que todavía no esté en otra liquidación (ni generada ni pagada);
//   - lo que se le pagó por boletos que DESPUÉS se reembolsaron (ajuste).
// Un chofer sin datos bancarios, o con saldo cero o negativo, no entra: sus
// boletos y ajustes quedan pendientes para la próxima liquidación.

const MOTIVOS = {
    sinBanco: "Faltan sus datos bancarios (banco, tipo y número de cuenta): complétalos en Ajustes → Choferes",
    sinChofer: "El chofer de estos boletos no existe en la base de datos: revisa esos pagos antes de liquidarlos",
    sinSaldo: "Saldo cero o negativo (por reembolsos): se descuenta en la próxima liquidación"
};

const tieneDatosBancarios = (chofer) =>
    Boolean(chofer && BANCOS[chofer.banco] && TIPOS_CUENTA[chofer.tipo_cuenta] && chofer.numero_cuenta);

// Calcula la nómina hasta la fecha de corte (en milisegundos). No escribe nada.
// Devuelve { items, pendientes, total, cantidad_boletos, marcas } donde marcas
// son los boletos a reservar (solo los de los choferes que entran).
const calcular = async (hasta) => {
    const [ordenes, liquidados] = await Promise.all([
        ultimosEstados({ choferId: { $ne: null } }),
        BoletoLiquidado.find({}, "ordenId tipo choferId monto").lean()
    ]);

    const pagados = new Map();   // ordenId -> marca de pago
    const descontados = new Set();
    for (const marca of liquidados) {
        if (marca.tipo === "pago") pagados.set(marca.ordenId, marca);
        else descontados.add(marca.ordenId);
    }

    // choferId -> { boletos: [...], ajustes: [...] }
    const porChofer = new Map();
    const delChofer = (choferId) => {
        const id = String(choferId);
        if (!porChofer.has(id)) porChofer.set(id, { boletos: [], ajustes: [] });
        return porChofer.get(id);
    };

    for (const orden of ordenes) {
        const pago = pagados.get(orden.id);

        if (!pago) {
            // Boleto cobrado hasta la fecha de corte y todavía no liquidado
            if (orden.estado === "processed" && orden.choferId && orden.ms <= hasta) {
                delChofer(orden.choferId).boletos.push(orden);
            }
        } else if (orden.estado !== "processed" && !descontados.has(orden.id)) {
            // Ya se le pagó y después dejó de estar cobrado (reembolso, contracargo...):
            // se le descuenta lo que recibió por él
            delChofer(pago.choferId).ajustes.push({ ordenId: orden.id, monto: -Math.abs(pago.monto) });
        }
    }

    const choferes = porChofer.size > 0
        ? await Chofer.find({ _id: { $in: [...porChofer.keys()] } }).lean()
        : [];
    const choferPorId = new Map(choferes.map((c) => [String(c._id), c]));

    const items = [];
    const pendientes = [];
    const marcas = [];

    for (const [choferId, { boletos, ajustes }] of porChofer) {
        const chofer = choferPorId.get(choferId);
        const monto_ganado = boletos.reduce((suma, b) => suma + b.monto_chofer, 0);
        const total_ajustes = ajustes.reduce((suma, a) => suma + a.monto, 0);
        const monto_a_pagar = monto_ganado + total_ajustes;
        const nombre = chofer ? chofer.nombre : "Chofer eliminado";

        if (monto_a_pagar <= 0) {
            // Nada que pagar: no se reserva nada, todo se arrastra
            if (boletos.length > 0 || ajustes.length > 0) {
                pendientes.push({ choferId, nombre, monto_a_pagar, motivo: MOTIVOS.sinSaldo });
            }
            continue;
        }
        if (!tieneDatosBancarios(chofer)) {
            pendientes.push({ choferId, nombre, monto_a_pagar, motivo: chofer ? MOTIVOS.sinBanco : MOTIVOS.sinChofer });
            continue;
        }

        items.push({
            choferId,
            nombre: chofer.nombre,
            rut: chofer.rut,
            correo: chofer.correo,
            banco: chofer.banco,
            tipo_cuenta: chofer.tipo_cuenta,
            numero_cuenta: chofer.numero_cuenta,
            boletos: boletos.length,
            monto_vendido: boletos.reduce((suma, b) => suma + b.monto, 0),
            monto_ganado,
            ajustes: total_ajustes,
            monto_a_pagar
        });
        for (const boleto of boletos) {
            marcas.push({ ordenId: boleto.id, tipo: "pago", choferId, monto: boleto.monto_chofer });
        }
        for (const ajuste of ajustes) {
            marcas.push({ ordenId: ajuste.ordenId, tipo: "ajuste", choferId, monto: ajuste.monto });
        }
    }

    items.sort((a, b) => a.nombre.localeCompare(b.nombre, "es"));
    pendientes.sort((a, b) => a.nombre.localeCompare(b.nombre, "es"));

    return {
        items,
        pendientes,
        total: items.reduce((suma, item) => suma + item.monto_a_pagar, 0),
        cantidad_boletos: items.reduce((suma, item) => suma + item.boletos, 0),
        marcas
    };
};

const errorInterno = (res, mensaje, error) => res.status(500).json({
    status: "error",
    mensaje,
    error: error.message
});

const leerHasta = (req, res) => {
    try {
        return validarLiquidacion(req.body || {}).hasta;
    } catch (error) {
        res.status(400).json({ status: "error", mensaje: error.message });
        return null;
    }
};

const vistaPrevia = async (req, res) => {
    const hasta = leerHasta(req, res);
    if (hasta === null) return;

    try {
        const { marcas, ...nomina } = await calcular(hasta);
        return res.status(200).json({
            status: "éxito",
            vista_previa: { hasta: new Date(hasta), ...nomina }
        });
    } catch (error) {
        return errorInterno(res, "Error al calcular la liquidación", error);
    }
};

// Sin transacciones: primero se guarda la liquidación y después se reservan
// sus boletos. Si otro proceso reservó alguno a la vez (índice único), se
// deshace todo y se responde 409 para que se vuelva a calcular.
const crear = async (req, res) => {
    const hasta = leerHasta(req, res);
    if (hasta === null) return;

    let liquidacion = null;
    try {
        const { marcas, ...nomina } = await calcular(hasta);

        if (nomina.items.length === 0) {
            return res.status(400).json({
                status: "error",
                mensaje: nomina.pendientes.length > 0
                    ? "No hay pagos que generar: los choferes con saldo pendiente no tienen datos bancarios o tienen saldo cero o negativo"
                    : "No hay boletos pendientes de pago hasta esa fecha",
                pendientes: nomina.pendientes
            });
        }

        liquidacion = await Liquidacion.create({ hasta: new Date(hasta), ...nomina });

        try {
            await BoletoLiquidado.insertMany(
                marcas.map((marca) => ({ ...marca, liquidacionId: liquidacion._id })),
                { ordered: true }
            );
        } catch (error) {
            await BoletoLiquidado.deleteMany({ liquidacionId: liquidacion._id }).catch(() => {});
            await Liquidacion.deleteOne({ _id: liquidacion._id }).catch(() => {});
            if (error && error.code === 11000) {
                return res.status(409).json({
                    status: "error",
                    mensaje: "Otra liquidación incluyó algunos de estos boletos al mismo tiempo. Vuelve a generar la vista previa."
                });
            }
            throw error;
        }

        return res.status(201).json({
            status: "éxito",
            liquidacion,
            mensaje: "Liquidación generada!!"
        });

    } catch (error) {
        return errorInterno(res, "Error al generar la liquidación", error);
    }
};

const listar = async (req, res) => {
    try {
        const liquidaciones = await Liquidacion.find({}, "-items -pendientes").sort({ fecha: -1 }).lean();
        return res.status(200).json({
            status: "éxito",
            contador: liquidaciones.length,
            liquidaciones
        });
    } catch (error) {
        return errorInterno(res, "Error al listar las liquidaciones", error);
    }
};

const buscar = async (req, res) => {
    try {
        validarIdLiquidacion(req.params.id);
    } catch (error) {
        res.status(400).json({ status: "error", mensaje: error.message });
        return null;
    }
    const liquidacion = await Liquidacion.findById(req.params.id);
    if (!liquidacion) {
        res.status(404).json({ status: "error", mensaje: "No se ha encontrado la liquidación" });
        return null;
    }
    return liquidacion;
};

const listarUna = async (req, res) => {
    try {
        const liquidacion = await buscar(req, res);
        if (!liquidacion) return;
        return res.status(200).json({ status: "éxito", liquidacion });
    } catch (error) {
        return errorInterno(res, "Error al buscar la liquidación", error);
    }
};

// El dueño confirma que hizo la transferencia en su banco. Es definitivo:
// una liquidación pagada no se puede anular (sus boletos ya se pagaron).
const marcarPagada = async (req, res) => {
    try {
        const liquidacion = await buscar(req, res);
        if (!liquidacion) return;

        if (liquidacion.estado !== "generada") {
            return res.status(409).json({
                status: "error",
                mensaje: liquidacion.estado === "pagada" ? "La liquidación ya estaba marcada como pagada" : "La liquidación está anulada"
            });
        }

        // Solo pasa si sigue "generada" (por si alguien la anuló al mismo tiempo)
        const resultado = await Liquidacion.findOneAndUpdate(
            { _id: liquidacion._id, estado: "generada" },
            { estado: "pagada", fecha_pago: new Date() },
            { returnDocument: "after" }
        );
        if (!resultado) {
            return res.status(409).json({ status: "error", mensaje: "La liquidación cambió de estado. Recarga la página." });
        }

        return res.status(200).json({ status: "éxito", liquidacion: resultado, mensaje: "Liquidación marcada como pagada" });
    } catch (error) {
        return errorInterno(res, "Error al marcar la liquidación como pagada", error);
    }
};

// Primero pasa a "anulada" (así ya no se puede marcar como pagada) y después
// libera sus boletos. Si lo segundo falla, repetir el DELETE lo completa.
const anular = async (req, res) => {
    try {
        const liquidacion = await buscar(req, res);
        if (!liquidacion) return;

        if (liquidacion.estado === "pagada") {
            return res.status(409).json({
                status: "error",
                mensaje: "Una liquidación pagada no se puede anular: sus boletos ya se pagaron"
            });
        }

        let resultado = liquidacion;
        if (liquidacion.estado === "generada") {
            resultado = await Liquidacion.findOneAndUpdate(
                { _id: liquidacion._id, estado: "generada" },
                { estado: "anulada", fecha_anulacion: new Date() },
                { returnDocument: "after" }
            );
            if (!resultado) {
                return res.status(409).json({ status: "error", mensaje: "La liquidación cambió de estado. Recarga la página." });
            }
        }

        const { deletedCount } = await BoletoLiquidado.deleteMany({ liquidacionId: liquidacion._id });

        return res.status(200).json({
            status: "éxito",
            liquidacion: resultado,
            boletos_liberados: deletedCount,
            mensaje: "Liquidación anulada: sus boletos vuelven a quedar pendientes"
        });
    } catch (error) {
        return errorInterno(res, "Error al anular la liquidación", error);
    }
};

const bancos = (req, res) => res.status(200).json({
    status: "éxito",
    bancos: BANCOS,
    tipos_cuenta: TIPOS_CUENTA
});

module.exports = {
    calcular,
    vistaPrevia,
    crear,
    listar,
    listarUna,
    marcarPagada,
    anular,
    bancos
};
