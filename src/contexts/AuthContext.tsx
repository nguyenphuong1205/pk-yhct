import { createContext, useContext, useEffect, useState, useCallback, useRef } from 'react'
import type { ReactNode } from 'react'
import type { Session, User } from '@supabase/supabase-js'
import { supabase } from '../lib/supabase'
import { translateAuthError } from '../lib/format'
import { getRolePermissions, type RolePermissions } from '../lib/permissions'
import type { Clinic, Profile } from '../types/database'

const SESSION_DURATION_MS = 7 * 24 * 60 * 60 * 1000 // Lưu phiên đăng nhập 7 ngày (1 tuần)
const IP_CHECK_INTERVAL_MS = 3 * 60 * 1000 // Kiểm tra đổi IP / hết hạn phiên mỗi 3 phút
const IP_CHECK_THROTTLE_MS = 15 * 1000 // Giãn cách tối thiểu 15 giây khi chuyển tab
const SESSION_STARTED_AT_KEY = 'yhct_session_started_at'

export type Email2faReason = 'verified' | 'unverified' | 'new_ip' | 'session_expired' | 'disabled'

interface AuthContextValue {
  session: Session | null
  user: User | null
  profile: Profile | null
  clinic: Clinic | null
  isManager: boolean
  permissions: RolePermissions
  mfaRequired: boolean
  mfaEnabled: boolean
  email2faRequired: boolean
  email2faEnabled: boolean
  twoFactorRequired: boolean
  email2faReason: Email2faReason | null
  email2faCurrentIp: string | null
  email2faVerifiedIp: string | null
  email2faExpiresAt: string | null
  mfaChecking: boolean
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
  refreshMfaStatus: () => Promise<void>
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

function readSessionStartedAt(): number | null {
  if (typeof window === 'undefined') return null
  try {
    const raw = window.localStorage.getItem(SESSION_STARTED_AT_KEY)
    const parsed = raw ? Number(raw) : NaN
    return Number.isFinite(parsed) && parsed > 0 ? parsed : null
  } catch {
    return null
  }
}

function writeSessionStartedAt(timestamp: number): void {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(SESSION_STARTED_AT_KEY, String(timestamp))
  } catch {
    // ignore storage errors
  }
}

