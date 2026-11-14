-- REVIEW DRAFT ONLY. Do not execute until reviewed and approved.
-- Assumes 01_schema.sql has been reviewed and the tables exist.
-- Auth users and roles are provisioned by a trusted server/Edge Function.
-- Protected-admin invariant and recovery gate:
-- * Ordinary authenticated clients have no INSERT/UPDATE/DELETE grants or RLS
--   write policies on admin_memberships/customer_auth_links. Authenticated
--   RPCs cannot create, disable, delete, or replace either admin membership.
-- * A trusted one-time bootstrap must run as a reviewed operator in one
--   serialized transaction, provision exactly one active non-deleted Mother
--   and Child membership, assign the Child to exactly one active non-deleted
--   customer, and verify all postconditions before commit. Partial unique
--   indexes prevent duplicates, but do not establish existence or activity.
-- * Normal Child reassignment uses set_child_admin, which locks the sole
--   active Child membership before locking the destination customer and
--   advances session_valid_after. Serialize membership recovery/bootstrap
--   with that same membership-row lock and the customer-operation lock order.
-- * Admin identity replacement or recovery is an audited maintenance
--   procedure, not an ordinary RPC: pause client operations, use a separately
--   approved trusted Auth-admin process, lock membership rows, revoke the old
--   user's Auth sessions, atomically retire/replace the membership, advance
--   its session_valid_after, verify the one-active-each invariant and Child
--   assignment, then resume access. The exact Auth revocation API and
--   emergency Mother recovery authority require project-owner approval.
--
-- SECURITY DEFINER review gate:
-- Every SECURITY DEFINER function below must be owned by an explicitly chosen,
-- dedicated non-login, least-privilege database role. Do not assign ownership
-- to postgres, the migration operator, an application role, or a shared
-- service role by default. A practical starting design is separate NOLOGIN,
-- NOSUPERUSER roles for read/authorization helpers, event-writing triggers,
-- and administrative RPCs, with only each function group's listed table
-- privileges and helper EXECUTE grants. Do not grant these roles to browser
-- roles. The target project's RLS behavior is a deployment blocker: either
-- provide narrowly scoped policies for these owners or another reviewed
-- execution model. Do not add BYPASSRLS unless a separate security review
-- justifies it and proves the owner/function call graph is sufficiently
-- constrained. Verify ownership and privileges; never guess them.
-- search_path is empty and application/platform objects are schema-qualified.
-- The owner also needs EXECUTE on referenced auth.uid/auth.jwt and
-- extensions.gen_random_uuid functions where used.
-- PUBLIC/anon execution is revoked; only intended helper/RPC execution is
-- granted. Trigger functions are not callable as RPCs. These are review
-- requirements, not proof that the functions are production-safe.
-- Policies use CREATE POLICY rather than replacement semantics. Inspect
-- pg_policies before a first application or rerun; resolve existing policy
-- names/overlaps through a separately reviewed change, never drop policies
-- automatically.
-- Functions use CREATE (not CREATE OR REPLACE), so pre-existing routines
-- cause a stop for manual review instead of being silently replaced.
-- Apply only in an isolated/maintenance window as one reviewed transaction
-- (or an equivalent controlled deployment) so default function EXECUTE
-- privileges cannot be exposed between creation and the REVOKE statements.
--
-- Session invalidation compares JWT `iat` (whole seconds) with a timestamptz.
-- Reassignment/deactivation uses a one-second future cutoff to reject the
-- current token. Test token issuance/refresh, clock skew, and same-second
-- requests on the target Supabase Auth/PostgreSQL versions.
--
-- SECURITY DEFINER inventory (all require project-specific ownership review):
-- is_current_admin / is_linked_customer / can_access_customer /
-- can_manage_customer read membership/link/account rows and are called by
-- authenticated RLS/Storage policies and other definer functions. They need
-- EXECUTE for authenticated policy evaluation and EXECUTE for the selected
-- definer owner on helper-to-helper paths; their owner needs only the reads
-- required by each helper and an explicitly reviewed RLS execution model.
-- record_notification_event / record_card_request_event append corresponding
-- immutable event rows and are trigger-only; owners need INSERT on the event
-- table and a reviewed RLS model. prepare_card_request derives linked profile
-- identity and controls initial request fields; it is trigger-only and needs
-- SELECT on customer_auth_links, customer_accounts, customer_profiles plus
-- helper EXECUTE. stamp_customer_support_actor and stamp_notification_actor
-- set server-side actor/time fields; they are trigger-only and need no table
-- access beyond trigger row fields.
-- adjust_simulated_balance reads membership/account/balance rows and writes
-- account_balances plus balance_adjustments; authenticated Mother/Child Admin
-- only. create_customer_with_initial_balance reads admin membership and writes
-- accounts, profiles, balances, support, and initial audit; Mother Admin only.
-- set_customer_active reads/locks membership/account rows and updates customer
-- accounts and customer_auth_links; Mother Admin only.
-- soft_delete_customer reads/locks membership/account rows and updates account,
-- profile, support, notification, card-request, and customer-auth-link rows;
-- Mother Admin only.
-- set_child_admin reads/locks Mother/Child membership and customer rows, then
-- updates the one Child membership; Mother Admin only. It rejects deactivation.
-- All use an empty search_path and qualified application objects. The actual
-- owner must be a reviewed non-login least-privilege role, not guessed here.
-- Trigger owners also need narrowly scoped INSERT on the corresponding event
-- tables. The event triggers must run successfully under the chosen RLS model.

