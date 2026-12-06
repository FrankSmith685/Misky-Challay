import assert from 'node:assert/strict';
import test from 'node:test';
import { qualityChecklistComplete } from '../modules/cakes/qualityChecklist';

const reviewed = { size: true, message: true, colors: true, packaging: true };

test('la calidad se completa sin pedir alérgenos', () => {
  assert.equal(qualityChecklistComplete(reviewed, true, false), true);
  assert.equal(qualityChecklistComplete({ ...reviewed, allergens: false }, true, false), true);
});

test('se mantienen la foto y las cuatro verificaciones de la torta', () => {
  assert.equal(qualityChecklistComplete(reviewed, false, false), false);
  for (const key of Object.keys(reviewed)) {
    assert.equal(qualityChecklistComplete({ ...reviewed, [key]: false }, true, false), false);
  }
  assert.equal(qualityChecklistComplete(null, true, false), false);
});

test('un diseño especial conserva su revisión de referencia', () => {
  assert.equal(qualityChecklistComplete(reviewed, true, true), false);
  assert.equal(qualityChecklistComplete({ ...reviewed, reference: true }, true, true), true);
});
