<template>
  <section class="auth-card">
    <div class="auth-card__header">
      <h1 id="auth-title">Reset password</h1>
    </div>

    <div v-if="!hasValidParameters || linkInvalid" class="auth-banner auth-banner--error" role="alert">
      This password reset link is invalid or has expired. Please request a new link.
    </div>
    <div v-if="submitError" class="auth-banner auth-banner--error" role="alert">
      {{ submitError }}
    </div>

    <form v-if="hasValidParameters && !linkInvalid" class="auth-form" @submit.prevent="handleSubmit">
      <label class="auth-field">
        <span>New password</span>
        <input
          v-model="password"
          type="password"
          autocomplete="new-password"
          placeholder="Enter a new password"
          required
          :disabled="isSubmitting"
          :aria-invalid="Boolean(passwordErrors.length)"
          aria-describedby="reset-password-errors"
        />
        <small id="reset-password-errors">
          <span v-for="error in passwordErrors" :key="error" class="auth-field__error">{{ error }}</span>
        </small>
      </label>
      <label class="auth-field">
        <span>Confirm password</span>
        <input
          v-model="confirmation"
          type="password"
          autocomplete="new-password"
          placeholder="Repeat your new password"
          required
          :disabled="isSubmitting"
          :aria-invalid="Boolean(confirmationError)"
          aria-describedby="reset-confirmation-error"
        />
        <small v-if="confirmationError" id="reset-confirmation-error">{{ confirmationError }}</small>
      </label>
      <button class="auth-submit" type="submit" :disabled="isSubmitting">
        {{ isSubmitting ? 'Resetting...' : 'Reset password' }}
      </button>
    </form>

    <p class="auth-card__footer">
      <RouterLink to="/forgot-password">Request a new reset link</RouterLink>
    </p>
    <p class="auth-card__footer">
      <RouterLink to="/login">Back to log in</RouterLink>
    </p>
  </section>
</template>

<script setup>
import { computed, ref, watch } from 'vue'
import { RouterLink, useRoute, useRouter } from 'vue-router'
import { confirmPasswordReset } from '@/services/authService'
import { normalizeApiError } from '@/utils/apiErrors'

const route = useRoute()
const router = useRouter()
const password = ref('')
const confirmation = ref('')
const passwordErrors = ref([])
const confirmationError = ref('')
const submitError = ref('')
const isSubmitting = ref(false)
const linkInvalid = ref(false)
const hasValidParameters = computed(() =>
  typeof route.query.uid === 'string' && Boolean(route.query.uid.trim()) &&
  typeof route.query.token === 'string' && Boolean(route.query.token.trim())
)

watch(() => [route.query.uid, route.query.token], () => {
  password.value = ''
  confirmation.value = ''
  passwordErrors.value = []
  confirmationError.value = ''
  submitError.value = ''
  linkInvalid.value = false
})

async function handleSubmit() {
  if (isSubmitting.value || !hasValidParameters.value || linkInvalid.value) return
  passwordErrors.value = []
  confirmationError.value = ''
  submitError.value = ''

  if (!password.value) passwordErrors.value = ['Password is required.']
  if (!confirmation.value) confirmationError.value = 'Confirm your password.'
  else if (password.value !== confirmation.value) confirmationError.value = 'Passwords do not match.'
  if (passwordErrors.value.length || confirmationError.value) return

  const { uid, token } = route.query
  isSubmitting.value = true
  try {
    await confirmPasswordReset({ uid, token, password: password.value })
    password.value = ''
    confirmation.value = ''
    await router.replace({ name: 'login', query: { reason: 'password-reset' } })
  } catch (error) {
    // Ignore a response for a link that has since been replaced in the URL.
    if (uid !== route.query.uid || token !== route.query.token) return
    const normalized = normalizeApiError(error, 'Unable to reset your password. Please try again.')
    if (normalized.status === 429) {
      submitError.value = 'Too many requests. Please try again later.'
    } else {
      passwordErrors.value = normalized.fieldErrors.password || []
      linkInvalid.value = Boolean(
        normalized.fieldErrors.uid || normalized.fieldErrors.token ||
        [400, 401, 403, 404, 410].includes(normalized.status) && !passwordErrors.value.length
      )
      submitError.value = linkInvalid.value ? '' : normalized.message
    }
  } finally {
    isSubmitting.value = false
  }
}
</script>

<style scoped src="@/assets/auth-form.css"></style>