alter table public.customer_accounts enable row level security;
alter table public.customer_profiles enable row level security;
alter table public.account_balances enable row level security;
alter table public.balance_adjustments enable row level security;
alter table public.account_activity enable row level security;
alter table public.customer_support enable row level security;
alter table public.notifications enable row level security;
alter table public.notification_events enable row level security;
alter table public.card_requests enable row level security;
alter table public.card_request_events enable row level security;
alter table public.admin_memberships enable row level security;
alter table public.customer_auth_links enable row level security;

create function public.is_current_admin(p_role text)
returns boolean 
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.admin_memberships am
    where am.user_id = auth.uid()
      and am.role = p_role
      and am.is_active
      and am.deleted_at is null
      and am.session_valid_after <=
        pg_catalog.to_timestamp(coalesce((auth.jwt() ->> 'iat')::double precision, 0))
  );
$$;

create function public.is_linked_customer(p_customer_id text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.customer_auth_links cal
    join public.customer_accounts ca on ca.id = cal.customer_id
    where cal.user_id = auth.uid()
      and cal.customer_id = p_customer_id
      and cal.deleted_at is null
      and cal.session_valid_after <=
        pg_catalog.to_timestamp(coalesce((auth.jwt() ->> 'iat')::double precision, 0))
      and ca.is_active
      and ca.deleted_at is null
  );
$$;

create function public.can_access_customer(p_customer_id text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.customer_accounts ca
    where ca.id = p_customer_id
      and ca.is_active
      and ca.deleted_at is null
      and (
        public.is_current_admin('mother_admin')
        or exists (
          select 1
          from public.admin_memberships am
          where am.user_id = auth.uid()
            and am.role = 'child_admin'
            and am.is_active
            and am.deleted_at is null
            and ca.is_active
            and am.customer_id = ca.id
            and am.session_valid_after <=
              pg_catalog.to_timestamp(coalesce((auth.jwt() ->> 'iat')::double precision, 0))
        )
        or public.is_linked_customer(ca.id)
      )
  );
$$;

create function public.can_manage_customer(p_customer_id text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.customer_accounts ca
    where ca.id = p_customer_id
      and ca.is_active
      and ca.deleted_at is null
      and (
        public.is_current_admin('mother_admin')
        or exists (
          select 1
          from public.admin_memberships am
          where am.user_id = auth.uid()
            and am.role = 'child_admin'
            and am.is_active
            and am.deleted_at is null
            and ca.is_active
            and am.customer_id = ca.id
            and am.session_valid_after <=
              pg_catalog.to_timestamp(coalesce((auth.jwt() ->> 'iat')::double precision, 0))
        )
      )
  );
$$;

