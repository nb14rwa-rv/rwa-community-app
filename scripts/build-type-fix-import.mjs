// Usage: node scripts/build-type-fix-import.mjs <fees-register.csv> <member-types-confirmed.csv> <people.csv> [outDir=seed-data] [--links=<person-links-confirmed.csv>] [--hold=door,door] [--same=door,door]
//   [--drop=door:name|door:name]       register rows to ignore (the previous owner's row)
//   [--door-map=registerDoor:appDoor|..] register rows filed under another door number
//   [--new-people=door:Full Name|..]   people not on the voter roll; created as people (source rwa_register_2022) and linked
// For register rows whose M Type was blank and has been confirmed (door,type with type LM | AM | AMO | SKIP).
// people.csv (house_no,person_id,full_name) is exported from the live database and stays local.
// Writes type-fix-import.sql (review before applying), type-fix-unmatched.csv and a counts-only type-fix-report.txt.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { parseCsv } from './csv-util.mjs';
import { buildImportSql, planTypeFix, stablePersonId } from './fees-lib.mjs';

const flags = process.argv.slice(2).filter((a) => a.startsWith('--'));
const [regPath, choicesPath, peoplePath, outDir = 'seed-data'] = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const flag = (n) => flags.find((f) => f.startsWith(`--${n}=`))?.slice(n.length + 3);
if (!regPath || !choicesPath || !peoplePath) {
  console.error('usage: node scripts/build-type-fix-import.mjs <fees-register.csv> <member-types-confirmed.csv> <people.csv> [outDir]');
  process.exit(1);
}
const list = (n) => (flag(n) ?? '').split('|').map((x) => x.trim()).filter(Boolean).map((x) => { const i = x.indexOf(':'); return [x.slice(0, i).trim(), x.slice(i + 1).trim()]; });
const drops = list('drop'), doorMap = new Map(list('door-map'));
const register = parseCsv(readFileSync(regPath, 'utf8'))
  .filter((r) => !drops.some(([d, n]) => d === String(r.house_no).trim() && n === String(r.name).trim()))
  .map((r) => (doorMap.has(String(r.house_no).trim()) ? { ...r, house_no: doorMap.get(String(r.house_no).trim()) } : r));
const people = parseCsv(readFileSync(peoplePath, 'utf8'));
const newPeople = list('new-people').map(([door, name]) => ({ house_no: door, person_id: stablePersonId(door, name), full_name: name }));
people.push(...newPeople);
const choices = new Map();
for (const r of parseCsv(readFileSync(choicesPath, 'utf8'))) {
  const t = String(r.type ?? '').trim().toUpperCase();
  if (!['LM', 'AM', 'AMO', 'SKIP'].includes(t)) { console.error(`error: bad type "${r.type}" for door ${r.door}`); process.exit(1); }
  choices.set(String(r.door).trim(), t);
}

const links = new Map();
for (const p of newPeople) if (!links.has(p.house_no)) links.set(p.house_no, p.person_id); // the first named person at a new door pays
const linksPath = flag('links');
if (linksPath) {
  for (const r of parseCsv(readFileSync(linksPath, 'utf8'))) {
    if (r.person_id && r.person_id !== 'NONE') links.set(String(r.door).trim(), r.person_id);
  }
}
for (const d of (flag('hold') ?? '').split(',').map((x) => x.trim()).filter(Boolean)) choices.set(d, 'SKIP'); // held back for a decision
const sameDoors = new Set((flag('same') ?? '').split(',').map((x) => x.trim()).filter(Boolean));
const { memberships, items, unmatched, newOwners } = planTypeFix({ register, choices, people, links, sameDoors });
const q = (v) => `'${String(v).replace(/'/g, "''")}'`;
const memberLines = memberships.map((m) =>
  `insert into rwa_memberships (person_id, house_no, type) select ${q(m.person_id)}, ${q(m.house_no)}, ${q(m.type)} ` +
  `where not exists (select 1 from rwa_memberships where person_id = ${q(m.person_id)} and house_no = ${q(m.house_no)} and ended_on is null);`).join('\n');
