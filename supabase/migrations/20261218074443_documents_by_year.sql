-- RWA documents by year (docs/superpowers/specs/2026-12-18-rwa-documents-design.md): each financial year has at most one
-- audit report, plus any number of other documents. The table keeps its name (audit_reports) to avoid churn; `kind` says which.
alter table audit_reports
  add column kind text not null default 'other' check (kind in ('audit', 'other'));
create unique index audit_reports_one_audit_per_year on audit_reports (fy_year) where kind = 'audit';
