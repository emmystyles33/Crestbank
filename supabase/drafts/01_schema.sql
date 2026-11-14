-- REVIEW DRAFT ONLY. Do not execute until the schema, migration, and RLS
-- design have been reviewed and the open decisions in MIGRATION-PLAN.md are resolved.
-- This file does not create Auth users or connect to a Supabase project.
--
-- Platform assumptions to verify before approval:
-- * The target Supabase PostgreSQL version supports security_invoker views
--   (PostgreSQL 15+).
-- * The `extensions` schema exists and the target project permits pgcrypto
--   to be installed in it. If pgcrypto is already installed elsewhere, verify
--   extension placement and qualify gen_random_uuid() accordingly.
-- * The unique admin indexes below enforce at most one membership per role;
--   a trusted bootstrap must separately provision and verify exactly one of
--   each role and assign Child Admin to one active customer.
-- * No browser-side membership insertion/update is permitted. The trusted
--   bootstrap must validate counts and account state; table constraints alone
--   cannot enforce cross-table active-assignment/existence requirements.

create extension if not exists pgcrypto with schema extensions;

create table public.customer_accounts (
  id text primary key,
  is_active boolean not null default true,
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (id = btrim(id) and length(id) > 0),
  check (deleted_at is null or not is_active)
);

comment on table public.customer_accounts is
  'Stable account IDs are imported unchanged; Mary King must remain customer-mary-king.';

create table public.customer_profiles (
  customer_id text primary key
    references public.customer_accounts(id) on delete restrict,
  full_name text not null,
  email text not null,
  phone text not null default '',
  country text not null default '',
  state text not null default '',
  city text not null default '',
  postal_code text not null default '',
  residential_address text not null default '',
  profile_picture_path text,
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (length(btrim(full_name)) > 0),
  check (length(btrim(email)) > 0),
  check (
    profile_picture_path is null
    or (
      pg_catalog.split_part(profile_picture_path, '/', 1) = customer_id
      and profile_picture_path ~
        '^[A-Za-z0-9][A-Za-z0-9_-]{0,127}/[0-9a-f]{32}\.(jpg|jpeg|png|webp)$'
    )
  )
);

create table public.account_balances (
  customer_id text primary key
    references public.customer_accounts(id) on delete restrict,
  currency text not null default 'USD' check (currency = 'USD'),
  balance numeric(15, 2) not null default 0
    check (balance >= 0 and balance <= 1000000000000),
  updated_at timestamptz not null default now()
);

create table public.balance_adjustments (
  id text primary key,
  customer_id text not null
    references public.customer_accounts(id) on delete restrict,
  adjustment_type text not null
    check (adjustment_type in ('initial_balance', 'addition', 'deduction', 'migration_reset')),
  amount numeric(15, 2) not null check (
    (adjustment_type in ('initial_balance', 'migration_reset') and amount >= 0)
    or (adjustment_type in ('addition', 'deduction') and amount > 0)
  ),
  effective_date date not null,
  description text not null check (length(btrim(description)) > 0),
  actor_user_id uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (id, customer_id)
);

comment on table public.balance_adjustments is
  'Append-only simulated-balance audit. migration_reset is an administrative baseline event, not a customer withdrawal or transaction.';

create table public.account_activity (
  id text primary key,
  customer_id text not null
    references public.customer_accounts(id) on delete restrict,
  activity_type text not null
    check (activity_type in ('deposit', 'withdrawal', 'transfer', 'swap', 'card', 'other')),
  direction text not null check (direction in ('incoming', 'outgoing', 'neutral')),
  amount numeric(15, 2) not null check (amount >= 0),
  currency text not null default 'USD',
  description text not null default '',
  reference text,
  status text not null default 'completed',
  destination text not null default '',
  message text not null default '',
  actor_user_id uuid references auth.users(id) on delete set null,
  occurred_at timestamptz not null,
  created_at timestamptz not null default now(),
  deleted_at timestamptz,
  unique (id, customer_id)
);

