import { readFileSync, readdirSync } from 'node:fs'

// Share only the reconstructed schema. Never provision the stock Director.
const dir = new URL('../migrations/', import.meta.url)
export const migrations = readdirSync(dir).filter(name => /^\d{14}_.+\.sql$/.test(name)).sort()

export function schemaSQL(name) {
  let sql = readFileSync(new URL(name, dir), 'utf8')
  if (name.endsWith('_base_schema.sql')) {
    const start = sql.indexOf('-- Insert default Director account')
    const end = sql.indexOf('-- REALTIME CONFIGURATION', start)
    if (start < 0 || end <= start) throw Error('Check the default account block')
    sql = sql.slice(0, start) + sql.slice(end)
  }
  if (/insert\s+into\s+(?:public\.)?"Users"/i.test(sql)) throw Error('Unexpected account creation in ' + name)
  return '-- ' + name + '\n' + sql
}

// Minimal hosted interfaces for disposable local databases only.
export const localInterfaces = `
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
  `
