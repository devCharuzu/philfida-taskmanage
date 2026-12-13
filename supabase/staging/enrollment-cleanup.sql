-- In staging only, replace the placeholder with the exact ID printed by qa/enrollment.mjs.
-- Refuse to remove accounts with activity outside the enrollment test.
do $$
declare
  fixture constant text := 'QAEN-REPLACE';
begin
  if to_regprocedure('taskflow_private.pilot_actor()') is null or fixture !~ '^QAEN-[a-f0-9]{8}$' then
    raise exception 'Expected an enrollment test on staging';
  end if;
  perform 1 from public."Users" where "ID"=fixture and "Name"='QA Enrollment '||fixture
    and "Role"='Employee' and "Region"='Region XIII' and "Email" is null for update;
  if not found or exists(select from public."Tasks" where "EmployeeID"=fixture)
    or exists(select from public."TaskHistory" where "ActorID"=fixture)
    or exists(select from public."Comments" where "SenderID"=fixture)
    or exists(select from public."AnnouncementRecipients" where "UserID"=fixture)
    or exists(select from public."PresenceSchedules" where "UserID"=fixture)
    or exists(select from taskflow_private.calendar_items where staff=fixture)
    or exists(select from public."Notifications" where "UserID"=fixture and "Message"<>'Your account is active.')
  then raise exception 'Check the fixture and preserve any contributions'; end if;
  delete from public."Notifications" where "UserID"=fixture or
    ("Type"='info' and "Message"='New account pending approval: QA Enrollment '||fixture||' (ID: '||fixture||')');
  delete from public."Users" where "ID"=fixture;
end $$;
