-- net does not process uncommitted requests. Leave no jobs or messages behind.
begin;
set local plpgsql.check_asserts=on;
do $$
declare
  req bigint;
  proof_text text;
begin
  assert not has_function_privilege('anon','taskflow_private.wake_sender(boolean)','execute');
  assert not has_function_privilege('authenticated','taskflow_private.wake_sender(boolean)','execute');
  assert not has_table_privilege('anon','taskflow_private.sender_requests','select');
  assert not has_table_privilege('authenticated','taskflow_private.sender_requests','insert');
  assert not has_table_privilege('anon','vault.decrypted_secrets','select');
  assert not has_table_privilege('authenticated','vault.decrypted_secrets','select');
  if not exists(select from taskflow_private.alerts where due<=now()) then
    assert taskflow_private.wake_sender() is null;
  end if;
  req := taskflow_private.wake_sender(true);
  assert req is not null;
  select headers->>'x-taskflow-job' into proof_text from net.http_request_queue where id=req;
  assert length(proof_text)=64;
  delete from taskflow_private.sender_requests
    where proof=sha256(convert_to(proof_text,'UTF8')) and mode='validate';
  assert found;
  assert not exists(select from taskflow_private.sender_requests where proof=sha256(convert_to(proof_text,'UTF8')));
end $$;
rollback;
