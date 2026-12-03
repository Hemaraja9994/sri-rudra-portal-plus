// Referring doctors: one saved list for every centre, kept in Workers KV (key config/doctors).
// The Collections panel offers it as a drop-down; a new name typed there is added to it.
// Old collections keep the doctor inside Notes ("Ref: Dr. Suneel"); the Collections list shows it in
// its own "Referred by" column by reading Notes, so no stored entry is ever changed.

export const DOCTORS_KEY = 'config/doctors';
export const MAX_DOCTORS = 500;

/** "dr. suneel  kumar" -> "Suneel Kumar": no "Dr." prefix (the slip and bill print it), single spaces, capitals. */
export function cleanDoctorName(value) {
  let name = String(value == null ? '' : value).replace(/\s+/g, ' ').trim();
  while (/^dr\b\.?\s*/i.test(name)) name = name.replace(/^dr\b\.?\s*/i, '').trim();
  name = name.slice(0, 80);
  return name.replace(/(^|[\s.'-])([a-z])/g, (_, sep, ch) => sep + ch.toUpperCase());
}

/** Adds a name unless the list already has it (ignoring case and the "Dr." prefix). Sorted A–Z. */
export function addDoctor(list, value) {
  const name = cleanDoctorName(value);
  const doctors = Array.isArray(list) ? list.filter((d) => typeof d === 'string' && d) : [];
  if (!name) return { doctors, name: '', added: false };
  const existing = doctors.find((d) => d.toLowerCase() === name.toLowerCase());
  if (existing) return { doctors, name: existing, added: false };
  if (doctors.length >= MAX_DOCTORS) throw new Error('The doctor list is full.');
  const next = [...doctors, name].sort((a, b) => a.localeCompare(b, 'en', { sensitivity: 'base' }));
  return { doctors: next, name, added: true };
}
