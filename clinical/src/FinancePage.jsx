import React, { useCallback, useEffect, useState } from 'react';

import { indiaToday } from '../../shared/clinical.js';
import { api } from './api.js';
import ExportButtons from './ExportButtons.jsx';
import { Icon, Notice } from './ui.jsx';

// Finance insights (owner and admin): income, costs and profit across centres, from the portal's
// Collections, Expenses and Hearing Aid Sales; AI strategy suggestions; Excel and PDF downloads.

const inr = (n) => `${Number(n) < 0 ? '-' : ''}₹${Math.abs(Number(n || 0)).toLocaleString('en-IN', { maximumFractionDigits: 0 })}`;
const dmy = (iso) => (iso ? iso.split('-').reverse().join('-') : '');
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const monthLabel = (ym) => `${MONTHS[Number(ym.slice(5, 7)) - 1]} ${ym.slice(2, 4)}`;

function presets(today) {
  const y = Number(today.slice(0, 4));
  const m = Number(today.slice(5, 7));
  const first = (yy, mm) => `${yy}-${String(mm).padStart(2, '0')}-01`;
  const lastDay = (yy, mm) => new Date(Date.UTC(yy, mm, 0)).toISOString().slice(0, 10);
  const back = (n) => { let yy = y; let mm = m - n; while (mm < 1) { mm += 12; yy -= 1; } return [yy, mm]; };
  const [ly, lm] = back(1);
  const [ty, tm] = back(2);
  // Indian financial year: April to March.
  const fyStart = m >= 4 ? `${y}-04-01` : `${y - 1}-04-01`;
  return [
    ['this', 'This month', first(y, m), today],
    ['last', 'Last month', first(ly, lm), lastDay(ly, lm)],
    ['three', 'Last 3 months', first(ty, tm), today],
    ['fy', 'This financial year', fyStart, today],
  ];
}

function Change({ value, invert }) {
  if (value == null) return <span className="fin-chg fin-chg--new">new</span>;
  if (!value) return <span className="fin-chg">0%</span>;
  const up = value > 0;
  const good = invert ? !up : up;
  return <span className={`fin-chg ${good ? 'fin-chg--good' : 'fin-chg--bad'}`}>{up ? '▲' : '▼'} {Math.abs(value)}%</span>;
}

function Kpi({ label, value, change, meta, invert, dark }) {
  return (
    <div className={`stat${dark ? ' stat--dark' : ''}`}>
      <div className="stat__lbl">{label}</div>
      <div className="stat__val num">{value}</div>
      <div className="stat__meta">{change !== undefined && <Change value={change} invert={invert} />} {meta}</div>
    </div>
  );
}

function Section({ title, icon, links, children, note }) {
  return (
    <section className="card fin-card">
      <div className="fin-card__head">
        <h3><Icon name={icon} size={18} /> {title}</h3>
        <span className="fin-card__links">{links.map(([href, label]) => <a key={href} href={href}>{label} →</a>)}</span>
      </div>
      {note && <p className="fin-note">{note}</p>}
      {children}
    </section>
  );
}

function Table({ head, rows, empty, foot }) {
  if (!rows.length) return <p className="empty">{empty || 'Nothing recorded in this period.'}</p>;
  return (
    <div className="tablewrap">
      <table className="data">
        <thead><tr>{head.map(([label, right]) => <th key={label} className={right ? 'right' : ''}>{label}</th>)}</tr></thead>
        <tbody>{rows.map((r, i) => <tr key={i}>{r.map((c, j) => <td key={j} className={head[j][1] ? 'right num' : ''}>{c}</td>)}</tr>)}</tbody>
        {foot && <tfoot><tr>{foot.map((c, j) => <td key={j} className={head[j][1] ? 'right num' : ''}>{c}</td>)}</tr></tfoot>}
      </table>
    </div>
  );
}

const Share = ({ pct }) => <span className="fin-share"><i style={{ width: `${Math.min(100, pct)}%` }} /><b>{pct}%</b></span>;

