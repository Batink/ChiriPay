const { Schema, model } = require("mongoose");

// Límites del precio de un pasaje, en pesos chilenos enteros. Los usan este
// modelo y util/validar.js, para que el esquema y la API digan lo mismo.
const PRECIO_MINIMO = 1;
const PRECIO_MAXIMO = 50000;

// Comparación de nombres sin distinguir mayúsculas ni tildes ("Escolar" =
// "escolar" = "ESCOLÁR"): la usan el índice único y la búsqueda de duplicados.
const COLACION_NOMBRE = { locale: "es", strength: 1 };

// Tipos de pasaje que vende cada bus (configuración global, igual para todos
// los buses). No se borran nunca: se desactivan con activo:false, así las
// órdenes antiguas siguen apuntando a un tipo que existe. Cada orden guarda
// además el nombre y el precio con que se vendió (ver modelos/Orden.js), así
// que editar un tipo solo afecta a las ventas posteriores.
const TipoPasajeSchema = new Schema({
    // Nombre visible en la pantalla del conductor y en el panel (ej: "Pasaje Escolar")
    nombre: {
        type: String,
        required: true,
        trim: true
    },
    // Precio en pesos chilenos, entero
    precio: {
        type: Number,
        required: true,
        min: PRECIO_MINIMO,
        max: PRECIO_MAXIMO,
        validate: {
            validator: Number.isInteger,
            message: "El precio debe ser un número entero de pesos"
        }
    },
    // false = no aparece en la pantalla del conductor ni se puede vender
    activo: {
        type: Boolean,
        default: true
    },
    // Posición en la pantalla del conductor (1 = primero)
    orden: {
        type: Number,
        required: true,
        min: 1,
        validate: {
            validator: Number.isInteger,
            message: "El orden debe ser un número entero"
        }
    },
    // Solo los tipos que se crean al iniciar el backend ("PE" escolar, "PA"
    // adulto; ver util/tiposPasaje.js). Es el prefijo de external_reference
    // de sus órdenes, y con él se reconocen los endpoints antiguos
    // (/pasaje-escolar, /pasaje-adulto) y las ventas de antes de este modelo.
    // Los tipos creados desde el panel no lo tienen.
    codigo: {
        type: String,
        trim: true,
        uppercase: true
    },
    fecha: {
        type: Date,
        default: Date.now
    },
    fecha_actualizacion: {
        type: Date
    }
});

TipoPasajeSchema.index({ nombre: 1 }, { unique: true, collation: COLACION_NOMBRE });
// Único solo entre los tipos que tienen código
TipoPasajeSchema.index({ codigo: 1 }, { unique: true, partialFilterExpression: { codigo: { $type: "string" } } });

module.exports = model("TipoPasaje", TipoPasajeSchema, "tipos_pasaje");
module.exports.PRECIO_MINIMO = PRECIO_MINIMO;
module.exports.PRECIO_MAXIMO = PRECIO_MAXIMO;
module.exports.COLACION_NOMBRE = COLACION_NOMBRE;
