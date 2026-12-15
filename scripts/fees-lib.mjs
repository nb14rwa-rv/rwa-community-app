// Pure helpers for the fee register import (no I/O).
import { createHash } from 'node:crypto';
import { q } from './csv-util.mjs';
import { sameName } from './name-match.mjs';

export const YEARS = [2017, 2018, 2019, 2020, 2021, 2022, 2023, 2024, 2025, 2026];
export const CHARGE_YEARS = [2021, 2022, 2023, 2024, 2025, 2026];

const MIN_RECEIPT_DATE = '2017-01-01';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isoDate(d, m, y) {
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null;
  return `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

export function parseCell(raw, { today = new Date().toISOString().slice(0, 10) } = {}) {
  const t = String(raw ?? '').trim();
  if (t === '') return { kind: 'blank' };
  if (/^(np|pending)$/i.test(t)) return { kind: 'unpaid' };
  if (/^paid$/i.test(t)) return { kind: 'paid_no_receipt' };
  const m = t.match(/^\(?\s*(\d+)\s*\/\s*(.+?)\s*\)?$/);
  if (m) {
    const [, no, ds] = m;
    let parts = ds.match(/^(\d{2})(\d{2})(\d{2})$/) || ds.match(/^(\d{1,2})[.\-/](\d{1,2})[.\-/](\d{2}|\d{4})$/);
    if (parts) {
      const [d, mo] = [Number(parts[1]), Number(parts[2])];
      let y = Number(parts[3]);
      if (parts[3].length === 2) y += 2000;
      else if (y < 2000 || y > 2099) y = NaN;
      const date = Number.isNaN(y) ? null : isoDate(d, mo, y);
      if (date && date >= MIN_RECEIPT_DATE && date <= today) return { kind: 'receipt', no, date };
    }
  }
  return { kind: 'unknown', raw: t };
}

export function chargePlan({ m_type, status, cells }) {
  const mt = String(m_type ?? '').trim().toUpperCase();
  // AMO: an owner who never paid the one-time life-membership fee but pays the yearly subscription (payer O).
  if (mt !== 'LM' && mt !== 'AM' && mt !== 'AMO') return null;
  if (String(status ?? '').trim().toUpperCase() === 'V') return null;
  const start = YEARS.find((y) => parseCell(cells[y]).kind !== 'blank');
  if (start === undefined) return null;
  return { payerKind: mt === 'LM' || mt === 'AMO' ? 'O' : 'T', years: CHARGE_YEARS.filter((y) => y >= start) };
}

export function matchMembership(houseNo, name, memberships) {
  const c = memberships.filter((m) => m.house_no === houseNo && sameName(name, m.full_name));
  if (c.length === 1) return { status: 'matched', person_id: c[0].person_id };
  return { status: c.length === 0 ? 'none' : 'ambiguous' };
}

export function buildImportSql(items) {
  const out = ['begin;'];
  for (const it of items) {
    if (!UUID.test(it.person_id)) throw new Error(`bad person_id: ${it.person_id}`);
    if (!Number.isInteger(it.year)) throw new Error(`bad year: ${it.year}`);
    if (it.payerKind !== 'O' && it.payerKind !== 'T') throw new Error(`bad payerKind: ${it.payerKind}`);
    const pid = q(it.person_id), y = it.year;
    out.push(
      `insert into fee_charges (person_id, house_no, fee_type, year, amount, payer_kind) values (${pid}, ${q(it.house_no)}, 'subscription', ${y}, ` +
        `(select amount from fee_rates where fee_type = 'subscription' and year = ${y}), ${q(it.payerKind)}) ` +
        `on conflict (person_id, fee_type, year) do update set payer_kind = coalesce(fee_charges.payer_kind, excluded.payer_kind);`,
    );
    if (it.receipt) {
      out.push(
        `insert into payments (charge_id, amount, method, reference, receipt_no, receipt_date, paid_on) ` +
          `select fc.id, fc.amount, 'legacy_receipt', null, ${q(it.receipt.no)}, ${q(it.receipt.date)}, ${q(it.receipt.date)} ` +
          `from fee_charges fc where fc.person_id = ${pid} and fc.fee_type = 'subscription' and fc.year = ${y} ` +
          `and not exists (select 1 from payments where charge_id = fc.id and method = 'legacy_receipt');`,
      );
    }
  }
  out.push('commit;');
  return out.join('\n') + '\n';
}

/**
 * Plan the import for register rows whose M Type was blank and has now been confirmed by a person.
 * choices: Map(house_no -> 'LM' | 'AM' | 'AMO' | 'SKIP'); people: [{house_no, person_id, full_name}] from the live database.
 * Returns the rwa_memberships to create, the charge items (same shape buildImportSql takes) and the rows left out.
 * AMO is stored as an AM membership whose subscription is paid as an owner.
 * links: Map(house_no -> person_id) picked by a person for rows the name match could not link. When the picked
 * person's name is not the register name (the plot changed hands), the register's payment history is not theirs:
 * they get the current year's charge only, with no receipt. sameDoors: doors where the picked person is the register
 * person despite a different spelling, so the history is kept.
 */
export function planTypeFix({ register, choices, people, links = new Map(), sameDoors = new Set() }) {
  const memberships = [], items = [], unmatched = [], newOwners = [];
  const used = new Set();
  for (const row of register) {
    const type = choices.get(String(row.house_no).trim());
    if (!type || type === 'SKIP') continue;
    const cells = Object.fromEntries(YEARS.map((y) => [y, row[`y${y}`] ?? '']));
    const plan = chargePlan({ m_type: type, status: row.status, cells });
    if (!plan) { unmatched.push({ house_no: row.house_no, name: row.name, reason: 'no_charge_plan' }); continue; }
    const linked = links.get(String(row.house_no).trim());
    const m = linked ? { status: 'matched', person_id: linked } : matchMembership(row.house_no, row.name, people);
    const picked = linked ? people.find((p) => p.person_id === linked) : null;
    // A joint register name ("A / B", "A & B") is the same household when any one of its names is the picked person.
    const regNames = [row.name, ...String(row.name).split(/[/&]|\band\b/i).map((x) => x.trim()).filter(Boolean)];
    const newOwner = Boolean(linked) && !sameDoors.has(String(row.house_no).trim()) && !(picked && regNames.some((n) => sameName(n, picked.full_name)));
    if (m.status !== 'matched' || used.has(m.person_id)) {
      unmatched.push({ house_no: row.house_no, name: row.name, reason: m.status === 'matched' ? 'duplicate_person' : m.status === 'none' ? 'no_person_match' : 'ambiguous' });
      continue;
    }
    used.add(m.person_id);
    if (newOwner) newOwners.push(String(row.house_no).trim());
    memberships.push({ person_id: m.person_id, house_no: row.house_no, type: type === 'LM' ? 'LM' : 'AM' });
    for (const year of newOwner ? plan.years.filter((y) => y === CHARGE_YEARS[CHARGE_YEARS.length - 1]) : plan.years) {
      const c = newOwner ? { kind: 'blank' } : parseCell(cells[year]);
      if (c.kind === 'paid_no_receipt' || c.kind === 'unknown') continue; // left out for review, as in the main import
      items.push({ person_id: m.person_id, house_no: row.house_no, payerKind: plan.payerKind, year, receipt: c.kind === 'receipt' ? { no: c.no, date: c.date } : null });
    }
  }
  return { memberships, items, unmatched, newOwners };
}

/** A repeatable UUID for a person who is not in the database yet, so re-running the build never makes a second person. */
export function stablePersonId(houseNo, fullName) {
  const h = createHash('sha1').update(`rwa-register:${houseNo}:${fullName}`).digest();
  h[6] = (h[6] & 0x0f) | 0x50;
  h[8] = (h[8] & 0x3f) | 0x80;
  const x = h.subarray(0, 16).toString('hex');
  return `${x.slice(0, 8)}-${x.slice(8, 12)}-${x.slice(12, 16)}-${x.slice(16, 20)}-${x.slice(20, 32)}`;
}
