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
