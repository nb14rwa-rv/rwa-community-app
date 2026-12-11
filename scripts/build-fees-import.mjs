// Usage: node scripts/build-fees-import.mjs <fees-register.csv> <memberships.csv> [outDir=seed-data]
// memberships.csv (house_no,person_id,full_name) is exported from the live database and stays local.
// Writes fees-import.sql, fees-unmatched.csv and a counts-only fees-import-report.txt.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { parseCsv } from './csv-util.mjs';
import { YEARS, CHARGE_YEARS, parseCell, chargePlan, matchMembership, buildImportSql } from './fees-lib.mjs';

const USAGE = 'usage: node scripts/build-fees-import.mjs <fees-register.csv> <memberships.csv> [outDir] [--door-fallback] [--exclude-door-fallback=h1,h2]';
const argv = process.argv.slice(2);
let doorFallback = false;
let excludeEntries = [];
for (const a of argv) {
  if (!a.startsWith('--')) continue;
  if (a === '--door-fallback') doorFallback = true;
  else if (a.startsWith('--exclude-door-fallback=')) excludeEntries = a.slice(a.indexOf('=') + 1).split(',').map((d) => d.trim()).filter(Boolean);
  else {
    console.error(a === '--exclude-door-fallback' ? 'error: use the = form: --exclude-door-fallback=<list> (comma-separated house numbers, no spaces)' : `error: unknown argument ${a}`);
    console.error(USAGE);
    process.exit(1);
  }
}
const doorKey = (d) => String(d ?? '').trim().toLowerCase();
const excludedDoors = new Set(excludeEntries.map(doorKey));
const [regPath, memPath, outDir = 'seed-data'] = argv.filter((a) => !a.startsWith('--'));
if (!regPath || !memPath) {
  console.error(USAGE);
  process.exit(1);
}
const register = parseCsv(readFileSync(regPath, 'utf8'));
const memberships = parseCsv(readFileSync(memPath, 'utf8'));

