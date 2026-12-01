<template>
  <div id="app" class="app-shell">
    <header class="topbar">
      <RouterLink class="topbar__brand" to="/" aria-label="visualize.energy home">
        visualize<span>.energy</span>
      </RouterLink>
      <nav class="topbar__nav" :class="{ 'topbar__nav--authenticated': auth.isAuthenticated }" aria-label="Account">
        <!-- <RouterLink
          v-if="auth.isAuthenticated"
          class="topbar__link"
          to="/"
        >
          Dashboard
        </RouterLink> -->

        <div v-if="auth.isAuthenticated" ref="accountMenu" class="account-menu" @focusout="onAccountFocusOut">
          <button
            ref="accountToggle"
            class="topbar__button account-menu__toggle"
            type="button"
            aria-label="User account"
            :aria-expanded="accountOpen"
            aria-controls="account-dropdown"
            @click="accountOpen = !accountOpen"
          >
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true">
              <circle cx="12" cy="8" r="4" />
              <path d="M4 21v-2a8 8 0 0 1 16 0v2" />
            </svg>
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
              <path :d="accountOpen ? 'm6 15 6-6 6 6' : 'm6 9 6 6 6-6'" />
            </svg>
          </button>
          <div v-if="accountOpen" id="account-dropdown" class="account-menu__dropdown">
            <div class="topbar__identity">
              <span class="topbar__identity-label">Signed in as</span>
              <strong>{{ displayIdentity }}</strong>
              <span v-if="auth.user?.email && auth.user.email !== displayIdentity" class="account-menu__email">{{ auth.user.email }}</span>
            </div>
            <button class="topbar__button account-menu__logout" type="button" @click="handleLogout">
              Logout
            </button>
          </div>
        </div>
        <template v-else>
          <RouterLink class="topbar__link" to="/login">
            Log in
          </RouterLink>
          <RouterLink class="topbar__button topbar__button--primary" to="/signup">
            Sign up
          </RouterLink>
        </template>

      </nav>
    </header>

    <main class="app-main">
      <RouterView />
    </main>
  </div>
</template>

<script setup>
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { RouterLink, RouterView, useRoute } from 'vue-router'
import { useAuthStore } from '@/stores/authStore'

const auth = useAuthStore()
const route = useRoute()
const accountOpen = ref(false)
const accountMenu = ref(null)
const accountToggle = ref(null)

function onAccountPointerDown(event) {
  if (!accountMenu.value?.contains(event.target)) accountOpen.value = false
}

function onAccountFocusOut(event) {
  if (!accountMenu.value?.contains(event.relatedTarget)) accountOpen.value = false
}

function onAccountKeydown(event) {
  if (event.key === 'Escape' && accountOpen.value) {
    accountOpen.value = false
    accountToggle.value?.focus()
  }
}

watch(() => [route.fullPath, auth.isAuthenticated], () => { accountOpen.value = false })

onMounted(() => {
  document.addEventListener('pointerdown', onAccountPointerDown)
  document.addEventListener('keydown', onAccountKeydown)
})

onUnmounted(() => {
  document.removeEventListener('pointerdown', onAccountPointerDown)
  document.removeEventListener('keydown', onAccountKeydown)
})
const displayIdentity = computed(() => {
  const user = auth.user
  if (!user) {
    return 'Unknown user'
  }

  const fullName = [user.first_name, user.last_name].filter(Boolean).join(' ').trim()
  return fullName || user.email || 'Unknown user'
})

async function handleLogout() {
  accountOpen.value = false
  await auth.logout()
}
</script>

<style>
body {
  margin: 0;
  min-height: 100vh;
  overflow-x: hidden;
  background: radial-gradient(
  48% 39% at 0% 50%, rgba(255, 255, 255, 0.14) 0%,
   rgba(255, 255, 255, 0) 62%),
   radial-gradient(46% 39% at 100% 50%,
   rgba(255, 255, 255, 0.12) 0%, rgba(255, 255, 255, 0) 62%),
   #1f0b39;
  background-attachment: fixed;
  color: #e5e7eb;
}

#app {
  min-height: 100vh;
}

a {
  text-decoration: none;
}
</style>

<style scoped>
.app-shell {
  display: flex;
  flex-direction: column;
  min-height: 100vh;
}

.topbar {
  position: relative;
  z-index: 2000;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 4px 20px;
  font-family: Arial, sans-serif;
  font-size: 14px;
  line-height: 1.4;
  backdrop-filter: blur(18px);
  background: rgba(10, 12, 24, 0.68);
  border-bottom: 1px solid rgba(255, 255, 255, 0.08);
}

.topbar__brand {
  flex-shrink: 0;
  color: #fff;
  font-size: 15px;
  font-weight: 500;
  white-space: nowrap;
}

.topbar__brand span {
  color: #8f80f4;
}

.topbar__nav {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  justify-content: flex-end;
}

.topbar__link,
.topbar__button {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  box-sizing: border-box;
  min-height: 44px;
  padding: 8px 12px;
  flex-shrink: 0;
  white-space: nowrap;
  font: inherit;
}

.topbar__link:focus-visible,
.topbar__button:focus-visible {
  outline: 2px solid #5eead4;
  outline-offset: 2px;
}

.topbar__link {
  color: rgba(226, 232, 240, 0.86);
  font-weight: 600;
}

.topbar__identity {
  display: grid;
  gap: 2px;
  min-width: 0;
  padding: 4px 4px 14px;
}

.topbar__identity-label {
  font-size: 11px;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: rgba(148, 163, 184, 0.88);
}

.topbar__identity strong {
  overflow-wrap: anywhere;
  color: #f8fafc;
  font-size: 14px;
}

.topbar__button {
  border: 1px solid rgba(255, 255, 255, 0.14);
  background: rgba(255, 255, 255, 0.06);
  color: #f8fafc;
  border-radius: 8px;
  font-weight: 600;
  cursor: pointer;
}

.topbar__button--primary {
  background: linear-gradient(135deg, #5eead4, #93c5fd);
  border-color: transparent;
  color: #042f2e;
}

.account-menu {
  position: relative;
}

.account-menu__toggle {
  gap: 8px;
  min-width: 52px;
}

.account-menu__toggle:hover,
.account-menu__toggle[aria-expanded='true'],
.account-menu__logout:hover {
  background: rgba(143, 128, 244, 0.18);
  border-color: #8f80f4;
}

.account-menu__dropdown {
  position: absolute;
  top: calc(100% + 8px);
  right: 0;
  width: 260px;
  max-width: calc(100vw - 48px);
  box-sizing: border-box;
  padding: 14px;
  border: 1px solid rgba(143, 128, 244, 0.3);
  border-radius: 12px;
  background: #1a1230;
  box-shadow: 0 16px 40px rgba(0, 0, 0, 0.35);
}

.account-menu__email {
  color: #cfc4f2;
  font-size: 12px;
  overflow-wrap: anywhere;
}

.account-menu__logout {
  width: 100%;
}

.app-main {
  flex: 1;
}

@media (max-width: 1024px) {
  .topbar {
    padding-inline: 12px;
  }

  .topbar__nav {
    gap: 4px;
    max-width: 100%;
  }

}

/* On small screens the account links live in the map header's menu. */
@media (max-width: 768px) {
  .topbar {
    min-height: 44px;
  }

  .topbar__nav {
    display: none;
  }

  .topbar__nav--authenticated {
    display: flex;
  }
}
</style>