revoke all on function public.is_current_admin(text) from public, anon;
revoke all on function public.is_linked_customer(text) from public, anon;
revoke all on function public.can_access_customer(text) from public, anon;
revoke all on function public.can_manage_customer(text) from public, anon;
grant execute on function public.is_current_admin(text) to authenticated;
grant execute on function public.is_linked_customer(text) to authenticated;
grant execute on function public.can_access_customer(text) to authenticated;
grant execute on function public.can_manage_customer(text) to authenticated;

create policy customer_accounts_read_scoped
  on public.customer_accounts for select to authenticated
  using (public.can_access_customer(id));

create policy customer_profiles_read_scoped
  on public.customer_profiles for select to authenticated
  using (public.can_access_customer(customer_id));
create policy customer_profiles_update_admin
  on public.customer_profiles for update to authenticated
  using (deleted_at is null and public.can_manage_customer(customer_id))
  with check (deleted_at is null and public.can_manage_customer(customer_id));

create policy account_balances_read_scoped
  on public.account_balances for select to authenticated
  using (public.can_access_customer(customer_id));

create policy balance_adjustments_read_scoped
  on public.balance_adjustments for select to authenticated
  using (public.can_access_customer(customer_id));

create policy account_activity_read_scoped
  on public.account_activity for select to authenticated
  using (public.can_access_customer(customer_id));

create policy customer_support_read_scoped
  on public.customer_support for select to authenticated
  using (public.can_access_customer(customer_id));
create policy customer_support_insert_admin
  on public.customer_support for insert to authenticated
  with check (public.can_manage_customer(customer_id));
create policy customer_support_update_admin
  on public.customer_support for update to authenticated
  using (deleted_at is null and public.can_manage_customer(customer_id))
  with check (deleted_at is null and public.can_manage_customer(customer_id));

create policy notifications_read_scoped
  on public.notifications for select to authenticated
  using (deleted_at is null and public.can_access_customer(customer_id));
create policy notifications_insert_admin
  on public.notifications for insert to authenticated
  with check (deleted_at is null and public.can_manage_customer(customer_id));
create policy notifications_update_admin
  on public.notifications for update to authenticated
  using (deleted_at is null and public.can_manage_customer(customer_id))
  with check (public.can_manage_customer(customer_id));

create policy notification_events_read_scoped
  on public.notification_events for select to authenticated
  using (public.can_access_customer(customer_id));

create policy card_requests_read_scoped
  on public.card_requests for select to authenticated
  using (deleted_at is null and public.can_access_customer(customer_id));
create policy card_requests_insert_linked_customer
  on public.card_requests for insert to authenticated
  with check (
    deleted_at is null
    and public.is_linked_customer(customer_id)
    and not public.is_current_admin('mother_admin')
    and not public.is_current_admin('child_admin')
    and status = 'pending'
    and submitted_by = auth.uid()
  );
create policy card_requests_update_admin
  on public.card_requests for update to authenticated
  using (deleted_at is null and public.can_manage_customer(customer_id))
  with check (public.can_manage_customer(customer_id));

create policy card_request_events_read_scoped
  on public.card_request_events for select to authenticated
  using (public.can_access_customer(customer_id));

create policy admin_memberships_read_own_or_mother
  on public.admin_memberships for select to authenticated
  using (
    public.is_current_admin('mother_admin')
    or (user_id = auth.uid() and public.is_current_admin('child_admin'))
  );

create policy customer_auth_links_read_own_or_mother
  on public.customer_auth_links for select to authenticated
  using (
    public.is_current_admin('mother_admin')
    or (user_id = auth.uid() and public.is_linked_customer(customer_id))
  );

