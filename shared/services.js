// Tests & services: the checklist on a patient's page, the printable referral slip and the price list.
//
// The items are the same as the Collections categories (worker/categories.js), so a test ticked on a
// patient's page and the money taken for it use the same id and name. The "Other" group (backup
// audiologist, other) is money-only and is left out of the clinical checklist.
//
// A checklist is saved as one timeline entry of kind 'services' (clin_entries): the title is a short
// summary and the body is JSON (see normalizeServices). No new table is needed.
// The price list (one for every centre) is kept as one JSON value in Workers KV (binding FILES).

import { CATEGORIES, COMBINATIONS, GROUPS } from '../worker/categories.js';

export const SERVICE_KIND = 'services';
export const SERVICE_KIND_LABEL = 'Tests & services';
export const PRICES_KEY = 'config/prices';

export const SERVICE_STATUSES = [['recommended', 'Recommended'], ['done', 'Done']];

const LABEL = Object.fromEntries(CATEGORIES);
const CLINICAL_GROUPS = GROUPS.filter(([title]) => title !== 'Other');

// Groups shown on the patient page and the slip: [{ title, items: [[id, label]], slipAll }].
// On the printed slip, groups with slipAll show every box (ticked or not), like the paper slip;
// the others (hearing aid and implant items) show only what was ticked.
export const SERVICE_GROUPS = CLINICAL_GROUPS.map(([title, ids]) => ({
  title,
  items: ids.map((id) => [id, LABEL[id]]),
  slipAll: title === 'Hearing tests' || title === 'Speech',
}));

export const SERVICE_IDS = SERVICE_GROUPS.flatMap((g) => g.items.map(([id]) => id));
export const SERVICE_COMBOS = COMBINATIONS.map(([name, ids]) => ({ name, ids }));

// Every item that can carry a price: all Collections categories except 'other'
// (its amount is different every time).
export const PRICED = CATEGORIES.filter(([id]) => id !== 'other');

export function serviceLabel(id) {
  return LABEL[id] || id;
}

export function rupees(paise) {
  const n = Number(paise || 0) / 100;
  return `₹${n.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
}

// Rupees typed by a person -> whole paise, or null for blank. Throws on nonsense.
export function toPaise(value, what = 'price') {
  if (value === null || value === undefined || String(value).trim() === '') return null;
  const n = Number(String(value).replace(/[,\s₹]/g, ''));
  if (!Number.isFinite(n) || n < 0 || n > 10000000) throw new Error(`Type a valid ${what} in rupees.`);
  return Math.round(n * 100);
}

// The stored price list: { prices: { id: paise }, updated_at, updated_by_name }. Unknown ids dropped.
export function normalizePrices(input = {}) {
  const raw = input && typeof input.prices === 'object' && input.prices ? input.prices : {};
  const allowed = new Set(PRICED.map(([id]) => id));
  const prices = {};
  for (const [id, value] of Object.entries(raw)) {
    if (!allowed.has(id)) continue;
    const paise = Number.isInteger(value) ? value : toPaise(value, `price for ${serviceLabel(id)}`);
    if (paise === null) continue;
    if (!Number.isInteger(paise) || paise < 0 || paise > 1000000000) throw new Error(`Type a valid price for ${serviceLabel(id)}.`);
    prices[id] = paise;
  }
  return { prices };
}

const isIsoDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`));
const clean = (v, max) => {
  const s = String(v ?? '').replace(/\s+/g, ' ').trim();
  return s ? s.slice(0, max) : null;
};

/**
 * Check a checklist sent by the page and turn it into a timeline entry.
 * input: { entry_date, referred_by, notes, items: [{ id, status, amount (rupees) or paise }] }
 * Returns { kind, entry_date, title, body } with body = JSON { v, items, referred_by, notes }.
 */
export function normalizeServices(input = {}) {
  const entryDate = input.entry_date ? String(input.entry_date) : '';
  if (!isIsoDate(entryDate)) throw new Error('Pick the date.');
  const statuses = new Set(SERVICE_STATUSES.map(([s]) => s));
  const seen = new Set();
  const items = [];
  for (const it of Array.isArray(input.items) ? input.items : []) {
    const id = String(it?.id || '');
    if (!SERVICE_IDS.includes(id) || seen.has(id)) continue;
    seen.add(id);
    const status = statuses.has(it.status) ? it.status : 'recommended';
    let paise = null;
    if (Number.isInteger(it.paise)) paise = it.paise;
    else paise = toPaise(it.amount, `amount for ${serviceLabel(id)}`);
    if (paise !== null && (paise < 0 || paise > 1000000000)) throw new Error(`Type a valid amount for ${serviceLabel(id)}.`);
    items.push({ id, status, paise });
  }
  if (items.length === 0) throw new Error('Tick at least one test or service.');
  // Keep the checklist order, whatever order the page sent.
  items.sort((a, b) => SERVICE_IDS.indexOf(a.id) - SERVICE_IDS.indexOf(b.id));
  const referredBy = clean(input.referred_by, 120);
  const notes = clean(input.notes, 600);
  return {
    kind: SERVICE_KIND,
    entry_date: entryDate,
    title: servicesTitle(items),
    body: JSON.stringify({ v: 1, items, referred_by: referredBy, notes }),
  };
}

export function servicesTotal(items) {
  return (items || []).reduce((sum, it) => sum + (Number.isInteger(it.paise) ? it.paise : 0), 0);
}

// "Done: PTA, Impedance · Recommended: OAE · ₹1,200" (at most 160 characters, the title limit).
export function servicesTitle(items) {
  const part = (status, word) => {
    const names = items.filter((it) => it.status === status).map((it) => serviceLabel(it.id));
    return names.length ? `${word}: ${names.join(', ')}` : '';
  };
  const total = servicesTotal(items);
  const text = [part('done', 'Done'), part('recommended', 'Recommended'), total ? rupees(total) : ''].filter(Boolean).join(' · ');
  return text.length > 160 ? `${text.slice(0, 157)}…` : text;
}

// A saved entry's body back into { items, referred_by, notes }; null when it is not readable.
export function parseServices(body) {
  try {
    const data = JSON.parse(body);
    if (!data || !Array.isArray(data.items)) return null;
    return {
      items: data.items.filter((it) => it && typeof it.id === 'string'),
      referred_by: data.referred_by || null,
      notes: data.notes || null,
    };
  } catch {
    return null;
  }
}
