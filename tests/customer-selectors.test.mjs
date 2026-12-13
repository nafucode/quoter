import test from 'node:test';
import assert from 'node:assert/strict';
import { filterCustomerSuggestions } from '../src/utils/customerSuggestions.ts';
import { getCountryGroups, popularCountries } from '../src/data/countryOptions.ts';

test('customer initial matching ignores case, then longer queries allow partial names', () => {
  const options = [{ name: 'West Alpha' }, { name: 'Atlas' }, { name: 'alpha lifts' }, { name: '北京客户' }];
  const names = (value) => filterCustomerSuggestions(options, value).map(o => o.name);
  assert.deepEqual(names(' A '), ['alpha lifts', 'Atlas']);
  assert.deepEqual(names('ALPHA'), ['alpha lifts', 'West Alpha']);
  assert.deepEqual(names('北'), ['北京客户']);
  assert.deepEqual(names('ZZ'), []);
  assert.equal(names('').length, options.length);
});

test('countries rank local usage first and appear only once in the dropdown', () => {
  const defaults = getCountryGroups([]);
  assert.deepEqual(defaults[0].options, popularCountries);
  const groups = getCountryGroups([
    { country: 'Tanzania' }, { state: { country: 'Oman' } }, { country: 'Oman' }, { country: 'Unknown' },
  ]);
  assert.deepEqual(groups[0].options.slice(0, 2).map(o => o.value), ['Oman', 'Tanzania']);
  const values = groups.flatMap(g => g.options.map(o => o.value));
  assert.equal(values.length, new Set(values).size);
  assert.equal(values.length, defaults.flatMap(g => g.options).length);
});
