-- Request headers and staff identity are constant for this statement.
alter policy own_submissions on taskflow_private.submissions
  using (
    session_digest=(select sha256(convert_to(nullif(current_setting('request.headers',true),'')::jsonb->>'x-taskflow-session','UTF8')))
    and (select taskflow_private.staff_actor()) is not null
  )
  with check (
    session_digest=(select sha256(convert_to(nullif(current_setting('request.headers',true),'')::jsonb->>'x-taskflow-session','UTF8')))
    and (select taskflow_private.staff_actor()) is not null
  );
