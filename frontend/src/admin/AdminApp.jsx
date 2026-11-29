import { useCallback, useEffect, useState } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { AdminProvider } from './context/AdminContext';
import { ADMIN_BASE } from './config';
import Layout from './components/Layout';
import Resumen from './pages/Resumen';
import Boletos from './pages/Boletos';
import Ajustes from './pages/Ajustes';
import Liquidaciones from './pages/Liquidaciones';
import Login from './pages/Login';
import { leerToken, borrarSesion, EVENTO_SESION_EXPIRADA } from './services/sesion';
import './styles/admin.css';

/**
 * Panel de administración completo (contexto, rutas y estilos).
 * Se monta con una sola línea en tus rutas:
 *   <Route path="/admin/*" element={<AdminApp />} />
 * Sin sesión muestra la pantalla de inicio de sesión; los datos se cargan recién al entrar.
 */
export default function AdminApp() {
  const [logged, setLogged] = useState(() => leerToken() !== null);
  const [notice, setNotice] = useState('');

  // El backend rechazó la sesión (venció o se cambió el secreto): de vuelta al inicio de sesión
  useEffect(() => {
    const expired = () => {
      setNotice('Tu sesión venció. Vuelve a ingresar la contraseña.');
      setLogged(false);
    };
    window.addEventListener(EVENTO_SESION_EXPIRADA, expired);
    return () => window.removeEventListener(EVENTO_SESION_EXPIRADA, expired);
  }, []);

  const logout = useCallback(() => {
    borrarSesion();
    setNotice('');
    setLogged(false);
  }, []);

  if (!logged) {
    return <Login aviso={notice} onLogin={() => { setNotice(''); setLogged(true); }} />;
  }

  return (
    <AdminProvider onLogout={logout}>
      <Routes>
        <Route element={<Layout />}>
          <Route index element={<Resumen />} />
          <Route path="boletos" element={<Boletos />} />
          <Route path="liquidaciones" element={<Liquidaciones />} />
          <Route path="ajustes" element={<Ajustes />} />
          <Route path="*" element={<Navigate to={ADMIN_BASE} replace />} />
        </Route>
      </Routes>
    </AdminProvider>
  );
}
