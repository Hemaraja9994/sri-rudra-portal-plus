// node --test shared/finance.test.js
import assert from 'node:assert/strict';
import test from 'node:test';

import { aiDigest, monthsBetween, parseCollectionNotes, previousPeriod, summarizeFinance } from './finance.js';

test('periods and months', () => {
  assert.deepEqual(previousPeriod('2026-12-01', '2026-12-31'), { from: '2026-10-31', to: '2026-11-30', days: 31 });
  assert.deepEqual(monthsBetween('2026-11-15', '2027-01-02'), ['2026-11', '2026-12', '2027-01']);
});

test('notes are read for patient, doctor and bill', () => {
  assert.deepEqual(parseCollectionNotes('Patient: trail mama · Ref: Dr. Dr suneel · PTA & Impedance · Bill No. 11'), { patient: 'trail mama', doctor: 'Suneel', bill: '11' });
  assert.deepEqual(parseCollectionNotes(''), { patient: '', doctor: '', bill: '' });
});

test('totals, bills, doctors, centres and change vs previous period', () => {
  const rows = {
    collections: [
      { id: 1, clinic_id: 9, collection_date: '2026-12-03', category: 'bera', amount_paise: 300000, method: 'cash', notes: 'Patient: a · Ref: Dr. Dr suneel · Bill No. 11' },
      { id: 2, clinic_id: 9, collection_date: '2026-12-03', category: 'pta', amount_paise: 50000, method: 'cash', notes: 'Patient: a · Ref: Dr. Dr suneel · Bill No. 11' },
      { id: 3, clinic_id: 9, collection_date: '2026-12-01', category: 'pta', amount_paise: 50000, method: 'upi', notes: 'Patient: b · Ref: Dr. suneel · Bill No. 10' },
      { id: 4, clinic_id: 2, collection_date: '2026-11-20', category: 'pta', amount_paise: 40000, method: 'cash', notes: 'Patient: c · Ref: Dr. Anitha · Bill No. 9' },
    ],
    expenses: [
      { id: 1, clinic_id: 9, spent_on: '2026-12-02', category: 'rtc_courier', amount_paise: 15000 },
      { id: 2, clinic_id: 9, spent_on: '2026-11-25', category: 'rent', amount_paise: 1000000 },
    ],
    sales: [{ clinic_id: 9, sale_date: '2026-12-02', qty: 2, sale_paise: 10000000, profit_paise: 4000000, dr_share_paise: 2000000, holistic_share_paise: 2000000, referred_by: 'Dr Suneel', brand_name: 'Signia' }],
  };
  const s = summarizeFinance(rows, { from: '2026-12-01', to: '2026-12-31', prevFrom: '2026-10-31', prevTo: '2026-11-30' },
    { labels: { bera: 'BERA', pta: 'PTA' }, clinics: [{ id: 9, name: 'MVP' }, { id: 2, name: 'Kondapur' }] });
  assert.equal(s.kpis.collections, 4000);
  assert.equal(s.kpis.expenses, 150);
  assert.equal(s.kpis.net, 3850);
  assert.equal(s.kpis.bills, 2);
  assert.equal(s.kpis.previous.collections, 400);
  assert.equal(s.kpis.change.collections, 900);
  assert.equal(s.kpis.ha_sales, 100000);
  assert.equal(s.items[0].label, 'BERA');
  assert.equal(s.items.find((i) => i.id === 'pta').previous, 400);
  const suneel = s.doctors.find((d) => d.name === 'Suneel');
  assert.deepEqual([suneel.bills, suneel.collections, suneel.ha_units, suneel.ha_sales], [2, 4000, 2, 100000]);
  assert.equal(s.doctors.find((d) => d.name === 'Anitha').previous_bills, 1);
  assert.equal(s.expenses[0].label, 'RTC Courier');
  assert.equal(s.centres[0].name, 'MVP');
  assert.equal(s.centres[0].net, 3850);
  assert.equal(s.months.length, 1);
  assert.equal(s.methods[0].method, 'Cash');
  const digest = JSON.stringify(aiDigest(s));
  assert.ok(!digest.includes('"a"') && !/Patient/.test(digest), 'no patient names go to the AI');
});
