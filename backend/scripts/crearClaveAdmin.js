// Genera la configuración del inicio de sesión del panel de administración.
//
// Uso (desde backend/):   npm run crear-clave-admin
//
// Pide la contraseña dos veces (no se ve al escribirla ni queda en el historial
// de la terminal) y muestra las dos líneas que hay que pegar en backend/.env:
//   ADMIN_CLAVE_HASH=...       el hash de la contraseña (nunca la contraseña)
//   ADMIN_SESION_SECRETO=...   clave aleatoria para firmar las sesiones
// Luego hay que reiniciar el backend. Para cambiar la contraseña se vuelve a
// ejecutar; al cambiar ADMIN_SESION_SECRETO se cierran todas las sesiones.
const readline = require("readline");
const { randomBytes } = require("crypto");
const { hashClave } = require("../util/sesionAdmin");

const LARGO_MINIMO = 10;

// Pregunta sin mostrar lo que se escribe
const preguntarOculto = (pregunta) => new Promise((resolver) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    rl._writeToOutput = (texto) => {
        if (texto.includes(pregunta)) rl.output.write(texto);
    };
    rl.question(pregunta, (respuesta) => {
        rl.close();
        process.stdout.write("\n");
        resolver(respuesta);
    });
});

(async () => {
    const clave = await preguntarOculto("Contraseña del administrador: ");
    if (clave.length < LARGO_MINIMO) {
        console.error(`La contraseña debe tener al menos ${LARGO_MINIMO} caracteres.`);
        process.exit(1);
    }
    const repetida = await preguntarOculto("Repítela: ");
    if (clave !== repetida) {
        console.error("Las contraseñas no coinciden.");
        process.exit(1);
    }

    console.log("\nPega estas dos líneas en backend/.env y reinicia el backend:\n");
    console.log(`ADMIN_CLAVE_HASH=${hashClave(clave)}`);
    console.log(`ADMIN_SESION_SECRETO=${randomBytes(32).toString("base64url")}`);
})();
