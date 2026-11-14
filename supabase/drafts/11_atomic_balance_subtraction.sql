begin;

create unique index if not exists account_activity_reference_idx
  on public.account_activity(customer_id, reference)
  where reference is not null and deleted_at is null;

create function public.subtract_simulated_balance_with_notification(
  p_customer_id text,
  p_amount numeric,
  p_description text,
  p_effective_date date,
  p_request_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_balance numeric(15, 2);
  v_new_balance numeric(15, 2);
  v_currency text;
  v_activity_id text := extensions.gen_random_uuid()::text;
  v_notification_id text := extensions.gen_random_uuid()::text;
  v_adjustment_id text;
  v_reference text;
  v_description text;
  v_existing public.account_activity%rowtype;
begin
  if auth.uid() is null then
    raise exception 'Authentication required';
  end if;

  if not public.is_current_admin('mother_admin') then
    perform 1
    from public.admin_memberships am
    where am.user_id = auth.uid()
      and am.role = 'child_admin'
      and am.is_active
      and am.deleted_at is null
    for update;
    if not found then
      raise exception 'Not authorized to manage this customer';
    end if;
  end if;

  if p_customer_id is null
     or pg_catalog.length(pg_catalog.btrim(p_customer_id)) = 0
     or p_amount is null
     or p_amount <= 0
     or p_amount > 1000000000000
     or p_amount <> pg_catalog.round(p_amount, 2)
     or p_effective_date is null
     or p_request_id is null
     or p_description is null
     or pg_catalog.length(pg_catalog.btrim(p_description)) = 0
     or pg_catalog.length(pg_catalog.btrim(p_description)) > 200 then
    raise exception 'Invalid simulated balance subtraction';
  end if;

  perform 1
  from public.customer_accounts ca
  where ca.id = p_customer_id
    and ca.deleted_at is null
    and ca.is_active
  for update;
  if not found or not public.can_manage_customer(p_customer_id) then
    raise exception 'Not authorized to manage this customer';
  end if;

  select ab.balance, ab.currency
  into v_balance, v_currency
  from public.account_balances ab
  where ab.customer_id = p_customer_id
  for update;
  if not found then
    raise exception 'Customer balance record not found';
  end if;

  v_description := pg_catalog.btrim(p_description);
  v_reference := 'balance-debit:' || p_request_id::text;

  select aa.*
  into v_existing
  from public.account_activity aa
  where aa.customer_id = p_customer_id
    and aa.reference = v_reference
    and aa.deleted_at is null;
  if found then
    if v_existing.activity_type <> 'withdrawal'
       or v_existing.direction <> 'outgoing'
       or v_existing.amount <> p_amount
       or v_existing.description <> v_description
       or (v_existing.occurred_at at time zone 'UTC')::date <> p_effective_date then
      raise exception 'Request ID was already used for a different balance subtraction';
    end if;
    return pg_catalog.jsonb_build_object(
      'success', true,
      'duplicate', true,
      'customer_id', p_customer_id,
      'balance', v_balance,
      'currency', v_currency,
      'activity_id', v_existing.id
    );
  end if;

  v_adjustment_id := public.adjust_simulated_balance(
    p_customer_id,
    'deduction',
    p_amount,
    v_description,
    p_effective_date
  );
  select ab.balance
  into v_new_balance
  from public.account_balances ab
  where ab.customer_id = p_customer_id;

  insert into public.account_activity (
    id, customer_id, activity_type, direction, amount, currency,
    description, reference, status, occurred_at, actor_user_id
  ) values (
    v_activity_id, p_customer_id, 'withdrawal', 'outgoing', p_amount, v_currency,
    v_description, v_reference, 'completed',
    p_effective_date::timestamp at time zone 'UTC', auth.uid()
  );

  insert into public.notifications (
    id, customer_id, title, message, created_by, updated_by
  ) values (
    v_notification_id,
    p_customer_id,
    'Simulated balance deducted',
    'A simulated balance debit of '
      || v_currency || ' ' || p_amount::text
      || ' was recorded on ' || p_effective_date::text
      || '. Updated simulated balance: '
      || v_currency || ' ' || v_new_balance::text || '.',
    auth.uid(),
    auth.uid()
  );

  return pg_catalog.jsonb_build_object(
    'success', true,
    'duplicate', false,
    'customer_id', p_customer_id,
    'balance', v_new_balance,
    'currency', v_currency,
    'adjustment_id', v_adjustment_id,
    'activity_id', v_activity_id,
    'notification_id', v_notification_id
  );
end;
$$;

revoke all on function public.subtract_simulated_balance_with_notification(text, numeric, text, date, uuid)
  from public, anon, authenticated;
grant execute on function public.subtract_simulated_balance_with_notification(text, numeric, text, date, uuid)
  to authenticated;

comment on function public.subtract_simulated_balance_with_notification(text, numeric, text, date, uuid) is
  'Atomically deducts a simulated balance, records its audit and withdrawal activity, and creates a customer notification. Mother Admin or assigned Child Admin only; never moves real money.';

commit;
