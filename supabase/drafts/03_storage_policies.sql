-- REVIEW DRAFT ONLY. Do not execute until reviewed and approved.
-- Private object paths use: <customer_id>/<random-file-name>.<extension>
-- Store only the object path in customer_profiles.profile_picture_path.
-- The application must generate 32-character lowercase hex filenames (for
-- example, a cryptographically random UUID without hyphens), never customer
-- names or email addresses. Confirm Storage's filename/metadata behavior and
-- policy execution context in a disposable project before approval.
-- Trusted image workflow: validate the actual decoded image bytes and size
-- (<= 5 MiB; JPEG/PNG/WebP), upload to a fresh random path in the same
-- customer folder, then update that customer's profile_picture_path only
-- after upload succeeds. The schema check enforces the one-folder path shape
-- and matching customer ID, but cannot prove the object exists or inspect its
-- bytes. After the profile reference commits, delete the prior object; if
-- that deletion fails, retain/log the orphan for reviewed cleanup. If the
-- profile update fails, delete the new unreferenced upload after confirming
-- it is not referenced. Never move/rename an object through client UPDATE.

-- Review preflight: stop if the existing bucket is not exactly compatible.
-- Do not automatically alter an existing bucket's privacy or limits.
do $$
begin
  if exists (
    select 1
    from storage.buckets b
    where b.id = 'customer-profile-images'
      and (
        b.name is distinct from 'customer-profile-images'
        or
        b.public is distinct from false
        or b.file_size_limit is distinct from 5242880
        or pg_catalog.cardinality(coalesce(b.allowed_mime_types, array[]::text[])) <> 3
        or not coalesce(
          b.allowed_mime_types @> array['image/jpeg', 'image/png', 'image/webp'],
          false
        )
      )
  ) then
    raise exception 'Existing customer-profile-images bucket configuration mismatch; stop and review manually';
  end if;

  if exists (
    select 1
    from pg_catalog.pg_policies p
    where p.schemaname = 'storage'
      and p.tablename = 'objects'
  ) then
    raise exception 'Existing Storage object policies detected; inspect all policies for overlap and review manually before proceeding';
  end if;
end;
$$;

insert into storage.buckets (
  id, name, public, file_size_limit, allowed_mime_types
) values (
  'customer-profile-images',
  'customer-profile-images',
  false,
  5242880,
  array['image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do nothing;

do $$
begin
  if not exists (
    select 1
    from storage.buckets b
    where b.id = 'customer-profile-images'
      and b.name = 'customer-profile-images'
      and b.public is false
      and b.file_size_limit = 5242880
      and pg_catalog.cardinality(b.allowed_mime_types) = 3
      and b.allowed_mime_types @> array['image/jpeg', 'image/png', 'image/webp']
  ) then
    raise exception 'customer-profile-images bucket failed post-create configuration verification; stop for manual review';
  end if;
end;
$$;

alter table storage.objects enable row level security;

create policy customer_profile_images_read_scoped
  on storage.objects for select to authenticated
  using (
    bucket_id = 'customer-profile-images'
    and pg_catalog.array_length(storage.foldername(name), 1) = 1
    and name ~ '^[A-Za-z0-9][A-Za-z0-9_-]{0,127}/[0-9a-f]{32}\.(jpg|jpeg|png|webp)$'
    and case
      when name ~ '\.jpg$' then metadata ->> 'mimetype' = 'image/jpeg'
      when name ~ '\.jpeg$' then metadata ->> 'mimetype' = 'image/jpeg'
      when name ~ '\.png$' then metadata ->> 'mimetype' = 'image/png'
      when name ~ '\.webp$' then metadata ->> 'mimetype' = 'image/webp'
      else false
    end
    and public.can_access_customer((storage.foldername(name))[1])
  );

create policy customer_profile_images_insert_admin
  on storage.objects for insert to authenticated 
  with check (
    bucket_id = 'customer-profile-images'
    and pg_catalog.array_length(storage.foldername(name), 1) = 1
    and name ~ '^[A-Za-z0-9][A-Za-z0-9_-]{0,127}/[0-9a-f]{32}\.(jpg|jpeg|png|webp)$'
    and case
      when name ~ '\.jpg$' then metadata ->> 'mimetype' = 'image/jpeg'
      when name ~ '\.jpeg$' then metadata ->> 'mimetype' = 'image/jpeg'
      when name ~ '\.png$' then metadata ->> 'mimetype' = 'image/png'
      when name ~ '\.webp$' then metadata ->> 'mimetype' = 'image/webp'
      else false
    end
    and public.can_manage_customer((storage.foldername(name))[1])
  );

create policy customer_profile_images_delete_admin
  on storage.objects for delete to authenticated
  using (
    bucket_id = 'customer-profile-images'
    and pg_catalog.array_length(storage.foldername(name), 1) = 1
    and name ~ '^[A-Za-z0-9][A-Za-z0-9_-]{0,127}/[0-9a-f]{32}\.(jpg|jpeg|png|webp)$'
    and case
      when name ~ '\.jpg$' then metadata ->> 'mimetype' = 'image/jpeg'
      when name ~ '\.jpeg$' then metadata ->> 'mimetype' = 'image/jpeg'
      when name ~ '\.png$' then metadata ->> 'mimetype' = 'image/png'
      when name ~ '\.webp$' then metadata ->> 'mimetype' = 'image/webp'
      else false
    end
    and public.can_manage_customer((storage.foldername(name))[1])
  );

-- No client UPDATE policy is provided. PostgreSQL RLS USING validates the old
-- row and WITH CHECK validates the new row independently; these expressions
-- cannot reliably compare OLD.name with NEW.name. Consequently even Mother
-- Admin cannot move/rename an existing object through the client API.
-- Replacing an image should use a newly generated path in the same customer
-- folder (INSERT), then separately delete the old path. If an atomic in-place
-- same-folder update is required, use a reviewed trusted server-side operation
-- that compares the old/new folder IDs and validates both paths.
--
-- The read helper permits customers to read only their own active image.
-- Customers cannot upload, replace, move, or delete images.
--
-- Rerun procedure: inspect storage.buckets and pg_policies first. This draft
-- stops if any Storage object policy already exists; do not drop or replace
-- policies automatically. Inspect all existing policies (including policies
-- for other buckets), then prepare a separately reviewed change if the
-- preflight needs to be adapted for the target project.
--
-- `metadata ->> 'mimetype'` must be verified against the target Supabase
-- Storage implementation; the metadata schema/key is not assumed here.
-- MIME metadata and declared Content-Type are not byte-level image validation.
-- Validate actual file contents/size in a trusted upload/migration path.
-- Keep profile_picture_path synchronized with the object lifecycle: set it to
-- the successfully uploaded path, retain the previous reference until the
-- replacement is committed, and clear it before deleting an object still
-- referenced by a profile. Static asset paths and data URLs are not valid
-- database paths; decide them per record during migration.
