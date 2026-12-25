import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Clock,
  KeyRound,
  LogOut,
  Mail,
  Send,
  ShieldCheck,
  Smartphone,
} from 'lucide-react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../contexts/AuthContext'
import { translateAuthError } from '../lib/format'

function maskEmail(email: string | undefined | null): string {
  const s = (email ?? '').trim()
  const at = s.indexOf('@')
  if (at <= 2) return s
  return `${s.slice(0, 2)}${'•'.repeat(Math.min(6, at - 2))}${s.slice(at)}`
}

export function MfaVerifyScreen() {
  const {
    user,
    clinic,
    mfaEnabled,
    email2faEnabled,
    email2faReason,
    email2faCurrentIp,
    email2faVerifiedIp,
    refreshMfaStatus,
    signOut,
  } = useAuth()

  const hasBothMethods = mfaEnabled && email2faEnabled
  const [selectedMode, setSelectedMode] = useState<'totp' | 'email'>(() =>
    mfaEnabled ? 'totp' : 'email'
  )

  useEffect(() => {
    if (mfaEnabled && !email2faEnabled) {
      setSelectedMode('totp')
    } else if (!mfaEnabled && email2faEnabled) {
      setSelectedMode('email')
    }
  }, [mfaEnabled, email2faEnabled])

  const mode: 'totp' | 'email' = hasBothMethods
    ? selectedMode
    : mfaEnabled
      ? 'totp'
      : 'email'

  const [code, setCode] = useState('')
  const [verifying, setVerifying] = useState(false)
  const [sendingEmail, setSendingEmail] = useState(false)
  const [emailSent, setEmailSent] = useState(false)
  const [cooldown, setCooldown] = useState(0)
  const [error, setError] = useState<string | null>(null)
  const [info, setInfo] = useState<string | null>(null)

  useEffect(() => {
    setCode('')
    setError(null)
    setInfo(null)
  }, [mode])

  useEffect(() => {
    if (cooldown <= 0) return
    const timer = window.setInterval(() => {
      setCooldown((prev) => (prev <= 1 ? 0 : prev - 1))
    }, 1000)
    return () => window.clearInterval(timer)
  }, [cooldown])

  const handleSendEmailOtp = async () => {
    const email = user?.email?.trim()
    if (!email) {
      setError('Không tìm thấy địa chỉ email của tài khoản hiện tại.')
      return
    }
    setSendingEmail(true)
    setError(null)
    setInfo(null)
    try {
      const { error: otpErr } = await supabase.auth.signInWithOtp({
        email,
        options: {
          shouldCreateUser: false,
          emailRedirectTo: window.location.origin,
        },
      })
      if (otpErr) throw otpErr
      setEmailSent(true)
      setCooldown(60)
      setInfo(
        `Đã gửi mã xác thực OTP đến ${maskEmail(email)}. Kiểm tra hộp thư đến (hoặc Spam) để nhập mã OTP hoặc nhấn vào liên kết xác nhận.`
      )
    } catch (err) {
      setError(
        translateAuthError(
          err instanceof Error ? err.message : 'Không thể gửi mã OTP qua Email.'
        )
      )
    } finally {
      setSendingEmail(false)
    }
  }

  const handleVerifyTotp = async (e: FormEvent) => {
    e.preventDefault()
    const cleanCode = code.replace(/\s+/g, '').trim()
    if (!/^\d{6}$/.test(cleanCode)) {
      setError('Vui lòng nhập đủ 6 chữ số từ ứng dụng xác thực (Authenticator).')
      return
    }
    setVerifying(true)
    setError(null)
    try {
      const { data: factorsData, error: listErr } = await supabase.auth.mfa.listFactors()
      if (listErr) throw listErr
      const totpFactor = factorsData?.totp?.find((f) => f.status === 'verified')
      if (!totpFactor) {
        throw new Error('Không tìm thấy thiết bị xác thực 2 lớp nào đang hoạt động.')
      }

      const { error: verifyErr } = await supabase.auth.mfa.challengeAndVerify({
        factorId: totpFactor.id,
        code: cleanCode,
      })
      if (verifyErr) {
        throw new Error('Mã xác thực 6 số không đúng hoặc đã hết hạn. Vui lòng thử lại.')
      }

      if (email2faEnabled) {
        const { error: markErr } = await supabase.rpc('mark_email_2fa_verified', {
          p_enable: null,
        })
        if (markErr) throw markErr
      }

      await refreshMfaStatus()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Xác thực 2 lớp thất bại.')
    } finally {
      setVerifying(false)
    }
  }

  const handleVerifyEmailOtp = async (e: FormEvent) => {
    e.preventDefault()
    const email = user?.email?.trim()
    const cleanCode = code.replace(/\s+/g, '').trim()
    if (!email) {
      setError('Không tìm thấy email tài khoản.')
      return
    }
    if (!/^\d{6,8}$/.test(cleanCode)) {
      setError('Vui lòng nhập mã OTP (6 hoặc 8 chữ số) được gửi tới email của bạn.')
      return
    }
    setVerifying(true)
    setError(null)
    try {
      const { error: verifyErr } = await supabase.auth.verifyOtp({
        email,
        token: cleanCode,
        type: 'email',
      })
      if (verifyErr) {
        throw new Error('Mã OTP Email không đúng hoặc đã hết hạn. Vui lòng kiểm tra lại.')
      }

      const { error: markErr } = await supabase.rpc('mark_email_2fa_verified', {
        p_enable: null,
      })
      if (markErr) throw markErr

      await refreshMfaStatus()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Xác thực OTP Email thất bại.')
    } finally {
      setVerifying(false)
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-gradient-to-br from-emerald-950 via-emerald-900 to-stone-900 p-4">
      <div className="w-full max-w-md rounded-3xl bg-white p-7 shadow-2xl ring-1 ring-white/10">
        <div className="mb-5 flex flex-col items-center text-center">
          <div className="mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200">
            {mode === 'totp' ? (
              <ShieldCheck className="h-7 w-7" />
            ) : (
              <Mail className="h-7 w-7" />
            )}
          </div>
          <h1 className="text-lg font-extrabold text-stone-900">
            {hasBothMethods
              ? 'Xác thực 2 lớp (2FA)'
              : mode === 'totp'
                ? 'Xác thực 2 lớp (Authenticator)'
                : 'Xác thực 2 lớp qua OTP Email'}
          </h1>
          <p className="mt-1 text-xs leading-relaxed text-stone-500">
            {clinic?.name || 'Minh Quân Care'} •{' '}
            <strong className="text-stone-700">{maskEmail(user?.email)}</strong>
          </p>
        </div>

        {email2faReason === 'new_ip' && (
          <div className="mb-4 flex items-start gap-2.5 rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-950">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
            <div className="space-y-0.5">
              <p className="font-bold">Phát hiện truy cập từ địa chỉ IP lạ</p>
              <p className="leading-relaxed text-amber-900">
                {email2faCurrentIp ? (
                  <>
                    IP hiện tại: <code className="font-mono font-semibold">{email2faCurrentIp}</code>
                    {email2faVerifiedIp ? (
                      <>
                        {' '}
                        (đã xác thực trước đó:{' '}
                        <code className="font-mono">{email2faVerifiedIp}</code>)
                      </>
                    ) : null}
                    .{' '}
                  </>
                ) : null}
                Vui lòng xác thực lại để tiếp tục.
              </p>
            </div>
          </div>
        )}

        {email2faReason === 'session_expired' && (
          <div className="mb-4 flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-950">
            <Clock className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
            <div className="space-y-0.5">
              <p className="font-bold">Phiên xác thực 2 lớp (7 ngày) đã hết hạn</p>
              <p className="leading-relaxed text-amber-900">
                Vui lòng xác thực lại để gia hạn phiên làm việc trong 7 ngày tới.
              </p>
            </div>
          </div>
        )}

        {hasBothMethods && (
          <div className="mb-4 space-y-1.5">
            <p className="text-[11px] font-semibold text-stone-500">
              Chọn phương thức xác thực 2 lớp:
            </p>
            <div className="grid grid-cols-2 gap-2 rounded-2xl bg-stone-100 p-1">
              <button
                type="button"
                onClick={() => setSelectedMode('totp')}
                className={`flex items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold transition ${
                  mode === 'totp'
                    ? 'bg-white text-emerald-800 shadow-xs ring-1 ring-emerald-200'
                    : 'text-stone-600 hover:text-stone-900'
                }`}
              >
                <Smartphone className="h-3.5 w-3.5" />
                Authenticator
              </button>
              <button
                type="button"
                onClick={() => setSelectedMode('email')}
                className={`flex items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold transition ${
                  mode === 'email'
                    ? 'bg-white text-emerald-800 shadow-xs ring-1 ring-emerald-200'
                    : 'text-stone-600 hover:text-stone-900'
                }`}
              >
                <Mail className="h-3.5 w-3.5" />
                OTP Email
              </button>
            </div>
          </div>
        )}

        {mode === 'totp' ? (
          <form onSubmit={handleVerifyTotp} className="space-y-4">
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-stone-700">
                Nhập mã OTP 6 chữ số từ Google / Microsoft Authenticator
              </label>
              <div className="relative">
                <KeyRound className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-stone-400" />
                <input
                  type="text"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  autoFocus
                  maxLength={6}
                  value={code}
                  onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  placeholder="000000"
                  className="w-full rounded-xl border border-stone-200 py-3 pl-10 pr-4 text-center font-mono text-xl font-bold tracking-[0.4em] text-stone-900 outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-100"
                />
              </div>
              {email2faEnabled && (
                <p className="mt-1.5 text-[11px] text-stone-500">
                  Sau khi xác thực, phiên sẽ được lưu <strong>7 ngày</strong> cho địa chỉ IP hiện
                  tại.
                </p>
              )}
            </div>

            {error && (
              <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-700">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={verifying || code.length < 6}
              className="w-full rounded-xl bg-emerald-700 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-emerald-800 disabled:opacity-60"
            >
              {verifying ? 'Đang xác thực...' : 'Xác nhận & Tiếp tục'}
            </button>
          </form>
        ) : (
          <form onSubmit={handleVerifyEmailOtp} className="space-y-4">
            <div className="rounded-xl border border-stone-200 bg-stone-50/80 p-3.5 text-xs text-stone-600">
              <p className="leading-relaxed">
                Nhấn nút bên dưới để nhận mã OTP xác thực 2 lớp gửi về email{' '}
                <strong className="text-stone-900">{maskEmail(user?.email)}</strong>. Sau khi xác
                thực, phiên sẽ được lưu <strong>7 ngày</strong> cho địa chỉ IP hiện tại.
              </p>
              <button
                type="button"
                disabled={sendingEmail || cooldown > 0}
                onClick={() => void handleSendEmailOtp()}
                className="mt-2.5 inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-xs font-semibold text-emerald-800 transition hover:bg-emerald-100 disabled:opacity-60"
              >
                <Send className="h-3.5 w-3.5" />
                {sendingEmail
                  ? 'Đang gửi mã OTP...'
                  : cooldown > 0
                    ? `Gửi lại mã sau ${cooldown}s`
                    : emailSent
                      ? 'Gửi lại mã OTP về Email'
                      : 'Gửi mã OTP về Email'}
              </button>
            </div>

            {info && (
              <div className="flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs text-emerald-900">
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700" />
                <span>{info}</span>
              </div>
            )}

            <div>
              <label className="mb-1.5 block text-xs font-semibold text-stone-700">
                Nhập mã OTP (6–8 chữ số) trong email
              </label>
              <div className="relative">
                <KeyRound className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-stone-400" />
                <input
                  type="text"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={8}
                  value={code}
                  onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 8))}
                  placeholder="Nhập mã OTP"
                  className="w-full rounded-xl border border-stone-200 py-3 pl-10 pr-4 text-center font-mono text-xl font-bold tracking-[0.3em] text-stone-900 outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-100"
                />
              </div>
            </div>

            {error && (
              <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-700">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={verifying || code.length < 6}
              className="w-full rounded-xl bg-emerald-700 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-emerald-800 disabled:opacity-60"
            >
              {verifying ? 'Đang xác thực...' : 'Xác nhận & Đăng nhập'}
            </button>
          </form>
        )}

        <div className="mt-5 border-t border-stone-100 pt-4 text-center">
          <button
            type="button"
            onClick={() => void signOut()}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-stone-500 transition hover:text-rose-700"
          >
            <LogOut className="h-3.5 w-3.5" />
            Đăng xuất &amp; dùng tài khoản khác
          </button>
        </div>
      </div>
    </div>
  )
}
