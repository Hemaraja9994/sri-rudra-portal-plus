// node --test shared/doctors.test.js
import assert from 'node:assert/strict';
import test from 'node:test';

import { addDoctor, cleanDoctorName } from './doctors.js';

test('names are tidied: no "Dr." prefix, single spaces, capitals', () => {
  assert.equal(cleanDoctorName('suneel'), 'Suneel');
  assert.equal(cleanDoctorName('Dr suneel'), 'Suneel');
  assert.equal(cleanDoctorName('dr. Dr.  suneel   kumar'), 'Suneel Kumar');
  assert.equal(cleanDoctorName('  '), '');
  assert.equal(cleanDoctorName('K. V. Rao'), 'K. V. Rao');
  assert.equal(cleanDoctorName('Drishya'), 'Drishya');
});

test('a name already on the list is not added again', () => {
  let r = addDoctor([], 'dr suneel');
  assert.deepEqual(r, { doctors: ['Suneel'], name: 'Suneel', added: true });
  r = addDoctor(r.doctors, 'SUNEEL');
  assert.equal(r.added, false);
  assert.equal(r.name, 'Suneel');
  r = addDoctor(r.doctors, 'anitha');
  assert.deepEqual(r.doctors, ['Anitha', 'Suneel']);
  assert.equal(addDoctor(r.doctors, '').added, false);
});