create function public.record_notification_event()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    insert into public.notification_events (
      id, notification_id, customer_id, action, title_snapshot,
      message_snapshot, actor_user_id, occurred_at
    ) values (
      extensions.gen_random_uuid()::text, new.id, new.customer_id, 'created',
      new.title, new.message, auth.uid(), pg_catalog.clock_timestamp()
    );
    return new;
  end if;

  if old.title is distinct from new.title
     or old.message is distinct from new.message then
    insert into public.notification_events (
      id, notification_id, customer_id, action, title_snapshot,
      message_snapshot, actor_user_id, occurred_at
    ) values (
      extensions.gen_random_uuid()::text, new.id, new.customer_id, 'edited',
      new.title, new.message, auth.uid(), pg_catalog.clock_timestamp()
    );
  end if;
  if old.deleted_at is null and new.deleted_at is not null then
    insert into public.notification_events (
      id, notification_id, customer_id, action, title_snapshot,
      message_snapshot, actor_user_id, occurred_at
    ) values (
      extensions.gen_random_uuid()::text, new.id, new.customer_id, 'deleted',
      new.title, new.message, auth.uid(), pg_catalog.clock_timestamp()
    );
  end if;
  return new;
end;
$$;

create trigger notifications_record_event
  after insert or update on public.notifications
  for each row execute function public.record_notification_event();

create function public.record_card_request_event()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_description text;
begin
  if tg_op = 'INSERT' then
    insert into public.card_request_events (
      id, card_request_id, customer_id, status, description,
      actor_user_id, occurred_at
    ) values (
      extensions.gen_random_uuid()::text, new.id, new.customer_id,
      new.status, 'Request submitted', auth.uid(), pg_catalog.clock_timestamp()
    );
    return new;
  end if;

  if old.status is distinct from new.status then
    v_description := 'Status changed from ' || old.status || ' to ' || new.status;
    insert into public.card_request_events (
      id, card_request_id, customer_id, status, description,
      actor_user_id, occurred_at
    ) values (
      extensions.gen_random_uuid()::text, new.id, new.customer_id,
      new.status, v_description, auth.uid(), pg_catalog.clock_timestamp()
    );
  end if;
  if old.deleted_at is null and new.deleted_at is not null then
    insert into public.card_request_events (
      id, card_request_id, customer_id, status, description,
      actor_user_id, occurred_at
    ) values (
      extensions.gen_random_uuid()::text, new.id, new.customer_id,
      new.status, 'Request soft-deleted', auth.uid(), pg_catalog.clock_timestamp()
    );
  end if;
  return new;
end;
$$;

create trigger card_requests_record_event
  after insert or update on public.card_requests
  for each row execute function public.record_card_request_event();

create function public.prepare_card_request()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_customer_email text;
begin
  if tg_op = 'INSERT' then
    if not public.is_linked_customer(new.customer_id)
       or public.is_current_admin('mother_admin')
       or public.is_current_admin('child_admin') then
      raise exception 'Only a linked customer may submit a card request';
    end if;
    select cp.email into v_customer_email
    from public.customer_profiles cp
    join public.customer_accounts ca on ca.id = cp.customer_id
    where cp.customer_id = new.customer_id
      and cp.deleted_at is null
      and ca.is_active
      and ca.deleted_at is null;
    if not found then
      raise exception 'Active customer profile not found';
    end if;
    new.id := extensions.gen_random_uuid()::text;
    new.customer_email := v_customer_email;
    new.status := 'pending';
    new.submitted_by := auth.uid();
    new.created_at := pg_catalog.clock_timestamp();
    new.updated_at := new.created_at;
    new.deleted_at := null;
  else
    if old.deleted_at is not null then
      raise exception 'A deleted card request cannot be modified';
    end if;
    if new.id is distinct from old.id
       or new.customer_id is distinct from old.customer_id
       or new.card_type is distinct from old.card_type
       or new.credit_limit is distinct from old.credit_limit
       or new.employment_status is distinct from old.employment_status
       or new.monthly_income is distinct from old.monthly_income
       or new.country is distinct from old.country
       or new.residential_address is distinct from old.residential_address
       or new.customer_email is distinct from old.customer_email
       or new.submitted_by is distinct from old.submitted_by
       or new.created_at is distinct from old.created_at then
      raise exception 'Card request submission fields are immutable';
    end if;
    if new.status is distinct from old.status
       and not (
         (old.status = 'pending' and new.status in ('reviewing', 'approved', 'rejected'))
         or (old.status = 'reviewing' and new.status in ('approved', 'rejected'))
       ) then
      raise exception 'Invalid card request status transition';
    end if;
    if old.deleted_at is null and new.deleted_at is not null then
      new.deleted_at := pg_catalog.clock_timestamp();
    elsif new.deleted_at is distinct from old.deleted_at then
      raise exception 'A soft-deleted card request cannot be restored or retimestamped directly';
    end if;
    new.updated_at := pg_catalog.clock_timestamp();
  end if;
  return new;
