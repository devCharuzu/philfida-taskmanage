import test from 'node:test'
import assert from 'node:assert/strict'
import { inboxRoute, taskDestination } from '../src/lib/alertRoute.js'

const session = { ID: 'emp', Role: 'Employee', Region: 'XIII', Unit: 'A' }
const task = { TaskID: 'right', EmployeeID: session.ID, Region: session.Region, Archived: 'FALSE' }
const data = { tasks: [{ ...task, TaskID: 'other' }, task], users: [session] }
const note = { UserID: session.ID, TaskID: task.TaskID, Type: 'task', ID: 123 }

test('task notifications select the exact assignment, tab and unit dispatch source', () => {
  for (const Role of ['Employee', 'Unit Head', 'Director', 'Administrator', 'Records']) {
    const tab = ['Employee', 'Unit Head'].includes(Role) ? 'my-tasks' : 'monitor'
    assert.deepEqual(taskDestination(task, {...session, Role}, data), { taskId:'right', tab })
  }
  const head = {...session, ID:'head', Role:'Unit Head'}
  const users = [session, head, {ID:'d',Role:'Director'}, {ID:'r',Role:'Records'}]
  for (const [ActorID, source] of [['d','director'], ['r','records'], ['head','mine'], ['legacy','other']]) {
    const history = [{TaskID:task.TaskID, Action:'Dispatched', ActorID}]
    assert.deepEqual(taskDestination(task,head,{users,history}), {taskId:'right',tab:'monitor',source})
  }
})

test('read and unread alerts open the referenced assignment or its chat', () => {
  for (const Type of ['task', 'chat']) {
    for (const IsRead of ['TRUE', 'FALSE']) {
      assert.deepEqual(inboxRoute({ ...note, Type, IsRead }, session, data), { taskId: 'right', kind: Type, id: 123 })
    }
  }
  assert.equal(inboxRoute({ ...note, UserID: 'dir' }, { ...session, ID: 'dir', Role: 'Director' }, data).taskId, 'right')
})

test('a stale notification cannot grant access to a task', () => {
  for (const patch of [{ UserID: 'other' }, { Type: 'info' }, { TaskID: 'deleted' }, { TaskID: null }]) {
    assert.equal(inboxRoute({ ...note, ...patch }, session, data), null)
  }
  for (const patch of [{ Region: 'I' }, { EmployeeID: 'someone-else' }, { Archived: 'TRUE' }]) {
    assert.equal(inboxRoute(note, session, { ...data, tasks: [{ ...task, ...patch }] }), null)
  }
})

test('browser alerts focus an open tab or pass only the notification ID to a new tab', async () => {
  const { readFile } = await import('node:fs/promises')
  const { runInNewContext } = await import('node:vm')
  const handlers = {}
  const calls = []
  const tabs = []
  const self = {
    location: { origin: 'https://staging.example' },
    addEventListener: (type, listener) => { handlers[type] = listener },
    clients: { matchAll: async () => tabs, openWindow: url => calls.push(url) },
  }
  runInNewContext(await readFile(new URL('../public/sw.js', import.meta.url), 'utf8'), { self, URL })
  const click = url => new Promise(resolve => handlers.notificationclick({
    notification: { data: { url }, close() {} }, waitUntil: resolve,
  }))
  await click('/?notification=123')
  await click('https://other.example/untrusted')
  assert.deepEqual(calls, ['/?notification=123', '/'])
  tabs.push({
    url: 'https://staging.example/dashboard',
    postMessage: message => calls.push([message.type, message.id]),
    focus: () => calls.push('focus'),
  })
  await click('/?notification=456')
  assert.deepEqual(calls.slice(2), [['taskflow-open-notification', '456'], 'focus'])
})
