import React, { useEffect, useState } from 'react';

import { CATEGORIES, GROUPS } from '../../worker/categories.js';
import { BILL_DEFAULTS, CENTRE_FIELDS, PRICED } from '../../shared/services.js';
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
          <h1>Price list &amp; bills</h1>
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
      <BillDetails session={session} canEdit={canEdit} />
    </>
  );
}

// Bill details: what is printed on every bill (prefilled from the paper bill book), and what is
// different for each centre. Blank centre fields use the defaults. Each bill can still be edited
// before printing.
function BillDetails({ session, canEdit }) {
  const [centres, setCentres] = useState(null);
  const [nextNo, setNextNo] = useState('');
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api('/centres')
      .then((d) => {
        const c = { ...(d.centres || {}) };
        c.default = { ...(d.defaults || BILL_DEFAULTS), ...(c.default || {}) };
        setCentres(c);
        setNextNo(String(d.next_bill_no || 1));
      })
      .catch((e) => setError(e.message));
  }, []);

  const set = (id, key) => (e) => setCentres((c) => ({ ...c, [id]: { ...(c[id] || {}), [key]: e.target.value } }));

  async function save(e) {
    e.preventDefault();
    setBusy(true); setError(''); setMsg('');
    try {
      const d = await api('/centres', { method: 'PUT', body: { centres, next_bill_no: nextNo } });
      setNextNo(String(d.next_bill_no));
      setMsg('Bill details saved.');
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  const fieldsFor = (id) => CENTRE_FIELDS.map(([key, label]) => {
    const value = centres[id]?.[key] ?? '';
    const placeholder = id === 'default' ? '' : (centres.default?.[key] || '').split('\n')[0];
    const props = { value, onChange: set(id, key), disabled: !canEdit, placeholder: placeholder ? `Same as all centres: ${placeholder}` : '' };
    return (
      <label key={key} className={`clin-bill__f ${key === 'terms' || key === 'address' ? 'clin-bill__f--wide' : ''}`}>
        <span>{label}</span>
        {key === 'terms' ? <textarea rows={id === 'default' ? 7 : 3} {...props} /> : <input {...props} />}
      </label>
    );
  });

  return (
    <section className="card clin-bill">
      <h3>Bill / receipt details</h3>
      <p className="muted">Printed on every bill made from Collections (logo, address, phone, GSTIN, terms). Filled in from your paper bill book; change anything here. Each bill can also be edited before printing.</p>
      <Notice>{error}</Notice>
      <Notice kind="ok">{msg}</Notice>
      {!centres ? (!error && <div className="empty">Loading…</div>) : (
        <form onSubmit={save}>
          <h4>All centres</h4>
          <div className="clin-bill__grid">
            {fieldsFor('default')}
            <label className="clin-bill__f">
              <span>Next bill number</span>
              <input type="number" min="1" step="1" value={nextNo} onChange={(e) => setNextNo(e.target.value)} disabled={!canEdit} />
            </label>
          </div>
          <h4>Different for a centre (leave blank to use the above)</h4>
          {(session.clinics || []).map((c) => (
            <details key={c.id} className="clin-bill__centre">
              <summary>{c.name}{centres[String(c.id)] && Object.values(centres[String(c.id)]).some(Boolean) ? ' · has its own details' : ''}</summary>
              <div className="clin-bill__grid">{fieldsFor(String(c.id))}</div>
            </details>
          ))}
          {canEdit && <div className="clin-prices__foot"><span /><button type="submit" className="btn btn--primary" disabled={busy}><Icon name="save" size={16} />{busy ? 'Saving…' : 'Save bill details'}</button></div>}
        </form>
      )}
    </section>
  );
}

