// Keep tester observations separate from the sender's delivery receipts.
// Only record an outcome when a person checks a phone.
export const outcomes = {
  opened: 'Within 60s · correct screen',
  late: 'Over 60s · correct screen',
  missing: 'Missing',
  duplicate: 'Duplicate alert',
  wrong: 'Wrong screen',
  account: 'Wrong account',
}

export function recordObservation(log, event, outcome) {
  const next = { ...log }
  if (!outcome) delete next[event.ref]
  else if (Object.hasOwn(outcomes, outcome) && ['task', 'chat'].includes(event.kind)) {
    next[event.ref] = { kind: event.kind, created: event.created, outcome }
  }
  return next
}

export function phoneSummary(log) {
  const rows = Object.values(log).filter(row => ['task', 'chat'].includes(row?.kind) &&
    Object.hasOwn(outcomes, row.outcome))
  const total = rows.length
  const onTime = rows.filter(row => row.outcome === 'opened').length
  const problems = rows.filter(row => ['duplicate','wrong','account'].includes(row.outcome)).length
  const both = ['task','chat'].every(kind => rows.some(row => row.kind === kind))
  const met = total >= 40 && both && onTime * 100 >= total * 95 && !problems
  return { total, onTime, problems, both, met }
}

// Independent checks never increase the delivery count. Keep reports free of
// staff names, device identifiers, message content and registration tokens.
export const deviceChecks = {
  install: 'Install and update in place under agency policy',
  director: 'Director dispatch and monitor',
  records: 'Records dispatch and attachments',
  head: 'Unit Head oversight and unit limits',
  employee: 'Unit Personnel acceptance, chat and completion',
  google: 'Google approval, cold launch and return',
  access: 'Idle lock, account switch and remote sign-out',
  permission: 'Permission denied and inbox still usable',
  routes: 'Locked, background and dismissed app taps',
  privacy: 'No private details on the lock screen',
  network: 'Wi-Fi, mobile data and offline recovery',
  power: 'Battery restrictions and force-stop recovery',
  files: 'Camera, file picker and attachment preview',
  navigation: 'Hardware Back and chat keyboard',
  accessibility: 'Small screen, large text and TalkBack',
  browser: 'Browser alert with the website closed',
}

export function phoneReport(log, results) {
  const checks = Object.entries(deviceChecks).map(([key,label]) => ({
    label, result: ['passed','failed'].includes(results[key]) ? results[key] : 'pending',
  }))
  const records = Object.values(log).filter(row => ['task','chat'].includes(row?.kind) &&
    Object.hasOwn(outcomes,row.outcome) && Number.isFinite(Date.parse(row.created)))
    .map(({kind,created,outcome}) => ({kind,queuedUTC:new Date(created).toISOString(),outcome}))
  const summary = phoneSummary(records)
  return { recorded:new Date().toISOString(), summary, outcomes, records, checks,
    pilotChecksMet:summary.met && checks.every(check => check.result === 'passed') }
}
