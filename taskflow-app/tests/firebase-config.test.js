import test from 'node:test'
import assert from 'node:assert/strict'
import { validateFirebase } from '../scripts/firebase-config.mjs'

const staging = 'ph.gov.philfida.taskflow.staging'
const config = {
  project_info: { project_id: 'example', project_number: '123' },
  client: [{
    client_info: { android_client_info: { package_name: staging }, mobilesdk_app_id: '1:123:android:test' },
    api_key: [{ current_key: 'fixture' }],
  }],
}

test('Firebase matches the staging app and refuses that file for release', () => {
  assert.equal(validateFirebase(JSON.stringify(config), staging), 'example')
  assert.throws(() => validateFirebase(JSON.stringify(config), 'ph.gov.philfida.taskflow'), /Download/)
})

test('Firebase requires the matching client to have a usable API key', () => {
  const incomplete = structuredClone(config)
  incomplete.client[0].api_key = []
  assert.throws(() => validateFirebase(JSON.stringify(incomplete), staging), /Incomplete/)
})

test('Firebase rejects server keys and malformed files without echoing their contents', () => {
  for (const input of ['{"private_key":"secret"}', '{"type":"service_account"}', 'secret{']) {
    assert.throws(() => validateFirebase(input, staging), err => {
      assert.doesNotMatch(err.message, /secret/)
      return /server credential|Invalid google-services/.test(err.message)
    })
  }
})
