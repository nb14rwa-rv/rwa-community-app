// Usage: node scripts/build-businesses-import.mjs <businesses.csv> [outDir=seed-data]
// businesses.csv (name,address,phone,website) comes from scripts/export-businesses.py and stays local.
// Writes businesses-import.sql and a counts-only businesses-report.txt; prints the "other" names so categories can be reviewed.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { parseCsv } from './csv-util.mjs';
import { buildInsertSql, guessCategory, normalisePhone } from './businesses-lib.mjs';

const [csvPath, outDir = 'seed-data'] = process.argv.slice(2);
if (!csvPath) {
  console.error('usage: node scripts/build-businesses-import.mjs <businesses.csv> [outDir]');
  process.exit(1);
}
const rows = parseCsv(readFileSync(csvPath, 'utf8'));
mkdirSync(outDir, { recursive: true });
writeFileSync(join(outDir, 'businesses-import.sql'), buildInsertSql(rows));

const perCategory = {};
for (const r of rows) perCategory[guessCategory(r.name)] = (perCategory[guessCategory(r.name)] ?? 0) + 1;
const report = [
  `businesses: ${rows.length}`,
  `without a usable phone: ${rows.filter((r) => !normalisePhone(r.phone)).length}`,
  `without an address: ${rows.filter((r) => !String(r.address).trim()).length}`,
  ...Object.entries(perCategory).sort().map(([c, n]) => `${c}: ${n}`),
].join('\n') + '\n';
writeFileSync(join(outDir, 'businesses-report.txt'), report);
console.log(report);
const other = rows.filter((r) => guessCategory(r.name) === 'other').map((r) => r.name);
console.log(`Review these (category "other"):\n${other.map((n) => `  - ${n}`).join('\n')}`);
