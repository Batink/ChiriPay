import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import * as api from '../services/api';
import { getSpan } from '../utils';

const AdminContext = createContext(null);

export function useAdmin() {
  const ctx = useContext(AdminContext);
  if (!ctx) throw new Error('useAdmin debe usarse dentro de <AdminProvider>');
  return ctx;
}

const DEFAULT_FILTERS = { range: '7', from: '', to: '', driverId: '', busId: '' };

const readTheme = () => {
  try {
    return localStorage.getItem('cp-theme') || 'dark';
  } catch {
    return 'dark';
  }
};

export function AdminProvider({ children, onLogout }) {
  const [theme, setTheme] = useState(readTheme);
  const [filters, setFilters] = useState(DEFAULT_FILTERS);
  const [config, setConfig] = useState(null); // { types, drivers, buses, driverPct, banks, accountTypes }
  const [view, setView] = useState({ tickets: [], span: getSpan(DEFAULT_FILTERS), filters: DEFAULT_FILTERS });
  const [error, setError] = useState(false);
  const [toastMsg, setToastMsg] = useState('');
  const timer = useRef();

  const notify = useCallback((msg) => {
    setToastMsg(msg);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setToastMsg(''), 2400);
  }, []);

  // Tema: lo aplica Layout en su contenedor (data-theme); aquí solo se recuerda entre visitas.
  useEffect(() => {
    try {
      localStorage.setItem('cp-theme', theme);
    } catch {
      /* sin almacenamiento disponible */
    }
  }, [theme]);

  // Configuración: tipos de pasaje, choferes, buses, reparto y lista de bancos.
  useEffect(() => {
    Promise.all([api.getTypes(), api.getDrivers(), api.getBuses(), api.getDriverPct(), api.getBanks()])
      .then(([types, drivers, buses, driverPct, { banks, accountTypes }]) =>
        setConfig({ types, drivers, buses, driverPct, banks, accountTypes }))
      .catch(() => setError(true));
  }, []);

  // Boletos: se vuelven a pedir cada vez que cambia un filtro.
  useEffect(() => {
    let stale = false;
    const span = getSpan(filters);
    api
      .getTickets({ from: span[0], to: span[1], driverId: filters.driverId, busId: filters.busId })
      .then((tickets) => !stale && setView({ tickets, span, filters }))
      .catch(() => !stale && notify('No se pudieron cargar los boletos. Intenta de nuevo.'));
    return () => {
      stale = true;
    };
  }, [filters, notify]);

  /** Ejecuta una escritura; avisa el resultado y devuelve su valor (o null si falló). */
  const run = async (fn, okMsg) => {
    try {
      const value = await fn();
      notify(typeof okMsg === 'function' ? okMsg(value) : okMsg); // okMsg puede depender del resultado
      return value;
    } catch (e) {
      // Si el backend explicó el problema (ej: patente duplicada) se muestra tal cual.
      notify(e.fromServer ? e.message : 'No se pudo guardar. Revisa tu conexión e intenta de nuevo.');
      return null;
    }
  };

  /** Una lectura con aviso si falla (sin aviso de éxito). Devuelve el valor o null. */
  const read = async (fn, failMsg) => {
    try {
      return await fn();
    } catch (e) {
      notify(e.fromServer ? e.message : failMsg);
      return null;
    }
  };

  const value = {
    theme,
    toggleTheme: () => setTheme((t) => (t === 'dark' ? 'light' : 'dark')),
    filters,
    updateFilters: (patch) => setFilters((f) => ({ ...f, ...patch })),
    config,
    view, // { tickets, span, filters }: los datos y el filtro con que se pidieron
    ready: config !== null,
    error,
    toastMsg,
    notify,
    logout: onLogout, // cierra la sesión del panel (AdminApp vuelve al inicio de sesión)

    // Tipos de pasaje: config.types viene en el orden de la pantalla del conductor (incluye los desactivados).
    addType: (payload) =>
      run(async () => {
        const type = await api.createType(payload);
        setConfig((c) => ({ ...c, types: [...c.types, type] })); // el backend lo deja al final
        return type;
      }, 'Tipo de pasaje creado'),

    editType: (id, payload) =>
      run(async () => {
        const type = await api.updateType(id, payload);
        setConfig((c) => ({ ...c, types: c.types.map((t) => (t.id === id ? type : t)) }));
        return type;
      }, 'Tipo de pasaje actualizado'),

    toggleType: (id, active) =>
      run(async () => {
        const type = await api.updateType(id, { active });
        setConfig((c) => ({ ...c, types: c.types.map((t) => (t.id === id ? type : t)) }));
        return type;
      }, active ? 'Tipo de pasaje activado' : 'Tipo de pasaje desactivado'),

    // Sube (-1) o baja (+1) un puesto. Se envía la lista completa en el orden nuevo.
    moveType: async (id, step) => {
      const ids = config.types.map((t) => t.id);
      const from = ids.indexOf(id);
      const to = from + step;
      if (from < 0 || to < 0 || to >= ids.length) return null; // ya está en el extremo
      [ids[from], ids[to]] = [ids[to], ids[from]];
      return run(async () => {
        const types = await api.reorderTypes(ids);
        setConfig((c) => ({ ...c, types }));
        return types;
      }, 'Orden guardado');
    },

    saveDriverPct: (pct) =>
      run(async () => {
        await api.saveDriverPct(pct);
        setConfig((c) => ({ ...c, driverPct: pct }));
        return true;
      }, 'División guardada'),

    addDriver: (payload) =>
      run(async () => {
        const driver = await api.createDriver(payload);
        setConfig((c) => ({ ...c, drivers: [driver, ...c.drivers] })); // el backend lista primero a los más nuevos
        return true;
      }, 'Chofer registrado'),

    toggleDriver: (id, active) =>
      run(async () => {
        const driver = await api.setDriverActive(id, active);
        setConfig((c) => ({ ...c, drivers: c.drivers.map((d) => (d.id === id ? driver : d)) }));
        return true;
      }, active ? 'Chofer activado' : 'Chofer desactivado'),

    editDriver: (id, payload) =>
      run(async () => {
        const driver = await api.updateDriver(id, payload);
        setConfig((c) => ({ ...c, drivers: c.drivers.map((d) => (d.id === id ? driver : d)) }));
        return true;
      }, 'Chofer actualizado'),

    // Baja lógica. El backend lo desvincula de sus buses, así que también se limpian aquí.
    removeDriver: (id) =>
      run(async () => {
        const { driver, unlinked } = await api.removeDriver(id);
        setConfig((c) => ({
          ...c,
          drivers: c.drivers.map((d) => (d.id === id ? driver : d)),
          buses: c.buses.map((b) => (String(b.driverId) === String(id) ? { ...b, driverId: null } : b)),
        }));
        return { unlinked };
      }, ({ unlinked }) =>
        unlinked > 0
          ? `Chofer dado de baja y desvinculado de ${unlinked} ${unlinked === 1 ? 'bus' : 'buses'}`
          : 'Chofer dado de baja'),

    restoreDriver: (id) =>
      run(async () => {
        const driver = await api.updateDriver(id, { removed: false });
        setConfig((c) => ({ ...c, drivers: c.drivers.map((d) => (d.id === id ? driver : d)) }));
        return true;
      }, 'Chofer reactivado'),

    addBus: (payload) =>
      run(async () => {
        const bus = await api.createBus(payload);
        setConfig((c) => ({ ...c, buses: [bus, ...c.buses] })); // el backend lista primero a los más nuevos
        return bus;
      }, 'Bus registrado'),

    editBus: (id, payload) =>
      run(async () => {
        const bus = await api.updateBus(id, payload);
        setConfig((c) => ({ ...c, buses: c.buses.map((b) => (b.id === id ? bus : b)) }));
        return true;
      }, 'Bus actualizado'),

    // Baja lógica: el bus sigue en la lista (config.buses) con active:false, así los boletos antiguos conservan su patente.
    removeBus: (id) =>
      run(async () => {
        const bus = await api.removeBus(id);
        setConfig((c) => ({ ...c, buses: c.buses.map((b) => (b.id === id ? bus : b)) }));
        return true;
      }, 'Bus dado de baja'),

    // Asignar reemplaza al chofer anterior del bus y deja activo al nuevo (el backend devuelve a ambos).
    assignDriver: (busId, driverId) =>
      run(async () => {
        const { bus, driver } = await api.assignDriver(busId, driverId);
        setConfig((c) => ({
          ...c,
          buses: c.buses.map((b) => (b.id === busId ? bus : b)),
          drivers: c.drivers.map((d) => (d.id === driverId ? driver : d)),
        }));
        return true;
      }, 'Chofer asignado'),

    unassignDriver: (busId) =>
      run(async () => {
        const bus = await api.unassignDriver(busId);
        setConfig((c) => ({ ...c, buses: c.buses.map((b) => (b.id === busId ? bus : b)) }));
        return true;
      }, 'Chofer desasignado'),

    // Liquidaciones (nómina de pagos a choferes). La lista la guarda la página; aquí solo las llamadas con aviso.
    // Las lecturas devuelven null si fallan (ya avisaron), igual que las escrituras.
    loadPayouts: () => read(() => api.getPayouts(), 'No se pudieron cargar las liquidaciones.'),
    loadPayout: (id) => read(() => api.getPayout(id), 'No se pudo cargar la liquidación.'),
    previewPayout: (to) => read(() => api.previewPayout(to), 'No se pudo calcular la liquidación.'),
    createPayout: (to) => run(() => api.createPayout(to), 'Liquidación generada'),
    markPayoutPaid: (id) => run(() => api.markPayoutPaid(id), 'Liquidación marcada como pagada'),
    cancelPayout: (id) => run(() => api.cancelPayout(id), 'Liquidación anulada: sus boletos vuelven a quedar pendientes'),

    restoreBus: (id) =>
      run(async () => {
        const bus = await api.updateBus(id, { active: true });
        setConfig((c) => ({ ...c, buses: c.buses.map((b) => (b.id === id ? bus : b)) }));
        return true;
      }, 'Bus reactivado'),
  };

  return <AdminContext.Provider value={value}>{children}</AdminContext.Provider>;
}