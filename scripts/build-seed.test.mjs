import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { similarity, normalizeName, sameName } from './name-match.mjs';

const fx = (f) => new URL(`./fixtures/${f}`, import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
const script = new URL('./build-seed.mjs', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');

function build() {
  const out = mkdtempSync(join(tmpdir(), 'seed-'));
  const stdout = execFileSync('node', [script, fx('houses.csv'), fx('people.csv'), fx('sites.csv'), out], { encoding: 'utf8' });
  return { sql: readFileSync(join(out, 'seed.sql'), 'utf8'), report: readFileSync(join(out, 'seed-report.txt'), 'utf8'), stdout, out };
}
const { sql, report, stdout } = build();
const count = (re) => (sql.match(re) || []).length;
const reportHouses = (prefix) => {
  const line = report.split('\n').find((l) => l.startsWith(prefix));
  assert.ok(line, `report line missing: ${prefix}`);
  const m = line.match(/houses: (.*)$/);
  return m ? m[1].split(', ').filter(Boolean) : [];
};
const headFor = (house) => {
  const m = sql.match(new RegExp(`insert into house_heads \\(house_no, person_id, source, confirmed\\) values \\('${house.replace(/\//g, '\\/')}', \\(select id from people where seed_id = '([^']+)'\\), '([^']+)', false\\);`));
  return m ? { seed: m[1], source: m[2] } : null;
};

test('name matching', () => {
  assert.equal(normalizeName("S Ramesh"), 'ramesh');
  assert.equal(normalizeName('Ramesh S'), 'ramesh');
  assert.equal(normalizeName('Kumar Ravi'), normalizeName('Ravi Kumar'));
  assert.equal(similarity('S Ramesh', 'Ramesh S'), 100);
  assert.equal(similarity('Ravi Kumar', 'Kumar Ravi'), 100);
  assert.ok(similarity('Ravindra Kumar', 'Ravindra Kumarr') >= 85);
  assert.ok(similarity('Ravi Kumar', 'Mohan Das') < 85);
  assert.equal(similarity('', 'Ravi'), 0);
  assert.equal(similarity('S', 'R'), 0);
});

test('no invite codes anywhere', () => {
  assert.ok(!/invite/i.test(sql));
  assert.ok(!/invite/i.test(stdout));
});

test('single transaction', () => {
  assert.equal(count(/^begin;$/gm), 1);
  assert.equal(count(/^commit;$/gm), 1);
});

test('quotes are doubled', () => {
  assert.ok(sql.includes("O''Brien"));
  assert.ok(sql.includes("'5/1 Sri ''Nilaya'''"));
});

test('counts', () => {
  assert.equal(count(/^insert into houses /gm), 13);
  assert.equal(count(/^insert into people /gm), 29);
  assert.equal(count(/^insert into house_import_info /gm), 13);
  assert.match(stdout, /houses: 13, people: 29/);
});

test('every people insert has a person_import_info insert', () => {
  assert.equal(count(/^insert into person_import_info /gm), count(/^insert into people /gm));
});

test('house text is preserved', () => {
  assert.match(sql, /insert into houses \([^)]*\) values \('11\/1', 11,/);
  assert.match(sql, /insert into people \([^)]*\) values \('roll-3', '11\/1',/);
});

test('memberships and statuses', () => {
  assert.equal(count(/^insert into rwa_memberships .* 'LM'/gm), 3);
  assert.equal(count(/^insert into rwa_memberships .* 'AM'/gm), 1);
  assert.match(sql, /'17', 17, 'vacant'/);
  assert.match(sql, /'12', 12, 'unknown'/);
  assert.match(sql, /'voter_roll_342'/);
  assert.match(sql, /'rwa_register_2022'/);
});

test('roads from sites', () => {
  assert.match(sql, /insert into houses \([^)]*main_road, cross_road\) values \('10', 10, 'unknown', '10', '10', false, '1st Main', '2nd Cross'\);/);
  assert.match(sql, /values \('11\/1', 11, 'unknown', '11\/1', '11\/1', true, null, '3rd Cross'\);/);
  assert.ok(!sql.includes('4th Main'));
});

test('report: skips, unrecorded memberships, site-only and roadless houses', () => {
  assert.ok(report.includes('roll-18'));
  assert.deepEqual(reportHouses('people skipped, unknown house'), ['99']);
  assert.deepEqual(reportHouses('people excluded, duplicate'), ['12']);
  assert.deepEqual(reportHouses('memberships not recorded, Yes (AM/LM)'), ['18']);
  assert.deepEqual(reportHouses('memberships not recorded, Yes (member)'), ['11/1']);
  assert.deepEqual(reportHouses('site-list houses not in workbook'), ['77']);
  assert.deepEqual(reportHouses('workbook houses with no road'), ['13', '14', '15', '16', '17', '18', '19', '20', '21', '22']);
});

test('head: registered member (one LM)', () => {
  assert.deepEqual(headFor('10'), { seed: 'roll-1', source: 'registered_member' });
});
test('head: sole resident', () => {
  assert.deepEqual(headFor('11/1'), { seed: 'roll-3', source: 'sole_resident' });
  assert.deepEqual(headFor('19'), { seed: 'reg-4', source: 'sole_resident' });
});
test('head: husband named by wife and children', () => {
  assert.deepEqual(headFor('12'), { seed: 'roll-4', source: 'roll_relations' });
});
test('head: initials-first and initials-last spellings match', () => {
  assert.deepEqual(headFor('16'), { seed: 'roll-14', source: 'roll_relations' });
});
test('head: AM/LM person unrecorded, relations decide', () => {
  assert.deepEqual(headFor('18'), { seed: 'roll-16', source: 'roll_relations' });
});
test('head: two chain heads give no proposal, reported as several', () => {
  assert.equal(headFor('13'), null);
  assert.deepEqual(reportHouses('no head proposal, several candidates'), ['13', '21']);
});
test('head: no relatives on file gives none', () => {
  assert.equal(headFor('14'), null);
  assert.deepEqual(reportHouses('no head proposal, none'), ['14']);
});
test('head: LM differing from relation head is a clash', () => {
  assert.equal(headFor('15'), null);
  assert.deepEqual(reportHouses('no head proposal, rule clash'), ['15']);
});
test('head: house with nobody listed', () => {
  assert.equal(headFor('17'), null);
  assert.deepEqual(reportHouses('houses with no people listed'), ['17']);
});
test('head: counts per source, confirmed false, after all people', () => {
  assert.match(report, /^head proposals, registered_member: 2$/m);
  assert.match(report, /^head proposals, sole_resident: 2$/m);
  assert.match(report, /^head proposals, roll_relations: 4$/m);
  assert.equal(count(/^insert into house_heads /gm), 8);
  assert.ok(!/confirmed\) values .*true\);/.test(sql.split('\n').filter((l) => l.startsWith('insert into house_heads')).join('\n')));
  const lastPerson = sql.lastIndexOf('insert into people ');
  assert.ok(sql.indexOf('insert into house_heads') > lastPerson);
});
test('never touches is_primary_contact', () => {
  assert.ok(!sql.includes('is_primary_contact'));
  assert.ok(!sql.includes('household_memberships'));
});
test('report has no names', () => {
  for (const name of ['Asha', "O'Brien", 'Ravi', 'Kumar', 'Nair', 'Iyer', 'Thomas', 'Shah']) assert.ok(!report.includes(name), name);
});

