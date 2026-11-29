// dotenv tiene que cargarse ANTES que cualquier otro require que use
// process.env (conexion.js, controladores/pago.js, etc.), por eso va primero
// que todo lo demás en el archivo.
require("dotenv").config();
// Es como realizar un import, aquí añadimos o incorporamos el archivo
// de la conexión creada a la base de datos.
// También importamos el modulo del servidor express y el cors para llamadas
// http de origenes cruzados o diferentes.
const { conexion } = require("./basedatos/conexion");
const { inicializarTiposPasaje } = require("./util/tiposPasaje");
const mongoose = require("mongoose");
const express = require("express");
const cors = require("cors");







// Inicializar app
console.log("App de node arrancada");

// Conectar a la base de datos y crear los tipos de pasaje por defecto que
// falten (no toca los que ya existen: ver util/tiposPasaje.js)
conexion().then(() => {
    if (mongoose.connection.readyState === 1) {
        return inicializarTiposPasaje();
    }
});

// Crear servidor Node
const app = express();
const puerto = process.env.PORT || 3600;

// Configurar cors
app.use(cors());

// Convertir body a objeto js
app.use(express.json()); // recibir datos con content-type app/json
app.use(express.urlencoded({extended:true})); // form-urlencoded


// Rutas prueba con datos en duro
app.get("/probando", (req, res) => {

    console.log("Se ha ejecutado el endpoint probando");

    return res.status(200).json([{
        curso: "Desarrollo Web y Móvil",
        autor: "Alvaro Sanchez",
        url: "alvarosanchez73.com/react-node-express"
    },
    {
        curso: "Portafolio de Proyectos",
        autor: "Alvaro Sanchez",
        url: "alvarosanchez73.com/portafolio"
    },
    ]);

});

app.get("/", (req, res) => {


    return res.status(200).send(
        "<h1>Empezando a crear un api rest con node</h1>"
    );

});


// Notificaciones de Mercado Pago: solo con firma válida (ver controladores/webhook.js)
const WebhookControlador = require("./controladores/webhook");
app.post("/webhook", WebhookControlador.recibir);

if (!process.env.MP_WEBHOOK_SECRET) {
    console.warn("⚠️  Falta MP_WEBHOOK_SECRET en el .env: todos los webhooks de Mercado Pago se van a rechazar (401) y los pagos no se registrarán.");
}

const rutas_pago = require("./rutas/pago");
app.use("/api", rutas_pago);

const rutas_bus = require("./rutas/bus");
app.use("/api", rutas_bus);

const rutas_chofer = require("./rutas/chofer");
app.use("/api", rutas_chofer);

const rutas_reparto = require("./rutas/reparto");
app.use("/api", rutas_reparto);

const rutas_boleto = require("./rutas/boleto");
app.use("/api", rutas_boleto);

const rutas_tipo_pasaje = require("./rutas/tipoPasaje");
app.use("/api", rutas_tipo_pasaje);

// Inicio de sesión del panel. Las rutas de administración piden la sesión con
// requiereAdmin (util/sesionAdmin.js); las de los dispositivos del bus no.
const rutas_sesion = require("./rutas/sesion");
app.use("/api", rutas_sesion);

// Nómina de pagos a choferes (con sesión)
const rutas_liquidacion = require("./rutas/liquidacion");
app.use("/api", rutas_liquidacion);

if (!process.env.ADMIN_CLAVE_HASH || !process.env.ADMIN_SESION_SECRETO) {
    console.warn("⚠️  Falta ADMIN_CLAVE_HASH o ADMIN_SESION_SECRETO en el .env: el panel de administración no va a funcionar (npm run crear-clave-admin).");
}

// Crear servidor y escuchar peticiones http
app.listen(puerto, () => {
    console.log("Servidor corriendo en el puerto " + puerto);
});