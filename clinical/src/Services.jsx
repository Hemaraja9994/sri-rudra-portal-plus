import React, { useEffect, useState } from 'react';

import { addDays, ageLabel, labelOf, prettyDate, SEXES } from '../../shared/clinical.js';
import { CLINIC, dmy } from '../../shared/reports.js';
import {
  SERVICE_COMBOS,
  SERVICE_GROUPS,
  SERVICE_STATUSES,
  parseServices,
  rupees,
  serviceLabel,
  servicesTotal,
} from '../../shared/services.js';
import { api } from './api.js';
import { Field, Icon, Input, Modal, Notice } from './ui.jsx';

// "Tests & services" on a patient's page: tick what is recommended or done (like the paper referral
// slip), with the price from the clinic's price list, and save it to the patient's timeline.
export function ServicesCard({ patient, today, onSaved, onPrint }) {
  const [open, setOpen] = useState(false);
  return (
    <section className="card clin-svc-card">
      <div className="clin-docs__head">
        <h3>Tests &amp; services</h3>
        <button type="button" className="btn btn--primary btn--sm" onClick={() => setOpen(true)}><Icon name="check" size={15} />Tick tests &amp; services</button>
      </div>
      <p className="muted">Tick the tests and items recommended or done today, as on the referral slip. Prices come from the price list; the slip can be printed after saving.</p>
      {open && (
        <ServicesForm
          patient={patient}
          today={today}
          onClose={(saved) => {
            setOpen(false);
            if (saved) { onSaved(); if (saved.print) onPrint(saved.entry); }
          }}
        />
      )}
    </section>
  );
}

function ServicesForm({ patient, today, onClose }) {
  const [picked, setPicked] = useState(() => new Map()); // id -> { status, amount (rupees text) }
  const [prices, setPrices] = useState({});
  const [date, setDate] = useState(today);
  const [referredBy, setReferredBy] = useState(patient.referred_by || '');
  const [notes, setNotes] = useState('');
  const [status, setStatus] = useState('recommended'); // default for newly ticked lines
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => { api('/prices').then((d) => setPrices(d.prices || {})).catch(() => {}); }, []);

  const priceText = (id) => (Number.isInteger(prices[id]) ? String(prices[id] / 100) : '');

  function toggle(id, on) {
    setPicked((m) => {
      const next = new Map(m);
      if (on) next.set(id, next.get(id) || { status, amount: priceText(id) });
      else next.delete(id);
      return next;
    });
  }
  const setLine = (id, patch) => setPicked((m) => new Map(m).set(id, { ...m.get(id), ...patch }));

  // A combination ticks exactly its tests (other combination tests are unticked; items stay).
  const comboTests = new Set(SERVICE_COMBOS.flatMap((c) => c.ids));
  function pickCombo(c) {
    setPicked((m) => {
      const next = new Map(m);
      for (const id of comboTests) {
        if (c.ids.includes(id)) next.set(id, next.get(id) || { status, amount: priceText(id) });
        else next.delete(id);
      }
      return next;
    });
  }
  const comboOn = (c) => {
    const tests = [...picked.keys()].filter((id) => comboTests.has(id));
    return tests.length === c.ids.length && c.ids.every((id) => picked.has(id));
  };

  const lines = [...picked.entries()];
  const total = lines.reduce((sum, [, l]) => sum + (Number(l.amount) > 0 ? Number(l.amount) : 0), 0);

  async function save(print) {
    setError('');
    if (!lines.length) { setError('Tick at least one test or service.'); return; }
    setBusy(true);
    try {
      const body = {
        entry_date: date,
        referred_by: referredBy,
        notes,
        items: lines.map(([id, l]) => ({ id, status: l.status, amount: l.amount })),
      };
      await api(`/patients/${patient.id}/services`, { method: 'POST', body });
      onClose({
        print,
        entry: {
          entry_date: date,
          data: {
            items: lines.map(([id, l]) => ({ id, status: l.status, paise: Number(l.amount) > 0 ? Math.round(Number(l.amount) * 100) : null })),
            referred_by: referredBy || null,
            notes: notes || null,
          },
        },
      });
    } catch (e) {
      setError(e.message);
      setBusy(false);
    }
  }

  return (
    <Modal title="Tests & services" sub={`${patient.name}${patient.reg_no ? ` · ${patient.reg_no}` : ''}`} onClose={() => { if (!busy) onClose(null); }} wide>
      <div className="grid3">
        <Field label="Date"><Input type="date" value={date} onChange={setDate} max={addDays(today, 1)} /></Field>
        <Field label="Referred by Dr."><Input value={referredBy} onChange={setReferredBy} placeholder="Referring doctor" /></Field>
        <Field label="New ticks are" hint="Each line can be changed after ticking.">
          <select value={status} onChange={(e) => setStatus(e.target.value)}>
            {SERVICE_STATUSES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
        </Field>
      </div>

      <div className="clin-svc">
        <section>
          <h4>Combinations</h4>
          <div className="clin-svc__combos">
            {SERVICE_COMBOS.map((c) => (
              <button key={c.name} type="button" className={`clin-chip ${comboOn(c) ? 'is-on' : ''}`} aria-pressed={comboOn(c)} onClick={() => pickCombo(c)}>{c.name}</button>
            ))}
          </div>
        </section>
        {SERVICE_GROUPS.map((g) => (
          <section key={g.title}>
            <h4>{g.title}</h4>
            <div className="clin-svc__list">
              {g.items.map(([id, label]) => {
                const line = picked.get(id);
                return (
                  <div key={id} className={`clin-svc__row ${line ? 'is-on' : ''}`}>
                    <label className="clin-svc__tick">
                      <input type="checkbox" checked={!!line} onChange={(e) => toggle(id, e.target.checked)} />
                      <span>{label}</span>
                    </label>
                    {line && (
                      <span className="clin-svc__opts">
                        <span className="clin-seg" role="group" aria-label={`${label}: recommended or done`}>
                          {SERVICE_STATUSES.map(([v, l]) => (
                            <button key={v} type="button" className={line.status === v ? 'active' : ''} aria-pressed={line.status === v} onClick={() => setLine(id, { status: v })}>{l}</button>
                          ))}
                        </span>
                        <span className="clin-svc__amt">
                          <span aria-hidden="true">{'₹'}</span>
                          <input type="number" inputMode="decimal" min="0" step="0.01" placeholder="Price" aria-label={`Price for ${label} in rupees`} value={line.amount} onChange={(e) => setLine(id, { amount: e.target.value })} />
                        </span>
                      </span>
                    )}
                  </div>
                );
              })}
            </div>
          </section>
        ))}
        <Field label="Notes (optional)"><Input value={notes} onChange={setNotes} placeholder="Ear, special instructions…" /></Field>
      </div>

      <Notice>{error}</Notice>
      <div className="modal__foot">
        <span className="clin-svc__total">{lines.length} ticked · Total <b>{rupees(Math.round(total * 100))}</b></span>
        <span className="spacer" />
        <button type="button" className="btn btn--secondary" disabled={busy} onClick={() => onClose(null)}>Cancel</button>
        <button type="button" className="btn btn--secondary" disabled={busy || !lines.length} onClick={() => save(false)}>Save</button>
        <button type="button" className="btn btn--primary" disabled={busy || !lines.length} onClick={() => save(true)}><Icon name="printer" size={15} />{busy ? 'Saving…' : 'Save & print slip'}</button>
      </div>
    </Modal>
  );
}

