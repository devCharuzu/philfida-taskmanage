import { existsSync, readFileSync } from 'node:fs'

export function validateFirebase(json, packageName) {
  let data
  try {
    data = JSON.parse(json)
  } catch {
    throw Error('Invalid google-services.json. Download the Android file again.')
  }
  if (data?.type === 'service_account' || data?.private_key) {
    throw Error('Remove the server credential from android/app. Only use the Android client configuration.')
  }
  const client = Array.isArray(data?.client) && data.client.find(
    item => item?.client_info?.android_client_info?.package_name === packageName
  )
  if (!client) throw Error('Download google-services.json for ' + packageName)
  if (!data.project_info?.project_id || !data.project_info?.project_number ||
      !client.client_info.mobilesdk_app_id || !client.api_key?.[0]?.current_key) {
    throw Error('Incomplete Firebase configuration. Download google-services.json again.')
  }
  return data.project_info.project_id
}

export function checkFirebase(release = false) {
  const path = release ? 'android/app/src/release/google-services.json' : 'android/app/google-services.json'
  if (!existsSync(path)) throw Error('Missing ' + path + '. Follow FIREBASE_ANDROID_TUTORIAL.md.')
  const config = JSON.parse(readFileSync('capacitor.config.json', 'utf8'))
  return validateFirebase(readFileSync(path, 'utf8'), config.appId + (release ? '' : '.staging'))
}
