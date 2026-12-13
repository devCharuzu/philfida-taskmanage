-- Staging only. The unchanged signature keeps existing clients compatible.
-- Ignore the display name supplied by the caller. Resolve the reader through
-- the same session header and regional policies as the rest of the chat.
create or replace function public.mark_chat_read(p_task_id text, p_session_name text)
returns void language sql security invoker set search_path = '' as $$
  with reader as (
    select "ID", btrim("Name") as name from public."Users"
    where "ID" = (select taskflow_private.pilot_actor()->>'id')
  )
  update public."Comments" c
     set "HiddenBy" = concat_ws(',',nullif(c."HiddenBy",''),r.name)
    from reader r
   where c."TaskID"=p_task_id and r.name <> ''
     and case when c."SenderID" is not null then c."SenderID"<>r."ID"
              else c."SenderName" is distinct from r.name end
     and not exists (
       select from unnest(string_to_array(coalesce(c."HiddenBy",''),',')) as seen(name)
       where btrim(seen.name)=r.name
     )
$$;
revoke execute on function public.mark_chat_read(text,text) from public,authenticated;
grant execute on function public.mark_chat_read(text,text) to anon;
notify pgrst, 'reload schema';
