import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { payoutToCsv, payoutCode, payoutFileName, PAYOUT_CSV_HEADER } from './utils';
import * as api from './services/api';
import Liquidaciones from './pages/Liquidaciones';
import ChoferesCard from './components/settings/ChoferesCard';
import { useAdmin } from './context/AdminContext';

jest.mock('./context/AdminContext', () => ({ useAdmin: jest.fn() }));

const BANKS = { bancoestado: 'BancoEstado', santander: 'Banco Santander' };
const TYPES = { vista: 'Cuenta vista / Cuenta RUT', corriente: 'Cuenta corriente' };

const ITEM = {
  driverId: 'c1', name: 'Ana Pérez', rut: '12345678-5', email: 'ana@correo.cl', bank: 'bancoestado',
  accountType: 'vista', accountNumber: '00123456', tickets: 3, sold: 3000, earned: 600, adjustments: -100, amount: 500,
};
const TO = new Date('2026-11-28T23:59:59').getTime();

// ---------------------------------------------------------------------------
// CSV
// ---------------------------------------------------------------------------

test('CSV de la nómina: plantilla genérica separada por punto y coma', () => {
  const csv = payoutToCsv({ id: '6b0c7fb8c9c21df867e15df5', to: TO, items: [ITEM] }, BANKS, TYPES);
  expect(csv.startsWith('﻿')).toBe(true); // Excel respeta las tildes
  const [header, row] = csv.slice(1).split('\r\n');
  expect(header).toBe(PAYOUT_CSV_HEADER.join(';'));
  expect(row).toBe('"12345678-5";"Ana Pérez";"BancoEstado";"Cuenta vista / Cuenta RUT";"00123456";500;"ana@correo.cl";"Pago ChiriPay L-E15DF5 hasta 28/11/2026"');
});

test('código de la liquidación en el nombre del archivo', () => {
  expect(payoutCode('6b0c7fb8c9c21df867e15df5')).toBe('L-E15DF5');
  expect(payoutCode(null)).toBe('');
  expect(payoutFileName({ id: '6b0c7fb8c9c21df867e15df5', to: TO })).toBe('nomina_choferes_L-E15DF5_2026-11-28.csv');
});

test('CSV: una celda que parece fórmula no se ejecuta en Excel', () => {
  const csv = payoutToCsv({ to: TO, items: [{ ...ITEM, name: '=HYPERLINK("http://x")', email: '+1' }] }, BANKS, TYPES);
  expect(csv).toContain(`"'=HYPERLINK(""http://x"")"`);
  expect(csv).toContain(`"'+1"`);
});

// ---------------------------------------------------------------------------
// api.js
// ---------------------------------------------------------------------------

test('toPayout traduce la liquidación del backend', () => {
  const p = api.toPayout({
    _id: 'L1', hasta: '2026-11-28T23:59:59.000Z', estado: 'generada', total: 500, cantidad_boletos: 3,
    fecha: '2026-11-29T10:00:00.000Z', fecha_pago: null,
    items: [{ choferId: 'c1', nombre: 'Ana Pérez', rut: '12345678-5', correo: 'ana@correo.cl', banco: 'bancoestado', tipo_cuenta: 'vista', numero_cuenta: '00123456', boletos: 3, monto_vendido: 3000, monto_ganado: 600, ajustes: -100, monto_a_pagar: 500 }],
    pendientes: [{ choferId: 'c2', nombre: 'Luis', monto_a_pagar: 200, motivo: 'Faltan sus datos bancarios' }],
  });
  expect(p).toMatchObject({ id: 'L1', status: 'generada', total: 500, tickets: 3, paidAt: null });
  expect(p.items[0]).toEqual(ITEM);
  expect(p.pending).toEqual([{ driverId: 'c2', name: 'Luis', amount: 200, reason: 'Faltan sus datos bancarios' }]);
  // La lista no trae detalle
  expect(api.toPayout({ _id: 'L1', hasta: '2026-11-28T00:00:00Z', estado: 'pagada' }).items).toBeUndefined();
});

