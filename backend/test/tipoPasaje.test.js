const { test, beforeEach, afterEach, mock } = require("node:test");
const assert = require("node:assert/strict");
const TipoPasaje = require("../modelos/TipoPasaje");
const controlador = require("../controladores/tipoPasaje");
const { inicializarTiposPasaje, TIPOS_POR_DEFECTO } = require("../util/tiposPasaje");
const { respuestaFalsa, consulta, errorDuplicado } = require("./ayudas");

const ID_A = "64b000000000000000000001";
const ID_B = "64b000000000000000000002";
const ID_C = "64b000000000000000000003";

beforeEach(() => {
    // Ninguna prueba debe llegar a la base de datos real
    for (const metodo of ["find", "findOne", "findById", "create", "findByIdAndUpdate", "bulkWrite", "updateOne"]) {
        mock.method(TipoPasaje, metodo, () => { throw new Error(`${metodo} no simulado`); });
    }
});
afterEach(() => mock.restoreAll());

// ---------------------------------------------------------------------------
// Listados
// ---------------------------------------------------------------------------

test("GET /tipos-pasaje devuelve todos, ordenados", async () => {
    const q = consulta([{ _id: ID_A, nombre: "Pasaje Escolar", precio: 500, activo: false, orden: 1 }]);
    TipoPasaje.find.mock.mockImplementation((filtro) => { assert.deepEqual(filtro, {}); return q; });

    const res = respuestaFalsa();
    await controlador.listar({}, res);

    assert.equal(res.codigo, 200);
    assert.equal(res.cuerpo.status, "éxito");
    assert.equal(res.cuerpo.tipos.length, 1);
    assert.deepEqual(q.llamadas.sort, [{ orden: 1, fecha: 1 }]);
});

test("GET /pasajes: solo activos y sin datos de administración", async () => {
    let filtroUsado;
    const q = consulta([
        { _id: ID_A, nombre: "Pasaje Escolar", precio: 500, activo: true, orden: 1, codigo: "PE", fecha: new Date() }
    ]);
    TipoPasaje.find.mock.mockImplementation((filtro) => { filtroUsado = filtro; return q; });

    const res = respuestaFalsa();
    await controlador.listarActivos({}, res);

    assert.equal(res.codigo, 200);
    assert.deepEqual(filtroUsado, { activo: true });
    assert.deepEqual(q.llamadas.sort, [{ orden: 1, fecha: 1 }]);
    assert.deepEqual(res.cuerpo.tipos, [{ _id: ID_A, nombre: "Pasaje Escolar", precio: 500 }]);
});

test("GET /pasajes con error de base responde 500", async () => {
    TipoPasaje.find.mock.mockImplementation(() => consulta(Promise.reject(new Error("sin conexión"))));
    const res = respuestaFalsa();
    await controlador.listarActivos({}, res);
    assert.equal(res.codigo, 500);
    assert.equal(res.cuerpo.status, "error");
});

// ---------------------------------------------------------------------------
// Crear
// ---------------------------------------------------------------------------

test("POST crea activo y al final de la lista", async () => {
    let filtroDuplicado;
    TipoPasaje.findOne.mock.mockImplementation((filtro) => {
        if (filtro.nombre) { filtroDuplicado = filtro; return consulta(null); }
        return consulta({ orden: 4 }); // el último
    });
    let creado;
    TipoPasaje.create.mock.mockImplementation(async (datos) => { creado = datos; return { _id: ID_C, ...datos }; });

    const res = respuestaFalsa();
    await controlador.crear({ body: { nombre: "Adulto Mayor", precio: "1000", activo: false } }, res);

    assert.equal(res.codigo, 201);
    assert.deepEqual(filtroDuplicado, { nombre: "Adulto Mayor" });
    assert.deepEqual(creado, { nombre: "Adulto Mayor", precio: 1000, orden: 5, activo: true });
    assert.equal(res.cuerpo.tipo._id, ID_C);
});