function clearSessionStartedAt(): void {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.removeItem(SESSION_STARTED_AT_KEY)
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
  const [mfaRequired, setMfaRequired] = useState(false)
  const [mfaEnabled, setMfaEnabled] = useState(false)
  const [email2faRequired, setEmail2faRequired] = useState(false)
  const [email2faEnabled, setEmail2faEnabled] = useState(false)
  const [twoFactorRequired, setTwoFactorRequired] = useState(false)
  const [email2faReason, setEmail2faReason] = useState<Email2faReason | null>(null)
  const [email2faCurrentIp, setEmail2faCurrentIp] = useState<string | null>(null)
  const [email2faVerifiedIp, setEmail2faVerifiedIp] = useState<string | null>(null)
  const [email2faExpiresAt, setEmail2faExpiresAt] = useState<string | null>(null)
  const [mfaChecking, setMfaChecking] = useState(false)
  const [isPasswordRecovery, setIsPasswordRecovery] = useState(initialUrlState.isRecovery)
  const [authUrlError, setAuthUrlError] = useState<string | null>(initialUrlState.urlError)
  const [idleWarningSeconds, setIdleWarningSeconds] = useState<number | null>(null)
  const [idleLogoutNotice, setIdleLogoutNotice] = useState<string | null>(null)

  const signingOutExpiredRef = useRef(false)
  const lastMfaCheckRef = useRef<number>(0)
  const loadedProfileUserIdRef = useRef<string | null>(null)
  const currentUserIdRef = useRef<string | null>(null)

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
    clearSessionStartedAt()
    loadedProfileUserIdRef.current = null
    currentUserIdRef.current = null
    setIdleWarningSeconds(null)
    await supabase.auth.signOut()
    setSession(null)
    setProfile(null)
    setClinic(null)
    setMfaRequired(false)
    setMfaEnabled(false)
    setEmail2faRequired(false)
    setEmail2faEnabled(false)
    setTwoFactorRequired(false)
    setEmail2faReason(null)
    setEmail2faCurrentIp(null)
    setEmail2faVerifiedIp(null)
    setEmail2faExpiresAt(null)
    setIsPasswordRecovery(false)
  }, [])

  const resetIdleTimer = useCallback(() => {
    setIdleWarningSeconds(null)
  }, [])

  const clearIdleLogoutNotice = useCallback(() => {
    setIdleLogoutNotice(null)
  }, [])

  const refreshMfaStatus = useCallback(async () => {
    lastMfaCheckRef.current = Date.now()
    try {
      const wantsEnableEmail2fa =
        typeof window !== 'undefined' &&
        new URLSearchParams(window.location.search).get('enable-email-2fa') === '1'

      const [aalRes, emailRes] = await Promise.all([
        supabase.auth.mfa.getAuthenticatorAssuranceLevel(),
        supabase.rpc('get_email_2fa_status'),
      ])

      let needsMfa = false
      let hasMfa = false
      if (!aalRes.error && aalRes.data) {
        needsMfa = aalRes.data.nextLevel === 'aal2' && aalRes.data.currentLevel !== 'aal2'
        hasMfa = aalRes.data.nextLevel === 'aal2' || aalRes.data.currentLevel === 'aal2'
        setMfaRequired(needsMfa)
        setMfaEnabled(hasMfa)
      } else {
        setMfaRequired(false)
        setMfaEnabled(false)
      }

      let hasEmail = false
      let needsEmail = false
      if (!emailRes.error && emailRes.data && typeof emailRes.data === 'object') {
        const st = emailRes.data as {
          enabled?: boolean
          verified?: boolean
          required?: boolean
          has_otp_amr?: boolean
          reason?: Email2faReason
          current_ip?: string | null
          verified_ip?: string | null
          expires_at?: string | null
        }

        // Complete email-2FA activation if user clicked the magic/OTP confirmation link
        if (wantsEnableEmail2fa && st.has_otp_amr && !st.enabled) {
          const { data: activated } = await supabase.rpc('mark_email_2fa_verified', {
            p_enable: true,
          })
          window.history.replaceState({}, document.title, window.location.pathname)
          const actObj = (activated ?? {}) as {
            enabled?: boolean
            required?: boolean
            reason?: Email2faReason
            current_ip?: string | null
            verified_ip?: string | null
            expires_at?: string | null
          }
          hasEmail = Boolean(actObj.enabled ?? true)
          needsEmail = Boolean(actObj.required ?? false)
          setEmail2faEnabled(hasEmail)
          setEmail2faRequired(needsEmail)
          setEmail2faReason(actObj.reason ?? 'verified')
          setEmail2faCurrentIp(actObj.current_ip ?? st.current_ip ?? null)
          setEmail2faVerifiedIp(actObj.verified_ip ?? st.current_ip ?? null)
          setEmail2faExpiresAt(actObj.expires_at ?? null)
          writeSessionStartedAt(Date.now())
        } else {
          if (wantsEnableEmail2fa && typeof window !== 'undefined') {
            window.history.replaceState({}, document.title, window.location.pathname)
          }
          hasEmail = Boolean(st.enabled)
          needsEmail = Boolean(st.required)
          setEmail2faEnabled(hasEmail)
          setEmail2faRequired(needsEmail)
          setEmail2faReason(st.reason ?? null)
          setEmail2faCurrentIp(st.current_ip ?? null)
          setEmail2faVerifiedIp(st.verified_ip ?? null)
          setEmail2faExpiresAt(st.expires_at ?? null)
        }
      } else {
        setEmail2faEnabled(false)
        setEmail2faRequired(false)
        setEmail2faReason(null)
        setEmail2faCurrentIp(null)
        setEmail2faVerifiedIp(null)
        setEmail2faExpiresAt(null)
      }

      // If multiple 2FA methods are enabled, verifying ANY ONE method (and binding IP/7d session) unlocks access.
      if (hasEmail) {
        setTwoFactorRequired(needsEmail)
      } else if (hasMfa) {
        setTwoFactorRequired(needsMfa)
      } else {
        setTwoFactorRequired(false)
      }
    } catch {
      setMfaRequired(false)
      setMfaEnabled(false)
      setEmail2faRequired(false)
      setEmail2faEnabled(false)
      setTwoFactorRequired(false)
      setEmail2faReason(null)
      setEmail2faCurrentIp(null)
      setEmail2faVerifiedIp(null)
      setEmail2faExpiresAt(null)
    }
  }, [])

  useEffect(() => {
    let mounted = true

    supabase.auth.getSession().then(async ({ data: { session: initialSession } }) => {
      if (!mounted) return

      // Enforce 7-day maximum session lifetime
      if (initialSession && !initialUrlState.isRecovery) {
        const startedAt = readSessionStartedAt()
        if (startedAt && Date.now() - startedAt >= SESSION_DURATION_MS) {
          clearSessionStartedAt()
          await supabase.auth.signOut()
          if (!mounted) return
          setSession(null)
          setProfile(null)
          setClinic(null)
          setMfaRequired(false)
          setMfaEnabled(false)
          setEmail2faRequired(false)
          setEmail2faEnabled(false)
          setTwoFactorRequired(false)
          setEmail2faReason(null)
          setEmail2faCurrentIp(null)
          setEmail2faVerifiedIp(null)
          setEmail2faExpiresAt(null)
          setIdleLogoutNotice(
            'Phiên đăng nhập 7 ngày đã hết hạn. Vui lòng đăng nhập và xác thực lại để tiếp tục.'
          )
          setLoading(false)
          return
        }
        if (!startedAt) {
          writeSessionStartedAt(Date.now())
        }
      }

      currentUserIdRef.current = initialSession?.user?.id ?? null
      setSession(initialSession)
      if (initialSession?.user) {
        await Promise.all([loadProfile(initialSession.user), refreshMfaStatus()])
      } else {
        setProfile(null)
        setClinic(null)
        setMfaRequired(false)
        setMfaEnabled(false)
        setEmail2faRequired(false)
        setEmail2faEnabled(false)
        setTwoFactorRequired(false)
        setEmail2faReason(null)
        setEmail2faCurrentIp(null)
        setEmail2faVerifiedIp(null)
        setEmail2faExpiresAt(null)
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
        clearSessionStartedAt()
        loadedProfileUserIdRef.current = null
        currentUserIdRef.current = null
        setIsPasswordRecovery(false)
        setIdleWarningSeconds(null)
        setMfaRequired(false)
        setMfaEnabled(false)
        setEmail2faRequired(false)
        setEmail2faEnabled(false)
        setTwoFactorRequired(false)
        setEmail2faReason(null)
        setEmail2faCurrentIp(null)
        setEmail2faVerifiedIp(null)
        setEmail2faExpiresAt(null)
        setMfaChecking(false)
      } else if (event === 'SIGNED_IN') {
        const nextUid = nextSession?.user?.id ?? null
        const isFreshLogin = currentUserIdRef.current !== nextUid
        currentUserIdRef.current = nextUid
        if (isFreshLogin) {
          // Only show the blocking MFA check splash on an actual new sign-in,
          // never when Supabase re-emits SIGNED_IN on tab focus/visibility change.
          writeSessionStartedAt(Date.now())
          setIdleWarningSeconds(null)
          setIdleLogoutNotice(null)
          setMfaChecking(true)
        }
      }
      setSession(nextSession)
      if (nextSession?.user) {
        currentUserIdRef.current = nextSession.user.id
        void loadProfile(nextSession.user)
        void refreshMfaStatus().finally(() => {
          if (mounted) setMfaChecking(false)
        })
      } else {
        loadedProfileUserIdRef.current = null
        currentUserIdRef.current = null
        setProfile(null)
        setClinic(null)
        setMfaRequired(false)
        setMfaEnabled(false)
        setEmail2faRequired(false)
        setEmail2faEnabled(false)
        setTwoFactorRequired(false)
        setEmail2faReason(null)
        setEmail2faCurrentIp(null)
        setEmail2faVerifiedIp(null)
        setEmail2faExpiresAt(null)
        setMfaChecking(false)
      }
      setLoading(false)
    })

    return () => {
      mounted = false
      subscription.unsubscribe()
    }
  }, [loadProfile, refreshMfaStatus, initialUrlState.isRecovery])

  const hasSession = Boolean(session)

  // Keep session valid for 7 days AND re-verify IP/2FA on focus, network reconnect, and periodic interval
  useEffect(() => {
    if (!hasSession || isPasswordRecovery) {
      setIdleWarningSeconds(null)
      return
    }

    signingOutExpiredRef.current = false
    if (!readSessionStartedAt()) {
      writeSessionStartedAt(Date.now())
    }

    const checkSessionAndIp = (forceIpCheck = false) => {
      if (signingOutExpiredRef.current) return
      const startedAt = readSessionStartedAt()
      if (startedAt && Date.now() - startedAt >= SESSION_DURATION_MS) {
        signingOutExpiredRef.current = true
        setIdleLogoutNotice(
          'Phiên đăng nhập 7 ngày đã hết hạn để bảo vệ dữ liệu phòng khám. Vui lòng đăng nhập lại.'
        )
        void signOut()
        return
      }

      const now = Date.now()
      if (forceIpCheck || now - lastMfaCheckRef.current >= IP_CHECK_THROTTLE_MS) {
        void refreshMfaStatus()
      }
    }

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        checkSessionAndIp(false)
      }
    }

    const handleFocus = () => {
      checkSessionAndIp(false)
    }

    const handleOnline = () => {
      // Network changed / reconnected -> immediately verify whether IP changed
      checkSessionAndIp(true)
    }

    document.addEventListener('visibilitychange', handleVisibilityChange)
    window.addEventListener('focus', handleFocus)
    window.addEventListener('online', handleOnline)

    const intervalId = window.setInterval(() => {
      checkSessionAndIp(true)
    }, IP_CHECK_INTERVAL_MS)

    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange)
      window.removeEventListener('focus', handleFocus)
      window.removeEventListener('online', handleOnline)
      window.clearInterval(intervalId)
    }
  }, [hasSession, isPasswordRecovery, signOut, refreshMfaStatus])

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
        permissions: getRolePermissions(profile?.role),
        mfaRequired,
        mfaEnabled,
        email2faRequired,
        email2faEnabled,
        twoFactorRequired,
        email2faReason,
        email2faCurrentIp,
        email2faVerifiedIp,
        email2faExpiresAt,
        mfaChecking,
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
        refreshMfaStatus,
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