test('head: three generations propose the chain root', () => {
  assert.deepEqual(headFor('20'), { seed: 'roll-21', source: 'roll_relations' });
});
test('head: two independent chain roots give no proposal', () => {
  assert.equal(headFor('21'), null);
  assert.ok(reportHouses('no head proposal, several candidates').includes('21'));
});
test('similarity threshold boundary', () => {
  assert.equal(similarity('abcdefghijklmnopqrst', 'abcdefghijklmnopqxyz'), 85);
  assert.ok(sameName('abcdefghijklmnopqrst', 'abcdefghijklmnopqxyz'));
  assert.ok(similarity('abcdefghijklm', 'abcdefghijkxy') < 85);
  assert.ok(!sameName('abcdefghijklm', 'abcdefghijkxy'));
});
test('other Yes values are reported, whitespace is trimmed', () => {
  assert.deepEqual(reportHouses('memberships not recorded, other Yes values'), ['20']);
  assert.deepEqual(headFor('22'), { seed: 'roll-28', source: 'registered_member' });
  assert.equal(count(/^insert into rwa_memberships .* 'LM'/gm), 3);
});

function personInsertFor(ageCell) {
  const dir = mkdtempSync(join(tmpdir(), 'seedws-'));
  const peopleCsv = join(dir, 'people.csv');
  writeFileSync(peopleCsv, `House No,Plot No,Name,Age,Gender,Relation,Relative name,Source,Roll Sl,RWA member?,Address as printed,Count? (Y/N),Flags\n10,,Test Person,${ageCell},F,,,Voter roll (Part 342),9001,,,Y,\n`);
  execFileSync('node', [script, fx('houses.csv'), peopleCsv, fx('sites.csv'), dir], { encoding: 'utf8' });
  const out = readFileSync(join(dir, 'seed.sql'), 'utf8');
  const m = out.match(/^insert into people \(seed_id, house_no, full_name, dob, dob_estimated,.*values \('roll-9001', '10', 'Test Person', roll_age_to_dob\((\w+)\), (\w+),/m);
  assert.ok(m, 'person insert found');
  return { age: m[1], estimated: m[2] };
}

test('whitespace-only numeric value becomes null, not 0, and is not marked estimated', () => {
  assert.deepEqual(personInsertFor('   '), { age: 'null', estimated: 'false' });
});

test('a roll age is seeded as an estimated date of birth through roll_age_to_dob', () => {
  assert.deepEqual(personInsertFor('40'), { age: '40', estimated: 'true' });
});
