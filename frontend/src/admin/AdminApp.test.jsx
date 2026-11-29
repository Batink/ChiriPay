import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import AdminApp from './AdminApp';
import { guardarSesion, leerToken, EVENTO_SESION_EXPIRADA } from './services/sesion';

// Jest 27 (react-scripts 5) no resuelve react-router-dom 7: se simula lo que importan AdminApp y Layout.
jest.mock('react-router-dom', () => ({
  Routes: ({ children }) => children,
  Route: () => null,
  Navigate: () => null,
  NavLink: () => null,
  Outlet: () => null,
  useLocation: () => ({ pathname: '/admin' }),
}), { virtual: true });

// El panel en sí no se prueba aquí: solo si se muestra o no, y que recibe cómo cerrar la sesión.
let mockLogout;
jest.mock('./context/AdminContext', () => ({
  AdminProvider: ({ onLogout }) => {
    mockLogout = onLogout;
    return <p>Panel cargado</p>;
  },
}));

const respuesta = (cuerpo, status = 200) => Promise.resolve({
  ok: status >= 200 && status < 300, status, json: () => Promise.resolve(cuerpo),
});

beforeEach(() => localStorage.clear());
afterEach(() => {
  delete global.fetch;
});

test('sin sesión muestra el inicio de sesión y no carga el panel', () => {
  render(<AdminApp />);
  expect(screen.getByLabelText('Contraseña')).toBeInTheDocument();
  expect(screen.queryByText('Panel cargado')).not.toBeInTheDocument();
});

test('con la contraseña correcta entra al panel', async () => {
  global.fetch = jest.fn(() => respuesta({ status: 'éxito', token: 'tok', expira: Date.now() + 60000 }));
  render(<AdminApp />);

  fireEvent.change(screen.getByLabelText('Contraseña'), { target: { value: 'mi clave' } });
  fireEvent.click(screen.getByRole('button', { name: 'Entrar' }));

  expect(await screen.findByText('Panel cargado')).toBeInTheDocument();
  expect(leerToken()).toBe('tok');
});

test('con la contraseña incorrecta muestra el error y sigue en el inicio de sesión', async () => {
  global.fetch = jest.fn(() => respuesta({ status: 'error', mensaje: 'Contraseña incorrecta' }, 401));
  render(<AdminApp />);

  fireEvent.change(screen.getByLabelText('Contraseña'), { target: { value: 'mal' } });
  fireEvent.click(screen.getByRole('button', { name: 'Entrar' }));

  expect(await screen.findByRole('alert')).toHaveTextContent('Contraseña incorrecta');
  expect(screen.getByLabelText('Contraseña')).toHaveValue('');
  expect(screen.queryByText('Panel cargado')).not.toBeInTheDocument();
});

test('sin conexión muestra un mensaje claro', async () => {
  global.fetch = jest.fn(() => Promise.reject(new Error('sin red')));
  render(<AdminApp />);
  fireEvent.change(screen.getByLabelText('Contraseña'), { target: { value: 'x' } });
  fireEvent.click(screen.getByRole('button', { name: 'Entrar' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('No se pudo conectar');
});

test('con sesión guardada entra directo; si vence vuelve al inicio con aviso', async () => {
  guardarSesion('tok', Date.now() + 60000);
  render(<AdminApp />);
  expect(screen.getByText('Panel cargado')).toBeInTheDocument();

  act(() => { window.dispatchEvent(new Event(EVENTO_SESION_EXPIRADA)); });
  expect(await screen.findByText(/Tu sesión venció/)).toBeInTheDocument();
  expect(screen.getByLabelText('Contraseña')).toBeInTheDocument();
});

test('cerrar sesión borra el token y vuelve al inicio', async () => {
  guardarSesion('tok', Date.now() + 60000);
  render(<AdminApp />);
  act(() => { mockLogout(); });
  await waitFor(() => expect(screen.getByLabelText('Contraseña')).toBeInTheDocument());
  expect(leerToken()).toBeNull();
});
