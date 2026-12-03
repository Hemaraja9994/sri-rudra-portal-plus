// Finance insights: turns the portal's own records (collections, expenses, hearing-aid sales) into the
// totals shown on /clinical/finance. Pure functions, so they can be tested without a database.
// Amounts come in paise from the database and go out in rupees.
import { cleanDoctorName } from './doctors.js';

const rs = (paise) => Math.round(Number(paise || 0)) / 100;
const month = (iso) => String(iso || '').slice(0, 7);

export function isIso(d) {
  return /^\d{4}-\d{2}-\d{2}$/.test(String(d || '')) && !Number.isNaN(Date.parse(`${d}T00:00:00Z`));
}

/** The period just before [from, to] with the same number of days (for "vs previous period"). */
export function previousPeriod(from, to) {
  const day = 86400000;
  const f = Date.parse(`${from}T00:00:00Z`);
  const t = Date.parse(`${to}T00:00:00Z`);
  const days = Math.round((t - f) / day) + 1;
  const pt = new Date(f - day).toISOString().slice(0, 10);
  const pf = new Date(f - days * day).toISOString().slice(0, 10);
  return { from: pf, to: pt, days };
}

/** Every month (YYYY-MM) from `from` to `to`, inclusive. */
export function monthsBetween(from, to) {
  const out = [];
  let [y, m] = from.slice(0, 7).split('-').map(Number);
  const [ty, tm] = to.slice(0, 7).split('-').map(Number);
  while (y < ty || (y === ty && m <= tm)) {
    out.push(`${y}-${String(m).padStart(2, '0')}`);
    m += 1;
    if (m > 12) { m = 1; y += 1; }
    if (out.length > 60) break;
  }
  return out;
}

/** Patient, referring doctor and bill number from a collection's Notes ("Patient: … · Ref: Dr. … · Bill No. 10"). */
export function parseCollectionNotes(notes) {
  const out = { patient: '', doctor: '', bill: '' };
  for (const part of String(notes || '').split(' · ').map((p) => p.trim())) {
    let m;
    if (!out.patient && (m = part.match(/^Patient:\s*(.+)$/i))) out.patient = m[1].trim();
    else if (!out.doctor && (m = part.match(/^Ref:\s*(.+)$/i))) out.doctor = cleanDoctorName(m[1]);
    else if (!out.bill && (m = part.match(/^Bill No\.?\s*(\S+)$/i))) out.bill = m[1];
  }
  return out;
}

const titleCase = (id) => String(id || 'other').replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()).replace(/\bRtc\b/g, 'RTC');

function bump(map, key, init) {
  if (!map.has(key)) map.set(key, init());
  return map.get(key);
}
const change = (now, before) => (before > 0 ? Math.round(((now - before) / before) * 1000) / 10 : now > 0 ? null : 0);
const sortBy = (rows, key) => rows.sort((a, b) => b[key] - a[key]);

/**
 * rows: { collections, expenses, sales } from the database for [prevFrom, to] (both periods at once).
 * labels: { collection: id -> label }. clinics: [{ id, name }].
 */
