// node --test shared/services.test.js
import assert from 'node:assert/strict';
import test from 'node:test';

import {
  PRICED,
  SERVICE_COMBOS,
  SERVICE_GROUPS,
  SERVICE_IDS,
  normalizePrices,
  normalizeServices,
  parseServices,
  servicesTotal,
  toPaise,
} from './services.js';

test('the checklist has every requested test and item, and no money-only lines', () => {
  for (const id of ['pta', 'impedance', 'tinnitus_evaluation', 'bera', 'oae', 'special_tests', 'speech_assessment',
    'hearing_aid_programming', 'ear_tips', 'huggies', 'ric_domes', 'bte_ear_hooks', 'hearing_aid_accessories', 'mapping',
    'implant_batteries', 'implant_processor', 'implant_ear_hook', 'implant_cable_wire', 'implant_frame', 'implant_dry_bricks',
    'implant_sleeves', 'implant_accessories']) {
    assert.ok(SERVICE_IDS.includes(id), id);
  }
  assert.ok(!SERVICE_IDS.includes('other'));
  assert.ok(!SERVICE_IDS.includes('backup_audiologist'));
  assert.equal(new Set(SERVICE_IDS).size, SERVICE_IDS.length);
  for (const c of SERVICE_COMBOS) for (const id of c.ids) assert.ok(SERVICE_IDS.includes(id), `${c.name}: ${id}`);
  assert.deepEqual(SERVICE_GROUPS.filter((g) => g.slipAll).map((g) => g.title), ['Hearing tests', 'Speech']);
  assert.ok(!PRICED.some(([id]) => id === 'other'));
});

test('rupees become paise; blanks stay blank; nonsense is refused', () => {
  assert.equal(toPaise('500'), 50000);
  assert.equal(toPaise('1,250.50'), 125050);
  assert.equal(toPaise('₹ 300'), 30000);
  assert.equal(toPaise(''), null);
  assert.equal(toPaise(undefined), null);
  assert.throws(() => toPaise('abc'));
  assert.throws(() => toPaise('-5'));
});

test('a checklist is saved in checklist order, with a readable title and body', () => {
  const e = normalizeServices({
    entry_date: '2026-11-30',
    referred_by: '  Suneel K  ',
    items: [
      { id: 'oae', status: 'recommended', amount: '' },
      { id: 'pta', status: 'done', amount: '500' },
      { id: 'pta', status: 'recommended', amount: '1' }, // duplicate ignored
      { id: 'nonsense', status: 'done' }, // unknown ignored
      { id: 'impedance', status: 'weird', amount: '400' }, // unknown status -> recommended
    ],
  });
  assert.equal(e.kind, 'services');
  assert.equal(e.entry_date, '2026-11-30');
  const data = parseServices(e.body);
  assert.deepEqual(data.items.map((it) => it.id), ['pta', 'impedance', 'oae']);
  assert.deepEqual(data.items.map((it) => it.status), ['done', 'recommended', 'recommended']);
  assert.equal(data.referred_by, 'Suneel K');
  assert.equal(servicesTotal(data.items), 90000);
  assert.equal(e.title, 'Done: PTA · Recommended: Impedance, OAE · ₹900');
  assert.ok(e.title.length <= 160 && e.body.length <= 4000);
});

test('a checklist needs a date and at least one tick', () => {
  assert.throws(() => normalizeServices({ items: [{ id: 'pta' }] }), /date/);
  assert.throws(() => normalizeServices({ entry_date: '2026-11-30', items: [] }), /Tick/);
  assert.throws(() => normalizeServices({ entry_date: '2026-11-30', items: [{ id: 'pta', amount: 'x' }] }), /amount/);
});

test('every item ticked at once still fits the stored limits', () => {
  const e = normalizeServices({ entry_date: '2026-11-30', items: SERVICE_IDS.map((id) => ({ id, status: 'done', amount: '99999' })) });
  assert.ok(e.title.length <= 160);
  assert.ok(e.body.length <= 4000, `body ${e.body.length}`);
});

test('the price list keeps known items only', () => {
  const { prices } = normalizePrices({ prices: { pta: '500', impedance: 40000, other: '10', made_up: '5', oae: '' } });
  assert.deepEqual(prices, { pta: 50000, impedance: 40000 });
  assert.throws(() => normalizePrices({ prices: { pta: 'lots' } }));
  assert.deepEqual(normalizePrices({}).prices, {});
});

test('an unreadable body is not a checklist', () => {
  assert.equal(parseServices('plain text'), null);
  assert.equal(parseServices('{"items":"no"}'), null);
});

import { BILL_DEFAULTS, centreDetails, normalizeCentres, rupeesInWords } from './services.js';

test('amounts in words use the Indian system', () => {
  assert.equal(rupeesInWords(900), 'Nine hundred rupees only');
  assert.equal(rupeesInWords(1234567), 'Twelve lakh thirty-four thousand five hundred sixty-seven rupees only');
  assert.equal(rupeesInWords(15000.5), 'Fifteen thousand rupees and fifty paise only');
  assert.equal(rupeesInWords(0), 'Zero rupees only');
  assert.equal(rupeesInWords(21000000), 'Two crore ten lakh rupees only');
});

test('bill details: defaults from the paper bill, centre values on top, known fields only', () => {
  const { centres, next_bill_no } = normalizeCentres({ centres: { 5: { address: '  MVP  Double Road ', phone: '+91 70320 54275', junk: 'x' }, abc: { phone: '1' }, 7: { phone: '' }, default: { gstin: '37AFFFS3375C1ZY', terms: ' One \n\n Two  ' } }, next_bill_no: '494' });
  assert.deepEqual(centres['5'], { address: 'MVP Double Road', phone: '+91 70320 54275' });
  assert.equal(centres['7'], undefined);
  assert.equal(centres.abc, undefined);
  assert.equal(centres.default.terms, 'One\nTwo');
  assert.equal(next_bill_no, 494);
  const d = centreDetails({ centres }, 5);
  assert.equal(d.address, 'MVP Double Road');
  assert.equal(d.gstin, '37AFFFS3375C1ZY');
  assert.equal(centreDetails({}, 9).phone, BILL_DEFAULTS.phone);
  assert.throws(() => normalizeCentres({ next_bill_no: 'abc' }));
});
