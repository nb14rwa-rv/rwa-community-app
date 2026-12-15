// Pure helpers for turning the local business list into SQL. No I/O here (see build-businesses-import.mjs).
import { q } from './csv-util.mjs';

// First match wins, so more specific words come first. Names are matched case-insensitively.
const KEYWORDS = [
  ['dentist', ['dental', 'dentist']],
  ['pet_care', ['cat haven', 'pet ', 'pets', 'grooming']],
  ['yoga_fitness', ['yoga', 'gym', 'badminton', 'fitness']],
  ['academy_classes', ['academy', 'preschool', 'school', 'tuition', 'classes']],
  ['beautician', ['beauty', 'parlour', 'parlor', 'salon']],
  ['doctor', ['clinic', 'hospital', ' ent ', 'dr ']],
  ['lawyer', ['law firm', 'advocate']],
  ['insurance_finance', ['insurance', 'advisory', 'finance']],
  ['astrology', ['astro']],
  ['travel_courier', ['travels', 'courier']],
  ['dry_cleaning', ['dry clean', 'laundry']],
  ['solar', ['solar', 'sunfactory']],
  ['event_planning', ['events', 'balloons', 'buntings']],
  ['photo_video', ['photography', 'photo', 'video']],
  ['software_it', ['technolog', 'software', 'telecom']],
  ['real_estate', ['properties', 'realty']],
  ['building_materials', ['timber', 'veneer']],
  ['architect_civil', ['construction']],
  ['mechanic', ['car zone', 'garage']],
  ['store_supermarket', ['supermarket']],
];

export function guessCategory(name) {
  const n = ` ${String(name).toLowerCase()} `;
  for (const [category, words] of KEYWORDS) if (words.some((w) => n.includes(w))) return category;
  return 'other';
}

/** 91 + ten digits (as save_listing stores it), or null when the cell is not a usable phone number. */
export function normalisePhone(raw) {
  const d = String(raw ?? '').replace(/\D/g, '');
  const full = d.length === 10 ? `91${d}` : d;
  return /^[0-9]{10,13}$/.test(full) ? full : null;
}

/** One idempotent insert per business: it is skipped when a listing with the same name already exists. */
export function buildInsertSql(rows) {
  const lines = ['begin;'];
  for (const r of rows) {
    const name = String(r.name ?? '').trim().slice(0, 80);
    if (name.length < 2) continue;
    const address = String(r.address ?? '').trim().slice(0, 200);
    const site = String(r.website ?? '').trim();
    lines.push(
      `insert into business_listings (category, business_name, address, contact_phone, website, status) ` +
      `select ${q(guessCategory(name))}, ${q(name)}, ${q(address)}, ${q(normalisePhone(r.phone))}, ` +
      `${q(/^https?:\/\//i.test(site) ? site : '')}, 'approved' ` +
      `where not exists (select 1 from business_listings where lower(business_name) = lower(${q(name)}));`);
  }
  lines.push('commit;');
  return lines.join('\n') + '\n';
}
