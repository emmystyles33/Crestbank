begin;

grant insert (customer_id, email, phone)
  on public.customer_support to authenticated;

grant update (email, phone)
  on public.customer_support to authenticated;

commit;
