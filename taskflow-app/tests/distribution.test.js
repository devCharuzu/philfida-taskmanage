import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createHash } from 'node:crypto'
import { checkIdentity, publish } from '../scripts/release.mjs'
import { backend } from '../server/backend.js'
import { production, staging, website } from '../scripts/targets.mjs'
import handler, { deliverWebPush } from '../api/push-send.js'

test('server clients reject mixed production, staging and preview targets', () => {
  const env = { TASKFLOW_ANDROID_ENV:'production',VERCEL_ENV:'production',SUPABASE_URL:production }
  assert.throws(() => backend({...env,SUPABASE_URL:staging}), /same production/)
  assert.throws(() => backend({...env,VITE_SUPABASE_URL:staging}), /same production/)
  assert.throws(() => backend({...env,VERCEL_ENV:'preview'}), /server environment/)
  assert.throws(() => backend({...env,TASKFLOW_ANDROID_ENV:'staging'}), /server environment/)
})

test('release verifies the package, signing certificate, monotonic version and build type', () => {
  const fp = Array(32).fill('AB').join(':')
  const apk = {packageName:'ph.gov.philfida.taskflow',signer:'ab'.repeat(32),version_code:12,debug:false}
  const old = {...apk,version_code:11}
  checkIdentity(apk,old,false,fp)
  for (const patch of [{debug:true},{signer:'cd'.repeat(32)},{version_code:11},{packageName:apk.packageName+'.staging'}]) {
    assert.throws(() => checkIdentity({...apk,...patch},old,false,fp))
  }
  assert.throws(() => checkIdentity(apk,old,false,fp.replaceAll(':','')))
  assert.throws(() => checkIdentity(apk,{...old,signer:'old'},false,fp))
})

test('only verified private immutable uploads can be marked published', async () => {
  const bytes = Buffer.from('fixture')
  const metadata = { bytes:bytes.length,sha256:createHash('sha256').update(bytes).digest('hex'),version_code:9,version_name:'1.8' }
  const inserted = []
  let publicBucket = true, uploaded = 0, latest = 8, copy = 'corrupt'
  const db = {
    from(table) { assert.equal(table,'android_releases'); return this },
    select(){return this}, order(){return this},
    limit:async () => ({data:[{version_code:latest}]}),
    insert:async row => { inserted.push(row); return {} },
    storage: {
      getBucket:async () => ({data:{public:publicBucket}}),
      from(bucket) {
        assert.equal(bucket,'taskflow-releases')
        return {
          upload:async (path, file, options) => {
            assert.equal(path,'taskflow-9.apk')
            assert.equal(options.upsert,false)
            assert.deepEqual(file,bytes)
            uploaded++
            return {}
          },
          download:async () => ({data:new Blob([copy])}),
        }
      },
    },
  }
  const run = () => publish(db,{bytes,metadata},7,'Update')
  await assert.rejects(run(),/Private/)
  assert.equal(uploaded,0)
  publicBucket = false
  await assert.rejects(run(),/verification/)
  assert.equal(inserted.length,0)
  copy = bytes
  await run()
  assert.deepEqual(inserted,[{...metadata,minimum_code:7,notes:'Update',published:true}])
  latest = 9
  await assert.rejects(run(),/Increase/)
  assert.equal(uploaded,2)
})

test('browser sender rejects missing authorization and malformed requests before claiming', async () => {
  const response = { setHeader(){}, status(code){ this.code=code; return this }, end(){} }
  const req = {method:'POST',headers:{},body:{notificationId:1}}
  await handler(req,response)
  assert.equal(response.code,401)
  req.headers.authorization = 'Bearer ' + 'a'.repeat(72)
  for(const id of [0,-2,1.2,2147483648,'12',null]) {
    req.body.notificationId = id
    await handler(req,response)
    assert.equal(response.code,400)
  }
})

test('web push uses the authorized route and generic text, skips unknown providers and prunes invalid keys', async () => {
  let count = 0
  const sent = [], removed = []
  const db = {
    async rpc(name,args) {
      assert.equal(name,'taskflow_web_claim')
      assert.deepEqual(args,{p_token:'fixture',p_id:17})
      return { data:count++ ? null : {kind:'chat', Message:'Private title',subscriptions:[
        'https://fcm.googleapis.com/test','https://updates.push.services.mozilla.com/gone',
        'https://fcm.googleapis.com.example.invalid/x','http://web.push.apple.com/unknown',
      ].map(endpoint=>({endpoint,p256dh:'key',auth:'auth'}))} }
    },
    from(table){assert.equal(table,'PushSubscriptions');return this},
    delete(){ return this }, eq(key,value){removed.push([key,value]);return this},
  }
  const sender = { async sendNotification(sub,payload,options) {
    assert.equal(options.TTL,300)
    if(sub.endpoint.endsWith('gone')) throw {statusCode:410}
    sent.push(JSON.parse(payload))
  } }
  await deliverWebPush(db,sender,'fixture',17)
  await deliverWebPush(db,sender,'fixture',17)
  assert.deepEqual(sent,[{title:'PHILFIDA TaskFlow',body:'You have a new message.',kind:'chat',url:'/?notification=17',tag:'philfida-17'}])
  assert.deepEqual(removed,[['Endpoint','https://updates.push.services.mozilla.com/gone'],['P256dh','key']])
})

