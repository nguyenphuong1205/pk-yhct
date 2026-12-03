import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import {
  CheckCircle2,
  Eye,
  EyeOff,
  Leaf,
  Lock,
  Mail,
  ShieldCheck,
} from 'lucide-react'
import { supabase } from '../lib/supabase'
import { translateAuthError } from '../lib/format'
import type { Clinic } from '../types/database'

type AuthMode = 'login' | 'reset'

export function AuthPage() {
  const [mode, setMode] = useState<AuthMode>('login')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [clinics, setClinics] = useState<Clinic[]>([])
  const [showPassword, setShowPassword] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [successMessage, setSuccessMessage] = useState<string | null>(null)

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
  }

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    setError(null)
    setSuccessMessage(null)

    if (!email.trim()) {
      setError('Vui lòng nhập địa chỉ email.')
      return
    }

    if (mode === 'reset') {
      setSubmitting(true)
      try {
        const { error: resetErr } = await supabase.auth.resetPasswordForEmail(email.trim(), {
          redirectTo: window.location.origin,
        })
        if (resetErr) throw resetErr
        setSuccessMessage(
          'Đã gửi liên kết đặt lại mật khẩu đến email của bạn. Vui lòng kiểm tra hộp thư.'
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
      return
    }

    if (password.length < 6) {
      setError('Mật khẩu phải có ít nhất 6 ký tự.')
      return
    }

    // Login
    setSubmitting(true)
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

        <div className="relative flex items-center gap-3.5">
          <img
            src={primaryClinic?.logo_url || '/logo-minh-quan.jpg'}
            alt="Logo Phòng chẩn trị YHCT Minh Quân"
            className="h-14 w-14 rounded-full bg-white object-cover p-0.5 shadow-md ring-2 ring-white/30"
          />
          <div>
            <p className="text-lg font-bold tracking-tight">
              {primaryClinic?.name || 'Phòng chẩn trị YHCT Minh Quân'}
            </p>
            <p className="text-xs text-emerald-200/80">Hệ thống Quản lý Y học Cổ truyền</p>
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
              'Xác thực an toàn & phân quyền dữ liệu riêng biệt (RLS)',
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
              alt="Logo Phòng chẩn trị YHCT Minh Quân"
              className="mb-3 h-18 w-18 rounded-full bg-white object-cover p-0.5 shadow-md ring-1 ring-stone-200"
            />
            <h1 className="text-xl font-bold text-stone-900">
              {primaryClinic?.name || 'Phòng chẩn trị YHCT Minh Quân'}
            </h1>
            <p className="mt-1 text-sm text-stone-500">Hệ thống Quản lý Y học Cổ truyền</p>
          </div>

          <div className="rounded-2xl bg-white p-6 shadow-sm ring-1 ring-stone-200/80 sm:p-8">
            <div className="mb-6">
              <h2 className="text-xl font-bold text-stone-900">
                {mode === 'login' ? 'Đăng nhập hệ thống' : 'Khôi phục mật khẩu'}
              </h2>
              <p className="mt-1 text-sm text-stone-500">
                {mode === 'login'
                  ? 'Đăng nhập bằng tài khoản được phòng khám cấp để truy cập dữ liệu.'
                  : 'Nhập email đã đăng ký để nhận liên kết đặt lại mật khẩu.'}
              </p>
            </div>

            {error && (
              <div className="mb-5 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
                {error}
              </div>
            )}

            {successMessage && (
              <div className="mb-5 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
                {successMessage}
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-4">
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

              {mode !== 'reset' && (
                <div>
                  <div className="mb-1.5 flex items-center justify-between">
                    <label className="text-sm font-medium text-stone-700">
                      Mật khẩu <span className="text-rose-500">*</span>
                    </label>
                    {mode === 'login' && (
                      <button
                        type="button"
                        onClick={() => switchMode('reset')}
                        className="text-xs font-medium text-emerald-700 hover:text-emerald-800 hover:underline"
                      >
                        Quên mật khẩu?
                      </button>
                    )}
                  </div>
                  <div className="relative">
                    <Lock className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-stone-400" />
                    <input
                      type={showPassword ? 'text' : 'password'}
                      required
                      minLength={6}
                      autoComplete="current-password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Nhập mật khẩu (tối thiểu 6 ký tự)"
                      className="w-full rounded-xl border border-stone-200 bg-white py-2.5 pl-10 pr-10 text-sm text-stone-900 outline-none transition focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      aria-label={showPassword ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-stone-400 hover:text-stone-600"
                    >
                      {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                </div>
              )}

              <button
                type="submit"
                disabled={submitting}
                className="mt-2 flex w-full items-center justify-center rounded-xl bg-emerald-700 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {submitting
                  ? 'Đang xử lý...'
                  : mode === 'login'
                    ? 'Đăng nhập vào hệ thống'
                    : 'Gửi liên kết khôi phục'}
              </button>

              {mode === 'login' && (
                <p className="pt-1 text-center text-xs text-stone-500">
                  Chưa có tài khoản? Liên hệ <strong className="font-semibold text-stone-700">Quản lý phòng khám</strong> để được cấp tài khoản đăng nhập.
                </p>
              )}

              {mode === 'reset' && (
                <button
                  type="button"
                  onClick={() => switchMode('login')}
                  className="w-full rounded-xl border border-stone-200 bg-white px-4 py-2.5 text-sm font-medium text-stone-700 transition hover:bg-stone-50"
                >
                  Quay lại đăng nhập
                </button>
              )}
            </form>
          </div>
        </div>
      </div>
    </div>
  )
}
