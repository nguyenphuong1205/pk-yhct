import { createContext, useContext, useEffect, useState, useCallback } from 'react'
import type { ReactNode } from 'react'
import type { Session, User } from '@supabase/supabase-js'
import { supabase } from '../lib/supabase'
import { translateAuthError } from '../lib/format'
import type { Clinic, Profile } from '../types/database'

interface AuthContextValue {
  session: Session | null
  user: User | null
  profile: Profile | null
  clinic: Clinic | null
  loading: boolean
  isPasswordRecovery: boolean
  authUrlError: string | null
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

export function AuthProvider({ children }: { children: ReactNode }) {
  const [initialUrlState] = useState(readInitialAuthUrlState)
  const [session, setSession] = useState<Session | null>(null)
  const [profile, setProfile] = useState<Profile | null>(null)
  const [clinic, setClinic] = useState<Clinic | null>(null)
  const [loading, setLoading] = useState(true)
  const [isPasswordRecovery, setIsPasswordRecovery] = useState(initialUrlState.isRecovery)
  const [authUrlError, setAuthUrlError] = useState<string | null>(initialUrlState.urlError)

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
    async (user: User) => {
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

      const fallbackName =
        (typeof user.user_metadata?.full_name === 'string' && user.user_metadata.full_name) ||
        user.email?.split('@')[0] ||
        'Bác sĩ YHCT'
      const fallbackClinic =
        (typeof user.user_metadata?.clinic_name === 'string' && user.user_metadata.clinic_name) ||
        'Phòng chẩn trị YHCT Minh Quân'

      const rawClinicId = user.user_metadata?.clinic_id
      const parsedClinicId =
        typeof rawClinicId === 'number'
          ? rawClinicId
          : typeof rawClinicId === 'string' && /^\d+$/.test(rawClinicId)
            ? Number(rawClinicId)
            : null

      const rawRole = user.user_metadata?.role
      const validRole =
        rawRole === 'Bác sĩ' || rawRole === 'Y sĩ' || rawRole === 'Quản lý' ? rawRole : 'Bác sĩ'

      const { data: created } = await supabase
        .from('profiles')
        .upsert(
          {
            id: user.id,
            full_name: fallbackName,
            role: validRole,
            clinic_id: parsedClinicId,
            clinic_name: fallbackClinic,
          },
          { onConflict: 'id' }
        )
        .select()
        .single()

      if (created) {
        setProfile(created)
        await loadClinic(created.clinic_id)
      }
    },
    [loadClinic]
  )

  useEffect(() => {
    let mounted = true

    supabase.auth.getSession().then(async ({ data: { session: initialSession } }) => {
      if (!mounted) return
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
      if (event === 'PASSWORD_RECOVERY') {
        setIsPasswordRecovery(true)
      } else if (event === 'SIGNED_OUT') {
        setIsPasswordRecovery(false)
      }
      setSession(nextSession)
      if (nextSession?.user) {
        void loadProfile(nextSession.user)
      } else {
        setProfile(null)
        setClinic(null)
      }
      setLoading(false)
    })

    return () => {
      mounted = false
      subscription.unsubscribe()
    }
  }, [loadProfile])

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
      await loadProfile(session.user)
    }
  }, [session, loadProfile])

  const signOut = useCallback(async () => {
    await supabase.auth.signOut()
    setSession(null)
    setProfile(null)
    setClinic(null)
    setIsPasswordRecovery(false)
  }, [])

  return (
    <AuthContext.Provider
      value={{
        session,
        user: session?.user ?? null,
        profile,
        clinic,
        loading,
        isPasswordRecovery,
        authUrlError,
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
