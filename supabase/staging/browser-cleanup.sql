-- psql only. Use the same two environment variables used for setup.
-- Abort if any assignment contains a contribution from outside the test.
\set ON_ERROR_STOP on
\getenv prefix TASKFLOW_QA_PREFIX
\getenv secret TASKFLOW_QA_PASSWORD
begin;
create temporary table fixtures on commit drop as
select "ID" from public."Users" where :'prefix' ~ '^WQ[A-Z0-9]{5}$'
  and "ID" in (:'prefix'||'-D', :'prefix'||'-H', :'prefix'||'-E', :'prefix'||'-R')
  and "Password"=:'secret' and "Name" like 'QA Test %' and "Region"='Region XIII';
create temporary table assignments on commit drop as
select "TaskID" from public."Tasks" where "EmployeeID" in (select * from fixtures);
do $$
begin
  if to_regprocedure('taskflow_private.pilot_actor()') is null or (select count(*) from fixtures)<>4
    or exists (select from public."Comments" where "TaskID" in (select * from assignments)
      and coalesce("SenderID",'') not in (select * from fixtures))
    or exists (select from public."TaskHistory" where "TaskID" in (select * from assignments)
      and coalesce("ActorID",'') not in (select * from fixtures))
    or exists (select from public."Announcements" a join public."AnnouncementRecipients" r on r."AnnouncementID"=a."ID"
      where a."SenderID" in (select * from fixtures) and r."UserID" not in (select * from fixtures)) then
    raise exception 'Check the pilot, fixture identities and contributions before cleanup';
  end if;
end $$;
delete from public."Notifications" where "UserID" in (select * from fixtures);
delete from public."Tasks" where "TaskID" in (select * from assignments);
delete from public."Users" where "ID" in (select * from fixtures);
commit;
