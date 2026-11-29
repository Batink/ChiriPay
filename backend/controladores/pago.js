const fetch = require("node-fetch");
const { randomUUID } = require('crypto');
const Pago = require("../modelos/Pago");
const OrdenActual = require("../modelos/OrdenActual");
const Orden = require("../modelos/Orden");
const Bus = require("../modelos/Bus");
const TipoPasaje = require("../modelos/TipoPasaje");
const { normalizarPatente, validarIdTipoPasaje } = require("../util/validar");
const { porcentajeVigente, calcularReparto } = require("../util/reparto");
 
// Cada bus tiene su propio dispositivo y su propia pantalla de QR, así que
// guardamos un documento por bus con su última orden creada (upsert por busId)
// en vez de llevar un historial. La pantalla del QR lo consulta por polling.
const guardarOrdenActual = async ({ busId, externalReference, qrData, titulo, monto }) => {
    await OrdenActual.findOneAndUpdate(
        { busId },
        { busId, externalReference, qrData, titulo, monto, creadoEn: new Date() },
        { upsert: true, returnDocument: "after" }
    );
};
 
const ACCESS_TOKEN = process.env.MP_ACCESS_TOKEN;
const POS_ID = process.env.MP_POS_ID;
 
if (!ACCESS_TOKEN) {
    console.warn("⚠️  Falta MP_ACCESS_TOKEN en el .env: las llamadas a Mercado Pago van a fallar.");
}
 
const listarPagos = async (req, res) => {
    try {
        const pagos = await Pago.find().sort({ date_created: -1 });
        return res.status(200).json({
            status: "Pagos obtenidos",
            total: pagos.length,
            pagos,
        });
 
    } catch (error) {
        return res.status(500).json({
            status: "error",
            mensaje: "Error al listar pagos",
            error: error.message
        });
    }
};
 
// GET /pagos-bus?patente=AB1234 : pagos recientes de UN bus, para la tabla de
// su dispositivo. Es pública (el dispositivo no inicia sesión), por eso solo
// entrega lo que muestra la tabla: fecha, id de la orden, estado y monto.
// Los pagos "sin atribuir" (anteriores a guardar el bus en cada venta) no salen.
const PAGOS_BUS_MAXIMO = 20;

const listarPagosBus = async (req, res) => {
    try {
        const { bus, codigo, mensaje } = await resolverBus(req.query && req.query.patente);
        if (!bus) {
            return res.status(codigo).json({ status: "error", mensaje });
        }

        const pagos = await Pago.find({ busId: bus._id }, "date_created data.id data.status data.total_paid_amount")
            .sort({ date_created: -1 })
            .limit(PAGOS_BUS_MAXIMO)
            .lean();

        return res.status(200).json({
            status: "éxito",
            pagos: pagos.map((pago) => ({
                _id: pago._id,
                date_created: pago.date_created,
                data: {
                    id: pago.data && pago.data.id,
                    status: pago.data && pago.data.status,
                    total_paid_amount: pago.data && pago.data.total_paid_amount
                }
            }))
        });

    } catch (error) {
        return res.status(500).json({
            status: "error",
            mensaje: "Error al listar los pagos del bus",
            error: error.message
        });
    }
};

const verMiPOS = async (req, res) => {
    try {
        const respuesta = await fetch(`https://api.mercadopago.com/pos/${POS_ID}`, {
            method: "GET",
            headers: {
                "Authorization": `Bearer ${ACCESS_TOKEN}`,
                "Content-Type": "application/json"
            }
        });
 
        const data = await respuesta.json();
 
        return res.status(200).json(data);
 
    } catch (error) {
        console.log(error);
        return res.status(500).json({ mensaje: "Error al llamar la API de MP" });
    }
};
 
// Los dispositivos identifican su bus por la patente (en la dirección:
// /?bus=AB1234). Devuelve { bus } o { codigo, mensaje } con el error a responder.
const resolverBus = async (valor) => {
    const patente = normalizarPatente(valor);
    if (!patente) {
        return { codigo: 400, mensaje: "Falta la patente del bus (patente), de 6 caracteres alfanuméricos" };
    }

    const bus = await Bus.findOne({ patente });
    if (!bus) {
        return { codigo: 404, mensaje: "No existe un bus con esa patente" };
    }
    if (bus.activo === false) {
        return { codigo: 409, mensaje: "El bus está dado de baja" };
    }

    return { bus };
};

