// Collection categories for the portal's "Collections" page (money taken at the clinic).
//
// The portal's source code is not available, so its category list is built into the page it sends.
// The Worker swaps that built-in list for this one as the page passes through (see proxy.js).
// Each test or item is its own category: several services paid together are recorded as separate
// entries, one per service, each with its own amount. The "Record tests & items" panel
// (static/__srr/collections.js) records several at once and offers the combinations below.
//
// Rules for changing this list:
// - Never remove or rename an id that is already in use: past entries are stored with that id.
// - New ids: lower case, letters, digits and underscores.
// - If the portal is ever redeployed with a different built-in list, the swap simply does not happen
//   (the page is left exactly as the portal sent it).

export const CATEGORIES = [
  // Hearing tests
  ['pta', 'PTA'],
  ['impedance', 'Impedance'],
  ['tinnitus_evaluation', 'Tinnitus Evaluation'],
  ['bera', 'BERA'],
  ['oae', 'OAE'],
  ['special_tests', 'Special Tests (SISI, Tone Decay)'],
  // Speech
  ['speech_assessment', 'Speech Assessment'],
  ['speech_therapy', 'Speech Therapy'],
  // Hearing aids
  ['hearing_aids', 'Hearing Aids'],
  ['hearing_aid_advance', 'Hearing Aid Advance'],
  ['hearing_aid_programming', 'Hearing Aid Programming'],
  ['ha_repair', 'HA Repair'],
  ['batteries', 'Batteries'],
  ['moulds', 'Moulds'],
  ['receivers', 'Receivers'],
  ['shell_receivers', 'Shell Receivers'],
  ['ear_tips', 'Ear Tips'],
  ['ric_domes', 'RIC Domes'],
  ['huggies', 'Huggies'],
  ['bte_ear_hooks', 'BTE Ear Hooks'],
  ['hearing_aid_accessories', 'Hearing Aid Accessories'],
  // Cochlear implant
  ['mapping', 'Mapping'],
  ['implant_processor', 'Implant Processor'],
  ['implant_headpiece_coil', 'Implant Headpiece/Coil'],
  ['implant_magnet', 'Implant Magnet'],
  ['implant_batteries', 'Implant Batteries'],
  ['implant_ear_hook', 'Implant Ear Hook'],
  ['implant_cable_wire', 'Implant Cable Wire'],
  ['implant_frame', 'Implant Frame'],
  ['implant_microphone_covers', 'Implant Microphone Covers'],
  // id kept from the first list (past entries use it); shown as "Implant Dry Aid Kit" since 30 Nov 2026
  ['implant_dry_bricks', 'Implant Dry Aid Kit'],
  ['implant_sleeves', 'Implant Sleeves'],
  ['implant_accessories', 'Implant Accessories'],
  // Other
  ['backup_audiologist', 'Backup Audiologist'],
  ['other', 'Other'],
];

// Groups for the "Record tests & items" panel on the Collections page (static/__srr/collections.js).
// Every category above appears in exactly one group (checked by the tests).
export const GROUPS = [
  ['Hearing tests', ['pta', 'impedance', 'tinnitus_evaluation', 'bera', 'oae', 'special_tests']],
  ['Speech', ['speech_assessment', 'speech_therapy']],
  ['Hearing aids', ['hearing_aids', 'hearing_aid_advance', 'hearing_aid_programming', 'ha_repair', 'batteries', 'moulds',
    'receivers', 'shell_receivers', 'ear_tips', 'ric_domes', 'huggies', 'bte_ear_hooks', 'hearing_aid_accessories']],
  ['Cochlear implant', ['mapping', 'implant_processor', 'implant_headpiece_coil', 'implant_magnet', 'implant_batteries',
    'implant_ear_hook', 'implant_cable_wire', 'implant_frame', 'implant_microphone_covers', 'implant_dry_bricks',
    'implant_sleeves', 'implant_accessories']],
  ['Other', ['backup_audiologist', 'other']],
];

// One-tap combinations: picking one ticks its tests. Each test is still saved as its own entry
// (its own category and amount), so per-test totals in reports stay correct.
export const COMBINATIONS = [
  ['PTA & Impedance', ['pta', 'impedance']],
  ['PTA & Tinnitus Evaluation', ['pta', 'tinnitus_evaluation']],
  ['Impedance & Tinnitus Evaluation', ['impedance', 'tinnitus_evaluation']],
  ['BERA & OAE', ['bera', 'oae']],
  ['BERA, OAE & Impedance', ['bera', 'oae', 'impedance']],
  ['PTA, Impedance, OAE & BERA', ['pta', 'impedance', 'oae', 'bera']],
];