test("POST en una base vacía queda con orden 1", async () => {
    TipoPasaje.findOne.mock.mockImplementation(() => consulta(null));
    let creado;
    TipoPasaje.create.mock.mockImplementation(async (datos) => { creado = datos; return datos; });

    const res = respuestaFalsa();
    await controlador.crear({ body: { nombre: "Escolar", precio: 500 } }, res);
    assert.equal(res.codigo, 201);
    assert.equal(creado.orden, 1);
});

test("POST con datos inválidos responde 400 sin tocar la base", async () => {
    const res = respuestaFalsa();
    await controlador.crear({ body: { nombre: "Escolar", precio: 60000 } }, res);
    assert.equal(res.codigo, 400);
    assert.match(res.cuerpo.mensaje, /50000/);
    assert.equal(TipoPasaje.create.mock.callCount(), 0);
});

test("POST con nombre repetido (sin importar mayúsculas ni tildes) responde 409", async () => {
    const q = consulta({ _id: ID_A, nombre: "Pasaje Escolar" });
    TipoPasaje.findOne.mock.mockImplementation(() => q);

    const res = respuestaFalsa();
    await controlador.crear({ body: { nombre: "pasaje escolar", precio: 500 } }, res);

    assert.equal(res.codigo, 409);
    assert.deepEqual(q.llamadas.collation, [{ locale: "es", strength: 1 }]);
    assert.equal(TipoPasaje.create.mock.callCount(), 0);
});

test("POST que choca con el índice único responde 409", async () => {
    TipoPasaje.findOne.mock.mockImplementation(() => consulta(null));
    TipoPasaje.create.mock.mockImplementation(async () => { throw errorDuplicado(); });

    const res = respuestaFalsa();
    await controlador.crear({ body: { nombre: "Escolar", precio: 500 } }, res);
    assert.equal(res.codigo, 409);
});

// ---------------------------------------------------------------------------
// Editar
// ---------------------------------------------------------------------------

test("PUT edita precio y estado", async () => {
    TipoPasaje.findById.mock.mockImplementation(async () => ({ _id: ID_A, nombre: "Pasaje Escolar", precio: 500 }));
    let cambios;
    TipoPasaje.findByIdAndUpdate.mock.mockImplementation(async (id, datos, opciones) => {
        assert.equal(id, ID_A);
        assert.equal(opciones.runValidators, true);
        cambios = datos;
        return { _id: ID_A, nombre: "Pasaje Escolar", ...datos };
    });

    const res = respuestaFalsa();
    await controlador.editar({ params: { id: ID_A }, body: { precio: 600, activo: false } }, res);

    assert.equal(res.codigo, 200);
    assert.equal(cambios.precio, 600);
    assert.equal(cambios.activo, false);
    assert.ok(cambios.fecha_actualizacion instanceof Date);
    // Sin nombre nuevo no se buscan duplicados
    assert.equal(TipoPasaje.findOne.mock.callCount(), 0);
});

test("PUT con nombre de otro tipo responde 409 (excluye al propio)", async () => {
    TipoPasaje.findById.mock.mockImplementation(async () => ({ _id: ID_A, nombre: "Pasaje Escolar" }));
    let filtro;
    TipoPasaje.findOne.mock.mockImplementation((f) => { filtro = f; return consulta({ _id: ID_B }); });

    const res = respuestaFalsa();
    await controlador.editar({ params: { id: ID_A }, body: { nombre: "Pasaje Adulto" } }, res);

    assert.equal(res.codigo, 409);
    assert.deepEqual(filtro, { nombre: "Pasaje Adulto", _id: { $ne: ID_A } });
    assert.equal(TipoPasaje.findByIdAndUpdate.mock.callCount(), 0);
});

