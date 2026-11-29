const { Schema, model } = require("mongoose");

// Marca de qué boletos ya entraron en una liquidación (una nómina de pagos a
// choferes). Es lo que impide pagar dos veces el mismo boleto:
//
//   tipo "pago":   el boleto se le pagó al chofer en esa liquidación.
//   tipo "ajuste": el boleto ya pagado se reembolsó después, y en esa
//                  liquidación se le descontó al chofer (monto negativo).
//
// El índice único { ordenId, tipo } hace que un mismo boleto no pueda entrar
// dos veces como pago (ni descontarse dos veces), aunque se generen dos
// liquidaciones a la vez. Al anular una liquidación se borran sus marcas y
// esos boletos vuelven a quedar pendientes.
const BoletoLiquidadoSchema = new Schema({
    ordenId: { type: String, required: true },      // data.id de la orden de Mercado Pago
    tipo: { type: String, enum: ["pago", "ajuste"], required: true },
    liquidacionId: { type: Schema.Types.ObjectId, ref: "Liquidacion", required: true },
    choferId: { type: Schema.Types.ObjectId, ref: "Chofer", required: true },
    monto: { type: Number, required: true },         // lo que se le pagó (o descontó, negativo)
    fecha: { type: Date, default: Date.now }
});

BoletoLiquidadoSchema.index({ ordenId: 1, tipo: 1 }, { unique: true });
BoletoLiquidadoSchema.index({ liquidacionId: 1 });

module.exports = model("BoletoLiquidado", BoletoLiquidadoSchema, "boletos_liquidados");
