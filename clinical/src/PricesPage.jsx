import React, { useEffect, useState } from 'react';

import { CATEGORIES, GROUPS } from '../../worker/categories.js';
import { PRICED } from '../../shared/services.js';
import { api } from './api.js';
import { Icon, Notice } from './ui.jsx';

// Price list (owner / admin): one price per test or item, the same at every centre. The Collections
// panel ("Record tests & items") and the Tests & services checklist fill amounts from it; staff can
// still change an amount for one patient (a discount, say).
export default function PricesPage({ session }) {
  const [values, setValues] = useState(null); // id -> rupees text
  const [meta, setMeta] = useState({});
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const canEdit = !!session.user.canManageUsers;

  useEffect(() => {
    api('/prices')
      .then((d) => {
        const v = {};
        for (const [id] of PRICED) v[id] = Number.isInteger(d.prices?.[id]) ? String(d.prices[id] / 100) : '';
        setValues(v);
        setMeta({ updated_at: d.updated_at, updated_by_name: d.updated_by_name });
      })
      .catch((e) => setError(e.message));
  }, []);

  const label = Object.fromEntries(CATEGORIES);
  const pricedIds = new Set(PRICED.map(([id]) => id));
  const groups = GROUPS.map(([title, ids]) => [title, ids.filter((id) => pricedIds.has(id))]).filter(([, ids]) => ids.length);

  async function save(e) {
    e.preventDefault();
    setBusy(true); setError(''); setMsg('');
    try {
      const prices = Object.fromEntries(Object.entries(values).filter(([, v]) => String(v).trim() !== ''));
      const d = await api('/prices', { method: 'PUT', body: { prices } });
      setMeta({ updated_at: d.updated_at, updated_by_name: d.updated_by_name });
      setMsg(`Saved ${Object.keys(d.prices).length} prices. They apply at every centre.`);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <div className="head">
        <div>
          <h1>Price list</h1>
          <div className="sub">One price per test or item, the same at every centre. Amounts fill in automatically on Collections → Record tests &amp; items, and on each patient&rsquo;s Tests &amp; services; staff can still change an amount for one patient.</div>
        </div>
      </div>
      {!canEdit && <Notice kind="warn">Only the clinic owner or an admin can change prices.</Notice>}
      <Notice>{error}</Notice>
      <Notice kind="ok">{msg}</Notice>
      {!values ? (!error && <div className="empty">Loading…</div>) : (
        <form className="clin-prices" onSubmit={save}>
          {groups.map(([title, ids]) => (
            <section key={title} className="card">
              <h3>{title}</h3>
              <div className="clin-prices__list">
                {ids.map((id) => (
                  <label key={id} className="clin-prices__row">
                    <span>{label[id]}</span>
                    <span className="clin-svc__amt">
                      <span aria-hidden="true">{'₹'}</span>
                      <input type="number" inputMode="decimal" min="0" step="0.01" placeholder="Not set" disabled={!canEdit}
                        value={values[id]} onChange={(e) => setValues((v) => ({ ...v, [id]: e.target.value }))} />
                    </span>
                  </label>
                ))}
              </div>
            </section>
          ))}
          <div className="clin-prices__foot">
            <span className="muted">
              {meta.updated_at ? `Last changed ${meta.updated_at.slice(0, 16)} UTC${meta.updated_by_name ? ` by ${meta.updated_by_name}` : ''}.` : 'No prices saved yet.'}
              {' '}Leave a box empty for items whose amount differs each time.
            </span>
            {canEdit && <button type="submit" className="btn btn--primary" disabled={busy}><Icon name="save" size={16} />{busy ? 'Saving…' : 'Save prices'}</button>}
          </div>
        </form>
      )}
    </>
  );
}

