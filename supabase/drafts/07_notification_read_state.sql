-- REVIEW DRAFT ONLY. Apply only after confirming the deployed notifications
-- table, composite key, helper functions, and RLS model match this project.
-- This adds per-Auth-user read markers without changing notification content
-- or granting direct access to notification event history.

create table public.notification_reads (
  notification_id text not null,
  customer_id text not null,
  user_id uuid not null references auth.users(id) on delete restrict,
  read_at timestamptz not null default pg_catalog.clock_timestamp(),
  primary key (notification_id, user_id),
  foreign key (notification_id, customer_id)
    references public.notifications(id, customer_id) on delete restrict
);

create index notification_reads_customer_user_idx
  on public.notification_reads(customer_id, user_id);

alter table public.notification_reads enable row level security;

revoke all on public.notification_reads from anon, authenticated;
grant select on public.notification_reads to authenticated;
grant insert (notification_id, customer_id, user_id, read_at)
  on public.notification_reads to authenticated;
grant update (read_at)
  on public.notification_reads to authenticated;

create policy notification_reads_read_scoped
  on public.notification_reads for select to authenticated
  using (public.can_access_customer(customer_id));

create policy notification_reads_insert_linked_customer
  on public.notification_reads for insert to authenticated
  with check (
    user_id = auth.uid()
    and public.is_linked_customer(customer_id)
    and exists (
      select 1
      from public.notifications n
      where n.id = notification_reads.notification_id
        and n.customer_id = notification_reads.customer_id
        and n.deleted_at is null
    )
  );

create policy notification_reads_update_linked_customer
  on public.notification_reads for update to authenticated
  using (
    user_id = auth.uid()
    and public.is_linked_customer(customer_id)
  )
  with check (
    user_id = auth.uid()
    and public.is_linked_customer(customer_id)
    and read_at is not null
  );