create table public.customer_support (
  customer_id text primary key
    references public.customer_accounts(id) on delete restrict,
  email text not null default '',
  phone text not null default '',
  updated_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

create table public.notifications (
  id text primary key default extensions.gen_random_uuid()::text,
  customer_id text not null
    references public.customer_accounts(id) on delete restrict,
  title text not null check (length(btrim(title)) > 0),
  message text not null check (length(btrim(message)) > 0),
  created_by uuid references auth.users(id) on delete set null,
  updated_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  unique (id, customer_id)
);

create table public.notification_events (
  id text primary key,
  notification_id text not null,
  customer_id text not null
    references public.customer_accounts(id) on delete restrict,
  action text not null check (action in ('created', 'edited', 'deleted')),
  title_snapshot text not null,
  message_snapshot text not null,
  actor_user_id uuid references auth.users(id) on delete set null,
  occurred_at timestamptz not null default now(),
  foreign key (notification_id, customer_id)
    references public.notifications(id, customer_id) on delete restrict
);

create table public.card_requests (
  id text primary key default extensions.gen_random_uuid()::text,
  customer_id text not null
    references public.customer_accounts(id) on delete restrict,
  card_type text not null check (
    card_type in ('CrestBank Classic', 'CrestBank Rewards', 'CrestBank Travel')
  ),
  credit_limit numeric(15, 2) not null
    check (
      credit_limit between 500 and 50000
      and mod(credit_limit - 500, 100) = 0
    ),
  employment_status text not null check (
    employment_status in ('Employed', 'Self-employed', 'Student', 'Retired', 'Other')
  ),
  monthly_income numeric(15, 2) not null
    check (
      monthly_income >= 0
      and monthly_income <= 10000000
      and mod(monthly_income, 100) = 0
    ),
  country text not null check (
    country in (
      'Australia', 'Canada', 'Ghana', 'India', 'Kenya', 'Nigeria',
      'New Zealand', 'United Kingdom', 'United States', 'Other'
    )
  ),
  residential_address text not null
    check (length(btrim(residential_address)) between 1 and 160),
  customer_email text not null check (length(btrim(customer_email)) > 0),
  status text not null default 'pending'
    check (status in ('pending', 'reviewing', 'approved', 'rejected')),
  submitted_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  unique (id, customer_id)
);

create table public.card_request_events (
  id text primary key,
  card_request_id text not null,
  customer_id text not null
    references public.customer_accounts(id) on delete restrict,
  status text not null
    check (status in ('pending', 'reviewing', 'approved', 'rejected')),
  description text not null check (length(btrim(description)) > 0),
  actor_user_id uuid references auth.users(id) on delete set null,
  occurred_at timestamptz not null default now(),
  foreign key (card_request_id, customer_id)
    references public.card_requests(id, customer_id) on delete restrict
);

create table public.admin_memberships (
  user_id uuid primary key
    references auth.users(id) on delete restrict,
  role text not null check (role in ('mother_admin', 'child_admin')),
  customer_id text
    references public.customer_accounts(id) on delete restrict,
  is_active boolean not null default true,
  session_valid_after timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  check (
    (role = 'mother_admin' and customer_id is null)
    or (role = 'child_admin' and customer_id is not null)
  )
);

create unique index admin_memberships_single_mother
  on public.admin_memberships(role)
  where role = 'mother_admin' and deleted_at is null;

create unique index admin_memberships_single_child
  on public.admin_memberships(role)
  where role = 'child_admin' and deleted_at is null;

comment on table public.admin_memberships is
  'Partial unique indexes enforce at most one non-deleted membership per admin role, not existence or active status. Trusted bootstrap must verify exactly one non-deleted active Mother Admin and Child Admin, with the Child Admin assigned one existing active non-deleted customer.';

create table public.customer_auth_links (
  user_id uuid primary key
    references auth.users(id) on delete restrict,
  customer_id text not null unique
    references public.customer_accounts(id) on delete restrict,
  session_valid_after timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

create index customer_accounts_active_idx
  on public.customer_accounts(is_active)
  where deleted_at is null;

create index customer_profiles_email_lower_idx
  on public.customer_profiles(lower(email))
  where deleted_at is null;

create index balance_adjustments_customer_date_idx
  on public.balance_adjustments(customer_id, effective_date desc, created_at desc);

create index account_activity_customer_time_idx
  on public.account_activity(customer_id, occurred_at desc)
  where deleted_at is null;

create unique index account_activity_reference_idx
  on public.account_activity(customer_id, reference)
  where reference is not null and deleted_at is null;

create index customer_support_customer_idx
  on public.customer_support(customer_id)
  where deleted_at is null;

create index notifications_customer_created_idx
  on public.notifications(customer_id, created_at desc)
  where deleted_at is null;

create index notification_events_customer_time_idx
  on public.notification_events(customer_id, occurred_at desc);

create index card_requests_customer_created_idx
  on public.card_requests(customer_id, created_at desc)
  where deleted_at is null;

create index card_requests_status_created_idx
  on public.card_requests(status, created_at desc)
  where deleted_at is null;

create index card_request_events_customer_time_idx
  on public.card_request_events(customer_id, occurred_at desc);

create index admin_memberships_customer_idx
  on public.admin_memberships(customer_id)
  where deleted_at is null;

create index customer_auth_links_customer_idx
  on public.customer_auth_links(customer_id)
  where deleted_at is null;

create view public.account_activity_feed
with (security_invoker = true)
as
  select
    ('adjustment:' || ba.id) as feed_id,
    ba.customer_id,
    case
      when ba.adjustment_type = 'migration_reset'
        then 'administrative_balance_reset'
      else 'balance_adjustment'
    end as source_type,
    case
      when ba.adjustment_type = 'migration_reset'
        then 'administrative_reset'
      else ba.adjustment_type
    end as activity_type,
    case
      when ba.adjustment_type = 'migration_reset' then 'neutral'
      when ba.adjustment_type = 'deduction' then 'outgoing'
      else 'incoming'
    end as direction,
    ba.amount,
    'USD'::text as currency,
    ba.description,
    ba.effective_date,
    ba.created_at as recorded_at,
    ba.actor_user_id,
    null::text as reference,
    null::text as status
  from public.balance_adjustments ba
  union all
  select
    ('activity:' || aa.id) as feed_id,
    aa.customer_id,
    'account_activity'::text as source_type,
    aa.activity_type, 
    aa.direction,
    aa.amount,
    aa.currency,
    aa.description,
    aa.occurred_at::date as effective_date,
    aa.occurred_at as recorded_at,
    aa.actor_user_id,
    aa.reference,
    aa.status
  from public.account_activity aa
  where aa.deleted_at is null;

comment on table public.account_balances is
  'Fictional, simulated balances only. Mutations must use the protected atomic adjustment function.';
comment on table public.account_activity is
  'Optional fictional account activity; do not populate from invented or unverified events.';
comment on view public.account_activity_feed is
  'Unified display feed. source_type distinguishes customer balance adjustments, administrative resets, and other simulated activity. Administrative resets must not be presented as deposits, withdrawals, transfers, or swaps.';
