const validator = require("validator");
const { PRECIO_MINIMO, PRECIO_MAXIMO } = require("../modelos/TipoPasaje");
const { BANCOS, TIPOS_CUENTA } = require("./bancos");

// Acepta booleano o "true"/"false" (por si llega como form-urlencoded).
// Devuelve null si el valor no es ninguno de los dos.
const aBooleano = (valor) => {
    if (valor === true || valor === "true") return true;
    if (valor === false || valor === "false") return false;
    return null;
};

// ---------------------------------------------------------------------------
// BUSES
// ---------------------------------------------------------------------------

// Patente normalizada ("fl-xt 12" -> "FLXT12"), o null si no tiene 6 caracteres
// alfanuméricos. La usan validarBus y los dispositivos que identifican su bus por patente.
const normalizarPatente = (valor) => {
    const patente = String(valor ?? "").replace(/[\s-]/g, "").toUpperCase();
    return /^[A-Z0-9]{6}$/.test(patente) ? patente : null;
};

// Valida (y limpia) los datos de un bus. Devuelve un objeto con los valores ya
// normalizados, o lanza un Error con el detalle de lo que está mal.
//
//  - patente:     6 caracteres alfanuméricos. Se quitan espacios y guiones y se
//                 pasa a mayúsculas ("fl-xt-12" -> "FLXT12"). Si necesitas otro
//                 formato, cambia solo la expresión regular de abajo.
//  - nombre:      es el "name" del POS en Mercado Pago: letras, números, guiones,
//                 guiones bajos y espacios internos. Máximo 45 caracteres.
//  - external_id: es el "external_id" del POS en Mercado Pago: solo letras y
//                 números. Máximo 40 caracteres.
//
//  - activo:      solo al editar (parcial): true reactiva un bus dado de baja y
//                 false lo da de baja. Acepta booleano o "true"/"false".
//
// Con { parcial: true } (para editar) solo se validan los campos que vengan en
// el body, pero tiene que venir al menos uno. El chofer del bus NO se valida
// aquí a propósito: se asigna con sus propios endpoints (Fase 3).

const validarBus = (parametros = {}, { parcial = false } = {}) => {

    const errores = [];
    const limpio = {};

    // Acepta string o número (por si el JSON trae el external_id como número)
    const texto = (valor) =>
        (typeof valor === "string" || typeof valor === "number") ? String(valor) : "";

    if (!parcial || parametros.patente !== undefined) {
        const patente = normalizarPatente(texto(parametros.patente));
        if (!patente) {
            errores.push("La patente debe tener 6 caracteres alfanuméricos (ej: FLXT12)");
        } else {
            limpio.patente = patente;
        }
    }

    if (!parcial || parametros.nombre !== undefined) {
        const nombre = texto(parametros.nombre);
        if (!validator.isLength(nombre, { min: 1, max: 45 }) ||
            !/^[A-Za-z0-9_-]+(?: +[A-Za-z0-9_-]+)*$/.test(nombre)) {
            errores.push("El nombre debe tener entre 1 y 45 caracteres: letras, números, guiones, guiones bajos y espacios internos");
        } else {
            limpio.nombre = nombre;
        }
    }

    if (!parcial || parametros.external_id !== undefined) {
        const external_id = texto(parametros.external_id);
        if (!validator.isLength(external_id, { min: 1, max: 40 }) ||
            !/^[A-Za-z0-9]+$/.test(external_id)) {
            errores.push("El external_id debe tener entre 1 y 40 caracteres, solo letras y números (ej: TRC001POS001)");
        } else {
            limpio.external_id = external_id;
        }
    }

    if (parcial && parametros.activo !== undefined) {
        const activo = aBooleano(parametros.activo);
        if (activo === null) {
            errores.push("activo debe ser true o false");
        } else {
            limpio.activo = activo;
        }
    }

    if (parcial && errores.length === 0 && Object.keys(limpio).length === 0) {
        errores.push("No se envió ningún campo para actualizar (patente, nombre, external_id o activo)");
    }

    if (errores.length > 0) {
        throw new Error(errores.join(". "));
    }

    return limpio;
}

