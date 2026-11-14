begin;

alter table public.notifications
  alter column id set default extensions.gen_random_uuid()::text;

notify pgrst, 'reload schema';

commit;
