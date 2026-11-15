import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { api, openFile } from './api';

/* ---------- Session ---------- */
export const SessionCtx = createContext(null);
export const useSession = () => useContext(SessionCtx);

export const ROLE_LABEL = { superadmin: 'Super administrateur', admin: 'Administrateur', director: 'Directeur', teacher: 'Enseignant', accountant: 'Comptable', parent: 'Parent', student: 'Élève' };

/* ---------- Toasts ---------- */
const ToastCtx = createContext(() => {});
export const useToast = () => useContext(ToastCtx);
export function ToastProvider({ children }) {
  const [items, setItems] = useState([]);
  const push = useCallback((msg, kind = 'ok') => {
    const id = Math.random();
    setItems((x) => [...x, { id, msg, kind }]);
    setTimeout(() => setItems((x) => x.filter((t) => t.id !== id)), 4200);
  }, []);
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div className="toasts" role="status" aria-live="polite">{items.map((t) => <div key={t.id} className={`toast ${t.kind === 'err' ? 'err' : ''}`}>{t.msg}</div>)}</div>
    </ToastCtx.Provider>
  );
}

/* ---------- Données ---------- */
export function useFetch(path, deps = []) {
  const [state, setState] = useState({ data: null, loading: !!path, error: null, path: null });
  const load = useCallback(() => {
    if (!path) { setState({ data: null, loading: false, error: null, path: null }); return Promise.resolve(); }
    setState((s) => ({ ...s, loading: true, error: null }));
    return api(path).then((data) => setState({ data, loading: false, error: null, path })).catch((error) => setState({ data: null, loading: false, error, path }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path, ...deps]);
  useEffect(() => { load(); }, [load]);
  // les données d'une autre URL ne sont jamais servies au composant (évite les rendus incohérents)
  const fresh = state.path === path;
  return { data: fresh ? state.data : null, loading: path ? (!fresh || (state.loading && state.data == null)) : false, error: fresh ? state.error : null, reload: load,
    setData: (d) => setState((s) => ({ ...s, data: typeof d === 'function' ? d(s.data) : d })) };
}

/* ---------- Formatage ---------- */
export const fmtMoney = (n, dec = 0) => `${Number(n || 0).toLocaleString('fr-FR', { minimumFractionDigits: dec, maximumFractionDigits: dec })} DT`;
export const fmtNum = (n, dec = 0) => (n == null ? '—' : Number(n).toLocaleString('fr-FR', { minimumFractionDigits: dec, maximumFractionDigits: dec }));
export const fmtDate = (d, opts) => (d ? new Date(String(d).length === 10 ? d + 'T12:00:00' : d).toLocaleDateString('fr-FR', opts || { day: '2-digit', month: 'short', year: 'numeric' }) : '—');
export const fmtDateTime = (d) => (d ? new Date(d).toLocaleString('fr-FR', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—');
export const initials = (s = '') => s.split(' ').filter(Boolean).slice(0, 2).map((x) => x[0]).join('').toUpperCase();
export const ago = (d) => {
  if (!d) return 'jamais';
  const m = Math.round((Date.now() - new Date(d)) / 60000);
  if (m < 60) return `il y a ${Math.max(1, m)} min`;
  if (m < 1440) return `il y a ${Math.round(m / 60)} h`;
  return `il y a ${Math.round(m / 1440)} j`;
};
export const avgClass = (v) => (v == null ? '' : v < 10 ? 'down' : v >= 14 ? 'up' : '');

/* ---------- Composants ---------- */
export function PageHeader({ n, kicker, title, children, desc }) {
  return (
    <>
      <div className="ph">
        <div className="ph-text">
          {kicker && <div className="kicker">{n && <i>§ {n}</i>}{kicker}</div>}
          <h1>{title}</h1>
          {desc && <p>{desc}</p>}
        </div>
        {children && <div className="ph-actions">{children}</div>}
      </div>
      <div className="rule" />
    </>
  );
}

export function Card({ title, sub, right, children, className = '', flush, style }) {
  return (
    <section className={`card ${className}`} style={style}>
      {(title || right) && <div className="card-h">{title && <h3>{title}</h3>}{sub && <span className="sub">{sub}</span>}{right && <div className="right">{right}</div>}</div>}
      <div className={`card-b ${flush ? 'flush' : ''}`}>{children}</div>
    </section>
  );
}

export function Stat({ label, value, unit, sub, bar, className = '', tone }) {
  return (
    <div className={`card stat ${className}`}>
      <div className="stat-l">{label}</div>
      <div className={`stat-v ${tone || ''}`}>{value}{unit && <small>{unit}</small>}</div>
      {sub && <div className="stat-s">{sub}</div>}
      {bar != null && <div className="stat-bar"><div style={{ width: `${Math.min(100, Math.max(0, bar))}%`, background: bar > 100 ? 'var(--bad)' : undefined }} /></div>}
    </div>
  );
}

export function Badge({ children, tone }) { return <span className={`badge ${tone || ''}`}>{children}</span>; }

export function Loading({ text = 'Chargement du registre…' }) { return <div className="loading">{text}</div>; }
export function ErrorBox({ error }) { return error ? <div className="error-box">{error.message || String(error)}</div> : null; }
export function Empty({ title = 'Rien à afficher', children }) { return <div className="empty"><b>{title}</b>{children}</div>; }

export function Modal({ title, onClose, children, footer, wide }) {
  useEffect(() => {
    const k = (e) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k);
  }, [onClose]);
  return (
    <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={`modal ${wide ? 'wide' : ''}`} role="dialog" aria-modal="true" aria-label={title}>
        <div className="modal-h"><h3>{title}</h3><button className="x" onClick={onClose} aria-label="Fermer">×</button></div>
        <div className="modal-b">{children}</div>
        {footer && <div className="modal-f">{footer}</div>}
      </div>
    </div>
  );
}

export function Field({ label, required, hint, children, full }) {
  return (
    <div className={`field ${full ? 'full' : ''}`}>
      {label && <label>{label}{required && <span className="req"> *</span>}</label>}
      {children}
      {hint && <span className="hint">{hint}</span>}
    </div>
  );
}

export function Tabs({ tabs, value, onChange }) {
  return (
    <div className="tabs" role="tablist">
      {tabs.map((t, i) => (
        <button key={t.value} role="tab" aria-selected={value === t.value} className={value === t.value ? 'on' : ''} onClick={() => onChange(t.value)}>
          <i>{String(i + 1).padStart(2, '0')}</i>{t.label}{t.count != null && <span className="badge muted">{t.count}</span>}
        </button>
      ))}
    </div>
  );
}

export function Seg({ options, value, onChange }) {
  return <div className="seg">{options.map((o) => <button key={o.value} className={value === o.value ? 'on' : ''} onClick={() => onChange(o.value)}>{o.label}</button>)}</div>;
}

// Tableau triable générique
export function Table({ columns, rows, empty = 'Aucun enregistrement', onRow, max, footer }) {
  const [sort, setSort] = useState(null);
  const sorted = useMemo(() => {
    if (!sort) return rows;
    const c = columns.find((x) => x.key === sort.key);
    const val = c.sort || ((r) => r[c.key]);
    return [...rows].sort((a, b) => {
      const x = val(a), y = val(b);
      if (x == null) return 1; if (y == null) return -1;
      return (typeof x === 'number' ? x - y : String(x).localeCompare(String(y), 'fr')) * sort.dir;
    });
  }, [rows, sort, columns]);
  const shown = max ? sorted.slice(0, max) : sorted;
  if (!rows.length) return <Empty title={empty} />;
  return (
    <>
      <div className="tbl-wrap">
        <table className="tbl">
          <thead><tr>{columns.map((c) => (
            <th key={c.key} className={`${c.num ? 'num' : ''} ${c.nosort ? '' : 'sortable'}`} onClick={() => !c.nosort && setSort((s) => ({ key: c.key, dir: s && s.key === c.key ? -s.dir : 1 }))}>
              {c.label}{sort && sort.key === c.key ? (sort.dir > 0 ? ' ↑' : ' ↓') : ''}
            </th>))}</tr></thead>
          <tbody>{shown.map((r, i) => (
            <tr key={r.id ?? r.key ?? i} onClick={onRow ? () => onRow(r) : undefined} style={onRow ? { cursor: 'pointer' } : undefined}>
              {columns.map((c) => <td key={c.key} className={`${c.num ? 'num' : ''} ${c.className || ''}`}>{c.render ? c.render(r) : r[c.key] ?? '—'}</td>)}
            </tr>))}</tbody>
        </table>
      </div>
      {(footer || (max && rows.length > max)) && <div className="tbl-foot">{footer}{max && rows.length > max && <span>{max} affichés sur {rows.length}</span>}</div>}
    </>
  );
}

export function Confirm({ text, onYes, onClose, yes = 'Confirmer', danger }) {
  return (
    <Modal title="Confirmation" onClose={onClose} footer={<><button className="btn ghost" onClick={onClose}>Annuler</button><button className={`btn ${danger ? 'danger' : ''}`} onClick={onYes}>{yes}</button></>}>
      <p style={{ margin: 0 }}>{text}</p>
    </Modal>
  );
}

// Suppression contrôlée : 409 → demande de confirmation explicite (force)
export function useDelete(onDone) {
  const toast = useToast();
  const [pending, setPending] = useState(null);
  const run = async (path, label = 'cet enregistrement', force = false) => {
    try {
      await api(`${path}${force ? (path.includes('?') ? '&' : '?') + 'force=true' : ''}`, { method: 'DELETE' });
      toast('Suppression effectuée'); setPending(null); onDone && onDone();
    } catch (e) {
      if (e.status === 409 && e.data && e.data.canForce) setPending({ path, label, msg: e.message });
      else { toast(e.message, 'err'); setPending(null); }
    }
  };
  const ask = (path, label) => setPending({ path, label, msg: `Supprimer ${label} ? Cette action est journalisée.`, first: true });
  const dialog = pending && (
    <Confirm danger text={pending.msg} yes={pending.first ? 'Supprimer' : 'Confirmer la suppression'} onClose={() => setPending(null)}
      onYes={() => (pending.first ? run(pending.path, pending.label) : run(pending.path, pending.label, true))} />
  );
  return { ask, dialog };
}

export const Icon = ({ name, size = 18 }) => {
  const P = {
    home: 'M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z',
    chart: 'M4 20V10M10 20V4M16 20v-7M22 20H2',
    users: 'M16 20v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 10a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM22 20v-2a4 4 0 0 0-3-3.9M16 2.1a4 4 0 0 1 0 7.8',
    book: 'M4 19.5A2.5 2.5 0 0 1 6.5 17H20V3H6.5A2.5 2.5 0 0 0 4 5.5zM4 19.5A2.5 2.5 0 0 0 6.5 22H20v-5',
    grid: 'M3 3h7v7H3zM14 3h7v7h-7zM14 14h7v7h-7zM3 14h7v7H3z',
    clock: 'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20zM12 6v6l4 2',
    cal: 'M3 5h18v16H3zM16 3v4M8 3v4M3 10h18',
    pen: 'M12 20h9M16.5 3.5a2.1 2.1 0 1 1 3 3L7 19l-4 1 1-4z',
    task: 'M9 11l3 3 8-8M20 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11',
    money: 'M2 6h20v12H2zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM6 12h.01M18 12h.01',
    mail: 'M4 4h16v16H4zM4 6l8 7 8-7',
    bell: 'M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9M13.7 21a2 2 0 0 1-3.4 0',
    mega: 'M3 11v2a1 1 0 0 0 1 1h3l5 4V6L7 10H4a1 1 0 0 0-1 1zM16 8a5 5 0 0 1 0 8',
    alert: 'M12 9v4M12 17h.01M10.3 3.9L1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z',
    door: 'M3 21h18M5 21V3h11v18M13 12h.01',
    shield: 'M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z',
    inbox: 'M22 12h-6l-2 3h-4l-2-3H2M5.5 5.1L2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.5-6.9A2 2 0 0 0 16.8 4H7.2a2 2 0 0 0-1.7 1.1z',
    layers: 'M12 2l10 5-10 5L2 7zM2 17l10 5 10-5M2 12l10 5 10-5',
    list: 'M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01',
    menu: 'M3 6h18M3 12h18M3 18h18',
    user: 'M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8z',
    file: 'M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8zM14 2v6h6',
    plus: 'M12 5v14M5 12h14',
    school: 'M2 10l10-6 10 6-10 6zM6 12v5c3 2 9 2 12 0v-5',
  };
  return <svg className="ico" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={P[name] || P.grid} /></svg>;
};

export function FileChips({ files }) {
  const toast = useToast();
  if (!files || !files.length) return null;
  return <div className="files">{files.map((f) => <button key={f.id} type="button" className="file-chip" onClick={() => openFile(`/files/${f.id}`, f.filename).catch((e) => toast(e.message, 'err'))}><Icon name="file" size={14} />{f.filename}</button>)}</div>;
}
