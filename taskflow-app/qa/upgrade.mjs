// Local only. Never connect to a hosted database or load a backup.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { PGlite } from '@electric-sql/pglite'
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto'
import { migrations, schemaSQL } from '../../supabase/tests/reconstruction.mjs'

const sql = path => readFileSync(new URL('../../supabase/' + path, import.meta.url), 'utf8')
const cutoff = migrations.indexOf('20261213133201_taskflow_android.sql')
assert.equal(cutoff, 19)
const db = new PGlite({ extensions: { pgcrypto } })
const inventory = async () => (await db.query(sql('tests/release-compatibility.sql'))).rows
const legacy = async () => (await db.query(`
  select u."ID",u."Role",t."TaskID",t."FileLink",c."Message",u.login_error
  from public.login_user('local-e','ExampleFixture9','Region XIII') u
  join public."Tasks" t on t."EmployeeID"=u."ID"
  join public."Comments" c on c."TaskID"=t."TaskID"`)).rows
async function upgrade() {
  for (const name of migrations.slice(cutoff)) {
    const script = sql('migrations/' + name)
    // PGlite has no hosted pg_net/cron. Keep the production sender dormant.
    await db.exec(name.endsWith('_taskflow_sender.sql')
      ? script.replace(/^create extension if not exists pg_(cron|net).*;$/gm,'') : script)
  }
}
try {
  // Only the Supabase interfaces referenced by the reconstruction are stubbed.
  await db.exec(`
    create role anon; create role authenticated; create role service_role bypassrls;
    create schema auth; create schema storage; create schema extensions;
    create extension pgcrypto with schema extensions;
    create publication supabase_realtime;
    grant usage on schema auth, storage to anon, authenticated, service_role;
    alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
    alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
    create table auth.users(id uuid primary key, email text, deleted_at timestamptz, banned_until timestamptz, email_confirmed_at timestamptz);
    create table auth.sessions(id uuid primary key, user_id uuid, not_after timestamptz);
    create table auth.identities(user_id uuid, provider text, provider_id text, identity_data jsonb);
    create function auth.jwt() returns jsonb language sql stable as $$ select nullif(current_setting('request.jwt.claims',true),'')::jsonb $$;
    create function auth.uid() returns uuid language sql stable as $$ select (auth.jwt()->>'sub')::uuid $$;
    create function auth.role() returns text language sql stable as $$ select auth.jwt()->>'role' $$;
    create table storage.buckets(id text primary key, name text, public boolean);
    create table storage.objects(bucket_id text, name text);
    alter table storage.objects enable row level security;
  `)
  for (const name of migrations.slice(0, cutoff)) await db.exec(schemaSQL(name))
  await db.exec(`
    insert into public."Users"("ID","Name","Email","Role","Password","Region") values
      ('local-e','Example','employee@example.invalid','Employee','ExampleFixture9','Region XIII'),
      ('local-d','Supervisor',null,'Director','DirectorFixture9','Region XIII');
    insert into public."Tasks"("TaskID","EmployeeID","EmployeeName","Title","Instructions","Region","FileLink")
      values ('local-t','local-e','Example','Test','Test','Region XIII','uploads/example.pdf');
    insert into public."Comments"("TaskID","SenderName","SenderID","Message")
      values ('local-t','Supervisor','local-d','Shared thread');
  `)
  const before = await inventory()
  const existing = await legacy()
  assert.equal(existing.length, 1)
  assert.equal(existing[0].login_error, null)

  await db.exec('begin')
  await upgrade()
  const after = await inventory()
  assert.deepEqual(after.filter(r => !r.present), [])
  assert.deepEqual(await legacy(), existing)
  await db.exec(`
    set local role anon;
    do $$
    declare
      phone text := public.taskflow_login('local-e','ExampleFixture9','Region XIII')->>'token';
      web text := public.taskflow_login('local-e','ExampleFixture9','Region XIII')->>'token';
      signup jsonb;
    begin
      assert phone is not null and web is not null and web<>phone;
      assert public.taskflow_session(phone,'profile')->>'ID'='local-e';
      assert public.taskflow_session(web,'profile')->>'ID'='local-e';
      signup := public.taskflow_register('local-new','Example new',null,'Region XIII','ExampleFixture8');
      assert signup->>'error'='pending' and signup->>'receipt' is not null;
      assert public.taskflow_approved(signup->>'receipt') is false;
      perform public.taskflow_session(public.taskflow_login('local-d','DirectorFixture9',null)->>'token',
        'account-status','{"userId":"local-new","confirm":"DirectorFixture9","status":"Active"}');
      assert public.taskflow_approved(signup->>'receipt') is true;
      assert public.taskflow_login('local-new','ExampleFixture8','Region XIII')->>'token' is not null;
      assert (select "ID" from public.login_user('local-new','ExampleFixture8','Region XIII'))='local-new';
    end $$;
    reset role;
    rollback;
  `)
  assert.deepEqual(await inventory(), before)
  assert.deepEqual(await legacy(), existing)
  assert.equal((await db.query('select count(*)::int n from public."Users"')).rows[0].n, 2)
  console.log('Upgrade and pre-commit rollback passed. Preserved legacy sign-in, staff IDs, task, file path and chat.')
  await db.exec(`begin; insert into public."Users"("ID","Name","Email","Role")
    values ('local-collision','Collision',' EMPLOYEE@example.invalid ','Employee')`)
  await assert.rejects(upgrade(), { code: '23505', constraint: 'taskflow_staff_email' })
  await db.exec('rollback')
  assert.deepEqual(await legacy(), existing)
  console.log('Ambiguous email blocked the upgrade. Legacy login still works after rollback.')
  await db.exec('begin')
  await upgrade()
  await db.exec('commit')
  await db.exec(sql('tests/android.sql'))
  await db.exec(sql('tests/web-push.sql'))
  await db.exec(sql('staging/verify-roles.sql'))
  await db.exec(sql('staging/verify-workspace.sql').replaceAll('pilot/', 'staff/').replaceAll('pilot_file_visible','file_visible'))
  await db.exec(sql('staging/verify-enrollment.sql').replace('pilot_actor()', 'staff_actor()'))
  await db.exec(sql('tests/workspace.sql'))
  await db.exec('begin')
  for (let i=0; i<2; i++) await db.exec(sql('operations/provision-administrators.sql'))
  await db.exec(sql('tests/administrator.sql'))
  await db.exec('begin')
  await db.exec(sql('operations/provision-administrators.sql'))
  await db.exec(sql('tests/suggestions.sql'))
  assert.deepEqual(await legacy(), existing)
  console.log(`Reapplied upgrade. ${after.length} compatibility checks and eight SQL suites passed on synthetic records.`)
} catch (error) {
  console.error(error.message, error.where || '', error.code || '',error.position || '',error.detail || '')
  process.exitCode = 1
} finally {
  await db.close()
}