test('crear chofer manda los datos bancarios y omite la cuenta de MP vacía', async () => {
  global.fetch = jest.fn(() => Promise.resolve({ ok: true, status: 201, json: () => Promise.resolve({ chofer: { _id: 'c9', nombre: 'Ana' } }) }));
  await api.createDriver({ name: 'Ana', rut: '1-9', email: 'a@b.cl', account: '', bank: 'santander', accountType: 'corriente', accountNumber: '123' });
  expect(JSON.parse(global.fetch.mock.calls[0][1].body)).toEqual({
    nombre: 'Ana', rut: '1-9', correo: 'a@b.cl', banco: 'santander', tipo_cuenta: 'corriente', numero_cuenta: '123',
  });
  delete global.fetch;
});

// ---------------------------------------------------------------------------
// Página de liquidaciones
// ---------------------------------------------------------------------------

let acciones;
const montarPagina = (payouts = []) => {
  acciones = {
    loadPayouts: jest.fn(async () => payouts),
    loadPayout: jest.fn(async (id) => ({ id, to: TO, status: 'generada', total: 500, tickets: 3, items: [ITEM] })),
    previewPayout: jest.fn(async (to) => ({ id: null, to, status: 'vista previa', total: 500, tickets: 3, items: [ITEM], pending: [{ driverId: 'c2', name: 'Luis', amount: 200, reason: 'Faltan sus datos bancarios' }] })),
    createPayout: jest.fn(async (to) => ({ id: 'L9', to, status: 'generada', total: 500, tickets: 3, items: [ITEM] })),
    markPayoutPaid: jest.fn(async () => ({})),
    cancelPayout: jest.fn(async () => ({})),
  };
  useAdmin.mockReturnValue({ config: { banks: BANKS, accountTypes: TYPES }, ...acciones });
  return render(<Liquidaciones />);
};

beforeEach(() => {
  global.URL.createObjectURL = jest.fn(() => 'blob:x');
  global.URL.revokeObjectURL = jest.fn();
  jest.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
});
afterEach(() => jest.restoreAllMocks());

test('carga la lista una sola vez (sin pedirla en bucle)', async () => {
  montarPagina([]);
  expect(await screen.findByText('Todavía no hay liquidaciones.')).toBeInTheDocument();
  await new Promise((r) => setTimeout(r, 50));
  expect(acciones.loadPayouts).toHaveBeenCalledTimes(1);
});

test('vista previa con pendientes, y generar descarga el CSV', async () => {
  montarPagina([]);
  fireEvent.click(screen.getByRole('button', { name: 'Calcular' }));

  expect(await screen.findByText('Ana Pérez')).toBeInTheDocument();
  expect(screen.getByText(/Luis \(\$200\): Faltan sus datos bancarios/)).toBeInTheDocument();
  expect(acciones.previewPayout).toHaveBeenCalledTimes(1);

  fireEvent.click(screen.getByRole('button', { name: /Generar liquidación/ }));
  await waitFor(() => expect(acciones.createPayout).toHaveBeenCalledTimes(1));
  await waitFor(() => expect(HTMLAnchorElement.prototype.click).toHaveBeenCalledTimes(1));
  expect(acciones.loadPayouts).toHaveBeenCalledTimes(2); // se recarga la lista
});

test('una generada se puede marcar pagada o anular (con confirmación); una pagada no', async () => {
  const confirmar = jest.spyOn(window, 'confirm').mockReturnValue(true);
  montarPagina([
    { id: 'L1', to: TO, status: 'generada', total: 500, tickets: 3, createdAt: TO, paidAt: null },
    { id: 'L0', to: TO, status: 'pagada', total: 900, tickets: 5, createdAt: TO, paidAt: TO },
  ]);

  expect(await screen.findAllByRole('button', { name: 'CSV' })).toHaveLength(2);
  expect(screen.getByText('L-L1')).toBeInTheDocument(); // código de la liquidación en la lista
  expect(screen.getAllByRole('button', { name: 'Marcar pagada' })).toHaveLength(1);
  expect(screen.getAllByRole('button', { name: 'Anular' })).toHaveLength(1);

  fireEvent.click(screen.getByRole('button', { name: 'Marcar pagada' }));
  await waitFor(() => expect(acciones.markPayoutPaid).toHaveBeenCalledWith('L1'));
  // Mientras se guarda y se recarga la lista, los botones quedan bloqueados
  await waitFor(() => expect(screen.getByRole('button', { name: 'Anular' })).toBeEnabled());

  fireEvent.click(screen.getByRole('button', { name: 'Anular' }));
  await waitFor(() => expect(acciones.cancelPayout).toHaveBeenCalledWith('L1'));
  expect(confirmar).toHaveBeenCalledTimes(2);
});

