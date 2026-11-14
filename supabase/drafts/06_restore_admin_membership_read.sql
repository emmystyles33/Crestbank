-- Restore the SELECT privilege required by the admin session verifier.
-- RLS remains enabled and continues to restrict which membership rows are
-- visible through the existing admin_memberships SELECT policy.

revoke all on table public.admin_memberships from public, anon;
grant select on table public.admin_memberships to authenticated;

-- The admin verifier uses this table to distinguish customer accounts from
-- missing admin memberships. Keep access SELECT-only and policy-scoped.
revoke all on table public.customer_auth_links from public, anon;
grant select on table public.customer_auth_links to authenticated;