end;
$$;

create trigger card_requests_prepare
  before insert or update on public.card_requests
  for each row execute function public.prepare_card_request();

create function public.stamp_customer_support_actor()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  new.updated_by := auth.uid();
  new.updated_at := pg_catalog.now();
  return new;
end;
$$;

create trigger customer_support_stamp_actor
  before insert or update on public.customer_support
  for each row execute function public.stamp_customer_support_actor();

create function public.stamp_customer_profile_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := pg_catalog.now();
  return new;
end;
$$;

create trigger customer_profiles_stamp_updated_at
  before update on public.customer_profiles
  for each row execute function public.stamp_customer_profile_updated_at();

create function public.stamp_notification_actor()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    new.created_at := pg_catalog.clock_timestamp();
    new.deleted_at := null;
    new.created_by := auth.uid();
  else
    if old.deleted_at is not null then
      raise exception 'A deleted notification cannot be modified';
    end if;
    if new.id is distinct from old.id
       or new.customer_id is distinct from old.customer_id
       or new.created_by is distinct from old.created_by
       or new.created_at is distinct from old.created_at then
      raise exception 'Notification identity fields are immutable';
    end if;
    if old.deleted_at is null and new.deleted_at is not null then
      new.deleted_at := pg_catalog.clock_timestamp();
    elsif new.deleted_at is distinct from old.deleted_at then
      raise exception 'A soft-deleted notification cannot be restored or retimestamped directly';
    end if;
  end if;
  new.updated_by := auth.uid();
  new.updated_at := pg_catalog.clock_timestamp();
  return new;
end;
$$;

create trigger notifications_stamp_actor
  before insert or update on public.notifications
  for each row execute function public.stamp_notification_actor();

revoke all on function public.prepare_card_request() from public, anon, authenticated;
revoke all on function public.record_notification_event() from public, anon, authenticated;
revoke all on function public.record_card_request_event() from public, anon, authenticated;
revoke all on function public.stamp_customer_support_actor() from public, anon, authenticated;
revoke all on function public.stamp_customer_profile_updated_at() from public, anon, authenticated;
revoke all on function public.stamp_notification_actor() from public, anon, authenticated;

-- Clients may read scoped rows, submit their own card request, and manage only
-- explicitly permitted profile/support/notification/card data. Balances,
-- audit rows, event history, memberships, links, and customer accounts have
-- no direct client write grants.
revoke all on
  public.customer_accounts,
  public.customer_profiles,
  public.account_balances,
  public.balance_adjustments,
  public.account_activity,
  public.customer_support,
  public.notifications,
  public.notification_events,
  public.card_requests,
  public.card_request_events,
  public.admin_memberships,
  public.customer_auth_links,
  public.account_activity_feed
from anon, authenticated;
grant select on
  public.customer_accounts,
  public.customer_profiles,
  public.account_balances,
  public.balance_adjustments,
  public.account_activity,
  public.customer_support,
  public.notifications,
  public.notification_events,
  public.card_requests,
  public.card_request_events,
  public.admin_memberships,
  public.customer_auth_links,
  public.account_activity_feed
to authenticated;
grant update (
  full_name, email, phone, country, state, city, postal_code,
  residential_address, profile_picture_path
) on public.customer_profiles to authenticated;
grant insert (customer_id, email, phone),
  update (email, phone)
on public.customer_support to authenticated;
grant insert (customer_id, title, message),
  update (title, message, deleted_at)
on public.notifications to authenticated;
grant insert (
  customer_id, card_type, credit_limit, employment_status,
  monthly_income, country, residential_address
) on public.card_requests to authenticated;
grant update (status, deleted_at)
  on public.card_requests to authenticated;
