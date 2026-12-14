import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import { createServer } from 'vite'

globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} }
const server = await createServer({
  configFile: false, cacheDir: '.cache/concurrency-vite', optimizeDeps: { noDiscovery: true, include: [] },
  server: { middlewareMode: true }, appType: 'custom', logLevel: 'silent',
  plugins: [{
    name: 'delayed-backend', enforce: 'pre',
    resolveId(source) { if (source === './supabase') return '\0delayed' },
    load(id) { if (id === '\0delayed') return 'export const supabase = globalThis.backend' },
  }],
})
after(async () => {
  await server.close()
  delete globalThis.backend
  delete globalThis.localStorage
})
const backend = globalThis.backend = {}
const api = await server.ssrLoadModule('/src/lib/api.js')
const { useStore } = await server.ssrLoadModule('/src/store/useStore.js')
useStore.getState().setSession({ ID: 'fixture', Name: 'Fixture', Role: 'Employee', Region: 'Region I' })

const { storeAccess } = await server.ssrLoadModule('/src/lib/access.js')
await storeAccess({ token: 'fixture', revoke: 'revocation' })

test('a burst of Accept calls submits one transition and recovers from a failed request', async () => {
  let writes = 0
  backend.rpc = async (name, args) => {
    assert.equal(name, 'taskflow_submit')
    assert.equal(args.p_action, 'status')
    assert.deepEqual(args.p_input, { taskId: 't1', status: 'Received' })
    writes++
    return writes === 1 ? { error: Error('Connection lost') } : { data: { notifications: [] } }
  }
  const burst = () => Promise.all(Array.from({ length: 20 }, () => api.setTaskStatus('t1', 'Received', 'Fixture', 'fixture')))
  await assert.rejects(burst(), /Connection lost/)
  assert.equal(writes, 1)
  await burst()
  assert.equal(writes, 2)
})

test('50 recipients use one transaction and a lost reply reuses the exact IDs and upload', async () => {
  const calls = []
  let uploads = 0
  backend.storage = { from: () => ({ upload: async () => { uploads++; return {} } }) }
  backend.rpc = async (name, args) => {
    assert.equal(name, 'taskflow_submit')
    assert.equal(args.p_action, 'dispatch')
    calls.push(args)
    if (calls.length === 1) return { error: Error('Connection lost') }
    return { data: { replayed: true } }
  }
  const recipients = Array.from({ length: 50 }, (_, i) => ({ empId: String(i), empName: 'Staff ' + i }))
  const draft = { retry: {}, recipients, title: 'Report', instructions: 'Prepare report',
    files: [new File(['hello'], 'test.txt')], deadline: '2027-02-19T16:30' }
  const dispatch = () => api.createTasks({ ...draft })
  await assert.rejects(Promise.all(Array.from({length:20},dispatch)), /Connection lost/)
  assert.equal(calls.length, 1)
  const ids = await dispatch()
  assert.equal(new Set(ids).size, 50)
  assert.equal(uploads, 1)
  assert.equal(calls.length, 2)
  assert.deepEqual(calls[0], calls[1])
  assert.equal(new Date(calls[0].p_input[0].Deadline).toISOString(), '2027-02-19T08:30:00.000Z')
  await dispatch()
  assert.notEqual(calls[2].p_request, calls[1].p_request)
})

test('chat retries share a request ID until the text changes', async () => {
  const ids = []
  backend.rpc = async (_,args) => {
    ids.push(args.p_request)
    return { error: Error('Timeout') }
  }
  const retry = {}
  for (const message of ['hello','hello','edited']) {
    await assert.rejects(api.addComment({ taskId:'t1', message, retry }), /Timeout/)
  }
  assert.equal(ids[0],ids[1])
  assert.notEqual(ids[1],ids[2])
})

test('50 simultaneous refreshes use one active and one trailing read, including all 1251 rows', async () => {
  const rows = Array.from({ length: 1251 }, (_, ID) => ({ ID, TaskID: String(ID) }))
  const data = { tasks: rows, users: rows, comments: rows, history: rows, notifications: [], availabilitySchedules: [] }
  let active = 0, calls = 0
  backend.rpc = async (name, args) => {
    assert.equal(name,'taskflow_snapshot')
    assert.equal(++active,1)
    calls++
    await new Promise(resolve=>setTimeout(resolve,5))
    active--
    return { data: args.p_revision ? {revision:'v2'} : {revision:'v'+calls,data} }
  }
  const results = await Promise.all(Array.from({ length: 50 }, () => api.getData('fixture')))
  assert.equal(calls,2)
  useStore.getState().setGlobalData(results.at(-1))
  const cached = await api.getData('fixture')
  for (const key of ['tasks','users','comments','history']) assert.equal(cached[key].length,rows.length)
  backend.rpc = async () => ({data:{revision:'v3',data:{tasks:[]}}})
  await assert.rejects(api.getData('fixture'), /Incomplete/)
  await storeAccess({ token: 'another', revoke: 'new' })
  backend.rpc = async (_,args) => {
    assert.equal(args.p_revision,null)
    return {data:{revision:'v2'}}
  }
  await assert.rejects(api.getData('fixture'),/Incomplete/)
})

test('session headers only accompany the two exact production RPC paths on the project origin', async () => {
  const { staffFetch } = await import('../src/lib/staffFetch.js')
  const base = 'https://example.invalid'
  const request = staffFetch(base, ()=>'test', (_, init)=>init)
  for (const name of ['taskflow_submit','taskflow_snapshot']) {
    const path = base+'/rest/v1/rpc/'+name
    const init = request(path,{method:'POST'})
    assert.equal(init.headers.get('x-taskflow-session'),'test')
    assert.equal(init.redirect,'error')
    assert.equal(request(path).headers,undefined)
    assert.equal(request(path+'_other',{method:'POST'}).headers,undefined)
    assert.equal(request(path.replace('example','other'),{method:'POST'}).headers,undefined)
  }
})