// Month-by-month: collections and expenses as bars, the net (collections minus expenses) as a dot line.
function TrendChart({ months }) {
  if (!months.length) return null;
  const W = 760;
  const H = 240;
  const pad = { l: 62, r: 12, t: 14, b: 30 };
  // Round axis steps (1, 2, 2.5 or 5 x a power of ten) that always include zero.
  const hi = Math.max(1, ...months.flatMap((m) => [m.collections, m.expenses, m.net]));
  const lo = Math.min(0, ...months.map((m) => m.net));
  const raw = (hi - lo) / 4;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((f) => f * mag).find((v) => v >= raw);
  const min = Math.floor(lo / step) * step;
  const max = Math.ceil(hi / step) * step;
  const span = max - min || 1;
  const y = (v) => pad.t + ((max - v) / span) * (H - pad.t - pad.b);
  const band = (W - pad.l - pad.r) / months.length;
  const bw = Math.min(26, band / 3);
  const ticks = [];
  for (let t = min; t <= max + step / 2; t += step) ticks.push(Math.round(t));
  const short = (v) => {
    const a = Math.abs(v);
    const txt = a >= 100000 ? `${+(a / 100000).toFixed(1)}L` : a >= 1000 ? `${+(a / 1000).toFixed(1)}k` : `${Math.round(a)}`;
    return `${v < 0 ? '-' : ''}₹${txt}`;
  };
  const netPts = months.map((m, i) => [pad.l + band * i + band / 2, y(m.net)]);
  return (
    <figure className="fin-chart">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Collections, expenses and net by month">
        {ticks.map((t) => (
          <g key={t}>
            <line x1={pad.l} x2={W - pad.r} y1={y(t)} y2={y(t)} className={t === 0 ? 'fin-grid fin-grid--zero' : 'fin-grid'} />
            <text x={pad.l - 8} y={y(t) + 4} textAnchor="end" className="fin-axis">{short(t)}</text>
          </g>
        ))}
        {months.map((m, i) => {
          const x = pad.l + band * i + band / 2;
          return (
            <g key={m.month}>
              <rect x={x - bw - 1} y={y(Math.max(0, m.collections))} width={bw} height={Math.max(0, y(0) - y(m.collections))} rx="3" className="fin-bar-in"><title>{`${monthLabel(m.month)} collections ${inr(m.collections)}`}</title></rect>
              <rect x={x + 1} y={y(Math.max(0, m.expenses))} width={bw} height={Math.max(0, y(0) - y(m.expenses))} rx="3" className="fin-bar-out"><title>{`${monthLabel(m.month)} expenses ${inr(m.expenses)}`}</title></rect>
              <text x={x} y={H - 10} textAnchor="middle" className="fin-axis">{monthLabel(m.month)}</text>
            </g>
          );
        })}
        {netPts.length > 1 && <polyline points={netPts.map((p) => p.join(',')).join(' ')} className="fin-net-line" />}
        {netPts.map(([x, yy], i) => <circle key={i} cx={x} cy={yy} r="4" className="fin-net-dot"><title>{`${monthLabel(months[i].month)} net ${inr(months[i].net)}`}</title></circle>)}
      </svg>
      <figcaption className="legend">
        <span><i className="fin-key fin-key--in" />Collections</span>
        <span><i className="fin-key fin-key--out" />Expenses</span>
        <span><i className="fin-key fin-key--net" />Net (collections − expenses)</span>
      </figcaption>
    </figure>
  );
}

function Suggestions({ data }) {
  return (
    <div className="fin-ai">
      <p className="fin-ai__headline">{data.headline}</p>
      <div className="fin-ai__grid">
        {data.highlights.length > 0 && <div><h4>What is going well</h4><ul>{data.highlights.map((t, i) => <li key={i}>{t}</li>)}</ul></div>}
        {data.concerns.length > 0 && <div><h4>Watch out for</h4><ul>{data.concerns.map((t, i) => <li key={i}>{t}</li>)}</ul></div>}
      </div>
      {data.strategies.length > 0 && (
        <>
          <h4>Suggested strategies</h4>
          <ol className="fin-ai__strategies">{data.strategies.map((s, i) => <li key={i}><b>{s.title}.</b> {s.detail}</li>)}</ol>
        </>
      )}
      {data.data_gaps && data.data_gaps.length > 0 && <><h4>Record better</h4><ul>{data.data_gaps.map((t, i) => <li key={i}>{t}</li>)}</ul></>}
      <p className="fin-note">{data.centre} · {dmy(data.period.from)} to {dmy(data.period.to)} · made {data.made_at}{data.made_by ? ` · ${data.made_by}` : ''}. AI suggestions are drafts from recorded totals; check them before acting.</p>
    </div>
  );
}

