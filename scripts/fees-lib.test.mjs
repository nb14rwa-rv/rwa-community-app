import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { YEARS, CHARGE_YEARS, parseCell, chargePlan, matchMembership, buildImportSql, planTypeFix, stablePersonId } from './fees-lib.mjs';

const path = (f) => new URL(`./${f}`, import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');

test('year constants', () => {
  assert.deepEqual(YEARS, [2017, 2018, 2019, 2020, 2021, 2022, 2023, 2024, 2025, 2026]);
  assert.deepEqual(CHARGE_YEARS, [2021, 2022, 2023, 2024, 2025, 2026]);
});

test('parseCell', () => {
  assert.deepEqual(parseCell('173/240121'), { kind: 'receipt', no: '173', date: '2021-01-24' });
  assert.deepEqual(parseCell('(134/271219)'), { kind: 'receipt', no: '134', date: '2019-12-27' });
  assert.deepEqual(parseCell('12/3-4-2022'), { kind: 'receipt', no: '12', date: '2022-04-03' });
  assert.deepEqual(parseCell('7/3.4.22'), { kind: 'receipt', no: '7', date: '2022-04-03' });
  assert.equal(parseCell('NP').kind, 'unpaid');
  assert.equal(parseCell(' pending ').kind, 'unpaid');
  assert.equal(parseCell('Paid').kind, 'paid_no_receipt');
  for (const b of ['', null, undefined, '  ']) assert.equal(parseCell(b).kind, 'blank');
  assert.deepEqual(parseCell('434/2802224'), { kind: 'unknown', raw: '434/2802224' });
  assert.deepEqual(parseCell('12/300225'), { kind: 'unknown', raw: '12/300225' });
  assert.equal(parseCell('hello').kind, 'unknown');
});

test('chargePlan', () => {
  const cells = (o) => o;
  assert.deepEqual(chargePlan({ m_type: 'LM', status: 'O', cells: cells({ 2017: 'Paid' }) }), { payerKind: 'O', years: [2021, 2022, 2023, 2024, 2025, 2026] });
  assert.deepEqual(chargePlan({ m_type: 'AM', status: 'O', cells: cells({ 2024: 'NP' }) }), { payerKind: 'T', years: [2024, 2025, 2026] });
  assert.equal(chargePlan({ m_type: 'LM', status: 'O', cells: {} }), null);
  assert.equal(chargePlan({ m_type: 'LM', status: 'V', cells: { 2021: 'NP' } }), null);
  assert.equal(chargePlan({ m_type: '', status: 'O', cells: { 2021: 'NP' } }), null);
});

const M = (house_no, person_id, full_name) => ({ house_no, person_id, full_name });
test('matchMembership', () => {
  const ms = [M('1/A', 'p1', 'Ravi Kumar'), M('2/B', 'p2', 'Ravi Kumar'), M('2/B', 'p3', 'Ravi Kumar'), M('3/C', 'p4', 'Dayananda K.M')];
  assert.deepEqual(matchMembership('1/A', 'Ravi Kumar', ms), { status: 'matched', person_id: 'p1' });
  assert.deepEqual(matchMembership('9/Z', 'Ravi Kumar', ms), { status: 'none' });
  assert.deepEqual(matchMembership('2/B', 'Ravi Kumar', ms), { status: 'ambiguous' });
  assert.equal(matchMembership('3/C', 'Dayananda K M', ms).person_id, 'p4');
});

const id = '11111111-1111-4111-8111-111111111101';
const rcpt = { person_id: id, house_no: '11/A', payerKind: 'O', year: 2021, receipt: { no: '101', date: '2021-01-15' } };
const none = { person_id: id, house_no: '11/A', payerKind: 'O', year: 2022, receipt: null };

test('buildImportSql', () => {
  const sql = buildImportSql([rcpt, none]);
  assert.ok(sql.startsWith('begin;'));
  assert.ok(sql.trimEnd().endsWith('commit;'));
  assert.ok(sql.includes("'legacy_receipt'"));
  assert.ok(sql.includes('not exists (select 1 from payments where charge_id = fc.id'));
  assert.ok(sql.includes('on conflict (person_id, fee_type, year) do update set payer_kind = coalesce(fee_charges.payer_kind, excluded.payer_kind)'));
  assert.equal((sql.match(/insert into payments/g) || []).length, 1);
  assert.equal((buildImportSql([none]).match(/insert into payments/g) || []).length, 0);
  assert.equal(buildImportSql([rcpt, none]), sql);
  const esc = buildImportSql([{ ...rcpt, receipt: { no: "1'2", date: '2021-01-15' }, house_no: "O'1" }]);
  assert.ok(esc.includes("'1''2'"));
  assert.ok(esc.includes("'O''1'"));
});

test('buildImportSql rejects bad ids and years', () => {
  assert.throws(() => buildImportSql([{ ...none, person_id: "x'; drop table people;--" }]));
  assert.throws(() => buildImportSql([{ ...none, year: '2021; drop' }]));
  assert.throws(() => buildImportSql([{ ...none, payerKind: 'X' }]));
});

// Hand-computed expectations for fixtures/fees-register.csv + fees-memberships.csv:
// 8 rows read; 3 have no charge plan (14/D vacant, 15/E no entries, 18/H no type); 16/F has no membership (1 unmatched);
// matched charges per year: 2021:1 2022:2 2023:2 2024:3 2025:2 2026:4 = 14
// receipts 6, unpaid 8; left out for review (no charge): 12/B 2025 Paid (1), 13/C 2021 unreadable (1)
test('build-fees-import on fixtures', () => {
  const out = mkdtempSync(join(tmpdir(), 'fees-'));
  execFileSync('node', [path('build-fees-import.mjs'), path('fixtures/fees-register.csv'), path('fixtures/fees-memberships.csv'), out], { encoding: 'utf8' });
  const report = readFileSync(join(out, 'fees-import-report.txt'), 'utf8');
  const sql = readFileSync(join(out, 'fees-import.sql'), 'utf8');
  const unmatched = readFileSync(join(out, 'fees-unmatched.csv'), 'utf8');
  const has = (l) => assert.ok(report.split('\n').includes(l), `missing "${l}" in:\n${report}`);
  has('rows read: 8');
  has('rows without charge plan: 3');
  has('charges 2021: 1'); has('charges 2022: 2'); has('charges 2023: 2');
  has('charges 2024: 3'); has('charges 2025: 2'); has('charges 2026: 4');
  has('charges total: 14');
  has('receipts: 6'); has('unpaid: 8');
  has('years left out for review, paid without receipt: 1'); has('years left out for review, unknown cell: 1');
  has('unmatched: 1'); has('ambiguous: 0');
  assert.equal((sql.match(/insert into payments/g) || []).length, 6);
  assert.equal((sql.match(/insert into fee_charges/g) || []).length, 14);
  assert.ok(unmatched.includes('12/B,Bhavana Shetty,paid_no_receipt,2025,Paid'));
  assert.ok(unmatched.includes('13/C,Chandru Gowda,unknown_cell,2021,434/2802224'));
  // no charge for the left-out years
  assert.ok(!sql.includes("'11111111-1111-4111-8111-111111111103', '12/B', 'subscription', 2025"));
  assert.ok(!sql.includes("'11111111-1111-4111-8111-111111111104', '13/C', 'subscription', 2021"));
  assert.ok(unmatched.includes('16/F'));
  assert.ok(unmatched.includes('434/2802224'));
  assert.ok(!/Anand|Bhavana/.test(report));
});

// ---- review fixes
test('parseCell date plausibility with explicit today', () => {
  const today = '2026-12-11';
  assert.deepEqual(parseCell('12/010199', { today }), { kind: 'unknown', raw: '12/010199' });
  assert.deepEqual(parseCell('12/311216', { today }), { kind: 'unknown', raw: '12/311216' });
  assert.deepEqual(parseCell('12/010117', { today }), { kind: 'receipt', no: '12', date: '2017-01-01' });
  assert.equal(parseCell('12/121226', { today }).kind, 'unknown');
  assert.equal(parseCell('12/111226', { today }).kind, 'receipt');
});

test('chargePlan is case-insensitive', () => {
  const cells = { 2021: 'NP' };
  assert.equal(chargePlan({ m_type: 'lm', status: 'O', cells }).payerKind, 'O');
  assert.equal(chargePlan({ m_type: ' Am ', status: 'o', cells }).payerKind, 'T');
  assert.equal(chargePlan({ m_type: 'LM', status: 'v', cells }), null);
});

function runBuilder(registerRows, memberRows, flags = []) {
  const dir = mkdtempSync(join(tmpdir(), 'fees-x-'));
  const hdr = 'house_no,name,m_type,status,' + YEARS.map((y) => `y${y}`).join(',');
  const reg = [hdr, ...registerRows.map(([h, n, m, s, c]) => [h, n, m, s, ...YEARS.map((y) => c[y] ?? '')].join(','))].join('\n') + '\n';
  const mem = 'house_no,person_id,full_name\n' + memberRows.join('\n') + '\n';
  writeFileSync(join(dir, 'r.csv'), reg);
  writeFileSync(join(dir, 'm.csv'), mem);
  execFileSync('node', [path('build-fees-import.mjs'), join(dir, 'r.csv'), join(dir, 'm.csv'), dir, ...flags], { encoding: 'utf8' });
  return { report: readFileSync(join(dir, 'fees-import-report.txt'), 'utf8').split('\n'), sql: readFileSync(join(dir, 'fees-import.sql'), 'utf8'), unmatched: readFileSync(join(dir, 'fees-unmatched.csv'), 'utf8'), review: existsSync(join(dir, 'fees-door-fallback-review.csv')) ? readFileSync(join(dir, 'fees-door-fallback-review.csv'), 'utf8') : null };
}

test('second row matching an already used person goes to duplicate_person', () => {
  const r = runBuilder(
    [['5/A', 'Ravi K', 'LM', 'O', { 2026: '1/010126' }], ['5/A', 'Ravi M', 'AM', 'O', { 2025: '2/010125', 2026: 'NP' }]],
    ['5/A,11111111-1111-4111-8111-111111111199,Ravi K'],
  );
  assert.ok(r.unmatched.includes('5/A,Ravi M,duplicate_person'));
  assert.ok(r.report.includes('duplicate_person: 1'));
  assert.ok(r.report.includes('charges total: 1'));
  assert.ok(r.report.includes('receipts: 1'));
  assert.equal((r.sql.match(/insert into fee_charges/g) || []).length, 1);
});

test('paid_no_receipt cells are listed', () => {
  const r = runBuilder([['6/A', 'Mala Iyer', 'LM', 'O', { 2024: 'Paid', 2025: 'NP' }]], ['6/A,11111111-1111-4111-8111-111111111198,Mala Iyer']);
  assert.ok(r.unmatched.includes('6/A,Mala Iyer,paid_no_receipt,2024,Paid'));
  assert.ok(r.report.includes('years left out for review, paid without receipt: 1'));
  assert.ok(r.report.includes('charges 2024: 0'));
  assert.ok(r.report.includes('charges total: 2'));
  assert.equal((r.sql.match(/insert into fee_charges/g) || []).length, 2);
  assert.ok(!r.sql.includes(", 2024,"));
});

test('unreadable cell (receipt typo) gets no charge but is listed', () => {
  const r = runBuilder([['7/A', 'Nita Rao', 'LM', 'O', { 2023: '12/99', 2024: 'NP' }]], ['7/A,11111111-1111-4111-8111-111111111197,Nita Rao']);
  assert.ok(r.unmatched.includes('7/A,Nita Rao,unknown_cell,2023,12/99'));
  assert.ok(r.report.includes('years left out for review, unknown cell: 1'));
  assert.ok(r.report.includes('charges 2023: 0'));
  assert.ok(r.report.includes('charges total: 3'));
  assert.ok(!r.sql.includes(", 2023,"));
});

test('rows with entries but no valid member type are listed and counted', () => {
  const r = runBuilder(
    [['7/A', 'Kiran Rao', 'XX', 'O', { 2024: 'NP' }], ['7/B', 'Vacant One', 'XX', 'V', { 2024: 'NP' }], ['7/C', 'Empty One', 'XX', 'O', {}]],
    ['7/A,11111111-1111-4111-8111-111111111197,Kiran Rao'],
  );
  assert.ok(r.unmatched.includes('7/A,Kiran Rao,no_valid_member_type'));
  assert.ok(!r.unmatched.includes('7/B'));
  assert.ok(!r.unmatched.includes('7/C'));
  assert.ok(r.report.includes('no valid member type: 1'));
});

// ---- door-level fallback
const P = (n) => `11111111-1111-4111-8111-1111111112${String(n).padStart(2, '0')}`;
const FB = '--door-fallback';
test('door fallback pairs a lone row with a lone unused membership', () => {
  const reg = [['8/A', 'Anantha Prasad', 'LM', 'O', { 2025: '9/010125', 2026: 'NP' }]];
  const mem = [`8/A,${P(1)},Zed Quark`];
  const off = runBuilder(reg, mem);
  assert.equal(off.review, null);
  assert.ok(off.unmatched.includes('8/A,Anantha Prasad,none'));
  assert.ok(!off.report.some((l) => l.startsWith('door_fallback')));
  const on = runBuilder(reg, mem, [FB]);
  assert.ok(on.report.includes('door_fallback: 1'));
  assert.ok(on.report.includes('unmatched: 0'));
  assert.ok(on.report.includes('charges total: 2'));
  assert.ok(on.sql.includes(P(1)));
  assert.ok(!on.unmatched.includes('8/A,Anantha Prasad,none'));
  assert.equal(on.review, 'house_no,register_name,member_name,m_type,years_with_entries\n8/A,Anantha Prasad,Zed Quark,LM,2\n');
  assert.equal((on.sql.match(/insert into fee_charges/g) || []).length, 2);
});
test('door fallback does not pair with several rows or several free members', () => {
  const two = runBuilder([['8/B', 'Aa Bb', 'LM', 'O', { 2026: 'NP' }], ['8/B', 'Cc Dd', 'AM', 'O', { 2026: 'NP' }]], [`8/B,${P(2)},Zed Quark`], [FB]);
  assert.ok(two.report.includes('door_fallback: 0'));
  assert.ok(two.report.includes('unmatched: 2'));
  const mems = runBuilder([['8/C', 'Aa Bb', 'LM', 'O', { 2026: 'NP' }]], [`8/C,${P(3)},Zed Quark`, `8/C,${P(4)},Yan Quark`], [FB]);
  assert.ok(mems.report.includes('door_fallback: 0'));
  assert.ok(mems.report.includes('unmatched: 1'));
  assert.equal(mems.review, 'house_no,register_name,member_name,m_type,years_with_entries\n');
});
test('door fallback ignores memberships already used by a name match, and absent doors', () => {
  const r = runBuilder(
    [['8/D', 'Mala Iyer', 'LM', 'O', { 2026: 'NP' }], ['8/D', 'Qq Ww', 'AM', 'O', { 2026: 'NP' }], ['8/E', 'Ee Rr', 'LM', 'O', { 2026: 'NP' }]],
    [`8/D,${P(5)},Mala Iyer`], [FB]);
  assert.ok(r.report.includes('door_fallback: 0'));
  assert.ok(r.report.includes('unmatched: 2'));
  assert.ok(r.report.includes('charges total: 1'));
});
test('door fallback never overrides ambiguous', () => {
  const r = runBuilder([['8/F', 'Ravi K', 'LM', 'O', { 2026: 'NP' }]], [`8/F,${P(6)},Ravi K`, `8/F,${P(7)},Ravi M`], [FB]);
  assert.ok(r.report.includes('ambiguous: 1'));
  assert.ok(r.report.includes('door_fallback: 0'));
});
test('excluded door stays unmatched', () => {
  const reg = [['8/G', 'Aa Bb', 'LM', 'O', { 2026: 'NP' }], ['8/H', 'Cc Dd', 'LM', 'O', { 2026: 'NP' }]];
  const mem = [`8/G,${P(8)},Zed Quark`, `8/H,${P(9)},Yan Quark`];
  const r = runBuilder(reg, mem, [FB, '--exclude-door-fallback=8/G']);
  assert.ok(r.report.includes('door_fallback: 1'));
  assert.ok(r.report.includes('unmatched: 1'));
  assert.ok(r.unmatched.includes('8/G,Aa Bb,none'));
  assert.ok(!r.sql.includes(P(8)));
  assert.ok(r.review.includes('8/H,Cc Dd,Yan Quark'));
});
test('flag off output equals output without flag handling; fixtures unchanged', () => {
  const reg = [['8/A', 'Anantha Prasad', 'LM', 'O', { 2026: 'NP' }], ['8/B', "O'Neil X", 'LM', 'O', { 2026: '1/010126' }]];
  const mem = [`8/A,${P(1)},Zed Quark`, `8/B,${P(2)},O'Neil X`];
  const a = runBuilder(reg, mem), b = runBuilder(reg, mem, ['--exclude-door-fallback=8/A']);
  assert.equal(a.sql, b.sql);
  assert.equal(a.unmatched, b.unmatched);
  assert.deepEqual(a.report, b.report);
  const on = runBuilder(reg, mem, [FB]);
  assert.ok(on.sql.includes("'1'") && on.sql.includes(P(1)));
});

// ---- flag hardening
function runRaw(registerRows, memberRows, args) {
  const dir = mkdtempSync(join(tmpdir(), 'fees-y-'));
  const hdr = 'house_no,name,m_type,status,' + YEARS.map((y) => `y${y}`).join(',');
  writeFileSync(join(dir, 'r.csv'), [hdr, ...registerRows.map(([h, n, m, st, c]) => [h, n, m, st, ...YEARS.map((y) => c[y] ?? '')].join(','))].join('\n') + '\n');
  writeFileSync(join(dir, 'm.csv'), 'house_no,person_id,full_name\n' + memberRows.join('\n') + '\n');
  const out = join(dir, 'out');
  const res = spawnSync('node', [path('build-fees-import.mjs'), join(dir, 'r.csv'), join(dir, 'm.csv'), out, ...args], { encoding: 'utf8' });
  return { ...res, out, wrote: existsSync(out) };
}
const reg2 = [['162/1', 'Aa Bb', 'LM', 'O', { 2026: 'NP' }], ['23-5C', 'Cc Dd', 'LM', 'O', { 2026: 'NP' }]];
const mem2 = [`162/1,${P(20)},Zed Quark`, `23-5C,${P(21)},Yan Quark`];
test('exclude list is case-insensitive and trimmed', () => {
  const r = runRaw(reg2, mem2, [FB, '--exclude-door-fallback= 162/1 ,23-5c,']);
  assert.equal(r.status, 0);
  assert.ok(r.stdout.includes('door_fallback: 0'));
  assert.ok(!readFileSync(join(r.out, 'fees-import.sql'), 'utf8').includes(P(20)));
  assert.ok(!readFileSync(join(r.out, 'fees-import.sql'), 'utf8').includes(P(21)));
  assert.equal(r.stderr, '');
});
test('empty exclude list excludes nothing', () => {
  const r = runRaw(reg2, mem2, [FB, '--exclude-door-fallback=']);
  assert.equal(r.status, 0);
  assert.ok(r.stdout.includes('door_fallback: 2'));
});
test('unmatched exclude entry warns on stderr', () => {
  const r = runRaw(reg2, mem2, [FB, '--exclude-door-fallback=99/9,162/1']);
  assert.equal(r.status, 0);
  assert.ok(r.stderr.includes('warning: --exclude-door-fallback entry "99/9" matched no register door'));
  assert.ok(!r.stderr.includes('"162/1"'));
});
test('unknown and space-form flags are rejected, nothing written', () => {
  const bad = runRaw(reg2, mem2, ['--door-fallbak']);
  assert.equal(bad.status, 1);
  assert.ok(bad.stderr.includes('--door-fallbak') && bad.stderr.includes('usage'));
  assert.equal(bad.wrote, false);
  const sp = runRaw(reg2, mem2, [FB, '--exclude-door-fallback', '162/1']);
  assert.equal(sp.status, 1);
  assert.ok(sp.stderr.includes('--exclude-door-fallback=<list>'));
  assert.equal(sp.wrote, false);
});
test('review csv guards formulas and normalises m_type', () => {
  const r = runRaw([['30/A', '=cmd Aa', ' lm ', 'O', { 2026: 'NP' }]], [`30/A,${P(22)},@evil Quark`], [FB]);
  assert.equal(r.status, 0);
  const review = readFileSync(join(r.out, 'fees-door-fallback-review.csv'), 'utf8');
  assert.equal(review, "house_no,register_name,member_name,m_type,years_with_entries\n30/A,'=cmd Aa,'@evil Quark,LM,1\n");
});

test('chargePlan: AMO is an owner who pays the subscription only (payer O)', () => {
  const cells = { 2021: '', 2022: '12/010122', 2023: '', 2024: '', 2025: '', 2026: '' };
  const plan = chargePlan({ m_type: 'AMO', status: '', cells });
  assert.equal(plan.payerKind, 'O');
  assert.deepEqual(plan.years, [2022, 2023, 2024, 2025, 2026]);
});

test('planTypeFix: confirmed types create memberships and charges; skipped and unknown people are left out', () => {
  const P1 = '11111111-1111-4111-8111-111111111111', P2 = '22222222-2222-4222-8222-222222222222';
  const reg = (house_no, name, y2022, y2023) => ({ house_no, name, m_type: '', status: '', y2017: '', y2018: '', y2019: '', y2020: '', y2021: '', y2022, y2023, y2024: '', y2025: '', y2026: '' });
  const register = [reg('1', 'Asha Rao', '5/010122', ''), reg('2', 'Ben Kumar', '6/020223', ''), reg('3', 'Cy Dev', '7/030323', ''), reg('4', 'No Person', 'NP', '')];
  const choices = new Map([['1', 'AMO'], ['2', 'LM'], ['3', 'SKIP'], ['4', 'AM']]);
  const people = [{ house_no: '1', person_id: P1, full_name: 'Asha Rao' }, { house_no: '2', person_id: P2, full_name: 'Ben Kumar' }];
  const r = planTypeFix({ register, choices, people });
  assert.deepEqual(r.memberships, [{ person_id: P1, house_no: '1', type: 'AM' }, { person_id: P2, house_no: '2', type: 'LM' }]);
  assert.deepEqual(r.items.filter((i) => i.person_id === P1).map((i) => [i.payerKind, i.year]), [['O', 2022], ['O', 2023], ['O', 2024], ['O', 2025], ['O', 2026]]);
  assert.equal(r.items.find((i) => i.person_id === P2 && i.year === 2022).receipt.no, '6');
  assert.deepEqual(r.unmatched.map((u) => [u.house_no, u.reason]), [['4', 'no_person_match']]);
});

test('planTypeFix: a hand-picked person links the row; a different name (new owner) gets the current year only', () => {
  const P1 = '11111111-1111-4111-8111-111111111111', P2 = '22222222-2222-4222-8222-222222222222';
  const reg = (house_no, name) => ({ house_no, name, m_type: '', status: '', y2017: '', y2018: '', y2019: '', y2020: '', y2021: '9/010121', y2022: '10/010122', y2023: '', y2024: '', y2025: '', y2026: '' });
  const register = [reg('1', 'Asha Rao'), reg('2', 'Old Owner')];
  const choices = new Map([['1', 'AM'], ['2', 'AMO']]);
  const people = [{ house_no: '1', person_id: P1, full_name: 'ASHA RAO' }, { house_no: '2', person_id: P2, full_name: 'Neha New' }];
  const links = new Map([['1', P1], ['2', P2]]);
  const r = planTypeFix({ register, choices, people, links });
  assert.equal(r.unmatched.length, 0);
  assert.deepEqual(r.items.filter((i) => i.person_id === P1).map((i) => i.year), [2021, 2022, 2023, 2024, 2025, 2026]);
  assert.deepEqual(r.items.filter((i) => i.person_id === P2).map((i) => [i.year, i.receipt]), [[2026, null]]);
});

test('planTypeFix: a joint register name linked to one of its people keeps the history', () => {
  const P1 = '11111111-1111-4111-8111-111111111111';
  const row = { house_no: '1', name: 'Sudesh V / Girish L', m_type: '', status: '', y2017: '', y2018: '', y2019: '', y2020: '', y2021: '9/010121', y2022: '', y2023: '', y2024: '', y2025: '', y2026: '' };
  const r = planTypeFix({ register: [row], choices: new Map([['1', 'AM']]), people: [{ house_no: '1', person_id: P1, full_name: 'Sudesh V' }], links: new Map([['1', P1]]) });
  assert.equal(r.items.find((i) => i.year === 2021).receipt.no, '9');
  assert.equal(r.items.length, 6);
});

test('stablePersonId: same door and name always give the same valid UUID; different input differs', () => {
  const a = stablePersonId('24', 'Dr Srinivas M R');
  assert.match(a, /^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  assert.equal(a, stablePersonId('24', 'Dr Srinivas M R'));
  assert.notEqual(a, stablePersonId('89', 'Dr Srinivas M R'));
});

test('planTypeFix: sameDoors keeps the history when the spelling differs, and newOwners lists the others', () => {
  const P1 = '11111111-1111-4111-8111-111111111111', P2 = '22222222-2222-4222-8222-222222222222';
  const reg = (house_no, name) => ({ house_no, name, m_type: '', status: '', y2017: '', y2018: '', y2019: '', y2020: '', y2021: '9/010121', y2022: '', y2023: '', y2024: '', y2025: '', y2026: '' });
  const r = planTypeFix({
    register: [reg('1', 'Radha Krishna'), reg('2', 'Old Owner')],
    choices: new Map([['1', 'AM'], ['2', 'AM']]),
    people: [{ house_no: '1', person_id: P1, full_name: 'Zzz Different' }, { house_no: '2', person_id: P2, full_name: 'Neha New' }],
    links: new Map([['1', P1], ['2', P2]]),
    sameDoors: new Set(['1']),
  });
  assert.equal(r.items.filter((i) => i.person_id === P1).length, 6);
  assert.deepEqual(r.newOwners, ['2']);
});
