import { useCallback, useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import {
  CheckCircle2,
  Copy,
  KeyRound,
  Mail,
  MapPin,
  Save,
  Send,
  ShieldCheck,
  ShieldOff,
  Smartphone,
  User,
} from 'lucide-react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../contexts/AuthContext'
import { STAFF_ROLES, formatDateTime, translateAuthError } from '../lib/format'
import type { Clinic } from '../types/database'

interface UserProfilePageProps {
  onNotify: (message: string, type?: 'success' | 'error') => void
}

interface EnrolledTotpFactor {
  id: string
  friendly_name?: string
  status: string
  created_at: string
}

export function UserProfilePage({ onNotify }: UserProfilePageProps) {
  const {
    user,
    profile,
    email2faEnabled,
    email2faCurrentIp,
    email2faVerifiedIp,
    email2faExpiresAt,
    refreshProfile,
    refreshMfaStatus,
  } = useAuth()
  const [clinics, setClinics] = useState<Clinic[]>([])
  const [loadingClinics, setLoadingClinics] = useState(true)
  const [fullName, setFullName] = useState('')
  const [role, setRole] = useState<string>('Bác sĩ')
  const [specialty, setSpecialty] = useState('')
  const [selectedClinicId, setSelectedClinicId] = useState('')
  const [phone, setPhone] = useState('')
  const [saving, setSaving] = useState(false)

  // 2FA qua OTP Email state
  const [pendingEmail2fa, setPendingEmail2fa] = useState(false)
  const [sendingEmailOtp, setSendingEmailOtp] = useState(false)
  const [verifyingEmailOtp, setVerifyingEmailOtp] = useState(false)
  const [disablingEmail2fa, setDisablingEmail2fa] = useState(false)
  const [emailOtpCode, setEmailOtpCode] = useState('')
  const [emailOtpCooldown, setEmailOtpCooldown] = useState(0)

  // 2FA / MFA (TOTP) state
  const [mfaFactors, setMfaFactors] = useState<EnrolledTotpFactor[]>([])
  const [loadingMfa, setLoadingMfa] = useState(true)
  const [enrollingMfa, setEnrollingMfa] = useState(false)
  const [verifyingMfa, setVerifyingMfa] = useState(false)
  const [disablingFactorId, setDisablingFactorId] = useState<string | null>(null)
  const [pendingEnroll, setPendingEnroll] = useState<{
    factorId: string
    qrCode: string
    secret: string
  } | null>(null)
  const [otpCode, setOtpCode] = useState('')

  const loadMfaFactors = useCallback(async () => {
    setLoadingMfa(true)
    try {
      const { data, error } = await supabase.auth.mfa.listFactors()
      if (!error && data) {
        const verified = (data.totp ?? []).filter((f) => f.status === 'verified')
        setMfaFactors(verified)
      }
    } finally {
      setLoadingMfa(false)
    }
  }, [])

  useEffect(() => {
    void loadMfaFactors()
  }, [loadMfaFactors])

  useEffect(() => {
    if (emailOtpCooldown <= 0) return
    const timer = window.setInterval(() => {
      setEmailOtpCooldown((prev) => (prev <= 1 ? 0 : prev - 1))
    }, 1000)
    return () => window.clearInterval(timer)
  }, [emailOtpCooldown])

  useEffect(() => {
    if (email2faEnabled && pendingEmail2fa) {
      setPendingEmail2fa(false)
      setEmailOtpCode('')
    }
  }, [email2faEnabled, pendingEmail2fa])

  const handleSendEnableEmail2faOtp = async () => {
    const email = user?.email?.trim()
    if (!email) {
      onNotify('Tài khoản hiện tại không có địa chỉ email.', 'error')
      return
    }
    setSendingEmailOtp(true)
    try {
      const { error } = await supabase.auth.signInWithOtp({
        email,
        options: {
          shouldCreateUser: false,
          emailRedirectTo: `${window.location.origin}?enable-email-2fa=1`,
        },
      })
      if (error) throw error
      setPendingEmail2fa(true)
      setEmailOtpCooldown(60)
      onNotify(
        `Đã gửi mã xác thực OTP tới ${email}. Kiểm tra hộp thư để nhập mã OTP hoặc bấm liên kết xác nhận.`
      )
    } catch (err) {
      onNotify(
        translateAuthError(
          err instanceof Error ? err.message : 'Không thể gửi mã OTP qua Email.'
        ),
        'error'
      )
    } finally {
      setSendingEmailOtp(false)
    }
  }

  const handleConfirmEnableEmail2fa = async (e: FormEvent) => {
    e.preventDefault()
    const email = user?.email?.trim()
    const clean = emailOtpCode.replace(/\s+/g, '').trim()
    if (!email) {
      onNotify('Không tìm thấy email tài khoản.', 'error')
      return
    }
    if (!/^\d{6,8}$/.test(clean)) {
      onNotify('Vui lòng nhập mã OTP (6 hoặc 8 chữ số) trong email.', 'error')
      return
    }
    setVerifyingEmailOtp(true)
    try {
      const { error: verifyErr } = await supabase.auth.verifyOtp({
        email,
        token: clean,
        type: 'email',
      })
      if (verifyErr) {
        throw new Error('Mã OTP Email không đúng hoặc đã hết hạn. Vui lòng kiểm tra lại.')
      }

      const { error: rpcErr } = await supabase.rpc('mark_email_2fa_verified', {
        p_enable: true,
      })
      if (rpcErr) throw rpcErr

      setPendingEmail2fa(false)
      setEmailOtpCode('')
      await Promise.all([refreshMfaStatus(), refreshProfile()])
      onNotify('Đã bật Xác thực 2 lớp qua OTP Email thành công!')
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : 'Xác thực OTP Email thất bại.',
        'error'
      )
    } finally {
      setVerifyingEmailOtp(false)
    }
  }

  const handleDisableEmail2fa = async () => {
    if (
      !window.confirm(
        'Xác nhận tắt Xác thực 2 lớp qua OTP Email cho tài khoản này?'
      )
    ) {
      return
    }
    setDisablingEmail2fa(true)
    try {
      const { error } = await supabase.rpc('disable_email_2fa')
      if (error) throw error
      await Promise.all([refreshMfaStatus(), refreshProfile()])
      onNotify('Đã tắt Xác thực 2 lớp qua OTP Email.')
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : 'Không thể tắt 2FA qua OTP Email.',
        'error'
      )
    } finally {
      setDisablingEmail2fa(false)
    }
  }

  const handleStartEnrollMfa = async () => {
    setEnrollingMfa(true)
    try {
      // Remove any stale unverified TOTP factors so enroll never collides
      const { data: existing } = await supabase.auth.mfa.listFactors()
      for (const f of existing?.totp ?? []) {
        if (f.status !== 'verified') {
          await supabase.auth.mfa.unenroll({ factorId: f.id })
        }
      }

      const { data, error } = await supabase.auth.mfa.enroll({
        factorType: 'totp',
        friendlyName: `Minh Quân Care (${user?.email || 'Tài khoản'})`,
      })
      if (error || !data) {
        throw error ?? new Error('Không thể khởi tạo mã QR xác thực 2 lớp.')
      }

      setPendingEnroll({
        factorId: data.id,
        qrCode: data.totp.qr_code,
        secret: data.totp.secret,
      })
      setOtpCode('')
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : 'Không thể bật xác thực 2 lớp (2FA).',
        'error'
      )
    } finally {
      setEnrollingMfa(false)
    }
  }

  const handleConfirmEnrollMfa = async (e: FormEvent) => {
    e.preventDefault()
    if (!pendingEnroll) return
    const clean = otpCode.replace(/\s+/g, '').trim()
    if (!/^\d{6}$/.test(clean)) {
      onNotify('Vui lòng nhập đủ 6 chữ số từ ứng dụng Authenticator.', 'error')
      return
    }
    setVerifyingMfa(true)
    try {
      const { error } = await supabase.auth.mfa.challengeAndVerify({
        factorId: pendingEnroll.factorId,
        code: clean,
      })
      if (error) {
        throw new Error('Mã OTP 6 số không đúng hoặc đã hết hạn. Vui lòng thử lại.')
      }
      setPendingEnroll(null)
      setOtpCode('')
      await Promise.all([loadMfaFactors(), refreshMfaStatus()])
      onNotify('Đã kích hoạt Xác thực 2 lớp (2FA) thành công!')
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Xác thực mã OTP thất bại.', 'error')
    } finally {
      setVerifyingMfa(false)
    }
  }

  const handleCancelEnrollMfa = async () => {
    if (pendingEnroll) {
      await supabase.auth.mfa.unenroll({ factorId: pendingEnroll.factorId }).catch(() => null)
    }
    setPendingEnroll(null)
    setOtpCode('')
  }

  const handleDisableMfa = async (factorId: string) => {
    if (
      !window.confirm(
        'Xác nhận tắt Xác thực 2 lớp (2FA) cho tài khoản này? Tài khoản sẽ chỉ còn bảo vệ bằng mật khẩu.'
      )
    ) {
      return
    }
    setDisablingFactorId(factorId)
    try {
      const { error } = await supabase.auth.mfa.unenroll({ factorId })
      if (error) throw error
      await Promise.all([loadMfaFactors(), refreshMfaStatus()])
      onNotify('Đã tắt Xác thực 2 lớp (2FA).')
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : 'Không thể tắt 2FA (vui lòng đăng nhập lại bằng 2FA trước khi tắt).',
        'error'
      )
    } finally {
      setDisablingFactorId(null)
    }
  }

  const handleCopySecret = async (secret: string) => {
    try {
      await navigator.clipboard.writeText(secret)
      onNotify('Đã sao chép khóa bí mật 2FA.')
    } catch {
      onNotify('Không thể sao chép tự động, vui lòng bôi đen và copy thủ công.', 'error')
    }
  }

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
        setLoadingClinics(false)
      })
    return () => {
      active = false
    }
  }, [])

  useEffect(() => {
    if (!profile) return
    setFullName(profile.full_name || '')
    setRole(profile.role || 'Bác sĩ')
    setSpecialty(profile.specialty ?? '')
    setPhone(profile.phone || '')

    if (profile.clinic_id) {
      setSelectedClinicId(String(profile.clinic_id))
    } else if (clinics.length > 0) {
      const matched = clinics.find((c) => c.name === profile.clinic_name)
      setSelectedClinicId(matched ? String(matched.id) : String(clinics[0].id))
    }
  }, [profile, clinics])

  const isManager = profile?.role === 'Quản lý'
  const isClinicLocked = Boolean(profile?.clinic_id)
  const selectedClinic = clinics.find((c) => String(c.id) === selectedClinicId) ?? null

  const handleClinicChange = (nextId: string) => {
    setSelectedClinicId(nextId)
    const found = clinics.find((c) => String(c.id) === nextId)
    if (found?.phone && !phone) {
      setPhone(found.phone)
    }
  }

  const handleSave = async (e: FormEvent) => {
    e.preventDefault()
    if (!user) return
    if (!selectedClinic) {
      onNotify('Vui lòng chọn phòng khám trong danh sách.', 'error')
      return
    }
    setSaving(true)
    try {
      const updatePayload = isManager
        ? {
            full_name: fullName.trim() || 'Bác sĩ YHCT',
            role: role || profile?.role || 'Bác sĩ',
            specialty: specialty.trim(),
            phone: phone.trim() || null,
          }
        : {
            phone: phone.trim() || null,
          }

      const { error } = await supabase
        .from('profiles')
        .update(updatePayload)
        .eq('id', user.id)
      if (error) throw error
      await refreshProfile()
      onNotify('Đã lưu thông tin người dùng thành công.')
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Không thể lưu thông tin người dùng.', 'error')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <section className="rounded-2xl bg-white p-6 shadow-xs ring-1 ring-stone-200/80">
        <div className="mb-5 flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700">
            <User className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-base font-bold text-stone-900">Thông tin người dùng</h2>
            <p className="text-xs text-stone-500">
              Cập nhật hồ sơ cá nhân và cơ sở phòng khám đang công tác
            </p>
          </div>
        </div>

        <form onSubmit={handleSave} className="space-y-4">
          <div>
            <label className="mb-1 block text-sm font-medium text-stone-700">
              Cơ sở phòng khám <span className="text-rose-500">*</span>
            </label>
            <select
              required
              disabled={loadingClinics || isClinicLocked}
              value={selectedClinicId}
              onChange={(e) => handleClinicChange(e.target.value)}
              className="w-full rounded-xl border border-stone-200 bg-white px-3.5 py-2 text-sm text-stone-900 outline-none focus:border-emerald-600 disabled:cursor-not-allowed disabled:bg-stone-50 disabled:text-stone-600"
            >
              {loadingClinics ? (
                <option value="">Đang tải danh sách phòng khám...</option>
              ) : (
                <>
                  <option value="">-- Chọn phòng khám YHCT --</option>
                  {clinics.map((clinic) => (
                    <option key={clinic.id} value={clinic.id}>
                      {clinic.name}
                    </option>
                  ))}
                </>
              )}
            </select>
            {selectedClinic && (
              <div className="mt-2 flex items-center gap-3 rounded-xl bg-stone-50 px-3.5 py-2.5 text-xs text-stone-600">
                <img
                  src={selectedClinic.logo_url || '/logo-minh-quan.jpg'}
                  alt={`Logo ${selectedClinic.name}`}
                  className="h-11 w-11 shrink-0 rounded-full bg-white object-cover p-0.5 ring-1 ring-stone-200"
                />
                <div className="min-w-0">
                  <p className="font-semibold text-stone-900">{selectedClinic.name}</p>
                  <p className="mt-0.5 flex items-center gap-1 text-stone-600">
                    <MapPin className="h-3.5 w-3.5 shrink-0 text-emerald-700" />
                    <span>
                      Mã cơ sở: {selectedClinic.code}
                      {selectedClinic.phone ? ` • ĐT: ${selectedClinic.phone}` : ''}
                      {selectedClinic.address ? ` • ${selectedClinic.address}` : ''}
                    </span>
                  </p>
                </div>
              </div>
            )}
          </div>

          {!isManager && (
            <div className="rounded-xl border border-amber-200/80 bg-amber-50/70 px-3.5 py-2.5 text-xs text-amber-900">
              Chỉ <strong>Quản lý</strong> mới có quyền chỉnh sửa <strong>Họ và tên</strong>,{' '}
              <strong>Chức vụ</strong> và <strong>Chuyên khoa</strong>. Bạn có thể cập nhật{' '}
              <strong>Số điện thoại liên hệ</strong>.
            </div>
          )}

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-sm font-medium text-stone-700">Họ và tên</label>
              <input
                type="text"
                required
                disabled={!isManager}
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                className="w-full rounded-xl border border-stone-200 px-3.5 py-2 text-sm outline-none focus:border-emerald-600 disabled:cursor-not-allowed disabled:bg-stone-50 disabled:text-stone-600"
              />
            </div>
            <div>
              <label className="mb-1 block text-sm font-medium text-stone-700">Chức vụ</label>
              <select
                value={role}
                disabled={!isManager}
                onChange={(e) => setRole(e.target.value)}
                className="w-full rounded-xl border border-stone-200 bg-white px-3.5 py-2 text-sm outline-none focus:border-emerald-600 disabled:cursor-not-allowed disabled:bg-stone-50 disabled:text-stone-600"
              >
                {STAFF_ROLES.map((item) => (
                  <option key={item} value={item}>
                    {item}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-sm font-medium text-stone-700">Chuyên khoa</label>
              <input
                type="text"
                disabled={!isManager}
                value={specialty}
                onChange={(e) => setSpecialty(e.target.value)}
                className="w-full rounded-xl border border-stone-200 px-3.5 py-2 text-sm outline-none focus:border-emerald-600 disabled:cursor-not-allowed disabled:bg-stone-50 disabled:text-stone-600"
              />
            </div>
            <div>
              <label className="mb-1 block text-sm font-medium text-stone-700">
                Số điện thoại liên hệ
              </label>
              <input
                type="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="024 xxxx xxxx / 09xx xxx xxx"
                className="w-full rounded-xl border border-stone-200 px-3.5 py-2 text-sm outline-none focus:border-emerald-600"
              />
            </div>
          </div>

          <div className="pt-2">
            <button
              type="submit"
              disabled={saving || loadingClinics}
              className="inline-flex items-center gap-2 rounded-xl bg-emerald-700 px-5 py-2.5 text-sm font-semibold text-white hover:bg-emerald-800 disabled:opacity-60"
            >
              <Save className="h-4 w-4" />
              {saving ? 'Đang lưu...' : 'Lưu'}
            </button>
          </div>
        </form>
      </section>

      {/* Two-Factor Authentication via Email OTP (Free) */}
      <section className="rounded-2xl bg-white p-6 shadow-xs ring-1 ring-stone-200/80">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700">
              <Mail className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-stone-900">
                Xác thực 2 lớp qua OTP Email (Mặc định)
              </h2>
              <p className="text-xs text-stone-500">
                Lưu phiên xác thực 7 ngày • Tự động yêu cầu OTP lại khi truy cập từ IP lạ
              </p>
            </div>
          </div>

          <span
            className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold ring-1 ${
              email2faEnabled
                ? 'bg-emerald-50 text-emerald-800 ring-emerald-200'
                : 'bg-amber-50 text-amber-800 ring-amber-200'
            }`}
          >
            {email2faEnabled ? (
              <>
                <CheckCircle2 className="h-3.5 w-3.5" />
                Đã bật 2FA Email
              </>
            ) : (
              <>
                <Mail className="h-3.5 w-3.5" />
                Chưa bật
              </>
            )}
          </span>
        </div>

        {email2faEnabled ? (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50/50 px-4 py-3 text-xs">
            <div className="flex items-center gap-3">
              <Mail className="h-5 w-5 text-emerald-700" />
              <div>
                <p className="font-bold text-emerald-950">{user?.email}</p>
                <p className="text-[11px] text-emerald-800/85">
                  Đang bảo vệ đăng nhập • Lưu phiên 7 ngày • Tự yêu cầu xác thực lại khi đổi IP.
                </p>
                {(email2faVerifiedIp || email2faCurrentIp || email2faExpiresAt) && (
                  <p className="mt-0.5 text-[11px] text-emerald-800/75">
                    {email2faVerifiedIp || email2faCurrentIp ? (
                      <>
                        IP đã xác thực:{' '}
                        <code className="font-mono font-semibold">
                          {email2faVerifiedIp || email2faCurrentIp}
                        </code>
                      </>
                    ) : null}
                    {(email2faVerifiedIp || email2faCurrentIp) && email2faExpiresAt ? ' • ' : ''}
                    {email2faExpiresAt ? `Hết hạn phiên: ${formatDateTime(email2faExpiresAt)}` : null}
                  </p>
                )}
              </div>
            </div>
            <button
              type="button"
              disabled={disablingEmail2fa}
              onClick={() => void handleDisableEmail2fa()}
              className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 bg-white px-3 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-50 disabled:opacity-60"
            >
              <ShieldOff className="h-3.5 w-3.5" />
              {disablingEmail2fa ? 'Đang tắt...' : 'Tắt 2FA Email'}
            </button>
          </div>
        ) : pendingEmail2fa ? (
          <div className="space-y-3 rounded-xl border border-emerald-200 bg-emerald-50/40 p-4 text-xs">
            <p className="leading-relaxed text-stone-700">
              Hệ thống đã gửi thư xác thực đến <strong>{user?.email}</strong>. Bạn có thể{' '}
              <strong>nhập mã OTP (6–8 chữ số)</strong> vào ô bên dưới hoặc{' '}
              <strong>nhấn trực tiếp liên kết xác nhận trong email</strong> để hoàn tất bật 2FA
              Email.
            </p>

            <form onSubmit={handleConfirmEnableEmail2fa} className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <KeyRound className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-stone-400" />
                <input
                  type="text"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={8}
                  value={emailOtpCode}
                  onChange={(e) => setEmailOtpCode(e.target.value.replace(/\D/g, '').slice(0, 8))}
                  placeholder="Nhập mã OTP"
                  className="w-44 rounded-xl border border-stone-300 bg-white py-2 pl-8 pr-3 text-center font-mono text-sm font-bold tracking-[0.2em] outline-none focus:border-emerald-600"
                />
              </div>
              <button
                type="submit"
                disabled={verifyingEmailOtp || emailOtpCode.length < 6}
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-700 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-60"
              >
                <CheckCircle2 className="h-3.5 w-3.5" />
                {verifyingEmailOtp ? 'Đang xác nhận...' : 'Xác nhận bật 2FA Email'}
              </button>
              <button
                type="button"
                disabled={sendingEmailOtp || emailOtpCooldown > 0}
                onClick={() => void handleSendEnableEmail2faOtp()}
                className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-200 bg-white px-3 py-2 text-xs font-semibold text-emerald-800 hover:bg-emerald-50 disabled:opacity-60"
              >
                <Send className="h-3.5 w-3.5" />
                {sendingEmailOtp
                  ? 'Đang gửi...'
                  : emailOtpCooldown > 0
                    ? `Gửi lại (${emailOtpCooldown}s)`
                    : 'Gửi lại mã'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setPendingEmail2fa(false)
                  setEmailOtpCode('')
                }}
                className="rounded-xl border border-stone-200 bg-white px-3 py-2 text-xs font-medium text-stone-600 hover:bg-stone-50"
              >
                Hủy
              </button>
            </form>
          </div>
        ) : (
          <div className="flex flex-col justify-between gap-3 rounded-xl border border-stone-200 bg-stone-50/70 p-4 sm:flex-row sm:items-center">
            <p className="text-xs leading-relaxed text-stone-600">
              Không cần cài ứng dụng Authenticator và không tốn phí SMS — mỗi lần đăng nhập mới sẽ
              xác thực thêm bằng <strong>mã OTP gửi về email {user?.email || 'của bạn'}</strong>.
            </p>
            <button
              type="button"
              disabled={sendingEmailOtp || !user?.email}
              onClick={() => void handleSendEnableEmail2faOtp()}
              className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-xl bg-emerald-700 px-4 py-2 text-xs font-semibold text-white transition hover:bg-emerald-800 disabled:opacity-60"
            >
              <Mail className="h-4 w-4" />
              {sendingEmailOtp ? 'Đang gửi mã OTP...' : 'Bật 2FA qua OTP Email'}
            </button>
          </div>
        )}
      </section>

      {/* Two-Factor Authentication (2FA / TOTP MFA) */}
      <section className="rounded-2xl bg-white p-6 shadow-xs ring-1 ring-stone-200/80">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-sky-50 text-sky-700">
              <ShieldCheck className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-stone-900">
                Xác thực 2 lớp (2FA / Authenticator)
              </h2>
              <p className="text-xs text-stone-500">
                Yêu cầu thêm mã OTP 6 chữ số từ Google / Microsoft Authenticator mỗi lần đăng nhập
              </p>
            </div>
          </div>

          {!loadingMfa && (
            <span
              className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold ring-1 ${
                mfaFactors.length > 0
                  ? 'bg-emerald-50 text-emerald-800 ring-emerald-200'
                  : 'bg-amber-50 text-amber-800 ring-amber-200'
              }`}
            >
              {mfaFactors.length > 0 ? (
                <>
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  Đã bật 2FA
                </>
              ) : (
                <>
                  <Smartphone className="h-3.5 w-3.5" />
                  Chưa bật 2FA
                </>
              )}
            </span>
          )}
        </div>

        {loadingMfa ? (
          <div className="h-16 animate-pulse rounded-xl bg-stone-100" />
        ) : pendingEnroll ? (
          <div className="space-y-4 rounded-xl border border-sky-200 bg-sky-50/40 p-4">
            <div className="grid grid-cols-1 items-center gap-4 sm:grid-cols-[180px_1fr]">
              <div className="mx-auto flex h-44 w-44 items-center justify-center rounded-2xl border border-stone-200 bg-white p-2 shadow-xs">
                <img
                  src={pendingEnroll.qrCode}
                  alt="Mã QR thiết lập 2FA"
                  className="h-full w-full object-contain"
                />
              </div>
              <div className="space-y-3 text-xs text-stone-700">
                <div>
                  <p className="font-bold text-stone-900">
                    Bước 1: Quét mã QR bằng ứng dụng xác thực
                  </p>
                  <p className="mt-0.5 text-stone-600">
                    Mở <strong>Google Authenticator</strong>, <strong>Microsoft Authenticator</strong>{' '}
                    hoặc <strong>Authy</strong> trên điện thoại và quét mã QR bên cạnh.
                  </p>
                </div>

                <div>
                  <p className="mb-1 text-[11px] font-semibold text-stone-600">
                    Hoặc nhập thủ công khóa bí mật:
                  </p>
                  <div className="flex items-center gap-1.5">
                    <code className="flex-1 break-all rounded-lg border border-stone-200 bg-white px-2.5 py-1.5 font-mono text-[11px] font-semibold text-stone-800">
                      {pendingEnroll.secret}
                    </code>
                    <button
                      type="button"
                      onClick={() => void handleCopySecret(pendingEnroll.secret)}
                      className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-stone-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-stone-700 hover:bg-stone-50"
                    >
                      <Copy className="h-3.5 w-3.5" />
                      Copy
                    </button>
                  </div>
                </div>

                <form onSubmit={handleConfirmEnrollMfa} className="space-y-2.5 pt-1">
                  <label className="block font-bold text-stone-900">
                    Bước 2: Nhập mã OTP 6 chữ số để kích hoạt
                  </label>
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="relative">
                      <KeyRound className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-stone-400" />
                      <input
                        type="text"
                        inputMode="numeric"
                        maxLength={6}
                        value={otpCode}
                        onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                        placeholder="000000"
                        className="w-40 rounded-xl border border-stone-300 bg-white py-2 pl-8 pr-3 text-center font-mono text-sm font-bold tracking-[0.25em] outline-none focus:border-emerald-600"
                      />
                    </div>
                    <button
                      type="submit"
                      disabled={verifyingMfa || otpCode.length < 6}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-700 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-60"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      {verifyingMfa ? 'Đang xác nhận...' : 'Xác nhận bật 2FA'}
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleCancelEnrollMfa()}
                      className="rounded-xl border border-stone-200 bg-white px-3.5 py-2 text-xs font-medium text-stone-600 hover:bg-stone-50"
                    >
                      Hủy
                    </button>
                  </div>
                </form>
              </div>
            </div>
          </div>
        ) : mfaFactors.length > 0 ? (
          <div className="space-y-3">
            {mfaFactors.map((factor) => (
              <div
                key={factor.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50/50 px-4 py-3 text-xs"
              >
                <div className="flex items-center gap-3">
                  <Smartphone className="h-5 w-5 text-emerald-700" />
                  <div>
                    <p className="font-bold text-emerald-950">
                      {factor.friendly_name || 'Ứng dụng xác thực TOTP'}
                    </p>
                    <p className="text-[11px] text-emerald-800/80">
                      Kích hoạt lúc: {formatDateTime(factor.created_at)}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  disabled={disablingFactorId === factor.id}
                  onClick={() => void handleDisableMfa(factor.id)}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 bg-white px-3 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-50 disabled:opacity-60"
                >
                  <ShieldOff className="h-3.5 w-3.5" />
                  {disablingFactorId === factor.id ? 'Đang tắt...' : 'Tắt 2FA'}
                </button>
              </div>
            ))}
          </div>
        ) : (
          <div className="flex flex-col justify-between gap-3 rounded-xl border border-stone-200 bg-stone-50/70 p-4 sm:flex-row sm:items-center">
            <p className="text-xs leading-relaxed text-stone-600">
              Khuyến nghị bật <strong>Xác thực 2 lớp (2FA)</strong> — đặc biệt cho tài khoản{' '}
              <strong>Quản lý</strong> và <strong>Bác sĩ</strong> để bảo vệ hồ sơ bệnh án &amp; cấu
              hình hóa đơn điện tử ngay cả khi lộ mật khẩu.
            </p>
            <button
              type="button"
              disabled={enrollingMfa}
              onClick={() => void handleStartEnrollMfa()}
              className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-xl bg-emerald-700 px-4 py-2 text-xs font-semibold text-white transition hover:bg-emerald-800 disabled:opacity-60"
            >
              <ShieldCheck className="h-4 w-4" />
              {enrollingMfa ? 'Đang tạo mã QR...' : 'Bật xác thực 2 lớp (2FA)'}
            </button>
          </div>
        )}
      </section>
    </div>
  )
}
