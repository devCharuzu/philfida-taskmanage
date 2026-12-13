import test from 'node:test'
import assert from 'node:assert/strict'
import { administratorID } from '../src/lib/administrator.js'
import { getDispatchRecipients } from '../src/lib/dispatch.js'
import { inboxRoute } from '../src/lib/alertRoute.js'

test('reserved aliases only resolve in configured regions and never rewrite other IDs', () => {
  for (const region of [1,4,5,6,7,8,9,10,11,13]) {
    const expected = 'R' + region + 'dev'
    for (const input of [expected, ' r' + region + ' DEV ']) assert.equal(administratorID(input), expected)
  }
  for (const value of ['R3dev','R12 dev','R01dev','R4-dev','staff','R 1 dev',null]) assert.equal(administratorID(value), null)
})

test('administrators see their regional chat but never enter dispatch recipient groups', () => {
  const session = { ID:'R4dev',Role:'Administrator',Region:'Region IV',AccountStatus:'Active' }
  const user = { ...session, ID:'employee',Role:'Employee' }
  assert.deepEqual(getDispatchRecipients([session,user],[session.ID,user.ID]).recipients,[user])
  const task = { TaskID:'work',EmployeeID:user.ID,Region:session.Region }
  const note = { ID:7,UserID:session.ID,TaskID:'work',Type:'chat' }
  const data = { tasks:[task],users:[user] }
  assert.equal(inboxRoute(note,session,data).taskId,'work')
  assert.equal(inboxRoute(note,{...session,Region:'Region VI'},data),null)
})
