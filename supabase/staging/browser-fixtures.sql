-- psql only. Use a fresh prefix and password per run. This script requires
-- the pilot schema. The four accounts are confined to staging Region XIII.
\set ON_ERROR_STOP on
\getenv prefix TASKFLOW_QA_PREFIX
\getenv secret TASKFLOW_QA_PASSWORD
begin;
do $$
begin
  if to_regprocedure('taskflow_private.pilot_actor()') is null
    or exists (select from public."Users" where "Name" in
      ('QA Test Director','QA Test Records','QA Test Head','QA Test Employee') and "AccountStatus"='Active') then
    raise exception 'Expected an isolated pilot without active QA fixtures';
  end if;
end $$;
create temporary table fixtures (
 prefix text check (prefix ~ '^WQ[A-Z0-9]{5}$'),
 secret text check (length(secret) >= 16)
) on commit drop;
insert into fixtures values (:'prefix', :'secret');
insert into public."Users" ("ID","Name","Role","Unit","Region","AccountStatus","Password")
select prefix||'-'||suffix, 'QA Test '||label, staff_role, unit, 'Region XIII', 'Active', secret
from fixtures cross join (values
  ('D','Director','Director','Regional Office'), ('R','Records','Records','Regional Office'),
  ('H','Head','Unit Head','Planning Unit'), ('E','Employee','Employee','Planning Unit')
) roles(suffix,label,staff_role,unit);
commit;
