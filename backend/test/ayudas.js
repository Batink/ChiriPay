// Utilidades para probar controladores sin base de datos ni red.

// Respuesta de Express falsa: guarda el código y el JSON enviados.
const respuestaFalsa = () => {
    const res = { codigo: null, cuerpo: null };
    res.status = (codigo) => { res.codigo = codigo; return res; };
    res.json = (cuerpo) => { res.cuerpo = cuerpo; return res; };
    return res;
};

// Imita una consulta de Mongoose: se puede encadenar (sort, lean, collation,
// select) y al final se resuelve con `valor`. Guarda los argumentos recibidos.
const consulta = (valor) => {
    const q = { llamadas: {} };
    for (const metodo of ["sort", "lean", "collation", "select"]) {
        q[metodo] = (...args) => { q.llamadas[metodo] = args; return q; };
    }
    q.then = (ok, error) => Promise.resolve(valor).then(ok, error);
    return q;
};

// Error de clave duplicada de MongoDB
const errorDuplicado = () => Object.assign(new Error("E11000 duplicate key error"), { code: 11000 });

module.exports = { respuestaFalsa, consulta, errorDuplicado };
