import test from 'node:test'
import assert from 'node:assert/strict'
import { unitAssignments } from '../src/lib/unitAssignments.js'

test('unit monitor includes every assignment once and limits edit controls to own dispatches', () => {
  const session = { ID: 'head', Name: 'Head' }
  const users = [
    { ID: 'rec', Role: 'Records', Name: 'Records Clerk' },
    { ID: 'dir', Role: 'Director', Name: 'Director' },
    { ID: 'head', Role: 'Unit Head', Name: 'Head' },
    { ID: 'other', Role: 'Unit Head', Name: 'Head' },
  ]
  const tasks = ['rec','dir','head','other','legacy','unknown'].map(TaskID => ({ TaskID }))
  const history = users.map(u => ({ TaskID: u.ID, Action: 'Dispatched', ActorID: u.ID, Actor: u.Name }))
  history.push({ TaskID: 'legacy', Action: 'Dispatched', Actor: 'Records Clerk' })
  const groups = unitAssignments(tasks, { users, history }, session)
  assert.deepEqual(groups.director, [tasks[1]])
  assert.deepEqual(groups.records, [tasks[0], tasks[4]])
  assert.deepEqual(groups.mine, [tasks[2]])
  assert.deepEqual(groups.other, [tasks[3], tasks[5]])
})
