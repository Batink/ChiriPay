import * as api from './api';
import { leerToken, guardarSesion, borrarSesion, EVENTO_SESION_EXPIRADA } from './sesion';

const respuesta = (cuerpo, status = 200) => Promise.resolve({
  ok: status >= 200 && status < 300,
  status,
  json: () => Promise.resolve(cuerpo),
});

beforeEach(() => localStorage.clear());
afterEach(() => {
  delete global.fetch;
});

test('leerToken: solo devuelve una sesión que no venció', () => {
  expect(leerToken()).toBeNull();
  guardarSesion('tok', Date.now() + 60000);
  expect(leerToken()).toBe('tok');
  guardarSesion('viejo', Date.now() - 1);
  expect(leerToken()).toBeNull();
  localStorage.setItem('cp-sesion', '{malo');
  expect(leerToken()).toBeNull();
  borrarSesion();
  expect(localStorage.getItem('cp-sesion')).toBeNull();
});

test('login guarda el token que entrega el backend', async () => {
  const expira = Date.now() + 8 * 3600 * 1000;
  global.fetch = jest.fn(() => respuesta({ status: 'éxito', token: 'abc.def', expira }));

  await api.login('mi clave');

  const [url, opciones] = global.fetch.mock.calls[0];
  expect(url).toMatch(/\/sesion$/);
  expect(opciones.method).toBe('POST');
  expect(JSON.parse(opciones.body)).toEqual({ clave: 'mi clave' });
  expect(opciones.headers.Authorization).toBeUndefined();
  expect(leerToken()).toBe('abc.def');
});

test('contraseña incorrecta: error del backend y sin evento de sesión vencida', async () => {
  global.fetch = jest.fn(() => respuesta({ status: 'error', mensaje: 'Contraseña incorrecta' }, 401));
  const oyente = jest.fn();
  window.addEventListener(EVENTO_SESION_EXPIRADA, oyente);

  await expect(api.login('mal')).rejects.toMatchObject({ message: 'Contraseña incorrecta', fromServer: true });
  expect(oyente).not.toHaveBeenCalled();
  expect(leerToken()).toBeNull();
  window.removeEventListener(EVENTO_SESION_EXPIRADA, oyente);
});

test('las peticiones del panel llevan el token', async () => {
  guardarSesion('tok123', Date.now() + 60000);
  global.fetch = jest.fn(() => respuesta({ status: 'éxito', tipos: [] }));
  await api.getTypes();
  expect(global.fetch.mock.calls[0][1].headers.Authorization).toBe('Bearer tok123');
});

test('un 401 con sesión la borra y avisa al panel', async () => {
  guardarSesion('tok123', Date.now() + 60000);
  global.fetch = jest.fn(() => respuesta({ status: 'error', mensaje: 'Inicia sesión' }, 401));
  const oyente = jest.fn();
  window.addEventListener(EVENTO_SESION_EXPIRADA, oyente);

  await expect(api.getTypes()).rejects.toThrow('Inicia sesión');
  expect(oyente).toHaveBeenCalledTimes(1);
  expect(leerToken()).toBeNull();
  window.removeEventListener(EVENTO_SESION_EXPIRADA, oyente);
});