// El tipo de pasaje a vender tiene que existir y estar activo. Devuelve null si
// se puede vender, o { codigo, mensaje } con el error a responder.
const revisarTipo = (tipo) => {
    if (!tipo) {
        return { codigo: 404, mensaje: "No existe ese tipo de pasaje" };
    }
    if (tipo.activo === false) {
        return { codigo: 409, mensaje: "El tipo de pasaje está desactivado: recarga la pantalla para ver los disponibles" };
    }
    return null;
};

// Crea el QR de un pasaje en el bus indicado. Usa el POS del bus (su
// external_id) y guarda a qué bus, chofer y tipo de pasaje pertenece la orden.
// El nombre y el precio salen del tipo de pasaje guardado en la base, nunca de
// lo que mande el dispositivo. La respuesta sigue siendo la de MP.
const generarOrden = async (res, bus, tipo) => {
    try {
        // Valores históricos de esta venta: si después se edita el tipo, la orden no cambia
        const prefijo = tipo.codigo || "TP";
        const titulo = tipo.nombre;
        const descripcion = tipo.nombre;
        const monto = String(tipo.precio);

        const idempotencyKey = randomUUID();
 
        // Una referencia única por cada orden creada: así se sabe a qué compra
        // corresponde cada webhook de la colección de pagos.
        const externalReference = `${prefijo}-${randomUUID()}`;

        // Reparto de ESTA venta, fijado ahora: si el bus no tiene chofer, todo es de la empresa.
        const porcentaje_chofer = bus.choferId ? await porcentajeVigente() : 0;

        // Se guarda antes de pedir el QR: si el cliente paga, el webhook siempre
        // encuentra a qué bus y chofer corresponde.
        await Orden.create({
            externalReference,
            busId: bus._id,
            choferId: bus.choferId || null,
            porcentaje_chofer,
            tipoPasajeId: tipo._id,
            titulo,
            monto
        });
 
        const respuesta = await fetch(`https://api.mercadopago.com/v1/orders`, {
            method: "POST",
            headers: {
                "Authorization": `Bearer ${ACCESS_TOKEN}`,
                "Content-Type": "application/json",
                "X-Idempotency-Key": idempotencyKey
            },
            body: JSON.stringify({
 
                "type": "qr",
                "total_amount": monto,
                "description": descripcion,
                "external_reference": externalReference,
                "expiration_time": "PT5M",
                "config": {
                    "qr": {
                        "external_pos_id": bus.external_id,
                        "mode": "dynamic"
                    }
                },
                "transactions": {
                    "payments": [
                        {
                            "amount": monto
                        }
                    ]
                },
                "items": [{
                    "title": titulo,
                    "unit_price": monto,
                    "quantity": 1,
                    "unit_measure": "unit"
                }]
            })
        });
 
        const data = await respuesta.json();
 
        if (data && data.type_response && data.type_response.qr_data) {
            await guardarOrdenActual({
                busId: bus._id,
                externalReference: data.external_reference,
                qrData: data.type_response.qr_data,
                titulo,
                monto: data.total_amount
            });
        } else {
            // MP no generó el QR: la orden guardada no se va a pagar nunca
            await Orden.deleteOne({ externalReference }).catch(() => {});
        }
 
        return res.status(200).json(data);
 
    } catch (error) {
        console.log(error);
        return res.status(500).json({ mensaje: "Error al llamar la API de MP" });
    }
};
 
// POST /pasaje { patente, tipoPasajeId }: vende el tipo de pasaje elegido en
// la pantalla del conductor. Si el body trae un monto o precio, se ignora.
// Si algo no cuadra (formato, bus o tipo) no se crea la orden ni se pide el QR.
const venderPasaje = async (req, res) => {
    const body = req.body || {};

    try {
        validarIdTipoPasaje(body.tipoPasajeId);
    } catch (error) {
        return res.status(400).json({ status: "error", mensaje: error.message });
    }

    try {
        const { bus, codigo, mensaje } = await resolverBus(body.patente);
        if (!bus) {
            return res.status(codigo).json({ status: "error", mensaje });
        }

        const tipo = await TipoPasaje.findById(body.tipoPasajeId);
        const error = revisarTipo(tipo);
        if (error) {
            return res.status(error.codigo).json({ status: "error", mensaje: error.mensaje });
        }

        return generarOrden(res, bus, tipo);

    } catch (error) {
        console.log(error);
        return res.status(500).json({ mensaje: "Error al llamar la API de MP" });
    }
};

