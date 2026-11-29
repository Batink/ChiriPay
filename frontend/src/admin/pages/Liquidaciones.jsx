import { useCallback, useEffect, useRef, useState } from 'react';
import { useAdmin } from '../context/AdminContext';
import { downloadFile, fmtDate, money, num, pad, payoutCode, payoutFileName, payoutToCsv } from '../utils';

// Nómina de pagos a choferes. El dueño elige una fecha de corte, revisa la vista previa, genera la
// liquidación y descarga el CSV para cargarlo en su banco. El dinero se mueve en el banco, no aquí:
// al terminar, el dueño marca la liquidación como pagada. Un boleto nunca entra en dos liquidaciones.

const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};

// Fin del día elegido (hora local), o ahora si es hoy
const endOfDay = (date) => Math.min(new Date(`${date}T23:59:59.999`).getTime(), date === today() ? Date.now() : Infinity);

const STATUS = { generada: 'Generada', pagada: 'Pagada', anulada: 'Anulada' };

function PayoutTable({ payout, banks, accountTypes }) {
  return (
    <div className="tw">
      <table>
        <thead>
          <tr>
            <th>Chofer</th>
            <th>Banco</th>
            <th>Cuenta</th>
            <th className="r">Boletos</th>
            <th className="r">Su parte</th>
            <th className="r">Ajustes</th>
            <th className="r">A pagar</th>
          </tr>
        </thead>
        <tbody>
          {payout.items.map((i) => (
            <tr key={i.driverId}>
              <td>{i.name}</td>
              <td>{banks[i.bank] ?? i.bank}</td>
              <td>{accountTypes[i.accountType] ?? i.accountType} {i.accountNumber}</td>
              <td className="r">{num(i.tickets)}</td>
              <td className="r">{money(i.earned)}</td>
              <td className="r">{i.adjustments ? money(i.adjustments) : '—'}</td>
              <td className="r"><b>{money(i.amount)}</b></td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr>
            <td colSpan={3}><b>Total</b></td>
            <td className="r">{num(payout.tickets)}</td>
            <td colSpan={2} />
            <td className="r"><b>{money(payout.total)}</b></td>
          </tr>
        </tfoot>
      </table>
    </div>
  );
}

function Pending({ pending }) {
  if (!pending || pending.length === 0) return null;
  return (
    <div className="pend" role="note">
      <b>No entran en esta nómina (sus boletos quedan para la próxima):</b>
      <ul>
        {pending.map((p) => (
          <li key={p.driverId}>{p.name} ({money(p.amount)}): {p.reason}</li>
        ))}
      </ul>
    </div>
  );
}

export default function Liquidaciones() {
  const { config, loadPayouts, loadPayout, previewPayout, createPayout, markPayoutPaid, cancelPayout } = useAdmin();
  const { banks = {}, accountTypes = {} } = config;

  const [date, setDate] = useState(today);
  const [preview, setPreview] = useState(null);
  const [payouts, setPayouts] = useState(null);
  const [busy, setBusy] = useState(false);

  // Las acciones del contexto se recrean en cada render: se guarda la última en una referencia para que
  // refresh sea estable y el efecto de abajo corra una sola vez (si no, pediría la lista sin parar).
  const loadRef = useRef(loadPayouts);
  loadRef.current = loadPayouts;
  const refresh = useCallback(async () => {
    const list = await loadRef.current();
    if (list) setPayouts(list);
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const busyWhile = async (fn) => {
    setBusy(true);
    try {
      return await fn();
    } finally {
      setBusy(false);
    }
  };

  const calculate = (e) => {
    e.preventDefault();
    busyWhile(async () => setPreview(await previewPayout(endOfDay(date))));
  };

  const download = async (payout) => {
    const detail = payout.items ? payout : await loadPayout(payout.id);
    if (!detail) return;
    downloadFile(payoutFileName(detail), payoutToCsv(detail, banks, accountTypes));
  };

  const generate = () =>
    busyWhile(async () => {
      const created = await createPayout(preview.to);
      if (!created) return;
      setPreview(null);
      await refresh();
      await download(created);
    });

  const markPaid = (p) => {
    if (!window.confirm(`¿Confirmas que ya pagaste ${money(p.total)} en tu banco? Esta acción es definitiva.`)) return;
    busyWhile(async () => (await markPayoutPaid(p.id)) && refresh());
  };

  const cancel = (p) => {
    if (!window.confirm('¿Anular esta liquidación? Sus boletos vuelven a quedar pendientes. Si ya cargaste el CSV en tu banco, no lo pagues.')) return;
    busyWhile(async () => (await cancelPayout(p.id)) && refresh());
  };

  return (
    <div className="g">
      <section className="card liq">
        <div className="hd">
          <h2>Nueva nómina de pagos a choferes</h2>
        </div>
        <p>Calcula lo que se le debe a cada chofer por los boletos cobrados hasta la fecha elegida que todavía no se han liquidado. Al generarla se descarga el CSV para cargarlo en tu banco.</p>
        <form className="fm" onSubmit={calculate}>
          <label htmlFor="liq-hasta">Boletos cobrados hasta</label>
          <input id="liq-hasta" type="date" required max={today()} value={date}
            onChange={(e) => { setDate(e.target.value); setPreview(null); }} />
          <button className="btn o" type="submit" disabled={busy}>Calcular</button>
        </form>

        {preview && (
          <div className="liq-prev">
            {preview.items.length > 0 ? (
              <>
                <PayoutTable payout={preview} banks={banks} accountTypes={accountTypes} />
                <Pending pending={preview.pending} />
                <div className="fm">
                  <button className="btn" onClick={generate} disabled={busy}>Generar liquidación y descargar CSV</button>
                </div>
              </>
            ) : (
              <>
                <p className="empty">No hay pagos pendientes hasta el {fmtDate(preview.to)}.</p>
                <Pending pending={preview.pending} />
              </>
            )}
          </div>
        )}
      </section>

      <section className="card liq">
        <h2>Liquidaciones</h2>
        <small>El código va en el nombre del archivo y en la glosa de cada pago: si lo ves dos veces en la cartola del banco, se pagó dos veces.</small>
        {payouts === null ? (
          <p className="muted">Cargando…</p>
        ) : payouts.length === 0 ? (
          <p className="empty">Todavía no hay liquidaciones.</p>
        ) : (
          <div className="tw">
            <table>
              <thead>
                <tr>
                  <th>Código</th>
                  <th>Generada</th>
                  <th>Hasta</th>
                  <th>Estado</th>
                  <th className="r">Boletos</th>
                  <th className="r">Total</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {payouts.map((p) => (
                  <tr key={p.id}>
                    <td><code>{payoutCode(p.id)}</code></td>
                    <td>{p.createdAt ? fmtDate(p.createdAt) : '—'}</td>
                    <td>{fmtDate(p.to)}</td>
                    <td>
                      <span className={`st${p.status === 'pagada' ? ' on' : ''}`}>{STATUS[p.status] ?? p.status}</span>
                      {p.paidAt && <small> {fmtDate(p.paidAt)}</small>}
                    </td>
                    <td className="r">{num(p.tickets)}</td>
                    <td className="r">{money(p.total)}</td>
                    <td className="acc">
                      {p.status !== 'anulada' && <button className="btn o" disabled={busy} onClick={() => download(p)}>CSV</button>}
                      {p.status === 'generada' && (
                        <>
                          <button className="btn o" disabled={busy} onClick={() => markPaid(p)}>Marcar pagada</button>
                          <button className="btn o" disabled={busy} onClick={() => cancel(p)}>Anular</button>
                        </>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
