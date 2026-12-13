import { PILOT_CALLBACK } from './enrollment'
import { Capacitor, registerPlugin } from '@capacitor/core'
import { Browser } from '@capacitor/browser'

export const pilot = import.meta.env.MODE === 'taskflow-pilot'
export const android = Capacitor.getPlatform() === 'android'
export const Device = android ? registerPlugin('TaskFlowDevice') : null
export const pushConfigured = android && import.meta.env.VITE_ANDROID_PUSH === true
export const site = android ? import.meta.env.VITE_TASKFLOW_ORIGIN : ''
export const callback = pilot ? PILOT_CALLBACK : site + '/android/callback'

export const protectedStorage = {
  async getItem(key) {
    if (!android) return localStorage.getItem(key)
    return (await Device.get({ key })).value ?? null
  },
  async setItem(key, value) {
    if (!android) return localStorage.setItem(key, value)
    await Device.set({ key, value })
  },
  async removeItem(key) {
    if (!android) return localStorage.removeItem(key)
    await Device.remove({ key })
  },
}

export async function openFile(url) {
  if (!android) return window.open(url, '_blank', 'noopener,noreferrer')
  const parsed = new URL(url)
  if (parsed.protocol !== 'https:' || ![site, import.meta.env.VITE_SUPABASE_URL].includes(parsed.origin)) {
    window.alert('This link cannot be opened in the app. Contact your administrator.')
    return
  }
  return Browser.open({ url: parsed.href })
}
