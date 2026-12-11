import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const path = (f) => new URL(f, import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
const script = path('./build-voter-id-sql.mjs');
const fixture = path('./fixtures/voter_id_final.csv');
const EMAILS = 'a@example.test,b@example.test';
const HEADER = 'page,serial,epic,status,issues,house_roll,house_xls,matched_by';
const IDS = ['ZZZ0000001', 'ZZZ0000002', 'ZZZ0000003', 'ZZZ0000004'];

const run = (csvPath, emails = EMAILS) => {
  const out = mkdtempSync(join(tmpdir(), 'vid-'));
  const r = spawnSync('node', [script, csvPath, emails, out], { encoding: 'utf8' });
  let sql = null;
  try { sql = readFileSync(join(out, 'voter-ids.sql'), 'utf8'); } catch { /* not written */ }
  return { ...r, sql, out };
};
const csvWith = (rows, header = HEADER) => {
  const p = join(mkdtempSync(join(tmpdir(), 'vidin-')), 'in.csv');
  writeFileSync(p, [header, ...rows].join('\n') + '\n');
  return p;
};
const good = ['1,9001,AAA1111111,ok,,1,1,serial', '1,9002,BBB2222222,ok,,1,1,serial'];

function assertFails(r, re) {
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, re);
  assert.equal(r.sql, null, 'no sql file on failure');
  const all = r.stdout + r.stderr;
  assert.ok(!/[A-Z]{3}\d{7}/.test(all), 'no voter id in output');
}

test('success: rows, origin mapping, one transaction', () => {
  const r = run(fixture);
  assert.equal(r.status, 0, r.stderr);
  const rows = (r.sql.match(/^\s*\(\d+, '[A-Z]{3}\d{7}', '(roll_pdf|user_supplied)'\)/gm) || []);
  assert.equal(rows.length, 4);
  assert.equal(rows.filter((x) => x.includes('user_supplied')).length, 1);
  assert.equal(rows.filter((x) => x.includes('roll_pdf')).length, 3);
  assert.match(r.sql, /\(3, 'ZZZ0000003', 'user_supplied'\)/);
  assert.equal((r.sql.match(/^begin;$/gm) || []).length, 1);
  assert.equal((r.sql.match(/^commit;$/gm) || []).length, 1);
  assert.match(r.sql, /insert into person_identifiers/);
  assert.match(r.sql, /insert into admin_capabilities/);
  assert.match(r.sql, /'voter_ids'/);
  assert.ok(!/log_action|audit_log|into audit/i.test(r.sql));
  assert.ok(!r.stdout.includes('ZZZ000'), 'ids not printed on success either');
});

test('only the argument emails appear in the output file', () => {
  const r = run(fixture);
  const found = [...new Set(r.sql.match(/[\w.+-]+@[\w.-]+/g) || [])].sort();
  assert.deepEqual(found, ['a@example.test', 'b@example.test']);
  const r2 = run(fixture, 'x@example.test,y@example.test');
  assert.ok(!r2.sql.includes('a@example.test'));
});

test('bootstrap: each approved by the other, proposed_by null, fails loudly on missing users', () => {
  const { sql } = run(fixture);
  assert.match(sql, /raise exception/);
  assert.match(sql, /proposed_by, approved_by, approved_at/);
  assert.match(sql, /\(u1, .voter_ids., null, u2, now\(\)\)/);
  assert.match(sql, /\(u2, .voter_ids., null, u1, now\(\)\)/);
});

test('quotes are escaped', () => {
  const r = run(csvWith(good), "o'a@example.test,b@example.test");
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.sql, /o''a@example\.test/);
});

test('missing column fails, naming the column', () => {
  const r = run(csvWith(['1,9001,AAA1111111,ok'], 'page,serial,status'));
  assertFails(r, /missing column.*epic/i);
});

test('bad shape fails with row and column, no id printed', () => {
  for (const bad of ['AA1234567', 'AAA12345678', 'aaa1234567x', '1234567AAA']) {
    const r = run(csvWith([good[0], `1,9003,${bad},ok,,1,1,serial`]));
    assertFails(r, /row 3.*column epic/i);
    assert.ok(!(r.stdout + r.stderr).includes(bad));
  }
});

test('duplicate id fails with row and column, no id printed', () => {
  const r = run(csvWith([good[0], '1,9003,AAA1111111,ok,,1,1,serial']));
  assertFails(r, /row 3.*column epic.*row 2/i);
});

test('duplicate serial fails with row and column, no id printed', () => {
  const r = run(csvWith([good[0], '1,9001,CCC3333333,ok,,1,1,serial']));
  assertFails(r, /row 3.*column serial.*row 2/i);
});

test('bad or blank serial fails', () => {
  assertFails(run(csvWith(['1,,AAA1111111,ok,,1,1,serial'])), /row 2.*column serial/i);
  assertFails(run(csvWith(['1,12x,AAA1111111,ok,,1,1,serial'])), /row 2.*column serial/i);
});

test('fewer than two emails fails', () => {
  assertFails(run(fixture, 'a@example.test'), /two/i);
  assertFails(run(fixture, 'a@example.test,a@example.test'), /two/i);
  assertFails(run(fixture, 'a@example.test,'), /two/i);
});

test('lower case id with spaces is normalised, not rejected', () => {
  const r = run(csvWith(['1,9001, aaa 1111111 ,ok,,1,1,serial']));
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.sql, /'AAA1111111'/);
});

test('bootstrap also requires both managers to be approved in-term non-auditor admins', () => {
  const { sql } = run(fixture);
  for (const k of [1, 2]) {
    const re = new RegExp(`from committee_roles where user_id = u${k} and approved_by is not null and current_date between term_start and term_end and role <> 'auditor'[^;]*manager ${k} is not an approved`);
    assert.match(sql, re);
  }
  const msgs = [...sql.matchAll(/raise exception '([^']*)'/g)].map((m) => m[1]);
  assert.ok(msgs.length >= 4);
  for (const m of msgs) {
    assert.ok(!/@/.test(m) && !/[A-Z]{3}\d{7}/.test(m), 'raise text has no email or id');
  }
});
