import { act, render, screen, fireEvent } from '@testing-library/react';
import { ordenesPagadas, pagosNuevos, textoAviso } from './avisoPago';
import * as avisoPago from './avisoPago';
import { SeleccionPasajeComponent } from './SeleccionPasajeComponent';

jest.mock('react-router-dom', () => ({
  useSearchParams: () => [new URLSearchParams('?bus=AB1234')],
}), { virtual: true });

const fila = (id, status, monto = '700.00') => ({ _id: `${id}-${status}`, date_created: '2026-11-29T12:00:00Z', data: { id, status, total_paid_amount: monto } });

// ---------------------------------------------------------------------------
// Detección de pagos nuevos
// ---------------------------------------------------------------------------

test('solo cuentan las órdenes pagadas, una vez aunque vengan en varias filas', () => {
  const pagadas = ordenesPagadas([fila('A', 'created'), fila('A', 'processed'), fila('A', 'processed'), fila('B', 'expired'), { data: null }]);
  expect([...pagadas]).toEqual([['A', 700]]);
});

test('pagosNuevos devuelve solo lo que no se había visto', () => {
  const conocidos = new Set(['A']);
  expect(pagosNuevos(conocidos, [fila('A', 'processed'), fila('B', 'processed', '1500.00')])).toEqual([{ id: 'B', monto: 1500 }]);
  expect(pagosNuevos(conocidos, [fila('A', 'processed'), fila('B', 'processed')])).toEqual([]);
});

test('lo que dice la voz', () => {
  expect(textoAviso([{ id: 'A', monto: 700 }])).toBe('Pago recibido, 700 pesos');
  expect(textoAviso([{ id: 'A', monto: 700 }, { id: 'B', monto: 1500 }])).toBe('2 pagos recibidos, 2200 pesos');
});

// ---------------------------------------------------------------------------
// Pantalla del conductor
// ---------------------------------------------------------------------------

let pagosDelBus;
const respuesta = (cuerpo) => Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(cuerpo) });

beforeEach(() => {
  jest.useFakeTimers();
  jest.spyOn(console, 'error').mockImplementation(() => {});
  jest.spyOn(avisoPago, 'anunciarPagos').mockImplementation(() => {});
  global.fetch = jest.fn((url) => {
    if (url.endsWith('/api/pasajes')) return respuesta({ tipos: [] });
    if (url.includes('/api/pagos-bus')) return respuesta({ pagos: pagosDelBus });
    return Promise.reject(new Error(url));
  });
});
afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
  delete global.fetch;
});

// Avanza hasta la próxima consulta de la tabla y deja que lleguen las respuestas
const siguienteConsulta = async () => {
  await act(async () => {
    jest.advanceTimersByTime(2500);
  });
};

test('avisa con sonido y en pantalla cuando entra un pago nuevo, no por los que ya había', async () => {
  pagosDelBus = [fila('VIEJO', 'processed')];
  render(<SeleccionPasajeComponent />);
  await act(async () => {}); // primera carga

  expect(avisoPago.anunciarPagos).not.toHaveBeenCalled();
  expect(screen.queryByText('Pago recibido')).not.toBeInTheDocument();

  // Se genera un pasaje: primero aparece creado (no avisa) y después pagado (avisa una vez)
  pagosDelBus = [fila('NUEVO', 'created'), ...pagosDelBus];
  await siguienteConsulta();
  expect(avisoPago.anunciarPagos).not.toHaveBeenCalled();

  pagosDelBus = [fila('NUEVO', 'processed'), ...pagosDelBus];
  await siguienteConsulta();
  expect(avisoPago.anunciarPagos).toHaveBeenCalledWith([{ id: 'NUEVO', monto: 700 }]);
  expect(screen.getByRole('alert')).toHaveTextContent('Pago recibido$700');

  // En la siguiente consulta sigue en la lista, pero no se vuelve a anunciar
  await siguienteConsulta();
  expect(avisoPago.anunciarPagos).toHaveBeenCalledTimes(1);

  // Se cierra al tocarlo
  fireEvent.click(screen.getByRole('button', { name: /Pago recibido/ }));
  expect(screen.queryByText('Pago recibido')).not.toBeInTheDocument();
});

test('el aviso en pantalla se va solo a los 6 segundos', async () => {
  pagosDelBus = [];
  render(<SeleccionPasajeComponent />);
  await act(async () => {});

  pagosDelBus = [fila('A', 'processed', '500.00'), fila('B', 'processed', '1000.00')];
  await siguienteConsulta();
  expect(screen.getByRole('alert')).toHaveTextContent('2 pagos recibidos$1.500');

  await act(async () => {
    jest.advanceTimersByTime(6000);
  });
  expect(screen.queryByText('2 pagos recibidos')).not.toBeInTheDocument();
});
