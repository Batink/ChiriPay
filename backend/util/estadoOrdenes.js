const Pago = require("../modelos/Pago");

// Último estado de cada orden de Mercado Pago, a partir de la colección "pagos"
// (una fila por cada webhook). Lo usan el dashboard (controladores/boleto.js)
// y las liquidaciones a choferes (controladores/liquidacion.js).

// Solo se leen los campos que hacen falta
const CAMPOS = "date_created busId choferId monto_chofer monto_empresa data.id data.status data.external_reference data.total_paid_amount data.transactions.payments";

// Fecha del pago: date_created del webhook; si falta, la fecha embebida en el _id de Mongo.
const fechaDe = (pago) => {
    const ms = pago.date_created ? new Date(pago.date_created).getTime() : NaN;
    return Number.isNaN(ms) ? parseInt(String(pago._id).slice(0, 8), 16) * 1000 : ms;
};

// filtro: consulta de Mongo sobre "pagos" (por ejemplo { busId }). Bus y chofer
// se pueden filtrar en la base: todos los webhooks de una orden llevan el mismo
// bus y chofer, así que no cambia cuál es el último. La fecha NO: un pago
// cobrado y reembolsado después ya no es un boleto.
//
// Devuelve una fila por orden:
//   { id, ms, estado, busId, choferId, referencia, monto, monto_chofer, monto_empresa }
// Los pagos "sin atribuir" (anteriores a guardar el bus en cada venta) salen
// con busId y choferId en null y todo el monto para la empresa.
const ultimosEstados = async (filtro = {}) => {
    const pagos = await Pago.find(filtro, CAMPOS).lean();

    // Mercado Pago manda un webhook por cada cambio de estado de la orden:
    // nos quedamos con el más reciente de cada una.
    const ultimos = new Map();
    for (const pago of pagos) {
        const ordenId = pago.data && pago.data.id;
        if (!ordenId) continue;

        const previo = ultimos.get(ordenId);
        const ms = fechaDe(pago);
        const msPrevio = previo ? fechaDe(previo) : -Infinity;
        // En un empate gana el que se guardó después
        if (!previo || ms > msPrevio || (ms === msPrevio && String(pago._id) > String(previo._id))) {
            ultimos.set(ordenId, pago);
        }
    }

    return [...ultimos.values()].map((pago) => {
        const transaccion = pago.data.transactions && pago.data.transactions.payments && pago.data.transactions.payments[0];
        const monto = Number(
            pago.data.total_paid_amount ?? (transaccion && (transaccion.paid_amount ?? transaccion.amount)) ?? 0
        );

        const atribuido = pago.busId != null;
        const montoChofer = atribuido ? (pago.monto_chofer ?? 0) : 0;

        return {
            id: pago.data.id,
            ms: fechaDe(pago),
            estado: pago.data.status,
            busId: atribuido ? String(pago.busId) : null,
            choferId: atribuido && pago.choferId != null ? String(pago.choferId) : null,
            referencia: pago.data.external_reference ?? "",
            monto,
            monto_chofer: montoChofer,
            monto_empresa: atribuido ? (pago.monto_empresa ?? monto - montoChofer) : monto
        };
    });
};

module.exports = {
    fechaDe,
    ultimosEstados
};
