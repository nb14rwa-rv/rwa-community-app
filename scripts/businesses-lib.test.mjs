import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseCsv } from './csv-util.mjs';
import { guessCategory, normalisePhone, buildInsertSql } from './businesses-lib.mjs';

const rows = parseCsv(readFileSync(new URL('./fixtures/businesses.csv', import.meta.url), 'utf8'));

test('guessCategory maps keywords to the directory categories and defaults to other', () => {
  assert.equal(guessCategory('Rosewood beauty parlour'), 'beautician');
  assert.equal(guessCategory("Whiskers' Cat Haven"), 'pet_care');
  assert.equal(guessCategory('Sample Travels'), 'travel_courier');
  assert.equal(guessCategory('Example Skin Clinic'), 'doctor');
  assert.equal(guessCategory('Example Badminton Academy'), 'yoga_fitness');
  assert.equal(guessCategory('Little Joy Academy Preschool'), 'academy_classes');
  assert.equal(guessCategory('Sample Dry Cleaners - Nagarbhavi'), 'dry_cleaning');
  assert.equal(guessCategory('Bright Solar Pvt Ltd'), 'solar');
  assert.equal(guessCategory('Bright Sunfactory Pvt Ltd'), 'solar');
  assert.equal(guessCategory('Mystery Works'), 'other');
});

test('normalisePhone gives 91 plus ten digits, or null when it cannot be a phone number', () => {
  assert.equal(normalisePhone('8904200000'), '918904200000');
  assert.equal(normalisePhone('+91 99800 00000'), '919980000000');
  assert.equal(normalisePhone('not-a-number'), null);
  assert.equal(normalisePhone(''), null);
});

test('buildInsertSql escapes quotes, nulls the missing, approves, has no person, and is safe to run twice', () => {
  const sql = buildInsertSql(rows);
  assert.match(sql, /'Whiskers'' Cat Haven'/);
  assert.match(sql, /'918904200000'/);
  assert.match(sql, /'approved'/);
  assert.doesNotMatch(sql, /person_id/);
  assert.equal((sql.match(/where not exists \(select 1 from business_listings where lower\(business_name\) = lower\(/g) ?? []).length, rows.length);
  // bad website (no scheme) and bad phone become null rather than failing the table checks
  const mystery = sql.split('\n').find((l) => l.includes("'Mystery Works'"));
  assert.match(mystery, /null, null/);
  assert.match(sql, /^begin;/);
  assert.match(sql.trimEnd(), /commit;$/);
});

test('two businesses that share a phone number are both kept', () => {
  const sql = buildInsertSql(rows);
  assert.equal((sql.match(/'919606000000'/g) ?? []).length, 2);
  assert.ok(sql.includes("'Twin Salon A'") && sql.includes("'Twin Salon B'"));
});
