// Usage: node scripts/build-type-fix-import.mjs <fees-register.csv> <member-types-confirmed.csv> <people.csv> [outDir=seed-data] [--links=<person-links-confirmed.csv>] [--hold=door,door]
// For register rows whose M Type was blank and has been confirmed (door,type with type LM | AM | AMO | SKIP).
// people.csv (house_no,person_id,full_name) is exported from the live database and stays local.
// Writes type-fix-import.sql (review before applying), type-fix-unmatched.csv and a counts-only type-fix-report.txt.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { parseCsv } from './csv-util.mjs';
import { buildImportSql, planTypeFix } from './fees-lib.mjs';

const flags = process.argv.slice(2).filter((a) => a.startsWith('--'));
const [regPath, choicesPath, peoplePath, outDir = 'seed-data'] = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const flag = (n) => flags.find((f) => f.startsWith(`--${n}=`))?.slice(n.length + 3);
if (!regPath || !choicesPath || !peoplePath) {
  console.error('usage: node scripts/build-type-fix-import.mjs <fees-register.csv> <member-types-confirmed.csv> <people.csv> [outDir]');
  process.exit(1);
}
const register = parseCsv(readFileSync(regPath, 'utf8'));
const people = parseCsv(readFileSync(peoplePath, 'utf8'));
const choices = new Map();
for (const r of parseCsv(readFileSync(choicesPath, 'utf8'))) {
  const t = String(r.type ?? '').trim().toUpperCase();
  if (!['LM', 'AM', 'AMO', 'SKIP'].includes(t)) { console.error(`error: bad type "${r.type}" for door ${r.door}`); process.exit(1); }
  choices.set(String(r.door).trim(), t);
}

const links = new Map();
const linksPath = flag('links');
if (linksPath) {
  for (const r of parseCsv(readFileSync(linksPath, 'utf8'))) {
    if (r.person_id && r.person_id !== 'NONE') links.set(String(r.door).trim(), r.person_id);
  }
}
for (const d of (flag('hold') ?? '').split(',').map((x) => x.trim()).filter(Boolean)) choices.set(d, 'SKIP'); // held back for a decision
const { memberships, items, unmatched } = planTypeFix({ register, choices, people, links });
const q = (v) => `'${String(v).replace(/'/g, "''")}'`;
const memberLines = memberships.map((m) =>
  `insert into rwa_memberships (person_id, house_no, type) select ${q(m.person_id)}, ${q(m.house_no)}, ${q(m.type)} ` +
  `where not exists (select 1 from rwa_memberships where person_id = ${q(m.person_id)} and house_no = ${q(m.house_no)} and ended_on is null);`).join('\n');
const sql = buildImportSql(items).replace('begin;\n', `begin;\n${memberLines}\n`);

mkdirSync(outDir, { recursive: true });
writeFileSync(join(outDir, 'type-fix-import.sql'), sql);
const csvq = (v) => (/[",\n\r]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v));
writeFileSync(join(outDir, 'type-fix-unmatched.csv'), ['house_no,name,reason', ...unmatched.map((u) => [u.house_no, u.name, u.reason].map(csvq).join(','))].join('\n') + '\n');
const byType = {};
for (const m of memberships) byType[m.type] = (byType[m.type] ?? 0) + 1;
const report = [
  `choices: ${choices.size} (skipped ${[...choices.values()].filter((t) => t === 'SKIP').length})`,
  `memberships to create: ${memberships.length} ${JSON.stringify(byType)}`,
  `charges: ${items.length}`,
  `receipts: ${items.filter((i) => i.receipt).length}`,
  `left out (see type-fix-unmatched.csv): ${unmatched.length}`,
].join('\n') + '\n';
writeFileSync(join(outDir, 'type-fix-report.txt'), report);
console.log(report);
