// Aviso al conductor cuando entra un pago: detecta los pagos nuevos en la lista del bus y los anuncia con un
// sonido, una voz ("Pago recibido, 700 pesos") y una vibración, además del aviso en pantalla.

/** Órdenes pagadas de la lista que entrega /api/pagos-bus: id de la orden → monto.
    Una misma orden puede venir en varias filas (un aviso de Mercado Pago por cada cambio de estado). */
export const ordenesPagadas = (pagos) => {
    const pagadas = new Map();
    for (const pago of Array.isArray(pagos) ? pagos : []) {
        const data = pago && pago.data;
        if (!data || data.status !== 'processed' || !data.id) continue;
        const monto = Number(data.total_paid_amount);
        pagadas.set(String(data.id), Number.isFinite(monto) ? monto : 0);
    }
    return pagadas;
};

/** Pagos que no estaban en `conocidos` (Set de ids). Agrega los nuevos a `conocidos` y los devuelve: [{ id, monto }]. */
export const pagosNuevos = (conocidos, pagos) => {
    const nuevos = [];
    for (const [id, monto] of ordenesPagadas(pagos)) {
        if (conocidos.has(id)) continue;
        conocidos.add(id);
        nuevos.push({ id, monto });
    }
    return nuevos;
};

/* ---------- Sonido ----------
   Los navegadores no dejan sonar nada hasta que la persona toca la página una vez. El conductor siempre toca un
   botón para generar el pasaje, así que con ese primer toque se prepara el audio y desde ahí los avisos suenan. */
let contextoAudio = null;

export const prepararAudio = () => {
    try {
        const Contexto = window.AudioContext || window.webkitAudioContext;
        if (!Contexto) return;
        if (!contextoAudio) contextoAudio = new Contexto();
        if (contextoAudio.state === 'suspended') contextoAudio.resume();
    } catch {
        /* sin audio: queda el aviso en pantalla */
    }
};

// Dos notas cortas que suben (Do–Sol): suena a "listo" y se distingue del ruido del bus.
const tocarCampanilla = () => {
    if (!contextoAudio || contextoAudio.state !== 'running') return;
    const ahora = contextoAudio.currentTime;
    [[523.25, 0], [783.99, 0.16]].forEach(([frecuencia, retraso]) => {
        const oscilador = contextoAudio.createOscillator();
        const volumen = contextoAudio.createGain();
        oscilador.type = 'sine';
        oscilador.frequency.value = frecuencia;
        volumen.gain.setValueAtTime(0.0001, ahora + retraso);
        volumen.gain.exponentialRampToValueAtTime(0.5, ahora + retraso + 0.02);
        volumen.gain.exponentialRampToValueAtTime(0.0001, ahora + retraso + 0.45);
        oscilador.connect(volumen).connect(contextoAudio.destination);
        oscilador.start(ahora + retraso);
        oscilador.stop(ahora + retraso + 0.5);
    });
};

// Lo que dice la voz: "Pago recibido, 700 pesos" o "3 pagos recibidos, 2100 pesos".
export const textoAviso = (pagos) => {
    const total = Math.round(pagos.reduce((suma, p) => suma + p.monto, 0));
    const cabecera = pagos.length === 1 ? 'Pago recibido' : `${pagos.length} pagos recibidos`;
    return `${cabecera}, ${total} pesos`;
};

const decir = (texto) => {
    try {
        const voz = window.speechSynthesis;
        if (!voz || typeof window.SpeechSynthesisUtterance !== 'function') return;
        const frase = new window.SpeechSynthesisUtterance(texto);
        frase.lang = 'es-CL';
        frase.rate = 1.05;
        voz.cancel(); // si quedaba un aviso anterior a medias, se dice solo el último
        voz.speak(frase);
    } catch {
        /* sin voz: quedan el sonido y el aviso en pantalla */
    }
};

/** Anuncia los pagos: campanilla, voz (un poco después, para no taparse) y vibración si el equipo la tiene. */
export const anunciarPagos = (pagos) => {
    if (!pagos.length) return;
    tocarCampanilla();
    setTimeout(() => decir(textoAviso(pagos)), 600);
    try {
        if (navigator.vibrate) navigator.vibrate([120, 80, 120]);
    } catch {
        /* sin vibración */
    }
};
