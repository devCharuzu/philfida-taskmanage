// Trusted production operator only. Never expose this script as a web endpoint.
// Give the generated file directly to the verified owner. Only the digest goes to Supabase.
import { execFileSync } from 'node:child_process'
import { createHash, randomBytes } from 'node:crypto'
import { mkdirSync, writeFileSync, renameSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { administratorID } from '../../taskflow-app/src/lib/administrator.js'

const project = 'uyykiioakukzcmjxglyn'
const argument = process.argv[2]?.trim()
const admin = administratorID(argument)
const initial = argument === '--initial'
const replacement = process.argv[3] === '--recover-admin'
if (!initial && !admin && !/^[A-Za-z0-9_-]{1,64}$/.test(argument || '')) {
  throw Error('Specify an exact staff ID or reserved regional username.')
}
if (replacement && !admin) throw Error('Recovery requires a single regional username.')
const directory = join(homedir(), 'Library', 'Application Support', 'TaskFlow Production', 'Access codes')
mkdirSync(directory, { recursive:true, mode:0o700 })
const ids = initial ? [1,4,5,6,7,8,9,10,11,13].map(n=>'R'+n+'dev') : [admin || argument]
const tickets = ids.map(id => {
  const code = randomBytes(16).toString('hex').match(/.{4}/g).join('-')
  const digest = createHash('sha256').update(code).digest('hex')
  return {id,code,digest}
})
const sql = `begin;
do $$ begin
  if not exists(select from supabase_migrations.schema_migrations where version='20261213221156')
    then raise exception 'TaskFlow 1.9 is required'; end if;
  ${tickets.map(({id,digest}) => `
    perform 1 from public."Users" where "ID"='${id}'
      ${administratorID(id) ? `and "Role"='Administrator' ${replacement?'':`and "AccountStatus"='Deactivated' and "Password" is null`}` : `and "Role"<>'Administrator'`}
      for update;
    if not found then raise exception 'Check ID, activation status and reset request.'; end if;
    perform taskflow_private.issue_code('${id}',decode('${digest}','hex'));`).join('\n')}
end $$;
commit;`
const expires = new Date(Date.now()+30*60*1000).toLocaleString('en-PH',{timeZone:'Asia/Manila'})
execFileSync('supabase',['db','query','--linked','--project-ref',project,sql],{stdio:['ignore','ignore','inherit']})
for (const {id,code} of tickets) {
  const file = join(directory, id + '.txt')
  const temp = file + '.' + randomBytes(8).toString('hex')
  const instructions = ['TaskFlow 1.9', 'https://caraga-tms.vercel.app/', 'Account ' + id,
    'Choose Activate account or reset password.', 'One-time code ' + code,
    'Expires ' + expires + ' Manila time or after five incorrect attempts.',
    'Choose a private passphrase of at least 15 characters, then sign in. Delete this file after use.']
  writeFileSync(temp,instructions.join('\n')+'\n',{mode:0o600,flag:'wx'})
  renameSync(temp,file)
}
console.log(tickets.length + ' private handoff file(s) saved in ' + directory)
console.log('Expires ' + expires + ' Manila time')