// What the page script gets: groups with labels, and the combinations.
export function pickerConfig() {
  const label = Object.fromEntries(CATEGORIES);
  return {
    groups: GROUPS.map(([title, ids]) => ({ title, items: ids.map((id) => [id, label[id]]) })),
    combos: COMBINATIONS.map(([name, ids]) => ({ name, ids })),
  };
}

// The list exactly as it is built into the portal today (seen on admin.srirudraspeechandhearing.com,
// 26 Nov 2026). Only this exact text is replaced.
export const PORTAL_CATEGORIES = [
  ['pta', 'PTA'],
  ['impedance', 'Impedance'],
  ['bera', 'BERA'],
  ['oae', 'OAE'],
  ['tinnitus_evaluation', 'Tinnitus Evaluation'],
  ['hearing_aids', 'Hearing Aids'],
  ['hearing_aid_advance', 'Hearing Aid Advance'],
  ['ha_repair', 'HA Repair'],
  ['batteries', 'Batteries'],
  ['moulds', 'Moulds'],
  ['receivers', 'Receivers'],
  ['shell_receivers', 'Shell Receivers'],
  ['speech_therapy', 'Speech Therapy'],
  ['backup_audiologist', 'Backup Audiologist'],
  ['other', 'Other'],
];

// How the portal's built code writes the list of ids and the id → label table.
const idList = (list) => JSON.stringify(list.map(([id]) => id));
const labelTable = (list, quoteKeys) => `{${list.map(([id, label]) => `${quoteKeys ? JSON.stringify(id) : id}:${JSON.stringify(label)}`).join(',')}}`;

const OLD_IDS = `=${idList(PORTAL_CATEGORIES)}`;
const OLD_LABELS = `=${labelTable(PORTAL_CATEGORIES, false)}`;
const NEW_IDS = `=${idList(CATEGORIES)}`;
const NEW_LABELS = `=${labelTable(CATEGORIES, true)}`;

// ---------- Expenses ----------
// The Expenses page has its own built-in list of ids; its labels come from the ids (underscores become
// spaces, each word capitalised), so there is no label table. Same rules as above: never remove or
// rename an id in use. Added 3 Dec 2026: Courier and RTC Courier (bus parcel service).
export const PORTAL_EXPENSE_CATEGORIES = ['rent', 'salary', 'consumables', 'utilities', 'equipment', 'travel', 'marketing', 'other'];
export const EXPENSE_CATEGORIES = ['rent', 'salary', 'consumables', 'utilities', 'equipment', 'travel', 'marketing', 'courier', 'rtc_courier', 'other'];

const OLD_EXPENSE_IDS = `=${JSON.stringify(PORTAL_EXPENSE_CATEGORIES)}`;
const NEW_EXPENSE_IDS = `=${JSON.stringify(EXPENSE_CATEGORIES)}`;
// The portal's id -> label helper. Patched so "rtc" reads "RTC" (the only all-capitals word in the lists).
const OLD_LABEL_FN = 'Xe=s=>String(s||"").replace(/_/g," ").replace(/\\b\\w/g,u=>u.toUpperCase())';
const NEW_LABEL_FN = `${OLD_LABEL_FN}.replace(/\\bRtc\\b/g,"RTC")`;

/**
 * Swap the portal's built-in category list for CATEGORIES.
 * Also swaps the Expenses list for EXPENSE_CATEGORIES and teaches the label helper "RTC".
 * Returns { html, ids, labels, expenses, labelFn }: whether each part was found and replaced.
 */
export function patchCategories(html) {
  let out = String(html);
  const ids = out.includes(OLD_IDS);
  if (ids) out = out.split(OLD_IDS).join(NEW_IDS);
  const labels = out.includes(OLD_LABELS);
  if (labels) out = out.split(OLD_LABELS).join(NEW_LABELS);
  const expenses = out.includes(OLD_EXPENSE_IDS);
  if (expenses) out = out.split(OLD_EXPENSE_IDS).join(NEW_EXPENSE_IDS);
  const labelFn = out.includes(OLD_LABEL_FN);
  if (labelFn) out = out.split(OLD_LABEL_FN).join(NEW_LABEL_FN);
  return { html: out, ids, labels, expenses, labelFn };
}