revoke insert, update, delete on
  public.customer_accounts,
  public.account_balances,
  public.balance_adjustments,
  public.account_activity,
  public.notification_events,
  public.card_request_events,
  public.admin_memberships,
  public.customer_auth_links
from anon, authenticated;
revoke delete on
  public.customer_profiles,
  public.customer_support,
  public.notifications,
  public.card_requests
from anon, authenticated;

-- Customer card-request submissions may set only customer_id and the
-- allowlisted form fields in the INSERT grant above. The BEFORE trigger
-- generates the ID and forces pending status, linked-customer email,
-- submitted_by, timestamps, and a null deletion marker. Admins may update
-- exactly status (pending -> reviewing/approved/rejected; reviewing ->
-- approved/rejected) or soft-delete an active request. Statuses are terminal
-- after approved/rejected; deleted requests cannot be edited or restored.
-- There are no separate approval/identity fields in this schema.

create function public.adjust_simulated_balance(
  p_customer_id text,
  p_adjustment_type text,
  p_amount numeric,
  p_description text,
  p_effective_date date
)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_balance numeric(15, 2);
  v_new_balance numeric(15, 2);
  v_adjustment_id text := extensions.gen_random_uuid()::text;
begin
  if not public.is_current_admin('mother_admin') then
    perform 1 from public.admin_memberships am
    where am.user_id = auth.uid()
      and am.role = 'child_admin'
      and am.is_active
      and am.deleted_at is null
    for update;
    if not found then
      raise exception 'Not authorized to manage this customer';
    end if;
  end if;
  perform 1 from public.customer_accounts ca
  where ca.id = p_customer_id
    and ca.deleted_at is null
    and ca.is_active
  for update;
  if not found or not public.can_manage_customer(p_customer_id) then
    raise exception 'Not authorized to manage this customer';
  end if;
  if p_adjustment_type is null
     or p_adjustment_type not in ('addition', 'deduction')
     or p_amount is null
     or p_amount <= 0
     or p_amount > 1000000000000
     or p_amount <> pg_catalog.round(p_amount, 2)
     or p_effective_date is null
     or p_description is null
     or pg_catalog.length(pg_catalog.btrim(p_description)) = 0 then
    raise exception 'Invalid simulated balance adjustment';
  end if;

  select ab.balance into v_balance
  from public.account_balances ab
  where ab.customer_id = p_customer_id
  for update;
  if not found then
    raise exception 'Customer balance record not found';
  end if;
  if p_adjustment_type = 'deduction' and v_balance < p_amount then
    raise exception 'Deduction would result in a negative balance';
  end if;
  v_new_balance := case
    when p_adjustment_type = 'addition' then v_balance + p_amount
    else v_balance - p_amount
  end;
  if v_new_balance < 0 or v_new_balance > 1000000000000 then
    raise exception 'Adjustment would exceed the permitted simulated balance';
  end if;

  insert into public.balance_adjustments (
    id, customer_id, adjustment_type, amount, effective_date,
    description, actor_user_id
  ) values (
    v_adjustment_id, p_customer_id, p_adjustment_type, p_amount,
    p_effective_date, pg_catalog.btrim(p_description), auth.uid()
  );

  update public.account_balances
  set balance = v_new_balance,
    updated_at = pg_catalog.now()
  where customer_id = p_customer_id;

  return v_adjustment_id;
end;
$$;

