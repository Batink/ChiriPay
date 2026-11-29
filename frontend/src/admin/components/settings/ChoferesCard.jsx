import { useState } from 'react';
import { useAdmin } from '../../context/AdminContext';

// El backend guarda el RUT como "12345678-5"; en pantalla se muestra con puntos.
const formatRut = (rut) => {
  const match = /^(\d+)-([\dK])$/.exec(rut);
  return match ? `${match[1].replace(/\B(?=(\d{3})+(?!\d))/g, '.')}-${match[2]}` : rut;
};

const statusOf = (d) => (d.removed ? 'De baja' : d.active ? 'Activo' : 'Inactivo');

// Sin banco, tipo y número de cuenta el chofer no puede entrar en la nómina de pagos.
export const hasBankData = (d) => Boolean(d.bank && d.accountType && d.accountNumber);

const EMPTY = { name: '', rut: '', email: '', account: '', bank: '', accountType: '', accountNumber: '' };

export default function ChoferesCard() {
  const { config, addDriver, editDriver, toggleDriver, removeDriver, restoreDriver } = useAdmin();
  const { banks = {}, accountTypes = {} } = config;
  const [editingId, setEditingId] = useState(null);
  const [form, setForm] = useState(EMPTY);

  const set = (field) => (e) => setForm((f) => ({ ...f, [field]: e.target.value }));

  const reset = () => {
    setEditingId(null);
    setForm(EMPTY);
  };

  const startEdit = (driver) => {
    setEditingId(driver.id);
    setForm({
      name: driver.name,
      rut: formatRut(driver.rut),
      email: driver.email,
      account: driver.account,
      bank: driver.bank,
      accountType: driver.accountType,
      accountNumber: driver.accountNumber,
    });
  };

  const submit = async (e) => {
    e.preventDefault();
    const payload = {
      name: form.name.trim(),
      rut: form.rut.trim(),
      email: form.email.trim(),
      account: form.account.trim(),
      bank: form.bank,
      accountType: form.accountType,
      accountNumber: form.accountNumber.trim(),
    };
    const saved = editingId ? await editDriver(editingId, payload) : await addDriver(payload);
    if (saved) reset();
  };

  const remove = async (driver) => {
    if (await removeDriver(driver.id)) {
      if (editingId === driver.id) reset();
    }
  };

  return (
    <section className="card">
      <h2>Choferes</h2>
      {config.drivers.map((d) => (
        <div className="row" key={d.id}>
          <b className={`grow${d.removed ? ' muted' : ''}`}>{d.name}</b>
          <small>{formatRut(d.rut)}</small>
          <small>{d.email}</small>
          {hasBankData(d) ? (
            <small>{banks[d.bank] ?? d.bank} · {accountTypes[d.accountType] ?? d.accountType} {d.accountNumber}</small>
          ) : (
            <span className="st warn" title="No puede entrar en la nómina de pagos hasta que se completen">Sin datos bancarios</span>
          )}
          <span className={`st${d.active ? ' on' : ''}`}>{statusOf(d)}</span>
          {d.removed ? (
            <button className="btn o" onClick={() => restoreDriver(d.id)}>Reactivar</button>
          ) : (
            <>
              <button className="btn o" onClick={() => startEdit(d)}>Editar</button>
              <button className="btn o" onClick={() => toggleDriver(d.id, !d.active)}>
                {d.active ? 'Desactivar' : 'Activar'}
              </button>
              <button className="btn o" onClick={() => remove(d)}>Dar de baja</button>
            </>
          )}
        </div>
      ))}
      <form className="fm" onSubmit={submit}>
        <input type="text" placeholder="Nombre completo" aria-label="Nombre del chofer" required maxLength={80}
          value={form.name} onChange={set('name')} />
        <input type="text" placeholder="RUT (ej: 12.345.678-5)" aria-label="RUT del chofer" required maxLength={12}
          value={form.rut} onChange={set('rut')} />
        <input type="email" placeholder="Correo" aria-label="Correo del chofer" required
          value={form.email} onChange={set('email')} />
        <select aria-label="Banco del chofer" required value={form.bank} onChange={set('bank')}>
          <option value="">Banco…</option>
          {Object.entries(banks).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
        </select>
        <select aria-label="Tipo de cuenta del chofer" required value={form.accountType} onChange={set('accountType')}>
          <option value="">Tipo de cuenta…</option>
          {Object.entries(accountTypes).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
        </select>
        <input type="text" inputMode="numeric" placeholder="N° de cuenta" aria-label="Número de cuenta bancaria del chofer"
          required maxLength={24} value={form.accountNumber} onChange={set('accountNumber')} />
        <input type="text" inputMode="numeric" placeholder="ID cuenta Mercado Pago (opcional)" aria-label="ID de la cuenta de Mercado Pago del chofer (opcional)"
          maxLength={20} value={form.account} onChange={set('account')} />
        <button className="btn" type="submit">{editingId ? 'Guardar cambios' : 'Registrar chofer'}</button>
        {editingId && <button className="btn o" type="button" onClick={reset}>Cancelar</button>}
      </form>
    </section>
  );
}