const validarIdBus = (id) => {
    if (!validator.isMongoId(String(id))) {
        throw new Error("El ID del bus tiene un formato incorrecto");
    }
}

// ---------------------------------------------------------------------------
// CHOFERES
// ---------------------------------------------------------------------------

// Dígito verificador de un RUT chileno (módulo 11). Recibe solo el cuerpo numérico.
const digitoVerificadorRut = (cuerpo) => {
    let suma = 0;
    let factor = 2;
    for (let i = cuerpo.length - 1; i >= 0; i--) {
        suma += Number(cuerpo[i]) * factor;
        factor = factor === 7 ? 2 : factor + 1;
    }
    const resto = 11 - (suma % 11);
    if (resto === 11) return "0";
    if (resto === 10) return "K";
    return String(resto);
};

// Acepta "12.345.678-5", "12345678-5", "123456785" o "1000005-k" y devuelve el
// RUT normalizado ("12345678-5"), o null si el formato o el dígito verificador
// no calzan. Es el formato en que se guarda y por el que se detectan duplicados.
const normalizarRut = (valor) => {
    const limpio = String(valor).replace(/[.\s-]/g, "").toUpperCase();
    if (!/^\d{7,10}[\dK]$/.test(limpio)) return null;

    const cuerpo = limpio.slice(0, -1).replace(/^0+/, "");
    const dv = limpio.slice(-1);
    if (!/^\d{7,8}$/.test(cuerpo) || digitoVerificadorRut(cuerpo) !== dv) return null;

    return `${cuerpo}-${dv}`;
};

// Valida (y limpia) los datos de un chofer. Devuelve un objeto con los valores
// ya normalizados, o lanza un Error con el detalle de lo que está mal.
// Al registrarlo son obligatorios nombre, rut, correo y los datos bancarios
// (banco, tipo_cuenta y numero_cuenta). La cuenta de Mercado Pago es opcional.
//
//  - nombre: 2 a 80 caracteres: letras (con tildes), espacios, apóstrofes, puntos y guiones.
//  - rut:    RUT chileno con dígito verificador válido. Se guarda como "12345678-5".
//  - correo: correo válido, se guarda en minúsculas.
//  - cuenta: ID de la cuenta de Mercado Pago del chofer (opcional). Solo dígitos,
//            de 5 a 20. Vacío o null la borra.
//  - banco, tipo_cuenta: claves de util/bancos.js (ej: "bancoestado", "vista").
//  - numero_cuenta: número de la cuenta bancaria donde se le paga. Se quitan
//            puntos, guiones y espacios y quedan solo dígitos, de 4 a 20.
//
//  - activo: solo al editar (parcial). Es la disponibilidad (Activo / Inactivo).
//  - baja:   solo al editar (parcial) y solo con false: reactiva a un chofer dado
//            de baja. Para dar de baja se usa DELETE, que además lo desvincula de
//            sus buses; por eso aquí no se acepta true.
//
// Con { parcial: true } (para editar) solo se validan los campos que vengan en
// el body, pero tiene que venir al menos uno.

