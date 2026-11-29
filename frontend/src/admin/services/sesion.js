/*
 * Sesión del panel: el token que entrega POST /api/sesion se guarda en localStorage hasta que vence (8 horas).
 * api.js lo manda en cada petición (Authorization: Bearer). Si el backend responde 401, se borra y se avisa
 * con el evento EVENTO_SESION_EXPIRADA para volver a la pantalla de inicio de sesión.
 */
const CLAVE = 'cp-sesion';
export const EVENTO_SESION_EXPIRADA = 'cp-sesion-expirada';

/** Token vigente, o null si no hay sesión o ya venció. */
export function leerToken() {
  try {
    const sesion = JSON.parse(localStorage.getItem(CLAVE) || 'null');
    if (sesion && typeof sesion.token === 'string' && Number(sesion.expira) > Date.now()) return sesion.token;
  } catch {
    /* sin almacenamiento o dato corrupto: sin sesión */
  }
  return null;
}

export function guardarSesion(token, expira) {
  try {
    localStorage.setItem(CLAVE, JSON.stringify({ token, expira }));
  } catch {
    /* sin almacenamiento: la sesión no sobrevive a recargar la página */
  }
}

export function borrarSesion() {
  try {
    localStorage.removeItem(CLAVE);
  } catch {
    /* nada que borrar */
  }
}

/** El backend rechazó la sesión: se borra y se avisa al panel. */
export function sesionExpirada() {
  borrarSesion();
  window.dispatchEvent(new Event(EVENTO_SESION_EXPIRADA));
}
