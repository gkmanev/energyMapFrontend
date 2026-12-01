import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { parse, compileScript } from '@vue/compiler-sfc'
import * as vue from 'vue'
import axios from 'axios'
import { normalizeApiError } from '../utils/apiErrors.js'

// Execute the actual Vue setup scripts with only routing and network calls mocked.
function setupView(filename, services = {}, query = {}) {
  const source = readFileSync(new URL(filename, import.meta.url), 'utf8')
  const { descriptor } = parse(source)
  const compiled = compileScript(descriptor, { id: filename }).content
    .replace(/^import .* from .*$/gm, '')
    .replace('export default', 'return')
  const navigations = []
  const bindings = {
    ...vue,
    RouterLink: {},
    useRoute: () => ({ query }),
    useRouter: () => ({ replace: async target => navigations.push(target) }),
    normalizeApiError,
    ...services
  }
  const component = new Function(...Object.keys(bindings), compiled)(...Object.values(bindings))
  return { ...component.setup({}, { expose() {} }), navigations }
}

const apiError = (status, data) => ({ response: { status, data } })

test('reset request validates email and displays success after sending only the email', async () => {
  const calls = []
  const view = setupView('./ForgotPasswordView.vue', {
    requestPasswordReset: async payload => calls.push(payload)
  })
  await view.handleSubmit()
  assert.equal(calls.length, 0)
  assert.equal(view.emailErrors.value.length, 1)
  view.email.value = 'user@example.com'
  await view.handleSubmit()
  assert.deepEqual(calls, [{ email: 'user@example.com' }])
  assert.equal(view.requestComplete.value, true)
  await view.handleSubmit()
  assert.equal(calls.length, 1)
})

test('both reset pages handle rate limits and release the submit button', async () => {
  for (const filename of ['./ForgotPasswordView.vue', './ResetPasswordView.vue']) {
    const reject = async () => { throw apiError(429, { detail: 'Throttled' }) }
    const view = setupView(filename, {
      requestPasswordReset: reject,
      confirmPasswordReset: reject
    }, { uid: 'uid', token: 'token' })
    if (view.email) view.email.value = 'user@example.com'
    if (view.password) {
      view.password.value = 'new password'
      view.confirmation.value = 'new password'
    }
    await view.handleSubmit()
    assert.match(view.submitError.value, /try again later/i)
    assert.equal(view.isSubmitting.value, false)
    if (view.linkInvalid) assert.equal(view.linkInvalid.value, false)
  }
})

test('missing, empty, or repeated link parameters prevent submission', async () => {
  for (const query of [{}, { uid: 'uid' }, { uid: '', token: 'token' }, { uid: ['uid'], token: 'token' }]) {
    const view = setupView('./ResetPasswordView.vue', {
      confirmPasswordReset: async () => assert.fail('Invalid link submitted')
    }, query)
    assert.equal(view.hasValidParameters.value, false)
    await view.handleSubmit()
  }
})

test('password mismatch prevents submission; matching passwords send link parameters and redirect', async () => {
  const calls = []
  const view = setupView('./ResetPasswordView.vue', {
    confirmPasswordReset: async payload => calls.push(payload)
  }, { uid: 'uid', token: 'token' })
  view.password.value = ' new password '
  view.confirmation.value = 'different'
  await view.handleSubmit()
  assert.equal(calls.length, 0)
  assert.match(view.confirmationError.value, /do not match/)
  view.confirmation.value = view.password.value
  await view.handleSubmit()
  assert.deepEqual(calls, [{ uid: 'uid', token: 'token', password: ' new password ' }])
  assert.deepEqual(view.navigations, [{ name: 'login', query: { reason: 'password-reset' } }])
  assert.equal(view.password.value, '')
})

test('all password validation messages remain visible and allow another attempt', async () => {
  const messages = ['This password is too short.', 'This password is too common.']
  const view = setupView('./ResetPasswordView.vue', {
    confirmPasswordReset: async () => { throw apiError(400, { password: messages }) }
  }, { uid: 'uid', token: 'token' })
  view.password.value = view.confirmation.value = 'weak'
  await view.handleSubmit()
  assert.deepEqual(view.passwordErrors.value, messages)
  assert.equal(view.linkInvalid.value, false)
  assert.equal(view.navigations.length, 0)
})

test('invalid and expired links offer recovery; server failures allow retry', async () => {
  for (const [status, data, invalid] of [
    [400, { token: ['Invalid token.'] }, true],
    [400, { detail: 'Invalid or expired link.' }, true],
    [410, { detail: 'Expired link.' }, true],
    [500, { detail: 'Server unavailable.' }, false]
  ]) {
    const view = setupView('./ResetPasswordView.vue', {
      confirmPasswordReset: async () => { throw apiError(status, data) }
    }, { uid: 'uid', token: 'token' })
    view.password.value = view.confirmation.value = 'new password'
    await view.handleSubmit()
    assert.equal(view.linkInvalid.value, invalid)
    assert.equal(view.isSubmitting.value, false)
  }
})

test('reset endpoints send JSON without authorization, cookies, or session refresh', async () => {
  const clientSource = readFileSync(new URL('../services/axiosClient.js', import.meta.url), 'utf8')
    .replace(/^import .*$/gm, '')
    .replace(/^export default .*$/gm, '')
    .replace(/export /g, '')
  const { apiClient, publicApiClient, setApiClientAuthHandlers } = new Function('axios', 'API_BASE_URL',
    `${clientSource}\nreturn { apiClient, publicApiClient, setApiClientAuthHandlers }`
  )(axios, 'https://example.com/api')
  setApiClientAuthHandlers({
    getAccessToken: () => 'saved-token',
    getRefreshToken: () => 'saved-refresh',
    refreshAccessToken: () => assert.fail('Reset request refreshed the session')
  })
  const requests = []
  publicApiClient.defaults.adapter = async config => {
    requests.push(config)
    throw { config, response: { status: 401, data: {} } }
  }
  const serviceSource = readFileSync(new URL('../services/authService.js', import.meta.url), 'utf8')
    .replace(/^import .*$/gm, '')
    .replace(/export /g, '')
  const service = new Function('apiClient', 'publicApiClient',
    `${serviceSource}\nreturn { requestPasswordReset, confirmPasswordReset }`
  )(apiClient, publicApiClient)
  await assert.rejects(service.requestPasswordReset({ email: 'user@example.com' }))
  await assert.rejects(service.confirmPasswordReset({ uid: 'uid', token: 'token', password: 'secret' }))
  assert.deepEqual(requests.map(request => request.url), ['auth/password-reset/', 'auth/password-reset/confirm/'])
  for (const request of requests) {
    assert.equal(request.headers.get('Authorization'), undefined)
    assert.equal(request.headers.get('Content-Type'), 'application/json')
    assert.equal(request.withCredentials, false)
    assert.equal(typeof request.data, 'string')
  }
})