const validarChofer = (parametros = {}, { parcial = false } = {}) => {

    const errores = [];
    const limpio = {};

    // Acepta string o número (la cuenta de MP puede venir como número en el JSON)
    const texto = (valor) =>
        (typeof valor === "string" || typeof valor === "number") ? String(valor) : "";

    if (!parcial || parametros.nombre !== undefined) {
        const nombre = texto(parametros.nombre).trim().replace(/\s+/g, " ");
        if (!validator.isLength(nombre, { min: 2, max: 80 }) ||
            !/^[\p{L}\p{M}][\p{L}\p{M} '.-]*$/u.test(nombre)) {
            errores.push("El nombre debe tener entre 2 y 80 caracteres: letras, espacios, apóstrofes, puntos y guiones");
        } else {
            limpio.nombre = nombre;
        }
    }

    if (!parcial || parametros.rut !== undefined) {
        const rut = normalizarRut(texto(parametros.rut));
        if (!rut) {
            errores.push("El RUT no es válido (ej: 12.345.678-5): revisa el número y el dígito verificador");
        } else {
            limpio.rut = rut;
        }
    }

    if (!parcial || parametros.correo !== undefined) {
        const correo = texto(parametros.correo).trim().toLowerCase();
        if (!validator.isLength(correo, { max: 254 }) || !validator.isEmail(correo)) {
            errores.push("El correo no es válido");
        } else {
            limpio.correo = correo;
        }
    }

    // Cuenta de Mercado Pago: opcional
    if (parametros.cuenta !== undefined) {
        const cuenta = parametros.cuenta === null ? "" : texto(parametros.cuenta).trim();
        if (cuenta === "") {
            if (parcial) limpio.cuenta = null;
        } else if (!/^\d{5,20}$/.test(cuenta)) {
            errores.push("La cuenta de Mercado Pago debe tener entre 5 y 20 dígitos");
        } else {
            limpio.cuenta = cuenta;
        }
    }

    // Datos bancarios para la nómina de pagos: obligatorios al registrar
    if (!parcial || parametros.banco !== undefined) {
        const banco = texto(parametros.banco).trim();
        if (!Object.prototype.hasOwnProperty.call(BANCOS, banco)) {
            errores.push("Elige el banco del chofer de la lista");
        } else {
            limpio.banco = banco;
        }
    }

    if (!parcial || parametros.tipo_cuenta !== undefined) {
        const tipo = texto(parametros.tipo_cuenta).trim();
        if (!Object.prototype.hasOwnProperty.call(TIPOS_CUENTA, tipo)) {
            errores.push("El tipo de cuenta debe ser corriente, vista o ahorro");
        } else {
            limpio.tipo_cuenta = tipo;
        }
    }

    if (!parcial || parametros.numero_cuenta !== undefined) {
        const numero = texto(parametros.numero_cuenta).replace(/[\s.-]/g, "");
        if (!/^\d{4,20}$/.test(numero)) {
            errores.push("El número de cuenta debe tener entre 4 y 20 dígitos (sin letras)");
        } else {
            limpio.numero_cuenta = numero;
        }
    }

    if (parcial && parametros.activo !== undefined) {
        const activo = aBooleano(parametros.activo);
        if (activo === null) {
            errores.push("activo debe ser true o false");
        } else {
            limpio.activo = activo;
        }
    }

    if (parcial && parametros.baja !== undefined) {
        if (aBooleano(parametros.baja) !== false) {
            errores.push("Para dar de baja a un chofer usa DELETE /choferes/:id (baja solo acepta false, para reactivarlo)");
        } else {
            limpio.baja = false;
        }
    }

    if (parcial && errores.length === 0 && Object.keys(limpio).length === 0) {
        errores.push("No se envió ningún campo para actualizar (nombre, rut, correo, cuenta, banco, tipo_cuenta, numero_cuenta, activo o baja)");
    }

    if (errores.length > 0) {
        throw new Error(errores.join(". "));
    }

    return limpio;
}

const validarIdChofer = (id) => {
    if (!validator.isMongoId(String(id))) {
        throw new Error("El ID del chofer tiene un formato incorrecto");
    }
}

// ---------------------------------------------------------------------------
// BOLETOS (filtros del dashboard)
// ---------------------------------------------------------------------------

// Query de GET /boletos. Todos los filtros son opcionales y se combinan:
//  - desde / hasta: fecha ISO ("2026-11-02T00:00:00-03:00") o milisegundos. Ambos extremos incluidos.
//  - busId / choferId: ID de Mongo.
// Devuelve { desde, hasta } en milisegundos y { busId, choferId } como texto,
// solo con los que vengan; o lanza un Error con el detalle.
const validarFiltrosBoletos = (query = {}) => {
    const errores = [];
    const filtros = {};

    for (const campo of ["desde", "hasta"]) {
        const valor = query[campo];
        if (valor === undefined || valor === "") continue;

        const texto = typeof valor === "string" ? valor.trim() : "";
        const ms = /^\d{12,}$/.test(texto) ? Number(texto) : Date.parse(texto);
        if (!texto || Number.isNaN(ms)) {
            errores.push(`${campo} no es una fecha válida (usa formato ISO o milisegundos)`);
        } else {
            filtros[campo] = ms;
        }
    }

    for (const campo of ["busId", "choferId"]) {
        const valor = query[campo];
        if (valor === undefined || valor === "") continue;

        if (typeof valor !== "string" || !validator.isMongoId(valor)) {
            errores.push(`${campo} debe ser un ID válido`);
        } else {
            filtros[campo] = valor;
        }
    }

    if (errores.length > 0) {
        throw new Error(errores.join(". "));
    }

    return filtros;
}

// Cuerpo de PUT /reparto: porcentaje entero (0 a 100) que se queda el chofer.
const validarReparto = (parametros = {}) => {
    const valor = parametros.porcentajeChofer;
    const numero = typeof valor === "string" && valor.trim() !== "" ? Number(valor) : valor;
    if (typeof numero !== "number" || !Number.isInteger(numero) || numero < 0 || numero > 100) {
        throw new Error("porcentajeChofer debe ser un número entero entre 0 y 100");
    }
    return { porcentajeChofer: numero };
}

// Cuerpo de PUT /buses/:id/chofer: solo el chofer a asignar.
const validarAsignacion = (parametros = {}) => {
    const choferId = String(parametros.choferId ?? "");
    if (!validator.isMongoId(choferId)) {
        throw new Error("choferId es obligatorio y debe ser el ID de un chofer");
    }
    return { choferId };
}

// ---------------------------------------------------------------------------
// TIPOS DE PASAJE
// ---------------------------------------------------------------------------

// Entero en el rango, aceptando número o texto numérico ("1500"); si no, null.
const aEntero = (valor, min, max) => {
    const numero = typeof valor === "string" && valor.trim() !== "" ? Number(valor.trim()) : valor;
    if (typeof numero !== "number" || !Number.isInteger(numero) || numero < min || numero > max) return null;
    return numero;
};

// Valida (y limpia) los datos de un tipo de pasaje. Devuelve un objeto con los
// valores ya normalizados, o lanza un Error con el detalle de lo que está mal.
//
//  - nombre: 2 a 40 caracteres: letras (con tildes), números, espacios, puntos,
//            guiones y paréntesis. Se quitan los espacios repetidos.
//  - precio: pesos chilenos, entero entre PRECIO_MINIMO y PRECIO_MAXIMO
//            (modelos/TipoPasaje.js). Acepta número o texto ("1500").
//  - activo: solo al editar (parcial). false lo saca de la pantalla del conductor.
//
// El orden se cambia con su propio endpoint (PUT /tipos-pasaje/orden) y el
// código no se edita: si vienen en el body se rechazan, para no ignorarlos sin avisar.
// Con { parcial: true } (para editar) solo se validan los campos que vengan en
// el body, pero tiene que venir al menos uno.
const validarTipoPasaje = (parametros = {}, { parcial = false } = {}) => {

    const errores = [];
    const limpio = {};

    if (!parcial || parametros.nombre !== undefined) {
        const nombre = (typeof parametros.nombre === "string" ? parametros.nombre : "").trim().replace(/\s+/g, " ");
        if (!validator.isLength(nombre, { min: 2, max: 40 }) ||
            !/^[\p{L}\p{M}\d][\p{L}\p{M}\d .()-]*$/u.test(nombre)) {
            errores.push("El nombre debe tener entre 2 y 40 caracteres: letras, números, espacios, puntos, guiones y paréntesis");
        } else {
            limpio.nombre = nombre;
        }
    }

    if (!parcial || parametros.precio !== undefined) {
        const precio = aEntero(parametros.precio, PRECIO_MINIMO, PRECIO_MAXIMO);
        if (precio === null) {
            errores.push(`El precio debe ser un número entero de pesos entre ${PRECIO_MINIMO} y ${PRECIO_MAXIMO}`);
        } else {
            limpio.precio = precio;
        }
    }

    if (parcial && parametros.activo !== undefined) {
        const activo = aBooleano(parametros.activo);
        if (activo === null) {
            errores.push("activo debe ser true o false");
        } else {
            limpio.activo = activo;
        }
    }

    if (parametros.orden !== undefined) {
        errores.push("El orden se cambia con PUT /tipos-pasaje/orden");
    }
    if (parametros.codigo !== undefined) {
        errores.push("El código de un tipo de pasaje no se puede modificar");
    }

    if (parcial && errores.length === 0 && Object.keys(limpio).length === 0) {
        errores.push("No se envió ningún campo para actualizar (nombre, precio o activo)");
    }

    if (errores.length > 0) {
        throw new Error(errores.join(". "));
    }

    return limpio;
}

const validarIdTipoPasaje = (id) => {
    if (!validator.isMongoId(String(id ?? ""))) {
        throw new Error("El ID del tipo de pasaje tiene un formato incorrecto");
    }
}

// Cuerpo de PUT /tipos-pasaje/orden: { ids: [...] } con los IDs en el orden
// nuevo, sin repetidos. Que estén TODOS los tipos lo revisa el controlador.
const validarOrdenTipos = (parametros = {}) => {
    const ids = parametros.ids;
    if (!Array.isArray(ids) || ids.length === 0) {
        throw new Error("ids debe ser la lista de los IDs de los tipos de pasaje, en el orden nuevo");
    }
    if (!ids.every((id) => typeof id === "string" && validator.isMongoId(id))) {
        throw new Error("Todos los ids deben ser IDs válidos de tipos de pasaje");
    }
    if (new Set(ids).size !== ids.length) {
        throw new Error("La lista de ids tiene tipos de pasaje repetidos");
    }
    return { ids };
}

// ---------------------------------------------------------------------------
// LIQUIDACIONES (nómina de pagos a choferes)
// ---------------------------------------------------------------------------

// Cuerpo de POST /liquidaciones (y su vista previa): { hasta } con la fecha de
// corte, en ISO ("2026-11-30T23:59:59.999-03:00") o milisegundos. No puede
// ser futura: se liquida lo que ya se cobró.
const validarLiquidacion = (parametros = {}, ahora = Date.now()) => {
    const valor = parametros.hasta;
    const texto = typeof valor === "string" ? valor.trim() : (typeof valor === "number" ? String(valor) : "");
    const ms = /^\d{12,}$/.test(texto) ? Number(texto) : Date.parse(texto);

    if (!texto || Number.isNaN(ms)) {
        throw new Error("hasta debe ser una fecha válida (formato ISO o milisegundos)");
    }
    // Margen de un día por las zonas horarias (el panel manda el fin del día elegido)
    if (ms > ahora + 24 * 60 * 60 * 1000) {
        throw new Error("La fecha de corte no puede ser futura");
    }
    return { hasta: ms };
}

const validarIdLiquidacion = (id) => {
    if (!validator.isMongoId(String(id ?? ""))) {
        throw new Error("El ID de la liquidación tiene un formato incorrecto");
    }
}

module.exports = {
    validarLiquidacion,
    validarIdLiquidacion,
    validarTipoPasaje,
    validarIdTipoPasaje,
    validarOrdenTipos,
    validarBus,
    validarIdBus,
    normalizarPatente,
    validarAsignacion,
    validarReparto,
    validarFiltrosBoletos,
    validarChofer,
    validarIdChofer,
    normalizarRut
}