export default function FinancePage({ session }) {
  const today = indiaToday();
  const choices = presets(today);
  const [preset, setPreset] = useState('this');
  const [from, setFrom] = useState(choices[0][2]);
  const [to, setTo] = useState(choices[0][3]);
  const [clinic, setClinic] = useState('');
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [ai, setAi] = useState(null);
  const [aiBusy, setAiBusy] = useState(false);
  const [aiError, setAiError] = useState('');
  const [monthly, setMonthly] = useState([]);
  const [openMonth, setOpenMonth] = useState('');
  const allowed = !!session.user.canManageUsers;

  const load = useCallback(() => {
    if (!allowed || !from || !to || from > to) return;
    setLoading(true);
    setError('');
    const qs = new URLSearchParams({ from, to, ...(clinic ? { clinic } : {}) });
    api(`/finance?${qs}`).then(setData).catch((e) => setError(e.message)).finally(() => setLoading(false));
  }, [allowed, from, to, clinic]);
  useEffect(load, [load]);
  useEffect(() => { setAi(null); setAiError(''); }, [from, to, clinic]);
  useEffect(() => { if (allowed) api('/finance/monthly').then((d) => setMonthly(d.summaries || [])).catch(() => {}); }, [allowed]);

  if (!allowed) {
    return (
      <>
        <div className="head"><div><h1>Finance insights</h1></div></div>
        <Notice>Finance insights are for the clinic owner and admins only.</Notice>
      </>
    );
  }

  const pick = (id) => {
    const c = choices.find((x) => x[0] === id);
    setPreset(id);
    setFrom(c[2]);
    setTo(c[3]);
  };
  const centreName = clinic ? ((data?.clinics || session.clinics).find((c) => String(c.id) === clinic) || {}).name : 'All centres';

  async function getSuggestions() {
    setAiBusy(true);
    setAiError('');
    try {
      setAi(await api('/finance/insights', { method: 'POST', body: { from, to, clinic: clinic || null } }));
    } catch (e) {
      setAiError(e.message);
    } finally {
      setAiBusy(false);
    }
  }

  const d = data;
  const k = d?.kpis;

  function report() {
    if (!d) return null;
    const T = (label) => ({ label, type: 'text' });
    const M = (label) => ({ label, type: 'money' });
    const I = (label) => ({ label, type: 'int' });
    const pct = (v) => (v == null ? 'new' : `${v > 0 ? '+' : ''}${v}%`);
    const sheets = [
      { name: 'Summary', title: 'Summary', columns: [T('Measure'), M('This period'), M('Previous period'), T('Change')], rows: [
        ['Collections', k.collections, k.previous.collections, pct(k.change.collections)],
        ['Expenses', k.expenses, k.previous.expenses, pct(k.change.expenses)],
        ['Net (collections − expenses)', k.net, k.previous.net, pct(k.change.net)],
        ['Bills (patients)', k.bills, k.previous.bills, pct(k.change.bills)],
        ['Average bill', k.average_bill, '', ''],
        ['Hearing-aid sales', k.ha_sales, k.previous.ha_sales, pct(k.change.ha_sales)],
        ['Hearing-aid profit', k.ha_profit, k.previous.ha_profit, pct(k.change.ha_profit)],
        ['Hearing-aid units', k.ha_units, '', ''],
        ['Dr share (hearing aids)', k.ha_dr_share, '', ''],
        ['Holistic share (hearing aids)', k.ha_holistic, '', ''],
      ] },
      { name: 'By month', title: 'Month by month', columns: [T('Month'), M('Collections'), M('Expenses'), M('Net'), M('HA sales'), M('HA profit')],
        rows: d.months.map((m) => [monthLabel(m.month), m.collections, m.expenses, m.net, m.ha_sales, m.ha_profit]),
        totals: [['TOTAL', k.collections, k.expenses, k.net, k.ha_sales, k.ha_profit]] },
      { name: 'Income by test & item', title: 'Income by test & item', columns: [T('Test / item'), I('Entries'), M('Amount'), T('Share'), M('Previous period'), T('Change')],
        rows: d.items.map((i) => [i.label, i.entries, i.amount, `${i.share}%`, i.previous, pct(i.change)]),
        totals: [['TOTAL', k.entries, k.collections, '100%', k.previous.collections, pct(k.change.collections)]] },
      { name: 'Referring doctors', title: 'Referring doctors', columns: [T('Doctor'), I('Patients (bills)'), M('Collections'), M('Previous period'), T('Change'), I('HA units'), M('HA sales'), M('Total')],
        rows: d.doctors.map((r) => [`Dr. ${r.name}`, r.bills, r.collections, r.previous, pct(r.change), r.ha_units, r.ha_sales, r.total]) },
      { name: 'Profit per centre', title: 'Profit per centre', columns: [T('Centre'), M('Collections'), M('Expenses'), M('Net'), M('HA sales'), M('HA profit')],
        rows: d.centres.map((c) => [c.name, c.collections, c.expenses, c.net, c.ha_sales, c.ha_profit]),
        totals: [['TOTAL', k.collections, k.expenses, k.net, k.ha_sales, k.ha_profit]] },
      { name: 'Expenses by category', title: 'Expenses by category', columns: [T('Category'), I('Entries'), M('Amount'), T('Share'), M('Previous period'), T('Change')],
        rows: d.expenses.map((e) => [e.label, e.entries, e.amount, `${e.share}%`, e.previous, pct(e.change)]),
        totals: [['TOTAL', '', k.expenses, '100%', k.previous.expenses, pct(k.change.expenses)]] },
      { name: 'Hearing-aid sales', title: 'Hearing-aid sales by brand', columns: [T('Brand'), I('Units'), M('Sale'), M('Profit'), M('Dr share'), M('Holistic')],
        rows: d.brands.map((b) => [b.brand, b.units, b.sale, b.profit, b.dr_share, b.holistic]),
        totals: [['TOTAL', k.ha_units, k.ha_sales, k.ha_profit, k.ha_dr_share, k.ha_holistic]] },
      { name: 'Payment methods', title: 'Collections by payment method', columns: [T('Method'), M('Amount'), T('Share')],
        rows: d.methods.map((m) => [m.method, m.amount, `${m.share}%`]) },
    ];
    if (ai) {
      sheets.push({ name: 'AI suggestions', title: 'Strategy suggestions (AI draft)', columns: [], paragraphs: [
        ai.headline,
        ...ai.highlights.map((t) => `Going well: ${t}`),
        ...ai.concerns.map((t) => `Watch out: ${t}`),
        ...ai.strategies.map((s, i) => `${i + 1}. ${s.title}. ${s.detail}`),
        ...(ai.data_gaps || []).map((t) => `Record better: ${t}`),
        'AI suggestions are drafts from recorded totals; check them before acting.',
      ] });
    }
    return {
      title: 'Finance insights',
      filename: `Finance insights ${dmy(from)} to ${dmy(to)}`,
      clinicId: clinic || null,
      lines: [`Period: ${dmy(from)} to ${dmy(to)} (compared with ${dmy(d.period.previous.from)} to ${dmy(d.period.previous.to)})`, `Centre: ${centreName}`,
        'Hearing-aid sales are shown separately; they may also appear in Collections as hearing-aid entries.'],
      sheets,
    };
  }

  return (
    <>
      <div className="head">
        <div>
          <h1>Finance insights</h1>
          <div className="sub">Income, costs and profit across centres, from Collections, Expenses and Hearing Aid Sales. Only you and admins see this page.</div>
        </div>
        <div className="head__actions"><ExportButtons report={report} /></div>
      </div>

      <div className="toolbar fin-toolbar">
        <div className="fin-presets" role="group" aria-label="Period">
          {choices.map(([id, label]) => <button key={id} type="button" className={preset === id ? 'active' : ''} aria-pressed={preset === id} onClick={() => pick(id)}>{label}</button>)}
        </div>
        <div className="field"><label htmlFor="fin-from">From</label><input id="fin-from" type="date" value={from} max={to} onChange={(e) => { setPreset(''); setFrom(e.target.value); }} /></div>
        <div className="field"><label htmlFor="fin-to">To</label><input id="fin-to" type="date" value={to} min={from} onChange={(e) => { setPreset(''); setTo(e.target.value); }} /></div>
        <div className="field"><label htmlFor="fin-centre">Centre</label>
          <select id="fin-centre" value={clinic} onChange={(e) => setClinic(e.target.value)}>
            <option value="">All centres</option>
            {(d?.clinics || session.clinics).map((c) => <option key={c.id} value={String(c.id)}>{c.name}</option>)}
          </select>
        </div>
      </div>

      <Notice>{error}</Notice>
      {!d && !error && <p className="empty">{loading ? 'Adding up the figures…' : ''}</p>}

      {d && (
        <div className={loading ? 'fin-loading' : ''}>
          <p className="fin-note">Compared with {dmy(d.period.previous.from)} to {dmy(d.period.previous.to)} (the same number of days just before).</p>
          <div className="cards cards--4 fin-kpis">
            <Kpi dark label="Collections" value={inr(k.collections)} change={k.change.collections} meta={`${k.bills} bills · avg ${inr(k.average_bill)}`} />
            <Kpi label="Expenses" value={inr(k.expenses)} change={k.change.expenses} invert meta="vs previous period" />
            <Kpi label="Net (collections − expenses)" value={inr(k.net)} change={k.change.net} meta="vs previous period" />
            <Kpi label="Hearing-aid sales" value={inr(k.ha_sales)} change={k.change.ha_sales} meta={`${k.ha_units} units · profit ${inr(k.ha_profit)}`} />
          </div>

          <section className="card fin-card">
            <div className="fin-card__head"><h3><Icon name="chart" size={18} /> Month by month</h3></div>
            <TrendChart months={d.months} />
          </section>

          <section className="card fin-card fin-aicard">
            <div className="fin-card__head">
              <h3><Icon name="ai" size={18} /> Strategy suggestions</h3>
              <button type="button" className="btn btn--primary" disabled={aiBusy || !k.entries && !k.ha_units && !k.expenses} onClick={getSuggestions}>
                <Icon name="ai" size={16} />{aiBusy ? 'Thinking…' : ai ? 'Get fresh suggestions' : 'Get suggestions for this period'}
              </button>
            </div>
            <Notice>{aiError}</Notice>
            {ai ? <Suggestions data={ai} /> : !aiBusy && <p className="fin-note">The AI reads this period's totals (never patient names or phone numbers) and suggests what to do next. A summary of each month is also made automatically on the 1st.</p>}
            {monthly.length > 0 && (
              <div className="fin-monthly">
                <h4>Monthly summaries</h4>
                {monthly.map((s) => (
                  <details key={s.month} open={openMonth === s.month} onToggle={(e) => { if (e.currentTarget.open) setOpenMonth(s.month); }}>
                    <summary><b>{monthLabel(s.month)}</b> · {s.headline}</summary>
                    <Suggestions data={s} />
                  </details>
                ))}
              </div>
            )}
          </section>

          <div className="cards cards--2 fin-grid2">
            <Section title="Income by test & item" icon="report" links={[['/collections', 'View in Collections']]}>
              <Table head={[['Test / item'], ['Entries', 1], ['Amount', 1], ['Share'], ['Change', 1]]}
                rows={d.items.map((i) => [i.label, i.entries, inr(i.amount), <Share key="s" pct={i.share} />, <Change key="c" value={i.change} />])}
                foot={d.items.length ? ['Total', k.entries, inr(k.collections), '', <Change key="c" value={k.change.collections} />] : null} />
            </Section>

            <Section title="Referring doctors" icon="users" links={[['/collections', 'Collections'], ['/sales', 'HA Sales']]}
              note="From “Referred by Dr.” on collections and hearing-aid sales. Patients = bills.">
              <Table head={[['Doctor'], ['Patients', 1], ['Collections', 1], ['HA units', 1], ['HA sales', 1], ['Change', 1]]}
                rows={d.doctors.map((r) => [`Dr. ${r.name}`, r.bills, inr(r.collections), r.ha_units, inr(r.ha_sales), <Change key="c" value={r.change} />])}
                empty="No referring doctor recorded in this period." />
            </Section>

            <Section title="Profit per centre" icon="building" links={[['/collections', 'Collections'], ['/expenses', 'Expenses']]}>
              <Table head={[['Centre'], ['Collections', 1], ['Expenses', 1], ['Net', 1], ['HA profit', 1]]}
                rows={d.centres.map((c) => [c.name, inr(c.collections), inr(c.expenses), <b key="n" className={c.net < 0 ? 'fin-neg' : ''}>{inr(c.net)}</b>, inr(c.ha_profit)])}
                foot={d.centres.length ? ['Total', inr(k.collections), inr(k.expenses), inr(k.net), inr(k.ha_profit)] : null} />
              <h4 className="fin-subhead">Where the money goes</h4>
              <Table head={[['Expense'], ['Amount', 1], ['Share'], ['Change', 1]]}
                rows={d.expenses.map((e) => [e.label, inr(e.amount), <Share key="s" pct={e.share} />, <Change key="c" value={e.change} invert />])}
                empty="No expenses recorded in this period." />
            </Section>

            <Section title="Hearing-aid sales" icon="ear" links={[['/sales', 'View in HA Sales'], ['/trials', 'HA Trials']]}
              note={`Profit ${inr(k.ha_profit)} · Dr share ${inr(k.ha_dr_share)} · Holistic ${inr(k.ha_holistic)}`}>
              <Table head={[['Brand'], ['Units', 1], ['Sale', 1], ['Profit', 1]]}
                rows={d.brands.map((b) => [b.brand, b.units, inr(b.sale), inr(b.profit)])}
                foot={d.brands.length ? ['Total', k.ha_units, inr(k.ha_sales), inr(k.ha_profit)] : null}
                empty="No hearing-aid sales in this period." />
              <h4 className="fin-subhead">Collections by payment method</h4>
              <Table head={[['Method'], ['Amount', 1], ['Share']]} rows={d.methods.map((m) => [m.method, inr(m.amount), <Share key="s" pct={m.share} />])} />
            </Section>
          </div>
        </div>
      )}
    </>
  );
}
