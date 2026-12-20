import { createContext, useContext, useEffect, useState, useCallback, useRef } from 'react'
import type { ReactNode } from 'react'
import type { Session, User } from '@supabase/supabase-js'
import { getRememberMe, supabase } from '../lib/supabase'
import { translateAuthError } from '../lib/format'
import type { Clinic, Profile } from '../types/database'

const IDLE_TIMEOUT_MS = 30 * 60 * 1000 // 30 phút
const IDLE_WARNING_MS = 60 * 1000 // Cảnh báo 60 giây cuối trước khi đăng xuất
const LAST_ACTIVITY_KEY = 'yhct_last_activity_at'

interface AuthContextValue {
  session: Session | null
  user: User | null
  profile: Profile | null
  clinic: Clinic | null
  isManager: boolean
  loading: boolean
  isPasswordRecovery: boolean
  authUrlError: string | null
  idleWarningSeconds: number | null
  idleLogoutNotice: string | null
  resetIdleTimer: () => void
  clearIdleLogoutNotice: () => void
  clearPasswordRecovery: () => void
  clearAuthUrlError: () => void
  refreshProfile: () => Promise<void>
  signOut: () => Promise<void>
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined)

function readInitialAuthUrlState(): { isRecovery: boolean; urlError: string | null } {
  if (typeof window === 'undefined') {
    return { isRecovery: false, urlError: null }
  }

  const hashParams = new URLSearchParams(window.location.hash.replace(/^#/, ''))
  const searchParams = new URLSearchParams(window.location.search)

  const type = hashParams.get('type') || searchParams.get('type')
  const isRecovery = type === 'recovery'

  const errorCode = hashParams.get('error_code') || searchParams.get('error_code')
  const errorDesc = hashParams.get('error_description') || searchParams.get('error_description')
  const errorParam = hashParams.get('error') || searchParams.get('error')

  let urlError: string | null = null
  if (errorCode || errorDesc || errorParam) {
    urlError = translateAuthError(errorDesc || errorCode || errorParam || 'Liên kết đã hết hạn.')
    window.history.replaceState({}, document.title, window.location.pathname)
  }

  return { isRecovery, urlError }
}

function readStoredActivity(): number | null {
  if (typeof window === 'undefined') return null
  try {
    const raw = window.localStorage.getItem(LAST_ACTIVITY_KEY)
    const parsed = raw ? Number(raw) : NaN
    return Number.isFinite(parsed) && parsed > 0 ? parsed : null
  } catch {
    return null
  }
}

function writeStoredActivity(timestamp: number): void {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(LAST_ACTIVITY_KEY, String(timestamp))
  } catch {
    // ignore storage errors
  }
}

function clearStoredActivity(): void {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.removeItem(LAST_ACTIVITY_KEY)
  } catch {
    // ignore storage errors
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [initialUrlState] = useState(readInitialAuthUrlState)
  const [session, setSession] = useState<Session | null>(null)
  const [profile, setProfile] = useState<Profile | null>(null)
  const [clinic, setClinic] = useState<Clinic | null>(null)
  const [loading, setLoading] = useState(true)
  const [isPasswordRecovery, setIsPasswordRecovery] = useState(initialUrlState.isRecovery)
  const [authUrlError, setAuthUrlError] = useState<string | null>(initialUrlState.urlError)
  const [idleWarningSeconds, setIdleWarningSeconds] = useState<number | null>(null)
  const [idleLogoutNotice, setIdleLogoutNotice] = useState<string | null>(null)

  const lastActivityRef = useRef<number>(Date.now())
  const signingOutIdleRef = useRef(false)
  const loadedProfileUserIdRef = useRef<string | null>(null)

  const loadClinic = useCallback(async (clinicId: number | null) => {
    if (!clinicId) {
      setClinic(null)
      return
    }
    const { data } = await supabase
      .from('clinics')
      .select('*')
      .eq('id', clinicId)
      .maybeSingle()
    setClinic(data ?? null)
  }, [])

  const loadProfile = useCallback(
    async (user: User, force = false) => {
      if (!force && loadedProfileUserIdRef.current === user.id) {
        return
      }
      loadedProfileUserIdRef.current = user.id
      const { data, error } = await supabase
        .from('profiles')
        .select('*')
        .eq('id', user.id)
        .maybeSingle()

      if (!error && data) {
        setProfile(data)
        await loadClinic(data.clinic_id)
        return
      }

      loadedProfileUserIdRef.current = null
      setProfile(null)
      setClinic(null)
    },
    [loadClinic]
  )

  const signOut = useCallback(async () => {
    clearStoredActivity()
    loadedProfileUserIdRef.current = null
    setIdleWarningSeconds(null)
    await supabase.auth.signOut()
    setSession(null)
    setProfile(null)
    setClinic(null)
    setIsPasswordRecovery(false)
  }, [])

  const resetIdleTimer = useCallback(() => {
    const now = Date.now()
    lastActivityRef.current = now
    writeStoredActivity(now)
    setIdleWarningSeconds(null)
  }, [])

  const clearIdleLogoutNotice = useCallback(() => {
    setIdleLogoutNotice(null)
  }, [])

  useEffect(() => {
    let mounted = true

    supabase.auth.getSession().then(async ({ data: { session: initialSession } }) => {
      if (!mounted) return

      // If Remember Me is OFF and a tab session was idle >= 30 minutes before reload, sign out immediately
      if (initialSession && !initialUrlState.isRecovery) {
        const storedAt = readStoredActivity()
        if (!getRememberMe() && storedAt && Date.now() - storedAt >= IDLE_TIMEOUT_MS) {
          clearStoredActivity()
          await supabase.auth.signOut()
          if (!mounted) return
          setSession(null)
          setProfile(null)
          setClinic(null)
          setIdleLogoutNotice(
            'Phiên đăng nhập đã tự động kết thúc sau 30 phút không có thao tác. Vui lòng đăng nhập lại.'
          )
          setLoading(false)
          return
        }
        const now = Date.now()
        lastActivityRef.current = now
        writeStoredActivity(now)
      }

      setSession(initialSession)
      if (initialSession?.user) {
        await loadProfile(initialSession.user)
      } else {
        setProfile(null)
        setClinic(null)
      }
      if (mounted) setLoading(false)
    })

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, nextSession) => {
      if (!mounted) return
      if (event === 'INITIAL_SESSION') return
      if (event === 'PASSWORD_RECOVERY') {
        setIsPasswordRecovery(true)
      } else if (event === 'SIGNED_OUT') {
        loadedProfileUserIdRef.current = null
        setIsPasswordRecovery(false)
        setIdleWarningSeconds(null)
      } else if (event === 'SIGNED_IN') {
        const now = Date.now()
        lastActivityRef.current = now
        writeStoredActivity(now)
        setIdleWarningSeconds(null)
        setIdleLogoutNotice(null)
      }
      setSession(nextSession)
      if (nextSession?.user) {
        void loadProfile(nextSession.user)
      } else {
        loadedProfileUserIdRef.current = null
        setProfile(null)
        setClinic(null)
      }
      setLoading(false)
    })

    return () => {
      mounted = false
      subscription.unsubscribe()
    }
  }, [loadProfile, initialUrlState.isRecovery])

  // Track user activity and auto-logout after 30 minutes of inactivity
  useEffect(() => {
    if (!session || isPasswordRecovery) {
      setIdleWarningSeconds(null)
      return
    }

    signingOutIdleRef.current = false
    const now = Date.now()
    lastActivityRef.current = now
    writeStoredActivity(now)

    let lastThrottleWrite = now

    const markActivity = () => {
      const current = Date.now()
      lastActivityRef.current = current
      setIdleWarningSeconds((prev) => (prev !== null ? null : prev))
      if (current - lastThrottleWrite >= 5000) {
        lastThrottleWrite = current
        writeStoredActivity(current)
      }
    }

    const handleStorageSync = (e: StorageEvent) => {
      if (e.key === LAST_ACTIVITY_KEY && e.newValue) {
        const parsed = Number(e.newValue)
        if (Number.isFinite(parsed) && parsed > lastActivityRef.current) {
          lastActivityRef.current = parsed
          setIdleWarningSeconds(null)
        }
      }
    }

    const checkIdle = () => {
      if (signingOutIdleRef.current) return
      const storedAt = readStoredActivity()
      const latestActivity = Math.max(lastActivityRef.current, storedAt ?? 0)
      const elapsed = Date.now() - latestActivity
      const remaining = IDLE_TIMEOUT_MS - elapsed

      if (remaining <= 0) {
        signingOutIdleRef.current = true
        setIdleLogoutNotice(
          'Phiên đăng nhập đã tự động kết thúc sau 30 phút không có thao tác để bảo vệ dữ liệu phòng khám. Vui lòng đăng nhập lại.'
        )
        void signOut()
      } else if (remaining <= IDLE_WARNING_MS) {
        setIdleWarningSeconds(Math.ceil(remaining / 1000))
      } else {
        setIdleWarningSeconds((prev) => (prev !== null ? null : prev))
      }
    }

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        checkIdle()
      }
    }

    const events: (keyof WindowEventMap)[] = [
      'mousemove',
      'mousedown',
      'keydown',
      'scroll',
      'touchstart',
      'click',
    ]

    for (const evt of events) {
      window.addEventListener(evt, markActivity, { passive: true })
    }
    window.addEventListener('storage', handleStorageSync)
    document.addEventListener('visibilitychange', handleVisibilityChange)

    const intervalId = window.setInterval(checkIdle, 1000)

    return () => {
      for (const evt of events) {
        window.removeEventListener(evt, markActivity)
      }
      window.removeEventListener('storage', handleStorageSync)
      document.removeEventListener('visibilitychange', handleVisibilityChange)
      window.clearInterval(intervalId)
    }
  }, [session, isPasswordRecovery, signOut])

  const clearPasswordRecovery = useCallback(() => {
    setIsPasswordRecovery(false)
    if (typeof window !== 'undefined' && (window.location.hash || window.location.search)) {
      window.history.replaceState({}, document.title, window.location.pathname)
    }
  }, [])

  const clearAuthUrlError = useCallback(() => {
    setAuthUrlError(null)
  }, [])

  const refreshProfile = useCallback(async () => {
    if (session?.user) {
      await loadProfile(session.user, true)
    }
  }, [session, loadProfile])

  return (
    <AuthContext.Provider
      value={{
        session,
        user: session?.user ?? null,
        profile,
        clinic,
        isManager: profile?.role === 'Quản lý',
        loading,
        isPasswordRecovery,
        authUrlError,
        idleWarningSeconds,
        idleLogoutNotice,
        resetIdleTimer,
        clearIdleLogoutNotice,
        clearPasswordRecovery,
        clearAuthUrlError,
        refreshProfile,
        signOut,
      }}
    >
      {children}
    </AuthContext.Provider>
  )
}

export function useAuth() {
  const ctx = useContext(AuthContext)
  if (!ctx) {
    throw new Error('useAuth phải được sử dụng bên trong AuthProvider')
  }
  return ctx
}
