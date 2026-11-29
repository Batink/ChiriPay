// Es como realizar un import, aquí añadimos o incorporamos la dependencia
// de mongoose al archivo o modelo implementado.
const { Schema, model } = require("mongoose");

// Los buses apuntan a su chofer vigente con Bus.choferId (ver modelos/Bus.js).
// Un chofer puede estar en varios buses a la vez.
const ChoferSchema = new Schema({
    nombre: {
        type: String,
        required: true,
        trim: true
    },
    // RUT normalizado, sin puntos y con guion ("12345678-5"). Es la única clave única.
    rut: {
        type: String,
        required: true,
        unique: true,
        uppercase: true,
        trim: true
    },
    correo: {
        type: String,
        required: true,
        lowercase: true,
        trim: true
    },
    // ID de la cuenta de Mercado Pago del chofer (opcional). Antes era
    // obligatorio; ahora su parte se le paga por transferencia bancaria
    // (nómina), así que queda como dato de contacto / para un split futuro.
    // Texto, para no perder ceros ni precisión.
    cuenta: {
        type: String,
        trim: true,
        default: null
    },
    // Disponibilidad (Activo / Inactivo). Es independiente de la baja.
    activo: {
        type: Boolean,
        default: true
    },
    // Cuenta bancaria donde se le paga su parte (nómina de pagos, ver
    // controladores/liquidacion.js). Obligatoria al registrar un chofer nuevo;
    // los choferes registrados antes no la tienen hasta que se edite.
    // banco y tipo_cuenta son claves de util/bancos.js.
    banco: {
        type: String,
        trim: true,
        default: null
    },
    tipo_cuenta: {
        type: String,
        trim: true,
        default: null
    },
    // Solo dígitos (se quitan puntos, guiones y espacios). Texto, para no perder ceros.
    numero_cuenta: {
        type: String,
        trim: true,
        default: null
    },
    // Baja lógica: el chofer deja de usarse pero su historial se conserva y el
    // RUT queda reservado. Al darlo de baja también queda activo:false.
    baja: {
        type: Boolean,
        default: false
    },
    fecha_baja: {
        type: Date,
        default: null
    },
    fecha: {
        type: Date,
        default: Date.now
    },
    fecha_actualizacion: {
        type: Date
    }
});

module.exports = model("Chofer", ChoferSchema, "choferes");
