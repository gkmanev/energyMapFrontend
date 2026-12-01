import { apiClient, publicApiClient } from '@/services/axiosClient'

export function requestPasswordReset(payload) {
  return publicApiClient.post('auth/password-reset/', payload)
}

export function confirmPasswordReset(payload) {
  return publicApiClient.post('auth/password-reset/confirm/', payload)
}

export function register(payload) {
  return apiClient.post('auth/register/', payload)
}

export function login(payload) {
  return apiClient.post('auth/login/', payload)
}

export function refresh(payload) {
  return apiClient.post('auth/refresh/', payload)
}

export function getMe() {
  return apiClient.get('auth/me/')
}
