import test from 'node:test'
import assert from 'node:assert/strict'
import { offerTour, saveTourPreference, tourPreference, tourSteps } from '../src/lib/tour.js'

test('a tour runs once, respects sign-in vs refresh and keeps account and role preferences separate', () => {
  const before = [globalThis.localStorage, globalThis.sessionStorage]
  const staff = { ID:'fixture', Role:'Employee', AccountStatus:'Active' }
  const storage = new Map()
  globalThis.localStorage = globalThis.sessionStorage = {
    getItem: k => storage.get(k), setItem:(k,v) => storage.set(k,v),
  }
  try {
    assert.equal(offerTour(staff,true),true)
    assert.equal(offerTour({...staff,AccountStatus:'Pending'},true),false)
    assert.equal(saveTourPreference(staff,false),true)
    assert.equal(offerTour(staff,true),false)
    assert.equal(offerTour({...staff,ID:'other'},true),true)
    assert.equal(offerTour({...staff,Role:'Director'},true),true)
    saveTourPreference(staff,true)
    assert.equal(offerTour(staff,true),true)
    assert.equal(offerTour(staff,false),false)
    for (const key of ['taskflow_pending_notification','taskflow_pending_alert','philfida_open_announcement']) {
      storage.set(key,'1')
      assert.equal(offerTour(staff,true),false)
      storage.delete(key)
    }
    assert.equal(tourPreference(staff),'always')
    saveTourPreference(staff,false)
    assert.equal(offerTour(staff,true),false)
  } finally {
    globalThis.localStorage = before[0]
    globalThis.sessionStorage = before[1]
  }
})

test('guidance follows visible controls, permissions and platform', () => {
  for(const role of ['Employee','Director','Unit Head','Records','Administrator']) {
    const steps = tourSteps(role,{phone:true})
    const has = name => steps.some(s => s.title===name)
    assert.equal(has('Your profile photo'),true)
    assert.equal(has('Android alerts'),true)
    assert.equal(has('Desktop alerts'),false)
    assert.equal(has('Review pending accounts'),['Director','Administrator'].includes(role))
    assert.equal(has('Review and send'),['Director','Records','Unit Head'].includes(role))
    assert.equal(has('Send an announcement'),role!=='Employee')
    assert.equal(has('Search and restore'),['Administrator','Director','Records'].includes(role))
    assert.equal(has('Update your progress'),['Employee','Unit Head'].includes(role))
    const empty = tourSteps(role,{tasks:false,availability:false})
    assert.ok(!empty.some(s=>s.selector.includes('work-title') || s.selector.includes('task-step') || s.selector.includes('Open chat')))
    assert.ok(empty.some(s=>s.title==='Desktop alerts'))
    assert.equal(steps.at(-1).panel,'settings')
  }
})
