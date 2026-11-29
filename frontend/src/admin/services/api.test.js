import * as api from './api';

const respuesta = (cuerpo, status = 200) => Promise.resolve({
  ok: status >= 200 && status < 300,
  status,
  json: () => Promise.resolve(cuerpo),
});

afterEach(() => {
  delete global.fetch;
});

test('toType traduce el tipo del backend', () => {
  expect(api.toType({ _id: 'a1', nombre: 'Pasaje Escolar', precio: 500, activo: false, orden: 2, codigo: 'PE' }))
    .toEqual({ id: 'a1', name: 'Pasaje Escolar', price: 500, active: false, order: 2 });
});

test('toTicket usa el tipo que resuelve el backend (null = Otro)', () => {
  const base = { id: 'ORD1', fecha: '2026-11-28T10:00:00.000Z', busId: 'b1', choferId: null, monto: 500, monto_chofer: 0, monto_empresa: 500 };
  expect(api.toTicket({ ...base, tipoPasajeId: 'a1' }).typeId).toBe('a1');
  expect(api.toTicket(base).typeId).toBeNull();
  expect(api.toTicket({ ...base, tipoPasajeId: 'a1' })).toEqual({
    id: 'ORD1', ts: Date.parse(base.fecha), busId: 'b1', driverId: null, typeId: 'a1',
    amount: 500, driverAmount: 0, companyAmount: 500,
  });
});

test('getTypes lee la API real (no el mock)', async () => {
  global.fetch = jest.fn(() => respuesta({ status: 'éxito', tipos: [{ _id: 'a1', nombre: 'Pasaje Escolar', precio: 500, activo: true, orden: 1 }] }));
  await expect(api.getTypes()).resolves.toEqual([{ id: 'a1', name: 'Pasaje Escolar', price: 500, active: true, order: 1 }]);
  expect(global.fetch.mock.calls[0][0]).toMatch(/\/tipos-pasaje$/);
});

test('getTickets ya no pide los tipos para clasificar', async () => {
  global.fetch = jest.fn(() => respuesta({ status: 'éxito', resultado: [] }));
  await api.getTickets({ from: 0, to: 1 });
  expect(global.fetch).toHaveBeenCalledTimes(1);
  expect(global.fetch.mock.calls[0][0]).toMatch(/\/boletos\?/);
});

test('crear, editar y reordenar envían el formato del backend', async () => {
  global.fetch = jest.fn((url, { method }) => {
    if (method === 'POST') return respuesta({ status: 'éxito', tipo: { _id: 'n1', nombre: 'Adulto Mayor', precio: 1000, activo: true, orden: 3 } }, 201);
    if (url.endsWith('/orden')) return respuesta({ status: 'éxito', tipos: [] });
    return respuesta({ status: 'éxito', tipo: { _id: 'a1', nombre: 'Pasaje Escolar', precio: 600, activo: false, orden: 1 } });
  });

  await expect(api.createType({ name: 'Adulto Mayor', price: 1000 })).resolves.toMatchObject({ id: 'n1', order: 3 });
  await expect(api.updateType('a1', { price: 600, active: false })).resolves.toMatchObject({ price: 600, active: false });
  await api.reorderTypes(['a2', 'a1']);

  const [crear, editar, ordenar] = global.fetch.mock.calls;
  expect(crear[0]).toMatch(/\/tipos-pasaje$/);
  expect(JSON.parse(crear[1].body)).toEqual({ nombre: 'Adulto Mayor', precio: 1000 });
  expect(editar[0]).toMatch(/\/tipos-pasaje\/a1$/);
  expect(editar[1].method).toBe('PUT');
  expect(JSON.parse(editar[1].body)).toEqual({ precio: 600, activo: false });
  expect(ordenar[0]).toMatch(/\/tipos-pasaje\/orden$/);
  expect(JSON.parse(ordenar[1].body)).toEqual({ ids: ['a2', 'a1'] });
});

test('el error del backend llega con su mensaje', async () => {
  global.fetch = jest.fn(() => respuesta({ status: 'error', mensaje: 'Ya existe un tipo de pasaje con ese nombre' }, 409));
  await expect(api.createType({ name: 'Escolar', price: 500 })).rejects.toMatchObject({
    message: 'Ya existe un tipo de pasaje con ese nombre',
    fromServer: true,
  });
});