// Endpoints antiguos (POST /pasaje-escolar y /pasaje-adulto, body { patente }).
// Se mantienen por compatibilidad: venden el tipo de pasaje por defecto con ese
// código (util/tiposPasaje.js), con su nombre y precio actuales, y respetan si
// el administrador lo desactivó.
const venderPorCodigo = (codigoTipo) => async (req, res) => {
    try {
        const { bus, codigo, mensaje } = await resolverBus(req.body && req.body.patente);
        if (!bus) {
            return res.status(codigo).json({ status: "error", mensaje });
        }

        const tipo = await TipoPasaje.findOne({ codigo: codigoTipo });
        const error = revisarTipo(tipo);
        if (error) {
            return res.status(error.codigo).json({ status: "error", mensaje: error.mensaje });
        }

        return generarOrden(res, bus, tipo);

    } catch (error) {
        console.log(error);
        return res.status(500).json({ mensaje: "Error al llamar la API de MP" });
    }
};

const pasajeEscolar = venderPorCodigo("PE");
const pasajeAdulto = venderPorCodigo("PA");
 
// Guarda una notificación de Mercado Pago en "pagos". Solo la llama el webhook
// (controladores/webhook.js) después de verificar su firma: ya no hay una ruta
// pública para registrar pagos. Devuelve el pago guardado o lanza un error.
const registrarPago = async (cuerpo) => {
    // El webhook solo trae datos de Mercado Pago: el bus, el chofer y el reparto
    // los pone el backend a partir de la orden, no se aceptan desde el body.
    const { busId, choferId, porcentaje_chofer, monto_chofer, monto_empresa, ...parametros } = cuerpo || {};

    const pago = new Pago(parametros);

    const referencia = pago.data && pago.data.external_reference;
    const orden = referencia ? await Orden.findOne({ externalReference: referencia }) : null;

    if (orden) {
        // El monto se lee igual que en el panel: lo cobrado, o el de la primera transacción
        const transaccion = pago.data.transactions && pago.data.transactions.payments && pago.data.transactions.payments[0];
        const monto = Number(
            pago.data.total_paid_amount ?? (transaccion && (transaccion.paid_amount ?? transaccion.amount)) ?? 0
        );

        pago.busId = orden.busId;
        pago.choferId = orden.choferId;
        pago.porcentaje_chofer = orden.porcentaje_chofer;
        Object.assign(pago, calcularReparto(monto, orden.porcentaje_chofer));
    }

    return pago.save();
};

// Consulta el estado de un pago a partir del external_reference generado
// al crear el pasaje. El webhook de MP (POST /webhook, ver controladores/webhook.js)
// va guardando en la colección "pagos" cada actualización que llega, así que
// acá buscamos la más reciente que tenga esa misma referencia.
const consultarEstadoPago = async (req, res) => {
    try {
        const referencia = req.params.referencia;
 
        const pago = await Pago.findOne({ "data.external_reference": referencia })
            .sort({ date_created: -1 });
 
        if (!pago) {
            return res.status(200).json({
                status: "pendiente",
                mensaje: "Aún no se ha recibido el pago"
            });
        }
 
        return res.status(200).json({
            status: pago.data.status,               // p.ej. "processed"
            status_detail: pago.data.status_detail,  // p.ej. "accredited"
            monto: pago.data.total_paid_amount,
            pago
        });
 
    } catch (error) {
        return res.status(500).json({
            status: "error",
            mensaje: "Error al consultar el estado del pago",
            error: error.message
        });
    }
};
 
// Devuelve la última orden creada en el bus indicado (?patente=AB1234), sin
// importar desde qué ventana/dispositivo se haya generado. La pantalla del QR
// del bus la consulta periódicamente (polling) para saber si tiene que mostrar un QR nuevo.
const obtenerOrdenActual = async (req, res) => {
    try {
        const { bus, codigo, mensaje } = await resolverBus(req.query && req.query.patente);
        if (!bus) {
            return res.status(codigo).json({ status: "error", mensaje });
        }

        const orden = await OrdenActual.findOne({ busId: bus._id });
 
        return res.status(200).json({ orden: orden || null });
 
    } catch (error) {
        return res.status(500).json({
            status: "error",
            mensaje: "Error al obtener la orden actual",
            error: error.message
        });
    }
};
 
module.exports = {
    verMiPOS,
    venderPasaje,
    pasajeEscolar,
    pasajeAdulto,
    registrarPago,
    listarPagos,
    listarPagosBus,
    consultarEstadoPago,
    obtenerOrdenActual
};