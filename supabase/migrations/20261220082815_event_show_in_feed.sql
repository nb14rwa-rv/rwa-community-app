-- An event may exist only to hold funds (donations, expenses) without appearing in the Updates feed.
alter table events add column show_in_feed boolean not null default true;
