-- Atomic customer/profile/balance/auth-link records for the protected
-- crestbank-provision-user Edge Function. Run as a database owner.
-- This does not grant EXECUTE to PUBLIC or anon and does not change RLS.

do $$
declare
  v_helper record;
  v_function record;
begin
  if pg_catalog.to_regnamespace('private') is not null then
    grant usage on schema private to authenticated;
  end if;

  for v_helper in
    select p.oid::pg_catalog.regprocedure as signature
    from pg_catalog.pg_proc p
    join pg_catalog.pg_namespace n on n.oid = p.pronamespace
    where n.nspname in ('private', 'public')
      and p.proname = 'is_current_admin'
      and p.proargtypes = '25'::pg_catalog.oidvector
  loop
    execute pg_catalog.format('revoke all on function %s from public, anon', v_helper.signature);
    execute pg_catalog.format('grant execute on function %s to authenticated', v_helper.signature);

    for v_function in
      select distinct owner_role.rolname as owner_name
      from pg_catalog.pg_proc target_function
      join pg_catalog.pg_namespace target_schema on target_schema.oid = target_function.pronamespace
      join pg_catalog.pg_roles owner_role on owner_role.oid = target_function.proowner
      where target_schema.nspname = 'public'
        and target_function.proname in (
          'create_customer_with_initial_balance',
          'create_customer_with_auth_link'
        )
    loop
      execute pg_catalog.format(
        'grant execute on function %s to %I',
        v_helper.signature,
        v_function.owner_name
      );
      if pg_catalog.to_regnamespace('private') is not null then
        execute pg_catalog.format('grant usage on schema private to %I', v_function.owner_name);
      end if;
    end loop;
  end loop;

  if pg_catalog.to_regprocedure('private.is_current_admin(text)') is null
     and pg_catalog.to_regprocedure('public.is_current_admin(text)') is null then
    raise exception 'Neither private.is_current_admin(text) nor public.is_current_admin(text) exists';
  end if;
end;
$$;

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
as $$
declare
  v_is_mother boolean := false;
  v_customer_id text;
begin
  if pg_catalog.to_regprocedure('private.is_current_admin(text)') is not null then
    execute 'select private.is_current_admin($1)' into v_is_mother using 'mother_admin';
  else
    execute 'select public.is_current_admin($1)' into v_is_mother using 'mother_admin';
  end if;

  if not coalesce(v_is_mother, false) then
    raise exception 'Mother Admin authorization required';
  end if;
  if p_auth_user_id is null
     or not exists (
       select 1
       from auth.users au
       where au.id = p_auth_user_id
         and pg_catalog.lower(au.email) = pg_catalog.lower(pg_catalog.btrim(p_email))
     ) then
    raise exception 'Customer Auth user email must match the customer profile email';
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
$$;

revoke all on function public.create_customer_with_auth_link(
  text, uuid, text, text, text, text, text, text, text, text
) from public, anon;
grant execute on function public.create_customer_with_auth_link(
  text, uuid, text, text, text, text, text, text, text, text
) to authenticated;

do $$
declare
  v_helper record;
  v_owner name;
begin
  select owner_role.rolname
  into v_owner
  from pg_catalog.pg_proc p
  join pg_catalog.pg_roles owner_role on owner_role.oid = p.proowner
  where p.oid = pg_catalog.to_regprocedure(
    'public.create_customer_with_auth_link(text,uuid,text,text,text,text,text,text,text,text)'
  );

  if v_owner is null then
    raise exception 'create_customer_with_auth_link was not created';
  end if;

  for v_helper in
    select p.oid::pg_catalog.regprocedure as signature
    from pg_catalog.pg_proc p
    join pg_catalog.pg_namespace n on n.oid = p.pronamespace
    where n.nspname in ('private', 'public')
      and p.proname = 'is_current_admin'
      and p.proargtypes = '25'::pg_catalog.oidvector
  loop
    execute pg_catalog.format('grant execute on function %s to %I', v_helper.signature, v_owner);
  end loop;

  if pg_catalog.to_regnamespace('private') is not null then
    execute pg_catalog.format('grant usage on schema private to %I', v_owner);
  end if;

  execute pg_catalog.format(
    'grant execute on function public.create_customer_with_initial_balance(text,text,text,text,text,text,text,text,text,numeric) to %I',
    v_owner
  );
end;
$$;
