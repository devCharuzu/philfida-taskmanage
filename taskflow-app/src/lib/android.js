import { androidReturn, GOOGLE_REQUEST } from './enrollment'
import { App } from '@capacitor/app'
import { Browser } from '@capacitor/browser'
import { PushNotifications as Push } from '@capacitor/push-notifications'
import { android, pilot, callback, pushConfigured, protectedStorage, Device } from './platform'
import { credentials, expired, IDLE_KEY } from './access'
import { staffAction } from './api'
import { useStore } from '../store/useStore'

export const ROUTE = 'taskflow_pending_alert'
const preferences = 'taskflow_alerts'
const installationKey = 'taskflow_installation'
const emit = name => window.dispatchEvent(new Event(name))
const pushStatus = message => window.dispatchEvent(new CustomEvent('alert-status', { detail: message }))
let registering
let lastHandledUrl

export function alertChoices() {
  const saved = JSON.parse(localStorage.getItem(preferences) || '{}')
  return saved.owner === useStore.getState().session?.ID ? saved : { tasks: false, chats: false }
}

async function installation() {
  let installation = await protectedStorage.getItem(installationKey)
  if (!installation) {
    installation = crypto.randomUUID()
    await protectedStorage.setItem(installationKey, installation)
  }
  return installation
}

export async function enableAlerts(choices, prompt = false) {
  if (!pushConfigured || !credentials()) return
  const token = credentials()
  const owner = useStore.getState().session?.ID
  const id = await installation()
  const enabled = choices.tasks || choices.chats
  let { receive } = await Push.checkPermissions()
  if (enabled && receive !== 'granted' && prompt) {
    if (receive === 'denied') {
      await Device.notificationSettings()
      return 'Allow notifications in Android settings, then enable alerts here.'
    }
    receive = (await Push.requestPermissions()).receive
  }
  if (token !== credentials()) return
  if (!enabled || receive !== 'granted') {
    registering = null
    localStorage.removeItem(preferences)
    await Device.clearStaffNotices().catch(() => Push.removeAllDeliveredNotifications())
    await staffAction('disable', { installation: id })
    return enabled ? 'Alerts are off. Your inbox is still available.' : 'Alerts are off.'
  }
  for (const [id, name] of [['task', 'Tasks'], ['chat', 'Chat']]) {
    await Push.createChannel({ id, name, importance: 4, visibility: 0 })
  }
  if (token !== credentials()) return
  registering = { session: token, installation: id, tasks: choices.tasks, chats: choices.chats }
  localStorage.setItem(preferences, JSON.stringify({ ...choices, owner }))
  await Push.register()
  return 'Connecting to Android notifications…'
}

export async function refreshAlerts() {
  const choices = alertChoices()
  if (choices.tasks || choices.chats) await enableAlerts(choices)
}

export async function testAlert() {
  await staffAction('test', { installation: await installation() })
}

export async function clearAndroid(explicit) {
  registering = null
  if (explicit) {
    localStorage.removeItem(ROUTE)
    localStorage.removeItem(preferences)
    localStorage.removeItem(GOOGLE_REQUEST)
  }
  if (!pushConfigured) return
  await Device.clearStaffNotices().catch(() => Push.removeAllDeliveredNotifications())
  if (explicit) await Push.unregister()
}

function handleReturn(intent) {
  const url = intent?.url
  if (!url || url === lastHandledUrl || credentials()) return
  // On cold start Capacitor can replay the launch URL after location.replace.
  // Let LoginPage finish the exchange before considering another intent.
  const current = new URLSearchParams(window.location.search)
  if (current.has('code') || current.has('error')) return
  const route = androidReturn(url, callback)
  if (!route || !localStorage.getItem(GOOGLE_REQUEST)) return
  lastHandledUrl = url
  // The shared login route consumes the pending request and exchanges the PKCE code once.
  window.location.replace(route)
}

// Installed once before React mounts, including for a cold notification tap.
export function startAndroid() {
  if (!android) return
  App.addListener('appUrlOpen', handleReturn)
  App.getLaunchUrl().then(handleReturn)
  Browser.addListener('browserFinished', () => emit('browser-dismissed'))
  App.addListener('appStateChange', ({ isActive }) => {
    document.documentElement.classList.toggle('app-paused', !isActive)
    if (isActive) { emit('browser-dismissed'); emit('taskflow-resume') }
  })
  App.addListener('backButton', () => {
    const dialog = document.querySelector('dialog[open]') || [...document.querySelectorAll('[role="dialog"]')].at(-1)
    if (dialog || document.querySelector('[aria-label="Notifications"][aria-expanded="true"]')) {
      (dialog || document).dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    } else if (document.querySelector('.settings-page')) emit('taskflow-settings-back')
    else if (location.pathname === '/android') window.history.back()
    else App.minimizeApp()
  })
  if (!pushConfigured) return
  Push.addListener('registration', async ({ value }) => {
    if (!registering || registering.session !== credentials()) return
    const { session, ...device } = registering
    try {
      await staffAction('register', { ...device, token: value })
      if (credentials() === session) pushStatus(pilot ? 'Phone registered in staging.' : 'Android alerts are on.')
    } catch { pushStatus('Could not register. Try enabling alerts again.') }
  })
  Push.addListener('registrationError', () => pushStatus('Registration failed. Check Google Play services.'))
  Push.addListener('pushNotificationReceived', () => {
    if (!expired(Number(localStorage.getItem(IDLE_KEY)))) emit('taskflow-sync')
  })
  Push.addListener('pushNotificationActionPerformed', ({ notification }) => {
    const event = notification.data?.event
    if (!/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(event)) return
    localStorage.setItem(ROUTE, event)
    emit('taskflow-resume')
  })
}
