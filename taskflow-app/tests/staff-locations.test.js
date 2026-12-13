import test from 'node:test'
import assert from 'node:assert/strict'
import { staffLocations, OFFICES, UNITS } from '../src/lib/staffLocations.js'

test('Records office and unit assignments round-trip without extending the other roles', () => {
  for (const role of ['Employee', 'Unit Head']) assert.deepEqual(staffLocations(role).options, UNITS)
  assert.deepEqual(staffLocations('Director').options, OFFICES)
  for (const current of ['Regional Office', 'Planning Unit']) {
    const { options } = staffLocations('Records', current)
    assert.ok(options.includes(current))
    assert.deepEqual(options, [...OFFICES, ...UNITS])
  }
  assert.ok(staffLocations('Employee', 'Former unit').options.includes('Former unit'))
  assert.ok(!staffLocations('Employee').options.includes('Former unit'))
})
