-- The legacy Storage policies are permissive. Keep the restrictive pilot guard,
-- including for all existing buckets except taskflow-files, which we scope below.
-- Run with caller privileges so Tasks and Comments obey their existing RLS rules.
create function taskflow_private.pilot_file_visible(object_name text)
returns boolean language sql stable security invoker set search_path = '' as $$
  select case
    when taskflow_private.pilot_actor() is null then false
    when split_part(object_name,'/',2) = (taskflow_private.pilot_actor()->>'id') then true
    else exists (
      select from public."Tasks" t where object_name = any(string_to_array(t."FileLink",'|'))
    ) or exists (
      select from public."Comments" c
      where c."SenderID" = split_part(object_name,'/',2)
        and object_name = any(string_to_array(
          case when pg_input_is_valid(c."Message",'jsonb') then c."Message"::jsonb->>'files' end, '|'))
    )
  end
$$;
revoke all on function taskflow_private.pilot_file_visible(text) from public, anon, authenticated;
grant execute on function taskflow_private.pilot_file_visible(text) to anon, authenticated;

-- Only the uploader can create objects in their folder. Recipients gain read
-- access once a visible task or chat references the exact path. No overwrites.
create policy "Pilot attachment access" on storage.objects as restrictive for all to anon, authenticated
  using (bucket_id <> 'taskflow-files' or
    (name like 'pilot/%' and taskflow_private.pilot_file_visible(name)))
  with check (bucket_id <> 'taskflow-files' or
    (name ~ '^pilot/[A-Za-z0-9_-]+/[a-f0-9-]{36}/[A-Za-z0-9_.-]+$'
      and split_part(name,'/',2)=(select taskflow_private.pilot_actor()->>'id')));

create policy "Pilot files are immutable" on storage.objects as restrictive for update to anon,authenticated
  using (bucket_id <> 'taskflow-files') with check (bucket_id <> 'taskflow-files');
create policy "Pilot uploaders manage their files" on storage.objects as restrictive for delete to anon,authenticated
  using (bucket_id <> 'taskflow-files' or
    (name like 'pilot/%' and split_part(name,'/',2)=(select taskflow_private.pilot_actor()->>'id')));
drop policy "No attachments during pilot" on storage.objects;