test('si no confirma, no marca como pagada', async () => {
  jest.spyOn(window, 'confirm').mockReturnValue(false);
  montarPagina([{ id: 'L1', to: TO, status: 'generada', total: 500, tickets: 3, createdAt: TO, paidAt: null }]);
  fireEvent.click(await screen.findByRole('button', { name: 'Marcar pagada' }));
  expect(acciones.markPayoutPaid).not.toHaveBeenCalled();
});

// ---------------------------------------------------------------------------
// Registro del chofer
// ---------------------------------------------------------------------------

test('los menús de banco y tipo de cuenta muestran la lista del backend', () => {
  useAdmin.mockReturnValue({
    config: { banks: BANKS, accountTypes: TYPES, drivers: [] },
    addDriver: jest.fn(), editDriver: jest.fn(), toggleDriver: jest.fn(), removeDriver: jest.fn(), restoreDriver: jest.fn(),
  });
  render(<ChoferesCard />);
  const opciones = (label) => [...screen.getByLabelText(label).options].map((o) => o.textContent);
  expect(opciones('Banco del chofer')).toEqual(['Banco…', 'BancoEstado', 'Banco Santander']);
  expect(opciones('Tipo de cuenta del chofer')).toEqual(['Tipo de cuenta…', 'Cuenta vista / Cuenta RUT', 'Cuenta corriente']);
});

test('el registro del chofer pide banco, tipo y número de cuenta; avisa si faltan', async () => {
  const addDriver = jest.fn(async () => true);
  useAdmin.mockReturnValue({
    config: {
      banks: BANKS, accountTypes: TYPES,
      drivers: [{ id: 'c1', name: 'Luis', rut: '12345678-5', email: 'l@c.cl', account: '', bank: '', accountType: '', accountNumber: '', active: true, removed: false }],
    },
    addDriver, editDriver: jest.fn(), toggleDriver: jest.fn(), removeDriver: jest.fn(), restoreDriver: jest.fn(),
  });
  render(<ChoferesCard />);

  expect(screen.getByText('Sin datos bancarios')).toBeInTheDocument();

  fireEvent.change(screen.getByLabelText('Nombre del chofer'), { target: { value: 'Ana Pérez' } });
  fireEvent.change(screen.getByLabelText('RUT del chofer'), { target: { value: '12.345.678-5' } });
  fireEvent.change(screen.getByLabelText('Correo del chofer'), { target: { value: 'ana@correo.cl' } });
  fireEvent.change(screen.getByLabelText('Banco del chofer'), { target: { value: 'santander' } });
  fireEvent.change(screen.getByLabelText('Tipo de cuenta del chofer'), { target: { value: 'corriente' } });
  fireEvent.change(screen.getByLabelText('Número de cuenta bancaria del chofer'), { target: { value: '0012-345' } });
  fireEvent.click(screen.getByRole('button', { name: 'Registrar chofer' }));

  await waitFor(() => expect(addDriver).toHaveBeenCalledWith({
    name: 'Ana Pérez', rut: '12.345.678-5', email: 'ana@correo.cl',
    bank: 'santander', accountType: 'corriente', accountNumber: '0012-345',
  }));
  expect(screen.getByLabelText('Banco del chofer')).toBeRequired();
  // La cuenta de Mercado Pago ya no se pide (ni se manda: editar no la borra)
  expect(screen.queryByLabelText(/Mercado Pago/)).not.toBeInTheDocument();
  expect(addDriver.mock.calls[0][0]).not.toHaveProperty('account');
});
