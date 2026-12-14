// Run from taskflow-app. This creates its OWN local, socket-only PostgreSQL
// cluster. Never use staff credentials, backups, a hosted URL or a push sender.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { createRequire } from 'node:module'
import { localInterfaces, migrations, schemaSQL } from '../../supabase/tests/reconstruction.mjs'

const { Client } = createRequire(resolve('.cache/concurrency/qa.cjs'))('pg')
const bin = process.env.TASKFLOW_PG_BIN || ''
const data = mkdtempSync(join(tmpdir(), 'tf-'))
const run = (name, ...args) => execFileSync(join(bin, name), ['-D', data, ...args], { stdio: 'pipe' })
const clients = []
async function connection() {
  const db = new Client({host:data, user:'postgres', database:'postgres', port:55440, ssl:false, statement_timeout:15000})
  await db.connect()
  clients.push(db)
  return db
}
async function burst(label, staff, action) {
  const times = []
  const results = await Promise.allSettled(staff.map(async (client, i) => {
    const start = performance.now()
    const result = await action(client, i)
    times.push(performance.now() - start)
    return result
  }))
  times.sort((a,b) => a-b)
  const errors = results.filter(r=>r.status==='rejected')
  console.log(label, { ok:times.length, errors:errors.length, p95_ms:Math.ceil(times[Math.ceil(times.length*.95)-1]), max_ms:Math.ceil(times.at(-1)) })
  if (errors.length) throw errors[0].reason
  return results.map(r=>r.value)
}
let started = false
try {
  run('initdb','-U','postgres','-A','trust','-E','UTF8','--locale=C')
  run('pg_ctl','-l',join(data,'log'),'-o',`-k ${data} -p 55440 -c listen_addresses='' -c wal_level=logical -c max_connections=60`,'start')
  started = true
  const admin = await connection()
  await admin.query(localInterfaces)
  const cutoff = migrations.indexOf('20261213133201_taskflow_android.sql')
  const baseline = process.argv.includes('--baseline')
  for (const [i, name] of migrations.entries()) {
    if (baseline && name > '20261214025248_delete_own_feedback.sql') break
    const sql = i < cutoff ? schemaSQL(name) : readFileSync(new URL('../../supabase/migrations/'+name, import.meta.url),'utf8')
    await admin.query(sql.replace(/^create extension if not exists pg_(cron|net).*;$/gm,''))
  }
  await admin.query(`
    with fixture as materialized (select extensions.crypt('ExampleOnly9',extensions.gen_salt('bf',10)) as hash)
    insert into public."Users"("ID","Name","Role","Region","Unit","ProfilePic","Password")
      select 'u'||n,'Staff '||n,case n when 1 then 'Director' when 2 then 'Records' when 3 then 'Unit Head' else 'Employee' end,
        'Region XIII',case when n%2=0 then 'South' else 'North' end, repeat('p',4000),fixture.hash
      from generate_series(1,50) n,fixture;
    insert into taskflow_private.sessions(staff,digest)
      select 'u'||n,sha256(convert_to('test-'||n,'UTF8')) from generate_series(1,50) n;
    insert into public."Tasks"("TaskID","EmployeeID","EmployeeName","Title","Instructions","Region")
      select 't'||n,'u'||(4+n%47),'Staff '||(4+n%47),'Report '||n,repeat('x',150),'Region XIII'
      from generate_series(1,1500) n;
    insert into public."TaskHistory"("TaskID","ActorID","Actor","Action")
      select "TaskID",'u1','Staff 1','Dispatched' from public."Tasks";
    insert into public."Comments"("TaskID","SenderID","SenderName","Message")
      select "TaskID",'u1','Staff 1','Review this' from public."Tasks",generate_series(1,2);
    analyze;
  `)
  const staff = await Promise.all(Array.from({length:50},async (_,i)=>{
    const db = await connection()
    await db.query(`set role anon; set request.headers='{"x-taskflow-session":"test-${i+1}"}'`)
    return db
  }))
  await burst('Concurrent manual sign-ins',staff,async (db,i)=>{
    const result = await db.query("select public.taskflow_login($1,'ExampleOnly9',null) ? 'token' as ok",['u'+(i+1)])
    assert.equal(result.rows[0].ok,true)
  })
  const oldRead = async (db,i) => {
    const result = await db.query(`
      select * from public."Tasks" where "Region"='Region XIII' order by "CreatedAt" limit 1000;
      select "ID","Name","Role","Email","Unit","Office","Designation","ProfilePic","Status","AccountStatus","CreatedAt","UpdatedAt","Region" from public."Users" where "Region"='Region XIII' limit 1000;
      select * from public."Comments" order by "ID" limit 1000;
      select * from public."Notifications" where "UserID"='u${i+1}' order by "ID" desc limit 20;
      select * from public."TaskHistory" order by "CreatedAt" limit 1000;
      select public.taskflow_session('test-${i+1}','schedules');`)
    return result.map(q=>q.rowCount)
  }
  const before = await burst('Legacy queries, 50 concurrent users', staff, oldRead)
  console.log('Director visible tasks, comments, history',before[0][0],before[0][2],before[0][4])
  if (baseline) assert.equal(before[0][0],1500,'task population truncated')
  const read = async (db,revision=null) =>
    (await db.query('select public.taskflow_snapshot($1) as result',[revision])).rows[0].result
  const initial = await burst('Full workspace',staff,db=>read(db))
  for (const [i,{data}] of initial.entries()) {
    const tasks = new Set(data.tasks.map(t=>t.TaskID))
    assert.equal(data.users.length,50)
    assert.ok(!data.users.some(u=>'Password' in u))
    assert.equal(data.comments.length,tasks.size*2)
    assert.equal(data.history.length,tasks.size)
    assert.ok(data.comments.every(c=>tasks.has(c.TaskID)))
    assert.ok(data.history.every(h=>tasks.has(h.TaskID)))
    if (i<2) assert.equal(tasks.size,1500)
    else if (i===2) assert.ok(tasks.size>700 && data.tasks.every(t=>Number(t.EmployeeID.slice(1))%2===1))
    else assert.ok(tasks.size>=31 && data.tasks.every(t=>t.EmployeeID==='u'+(i+1)))
  }
  const unchanged = await burst('Unchanged workspace',staff,(db,i)=>read(db,initial[i].revision))
  assert.ok(unchanged.every((r,i)=>!r.data && r.revision===initial[i].revision))
  for (let round = 1; round <= 10; round++) {
    const results = await burst('Repeat '+round,staff,(db,i)=>read(db,initial[i].revision))
    assert.ok(results.every((r,i)=>!r.data && r.revision===initial[i].revision))
  }
  const bytes = responses=>responses.reduce((sum,r)=>sum+Buffer.byteLength(JSON.stringify(r)),0)
  console.log('Workspace bytes for 50 users', {initial:bytes(initial),unchanged:bytes(unchanged)})

  const submit = async (db,action,input,key=null) =>
    (await db.query('select public.taskflow_submit($1,$2,$3) as result',[action,JSON.stringify(input),key])).rows[0].result
  const payload = Array.from({length:47},(_,i)=>({
    TaskID:'d'+(i+4), EmployeeID:'u'+(i+4), Title:'Dispatch', Instructions:'Test',
    FileLink:'', Priority:'Normal', Category:'General', PriorityFlags:[], PurposeCheckboxes:[], ApprovalAction:'',
  }))
  const key = crypto.randomUUID()
  await assert.rejects(submit(staff[3],'dispatch',payload,key),{code:'42501'})
  assert.equal((await admin.query(`select count(*)::int n from public."Tasks" where "TaskID" like 'd%'`)).rows[0].n,0)
  const dispatch = await submit(staff[0],'dispatch',payload,key)
  assert.equal(dispatch.notifications.length,payload.length)
  assert.ok((await submit(staff[0],'dispatch',payload,key)).replayed)
  await assert.rejects(submit(staff[0],'dispatch',payload.slice(0,1),key),/already been used/)
  const accept = (db,id,status='Received')=>submit(db,'status',{taskId:id,status})
  await assert.rejects(accept(staff[4],'d4'),/unavailable/)
  await assert.rejects(accept(staff[3],'d4','Completed'),/unavailable/)
  const updated = await burst('Concurrent writes and reads',staff,(db,i)=>i<3?read(db):accept(db,'d'+(i+1)))
  assert.ok(updated.slice(3).every(r=>r.notifications.length===1))
  const refreshed = await read(staff[3],initial[3].revision)
  assert.equal(refreshed.data.tasks.find(t=>t.TaskID==='d4').Status,'Received')

  // Same employee, independent sessions. Do not let a session lock
  // accidentally serialize this test of the task row's conditional update.
  await admin.query(`insert into taskflow_private.sessions(staff,digest)
    select 'u4',sha256(convert_to('race-'||n,'UTF8')) from generate_series(1,50) n`)
  await Promise.all(staff.map((db,i)=>db.query(`set request.headers='{"x-taskflow-session":"race-${i+1}"}'`)))
  const complete = await burst('Contended Complete',staff,db=>accept(db,'d4','Completed'))
  assert.equal(complete.filter(r=>!r.replayed).length,1)
  await burst('Stale Accept',staff,db=>accept(db,'d4'))
  await Promise.all(staff.map(db=>db.query(`set request.headers='{"x-taskflow-session":"test-4"}'`)))
  const chatKey = crypto.randomUUID()
  const chats = await burst('Identical message retries',staff,db=>submit(db,'chat',{taskId:'d4',message:'hello',preview:'hello'},chatKey))
  assert.equal(chats.filter(r=>!r.replayed).length,1)
  const actual = await admin.query(`select "Status",
    (select count(*)::int from public."TaskHistory" where "TaskID"='d4') history,
    (select count(*)::int from public."Notifications" where "TaskID"='d4') notes,
    (select count(*)::int from public."Comments" where "TaskID"='d4') comments
    from public."Tasks" where "TaskID"='d4'`)
  assert.deepEqual(actual.rows,[{Status:'Completed',history:3,notes:4,comments:1}])
  const notice = {title:'Meeting', body:'Agenda', recipientIds:['u4'],fileLink:''}
  const report = {kind:'Bug', title:'Example',subject:'Test'}
  for (const [db,action,input] of [[staff[0],'feedback',report],[staff[1],'announce',notice]]) {
    const request = crypto.randomUUID()
    if (action==='announce') await db.query(`set request.headers='{"x-taskflow-session":"test-1"}'`)
    await submit(db,action,input,request)
    assert.ok((await submit(db,action,input,request)).replayed)
  }
  assert.equal((await admin.query('select count(*)::int n from public."Announcements"')).rows[0].n,1)
  assert.equal((await admin.query('select count(*)::int n from taskflow_private.suggestions')).rows[0].n,1)
  if (process.argv.includes('--release-offline')) {
    const { exerciseButtons } = await import('./concurrency-browser.mjs')
    await exerciseButtons(staff[3],read,submit)
  }
  console.log('Verified exactly one dispatch, acceptance, completion, chat and their notifications.')

} finally {
  await Promise.allSettled(clients.map(db=>db.end()))
  if (started) run('pg_ctl','-m','fast','stop')
  rmSync(data,{recursive:true,force:true})
}
