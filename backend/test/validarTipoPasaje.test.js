const { test } = require("node:test");
const assert = require("node:assert/strict");
const { validarTipoPasaje, validarIdTipoPasaje, validarOrdenTipos } = require("../util/validar");

const ID_A = "64b000000000000000000001";
const ID_B = "64b000000000000000000002";

test("tipo válido: limpia el nombre y convierte el precio", () => {
    assert.deepEqual(
        validarTipoPasaje({ nombre: "  Adulto   Mayor ", precio: "1000" }),
        { nombre: "Adulto Mayor", precio: 1000 }
    );
    assert.deepEqual(validarTipoPasaje({ nombre: "Niño (5-12)", precio: 300 }), { nombre: "Niño (5-12)", precio: 300 });
});

test("precio: enteros entre 1 y 50.000", () => {
    for (const precio of [1, 50000, "50000", 1500]) {
        assert.doesNotThrow(() => validarTipoPasaje({ nombre: "Escolar", precio }), `debería aceptar ${precio}`);
    }
    for (const precio of [0, -1, 50001, 1500.5, "1.500", "abc", "", null, true, [500], undefined]) {
        assert.throws(() => validarTipoPasaje({ nombre: "Escolar", precio }), /precio/, `debería rechazar ${JSON.stringify(precio)}`);
    }
});

test("nombre: obligatorio, de 2 a 40 caracteres permitidos", () => {
    for (const nombre of ["", " ", "A", "x".repeat(41), "<script>", "Pasaje$", 123, null]) {
        assert.throws(() => validarTipoPasaje({ nombre, precio: 500 }), /nombre/, `debería rechazar ${JSON.stringify(nombre)}`);
    }
    assert.doesNotThrow(() => validarTipoPasaje({ nombre: "x".repeat(40), precio: 500 }));
});

test("al crear no se acepta activo como campo editable, ni orden ni código", () => {
    // Al crear, activo se ignora (el controlador lo deja en true)
    assert.deepEqual(validarTipoPasaje({ nombre: "Escolar", precio: 500, activo: false }), { nombre: "Escolar", precio: 500 });
    assert.throws(() => validarTipoPasaje({ nombre: "Escolar", precio: 500, orden: 3 }), /orden/);
    assert.throws(() => validarTipoPasaje({ nombre: "Escolar", precio: 500, codigo: "PE" }), /código/);
});

test("edición parcial", () => {
    assert.deepEqual(validarTipoPasaje({ precio: 700 }, { parcial: true }), { precio: 700 });
    assert.deepEqual(validarTipoPasaje({ activo: "false" }, { parcial: true }), { activo: false });
    assert.throws(() => validarTipoPasaje({}, { parcial: true }), /ningún campo/);
    assert.throws(() => validarTipoPasaje({ activo: "quizás" }, { parcial: true }), /activo/);
    assert.throws(() => validarTipoPasaje({ precio: 0 }, { parcial: true }), /precio/);
});

test("ID del tipo de pasaje", () => {
    assert.doesNotThrow(() => validarIdTipoPasaje(ID_A));
    for (const id of ["123", "", undefined, "orden"]) {
        assert.throws(() => validarIdTipoPasaje(id), /formato incorrecto/);
    }
});

test("lista para reordenar", () => {
    assert.deepEqual(validarOrdenTipos({ ids: [ID_B, ID_A] }), { ids: [ID_B, ID_A] });
    assert.throws(() => validarOrdenTipos({}), /ids/);
    assert.throws(() => validarOrdenTipos({ ids: [] }), /ids/);
    assert.throws(() => validarOrdenTipos({ ids: [ID_A, "malo"] }), /IDs válidos/);
    assert.throws(() => validarOrdenTipos({ ids: [ID_A, ID_A] }), /repetidos/);
});
