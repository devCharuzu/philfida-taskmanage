-- Staff sessions, including Google-backed sessions, are verified by the same
-- workspace function used for account access. Never accept a sender or region.
create table taskflow_private.suggestions (
  id uuid primary key default gen_random_uuid(),
  region text not null references taskflow_private.regional_admins(region),
  author text references public."Users"("ID") on delete set null,
  author_name text not null,
  kind text not null check (kind in ('Suggestion','Bug')),
  title text not null check (length(title) between 1 and 150),
  subject text not null check (length(subject) between 1 and 5000),
  status text not null default 'Open' check (status in ('Open','In review','Resolved')),
  created_at timestamptz not null default now(),
  attachments smallint not null check (attachments between 0 and 5)
);
create index suggestions_inbox on taskflow_private.suggestions(region,created_at desc,id);
create index suggestions_sent on taskflow_private.suggestions(author,created_at desc,id);
create table taskflow_private.suggestion_images (
  report uuid references taskflow_private.suggestions on delete cascade,
  position smallint check (position between 1 and 5),
  image bytea not null check (octet_length(image) between 5 and 5242880),
  primary key (report,position)
);
alter table taskflow_private.suggestions enable row level security;
alter table taskflow_private.suggestion_images enable row level security;
revoke all on taskflow_private.suggestions,taskflow_private.suggestion_images from public,anon,authenticated;

create function taskflow_private.feedback(p_token text, op text, args jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  actor jsonb := taskflow_private.workspace_action(p_token,'profile','{}');
  staff text := actor->>'ID';
  area text := actor->>'Region';
  admin boolean := actor->>'Role'='Administrator';
  attachments jsonb := coalesce(args->'screenshots','[]'::jsonb);
  report_id uuid;
  encoded text;
  content bytea;
  idx integer := 0;
  result jsonb;
begin
  if staff is null or area is null or admin is null then
    raise exception 'Sign in again.' using errcode='28000';
  end if;
  if op='send' and actor->>'Role' in ('Director','Records','Unit Head','Employee') then
    if jsonb_typeof(attachments)<>'array' or jsonb_array_length(attachments)>5 then
      raise exception 'Choose up to five screenshots.';
    end if;
    if coalesce(args->>'kind','') not in ('Suggestion','Bug')
      or length(btrim(coalesce(args->>'title',''),E' \t\n\r')) not between 1 and 150
      or length(btrim(coalesce(args->>'subject',''),E' \t\n\r')) not between 1 and 5000 then
      raise exception 'Check the type, title and subject.';
    end if;
    insert into taskflow_private.suggestions(region,author,author_name,kind,title,subject,attachments)
      values(area,staff,actor->>'Name',args->>'kind',btrim(args->>'title'),btrim(args->>'subject'),
        jsonb_array_length(attachments)) returning id into report_id;
    for encoded in select jsonb_array_elements_text(attachments) loop
      if encoded is null or length(encoded)>6990508 then raise exception 'Invalid screenshot.'; end if;
      content := decode(encoded,'base64');
      if octet_length(content) not between 5 and 5242880
        or substr(content,1,3)<>decode('ffd8ff','hex')
        or substr(content,octet_length(content)-1,2)<>decode('ffd9','hex') then
        raise exception 'Invalid screenshot.';
      end if;
      idx := idx+1;
      insert into taskflow_private.suggestion_images(report,position,image) values(report_id,idx,content);
    end loop;
    return jsonb_build_object('id',report_id);
  elsif op='list' then
    select coalesce(jsonb_agg(to_jsonb(entry) order by entry.created_at desc,entry.id),'[]'::jsonb)
      into result from (
        select s.id,s.kind,s.title,s.subject,s.author_name,s.author,s.status,s.created_at,s.attachments
        from taskflow_private.suggestions s
        where s.region=area and (admin or s.author=staff)
        order by s.created_at desc,s.id limit 25 offset greatest(0,(args->>'offset')::integer)
      ) entry;
    return result;
  elsif op='image' then
    select to_jsonb(replace(encode(i.image,'base64'),E'\n','')) into result
    from taskflow_private.suggestion_images i join taskflow_private.suggestions s on s.id=i.report
    where s.id=(args->>'id')::uuid and i.position=(args->>'position')::integer
      and s.region=area and (admin or s.author=staff);
    if found then return result; end if;
  elsif op='count' and admin then
    return (select to_jsonb(count(*)) from taskflow_private.suggestions where region=area and status='Open');
  elsif op='status' and admin and args->>'status' in ('Open','In review','Resolved') then
    update taskflow_private.suggestions set status=args->>'status'
      where id=(args->>'id')::uuid and region=area;
    if found then return 'true'::jsonb; end if;
  end if;
  raise exception 'Report unavailable.' using errcode='42501';
end $$;

create function public.taskflow_feedback(p_token text,p_action text,p_input jsonb default '{}')
returns jsonb language sql security invoker set search_path='' as $$
  select taskflow_private.feedback(p_token,p_action,p_input)
$$;
revoke all on function taskflow_private.feedback, public.taskflow_feedback from public,anon,authenticated;
grant execute on function taskflow_private.feedback, public.taskflow_feedback to anon,authenticated;