create function public.create_customer_with_initial_balance(
  p_customer_id text,
  p_full_name text,
  p_email text,
  p_phone text,
  p_country text,
  p_state text,
  p_city text,
  p_postal_code text,
  p_residential_address text,
  p_initial_balance numeric
)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_adjustment_id text := extensions.gen_random_uuid()::text;
begin
  if not public.is_current_admin('mother_admin') then
    raise exception 'Mother Admin authorization required';
  end if;
  if p_customer_id is null or pg_catalog.length(pg_catalog.btrim(p_customer_id)) = 0
     or p_full_name is null or pg_catalog.length(pg_catalog.btrim(p_full_name)) = 0
     or p_email is null or pg_catalog.length(pg_catalog.btrim(p_email)) = 0
     or p_initial_balance is null or p_initial_balance < 0
     or p_initial_balance > 1000000000000
     or p_initial_balance <> pg_catalog.round(p_initial_balance, 2) then
    raise exception 'Invalid customer or initial balance data';
  end if;

  insert into public.customer_accounts (id) values (pg_catalog.btrim(p_customer_id));
  insert into public.customer_profiles (
    customer_id, full_name, email, phone, country, state, city,
    postal_code, residential_address
  ) values (
    pg_catalog.btrim(p_customer_id), pg_catalog.btrim(p_full_name),
    pg_catalog.btrim(p_email), coalesce(p_phone, ''), coalesce(p_country, ''),
    coalesce(p_state, ''), coalesce(p_city, ''), coalesce(p_postal_code, ''),
    coalesce(p_residential_address, '')
  );
  insert into public.account_balances (customer_id, balance)
    values (pg_catalog.btrim(p_customer_id), p_initial_balance);
  insert into public.customer_support (customer_id)
    values (pg_catalog.btrim(p_customer_id));
  insert into public.balance_adjustments (
    id, customer_id, adjustment_type, amount, effective_date,
    description, actor_user_id
  ) values (
    v_adjustment_id, pg_catalog.btrim(p_customer_id), 'initial_balance',
    p_initial_balance, current_date,
    'Initial simulated balance', auth.uid()
  );
  return pg_catalog.btrim(p_customer_id);
end;
$$;

