const { ultimosEstados } = require("../util/estadoOrdenes");
const Orden = require("../modelos/Orden");
const TipoPasaje = require("../modelos/TipoPasaje");
const { validarFiltrosBoletos } = require("../util/validar");

// GET /boletos : los boletos que muestra el dashboard (un boleto = una orden cobrada).
//
// A diferencia de GET /pagos (el espejo crudo del webhook: una fila por cada
// notificación de Mercado Pago, la usa la tabla pública), aquí se entrega UNA
// fila por orden, con su último estado, y solo las cobradas ("processed").
//
// Filtros opcionales por query: desde, hasta (inclusive), busId y choferId.
// Cada boleto trae su tipoPasajeId (o null si no se sabe), para el panel.
// Los pagos anteriores a que el backend guardara el bus y el chofer en cada
// venta salen SIN ATRIBUIR: busId y choferId en null, y todo el monto para la
// empresa (no se sabe a qué chofer corresponde, así que no se le reparte nada).

// Devuelve una función referencia -> ID del tipo de pasaje (texto) o null si
// no se sabe. Hace como máximo dos consultas, para todos los boletos juntos.
const tiposDeBoletos = async (referencias) => {
    const conReferencia = referencias.filter(Boolean);
    if (conReferencia.length === 0) return () => null;

    const [ordenes, tiposConCodigo] = await Promise.all([
        Orden.find({ externalReference: { $in: conReferencia } }, "externalReference tipoPasajeId").lean(),
        TipoPasaje.find({ codigo: { $type: "string" } }, "codigo").lean()
    ]);

    const porReferencia = new Map(ordenes
        .filter((orden) => orden.tipoPasajeId)
        .map((orden) => [orden.externalReference, String(orden.tipoPasajeId)]));
    const porCodigo = new Map(tiposConCodigo.map((tipo) => [tipo.codigo, String(tipo._id)]));

    return (referencia) => {
        if (!referencia) return null;
        return porReferencia.get(referencia)
            ?? porCodigo.get(String(referencia).split("-")[0].toUpperCase())
            ?? null;
    };
};

const listar = async (req, res) => {

    let filtros;
    try {
        filtros = validarFiltrosBoletos(req.query || {});
    } catch (error) {
        return res.status(400).json({
            status: "error",
            mensaje: error.message
        });
    }

    try {
        const filtro = {};
        if (filtros.busId) filtro.busId = filtros.busId;
        if (filtros.choferId) filtro.choferId = filtros.choferId;

        const resultado = (await ultimosEstados(filtro))
            .filter((orden) => orden.estado === "processed") // solo pagos cobrados
            .map(({ estado, ...boleto }) => boleto)
            .filter((boleto) =>
                (filtros.desde === undefined || boleto.ms >= filtros.desde) &&
                (filtros.hasta === undefined || boleto.ms <= filtros.hasta)
            )
            .sort((a, b) => a.ms - b.ms || String(a.id).localeCompare(String(b.id)))
            .map(({ ms, ...boleto }) => ({ ...boleto, fecha: new Date(ms).toISOString() }));

        // Tipo de pasaje de cada boleto: el que guardó su orden. Las órdenes de
        // antes de los tipos configurables no lo tienen: se reconoce por el
        // prefijo de la referencia ("PE-..." / "PA-...") con el código del tipo.
        const tipoDe = await tiposDeBoletos(resultado.map((boleto) => boleto.referencia));
        for (const boleto of resultado) {
            boleto.tipoPasajeId = tipoDe(boleto.referencia);
        }

        return res.status(200).json({
            status: "éxito",
            contador: resultado.length,
            resultado
        });

    } catch (error) {
        return res.status(500).json({
            status: "error",
            mensaje: "Error al listar los boletos",
            error: error.message
        });
    }
}

module.exports = {
    listar
}