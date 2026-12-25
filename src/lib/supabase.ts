import { createClient } from '@supabase/supabase-js'
import type { Database } from '../types/database'

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL
const supabaseKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY

if (!supabaseUrl || !supabaseKey) {
  throw new Error(
    'Thiếu biến môi trường VITE_SUPABASE_URL hoặc VITE_SUPABASE_PUBLISHABLE_KEY trong file .env'
  )
}

const REMEMBER_ME_KEY = 'yhct_remember_me'
const REMEMBERED_EMAIL_KEY = 'yhct_remembered_email'

export function getRememberMe(): boolean {
  if (typeof window === 'undefined') return true
  try {
    const raw = window.localStorage.getItem(REMEMBER_ME_KEY)
    // Mặc định bật lưu phiên (7 ngày) trừ khi người dùng chủ động bỏ chọn
    return raw === null ? true : raw === 'true'
  } catch {
    return true
  }
}

export function setRememberMe(remember: boolean): void {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(REMEMBER_ME_KEY, remember ? 'true' : 'false')
  } catch {
    // ignore storage errors
  }
}

export function getRememberedEmail(): string {
  if (typeof window === 'undefined') return ''
  try {
    return window.localStorage.getItem(REMEMBERED_EMAIL_KEY) ?? ''
  } catch {
    return ''
  }
}

export function setRememberedEmail(email: string | null): void {
  if (typeof window === 'undefined') return
  try {
    if (email && email.trim()) {
      window.localStorage.setItem(REMEMBERED_EMAIL_KEY, email.trim())
    } else {
      window.localStorage.removeItem(REMEMBERED_EMAIL_KEY)
    }
  } catch {
    // ignore storage errors
  }
}

/**
 * Dynamic storage adapter for Supabase Auth:
 * - Remember Me ON  -> persists session in localStorage (survives browser restart)
 * - Remember Me OFF -> persists session in sessionStorage (cleared when browser closes)
 */
const dynamicAuthStorage = {
  getItem: (key: string): string | null => {
    if (typeof window === 'undefined') return null
    try {
      return window.sessionStorage.getItem(key) ?? window.localStorage.getItem(key)
    } catch {
      return null
    }
  },
  setItem: (key: string, value: string): void => {
    if (typeof window === 'undefined') return
    try {
      if (getRememberMe()) {
        window.localStorage.setItem(key, value)
        window.sessionStorage.removeItem(key)
      } else {
        window.sessionStorage.setItem(key, value)
        window.localStorage.removeItem(key)
      }
    } catch {
      // ignore storage errors
    }
  },
  removeItem: (key: string): void => {
    if (typeof window === 'undefined') return
    try {
      window.localStorage.removeItem(key)
      window.sessionStorage.removeItem(key)
    } catch {
      // ignore storage errors
    }
  },
}

export const supabase = createClient<Database>(supabaseUrl, supabaseKey, {
  auth: {
    storage: dynamicAuthStorage,
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true,
  },
})

/**
 * Isolated client that never persists or overrides the current browser session.
 * Used when verifying current password before updating password in Settings.
 */
export function createEphemeralAuthClient() {
  return createClient<Database>(supabaseUrl, supabaseKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  })
}
