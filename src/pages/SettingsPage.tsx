import { useCallback, useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import {
  Building2,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  LogOut,
  Mail,
  MapPin,
  PlugZap,
  Receipt,
  RefreshCw,
  Save,
  ShieldCheck,
  User,
  UserPlus,
  Users,
} from 'lucide-react'
import { createEphemeralAuthClient, getRememberMe, supabase } from '../lib/supabase'
import { useAuth } from '../contexts/AuthContext'
import { Modal } from '../components/Modal'
import { DEFAULT_PAGE_SIZE, PaginationBar, usePagination } from '../components/PaginationBar'
import { PasswordChecklist } from '../components/PasswordChecklist'
import {
  STAFF_ROLES,
  checkLeakedPassword,
  compareVi,
  translateAuthError,
  validateStrongPassword,
} from '../lib/format'
import {
  INVOICE_PROVIDERS,
  INVOICE_TYPES,
  MINVOICE_ISSUE_MODES,
  VAT_RATES,
  resolveMinvoiceBaseUrl,
} from '../lib/invoiceUtils'
import {
  saveMinvoiceCredentials,
  testMinvoiceConnection,
  type MinvoiceSeriesItem,
} from '../lib/minvoiceClient'
import { VIETNAM_BANKS, resolveBankBin } from '../lib/vietQr'
import type { Clinic, Profile } from '../types/database'

interface SettingsPageProps {
  onNotify: (message: string, type?: 'success' | 'error') => void
}

const ROLE_BADGE: Record<string, string> = {
  'Quản lý': 'bg-amber-50 text-amber-800 ring-amber-200',
  'Bác sĩ': 'bg-emerald-50 text-emerald-800 ring-emerald-200',
  'Y sĩ': 'bg-sky-50 text-sky-800 ring-sky-200',
}

export function SettingsPage({ onNotify }: SettingsPageProps) {
  const { user, profile, refreshProfile, signOut } = useAuth()
  const [clinics, setClinics] = useState<Clinic[]>([])
  const [loadingClinics, setLoadingClinics] = useState(true)
  const [fullName, setFullName] = useState('')
  const [role, setRole] = useState<string>('Bác sĩ')
  const [specialty, setSpecialty] = useState('')
  const [selectedClinicId, setSelectedClinicId] = useState('')
  const [phone, setPhone] = useState('')
  const [saving, setSaving] = useState(false)

  // E-Invoice & Provider settings
  const [invoiceSettingsId, setInvoiceSettingsId] = useState<number | null>(null)
  const [savingInvoiceSettings, setSavingInvoiceSettings] = useState(false)
  const [minvoicePassword, setMinvoicePassword] = useState('')
  const [showMinvoicePassword, setShowMinvoicePassword] = useState(false)
  const [testingMinvoice, setTestingMinvoice] = useState(false)
  const [minvoiceSeriesList, setMinvoiceSeriesList] = useState<MinvoiceSeriesItem[]>([])
  const [minvoiceTestResult, setMinvoiceTestResult] = useState<{
    ok: boolean
    message: string
  } | null>(null)
  const [invoiceSettingsForm, setInvoiceSettingsForm] = useState({
    seller_name: 'Phòng chẩn trị YHCT Minh Quân',
    seller_tax_code: '',
    seller_address: '',
    seller_phone: '',
    seller_email: '',
    bank_account: '',
    bank_name: '',
    invoice_type: '1C',
    invoice_series: '1C26MMQ',
    next_invoice_number: '1',
    default_vat_rate: 'KCT',
    provider: 'internal',
    provider_api_url: '',
    provider_username: '',
    provider_branch_code: 'VP',
    provider_issue_mode: 'save_sign',
    provider_template_code: '',
    provider_is_sandbox: true,
    provider_has_password: false,
    provider_last_tested_at: null as string | null,
  })

  // Clinic staff management
  const [staffList, setStaffList] = useState<Profile[]>([])
  const [loadingStaff, setLoadingStaff] = useState(true)
  const {
    page: staffPage,
    setPage: setStaffPage,
    totalPages: staffTotalPages,
    pageItems: pagedStaffList,
  } = usePagination(staffList, DEFAULT_PAGE_SIZE)
  const [createUserOpen, setCreateUserOpen] = useState(false)
  const [creatingUser, setCreatingUser] = useState(false)
  const [showNewPassword, setShowNewPassword] = useState(false)
  const [sendingResetForId, setSendingResetForId] = useState<string | null>(null)
  const [changePasswordOpen, setChangePasswordOpen] = useState(false)
  const [changingPassword, setChangingPassword] = useState(false)
  const [showChangePassword, setShowChangePassword] = useState(false)
  const [passwordForm, setPasswordForm] = useState({
    currentPassword: '',
    newPassword: '',
    confirmNewPassword: '',
  })
  const [newUserForm, setNewUserForm] = useState({
    full_name: '',
    role: 'Bác sĩ' as (typeof STAFF_ROLES)[number],
    clinic_id: '',
    specialty: 'Y học cổ truyền',
    phone: '',
    email: '',
    password: '',
    confirmPassword: '',
  })

  const loadStaff = useCallback(async () => {
    setLoadingStaff(true)
    const { data, error } = await supabase.from('profiles').select('*')
    if (!error) {
      setStaffList([...(data ?? [])].sort((a, b) => compareVi(a.full_name, b.full_name)))
    }
    setLoadingStaff(false)
  }, [])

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
    supabase
      .from('clinic_invoice_settings')
      .select('*')
      .maybeSingle()
      .then(({ data }) => {
        if (!active || !data) return
        setInvoiceSettingsId(data.id)
        setInvoiceSettingsForm({
          seller_name: data.seller_name || 'Phòng chẩn trị YHCT Minh Quân',
          seller_tax_code: data.seller_tax_code ?? '',
          seller_address: data.seller_address ?? '',
          seller_phone: data.seller_phone ?? '',
          seller_email: data.seller_email ?? '',
          bank_account: data.bank_account ?? '',
          bank_name: data.bank_name ?? '',
          invoice_type: data.invoice_type || '1C',
          invoice_series: data.invoice_series || '1C26MMQ',
          next_invoice_number: String(data.next_invoice_number || 1),
          default_vat_rate: data.default_vat_rate || 'KCT',
          provider: data.provider || 'internal',
          provider_api_url: data.provider_api_url ?? '',
          provider_username: data.provider_username ?? '',
          provider_branch_code: data.provider_branch_code || 'VP',
          provider_issue_mode: data.provider_issue_mode || 'save_sign',
          provider_template_code: data.provider_template_code ?? '',
          provider_is_sandbox: data.provider_is_sandbox,
          provider_has_password: Boolean(data.provider_has_password),
          provider_last_tested_at: data.provider_last_tested_at ?? null,
        })
      })
    void loadStaff()
    return () => {
      active = false
    }
  }, [loadStaff])

  useEffect(() => {
    if (!profile) return
    setFullName(profile.full_name || '')
    setRole(profile.role || 'Bác sĩ')
    setSpecialty(profile.specialty || 'Bác sĩ Y học cổ truyền')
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
      const effectiveClinicId = profile?.clinic_id ?? selectedClinic.id
      const effectiveClinic =
        clinics.find((c) => c.id === effectiveClinicId) ?? selectedClinic
      const effectiveRole = isManager ? role : profile?.role || role

      const { error } = await supabase
        .from('profiles')
        .update({
          email: user.email ?? null,
          full_name: fullName.trim() || 'Bác sĩ YHCT',
          role: effectiveRole,
          specialty: specialty.trim() || 'Bác sĩ Y học cổ truyền',
          clinic_id: effectiveClinic.id,
          clinic_name: effectiveClinic.name,
          phone: phone.trim() || effectiveClinic.phone || null,
        })
        .eq('id', user.id)
      if (error) throw error
      await refreshProfile()
      await loadStaff()
      onNotify('Đã lưu thông tin phòng khám thành công.')
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Không thể lưu cài đặt.', 'error')
    } finally {
      setSaving(false)
    }
  }

  const handleSaveInvoiceSettings = async (e: FormEvent) => {
    e.preventDefault()
    if (!isManager) {
      onNotify('Chỉ tài khoản Quản lý mới có quyền cập nhật cấu hình hóa đơn điện tử.', 'error')
      return
    }
    setSavingInvoiceSettings(true)
    try {
      const payload = {
        seller_name: invoiceSettingsForm.seller_name.trim() || 'Phòng chẩn trị YHCT Minh Quân',
        seller_tax_code: invoiceSettingsForm.seller_tax_code.trim() || null,
        seller_address: invoiceSettingsForm.seller_address.trim() || null,
        seller_phone: invoiceSettingsForm.seller_phone.trim() || null,
        seller_email: invoiceSettingsForm.seller_email.trim() || null,
        bank_account: invoiceSettingsForm.bank_account.trim() || null,
        bank_name: invoiceSettingsForm.bank_name.trim() || null,
        invoice_type: invoiceSettingsForm.invoice_type,
        invoice_series: invoiceSettingsForm.invoice_series.trim().toUpperCase() || '1C26MMQ',
        next_invoice_number: Math.max(1, Number(invoiceSettingsForm.next_invoice_number) || 1),
        default_vat_rate: invoiceSettingsForm.default_vat_rate,
        provider: invoiceSettingsForm.provider,
        provider_api_url: invoiceSettingsForm.provider_api_url.trim() || null,
        provider_username: invoiceSettingsForm.provider_username.trim() || null,
        provider_branch_code: invoiceSettingsForm.provider_branch_code.trim() || 'VP',
        provider_issue_mode:
          invoiceSettingsForm.provider_issue_mode === 'save_draft' ? 'save_draft' : 'save_sign',
        provider_template_code: invoiceSettingsForm.provider_template_code.trim() || null,
        provider_is_sandbox: invoiceSettingsForm.provider_is_sandbox,
      }

      if (invoiceSettingsId) {
        const { error } = await supabase
          .from('clinic_invoice_settings')
          .update(payload)
          .eq('id', invoiceSettingsId)
        if (error) throw error
      } else {
        const { data, error } = await supabase
          .from('clinic_invoice_settings')
          .insert(payload)
          .select()
          .single()
        if (error) throw error
        if (data) setInvoiceSettingsId(data.id)
      }

      if (invoiceSettingsForm.provider === 'minvoice' && minvoicePassword.trim()) {
        const credRes = await saveMinvoiceCredentials(minvoicePassword.trim(), false)
        setMinvoicePassword('')
        setInvoiceSettingsForm((prev) => ({
          ...prev,
          provider_has_password: credRes.hasPassword,
        }))
      }

      onNotify('Đã lưu cấu hình Hóa đơn điện tử thành công.')
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : 'Không thể lưu cấu hình hóa đơn điện tử.',
        'error'
      )
    } finally {
      setSavingInvoiceSettings(false)
    }
  }

  const handleTestMinvoiceConnection = async () => {
    if (!isManager) {
      onNotify('Chỉ tài khoản Quản lý mới có quyền kiểm tra kết nối M-Invoice.', 'error')
      return
    }
    if (!invoiceSettingsForm.provider_username.trim()) {
      onNotify('Vui lòng nhập Tên đăng nhập API M-Invoice trước khi kiểm tra.', 'error')
      return
    }
    if (!minvoicePassword.trim() && !invoiceSettingsForm.provider_has_password) {
      onNotify('Vui lòng nhập Mật khẩu API M-Invoice để kiểm tra kết nối.', 'error')
      return
    }

    setTestingMinvoice(true)
    setMinvoiceTestResult(null)
    try {
      const res = await testMinvoiceConnection({
        isSandbox: invoiceSettingsForm.provider_is_sandbox,
        apiUrl: invoiceSettingsForm.provider_api_url.trim() || undefined,
        taxCode: invoiceSettingsForm.seller_tax_code.trim() || undefined,
        username: invoiceSettingsForm.provider_username.trim(),
        password: minvoicePassword.trim() || undefined,
        branchCode: invoiceSettingsForm.provider_branch_code.trim() || 'VP',
      })
      setMinvoiceSeriesList(res.series ?? [])
      setMinvoiceTestResult({ ok: true, message: res.message || 'Kết nối M-Invoice thành công!' })
      setInvoiceSettingsForm((prev) => ({
        ...prev,
        provider_last_tested_at: new Date().toISOString(),
      }))
      onNotify(res.message || 'Kết nối M-Invoice 2.0 thành công!')
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Không thể kết nối M-Invoice.'
      setMinvoiceTestResult({ ok: false, message: msg })
      onNotify(msg, 'error')
    } finally {
      setTestingMinvoice(false)
    }
  }

  const openCreateUserModal = () => {
    if (!isManager) {
      onNotify('Chỉ tài khoản Quản lý mới có quyền tạo người dùng mới.', 'error')
      return
    }
    const defaultClinicId = selectedClinicId || (clinics[0] ? String(clinics[0].id) : '')
    setNewUserForm({
      full_name: '',
      role: 'Bác sĩ',
      clinic_id: defaultClinicId,
      specialty: 'Y học cổ truyền',
      phone: '',
      email: '',
      password: '',
      confirmPassword: '',
    })
    setShowNewPassword(false)
    setCreateUserOpen(true)
  }

  const handleSendStaffPasswordReset = async (member: Profile) => {
    if (!isManager) {
      onNotify('Chỉ tài khoản Quản lý mới có quyền gửi liên kết đặt lại mật khẩu.', 'error')
      return
    }
    if (!member.email) {
      onNotify('Tài khoản này chưa có địa chỉ email.', 'error')
      return
    }
    setSendingResetForId(member.id)
    try {
      const { error } = await supabase.auth.resetPasswordForEmail(member.email, {
        redirectTo: window.location.origin,
      })
      if (error) throw error
      onNotify(`Đã gửi liên kết đặt lại mật khẩu đến ${member.email}.`)
    } catch (err) {
      onNotify(
        translateAuthError(
          err instanceof Error ? err.message : 'Không thể gửi email đặt lại mật khẩu.'
        ),
        'error'
      )
    } finally {
      setSendingResetForId(null)
    }
  }

  const openChangePasswordModal = () => {
    setPasswordForm({
      currentPassword: '',
      newPassword: '',
      confirmNewPassword: '',
    })
    setShowChangePassword(false)
    setChangePasswordOpen(true)
  }

  const handleChangeOwnPassword = async (e: FormEvent) => {
    e.preventDefault()
    if (!user?.email) return

    if (!passwordForm.currentPassword) {
      onNotify('Vui lòng nhập mật khẩu hiện tại.', 'error')
      return
    }
    const pwdError = validateStrongPassword(passwordForm.newPassword)
    if (pwdError) {
      onNotify(pwdError, 'error')
      return
    }
    if (passwordForm.newPassword !== passwordForm.confirmNewPassword) {
      onNotify('Mật khẩu xác nhận không khớp.', 'error')
      return
    }

    setChangingPassword(true)
    try {
      const leakedErr = await checkLeakedPassword(passwordForm.newPassword)
      if (leakedErr) {
        onNotify(leakedErr, 'error')
        return
      }

      // Verify current password without touching active session
      const verifyClient = createEphemeralAuthClient()
      const { error: verifyErr } = await verifyClient.auth.signInWithPassword({
        email: user.email,
        password: passwordForm.currentPassword,
      })
      if (verifyErr) {
        onNotify('Mật khẩu hiện tại không chính xác.', 'error')
        return
      }
      await verifyClient.auth.signOut()

      const { error: updateErr } = await supabase.auth.updateUser({
        password: passwordForm.newPassword,
      })
      if (updateErr) throw updateErr

      setChangePasswordOpen(false)
      onNotify('Đã đổi mật khẩu thành công!')
    } catch (err) {
      onNotify(
        translateAuthError(err instanceof Error ? err.message : 'Không thể đổi mật khẩu.'),
        'error'
      )
    } finally {
      setChangingPassword(false)
    }
  }

  const handleCreateUser = async (e: FormEvent) => {
    e.preventDefault()

    if (!isManager) {
      onNotify('Chỉ tài khoản Quản lý mới có quyền tạo người dùng mới.', 'error')
      return
    }

    const targetClinic = clinics.find((c) => String(c.id) === newUserForm.clinic_id)
    if (!newUserForm.full_name.trim()) {
      onNotify('Vui lòng nhập họ và tên người dùng.', 'error')
      return
    }
    if (!targetClinic) {
      onNotify('Vui lòng chọn phòng khám.', 'error')
      return
    }
    if (!newUserForm.email.trim()) {
      onNotify('Vui lòng nhập email đăng nhập.', 'error')
      return
    }
    const pwdError = validateStrongPassword(newUserForm.password)
    if (pwdError) {
      onNotify(pwdError, 'error')
      return
    }
    if (newUserForm.password !== newUserForm.confirmPassword) {
      onNotify('Mật khẩu xác nhận không khớp.', 'error')
      return
    }

    setCreatingUser(true)
    try {
      const leakedErr = await checkLeakedPassword(newUserForm.password)
      if (leakedErr) {
        onNotify(leakedErr, 'error')
        return
      }

      const { error } = await supabase.rpc('create_clinic_user', {
        p_email: newUserForm.email.trim(),
        p_password: newUserForm.password,
        p_full_name: newUserForm.full_name.trim(),
        p_role: newUserForm.role,
        p_specialty: newUserForm.specialty.trim() || 'Y học cổ truyền',
        p_phone: newUserForm.phone.trim() || null,
      })

      if (error) throw error

      setCreateUserOpen(false)
      await loadStaff()
      onNotify(
        `Đã tạo tài khoản "${newUserForm.full_name.trim()}" (${newUserForm.email.trim()}) thành công! Người dùng có thể đăng nhập ngay mà không cần xác nhận email.`
      )
    } catch (err) {
      onNotify(
        translateAuthError(err instanceof Error ? err.message : 'Không thể tạo tài khoản mới.'),
        'error'
      )
    } finally {
      setCreatingUser(false)
    }
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      {/* Clinic & Personal Profile Settings */}
      <section className="rounded-2xl bg-white p-6 shadow-xs ring-1 ring-stone-200/80">
        <div className="mb-5 flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700">
            <Building2 className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-base font-bold text-stone-900">Thông tin Phòng khám &amp; Hồ sơ</h2>
            <p className="text-xs text-stone-500">
              Chọn cơ sở phòng khám áp dụng cho thanh điều hướng và mẫu in phiếu chỉ định / đơn thuốc
            </p>
          </div>
        </div>

        <form onSubmit={handleSave} className="space-y-4">
          <div>
            <label className="mb-1 block text-sm font-medium text-stone-700">
              Phòng khám <span className="text-rose-500">*</span>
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

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-sm font-medium text-stone-700">Họ và tên</label>
              <input
                type="text"
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                className="w-full rounded-xl border border-stone-200 px-3.5 py-2 text-sm outline-none focus:border-emerald-600"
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
              {!isManager && (
                <p className="mt-1 text-[11px] text-stone-400">
                  Chỉ Quản lý mới có quyền thay đổi chức vụ.
                </p>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-sm font-medium text-stone-700">Chuyên khoa</label>
              <input
                type="text"
                value={specialty}
                onChange={(e) => setSpecialty(e.target.value)}
                className="w-full rounded-xl border border-stone-200 px-3.5 py-2 text-sm outline-none focus:border-emerald-600"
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
              {saving ? 'Đang lưu...' : 'Lưu thông tin'}
            </button>
          </div>
        </form>
      </section>

      {/* Electronic Invoice & Provider Settings */}
      <section className="rounded-2xl bg-white p-6 shadow-xs ring-1 ring-stone-200/80">
        <div className="mb-5 flex flex-col justify-between gap-2 sm:flex-row sm:items-center">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-sky-50 text-sky-700">
              <Receipt className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-stone-900">
                Cấu hình Hóa đơn điện tử &amp; Nhà cung cấp
              </h2>
              <p className="text-xs text-stone-500">
                Thông tin đơn vị xuất HĐĐT (NĐ123/TT78/NĐ70) và tích hợp trực tiếp API M-Invoice 2.0
              </p>
            </div>
          </div>
          {!isManager && (
            <span className="inline-flex shrink-0 items-center rounded-full bg-stone-100 px-3 py-1 text-xs font-medium text-stone-600">
              Chỉ Quản lý được chỉnh sửa
            </span>
          )}
        </div>

        <form onSubmit={handleSaveInvoiceSettings} className="space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-stone-700">
                Tên đơn vị phát hành hóa đơn
              </label>
              <input
                type="text"
                disabled={!isManager}
                value={invoiceSettingsForm.seller_name}
                onChange={(e) =>
                  setInvoiceSettingsForm({ ...invoiceSettingsForm, seller_name: e.target.value })
                }
                className="w-full rounded-xl border border-stone-200 px-3.5 py-2 text-sm outline-none focus:border-emerald-600 disabled:bg-stone-50 disabled:text-stone-600"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-stone-700">
                Mã số thuế phòng khám
              </label>
              <input
                type="text"
                disabled={!isManager}
                value={invoiceSettingsForm.seller_tax_code}
                onChange={(e) =>
                  setInvoiceSettingsForm({
                    ...invoiceSettingsForm,
                    seller_tax_code: e.target.value,
                  })
                }
                placeholder="VD: 0101234567"
                className="w-full rounded-xl border border-stone-200 px-3.5 py-2 font-mono text-sm outline-none focus:border-emerald-600 disabled:bg-stone-50 disabled:text-stone-600"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-medium text-stone-700">
                Địa chỉ trên hóa đơn
              </label>
              <input
                type="text"
                disabled={!isManager}
                value={invoiceSettingsForm.seller_address}
                onChange={(e) =>
                  setInvoiceSettingsForm({ ...invoiceSettingsForm, seller_address: e.target.value })
                }
                placeholder="Số nhà, đường, phường/xã, quận/huyện, tỉnh/thành phố"
                className="w-full rounded-xl border border-stone-200 px-3.5 py-2 text-sm outline-none focus:border-emerald-600 disabled:bg-stone-50 disabled:text-stone-600"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-stone-700">
                Điện thoại đơn vị
              </label>
              <input
                type="tel"
                disabled={!isManager}
                value={invoiceSettingsForm.seller_phone}
                onChange={(e) =>
                  setInvoiceSettingsForm({ ...invoiceSettingsForm, seller_phone: e.target.value })
                }
                className="w-full rounded-xl border border-stone-200 px-3.5 py-2 text-sm outline-none focus:border-emerald-600 disabled:bg-stone-50 disabled:text-stone-600"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-stone-700">
                Email trên hóa đơn
              </label>
              <input
                type="email"
                disabled={!isManager}
                value={invoiceSettingsForm.seller_email}
                onChange={(e) =>
                  setInvoiceSettingsForm({ ...invoiceSettingsForm, seller_email: e.target.value })
                }
                placeholder="email@phongkham.vn"
                className="w-full rounded-xl border border-stone-200 px-3.5 py-2 text-sm outline-none focus:border-emerald-600 disabled:bg-stone-50 disabled:text-stone-600"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-stone-700">
                Số tài khoản ngân hàng
              </label>
              <input
                type="text"
                disabled={!isManager}
                value={invoiceSettingsForm.bank_account}
                onChange={(e) =>
                  setInvoiceSettingsForm({ ...invoiceSettingsForm, bank_account: e.target.value })
                }
                placeholder="VD: 1903xxxxxxxx"
                className="w-full rounded-xl border border-stone-200 px-3.5 py-2 font-mono text-sm outline-none focus:border-emerald-600 disabled:bg-stone-50 disabled:text-stone-600"
              />
            </div>
            <div>
              <div className="mb-1 flex items-center justify-between gap-2">
                <label className="block text-xs font-medium text-stone-700">
                  Tên ngân hàng (dùng cho mã VietQR)
                </label>
                {invoiceSettingsForm.bank_name.trim() && (
                  resolveBankBin(invoiceSettingsForm.bank_name) ? (
                    <span className="rounded-full bg-emerald-50 px-2 py-0.5 font-mono text-[10px] font-semibold text-emerald-700 ring-1 ring-emerald-200">
                      VietQR BIN: {resolveBankBin(invoiceSettingsForm.bank_name)}
                    </span>
                  ) : (
                    <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[10px] font-semibold text-amber-700 ring-1 ring-amber-200">
                      Chưa nhận diện mã BIN
                    </span>
                  )
                )}
              </div>
              <input
                type="text"
                list="vietnam-banks-list"
                disabled={!isManager}
                value={invoiceSettingsForm.bank_name}
                onChange={(e) =>
                  setInvoiceSettingsForm({ ...invoiceSettingsForm, bank_name: e.target.value })
                }
                placeholder="Chọn hoặc nhập tên ngân hàng (VD: Vietcombank)"
                className="w-full rounded-xl border border-stone-200 px-3.5 py-2 text-sm outline-none focus:border-emerald-600 disabled:bg-stone-50 disabled:text-stone-600"
              />
              <datalist id="vietnam-banks-list">
                {VIETNAM_BANKS.map((bank) => (
                  <option key={bank.bin} value={bank.shortName}>
                    {bank.name} ({bank.bin})
                  </option>
                ))}
              </datalist>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-4">
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-medium text-stone-700">
                Loại hóa đơn mặc định
              </label>
              <select
                disabled={!isManager}
                value={invoiceSettingsForm.invoice_type}
                onChange={(e) => {
                  const nextType = e.target.value
                  const curSeries = invoiceSettingsForm.invoice_series
                  const nextSeries =
                    curSeries.startsWith('1C') && nextType === '2C'
                      ? `2C${curSeries.slice(2)}`
                      : curSeries.startsWith('2C') && nextType === '1C'
                        ? `1C${curSeries.slice(2)}`
                        : curSeries
                  setInvoiceSettingsForm({
                    ...invoiceSettingsForm,
                    invoice_type: nextType,
                    invoice_series: nextSeries,
                  })
                }}
                className="w-full rounded-xl border border-stone-200 bg-white px-3 py-2 text-sm outline-none focus:border-emerald-600 disabled:bg-stone-50 disabled:text-stone-600"
              >
                {INVOICE_TYPES.map((t) => (
                  <option key={t.value} value={t.value}>
                    {t.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-stone-700">
                Ký hiệu hóa đơn
              </label>
              <input
                type="text"
                disabled={!isManager}
                value={invoiceSettingsForm.invoice_series}
                onChange={(e) =>
                  setInvoiceSettingsForm({
                    ...invoiceSettingsForm,
                    invoice_series: e.target.value.toUpperCase(),
                  })
                }
                placeholder="2C26TMQ"
                className="w-full rounded-xl border border-stone-200 px-3 py-2 font-mono text-sm uppercase outline-none focus:border-emerald-600 disabled:bg-stone-50 disabled:text-stone-600"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-stone-700">Số HĐ kế tiếp</label>
              <input
                type="number"
                min="1"
                disabled={!isManager}
                value={invoiceSettingsForm.next_invoice_number}
                onChange={(e) =>
                  setInvoiceSettingsForm({
                    ...invoiceSettingsForm,
                    next_invoice_number: e.target.value,
                  })
                }
                className="w-full rounded-xl border border-stone-200 px-3 py-2 font-mono text-sm outline-none focus:border-emerald-600 disabled:bg-stone-50 disabled:text-stone-600"
              />
            </div>
          </div>

          {/* Provider Integration Frame */}
          <div className="space-y-3 rounded-xl border border-stone-200/80 bg-stone-50/70 p-4">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-semibold text-stone-700">
                  Nhà cung cấp Hóa đơn điện tử
                </label>
                <select
                  disabled={!isManager}
                  value={invoiceSettingsForm.provider}
                  onChange={(e) =>
                    setInvoiceSettingsForm({ ...invoiceSettingsForm, provider: e.target.value })
                  }
                  className="w-full rounded-xl border border-stone-200 bg-white px-3 py-2 text-sm outline-none focus:border-emerald-600 disabled:bg-stone-50 disabled:text-stone-600"
                >
                  {INVOICE_PROVIDERS.map((p) => (
                    <option key={p.value} value={p.value}>
                      {p.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-stone-700">
                  Thuế suất mặc định (cho mẫu 1C)
                </label>
                <select
                  disabled={!isManager}
                  value={invoiceSettingsForm.default_vat_rate}
                  onChange={(e) =>
                    setInvoiceSettingsForm({
                      ...invoiceSettingsForm,
                      default_vat_rate: e.target.value,
                    })
                  }
                  className="w-full rounded-xl border border-stone-200 bg-white px-3 py-2 text-sm outline-none focus:border-emerald-600 disabled:bg-stone-50 disabled:text-stone-600"
                >
                  {VAT_RATES.map((v) => (
                    <option key={v.value} value={v.value}>
                      {v.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {invoiceSettingsForm.provider === 'minvoice' && (
              <div className="space-y-3.5 border-t border-stone-200/80 pt-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="inline-flex rounded-xl border border-stone-200 bg-white p-0.5 text-xs">
                    <button
                      type="button"
                      disabled={!isManager}
                      onClick={() =>
                        setInvoiceSettingsForm({
                          ...invoiceSettingsForm,
                          provider_is_sandbox: true,
                        })
                      }
                      className={`rounded-lg px-3 py-1.5 font-semibold transition ${
                        invoiceSettingsForm.provider_is_sandbox
                          ? 'bg-amber-100 text-amber-900'
                          : 'text-stone-600 hover:bg-stone-50'
                      }`}
                    >
                      Môi trường Test (Sandbox)
                    </button>
                    <button
                      type="button"
                      disabled={!isManager}
                      onClick={() =>
                        setInvoiceSettingsForm({
                          ...invoiceSettingsForm,
                          provider_is_sandbox: false,
                        })
                      }
                      className={`rounded-lg px-3 py-1.5 font-semibold transition ${
                        !invoiceSettingsForm.provider_is_sandbox
                          ? 'bg-emerald-700 text-white'
                          : 'text-stone-600 hover:bg-stone-50'
                      }`}
                    >
                      Môi trường Thật (Production)
                    </button>
                  </div>
                  <span className="font-mono text-[11px] text-stone-500">
                    Domain API:{' '}
                    <strong className="text-stone-800">
                      {resolveMinvoiceBaseUrl(
                        invoiceSettingsForm.provider_api_url,
                        invoiceSettingsForm.provider_is_sandbox,
                        invoiceSettingsForm.seller_tax_code
                      )}
                    </strong>
                  </span>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <div>
                    <label className="mb-1 block text-xs font-medium text-stone-700">
                      Tên đăng nhập M-Invoice <span className="text-rose-500">*</span>
                    </label>
                    <input
                      type="text"
                      disabled={!isManager}
                      autoComplete="off"
                      value={invoiceSettingsForm.provider_username}
                      onChange={(e) =>
                        setInvoiceSettingsForm({
                          ...invoiceSettingsForm,
                          provider_username: e.target.value,
                        })
                      }
                      placeholder="Username do M-Invoice cấp"
                      className="w-full rounded-xl border border-stone-200 bg-white px-3 py-2 text-xs outline-none focus:border-emerald-600 disabled:bg-stone-50"
                    />
                  </div>
                  <div>
                    <div className="mb-1 flex items-center justify-between gap-1">
                      <label className="block text-xs font-medium text-stone-700">
                        Mật khẩu API M-Invoice
                      </label>
                      {invoiceSettingsForm.provider_has_password && (
                        <span className="rounded-full bg-emerald-50 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700">
                          Đã lưu
                        </span>
                      )}
                    </div>
                    <div className="relative">
                      <input
                        type={showMinvoicePassword ? 'text' : 'password'}
                        disabled={!isManager}
                        autoComplete="new-password"
                        value={minvoicePassword}
                        onChange={(e) => setMinvoicePassword(e.target.value)}
                        placeholder={
                          invoiceSettingsForm.provider_has_password
                            ? '•••••••• (để trống nếu giữ nguyên)'
                            : 'Nhập mật khẩu API M-Invoice'
                        }
                        className="w-full rounded-xl border border-stone-200 bg-white py-2 pl-3 pr-9 text-xs outline-none focus:border-emerald-600 disabled:bg-stone-50"
                      />
                      <button
                        type="button"
                        onClick={() => setShowMinvoicePassword((v) => !v)}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-stone-400 hover:text-stone-600"
                        aria-label="Hiện/ẩn mật khẩu"
                      >
                        {showMinvoicePassword ? (
                          <EyeOff className="h-3.5 w-3.5" />
                        ) : (
                          <Eye className="h-3.5 w-3.5" />
                        )}
                      </button>
                    </div>
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-stone-700">
                      Mã đơn vị cơ sở (ma_dvcs)
                    </label>
                    <input
                      type="text"
                      disabled={!isManager}
                      value={invoiceSettingsForm.provider_branch_code}
                      onChange={(e) =>
                        setInvoiceSettingsForm({
                          ...invoiceSettingsForm,
                          provider_branch_code: e.target.value,
                        })
                      }
                      placeholder="VP"
                      className="w-full rounded-xl border border-stone-200 bg-white px-3 py-2 font-mono text-xs uppercase outline-none focus:border-emerald-600 disabled:bg-stone-50"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-xs font-medium text-stone-700">
                      Chế độ phát hành mặc định
                    </label>
                    <select
                      disabled={!isManager}
                      value={invoiceSettingsForm.provider_issue_mode}
                      onChange={(e) =>
                        setInvoiceSettingsForm({
                          ...invoiceSettingsForm,
                          provider_issue_mode: e.target.value,
                        })
                      }
                      className="w-full rounded-xl border border-stone-200 bg-white px-3 py-2 text-xs outline-none focus:border-emerald-600 disabled:bg-stone-50"
                    >
                      {MINVOICE_ISSUE_MODES.map((m) => (
                        <option key={m.value} value={m.value}>
                          {m.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-stone-700">
                      Custom API Endpoint (tùy chọn — để trống dùng mặc định)
                    </label>
                    <input
                      type="url"
                      disabled={!isManager}
                      value={invoiceSettingsForm.provider_api_url}
                      onChange={(e) =>
                        setInvoiceSettingsForm({
                          ...invoiceSettingsForm,
                          provider_api_url: e.target.value,
                        })
                      }
                      placeholder={
                        invoiceSettingsForm.provider_is_sandbox
                          ? 'https://0106026495-999.minvoice.site'
                          : 'https://0319341967.minvoice.app'
                      }
                      className="w-full rounded-xl border border-stone-200 bg-white px-3 py-2 font-mono text-xs outline-none focus:border-emerald-600 disabled:bg-stone-50"
                    />
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <div className="flex flex-wrap items-center gap-2">
                    {isManager && (
                      <button
                        type="button"
                        disabled={testingMinvoice}
                        onClick={() => void handleTestMinvoiceConnection()}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-sky-200 bg-sky-50 px-3.5 py-2 text-xs font-semibold text-sky-800 transition hover:bg-sky-100 disabled:opacity-60"
                      >
                        {testingMinvoice ? (
                          <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <PlugZap className="h-3.5 w-3.5" />
                        )}
                        {testingMinvoice
                          ? 'Đang kiểm tra kết nối...'
                          : 'Kiểm tra kết nối & Tải ký hiệu'}
                      </button>
                    )}
                    {invoiceSettingsForm.provider_last_tested_at && (
                      <span className="inline-flex items-center gap-1 text-[11px] text-emerald-700">
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        Đã kết nối thành công gần nhất:{' '}
                        {new Date(invoiceSettingsForm.provider_last_tested_at).toLocaleString('vi-VN')}
                      </span>
                    )}
                  </div>
                  <span className="text-[11px] text-stone-500">
                    Mật khẩu API được lưu riêng ở tầng máy chủ Supabase, không gửi về trình duyệt.
                  </span>
                </div>

                {minvoiceTestResult && (
                  <div
                    className={`rounded-xl px-3.5 py-2.5 text-xs ${
                      minvoiceTestResult.ok
                        ? 'border border-emerald-200 bg-emerald-50 text-emerald-900'
                        : 'border border-rose-200 bg-rose-50 text-rose-800'
                    }`}
                  >
                    <p className="font-semibold">{minvoiceTestResult.message}</p>
                    {minvoiceTestResult.ok && minvoiceSeriesList.length > 0 && (
                      <div className="mt-2">
                        <p className="mb-1.5 text-[11px] text-emerald-800">
                          Bấm vào ký hiệu bên dưới để áp dụng làm Ký hiệu hóa đơn mặc định:
                        </p>
                        <div className="flex flex-wrap gap-1.5">
                          {minvoiceSeriesList.map((s, idx) => {
                            const code = s.khhdon || s.value
                            const isSelected =
                              invoiceSettingsForm.invoice_series.toUpperCase() ===
                              code.toUpperCase()
                            return (
                              <button
                                key={`${code}-${idx}`}
                                type="button"
                                onClick={() => {
                                  const nextType = code.startsWith('2') ? '2C' : '1C'
                                  setInvoiceSettingsForm((prev) => ({
                                    ...prev,
                                    invoice_type: nextType,
                                    invoice_series: code.toUpperCase(),
                                  }))
                                  onNotify(`Đã chọn ký hiệu ${code} (${s.invoiceTypeName || nextType}).`)
                                }}
                                className={`rounded-lg px-2.5 py-1 font-mono text-[11px] font-semibold transition ${
                                  isSelected
                                    ? 'bg-emerald-700 text-white'
                                    : 'border border-emerald-300 bg-white text-emerald-900 hover:bg-emerald-100'
                                }`}
                              >
                                {code}
                                {s.invoiceTypeName ? ` • ${s.invoiceTypeName}` : ''}
                              </button>
                            )
                          })}
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            {invoiceSettingsForm.provider !== 'internal' &&
              invoiceSettingsForm.provider !== 'minvoice' && (
              <div className="space-y-3 border-t border-stone-200/80 pt-3">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <div className="sm:col-span-2">
                    <label className="mb-1 block text-xs font-medium text-stone-700">
                      API Endpoint nhà cung cấp
                    </label>
                    <input
                      type="url"
                      disabled={!isManager}
                      value={invoiceSettingsForm.provider_api_url}
                      onChange={(e) =>
                        setInvoiceSettingsForm({
                          ...invoiceSettingsForm,
                          provider_api_url: e.target.value,
                        })
                      }
                      placeholder="https://api.meinvoice.vn/..."
                      className="w-full rounded-xl border border-stone-200 bg-white px-3 py-2 font-mono text-xs outline-none focus:border-emerald-600 disabled:bg-stone-50"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-stone-700">
                      Tài khoản / App ID
                    </label>
                    <input
                      type="text"
                      disabled={!isManager}
                      value={invoiceSettingsForm.provider_username}
                      onChange={(e) =>
                        setInvoiceSettingsForm({
                          ...invoiceSettingsForm,
                          provider_username: e.target.value,
                        })
                      }
                      placeholder="Username / AppID"
                      className="w-full rounded-xl border border-stone-200 bg-white px-3 py-2 text-xs outline-none focus:border-emerald-600 disabled:bg-stone-50"
                    />
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-stone-600">
                  <label className="inline-flex items-center gap-2">
                    <input
                      type="checkbox"
                      disabled={!isManager}
                      checked={invoiceSettingsForm.provider_is_sandbox}
                      onChange={(e) =>
                        setInvoiceSettingsForm({
                          ...invoiceSettingsForm,
                          provider_is_sandbox: e.target.checked,
                        })
                      }
                      className="h-4 w-4 rounded border-stone-300 text-emerald-700 focus:ring-emerald-600"
                    />
                    <span>Chạy ở chế độ thử nghiệm (Sandbox)</span>
                  </label>
                  <span className="text-[11px] text-stone-500">
                    * Khung kết nối chờ tích hợp nhà cung cấp này.
                  </span>
                </div>
              </div>
            )}
          </div>

          {isManager && (
            <div>
              <button
                type="submit"
                disabled={savingInvoiceSettings}
                className="inline-flex items-center gap-2 rounded-xl bg-emerald-700 px-5 py-2.5 text-sm font-semibold text-white hover:bg-emerald-800 disabled:opacity-60"
              >
                <Save className="h-4 w-4" />
                {savingInvoiceSettings ? 'Đang lưu...' : 'Lưu cấu hình hóa đơn'}
              </button>
            </div>
          )}
        </form>
      </section>

      {/* Clinic User Management */}
      <section className="rounded-2xl bg-white p-6 shadow-xs ring-1 ring-stone-200/80">
        <div className="mb-5 flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700">
              <Users className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-stone-900">Quản lý người dùng phòng khám</h2>
              <p className="text-xs text-stone-500">
                Các tài khoản trong cùng phòng khám dùng chung toàn bộ dữ liệu bệnh nhân, phiếu chỉ định
                và kho thuốc
              </p>
            </div>
          </div>
          {isManager ? (
            <button
              type="button"
              onClick={openCreateUserModal}
              className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl bg-emerald-700 px-4 py-2 text-sm font-semibold text-white shadow-xs transition hover:bg-emerald-800"
            >
              <UserPlus className="h-4 w-4" />
              Tạo người dùng
            </button>
          ) : (
            <span className="inline-flex shrink-0 items-center rounded-full bg-stone-100 px-3 py-1 text-xs font-medium text-stone-600">
              Chỉ Quản lý được tạo tài khoản
            </span>
          )}
        </div>

        {loadingStaff ? (
          <div className="space-y-2.5">
            {[1, 2].map((i) => (
              <div key={i} className="h-16 animate-pulse rounded-xl bg-stone-100" />
            ))}
          </div>
        ) : staffList.length === 0 ? (
          <div className="rounded-xl border border-dashed border-stone-200 py-8 text-center text-sm text-stone-500">
            Chưa có tài khoản nhân sự nào.
          </div>
        ) : (
          <div className="overflow-hidden rounded-xl border border-stone-200/80">
            <div className="divide-y divide-stone-100">
              {pagedStaffList.map((member) => {
              const isMe = member.id === user?.id
              return (
                <div
                  key={member.id}
                  className="flex flex-col justify-between gap-2 px-4 py-3.5 sm:flex-row sm:items-center"
                >
                  <div className="flex items-center gap-3">
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-emerald-100 text-sm font-bold text-emerald-800">
                      {(member.full_name || 'U').charAt(0).toUpperCase()}
                    </div>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="text-sm font-semibold text-stone-900">{member.full_name}</p>
                        <span
                          className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ring-1 ${
                            ROLE_BADGE[member.role] || ROLE_BADGE['Bác sĩ']
                          }`}
                        >
                          {member.role}
                        </span>
                        {isMe && (
                          <span className="rounded-full bg-stone-100 px-2 py-0.5 text-[11px] font-medium text-stone-600">
                            Đang đăng nhập
                          </span>
                        )}
                      </div>
                      <p className="mt-0.5 text-xs text-stone-500">
                        {member.email || '—'}
                        {member.phone ? ` • ${member.phone}` : ''}
                        {member.specialty ? ` • ${member.specialty}` : ''}
                      </p>
                    </div>
                  </div>
                  {isManager && member.email && (
                    <button
                      type="button"
                      disabled={sendingResetForId === member.id}
                      onClick={() => void handleSendStaffPasswordReset(member)}
                      className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg border border-stone-200 bg-white px-3 py-1.5 text-xs font-medium text-stone-700 transition hover:border-emerald-300 hover:bg-emerald-50 hover:text-emerald-800 disabled:opacity-50"
                    >
                      <Mail className="h-3.5 w-3.5" />
                      {sendingResetForId === member.id ? 'Đang gửi...' : 'Gửi link đặt lại MK'}
                    </button>
                  )}
                </div>
              )
            })}
            </div>
            {staffList.length > DEFAULT_PAGE_SIZE && (
              <PaginationBar
                page={staffPage}
                totalPages={staffTotalPages}
                totalItems={staffList.length}
                pageSize={DEFAULT_PAGE_SIZE}
                onPageChange={setStaffPage}
                itemLabel="nhân sự"
              />
            )}
          </div>
        )}
      </section>

      {/* Current Account Session */}
      <section className="rounded-2xl bg-white p-6 shadow-xs ring-1 ring-stone-200/80">
        <div className="mb-4 flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-stone-100 text-stone-700">
            <User className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-base font-bold text-stone-900">Tài khoản đăng nhập</h2>
            <p className="text-xs text-stone-500">Xác thực và bảo mật dữ liệu qua Supabase Auth</p>
          </div>
        </div>

        <div className="space-y-3 text-sm">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-stone-50 px-4 py-3">
            <span className="text-stone-500">Email đăng nhập</span>
            <span className="font-semibold text-stone-900">{user?.email}</span>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-stone-50 px-4 py-3">
            <span className="text-stone-500">Chế độ phiên đăng nhập</span>
            <span className="font-semibold text-stone-900">
              {getRememberMe() ? 'Đang ghi nhớ đăng nhập' : 'Chỉ lưu trong phiên trình duyệt này'} •
              Tự đăng xuất sau 30 phút không thao tác
            </span>
          </div>
          <div className="flex items-start gap-2.5 rounded-xl border border-emerald-200/70 bg-emerald-50/60 px-4 py-3 text-xs text-emerald-900">
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700" />
            <span>
              Toàn bộ bệnh nhân, lịch hẹn, phiếu chỉ định và kho dược liệu được đồng bộ dùng chung trong
              cùng phòng khám và bảo vệ bằng Row Level Security (RLS) trên Supabase.
            </span>
          </div>
        </div>

        <div className="mt-5 flex flex-wrap items-center gap-3 border-t border-stone-200 pt-4">
          <button
            type="button"
            onClick={openChangePasswordModal}
            className="inline-flex items-center gap-2 rounded-xl border border-stone-200 bg-white px-4 py-2 text-sm font-semibold text-stone-700 transition hover:bg-stone-50"
          >
            <KeyRound className="h-4 w-4 text-emerald-700" />
            Đổi mật khẩu
          </button>
          <button
            type="button"
            onClick={() => void signOut()}
            className="inline-flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-2 text-sm font-semibold text-rose-700 transition hover:bg-rose-100"
          >
            <LogOut className="h-4 w-4" />
            Đăng xuất khỏi hệ thống
          </button>
        </div>
      </section>

      {/* Create User Modal */}
      <Modal
        open={createUserOpen}
        onClose={() => setCreateUserOpen(false)}
        title="Tạo tài khoản người dùng mới"
        subtitle="Tài khoản được kích hoạt ngay, không cần xác nhận email"
        maxWidthClass="max-w-xl"
      >
        <form onSubmit={handleCreateUser} className="space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-sm font-medium text-stone-700">
                Họ và tên <span className="text-rose-500">*</span>
              </label>
              <input
                type="text"
                required
                value={newUserForm.full_name}
                onChange={(e) => setNewUserForm({ ...newUserForm, full_name: e.target.value })}
                placeholder="Nguyễn Văn An"
                className="w-full rounded-xl border border-stone-200 px-3.5 py-2 text-sm outline-none focus:border-emerald-600"
              />
            </div>
            <div>
              <label className="mb-1 block text-sm font-medium text-stone-700">
                Chức vụ <span className="text-rose-500">*</span>
              </label>
              <select
                required
                value={newUserForm.role}
                onChange={(e) =>
                  setNewUserForm({
                    ...newUserForm,
                    role: e.target.value as (typeof STAFF_ROLES)[number],
                  })
                }
                className="w-full rounded-xl border border-stone-200 bg-white px-3.5 py-2 text-sm outline-none focus:border-emerald-600"
              >
                {STAFF_ROLES.map((item) => (
                  <option key={item} value={item}>
                    {item}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="mb-1 block text-sm font-medium text-stone-700">
              Phòng khám <span className="text-rose-500">*</span>
            </label>
            <select
              required
              disabled={isClinicLocked}
              value={newUserForm.clinic_id}
              onChange={(e) => setNewUserForm({ ...newUserForm, clinic_id: e.target.value })}
              className="w-full rounded-xl border border-stone-200 bg-white px-3.5 py-2 text-sm outline-none focus:border-emerald-600 disabled:cursor-not-allowed disabled:bg-stone-50 disabled:text-stone-600"
            >
              {clinics.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-sm font-medium text-stone-700">Chuyên khoa</label>
              <input
                type="text"
                value={newUserForm.specialty}
                onChange={(e) => setNewUserForm({ ...newUserForm, specialty: e.target.value })}
                placeholder="Y học cổ truyền"
                className="w-full rounded-xl border border-stone-200 px-3.5 py-2 text-sm outline-none focus:border-emerald-600"
              />
            </div>
            <div>
              <label className="mb-1 block text-sm font-medium text-stone-700">Số điện thoại</label>
              <input
                type="tel"
                value={newUserForm.phone}
                onChange={(e) => setNewUserForm({ ...newUserForm, phone: e.target.value })}
                placeholder="09xx xxx xxx"
                className="w-full rounded-xl border border-stone-200 px-3.5 py-2 text-sm outline-none focus:border-emerald-600"
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-sm font-medium text-stone-700">
              Email đăng nhập <span className="text-rose-500">*</span>
            </label>
            <input
              type="email"
              required
              value={newUserForm.email}
              onChange={(e) => setNewUserForm({ ...newUserForm, email: e.target.value })}
              placeholder="nhanvien@phongkhamyhct.vn"
              className="w-full rounded-xl border border-stone-200 px-3.5 py-2 text-sm outline-none focus:border-emerald-600"
            />
          </div>

          <div>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-sm font-medium text-stone-700">
                  Mật khẩu <span className="text-rose-500">*</span>
                </label>
                <div className="relative">
                  <input
                    type={showNewPassword ? 'text' : 'password'}
                    required
                    minLength={8}
                    value={newUserForm.password}
                    onChange={(e) => setNewUserForm({ ...newUserForm, password: e.target.value })}
                    placeholder="Tối thiểu 8 ký tự"
                    className="w-full rounded-xl border border-stone-200 py-2 pl-3.5 pr-10 text-sm outline-none focus:border-emerald-600"
                  />
                  <button
                    type="button"
                    onClick={() => setShowNewPassword((prev) => !prev)}
                    aria-label={showNewPassword ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-stone-400 hover:text-stone-600"
                  >
                    {showNewPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>
              <div>
                <label className="mb-1 block text-sm font-medium text-stone-700">
                  Xác nhận mật khẩu <span className="text-rose-500">*</span>
                </label>
                <input
                  type={showNewPassword ? 'text' : 'password'}
                  required
                  minLength={8}
                  value={newUserForm.confirmPassword}
                  onChange={(e) =>
                    setNewUserForm({ ...newUserForm, confirmPassword: e.target.value })
                  }
                  placeholder="Nhập lại mật khẩu"
                  className="w-full rounded-xl border border-stone-200 px-3.5 py-2 text-sm outline-none focus:border-emerald-600"
                />
              </div>
            </div>
            <PasswordChecklist password={newUserForm.password} />
          </div>

          <div className="flex justify-end gap-2.5 border-t border-stone-200 pt-4">
            <button
              type="button"
              onClick={() => setCreateUserOpen(false)}
              className="rounded-xl border border-stone-200 px-4 py-2 text-sm font-medium text-stone-700 hover:bg-stone-50"
            >
              Hủy
            </button>
            <button
              type="submit"
              disabled={creatingUser}
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-700 px-5 py-2 text-sm font-semibold text-white hover:bg-emerald-800 disabled:opacity-60"
            >
              <UserPlus className="h-4 w-4" />
              {creatingUser ? 'Đang tạo tài khoản...' : 'Tạo người dùng'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Change Own Password Modal */}
      <Modal
        open={changePasswordOpen}
        onClose={() => setChangePasswordOpen(false)}
        title="Đổi mật khẩu đăng nhập"
        subtitle={`Cập nhật mật khẩu mới cho tài khoản ${user?.email ?? ''}`}
        maxWidthClass="max-w-md"
      >
        <form onSubmit={handleChangeOwnPassword} className="space-y-4">
          <div>
            <label className="mb-1 block text-sm font-medium text-stone-700">
              Mật khẩu hiện tại <span className="text-rose-500">*</span>
            </label>
            <div className="relative">
              <input
                type={showChangePassword ? 'text' : 'password'}
                required
                autoComplete="current-password"
                value={passwordForm.currentPassword}
                onChange={(e) =>
                  setPasswordForm({ ...passwordForm, currentPassword: e.target.value })
                }
                placeholder="Nhập mật khẩu hiện tại"
                className="w-full rounded-xl border border-stone-200 py-2 pl-3.5 pr-10 text-sm outline-none focus:border-emerald-600"
              />
              <button
                type="button"
                onClick={() => setShowChangePassword((prev) => !prev)}
                aria-label={showChangePassword ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-stone-400 hover:text-stone-600"
              >
                {showChangePassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>

          <div>
            <label className="mb-1 block text-sm font-medium text-stone-700">
              Mật khẩu mới <span className="text-rose-500">*</span>
            </label>
            <input
              type={showChangePassword ? 'text' : 'password'}
              required
              minLength={8}
              autoComplete="new-password"
              value={passwordForm.newPassword}
              onChange={(e) => setPasswordForm({ ...passwordForm, newPassword: e.target.value })}
              placeholder="Tối thiểu 8 ký tự"
              className="w-full rounded-xl border border-stone-200 px-3.5 py-2 text-sm outline-none focus:border-emerald-600"
            />
            <PasswordChecklist password={passwordForm.newPassword} />
          </div>

          <div>
            <label className="mb-1 block text-sm font-medium text-stone-700">
              Xác nhận mật khẩu mới <span className="text-rose-500">*</span>
            </label>
            <input
              type={showChangePassword ? 'text' : 'password'}
              required
              minLength={8}
              autoComplete="new-password"
              value={passwordForm.confirmNewPassword}
              onChange={(e) =>
                setPasswordForm({ ...passwordForm, confirmNewPassword: e.target.value })
              }
              placeholder="Nhập lại mật khẩu mới"
              className="w-full rounded-xl border border-stone-200 px-3.5 py-2 text-sm outline-none focus:border-emerald-600"
            />
          </div>

          <div className="flex justify-end gap-2.5 border-t border-stone-200 pt-4">
            <button
              type="button"
              onClick={() => setChangePasswordOpen(false)}
              className="rounded-xl border border-stone-200 px-4 py-2 text-sm font-medium text-stone-700 hover:bg-stone-50"
            >
              Hủy
            </button>
            <button
              type="submit"
              disabled={changingPassword}
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-700 px-5 py-2 text-sm font-semibold text-white hover:bg-emerald-800 disabled:opacity-60"
            >
              <KeyRound className="h-4 w-4" />
              {changingPassword ? 'Đang cập nhật...' : 'Cập nhật mật khẩu'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  )
}
