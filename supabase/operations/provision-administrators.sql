-- Idempotent. A region is locked until the designated operator delivers a private code.
do $$
begin
  if exists(select from taskflow_private.regional_admins a join public."Users" u
    on lower(replace(u."ID",' ',''))=lower(a.staff) where u."ID"<>a.staff or u."Region" is distinct from a.region
      or u."Role" is distinct from 'Administrator') then raise exception 'Reserved staff ID collision.'; end if;
  insert into public."Users" ("ID","Region","Name","Role","AccountStatus","Designation","Office")
    select staff,region,region||' Administrator','Administrator','Deactivated','Regional Administrator','Regional Office'
      from taskflow_private.regional_admins on conflict("ID") do nothing;
  if (select count(*) from public."Users" where "Role"='Administrator')<>10 then raise exception 'Check regional accounts.'; end if;
end $$;
