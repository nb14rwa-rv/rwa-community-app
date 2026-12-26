-- The live project's default privileges gave authenticated write access to the new tables. Writes go only through
-- the functions, and truncate is not covered by RLS, so keep select alone.
revoke all on instagram_posts, instagram_account from anon, authenticated;
grant select on instagram_posts, instagram_account to authenticated;
