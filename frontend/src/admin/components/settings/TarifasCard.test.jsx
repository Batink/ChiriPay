import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import TarifasCard from './TarifasCard';
import { useAdmin } from '../../context/AdminContext';

jest.mock('../../context/AdminContext', () => ({ useAdmin: jest.fn() }));

const TIPOS = [
  { id: 'a1', name: 'Pasaje Escolar', price: 500, active: true, order: 1 },
  { id: 'a2', name: 'Pasaje Adulto', price: 1500, active: false, order: 2 },
];

let acciones;
beforeEach(() => {
  acciones = {
    addType: jest.fn(async (p) => ({ id: 'n1', ...p })),
    editType: jest.fn(async (id, p) => ({ id, ...p })),
    toggleType: jest.fn(async () => ({})),
    moveType: jest.fn(async () => []),
    notify: jest.fn(),
  };
  useAdmin.mockReturnValue({ config: { types: TIPOS }, ...acciones });
});
afterEach(() => jest.restoreAllMocks());

test('lista los tipos con precio y estado, incluidos los inactivos', () => {
  render(<TarifasCard />);
  expect(screen.getByText('Pasaje Escolar')).toBeInTheDocument();
  expect(screen.getByText('$500')).toBeInTheDocument();
  expect(screen.getByText('$1.500')).toBeInTheDocument();
  expect(screen.getByText('Activo')).toBeInTheDocument();
  expect(screen.getByText('Inactivo')).toBeInTheDocument();
});

test('crea un tipo nuevo con el precio como número', async () => {
  render(<TarifasCard />);
  fireEvent.change(screen.getByLabelText('Nombre del tipo de pasaje'), { target: { value: ' Adulto Mayor ' } });
  fireEvent.change(screen.getByLabelText('Precio en pesos'), { target: { value: '1000' } });
  fireEvent.click(screen.getByRole('button', { name: 'Agregar tipo' }));
  await waitFor(() => expect(acciones.addType).toHaveBeenCalledWith({ name: 'Adulto Mayor', price: 1000 }));
});

test('no envía un precio fuera de rango o con decimales', () => {
  render(<TarifasCard />);
  fireEvent.change(screen.getByLabelText('Nombre del tipo de pasaje'), { target: { value: 'Caro' } });
  for (const valor of ['60000', '10.5']) {
    fireEvent.change(screen.getByLabelText('Precio en pesos'), { target: { value: valor } });
    fireEvent.submit(screen.getByRole('button', { name: 'Agregar tipo' }).closest('form'));
  }
  expect(acciones.addType).not.toHaveBeenCalled();
  expect(acciones.notify).toHaveBeenCalledTimes(2);
});

test('edita nombre y precio de un tipo existente', async () => {
  render(<TarifasCard />);
  fireEvent.click(screen.getAllByRole('button', { name: 'Editar' })[0]);
  expect(screen.getByLabelText('Nombre del tipo de pasaje')).toHaveValue('Pasaje Escolar');
  fireEvent.change(screen.getByLabelText('Precio en pesos'), { target: { value: '600' } });
  fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }));
  await waitFor(() => expect(acciones.editType).toHaveBeenCalledWith('a1', { name: 'Pasaje Escolar', price: 600 }));
});

test('desactivar pide confirmación; activar no', async () => {
  const confirmar = jest.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true);
  render(<TarifasCard />);

  fireEvent.click(screen.getByRole('button', { name: 'Desactivar' }));
  expect(acciones.toggleType).not.toHaveBeenCalled();

  fireEvent.click(screen.getByRole('button', { name: 'Desactivar' }));
  await waitFor(() => expect(acciones.toggleType).toHaveBeenCalledWith('a1', false));

  fireEvent.click(screen.getByRole('button', { name: 'Activar' }));
  await waitFor(() => expect(acciones.toggleType).toHaveBeenCalledWith('a2', true));
  expect(confirmar).toHaveBeenCalledTimes(2);
});

test('reordenar: los extremos quedan deshabilitados y se mueve un puesto', async () => {
  render(<TarifasCard />);
  expect(screen.getByRole('button', { name: 'Subir Pasaje Escolar' })).toBeDisabled();
  expect(screen.getByRole('button', { name: 'Bajar Pasaje Adulto' })).toBeDisabled();

  fireEvent.click(screen.getByRole('button', { name: 'Bajar Pasaje Escolar' }));
  await waitFor(() => expect(acciones.moveType).toHaveBeenCalledWith('a1', 1));
});