export function summarizeFinance({ collections = [], expenses = [], sales = [] }, { from, to, prevFrom, prevTo }, { labels = {}, clinics = [] } = {}) {
  const inNow = (d) => d >= from && d <= to;
  const inPrev = (d) => d >= prevFrom && d <= prevTo;
  const clinicName = (id) => (clinics.find((c) => String(c.id) === String(id)) || {}).name || (id ? `Centre ${id}` : 'No centre');
  const catLabel = (id) => labels[id] || titleCase(id);

  const months = new Map(monthsBetween(from, to).map((m) => [m, { month: m, collections: 0, expenses: 0, net: 0, ha_sales: 0, ha_profit: 0 }]));
  const items = new Map();
  const doctors = new Map();
  const centres = new Map();
  const expenseCats = new Map();
  const brands = new Map();
  const methods = new Map();
  const bills = new Set();
  const prevBills = new Set();
  const k = { collections: 0, expenses: 0, ha_sales: 0, ha_profit: 0, ha_units: 0, ha_dr_share: 0, ha_holistic: 0, entries: 0 };
  const p = { collections: 0, expenses: 0, ha_sales: 0, ha_profit: 0, bills: 0 };

  for (const c of collections) {
    const d = c.collection_date;
    const amt = rs(c.amount_paise);
    const note = parseCollectionNotes(c.notes);
    const billKey = note.bill ? `b${note.bill}` : `n${d}|${c.clinic_id}|${c.notes || c.id}`;
    const item = bump(items, c.category || 'other', () => ({ id: c.category || 'other', label: catLabel(c.category), entries: 0, amount: 0, previous: 0 }));
    if (inNow(d)) {
      k.collections += amt; k.entries += 1; bills.add(billKey);
      item.entries += 1; item.amount += amt;
      const mo = months.get(month(d)); if (mo) mo.collections += amt;
      const ce = bump(centres, String(c.clinic_id || ''), () => ({ id: c.clinic_id, name: clinicName(c.clinic_id), collections: 0, expenses: 0, ha_sales: 0, ha_profit: 0 }));
      ce.collections += amt;
      const me = bump(methods, c.method || 'other', () => ({ method: titleCase(c.method || 'other'), amount: 0 }));
      me.amount += amt;
      if (note.doctor) {
        const dr = bump(doctors, note.doctor.toLowerCase(), () => ({ name: note.doctor, bills: new Set(), prevBills: new Set(), collections: 0, previous: 0, ha_units: 0, ha_sales: 0 }));
        dr.bills.add(billKey); dr.collections += amt;
      }
    } else if (inPrev(d)) {
      p.collections += amt; prevBills.add(billKey); item.previous += amt;
      if (note.doctor) {
        const dr = bump(doctors, note.doctor.toLowerCase(), () => ({ name: note.doctor, bills: new Set(), prevBills: new Set(), collections: 0, previous: 0, ha_units: 0, ha_sales: 0 }));
        dr.prevBills.add(billKey); dr.previous += amt;
      }
    }
  }

  for (const e of expenses) {
    const d = e.spent_on;
    const amt = rs(e.amount_paise);
    const cat = bump(expenseCats, e.category || 'other', () => ({ id: e.category || 'other', label: titleCase(e.category), amount: 0, previous: 0, entries: 0 }));
    if (inNow(d)) {
      k.expenses += amt; cat.amount += amt; cat.entries += 1;
      const mo = months.get(month(d)); if (mo) mo.expenses += amt;
      const ce = bump(centres, String(e.clinic_id || ''), () => ({ id: e.clinic_id, name: clinicName(e.clinic_id), collections: 0, expenses: 0, ha_sales: 0, ha_profit: 0 }));
      ce.expenses += amt;
    } else if (inPrev(d)) {
      p.expenses += amt; cat.previous += amt;
    }
  }

  for (const s of sales) {
    const d = s.sale_date;
    const sale = rs(s.sale_paise);
    const profit = rs(s.profit_paise);
    const qty = Number(s.qty) || 0;
    if (inNow(d)) {
      k.ha_sales += sale; k.ha_profit += profit; k.ha_units += qty;
      k.ha_dr_share += rs(s.dr_share_paise); k.ha_holistic += rs(s.holistic_share_paise);
      const mo = months.get(month(d)); if (mo) { mo.ha_sales += sale; mo.ha_profit += profit; }
      const br = bump(brands, s.brand_name || 'Other', () => ({ brand: s.brand_name || 'Other', units: 0, sale: 0, profit: 0, dr_share: 0, holistic: 0 }));
      br.units += qty; br.sale += sale; br.profit += profit; br.dr_share += rs(s.dr_share_paise); br.holistic += rs(s.holistic_share_paise);
      const ce = bump(centres, String(s.clinic_id || ''), () => ({ id: s.clinic_id, name: clinicName(s.clinic_id), collections: 0, expenses: 0, ha_sales: 0, ha_profit: 0 }));
      ce.ha_sales += sale; ce.ha_profit += profit;
      const doc = cleanDoctorName(s.referred_by);
      if (doc) {
        const dr = bump(doctors, doc.toLowerCase(), () => ({ name: doc, bills: new Set(), prevBills: new Set(), collections: 0, previous: 0, ha_units: 0, ha_sales: 0 }));
        dr.ha_units += qty; dr.ha_sales += sale;
      }
    } else if (inPrev(d)) {
      p.ha_sales += sale; p.ha_profit += profit;
    }
  }
  p.bills = prevBills.size;

  const r2 = (n) => Math.round(n * 100) / 100;
  for (const mo of months.values()) {
    mo.net = r2(mo.collections - mo.expenses);
    for (const key of ['collections', 'expenses', 'ha_sales', 'ha_profit']) mo[key] = r2(mo[key]);
  }
  const share = (amt, total) => (total > 0 ? Math.round((amt / total) * 1000) / 10 : 0);

  return {
    period: { from, to, previous: { from: prevFrom, to: prevTo } },
    kpis: {
      collections: r2(k.collections),
      expenses: r2(k.expenses),
      net: r2(k.collections - k.expenses),
      bills: bills.size,
      entries: k.entries,
      average_bill: bills.size ? r2(k.collections / bills.size) : 0,
      ha_sales: r2(k.ha_sales),
      ha_profit: r2(k.ha_profit),
      ha_units: k.ha_units,
      ha_dr_share: r2(k.ha_dr_share),
      ha_holistic: r2(k.ha_holistic),
      change: {
        collections: change(k.collections, p.collections),
        expenses: change(k.expenses, p.expenses),
        net: change(k.collections - k.expenses, p.collections - p.expenses),
        bills: change(bills.size, p.bills),
        ha_sales: change(k.ha_sales, p.ha_sales),
        ha_profit: change(k.ha_profit, p.ha_profit),
      },
      previous: { collections: r2(p.collections), expenses: r2(p.expenses), net: r2(p.collections - p.expenses), bills: p.bills, ha_sales: r2(p.ha_sales), ha_profit: r2(p.ha_profit) },
    },
    months: [...months.values()],
    items: sortBy([...items.values()].filter((i) => i.amount || i.previous).map((i) => ({ ...i, amount: r2(i.amount), previous: r2(i.previous), share: share(i.amount, k.collections), change: change(i.amount, i.previous) })), 'amount'),
    doctors: sortBy([...doctors.values()].map((d) => ({
      name: d.name, bills: d.bills.size, collections: r2(d.collections), previous_bills: d.prevBills.size, previous: r2(d.previous),
      ha_units: d.ha_units, ha_sales: r2(d.ha_sales), total: r2(d.collections + d.ha_sales), change: change(d.collections, d.previous),
    })).filter((d) => d.bills || d.ha_units || d.previous_bills), 'total'),
    centres: sortBy([...centres.values()].map((c) => ({ ...c, collections: r2(c.collections), expenses: r2(c.expenses), net: r2(c.collections - c.expenses), ha_sales: r2(c.ha_sales), ha_profit: r2(c.ha_profit) })), 'collections'),
    expenses: sortBy([...expenseCats.values()].filter((e) => e.amount || e.previous).map((e) => ({ ...e, amount: r2(e.amount), previous: r2(e.previous), share: share(e.amount, k.expenses), change: change(e.amount, e.previous) })), 'amount'),
    brands: sortBy([...brands.values()].map((b) => ({ ...b, sale: r2(b.sale), profit: r2(b.profit), dr_share: r2(b.dr_share), holistic: r2(b.holistic) })), 'sale'),
    methods: sortBy([...methods.values()].map((m) => ({ ...m, amount: r2(m.amount), share: share(m.amount, k.collections) })), 'amount'),
  };
}

