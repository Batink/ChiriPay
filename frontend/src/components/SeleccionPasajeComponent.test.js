import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { SeleccionPasajeComponent } from './SeleccionPasajeComponent';

// Jest 27 (react-scripts 5) no resuelve el campo "exports" de react-router-dom 7,
// así que se simula lo único que usa el componente: la patente en ?bus=.
let mockBusqueda = '';
jest.mock('react-router-dom', () => ({
  useSearchParams: () => [new URLSearchParams(mockBusqueda)],
}), { virtual: true });

// Respuesta de fetch falsa
const respuesta = (cuerpo, status = 200) => Promise.resolve({
  ok: status >= 200 && status < 300,
  status,
  json: () => Promise.resolve(cuerpo),
});

const TIPOS = [
  { _id: 'a1', nombre: 'Pasaje Escolar', precio: 500 },
  { _id: 'a2', nombre: 'Adulto Mayor', precio: 1000 },
  { _id: 'a3', nombre: 'Pasaje Adulto', precio: 1500 },
];

// Simula el backend: /pasajes según la prueba, /pagos vacío (tabla de abajo) y /pasaje con `venta`.
const simularBackend = ({ pasajes, venta } = {}) => {
  global.fetch = jest.fn((url) => {
    if (url.endsWith('/api/pasajes')) return pasajes ? pasajes() : respuesta({ status: 'éxito', tipos: TIPOS });
    if (url.includes('/api/pagos-bus?patente=AB1234')) return respuesta({ pagos: [] });
    if (url.endsWith('/api/pasaje')) return venta ? venta() : respuesta({ id: 'ORD1', type_response: { qr_data: 'x' } });
    return Promise.reject(new Error(`URL inesperada: ${url}`));
  });
};

const montar = (busqueda = '?bus=AB1234') => {
  mockBusqueda = busqueda;
  return render(<SeleccionPasajeComponent />);
};

const ventas = () => global.fetch.mock.calls.filter(([url]) => url.endsWith('/api/pasaje'));

beforeEach(() => {
  jest.spyOn(console, 'log').mockImplementation(() => {});
  jest.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => jest.restoreAllMocks());

test('muestra un botón por tipo, con nombre y precio, en el orden recibido', async () => {
  simularBackend();
  montar();

  expect(screen.getByText(/Cargando tipos de pasaje/)).toBeInTheDocument();

  const botones = await screen.findAllByRole('button', { name: /\$/ });
  expect(botones.map((b) => b.textContent)).toEqual([
    'Pasaje Escolar$500',
    'Adulto Mayor$1.000',
    'Pasaje Adulto$1.500',
  ]);
});

test('vende el tipo elegido enviando su ID y la patente, sin precio', async () => {
  simularBackend();
  montar();

  fireEvent.click(await screen.findByRole('button', { name: /Adulto Mayor/ }));

  await waitFor(() => expect(ventas()).toHaveLength(1));
  const [, opciones] = ventas()[0];
  expect(opciones.method).toBe('POST');
  expect(JSON.parse(opciones.body)).toEqual({ patente: 'AB1234', tipoPasajeId: 'a2' });
  expect(await screen.findByText(/Adulto Mayor generado/)).toBeInTheDocument();
});

test('mientras se genera, los botones quedan bloqueados (sin doble orden)', async () => {
  let terminar;
  simularBackend({ venta: () => new Promise((ok) => { terminar = () => ok({ ok: true, status: 200, json: () => Promise.resolve({ type_response: {} }) }); }) });
  montar();

  const boton = await screen.findByRole('button', { name: /Pasaje Escolar/ });
  fireEvent.click(boton);
  expect(await screen.findByText('Generando…')).toBeInTheDocument();
  screen.getAllByRole('button', { name: /\$|Generando/ }).forEach((b) => expect(b).toBeDisabled());
  fireEvent.click(boton);
  expect(ventas()).toHaveLength(1);

  terminar();
  await waitFor(() => expect(screen.queryByText('Generando…')).not.toBeInTheDocument());
});

test('lista vacía: avisa que no hay tipos configurados', async () => {
  simularBackend({ pasajes: () => respuesta({ status: 'éxito', tipos: [] }) });
  montar();
  expect(await screen.findByText('No hay tipos de pasaje configurados.')).toBeInTheDocument();
});

test('error de conexión: muestra el error y permite reintentar', async () => {
  let intentos = 0;
  simularBackend({
    pasajes: () => (++intentos === 1 ? Promise.reject(new Error('sin red')) : respuesta({ status: 'éxito', tipos: TIPOS })),
  });
  montar();

  expect(await screen.findByText(/No se pudieron cargar los tipos de pasaje/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }));
  expect(await screen.findByRole('button', { name: /Pasaje Escolar/ })).toBeInTheDocument();
});

test('respuesta inválida: se trata como error', async () => {
  simularBackend({ pasajes: () => respuesta({ status: 'error', mensaje: 'falló' }, 500) });
  montar();
  expect(await screen.findByText(/No se pudieron cargar los tipos de pasaje/)).toBeInTheDocument();
});

test('tipo desactivado al vender: muestra el motivo y vuelve a cargar la lista', async () => {
  let lecturas = 0;
  simularBackend({
    pasajes: () => (++lecturas === 1
      ? respuesta({ status: 'éxito', tipos: TIPOS })
      : respuesta({ status: 'éxito', tipos: TIPOS.filter((t) => t._id !== 'a2') })),
    venta: () => respuesta({ status: 'error', mensaje: 'El tipo de pasaje está desactivado' }, 409),
  });
  montar();

  fireEvent.click(await screen.findByRole('button', { name: /Adulto Mayor/ }));

  expect(await screen.findByText('El tipo de pasaje está desactivado')).toBeInTheDocument();
  await waitFor(() => expect(screen.queryByRole('button', { name: /Adulto Mayor/ })).not.toBeInTheDocument());
  expect(lecturas).toBe(2);
});

test('sin patente no carga tipos', () => {
  simularBackend();
  montar('');
  expect(screen.getByText('Falta indicar el bus')).toBeInTheDocument();
  expect(global.fetch).not.toHaveBeenCalled();
});
