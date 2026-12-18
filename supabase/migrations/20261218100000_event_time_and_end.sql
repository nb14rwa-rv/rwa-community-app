-- RWA feed (docs/superpowers/specs/2026-12-18-rwa-feed-design.md): an event can have a start time and an end date.
-- No end date means the event is shown through its start day. No new table, grant or policy.
alter table events
  add column starts_at time,
  add column ends_on date,
  add constraint events_ends_on_after_start check (ends_on is null or ends_on >= starts_on);
