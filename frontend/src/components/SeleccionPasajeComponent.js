import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { TablaBoletosComponent } from './TablaBoletosComponent';
import { MarcoPublico } from './MarcoPublico';
import { money } from '../admin/utils';
import { anunciarPagos, prepararAudio } from './avisoPago';

const API = "http://localhost:3600/api";

// Tipos de pasaje que se pueden vender ahora (los activos, en el orden que
// definió el administrador). Devuelve la lista, o null si no se pudo obtener.
const obtenerTipos = async () => {
    try {
        const respuesta = await fetch(`${API}/pasajes`);
        const data = await respuesta.json();
        if (!respuesta.ok || !data || !Array.isArray(data.tipos)) return null;
        return data.tipos.filter((tipo) => tipo && tipo._id && tipo.nombre && Number.isFinite(Number(tipo.precio)));
    } catch (error) {
        console.error("Error obteniendo los tipos de pasaje:", error);
        return null;
    }
};

// Cada bus tiene su propio dispositivo: el backend necesita saber en qué bus se
// vende el pasaje para usar su POS y repartir las ganancias con su chofer.
// Solo se envía el tipo elegido: el precio lo pone el backend.
const crearPasaje = async (tipoPasajeId, patente) => {
    try {
        const respuesta = await fetch(`${API}/pasaje`, {
            method: "POST",
            headers: {
                "Content-Type": "application/json"
            },
            body: JSON.stringify({ patente, tipoPasajeId })
        });
        const data = await respuesta.json();
        console.log("Respuesta:", data);
        return { codigo: respuesta.status, data };
    } catch (error) {
        console.error("Error:", error);
        return { codigo: null, data: null };
    }
};