test('production edge gateway keeps service credentials out of the web host', async () => {
  const { requestService } = await import('../server/backend.js')
  const env = { VERCEL_ENV:'production', TASKFLOW_GATEWAY_JWT:'public-gateway', SUPABASE_URL:production, VITE_SUPABASE_URL:production }
  const saved = Object.fromEntries(Object.keys(env).map(k => [k,process.env[k]]))
  let sent
  try {
    Object.assign(process.env,env)
    const request = async (url,options) => {
      sent = {url,...options}
      return Response.json({release:null})
    }
    const response = await requestService('android-release',{download:true,path:'ignored'},undefined,request)
    assert.equal(response.status,200)
    assert.equal(sent.url,production+'/functions/v1/taskflow-services/android-release')
    assert.equal(sent.redirect,'error')
    assert.equal(sent.headers.Authorization,'Bearer public-gateway')
    assert.equal(sent.headers['x-taskflow-session'],undefined)
    assert.deepEqual(JSON.parse(sent.body),{download:true})
    await assert.rejects(requestService('push-send',{notificationId:1},null,request), /Staff session/)
    await requestService('push-send',{notificationId:1},'staff',request)
    assert.equal(sent.headers['x-taskflow-session'],'staff')
    assert.deepEqual(JSON.parse(sent.body),{notificationId:1})
    process.env.VERCEL_ENV='preview'
    await assert.rejects(requestService('android-release',{},undefined,request), /Production only/)
  } finally {
    for (const [key,value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[key]
      else process.env[key] = value
    }
  }
})

test('the stable APK endpoint streams full and resumed downloads without exposing storage links', async () => {
  const { default: androidRelease } = await import('../api/android-release.js')
  const { Writable } = await import('node:stream')
  const env = { VERCEL_ENV:'production', TASKFLOW_ANDROID_ENV:'production', TASKFLOW_SERVICES:'edge',
    TASKFLOW_GATEWAY_JWT:'public-gateway', SUPABASE_URL:production, VITE_SUPABASE_URL:production }
  const saved = Object.fromEntries(Object.keys(env).map(k => [k,process.env[k]]))
  const originalFetch = globalThis.fetch
  const apk = production + '/storage/v1/object/sign/taskflow-releases/taskflow-7.apk?token=fixture'
  const file = Buffer.from('APK example')
  const release = {version_code:7,bytes:file.length,sha256:createHash('sha256').update(file).digest('hex')}
  let url = apk, remoteStatus = 200
  async function run(method='GET',headers={},version='7') {
    const chunks = []
    const res = Object.assign(new Writable({write(chunk,_enc,done){ chunks.push(chunk); done() }}),{
      setHeader(k,v){this[k]=String(v)}, redirect(code,target){this.code=code;this.url=target},
      status(code){this.code=code;return this},json(result){this.result=result},
    })
    await androidRelease({method,headers,query:{version},body:{download:true}},res)
    return {code:res.code,file:Buffer.concat(chunks),res}
  }
  try {
    Object.assign(process.env,env)
    globalThis.fetch = async (target,init) => {
      if (String(target)===apk) {
        assert.equal(init.redirect,'error')
        assert.equal(init.headers.Authorization,undefined)
        if (remoteStatus!==200) return new Response('error',{status:remoteStatus})
        if (init.headers.Range==='bytes=4-10') {
          return new Response(file.subarray(4),{status:206,headers:{'Content-Range':'bytes 4-10/11'}})
        }
        return new Response(file)
      }
      assert.equal(init.headers['x-taskflow-session'],undefined)
      return Response.json(url ? {release,url} : {release:null})
    }
    const full = await run()
    assert.equal(full.code,200)
    assert.deepEqual(full.file,file)
    assert.equal(full.res.url,undefined)
    assert.match(full.res['Content-Disposition'],/attachment; filename="taskflow-7.apk"/)
    assert.match(full.res['Cache-Control'],/no-store/)
    for (const origin of [website,'https://localhost']) {
      const {res} = await run('POST',{origin})
      assert.equal(res.result.url,website+'/android/download?version=7')
    }
    const partial = await run('GET',{range:'bytes=4-',authorization:'ignored'})
    assert.equal(partial.code,206)
    assert.equal(partial.res['Content-Range'],'bytes 4-10/11')
    assert.deepEqual(partial.file,file.subarray(4))
    assert.equal((await run('HEAD')).file.length,0)
    assert.equal((await run('GET',{range:'bytes=20-'})).code,416)
    assert.equal((await run('GET',{},'6')).code,409)
    remoteStatus=403
    assert.equal((await run()).code,503)
    for (url of [null,'https://example.org/other.apk', apk.replace('taskflow-7','taskflow-5')]) {
      assert.equal((await run()).code,503)
    }
  } finally {
    globalThis.fetch = originalFetch
    for (const [key,value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[key]
      else process.env[key] = value
    }
  }
})
