import React from 'react'
import { useState, useEffect, useRef } from 'react';
import { pagosNuevos } from './avisoPago';
import { money, fmtDate, fmtTime } from '../admin/utils';

// Cada 2,5 s (igual que la pantalla del QR): el aviso de pago al conductor llega casi al mismo tiempo que al pasajero.
const INTERVALO_REFRESCO_MS = 2500;
const FILAS_VISIBLES = 20; // el backend entrega los pagos del bus del más nuevo al más antiguo

// Estados de las órdenes de Mercado Pago que se conocen; cualquier otro se muestra tal cual.
const ESTADOS = { processed: "Pagado", created: "Creado", expired: "Expirado" };

// Pagos recientes del bus de este dispositivo (GET /api/pagos-bus: público, solo ese bus y solo lo que se muestra aquí).
// onPagosNuevos([{ id, monto }]) se llama cuando aparece un pago que no estaba: no con los que ya había al abrir la
// pantalla (esos ya se cobraron antes), solo con los que entran mientras está abierta.
export const TablaBoletosComponent = ({ patente, onPagosNuevos }) => {

    const [pasajes, setPasajes] = useState([]);
    const conocidos = useRef(null); // ids de órdenes pagadas ya vistas; null = todavía no llega la primera lista
    const avisar = useRef(onPagosNuevos);
    avisar.current = onPagosNuevos;

    useEffect(() => {
        if (!patente) return undefined;

        const conseguirDatos = async () => {
            try {
                const respuesta = await fetch(`http://localhost:3600/api/pagos-bus?patente=${encodeURIComponent(patente)}`);
                const data = await respuesta.json();
                const pagos = Array.isArray(data.pagos) ? data.pagos : [];
                setPasajes(pagos);
                if (conocidos.current === null) {
                    conocidos.current = new Set();
                    pagosNuevos(conocidos.current, pagos); // los de antes de abrir la pantalla no se anuncian
                } else {
                    const nuevos = pagosNuevos(conocidos.current, pagos);
                    if (nuevos.length && avisar.current) avisar.current(nuevos);
                }
            } catch (error) {
                console.error("Hubo un error al llamar la API de prueba:", error);
                // alert("Error al conectar con la API de prueba.");
            }
        };

        conocidos.current = null;
        conseguirDatos();
        const intervalo = setInterval(conseguirDatos, INTERVALO_REFRESCO_MS);
        return () => clearInterval(intervalo);
    }, [patente]);

    const recientes = pasajes.slice(0, FILAS_VISIBLES);

    return (
        <section className="card">
            <div className="hd">
                <h2>Pagos recientes</h2>
                <small>Se actualiza sola cada {String(INTERVALO_REFRESCO_MS / 1000).replace('.', ',')} segundos</small>
            </div>

            {recientes.length === 0 ? (
                <p className="empty">Todavía no hay pagos.</p>
            ) : (
                <div className="tw">
                    <table>
                        <thead>
                            <tr>
                                <th>Día</th>
                                <th>Hora</th>
                                <th className="pub-col-id">ID</th>
                                <th>Estado</th>
                                <th className="r">Monto</th>
                            </tr>
                        </thead>
                        <tbody>
                            {recientes.map((pasaje, indice) => {
                                const ts = Date.parse(pasaje.date_created);
                                const estado = pasaje.data.status;
                                const monto = Number(pasaje.data.total_paid_amount);

                                return (
                                    <tr key={pasaje._id || indice}>
                                        <td>{Number.isNaN(ts) ? "—" : fmtDate(ts)}</td>
                                        <td>{Number.isNaN(ts) ? "—" : fmtTime(ts)}</td>
                                        <td className="pub-col-id">{pasaje.data.id}</td>
                                        <td><span className={`st${estado === "processed" ? " on" : ""}`}>{ESTADOS[estado] || estado}</span></td>
                                        <td className="r">{Number.isFinite(monto) ? money(monto) : "—"}</td>
                                    </tr>
                                );
                            })}
                        </tbody>
                    </table>
                </div>
            )}
        </section>
    )
}
