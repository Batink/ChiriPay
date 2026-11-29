const TipoPasaje = require("../modelos/TipoPasaje");

// Tipos de pasaje que existían antes de poder configurarlos (los precios
// estaban fijos en controladores/pago.js). El código es el prefijo que ya
// llevaban sus órdenes en external_reference ("PE-<uuid>", "PA-<uuid>").
const TIPOS_POR_DEFECTO = [
    { codigo: "PE", nombre: "Pasaje Escolar", precio: 500, orden: 1 },
    { codigo: "PA", nombre: "Pasaje Adulto", precio: 1500, orden: 2 }
];

// Crea los tipos por defecto que falten. Se ejecuta cada vez que arranca el
// backend (index.js) y se puede repetir sin problema:
//  - busca cada tipo por su código, así que nunca lo duplica;
//  - usa $setOnInsert, así que si ya existe NO toca nada (ni nombre, ni precio,
//    ni si está activo, ni su orden): lo que cambie el administrador se respeta;
//  - como los tipos no se borran, solo inserta en una base que no los tiene.
// Si uno no se puede crear (por ejemplo, ya hay otro tipo con ese nombre y sin
// código) se avisa en la consola y se sigue con el resto: el servidor arranca igual.
const inicializarTiposPasaje = async () => {
    const creados = [];

    for (const { codigo, ...valores } of TIPOS_POR_DEFECTO) {
        try {
            const resultado = await TipoPasaje.updateOne(
                { codigo },
                { $setOnInsert: { codigo, ...valores, activo: true, fecha: new Date() } },
                { upsert: true, runValidators: true }
            );
            if (resultado.upsertedCount > 0) creados.push(valores.nombre);
        } catch (error) {
            console.warn(`⚠️  No se pudo crear el tipo de pasaje por defecto "${valores.nombre}" (${codigo}): ${error.message}`);
        }
    }

    if (creados.length > 0) {
        console.log(`Tipos de pasaje creados por defecto: ${creados.join(", ")}`);
    }

    return creados;
};

module.exports = {
    TIPOS_POR_DEFECTO,
    inicializarTiposPasaje
};