// A saved checklist in the timeline.
export function ServicesEntryBody({ entry, onPrint }) {
  const data = parseServices(entry.body);
  if (!data) return entry.title ? <p className="clin-entry__title">{entry.title}</p> : null;
  const total = servicesTotal(data.items);
  return (
    <>
      <ul className="clin-svc__saved">
        {data.items.map((it) => (
          <li key={it.id}>
            <span className={`tag ${it.status === 'done' ? 'tag--ok' : ''}`}>{it.status === 'done' ? 'Done' : 'Recommended'}</span>
            <span>{serviceLabel(it.id)}</span>
            {Number.isInteger(it.paise) && <span className="num muted">{rupees(it.paise)}</span>}
          </li>
        ))}
      </ul>
      <p className="clin-svc__meta">
        {data.referred_by && <span>Referred by Dr. {data.referred_by}</span>}
        {total > 0 && <span>Total {rupees(total)}</span>}
        {data.notes && <span>{data.notes}</span>}
        <button type="button" className="btn btn--secondary btn--sm" onClick={() => onPrint({ entry_date: entry.entry_date, data })}><Icon name="printer" size={14} />Print slip</button>
      </p>
    </>
  );
}

// The printable referral slip. Hidden on screen; window.print() shows it.
export function ServicesSlip({ slip, patient, today }) {
  const ticked = new Map(slip.data.items.map((it) => [it.id, it]));
  const age = ageLabel(patient, today);
  return (
    <div className="clin-print" aria-hidden="true">
      <article className="rsheet rsheet--slip">
        <header className="rsheet__head">
          <img className="rsheet__logo" src="/__srr/logo.jpg" alt="" />
          <div className="rsheet__id">
            <h1>{CLINIC.name}</h1>
            <div className="rsheet__svc">{CLINIC.services.join(' · ')}</div>
            <div className="rsheet__contact">{CLINIC.address.join(' ')}<br />{CLINIC.phone} · {CLINIC.web}</div>
          </div>
        </header>
        <div className="rsheet__rule" />

        <table className="rsheet__case"><tbody>
          <tr><th>Date</th><td>{dmy(slip.entry_date)}</td></tr>
          <tr><th>Referred by Dr.</th><td>{slip.data.referred_by || ''}</td></tr>
          <tr><th>Client&rsquo;s name</th><td>{patient.name}{patient.reg_no ? ` · ${patient.reg_no}` : ''}</td></tr>
          {(age || patient.sex) && <tr><th>Age / Sex</th><td>{[age, labelOf(SEXES, patient.sex)].filter(Boolean).join(' / ')}</td></tr>}
        </tbody></table>

        <h2 className="rsheet__title">Recommended tests &amp; services</h2>
        {SERVICE_GROUPS.map((g) => {
          const items = g.slipAll ? g.items : g.items.filter(([id]) => ticked.has(id));
          if (!items.length) return null;
          return (
            <section key={g.title} className="rsheet__sec">
              <h3>{g.title}</h3>
              <ul className="slip__list">
                {items.map(([id, label]) => {
                  const it = ticked.get(id);
                  return (
                    <li key={id} className={it ? 'is-on' : ''}>
                      <span className="slip__box">{it ? '✓' : ''}</span>
                      <span>{label}</span>
                      {it && it.status === 'done' && <span className="slip__done">done</span>}
                    </li>
                  );
                })}
              </ul>
            </section>
          );
        })}
        {slip.data.notes && <p className="rsheet__text"><b>Notes:</b> {slip.data.notes}</p>}
        <p className="slip__appt">Kindly take a prior appointment · {CLINIC.phone} · {CLINIC.hours}</p>
        <footer className="rsheet__foot">Printed {prettyDate(today)} · {CLINIC.name}</footer>
      </article>
    </div>
  );
}