export const SeleccionPasajeComponent = () => {

    // El bus se indica en la dirección: /?bus=AB1234 (el panel de administración tiene el enlace de cada bus)
    const [params] = useSearchParams();
    const patente = params.get("bus");

    // null = cargando, [] = no hay tipos configurados; error = no se pudieron obtener
    const [tipos, setTipos] = useState(null);
    const [errorTipos, setErrorTipos] = useState(false);

    // Tipo que se está generando ahora (null = ninguno): mientras tanto los botones
    // quedan bloqueados, para que un doble toque no cree dos órdenes.
    const [generando, setGenerando] = useState(null);
    const [aviso, setAviso] = useState(null);
    const temporizador = useRef(null);

    const mostrarAviso = (texto, tipo = "info") => {
        clearTimeout(temporizador.current);
        setAviso({ texto, tipo });
        temporizador.current = setTimeout(() => setAviso(null), tipo === "error" ? 6000 : 4000);
    };

    useEffect(() => () => clearTimeout(temporizador.current), []);

    // Aviso grande de "Pago recibido" (además del sonido y la voz), para no tener que revisar la tabla.
    // Se va solo a los 6 segundos o al tocarlo.
    const [pagoRecibido, setPagoRecibido] = useState(null);
    const temporizadorPago = useRef(null);
    useEffect(() => () => clearTimeout(temporizadorPago.current), []);

    const alRecibirPagos = useCallback((pagos) => {
        anunciarPagos(pagos);
        clearTimeout(temporizadorPago.current);
        setPagoRecibido({ cantidad: pagos.length, total: pagos.reduce((suma, p) => suma + p.monto, 0), clave: pagos[0].id });
        temporizadorPago.current = setTimeout(() => setPagoRecibido(null), 6000);
    }, []);

    // El navegador solo deja sonar audio después de que se toca la página: el primer toque lo prepara.
    useEffect(() => {
        window.addEventListener('pointerdown', prepararAudio);
        window.addEventListener('keydown', prepararAudio);
        return () => {
            window.removeEventListener('pointerdown', prepararAudio);
            window.removeEventListener('keydown', prepararAudio);
        };
    }, []);

    const cargarTipos = useCallback(async () => {
        setErrorTipos(false);
        setTipos(null);
        const lista = await obtenerTipos();
        if (lista === null) {
            setErrorTipos(true);
        } else {
            setTipos(lista);
        }
    }, []);

    // La configuración se lee al abrir la pantalla (o al recargarla)
    useEffect(() => {
        if (patente) cargarTipos();
    }, [patente, cargarTipos]);

    const irAQR = async (tipo) => {
        if (generando) return;

        setGenerando(tipo._id);
        const { codigo, data } = await crearPasaje(tipo._id, patente);
        setGenerando(null);

        if (!data || !data.type_response) {
            mostrarAviso((data && data.mensaje) || "No se pudo generar el QR, intenta nuevamente", "error");
            // El tipo se desactivó o ya no existe: se vuelve a leer la lista
            if (codigo === 404 || codigo === 409) cargarTipos();
            return;
        }

        // La página del QR consulta el backend por su cuenta (polling a
        // /api/orden-actual), así que si ya está abierta en otra ventana o
        // dispositivo se va a actualizar sola: aquí solo se avisa que ya salió.
        mostrarAviso(`${tipo.nombre} generado: el QR ya está en la pantalla del bus`);
    };

    if (!patente) {
        return (
            <MarcoPublico subtitulo="Dispositivo del bus">
                <section className="card">
                    <div className="hd"><h1 className="pub-h1">Falta indicar el bus</h1></div>
                    <p className="pub-nota">Abre esta página con la patente del bus en la dirección, por ejemplo: <code>/?bus=AB1234</code></p>
                </section>
            </MarcoPublico>
        );
    }

    let contenido;
    if (errorTipos) {
        contenido = (
            <div className="pub-estado" role="alert">
                <p className="pub-nota">No se pudieron cargar los tipos de pasaje. Revisa la conexión e intenta de nuevo.</p>
                <button className="btn" onClick={cargarTipos}>Reintentar</button>
            </div>
        );
    } else if (tipos === null) {
        contenido = <p className="pub-nota" role="status">Cargando tipos de pasaje…</p>;
    } else if (tipos.length === 0) {
        contenido = (
            <div className="pub-estado">
                <p className="pub-nota">No hay tipos de pasaje configurados.</p>
                <p className="pub-nota">Pide al administrador que active al menos uno en el panel.</p>
            </div>
        );
    } else {
        contenido = (
            <div className="pub-tiles">
                {tipos.map((tipo) => (
                    <button key={tipo._id} className="btn pub-tile" disabled={generando !== null}
                        aria-busy={generando === tipo._id} onClick={() => irAQR(tipo)}>
                        <span className="pub-tile-nombre">{tipo.nombre}</span>
                        <span className="pub-tile-precio">{generando === tipo._id ? "Generando…" : money(Number(tipo.precio))}</span>
                    </button>
                ))}
            </div>
        );
    }

    return (
        <MarcoPublico subtitulo="Dispositivo del bus" patente={patente} aviso={aviso}>
            {/* La región existe siempre, para que los lectores de pantalla anuncien el aviso apenas aparece */}
            <div className="pub-pago-capa" role="alert">
                {pagoRecibido && (
                    <button key={pagoRecibido.clave} type="button" className="pub-pago-ok"
                        onClick={() => setPagoRecibido(null)} title="Tocar para cerrar">
                        <span className="pub-pago-ok-icono" aria-hidden="true">✓</span>
                        <span className="pub-pago-ok-texto">
                            <b>{pagoRecibido.cantidad === 1 ? "Pago recibido" : `${pagoRecibido.cantidad} pagos recibidos`}</b>
                            <span>{money(pagoRecibido.total)}</span>
                        </span>
                    </button>
                )}
            </div>

            <section className="card">
                <div className="hd">
                    <h1 className="pub-h1">Generar pasaje</h1>
                    <small>El QR aparece en la pantalla del bus</small>
                </div>
                {contenido}
            </section>

            <TablaBoletosComponent patente={patente} onPagosNuevos={alRecibirPagos} />
        </MarcoPublico>
    );
};
