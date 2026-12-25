import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import {
  ArrowLeft,
  CheckCircle2,
  Clock,
  Eye,
  EyeOff,
  KeyRound,
  Leaf,
  Lock,
  Mail,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react'
import {
  getRememberMe,
  getRememberedEmail,
  setRememberMe,
  setRememberedEmail,
  supabase,
} from '../lib/supabase'
import { useAuth } from '../contexts/AuthContext'
import { PasswordChecklist } from '../components/PasswordChecklist'
import { checkLeakedPassword, translateAuthError, validateStrongPassword } from '../lib/format'
import type { Clinic } from '../types/database'

type AuthMode = 'login' | 'reset' | 'update-password'

interface AuthPageProps {
  onPasswordResetSuccess?: () => void
}

export function AuthPage({ onPasswordResetSuccess }: AuthPageProps) {
  const {
    user,
    isPasswordRecovery,
    authUrlError,
    idleLogoutNotice,
    clearIdleLogoutNotice,
    clearPasswordRecovery,
    clearAuthUrlError,
    signOut,
  } = useAuth()

  const [mode, setMode] = useState<AuthMode>(() =>
    isPasswordRecovery ? 'update-password' : authUrlError ? 'reset' : 'login'
  )
  const [email, setEmail] = useState(() => getRememberedEmail())
  const [rememberMe, setRememberMeState] = useState(() => getRememberMe())
  const [password, setPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirmNewPassword, setConfirmNewPassword] = useState('')
  const [clinics, setClinics] = useState<Clinic[]>([])
  const [showPassword, setShowPassword] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(authUrlError)
  const [successMessage, setSuccessMessage] = useState<string | null>(null)
  const [resetSentTo, setResetSentTo] = useState<string | null>(null)
  const [resendCooldown, setResendCooldown] = useState(0)

  // Sync mode when PASSWORD_RECOVERY event arrives after initial render
  useEffect(() => {
    if (isPasswordRecovery) {
      setMode('update-password')
      setError(null)
      setSuccessMessage(null)
    }
  }, [isPasswordRecovery])

  // Sync URL error (e.g. expired recovery link)
  useEffect(() => {
    if (authUrlError) {
      setError(authUrlError)
      setMode('reset')
      clearAuthUrlError()
    }
  }, [authUrlError, clearAuthUrlError])

  // Resend cooldown timer
  useEffect(() => {
    if (resendCooldown <= 0) return
    const timer = window.setInterval(() => {
      setResendCooldown((prev) => (prev <= 1 ? 0 : prev - 1))
    }, 1000)
    return () => window.clearInterval(timer)
  }, [resendCooldown])

  useEffect(() => {
    let active = true
    supabase
      .from('clinics')
      .select('*')
      .eq('is_active', true)
      .order('name', { ascending: true })
      .then(({ data }) => {
        if (!active) return
        setClinics(data ?? [])
      })
    return () => {
      active = false
    }
  }, [])

  const primaryClinic = clinics[0] ?? null

  const switchMode = (next: AuthMode) => {
    setMode(next)
    setError(null)
    setSuccessMessage(null)
    if (next !== 'reset') {
      setResetSentTo(null)
    }
  }

  const sendResetEmail = async (targetEmail: string) => {
    setError(null)
    setSuccessMessage(null)
    setSubmitting(true)
    try {
      const { error: resetErr } = await supabase.auth.resetPasswordForEmail(targetEmail, {
        redirectTo: window.location.origin,
      })
      if (resetErr) throw resetErr
      setResetSentTo(targetEmail)
      setResendCooldown(60)
      setSuccessMessage(
        `Đã gửi liên kết đặt lại mật khẩu đến ${targetEmail}. Vui lòng kiểm tra hộp thư đến (hoặc mục Thư rác/Spam) và nhấn vào đường dẫn để tạo mật khẩu mới.`
      )
    } catch (err) {
      setError(
        translateAuthError(
          err instanceof Error ? err.message : 'Không thể gửi email đặt lại mật khẩu.'
        )
      )
    } finally {
      setSubmitting(false)
    }
  }

  const handleCancelRecovery = async () => {
    setSubmitting(true)
    try {
      await signOut()
      clearPasswordRecovery()
      setNewPassword('')
      setConfirmNewPassword('')
      switchMode('login')
    } finally {
      setSubmitting(false)
    }
  }

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    setError(null)
    setSuccessMessage(null)

    if (mode === 'update-password') {
      const pwdError = validateStrongPassword(newPassword)
      if (pwdError) {
        setError(pwdError)
        return
      }
      if (newPassword !== confirmNewPassword) {
        setError('Mật khẩu xác nhận không khớp.')
        return
      }

      setSubmitting(true)
      try {
        const leakedErr = await checkLeakedPassword(newPassword)
        if (leakedErr) {
          setError(leakedErr)
          return
        }

        const { error: updateErr } = await supabase.auth.updateUser({
          password: newPassword,
        })
        if (updateErr) throw updateErr

        setNewPassword('')
        setConfirmNewPassword('')
        clearPasswordRecovery()
        onPasswordResetSuccess?.()
      } catch (err) {
        setError(
          translateAuthError(
            err instanceof Error ? err.message : 'Không thể cập nhật mật khẩu mới.'
          )
        )
      } finally {
        setSubmitting(false)
      }
      return
    }

    if (!email.trim()) {
      setError('Vui lòng nhập địa chỉ email.')
      return
    }

    if (mode === 'reset') {
      await sendResetEmail(email.trim())
      return
    }

    if (!password) {
      setError('Vui lòng nhập mật khẩu.')
      return
    }

    // Login
    setSubmitting(true)
    clearIdleLogoutNotice()
    setRememberMe(rememberMe)
    setRememberedEmail(rememberMe ? email.trim() : null)
    try {
      const { error: signInErr } = await supabase.auth.signInWithPassword({
        email: email.trim(),
        password,
      })
      if (signInErr) throw signInErr
    } catch (err) {
      setError(translateAuthError(err instanceof Error ? err.message : 'Đăng nhập thất bại.'))
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="flex min-h-screen bg-[#F6F8F5]">
      {/* Left Brand Panel (Desktop) */}
      <div className="relative hidden w-[46%] flex-col justify-between overflow-hidden bg-gradient-to-br from-emerald-950 via-emerald-900 to-teal-900 p-12 text-white lg:flex">
        <div className="pointer-events-none absolute -right-24 -top-24 h-96 w-96 rounded-full bg-emerald-400/10 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-24 -left-24 h-96 w-96 rounded-full bg-amber-300/10 blur-3xl" />

        {/* Subtle Watermark Lotus Emblem */}
        <svg
          aria-hidden="true"
          viewBox="0 0 400 400"
          fill="none"
          className="pointer-events-none absolute -bottom-16 -right-14 h-[460px] w-[460px] select-none text-emerald-100 xl:h-[520px] xl:w-[520px]"
        >
          {/* Decorative Halo Rings */}
          <circle
            cx="200"
            cy="205"
            r="176"
            stroke="currentColor"
            strokeWidth="1"
            strokeOpacity="0.1"
          />
          <circle
            cx="200"
            cy="205"
            r="158"
            stroke="currentColor"
            strokeWidth="1"
            strokeDasharray="4 8"
            strokeOpacity="0.12"
          />

          {/* Outer Petals (±76°) */}
          <path
            d="M200 120 C226 160 232 222 200 268 C168 222 174 160 200 120 Z"
            transform="rotate(-74 200 268)"
            fill="currentColor"
            fillOpacity="0.04"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeOpacity="0.16"
          />
          <path
            d="M200 120 C226 160 232 222 200 268 C168 222 174 160 200 120 Z"
            transform="rotate(74 200 268)"
            fill="currentColor"
            fillOpacity="0.04"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeOpacity="0.16"
          />

          {/* Middle Petals (±48°) */}
          <path
            d="M200 94 C232 144 238 214 200 268 C162 214 168 144 200 94 Z"
            transform="rotate(-48 200 268)"
            fill="currentColor"
            fillOpacity="0.06"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeOpacity="0.18"
          />
          <path
            d="M200 94 C232 144 238 214 200 268 C162 214 168 144 200 94 Z"
            transform="rotate(48 200 268)"
            fill="currentColor"
            fillOpacity="0.06"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeOpacity="0.18"
          />

          {/* Inner Petals (±24°) */}
          <path
            d="M200 80 C234 134 240 210 200 268 C160 210 166 134 200 80 Z"
            transform="rotate(-24 200 268)"
            fill="currentColor"
            fillOpacity="0.07"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeOpacity="0.2"
          />
          <path
            d="M200 80 C234 134 240 210 200 268 C160 210 166 134 200 80 Z"
            transform="rotate(24 200 268)"
            fill="currentColor"
            fillOpacity="0.07"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeOpacity="0.2"
          />

          {/* Center Main Petal */}
          <path
            d="M200 66 C238 126 244 206 200 268 C156 206 162 126 200 66 Z"
            fill="currentColor"
            fillOpacity="0.09"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeOpacity="0.24"
          />
          {/* Subtle Center Vein */}
          <path
            d="M200 96 L200 256"
            stroke="currentColor"
            strokeWidth="1.1"
            strokeOpacity="0.15"
            strokeLinecap="round"
          />

          {/* Lotus Base & Gentle Water Ripples */}
          <path
            d="M126 278 Q200 302 274 278"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeOpacity="0.2"
            strokeLinecap="round"
          />
          <path
            d="M104 298 Q200 320 296 298"
            stroke="currentColor"
            strokeWidth="1.3"
            strokeOpacity="0.14"
            strokeLinecap="round"
          />
          <path
            d="M142 318 Q200 332 258 318"
            stroke="currentColor"
            strokeWidth="1.1"
            strokeOpacity="0.11"
            strokeLinecap="round"
          />
        </svg>

        <div className="relative flex items-center gap-3.5">
          <img
            src={primaryClinic?.logo_url || '/logo-minh-quan.jpg'}
            alt="Logo Minh Quân Care"
            className="h-14 w-14 rounded-full bg-white object-cover p-0.5 shadow-md ring-2 ring-white/30"
          />
          <div>
            <p className="text-xl font-extrabold tracking-tight">Minh Quân Care</p>
            <p className="text-xs text-emerald-200/85">
              {primaryClinic?.name || 'Phòng chẩn trị YHCT Minh Quân'}
            </p>
          </div>
        </div>

        <div className="relative space-y-6">
          <div className="inline-flex items-center gap-2 rounded-full bg-white/10 px-3.5 py-1.5 text-xs font-medium text-emerald-100 ring-1 ring-white/15">
            <Leaf className="h-3.5 w-3.5 text-emerald-300" />
            Tinh hoa Đông y — Quản trị hiện đại
          </div>
          <h2 className="text-3xl font-bold leading-tight tracking-tight xl:text-4xl">
            Quản lý bệnh án, lịch hẹn và bốc thuốc thang chuẩn xác
          </h2>
          <p className="max-w-md text-sm leading-relaxed text-emerald-100/80">
            Theo dõi tứ chẩn, thể chất YHCT, kê đơn vị thuốc theo thang, quản lý kho dược liệu và
            liệu trình châm cứu — bảo mật tuyệt đối trên nền tảng Supabase.
          </p>

          <div className="grid grid-cols-1 gap-3 pt-2">
            {[
              'Bệnh án Tứ chẩn & biện chứng luận trị chuyên sâu',
              'Quản lý kho vị thuốc Đông y & cảnh báo tồn kho thấp',
              'Xác thực an toàn & đồng bộ dữ liệu phòng khám (RLS)',
            ].map((item) => (
              <div key={item} className="flex items-center gap-2.5 text-sm text-emerald-50/90">
                <CheckCircle2 className="h-4.5 w-4.5 shrink-0 text-emerald-300" />
                <span>{item}</span>
              </div>
            ))}
          </div>
        </div>

        <div className="relative flex items-center gap-2 text-xs text-emerald-200/75">
          <ShieldCheck className="h-4 w-4 text-emerald-300" />
          Yêu cầu đăng nhập để truy cập dữ liệu phòng khám
        </div>
      </div>

      {/* Right Auth Form Panel */}
      <div className="flex flex-1 flex-col items-center justify-center px-4 py-10 sm:px-8">
        <div className="w-full max-w-md">
          {/* Mobile Brand Header */}
          <div className="mb-8 flex flex-col items-center text-center lg:hidden">
            <img
              src={primaryClinic?.logo_url || '/logo-minh-quan.jpg'}
              alt="Logo Minh Quân Care"
              className="mb-3 h-18 w-18 rounded-full bg-white object-cover p-0.5 shadow-md ring-1 ring-stone-200"
            />
            <h1 className="text-xl font-extrabold tracking-tight text-emerald-800">
              Minh Quân Care
            </h1>
            <p className="mt-1 text-sm text-stone-500">
              {primaryClinic?.name || 'Phòng chẩn trị YHCT Minh Quân'}
            </p>
          </div>

          <div className="rounded-2xl bg-white p-6 shadow-sm ring-1 ring-stone-200/80 sm:p-8">
            <div className="mb-6">
              {mode === 'update-password' && (
                <div className="mb-3 inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-800 ring-1 ring-emerald-200">
                  <KeyRound className="h-3.5 w-3.5" />
                  Khôi phục tài khoản
                </div>
              )}
              <h2 className="text-xl font-bold text-stone-900">
                {mode === 'login' && 'Đăng nhập Minh Quân Care'}
                {mode === 'reset' && 'Quên mật khẩu'}
                {mode === 'update-password' && 'Đặt lại mật khẩu mới'}
              </h2>
              <p className="mt-1 text-sm text-stone-500">
                {mode === 'login' &&
                  'Đăng nhập bằng tài khoản được phòng khám cấp để truy cập dữ liệu.'}
                {mode === 'reset' &&
                  'Nhập email đăng nhập của bạn để nhận liên kết tạo mật khẩu mới.'}
                {mode === 'update-password' &&
                  (user?.email
                    ? `Nhập mật khẩu mới cho tài khoản ${user.email}.`
                    : 'Nhập mật khẩu mới cho tài khoản của bạn.')}
              </p>
            </div>

            {mode === 'login' && idleLogoutNotice && !error && (
              <div className="mb-5 flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
                <Clock className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                <span>{idleLogoutNotice}</span>
              </div>
            )}

            {error && (
              <div className="mb-5 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
                {error}
              </div>
            )}

            {successMessage && (
              <div className="mb-5 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
                <p>{successMessage}</p>
                {mode === 'reset' && resetSentTo && (
                  <div className="mt-3 flex items-center justify-between gap-2 border-t border-emerald-200/70 pt-2.5 text-xs">
                    <span className="text-emerald-700">Không nhận được email?</span>
                    <button
                      type="button"
                      disabled={submitting || resendCooldown > 0}
                      onClick={() => void sendResetEmail(resetSentTo)}
                      className="inline-flex items-center gap-1 font-semibold text-emerald-800 hover:underline disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      <RefreshCw className="h-3.5 w-3.5" />
                      {resendCooldown > 0 ? `Gửi lại (${resendCooldown}s)` : 'Gửi lại liên kết'}
                    </button>
                  </div>
                )}
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-4">
              {mode === 'update-password' ? (
                <>
                  <div>
                    <label className="mb-1.5 block text-sm font-medium text-stone-700">
                      Mật khẩu mới <span className="text-rose-500">*</span>
                    </label>
                    <div className="relative">
                      <Lock className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-stone-400" />
                      <input
                        type={showPassword ? 'text' : 'password'}
                        required
                        minLength={8}
                        autoComplete="new-password"
                        value={newPassword}
                        onChange={(e) => setNewPassword(e.target.value)}
                        placeholder="Ít nhất 8 ký tự (hoa, thường, số, ký tự đặc biệt)"
                        className="w-full rounded-xl border border-stone-200 bg-white py-2.5 pl-10 pr-10 text-sm text-stone-900 outline-none transition focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((prev) => !prev)}
                        aria-label={showPassword ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-stone-400 hover:text-stone-600"
                      >
                        {showPassword ? (
                          <EyeOff className="h-4 w-4" />
                        ) : (
                          <Eye className="h-4 w-4" />
                        )}
                      </button>
                    </div>
                    <PasswordChecklist password={newPassword} />
                  </div>

                  <div>
                    <label className="mb-1.5 block text-sm font-medium text-stone-700">
                      Xác nhận mật khẩu mới <span className="text-rose-500">*</span>
                    </label>
                    <div className="relative">
                      <Lock className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-stone-400" />
                      <input
                        type={showPassword ? 'text' : 'password'}
                        required
                        minLength={8}
                        autoComplete="new-password"
                        value={confirmNewPassword}
                        onChange={(e) => setConfirmNewPassword(e.target.value)}
                        placeholder="Nhập lại mật khẩu mới"
                        className="w-full rounded-xl border border-stone-200 bg-white py-2.5 pl-10 pr-3.5 text-sm text-stone-900 outline-none transition focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15"
                      />
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={submitting}
                    className="mt-2 flex w-full items-center justify-center rounded-xl bg-emerald-700 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    {submitting ? 'Đang lưu...' : 'Lưu'}
                  </button>

                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => void handleCancelRecovery()}
                    className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-stone-200 bg-white px-4 py-2.5 text-sm font-medium text-stone-700 transition hover:bg-stone-50 disabled:opacity-60"
                  >
                    <ArrowLeft className="h-4 w-4" />
                    Hủy và quay lại đăng nhập
                  </button>
                </>
              ) : (
                <>
                  <div>
                    <label className="mb-1.5 block text-sm font-medium text-stone-700">
                      Email <span className="text-rose-500">*</span>
                    </label>
                    <div className="relative">
                      <Mail className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-stone-400" />
                      <input
                        type="email"
                        required
                        autoComplete="email"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="bacsi@phongkhamyhct.vn"
                        className="w-full rounded-xl border border-stone-200 bg-white py-2.5 pl-10 pr-3.5 text-sm text-stone-900 outline-none transition focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15"
                      />
                    </div>
                  </div>

                  {mode === 'login' && (
                    <div>
                      <div className="mb-1.5 flex items-center justify-between">
                        <label className="text-sm font-medium text-stone-700">
                          Mật khẩu <span className="text-rose-500">*</span>
                        </label>
                        <button
                          type="button"
                          onClick={() => switchMode('reset')}
                          className="text-xs font-medium text-emerald-700 hover:text-emerald-800 hover:underline"
                        >
                          Quên mật khẩu?
                        </button>
                      </div>
                      <div className="relative">
                        <Lock className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-stone-400" />
                        <input
                          type={showPassword ? 'text' : 'password'}
                          required
                          autoComplete="current-password"
                          value={password}
                          onChange={(e) => setPassword(e.target.value)}
                          placeholder="Nhập mật khẩu đăng nhập"
                          className="w-full rounded-xl border border-stone-200 bg-white py-2.5 pl-10 pr-10 text-sm text-stone-900 outline-none transition focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15"
                        />
                        <button
                          type="button"
                          onClick={() => setShowPassword((prev) => !prev)}
                          aria-label={showPassword ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                          className="absolute right-3 top-1/2 -translate-y-1/2 text-stone-400 hover:text-stone-600"
                        >
                          {showPassword ? (
                            <EyeOff className="h-4 w-4" />
                          ) : (
                            <Eye className="h-4 w-4" />
                          )}
                        </button>
                      </div>

                      <div className="mt-3 flex items-center justify-between gap-2">
                        <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-stone-600 select-none">
                          <input
                            type="checkbox"
                            checked={rememberMe}
                            onChange={(e) => setRememberMeState(e.target.checked)}
                            className="h-4 w-4 rounded border-stone-300 text-emerald-700 focus:ring-emerald-600"
                          />
                          <span>Ghi nhớ đăng nhập (lưu phiên 7 ngày)</span>
                        </label>

                      </div>
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={submitting || (mode === 'reset' && resendCooldown > 0 && resetSentTo === email.trim())}
                    className="mt-2 flex w-full items-center justify-center rounded-xl bg-emerald-700 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    {submitting
                      ? 'Đang xử lý...'
                      : mode === 'login'
                        ? 'Đăng nhập vào hệ thống'
                        : resendCooldown > 0 && resetSentTo === email.trim()
                          ? `Đã gửi liên kết (${resendCooldown}s)`
                          : 'Gửi liên kết đặt lại mật khẩu'}
                  </button>

                  {mode === 'login' && (
                    <p className="pt-1 text-center text-xs text-stone-500">
                      Chưa có tài khoản? Liên hệ{' '}
                      <strong className="font-semibold text-stone-700">Quản lý phòng khám</strong>{' '}
                      để được cấp tài khoản đăng nhập.
                    </p>
                  )}

                  {mode === 'reset' && (
                    <button
                      type="button"
                      onClick={() => switchMode('login')}
                      className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-stone-200 bg-white px-4 py-2.5 text-sm font-medium text-stone-700 transition hover:bg-stone-50"
                    >
                      <ArrowLeft className="h-4 w-4" />
                      Quay lại đăng nhập
                    </button>
                  )}
                </>
              )}
            </form>
          </div>
        </div>
      </div>
    </div>
  )
}