const items = [], unmatched = [];
const usedPersons = new Set();
const perYear = Object.fromEntries(CHARGE_YEARS.map((y) => [y, 0]));
const n = { noPlan: 0, receipts: 0, paidNoReceipt: 0, unpaid: 0, unknownYears: 0, unmatched: 0, ambiguous: 0, duplicate: 0, noType: 0 };
const sheetSafe = (v) => (/^[=+\-@]/.test(v) ? `'${v}` : v);
const noneRows = [], fallbackPairs = [];
const csvq = (v) => (/[",\n\r]/.test(v) ? `"${String(v).replace(/"/g, '""')}"` : String(v));

function importRow(row, cells, plan, personId) {
  for (const year of plan.years) {
    const c = parseCell(cells[year]);
    let receipt = null;
    if (c.kind === 'receipt') { receipt = { no: c.no, date: c.date }; n.receipts++; }
    else if (c.kind === 'paid_no_receipt') { n.paidNoReceipt++; unmatched.push([row.house_no, row.name, 'paid_no_receipt', year, cells[year].trim()]); continue; }
    else if (c.kind === 'unknown') { n.unknownYears++; continue; }
    else if (c.kind === 'unpaid' || c.kind === 'blank') n.unpaid++;
    perYear[year]++;
    items.push({ person_id: personId, house_no: row.house_no, payerKind: plan.payerKind, year, receipt });
  }
}

for (const row of register) {
  const cells = Object.fromEntries(YEARS.map((y) => [y, row[`y${y}`] ?? '']));
  const plan = chargePlan({ m_type: row.m_type, status: row.status, cells });
  if (!plan) {
    n.noPlan++;
    const mt = String(row.m_type ?? '').trim().toUpperCase();
    const st = String(row.status ?? '').trim().toUpperCase();
    if (mt !== 'LM' && mt !== 'AM' && st !== 'V' && YEARS.some((y) => parseCell(cells[y]).kind !== 'blank')) {
      n.noType++;
      unmatched.push([row.house_no, row.name, 'no_valid_member_type', '', '']);
    }
    continue;
  }
  const m = matchMembership(row.house_no, row.name, memberships);
  if (m.status === 'matched' && usedPersons.has(m.person_id)) {
    n.duplicate++;
    unmatched.push([row.house_no, row.name, 'duplicate_person', '', '']);
    continue;
  }
  for (const y of YEARS) {
    const c = parseCell(cells[y]);
    if (c.kind === 'unknown') unmatched.push([row.house_no, row.name, 'unknown_cell', y, c.raw]);
  }
  if (m.status !== 'matched') {
    n[m.status === 'none' ? 'unmatched' : 'ambiguous']++;
    unmatched.push([row.house_no, row.name, m.status, '', '']);
    if (m.status === 'none') noneRows.push({ row, cells, plan, idx: unmatched.length - 1 });
    continue;
  }
  usedPersons.add(m.person_id);
  importRow(row, cells, plan, m.person_id);
}
// Pass 2 (opt-in): pair a lone unmatched register row with the lone unused membership at the same door.
if (doorFallback) {
  const registerDoors = new Set(register.map((r) => doorKey(r.house_no)));
  const candidateDoors = new Set(noneRows.map((r) => doorKey(r.row.house_no)));
  for (const e of excludeEntries) {
    if (!registerDoors.has(doorKey(e))) console.error(`warning: --exclude-door-fallback entry "${e}" matched no register door`);
    else if (!candidateDoors.has(doorKey(e))) console.error(`warning: --exclude-door-fallback entry "${e}" matched a register door with no fallback candidate`);
  }
  const byDoor = new Map();
  for (const r of noneRows) byDoor.set(r.row.house_no, [...(byDoor.get(r.row.house_no) ?? []), r]);
  for (const [door, rows] of byDoor) {
    if (rows.length !== 1 || excludedDoors.has(doorKey(door))) continue;
    const free = memberships.filter((m) => m.house_no === door && !usedPersons.has(m.person_id));
    if (free.length !== 1) continue;
    const { row, cells, plan, idx } = rows[0];
    usedPersons.add(free[0].person_id);
    unmatched[idx] = null;
    n.unmatched--;
    importRow(row, cells, plan, free[0].person_id);
    fallbackPairs.push([row.house_no, sheetSafe(row.name), sheetSafe(free[0].full_name), String(row.m_type ?? '').trim().toUpperCase(), CHARGE_YEARS.filter((y) => parseCell(cells[y]).kind !== 'blank').length]);
  }
}

// Years whose cell is 'Paid' without a receipt or unreadable get no charge at all (left out for review, listed in fees-unmatched.csv), so a resident never sees Unpaid for a year the register marks paid.

mkdirSync(outDir, { recursive: true });
writeFileSync(join(outDir, 'fees-import.sql'), buildImportSql(items));
writeFileSync(
  join(outDir, 'fees-unmatched.csv'),
  ['house_no,name,reason,year,raw', ...unmatched.filter(Boolean).map((r) => r.map(csvq).join(','))].join('\n') + '\n',
);
const report = [
  `rows read: ${register.length}`,
  `rows without charge plan: ${n.noPlan}`,
  ...CHARGE_YEARS.map((y) => `charges ${y}: ${perYear[y]}`),
  `charges total: ${items.length}`,
  `receipts: ${n.receipts}`,
  `years left out for review, paid without receipt: ${n.paidNoReceipt}`,
  `years left out for review, unknown cell: ${n.unknownYears}`,
  `unpaid: ${n.unpaid}`,
  `no valid member type: ${n.noType}`,
  `duplicate_person: ${n.duplicate}`,
  `unmatched: ${n.unmatched}`,
  `ambiguous: ${n.ambiguous}`,
  ...(doorFallback ? [`door_fallback: ${fallbackPairs.length}`] : []),
].join('\n') + '\n';
if (doorFallback) {
  writeFileSync(
    join(outDir, 'fees-door-fallback-review.csv'),
    ['house_no,register_name,member_name,m_type,years_with_entries', ...fallbackPairs.map((r) => r.map(csvq).join(','))].join('\n') + '\n',
  );
}
writeFileSync(join(outDir, 'fees-import-report.txt'), report);
console.log(report);
