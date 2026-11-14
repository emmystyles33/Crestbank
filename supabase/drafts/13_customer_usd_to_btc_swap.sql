-- REVIEW DRAFT ONLY. Do not apply until approved.
-- Adds a server-only atomic USD-to-BTC swap operation using the existing
-- customer_btc_balances table. Existing balances are not modified by this
-- migration; the function creates a zero BTC row only when a swap is run.

begin;

alter table public.customer_btc_balances enable row level security;

revoke all on table public.customer_btc_balances
  from public, anon, authenticated;
grant select on table public.customer_btc_balances to authenticated;
grant select (customer_id, balance_btc)
  on table public.customer_btc_balances to crestbank_rpc_owner;
grant insert (customer_id)
  on table public.customer_btc_balances to crestbank_rpc_owner;
grant update (balance_btc, updated_at)
  on table public.customer_btc_balances to crestbank_rpc_owner;

create policy customer_btc_balances_read_own
  on public.customer_btc_balances for select to authenticated
  using (customer_id = auth.uid());

create policy customer_btc_balances_rpc_owner
  on public.customer_btc_balances for all to crestbank_rpc_owner
  using (true) with check (true);

create function public.execute_customer_usd_to_btc_swap(
  p_auth_user_id uuid,
  p_session_issued_at bigint,
  p_usd_amount numeric,
  p_usd_per_btc numeric,
  p_request_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_customer_id text;
  v_usd_balance numeric(15, 2);
  v_new_usd_balance numeric(15, 2);
  v_btc_balance numeric;
  v_new_btc_balance numeric;
  v_usd_amount numeric(15, 2);
  v_rate numeric(20, 8);
  v_btc_amount numeric(20, 8);
  v_reference text;
  v_completed_at timestamptz;
  v_description text;
  v_activity_id text;
  v_existing public.account_activity%rowtype;
  v_existing_message jsonb;
begin
  if auth.role() <> 'service_role' then
    raise exception 'This swap operation is available only through the authenticated swap service';
  end if;

  if p_auth_user_id is null
     or p_session_issued_at is null
     or p_session_issued_at <= 0
     or p_session_issued_at > pg_catalog.date_part('epoch', pg_catalog.now())::bigint + 60
     or p_usd_amount is null
     or p_usd_amount < 10
     or p_usd_amount > 1000000000000
     or p_usd_amount <> pg_catalog.round(p_usd_amount, 2)
     or p_usd_per_btc is null
     or p_usd_per_btc <= 0
     or p_usd_per_btc > 1000000000
     or p_request_id is null then
    raise exception 'Invalid USD-to-BTC swap details';
  end if;

  v_usd_amount := p_usd_amount;
  v_rate := pg_catalog.round(p_usd_per_btc, 8);
  if v_rate <= 0 then
    raise exception 'The live BTC exchange rate is invalid';
  end if;

  select l.customer_id
  into v_customer_id
  from public.customer_auth_links l
  join public.customer_accounts a on a.id = l.customer_id
  where l.user_id = p_auth_user_id
    and l.deleted_at is null
    and l.session_valid_after <= pg_catalog.to_timestamp(p_session_issued_at)
    and a.is_active
    and a.deleted_at is null
  for update of l, a;
  if not found then
    raise exception 'The authenticated customer link or session is no longer valid';
  end if;

  select b.balance
  into v_usd_balance
  from public.account_balances b
  where b.customer_id = v_customer_id
  for update;
  if not found then
    raise exception 'The customer USD balance record could not be found';
  end if;

  insert into public.customer_btc_balances (customer_id)
  values (p_auth_user_id)
  on conflict (customer_id) do nothing;

  select b.balance_btc
  into v_btc_balance
  from public.customer_btc_balances b
  where b.customer_id = p_auth_user_id
  for update;
  if not found then
    raise exception 'The customer BTC balance record could not be created';
  end if;

  v_reference := 'swap:' || p_request_id::text;
  select a.*
  into v_existing
  from public.account_activity a
  where a.customer_id = v_customer_id
    and a.reference = v_reference
    and a.deleted_at is null
  for update;
  if found then
    if v_existing.activity_type <> 'swap'
       or v_existing.direction <> 'neutral'
       or v_existing.currency <> 'USD' then
      raise exception 'The swap request ID is already in use';
    end if;

    v_existing_message := v_existing.message::jsonb;
    if v_existing_message ->> 'kind' is distinct from 'customer_usd_to_btc_swap'
       or (v_existing_message ->> 'usd_amount')::numeric is distinct from v_usd_amount then
      raise exception 'The swap request ID was already used for different details';
    end if;

    return pg_catalog.jsonb_build_object(
      'success', true,
      'duplicate', true,
      'customer_id', v_customer_id,
      'usd_amount', (v_existing_message ->> 'usd_amount')::numeric,
      'btc_amount', (v_existing_message ->> 'btc_amount')::numeric,
      'usd_per_btc', (v_existing_message ->> 'usd_per_btc')::numeric,
      'usd_balance', v_usd_balance,
      'btc_balance', v_btc_balance,
      'completed_at', v_existing_message ->> 'completed_at',
      'activity_id', v_existing.id
    );
  end if;

  if v_usd_amount > v_usd_balance then
    raise exception 'Insufficient USD balance for this swap';
  end if;

  v_btc_amount :=
    pg_catalog.floor((v_usd_amount / v_rate) * 100000000) / 100000000
    - 0.00000108;
  if v_btc_amount <= 0 then
    raise exception 'The swap amount is too small to cover the displayed BTC fees';
  end if;

  v_new_usd_balance := v_usd_balance - v_usd_amount;
  v_new_btc_balance := v_btc_balance + v_btc_amount;
  if v_new_btc_balance > 21000000 then
    raise exception 'The resulting simulated BTC balance exceeds the supported limit';
  end if;

  v_completed_at := pg_catalog.clock_timestamp();
  v_description := 'Simulated swap: USD ' || v_usd_amount::text
    || ' to BTC ' || v_btc_amount::text
    || ' at USD/BTC ' || v_rate::text;

  update public.account_balances
  set balance = v_new_usd_balance,
      updated_at = v_completed_at
  where customer_id = v_customer_id;

  update public.customer_btc_balances
  set balance_btc = v_new_btc_balance,
      updated_at = v_completed_at
  where customer_id = p_auth_user_id;

  insert into public.account_activity (
    id, customer_id, activity_type, direction, amount, currency,
    description, reference, status, message, actor_user_id, occurred_at
  ) values (
    extensions.gen_random_uuid()::text,
    v_customer_id,
    'swap',
    'neutral',
    v_usd_amount,
    'USD',
    v_description,
    v_reference,
    'completed',
    pg_catalog.jsonb_build_object(
      'kind', 'customer_usd_to_btc_swap',
      'request_id', p_request_id,
      'usd_amount', v_usd_amount,
      'btc_amount', v_btc_amount,
      'usd_per_btc', v_rate,
      'status', 'completed',
      'completed_at', v_completed_at
    )::text,
    p_auth_user_id,
    v_completed_at
  ) returning id into v_activity_id;

  insert into public.notifications (customer_id, title, message)
  values (
    v_customer_id,
    'USD-to-BTC swap completed',
    v_description || '. Completed at '
      || pg_catalog.to_char(v_completed_at at time zone 'UTC', 'YYYY-MM-DD HH24:MI:SS')
      || ' UTC. Status: successful.'
  );

  return pg_catalog.jsonb_build_object(
    'success', true,
    'duplicate', false,
    'customer_id', v_customer_id,
    'usd_amount', v_usd_amount,
    'btc_amount', v_btc_amount,
    'usd_per_btc', v_rate,
    'usd_balance', v_new_usd_balance,
    'btc_balance', v_new_btc_balance,
    'completed_at', v_completed_at,
    'activity_id', v_activity_id
  );
end;
$$;

alter function public.execute_customer_usd_to_btc_swap(uuid, bigint, numeric, numeric, uuid)
  owner to crestbank_rpc_owner;
revoke all on function public.execute_customer_usd_to_btc_swap(uuid, bigint, numeric, numeric, uuid)
  from public, anon, authenticated, service_role;
grant execute on function public.execute_customer_usd_to_btc_swap(uuid, bigint, numeric, numeric, uuid)
  to service_role;

comment on function public.execute_customer_usd_to_btc_swap(uuid, bigint, numeric, numeric, uuid) is
  'Atomically applies a USD-to-BTC simulated swap. Only the authenticated Edge Function service may call it; customer identity and session validity are verified against customer_auth_links.';

commit;
