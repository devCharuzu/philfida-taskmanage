import { Capacitor, registerPlugin } from '@capacitor/core'
import { PushNotifications as push } from '@capacitor/push-notifications'

const device = registerPlugin('TaskFlowDevice')
const element = id => document.getElementById(id)
const register = element('register')
const settings = element('settings')
const field = element('token')
element('project').textContent = __FIREBASE_PROJECT__
let token = ''
let timer

function status(heading, detail) {
  element('heading').textContent = heading
  element('detail').textContent = detail
}

function retry(heading, detail) {
  clearTimeout(timer)
  register.disabled = false
  register.textContent = 'Try again'
  settings.hidden = false
  status(heading, detail)
}

function failed() {
  if (!token) retry('Registration failed', 'Check your connection and Google Play services, then try again.')
}

function registered({ value }) {
  if (!value) return failed()
  if (token === value) return
  clearTimeout(timer)
  token = value
  field.hidden = true
  field.value = ''
  element('copied').textContent = ''
  register.hidden = true
  element('ready').hidden = false
  settings.hidden = false
  status('Phone registered', 'Send a test notification to this phone to confirm delivery.')
}

register.onclick = async () => {
  register.disabled = true
  settings.hidden = true
  try {
    let { receive } = await push.checkPermissions()
    if (receive !== 'granted') receive = (await push.requestPermissions()).receive
    if (receive !== 'granted') {
      retry('Notifications are off', 'Allow notifications for TaskFlow Test in Android settings, then return and try again.')
      return
    }
    status('Registering phone…', 'Waiting for Firebase to issue a device token.')
    timer = setTimeout(failed, 30000)
    await push.register()
  } catch {
    failed()
  }
}

settings.onclick = () => device.notificationSettings().catch(() => {
  status('Open Android settings', 'Choose Apps, then TaskFlow Test, then Notifications.')
})

element('copy').onclick = async () => {
  try {
    await navigator.clipboard.writeText(token)
    field.hidden = true
    field.value = ''
    element('copied').textContent = 'Copied. Paste only into Firebase Console.'
  } catch {
    field.value = token
    field.hidden = false
    field.focus()
    field.select()
    element('copied').textContent = 'Touch and hold the token to copy it manually.'
  }
}

document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    field.hidden = true
    field.value = ''
  }
})

async function start() {
  if (Capacitor.getPlatform() !== 'android') throw Error('Requires Android')
  await push.addListener('registration', registered)
  await push.addListener('registrationError', failed)
  await push.addListener('pushNotificationReceived', () => {
    status('Message received', 'Firebase reached the open app. Send another test with the phone locked to check background alerts.')
  })
  await push.addListener('pushNotificationActionPerformed', () => {
    status('Notification opened', 'This phone received a Firebase alert and opened TaskFlow Test.')
  })
  register.disabled = false
}

start().catch(() => status('Android app required', 'Open the TaskFlow Test APK on an Android phone with Google Play services.'))