const usedNew = newPeople.filter((p) => memberships.some((m) => m.person_id === p.person_id) || newPeople.some((o) => o.house_no === p.house_no && memberships.some((m) => m.person_id === o.person_id)));
const peopleLines = usedNew.map((p) =>
  `insert into people (id, house_no, full_name, source, confirmed) values (${q(p.person_id)}, ${q(p.house_no)}, ${q(p.full_name)}, 'rwa_register_2022', true) on conflict (id) do nothing;`).join('\n');
const sql = buildImportSql(items).replace('begin;\n', `begin;\n${peopleLines}${peopleLines ? '\n' : ''}${memberLines}\n`);

// The same transaction as type-fix-import.sql, as four set-based statements (small enough to send in one call).
const vals = (rows) => rows.map((r) => `(${r.map((v) => (typeof v === 'number' ? v : q(v))).join(',')})`).join(',');
const compact = ['begin;', peopleLines,
  `insert into rwa_memberships (person_id, house_no, type) select v.p::uuid, v.h, v.t::rwa_membership_type from (values ${vals(memberships.map((m) => [m.person_id, m.house_no, m.type]))}) v(p,h,t) where not exists (select 1 from rwa_memberships x where x.person_id = v.p::uuid and x.house_no = v.h and x.ended_on is null);`,
  `insert into fee_charges (person_id, house_no, fee_type, year, amount, payer_kind) select v.p::uuid, v.h, 'subscription', v.y, (select amount from fee_rates where fee_type = 'subscription' and year = v.y), v.k from (values ${vals(items.map((i) => [i.person_id, i.house_no, i.year, i.payerKind]))}) v(p,h,y,k) on conflict (person_id, fee_type, year) do update set payer_kind = coalesce(fee_charges.payer_kind, excluded.payer_kind);`,
  `insert into payments (charge_id, amount, method, reference, receipt_no, receipt_date, paid_on) select fc.id, fc.amount, 'legacy_receipt', null, v.rn, v.d::date, v.d::date from (values ${vals(items.filter((i) => i.receipt).map((i) => [i.person_id, i.year, i.receipt.no, i.receipt.date]))}) v(p,y,rn,d) join fee_charges fc on fc.person_id = v.p::uuid and fc.fee_type = 'subscription' and fc.year = v.y where not exists (select 1 from payments x where x.charge_id = fc.id and x.method = 'legacy_receipt');`,
  'commit;'].filter(Boolean).join('\n') + '\n';
mkdirSync(outDir, { recursive: true });
writeFileSync(join(outDir, 'type-fix-compact.sql'), compact);
writeFileSync(join(outDir, 'type-fix-import.sql'), sql);
const csvq = (v) => (/[",\n\r]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v));
writeFileSync(join(outDir, 'type-fix-unmatched.csv'), ['house_no,name,reason', ...unmatched.map((u) => [u.house_no, u.name, u.reason].map(csvq).join(','))].join('\n') + '\n');
const byType = {};
for (const m of memberships) byType[m.type] = (byType[m.type] ?? 0) + 1;
const report = [
  `choices: ${choices.size} (skipped ${[...choices.values()].filter((t) => t === 'SKIP').length})`,
  `memberships to create: ${memberships.length} ${JSON.stringify(byType)}`,
  `people to create: ${usedNew.length}`,
  `charges: ${items.length}`,
  `receipts: ${items.filter((i) => i.receipt).length}`,
  `treated as new owner, current year only: ${newOwners.join(' ') || 'none'}`,
  `left out (see type-fix-unmatched.csv): ${unmatched.length}`,
].join('\n') + '\n';
writeFileSync(join(outDir, 'type-fix-report.txt'), report);
console.log(report);
