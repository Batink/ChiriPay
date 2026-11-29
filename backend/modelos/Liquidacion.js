const { Schema, model } = require("mongoose");

// Una liquidación es una nómina de pagos a choferes: lo que se le debe a cada
// uno por los boletos cobrados hasta una fecha de corte. El panel la exporta
// en CSV para cargarla en el banco del dueño. El dinero NO se mueve desde aquí.
//
// Estados:
//   generada -> pagada   (el dueño confirma que pagó en su banco; definitivo)
//   generada -> anulada  (sus boletos vuelven a quedar pendientes)
//
// Los datos de cada chofer (nombre, RUT, banco, cuenta) se copian al generarla:
// si después se editan, la nómina generada no cambia. Qué boletos incluye
// queda en "boletos_liquidados" (modelos/BoletoLiquidado.js).
const ItemSchema = new Schema({
    choferId: { type: Schema.Types.ObjectId, ref: "Chofer", required: true },
    nombre: { type: String },
    rut: { type: String },
    correo: { type: String },
    banco: { type: String },
    tipo_cuenta: { type: String },
    numero_cuenta: { type: String },
    boletos: { type: Number, default: 0 },        // boletos cobrados que se le pagan
    monto_vendido: { type: Number, default: 0 },  // total cobrado en esos boletos
    monto_ganado: { type: Number, default: 0 },   // su parte (suma de monto_chofer)
    ajustes: { type: Number, default: 0 },        // descuentos por boletos ya pagados y luego reembolsados (negativo)
    monto_a_pagar: { type: Number, default: 0 }   // monto_ganado + ajustes
}, { _id: false });

// Choferes que tenían algo pendiente pero no entran en esta nómina (sus
// boletos siguen pendientes para la próxima)
const PendienteSchema = new Schema({
    choferId: { type: Schema.Types.ObjectId, ref: "Chofer" },
    nombre: { type: String },
    monto_a_pagar: { type: Number, default: 0 },
    motivo: { type: String }
}, { _id: false });

const LiquidacionSchema = new Schema({
    // Fecha de corte: incluye los boletos cobrados hasta este momento
    hasta: { type: Date, required: true },
    estado: {
        type: String,
        enum: ["generada", "pagada", "anulada"],
        default: "generada"
    },
    items: { type: [ItemSchema], default: [] },
    pendientes: { type: [PendienteSchema], default: [] },
    total: { type: Number, default: 0 },
    cantidad_boletos: { type: Number, default: 0 },
    fecha: { type: Date, default: Date.now },
    fecha_pago: { type: Date, default: null },
    fecha_anulacion: { type: Date, default: null }
});

module.exports = model("Liquidacion", LiquidacionSchema, "liquidaciones");
