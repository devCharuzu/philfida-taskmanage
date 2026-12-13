// Print one atomic baseline for a brand-new, isolated Android test project.
// The older schema includes a fixed director account. Never provision that login.
import { readFileSync } from 'node:fs'
import { migrations, schemaSQL } from '../tests/reconstruction.mjs'
const files = migrations.filter(name => name <= '20261213133201_taskflow_android.sql')
if (files.length !== 20 || files.at(-1) !== '20261213133201_taskflow_android.sql') throw Error('Check the baseline migration list')
const sources = files.map(schemaSQL)
const pilot = readFileSync(new URL('./20261213154254_staging_android_pilot.sql', import.meta.url), 'utf8')
console.log(`do $$
begin
  if exists (select from pg_tables where schemaname in ('public','taskflow_private'))
     or exists (select from auth.users) or exists (select from storage.buckets) then
    raise exception 'Expected an empty staging project';
  end if;
end $$;`)
const attachments = readFileSync(new URL('./20261213163627_pilot_task_attachments.sql', import.meta.url), 'utf8')
const workspace = readFileSync(new URL('./20261213165358_pilot_workspace.sql', import.meta.url), 'utf8')
const chat = readFileSync(new URL('./20261213171643_pilot_chat_controls.sql', import.meta.url), 'utf8')
const receipts = readFileSync(new URL('./20261213173106_pilot_chat_receipts.sql', import.meta.url), 'utf8')
const phone = readFileSync(new URL('./20261213175800_pilot_phone_status.sql', import.meta.url), 'utf8')
console.log([...sources, pilot, attachments, workspace, chat, receipts, phone].join('\n\n'))
