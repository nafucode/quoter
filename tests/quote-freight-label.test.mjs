import test from 'node:test';
import assert from 'node:assert/strict';
import { quoteFreightLabel } from '../src/utils/quoteFreightLabel.ts';

test('FOB allows a full custom freight label without adding a prefix or punctuation', () => {
  assert.equal(quoteFreightLabel('FOB', '  Local charges included  ', 'Default'), 'Local charges included');
});

test('empty, legacy, and non-FOB quotes keep the existing freight label', () => {
  for (const [type, label] of [['FOB', '  '], ['FOB', undefined], ['CIF', 'Custom'], ['EXW', 'Custom']]) {
    assert.equal(quoteFreightLabel(type, label, 'Default'), 'Default');
  }
});
