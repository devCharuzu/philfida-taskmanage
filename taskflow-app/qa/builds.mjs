import { readFileSync, existsSync } from 'node:fs'
import { join, resolve } from 'node:path'
import assert from 'node:assert/strict'
import { staging, production, website } from '../scripts/targets.mjs'

export const releaseCheck = process.argv.includes('--release-offline')
export const web = releaseCheck ? 'dist' : '.cache/enroll-web'
export const apk = releaseCheck ? '.cache/check-1.9.4/assets/public' : '.cache/check-1.5/assets/public'
export const previous = '.cache/check-1.4/assets/public'
export const base = 'http://127.0.0.1:4176'
export const button = (p,label)=>p.getByRole('button',{ name:label,exact:true })
export const wait = locator=>locator.waitFor({state:'visible',timeout:36000})
export async function openBuild(browser, root, faults, mockApi) {
  const mobile = root !== web
  const html = readFileSync(join(root,'index.html'),'utf8')
  const entry = html.match(/src="\/(assets\/index-[\w-]+\.js)"/)?.[1]
  const code = readFileSync(join(root,entry),'utf8')
  const project = releaseCheck ? production : staging
  if (releaseCheck) assert.equal(typeof mockApi, 'function', 'Release checks require a mock backend')
  assert(code.includes(project) && !code.includes(releaseCheck ? staging : production))
  const p = await browser.newPage({viewport:mobile?{width:360,height:780}:{width:1440,height:960},
    serviceWorkers:'block',timezoneId:'Asia/Manila',isMobile:mobile,hasTouch:mobile})
  p.setDefaultTimeout(15000)
  p.on('response',r=>{
    const u = new URL(r.url())
    if(u.origin===project && r.status()>=400) console.log('API response',u.pathname,r.status())
  })
  p.on('pageerror',e=>faults.push(e.name))
  p.on('dialog',async d=>{faults.push('dialog'); await d.dismiss()})
  await p.route('**/*',async route=>{
    const url = new URL(route.request().url())
    if(url.origin===project) return mockApi ? mockApi(route,url) : route.continue()
    if([website,base].includes(url.origin) && url.pathname==='/api/android-release') return route.fulfill({json:{release:null}})
    if(url.origin!==base) return route.abort()
    const file = resolve(root,'.'+url.pathname)
    if(!file.startsWith(resolve(root)+'/') || !existsSync(file)) return route.fulfill({contentType:'text/html', body:html})
    return route.fulfill({path:file})
  })
  if(mobile) await p.addInitScript(version=>{
    window.androidBridge = {}
    const plugins = {TaskFlowDevice:['get','set','remove','widget','updateDownload','openDownloads','installUpdate','takeUpdateTap','updateNotice','notificationSettings','clearStaffNotices'], App:['getLaunchUrl','getInfo'], Browser:['open'], PushNotifications:['checkPermissions','requestPermissions','removeAllDeliveredNotifications','unregister']}
    window.Capacitor = {
      PluginHeaders:Object.entries(plugins).map(([name,methods])=>({name,methods:[
        {name:'addListener'},...methods.map(method=>({name:method,rtype:'promise'}))]})),
      nativeCallback: (plugin,fn,opts,handler)=>{
        if (opts?.eventName==='backButton') window.qaAndroidBack=handler
        if (opts?.eventName==='appUrlOpen') window.receiveLink=handler
        return 1
      },
      nativePromise:async (plugin,fn,options)=>{
        if(plugin==='Browser') window.openedLogin = options.url
        if(plugin==='App' && fn==='getInfo')return {version,build:String(10+Number(version.split('.')[2]))}
        if(plugin==='App' && fn==='getLaunchUrl')return {url:sessionStorage.getItem('qaLaunchUrl')}
        if(plugin==='PushNotifications' && fn==='checkPermissions') return {receive:'prompt'}
        if(plugin==='PushNotifications' && fn==='requestPermissions') {window.qaPermission=true;return {receive:'granted'}}
        if(plugin==='TaskFlowDevice') {
          if(fn==='updateNotice'){window.qaNotice=options.version_code;return {enabled:!!window.qaPermission}}
          if(fn==='takeUpdateTap'){const code=window.qaTap||0;window.qaTap=0;return {code}}
          if(fn==='installUpdate'){window.qaInstall=options;return {permission:!window.qaInstallAllowed}}
          if(fn==='updateDownload')return window.qaUpdate?.(options) ?? {state:'idle'}
          if(fn==='openDownloads'){window.qaOpenedDownloads=true;return {}}
          if(fn==='widget') {
            const key = 'qa-widget-' + options.staff
            if(options.enabled !== undefined) localStorage.setItem(key, String(options.enabled))
            if(options.pin) window.qaWidgetPin = true
            if(options.sync) window.qaWidgetSync = (window.qaWidgetSync || 0) + 1
            return {enabled: localStorage.getItem(key) === 'true', installed:false, requested:!!options.pin}
          }
          const key = 'qa-' + options.key
          if(fn==='get')return {value:localStorage.getItem(key)}
          if(fn==='set')localStorage.setItem(key,options.value)
          if(fn==='remove')localStorage.removeItem(key)
        }
        return {}
      }
    }
  }, root.match(/check-(1\.9\.\d+)/)?.[1] || '1.9.3')
  await p.goto(base)
  await wait(p.getByText(releaseCheck ? /Sign in to your PhilFIDA workspace/ : /Staging · Use test accounts only/))
  return p
}

// Mirrors the scalar workspace result while older APKs still use table fixtures.
export function snapshot(data) {
  return { revision: 'fixture', data: { tasks: [], users: [], comments: [], history: [],
    notifications: [], availabilitySchedules: [], ...data } }
}
