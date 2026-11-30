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

// ---------- bill / receipt details ----------
// The portal keeps only a centre's name and city, so the bill letterhead is kept here in Workers KV
// (key config/centres): 'default' holds the details printed for every centre (prefilled from the
// clinic's paper bill book), and a centre id holds only what is different for that centre.
// Every field can be changed in the Price list page, and again on each bill before printing.
export const CENTRES_KEY = 'config/centres';
export const BILLNO_KEY = 'config/billno';
export const CENTRE_FIELDS = [
  ['title', 'Name on bill', 120],
  ['address', 'Address', 300],
  ['phone', 'Phone', 80],
  ['email', 'Email', 120],
  ['gstin', 'GSTIN', 20],
  ['clinician', 'Audiologist / SLP', 120],
  ['reg_no', 'RCI / registration no.', 60],
  ['terms', 'Terms printed on hearing-aid bills (one per line)', 3000],
  ['footer', 'Note at the bottom', 300],
];

export const BILL_DEFAULTS = {
  title: 'Sri Rudra Speech & Hearing Clinic',
  address: 'Flat no 211 & 212, HIG-207/4, Second Floor, Bhavana Heights, Beside Kotak Mahindra Bank, M.V.P. Colony, Visakhapatnam-13.',
  phone: '90323 89666, 98498 48516',
  email: '',
  gstin: '37AFFFS3375C1ZY',
  clinician: '',
  reg_no: '',
  terms: [
    'I understand that it is an aid for better hearing and would not restore my hearing completely. I hereby agree to purchase the hearing aid mentioned in the bill and agree to pay the amount mentioned and honour the following terms and conditions.',
    'Hearing aids once sold are not returnable.',
    'Hearing aids are meant to help to hear better and not a substitute for normal hearing. The benefit from the hearing aids to the user may vary depending upon the type & degree of hearing loss and several other factors.',
    'Hearing aids carry one / two years of warranty which is provided by the respective company. The warranty does not cover receivers, batteries, cords, ear moulds & ear tips.',
    'Hearing aids are very delicate electronic instruments which may get damaged if not used carefully.',
    'The firm will not be responsible for any damage or defect caused because of leakage of battery or any physical defect caused due to mishandling of hearing aid.',
    'Packing, forwarding & courier charges will be applicable along with repair charges, when the hearing aids are sent to the company for repair & servicing after warranty period.',
  ].join('\n'),
  footer: '',
};

const cleanField = (value, max, multiline) => {
  let text = String(value ?? '');
  text = multiline ? text.split(/\r?\n/).map((l) => l.replace(/[ \t]+/g, ' ').trim()).filter(Boolean).join('\n') : text.replace(/\s+/g, ' ').trim();
  return text.slice(0, max);
};

// { centres: { default: {...}, '5': {...} } } -> only known fields; for a centre, empty means "use default".
export function normalizeCentres(input = {}) {
  const raw = input && typeof input.centres === 'object' && input.centres ? input.centres : {};
  const centres = {};
  for (const [id, value] of Object.entries(raw)) {
    if (!(id === 'default' || /^\d{1,9}$/.test(id)) || !value || typeof value !== 'object') continue;
    const out = {};
    for (const [key, , max] of CENTRE_FIELDS) {
      const text = cleanField(value[key], max, key === 'terms');
      if (text || (id === 'default' && value[key] !== undefined)) out[key] = text;
    }
    if (Object.keys(out).length) centres[id] = out;
  }
  let nextBillNo = null;
  if (input.next_bill_no !== undefined && input.next_bill_no !== null && String(input.next_bill_no).trim() !== '') {
    nextBillNo = Number(input.next_bill_no);
    if (!Number.isInteger(nextBillNo) || nextBillNo < 1 || nextBillNo > 99999999) throw new Error('Type a whole number for the next bill number.');
  }
  return { centres, next_bill_no: nextBillNo };
}

// The details printed for one centre: the defaults, then that centre's own values on top.
export function centreDetails(stored, clinicId) {
  const all = (stored && stored.centres) || {};
  const out = { ...BILL_DEFAULTS, ...(all.default || {}) };
  for (const [k, v] of Object.entries(all[String(clinicId)] || {})) if (v) out[k] = v;
  return out;
}

// 1234567 -> "Twelve lakh thirty-four thousand five hundred sixty-seven" (Indian numbering).
export function rupeesInWords(amount) {
  const ones = ['', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve',
    'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
  const tens = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];
  const two = (n) => (n < 20 ? ones[n] : `${tens[Math.floor(n / 10)]}${n % 10 ? `-${ones[n % 10]}` : ''}`);
  const three = (n) => [n >= 100 ? `${ones[Math.floor(n / 100)]} hundred` : '', two(n % 100)].filter(Boolean).join(' ');
  const whole = Math.floor(Number(amount) || 0);
  const paise = Math.round(((Number(amount) || 0) - whole) * 100);
  if (whole === 0 && paise === 0) return 'Zero rupees only';
  const parts = [];
  let n = whole;
  const crore = Math.floor(n / 10000000); n %= 10000000;
  const lakh = Math.floor(n / 100000); n %= 100000;
  const thousand = Math.floor(n / 1000); n %= 1000;
  if (crore) parts.push(`${crore >= 100 ? three(crore) : two(crore)} crore`);
  if (lakh) parts.push(`${two(lakh)} lakh`);
  if (thousand) parts.push(`${two(thousand)} thousand`);
  if (n) parts.push(three(n));
  let text = parts.join(' ');
  text = text ? `${text} rupees` : '';
  if (paise) text = `${text}${text ? ' and ' : ''}${two(paise)} paise`;
  return `${text.charAt(0).toUpperCase()}${text.slice(1)} only`;
}
