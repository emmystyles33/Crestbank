begin;

-- Auth Admin verifies the Auth user ID/email before this Mother Admin-only RPC.
revoke select (id, email) on table auth.users from crestbank_rpc_owner;

set local role crestbank_rpc_owner;

create or replace function public.create_customer_with_initial_balance(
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
as $function$
declare
  v_adjustment_id text := extensions.gen_random_uuid()::text;
begin
  if not private.is_current_admin('mother_admin') then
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
    'Initial simulated balance',
    nullif(pg_catalog.current_setting('request.jwt.claims', true)::jsonb ->> 'sub', '')::uuid
  );
  return pg_catalog.btrim(p_customer_id);
end;
$function$;

create or replace function public.create_customer_with_auth_link(
  p_customer_id text,
  p_auth_user_id uuid,
  p_full_name text,
  p_email text,
  p_phone text,
  p_country text,
  p_state text,
  p_city text,
  p_postal_code text,
  p_residential_address text
)
returns text
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_is_mother boolean := false;
  v_customer_id text;
begin
  select private.is_current_admin('mother_admin') into v_is_mother;
  if not coalesce(v_is_mother, false) then
    raise exception 'Mother Admin authorization required';
  end if;

  if p_auth_user_id is null then
    raise exception 'Customer Auth user is required';
  end if;

  v_customer_id := public.create_customer_with_initial_balance(
    p_customer_id,
    p_full_name,
    pg_catalog.lower(pg_catalog.btrim(p_email)),
    coalesce(p_phone, ''),
    coalesce(p_country, ''),
    coalesce(p_state, ''),
    coalesce(p_city, ''),
    coalesce(p_postal_code, ''),
    coalesce(p_residential_address, ''),
    0
  );

  insert into public.customer_auth_links (
    user_id, customer_id, session_valid_after
  ) values (
    p_auth_user_id, v_customer_id, pg_catalog.date_trunc('second', pg_catalog.now())
  );

  return v_customer_id;
end;
$function$;

reset role;

commit;