create function public.set_customer_active(
  p_customer_id text,
  p_is_active boolean
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_current_admin('mother_admin') then
    raise exception 'Mother Admin authorization required';
  end if;
  if p_is_active is null then
    raise exception 'Active status is required';
  end if;
  perform 1 from public.admin_memberships am
  where am.role = 'child_admin' and am.deleted_at is null
  for update;
  if not found then
    raise exception 'Child Admin membership has not been provisioned';
  end if;
  perform 1 from public.customer_accounts ca
  where ca.id = p_customer_id and ca.deleted_at is null
  for update;
  if not found then
    raise exception 'Customer not found';
  end if;
  if not p_is_active and exists (
    select 1 from public.admin_memberships am
    where am.role = 'child_admin'
      and am.deleted_at is null
      and am.customer_id = p_customer_id
  ) then
    raise exception 'Reassign Child Admin before deactivating this customer';
  end if;
  if not p_is_active then
    update public.customer_auth_links
    set session_valid_after =
          pg_catalog.date_trunc('second', pg_catalog.clock_timestamp()) + interval '1 second',
        updated_at = pg_catalog.now()
    where customer_id = p_customer_id and deleted_at is null;
  end if;
  update public.customer_accounts
  set is_active = p_is_active, updated_at = pg_catalog.now()
  where id = p_customer_id and deleted_at is null;
end;
$$;

create function public.soft_delete_customer(p_customer_id text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_current_admin('mother_admin') then
    raise exception 'Mother Admin authorization required';
  end if;
  perform 1 from public.admin_memberships am
  where am.role = 'child_admin' and am.deleted_at is null
  for update;
  if not found then
    raise exception 'Child Admin membership has not been provisioned';
  end if;
  perform 1 from public.customer_accounts ca
  where ca.id = p_customer_id and ca.deleted_at is null
  for update;
  if not found then
    raise exception 'Customer not found';
  end if;
  if exists (
    select 1 from public.admin_memberships am
    where am.role = 'child_admin'
      and am.deleted_at is null
      and am.customer_id = p_customer_id
  ) then
    raise exception 'Reassign Child Admin before deleting this customer';
  end if;

  update public.customer_accounts
  set is_active = false, deleted_at = pg_catalog.now(), updated_at = pg_catalog.now()
  where id = p_customer_id and deleted_at is null;
  if not found then
    raise exception 'Customer not found';
  end if;
  update public.customer_profiles set deleted_at = pg_catalog.now()
    where customer_id = p_customer_id and deleted_at is null;
  update public.customer_support set deleted_at = pg_catalog.now()
    where customer_id = p_customer_id and deleted_at is null;
  update public.notifications set deleted_at = pg_catalog.now(), updated_at = pg_catalog.now()
    where customer_id = p_customer_id and deleted_at is null;
  update public.card_requests set deleted_at = pg_catalog.now(), updated_at = pg_catalog.now()
    where customer_id = p_customer_id and deleted_at is null;
  update public.customer_auth_links
  set deleted_at = pg_catalog.now(),
      session_valid_after =
        pg_catalog.date_trunc('second', pg_catalog.clock_timestamp()) + interval '1 second',
      updated_at = pg_catalog.now()
  where customer_id = p_customer_id and deleted_at is null;
end;
$$;

create function public.set_child_admin(
  p_customer_id text,
  p_is_active boolean
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_current_admin('mother_admin') then
    raise exception 'Mother Admin authorization required';
  end if;
  if p_customer_id is null or p_is_active is distinct from true then
    raise exception 'The single Child Admin must remain active and assigned';
  end if;
  perform 1 from public.admin_memberships am
  where am.role = 'child_admin'
    and am.deleted_at is null
    and am.is_active
    and am.customer_id is not null
  for update;
  if not found then
    raise exception 'Exactly one active Child Admin membership must be provisioned before reassignment';
  end if;
  if (
    select count(*) from public.admin_memberships am
    where am.role = 'child_admin' and am.deleted_at is null
  ) <> 1
  or (
    select count(*) from public.admin_memberships am
    where am.role = 'mother_admin' and am.deleted_at is null
  ) <> 1
  or not exists (
    select 1 from public.admin_memberships am
    where am.role = 'mother_admin'
      and am.deleted_at is null
      and am.is_active
  ) then
    raise exception 'Exactly one non-deleted, active Mother Admin and Child Admin are required';
  end if;
  perform 1 from public.customer_accounts ca
  where ca.id = p_customer_id and ca.is_active and ca.deleted_at is null
  for update;
  if not found then
    raise exception 'Child Admin must be assigned one active customer';
  end if;
  update public.admin_memberships
  set customer_id = p_customer_id,
      is_active = true,
      session_valid_after =
        pg_catalog.date_trunc('second', pg_catalog.clock_timestamp()) + interval '1 second',
      updated_at = pg_catalog.now()
  where role = 'child_admin' and deleted_at is null;
  if not found then
    raise exception 'Child Admin membership has not been provisioned';
  end if;
end;
$$;

revoke all on function public.adjust_simulated_balance(text, text, numeric, text, date) from public, anon;
revoke all on function public.create_customer_with_initial_balance(text, text, text, text, text, text, text, text, text, numeric) from public, anon;
revoke all on function public.set_customer_active(text, boolean) from public, anon;
revoke all on function public.soft_delete_customer(text) from public, anon;
revoke all on function public.set_child_admin(text, boolean) from public, anon;
grant execute on function public.adjust_simulated_balance(text, text, numeric, text, date) to authenticated;
grant execute on function public.create_customer_with_initial_balance(text, text, text, text, text, text, text, text, text, numeric) to authenticated;
grant execute on function public.set_customer_active(text, boolean) to authenticated;
grant execute on function public.soft_delete_customer(text) to authenticated;
grant execute on function public.set_child_admin(text, boolean) to authenticated;

-- Authenticated application clients can call only the intended demo operations.
-- The profile UPDATE grant is necessarily to the shared `authenticated` DB
-- role so admins can edit allowed columns; customer tokens share that role but
-- are denied by the admin-only customer_profiles_update_admin RLS policy.
-- No customer self-service profile policy exists.
comment on function public.adjust_simulated_balance(text, text, numeric, text, date) is
  'Atomic simulated balance and audit update; never moves real money.';
comment on function public.set_child_admin(text, boolean) is
  'Mother-only reassignment operation. p_is_active must be true; the sole Child Admin cannot be deactivated. Reassignment invalidates prior JWT sessions by iat.';
comment on function public.soft_delete_customer(text) is
  'Mother-only soft deletion; retains balances and immutable activity/audit history.';

-- Important follow-up for production-quality event semantics:
-- notification/card-request event rows are appended by the triggers above in
-- the same transaction. Do not grant clients direct writes to event tables.