test("PUT: ID inválido 400, inexistente 404, cuerpo vacío 400", async () => {
    let res = respuestaFalsa();
    await controlador.editar({ params: { id: "abc" }, body: { precio: 500 } }, res);
    assert.equal(res.codigo, 400);

    res = respuestaFalsa();
    await controlador.editar({ params: { id: ID_A }, body: {} }, res);
    assert.equal(res.codigo, 400);

    TipoPasaje.findById.mock.mockImplementation(async () => null);
    res = respuestaFalsa();
    await controlador.editar({ params: { id: ID_A }, body: { precio: 500 } }, res);
    assert.equal(res.codigo, 404);
});

// ---------------------------------------------------------------------------
// Ordenar
// ---------------------------------------------------------------------------

test("PUT /orden guarda las posiciones en el orden recibido", async () => {
    let llamadaFind = 0;
    TipoPasaje.find.mock.mockImplementation(() => {
        llamadaFind++;
        return llamadaFind === 1
            ? consulta([{ _id: ID_A }, { _id: ID_B }, { _id: ID_C }])
            : consulta([{ _id: ID_C }, { _id: ID_A }, { _id: ID_B }]);
    });
    let operaciones;
    TipoPasaje.bulkWrite.mock.mockImplementation(async (ops) => { operaciones = ops; });

    const res = respuestaFalsa();
    await controlador.ordenar({ body: { ids: [ID_C, ID_A, ID_B] } }, res);

    assert.equal(res.codigo, 200);
    assert.deepEqual(
        operaciones.map((op) => [op.updateOne.filter._id, op.updateOne.update.$set.orden]),
        [[ID_C, 1], [ID_A, 2], [ID_B, 3]]
    );
    assert.equal(res.cuerpo.tipos.length, 3);
});

test("PUT /orden sin todos los tipos (o con uno ajeno) responde 400 sin escribir", async () => {
    TipoPasaje.find.mock.mockImplementation(() => consulta([{ _id: ID_A }, { _id: ID_B }, { _id: ID_C }]));

    for (const ids of [[ID_A, ID_B], [ID_A, ID_B, "64b0000000000000000000ff"]]) {
        const res = respuestaFalsa();
        await controlador.ordenar({ body: { ids } }, res);
        assert.equal(res.codigo, 400);
    }
    assert.equal(TipoPasaje.bulkWrite.mock.callCount(), 0);
});

// ---------------------------------------------------------------------------
// Inicialización
// ---------------------------------------------------------------------------

test("inicialización: busca por código y solo inserta (no sobrescribe)", async () => {
    const llamadas = [];
    TipoPasaje.updateOne.mock.mockImplementation(async (filtro, actualizacion, opciones) => {
        llamadas.push({ filtro, actualizacion, opciones });
        return { upsertedCount: 1 };
    });

    const creados = await inicializarTiposPasaje();

    assert.deepEqual(creados, ["Pasaje Escolar", "Pasaje Adulto"]);
    assert.deepEqual(llamadas.map((l) => l.filtro), [{ codigo: "PE" }, { codigo: "PA" }]);
    for (const { actualizacion, opciones } of llamadas) {
        assert.deepEqual(Object.keys(actualizacion), ["$setOnInsert"]); // nada de $set
        assert.equal(opciones.upsert, true);
    }
    assert.equal(llamadas[0].actualizacion.$setOnInsert.precio, 500);
    assert.equal(llamadas[1].actualizacion.$setOnInsert.precio, 1500);
    assert.equal(TIPOS_POR_DEFECTO.length, 2);
});

test("inicialización repetida: no crea nada si ya existen", async () => {
    TipoPasaje.updateOne.mock.mockImplementation(async () => ({ upsertedCount: 0, matchedCount: 1 }));
    assert.deepEqual(await inicializarTiposPasaje(), []);
});

test("inicialización: si uno falla, avisa y sigue con el resto", async () => {
    TipoPasaje.updateOne.mock.mockImplementation(async (filtro) => {
        if (filtro.codigo === "PE") throw errorDuplicado();
        return { upsertedCount: 1 };
    });
    const aviso = mock.method(console, "warn", () => {});

    assert.deepEqual(await inicializarTiposPasaje(), ["Pasaje Adulto"]);
    assert.equal(aviso.mock.callCount(), 1);
});
