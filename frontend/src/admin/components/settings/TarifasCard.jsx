import { useState } from 'react';
import { useAdmin } from '../../context/AdminContext';
import { money } from '../../utils';

// Mismos límites que el backend (modelos/TipoPasaje.js): pesos enteros
const PRECIO_MIN = 1;
const PRECIO_MAX = 50000;

// Tipos de pasaje que vende cada bus, en el orden en que aparecen en la pantalla del conductor.
// No se borran (las ventas antiguas los usan): se desactivan y dejan de aparecer en el bus.
export default function TarifasCard() {
  const { config, addType, editType, toggleType, moveType, notify } = useAdmin();
  const [editingId, setEditingId] = useState(null);
  const [name, setName] = useState('');
  const [price, setPrice] = useState('');
  const [busy, setBusy] = useState(false); // una operación a la vez (evita, por ejemplo, dos reordenamientos cruzados)

  const types = config.types;

  const reset = () => {
    setEditingId(null);
    setName('');
    setPrice('');
  };

  const startEdit = (type) => {
    setEditingId(type.id);
    setName(type.name);
    setPrice(String(type.price));
  };

  const busyWhile = async (fn) => {
    setBusy(true);
    try {
      return await fn();
    } finally {
      setBusy(false);
    }
  };

  const submit = async (e) => {
    e.preventDefault();
    const amount = Number(price);
    if (!Number.isInteger(amount) || amount < PRECIO_MIN || amount > PRECIO_MAX) {
      notify(`El precio debe ser un número entero entre ${money(PRECIO_MIN)} y ${money(PRECIO_MAX)}`);
      return;
    }
    const payload = { name: name.trim(), price: amount };
    const saved = await busyWhile(() => (editingId ? editType(editingId, payload) : addType(payload)));
    if (saved) reset();
  };

  const toggle = (type) => {
    if (type.active && !window.confirm(`¿Desactivar "${type.name}"? Deja de aparecer en la pantalla de los buses. Las ventas anteriores no cambian.`)) {
      return;
    }
    busyWhile(() => toggleType(type.id, !type.active));
  };

  return (
    <section className="card tarifas">
      <h2>Tipos de pasaje</h2>
      <small>En este orden aparecen en la pantalla del conductor. Los cambios de precio se aplican a las ventas posteriores.</small>
      {types.length === 0 && <p className="empty">No hay tipos de pasaje configurados.</p>}
      {types.map((t, i) => (
        <div className="row" key={t.id}>
          <b className={`grow${t.active ? '' : ' muted'}`}>{t.name}</b>
          <span>{money(t.price)}</span>
          <span className={`st${t.active ? ' on' : ''}`}>{t.active ? 'Activo' : 'Inactivo'}</span>
          <button className="btn o" aria-label={`Subir ${t.name}`} title="Subir" disabled={busy || i === 0}
            onClick={() => busyWhile(() => moveType(t.id, -1))}>↑</button>
          <button className="btn o" aria-label={`Bajar ${t.name}`} title="Bajar" disabled={busy || i === types.length - 1}
            onClick={() => busyWhile(() => moveType(t.id, 1))}>↓</button>
          <button className="btn o" disabled={busy} onClick={() => startEdit(t)}>Editar</button>
          <button className="btn o" disabled={busy} onClick={() => toggle(t)}>
            {t.active ? 'Desactivar' : 'Activar'}
          </button>
        </div>
      ))}
      <form className="fm" onSubmit={submit}>
        <input type="text" placeholder="Nombre (ej: Adulto Mayor)" aria-label="Nombre del tipo de pasaje" required
          minLength={2} maxLength={40} value={name} onChange={(e) => setName(e.target.value)} />
        <input type="number" className="amount" placeholder="Precio" aria-label="Precio en pesos" required
          min={PRECIO_MIN} max={PRECIO_MAX} step="1" value={price} onChange={(e) => setPrice(e.target.value)} />
        <button className="btn" type="submit" disabled={busy}>{editingId ? 'Guardar cambios' : 'Agregar tipo'}</button>
        {editingId && <button className="btn o" type="button" onClick={reset}>Cancelar</button>}
      </form>
    </section>
  );
}