/** A short, name-free version of the summary for the AI (no patient names or phone numbers). */
export function aiDigest(summary, centreName) {
  const s = summary;
  return {
    clinic: 'Sri Rudra Speech & Hearing Clinic (audiology, hearing aids, speech-language pathology), Visakhapatnam, India',
    centre: centreName || 'All centres',
    period: s.period,
    totals: s.kpis,
    by_month: s.months,
    income_by_service: s.items.slice(0, 20).map(({ label, entries, amount, previous, share, change: ch }) => ({ service: label, entries, amount, previous, share_pct: share, change_pct: ch })),
    referring_doctors: s.doctors.slice(0, 15).map(({ name, bills, collections, previous, ha_units, ha_sales, change: ch }) => ({ doctor: name, patients: bills, collections, previous, ha_units, ha_sales, change_pct: ch })),
    centres: s.centres,
    expenses_by_category: s.expenses.map(({ label, amount, previous, share, change: ch }) => ({ category: label, amount, previous, share_pct: share, change_pct: ch })),
    hearing_aid_brands: s.brands.slice(0, 10),
    payment_methods: s.methods,
    notes: 'Amounts in Indian rupees. Hearing-aid sales are recorded separately from collections and may overlap with hearing-aid collection entries. "previous" is the same-length period just before.',
  };
}
