<template>
  <section class="auth-card">
    <div class="auth-card__header">
      <h1 id="auth-title">Forgot password</h1>
    </div>

    <div v-if="submitError" class="auth-banner auth-banner--error" role="alert">
      {{ submitError }}
    </div>
    <div v-if="requestComplete" class="auth-banner auth-banner--success" role="status">
      If an eligible account exists, we have sent a password reset link.
    </div>

    <form v-else class="auth-form" @submit.prevent="handleSubmit">
      <label class="auth-field">
        <span>Email</span>
        <input
          v-model.trim="email"
          type="email"
          autocomplete="email"
          placeholder="user@example.com"
          required
          :disabled="isSubmitting"
          :aria-invalid="Boolean(emailErrors.length)"
          aria-describedby="reset-email-errors"
        />
        <small id="reset-email-errors">
          <span v-for="error in emailErrors" :key="error" class="auth-field__error">{{ error }}</span>
        </small>
      </label>
      <button class="auth-submit" type="submit" :disabled="isSubmitting">
        {{ isSubmitting ? 'Sending...' : 'Send reset link' }}
      </button>
    </form>

    <p class="auth-card__footer">
      <RouterLink to="/login">Back to log in</RouterLink>
    </p>
  </section>
</template>

<script setup>
import { ref } from 'vue'
import { RouterLink } from 'vue-router'
import { requestPasswordReset } from '@/services/authService'
import { normalizeApiError } from '@/utils/apiErrors'

const email = ref('')
const emailErrors = ref([])
const submitError = ref('')
const isSubmitting = ref(false)
const requestComplete = ref(false)

async function handleSubmit() {
  if (isSubmitting.value || requestComplete.value) return
  emailErrors.value = []
  submitError.value = ''

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.value)) {
    emailErrors.value = ['Enter a valid email address.']
    return
  }

  isSubmitting.value = true
  try {
    await requestPasswordReset({ email: email.value })
    requestComplete.value = true
  } catch (error) {
    const normalized = normalizeApiError(error, 'Unable to send a password reset link. Please try again.')
    emailErrors.value = normalized.fieldErrors.email || []
    submitError.value = normalized.status === 429
      ? 'Too many requests. Please try again later.'
      : normalized.message
  } finally {
    isSubmitting.value = false
  }
}
</script>

<style scoped src="@/assets/auth-form.css"></style>
