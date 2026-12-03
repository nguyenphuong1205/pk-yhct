import { useCallback, useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import {
  Building2,
  Eye,
  EyeOff,
  KeyRound,
  LogOut,
  Mail,
  MapPin,
  Save,
  ShieldCheck,
  User,
  UserPlus,
  Users,
} from 'lucide-react'
import { createEphemeralAuthClient, supabase } from '../lib/supabase'
import { useAuth } from '../contexts/AuthContext'
import { Modal } from '../components/Modal'
import { STAFF_ROLES, compareVi, translateAuthError } from '../lib/format'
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

  // Clinic staff management
  const [staffList, setStaffList] = useState<Profile[]>([])
  const [loadingStaff, setLoadingStaff] = useState(true)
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

      const { error } = await supabase.from('profiles').upsert(
        {
          id: user.id,
          email: user.email ?? null,
          full_name: fullName.trim() || 'Bác sĩ YHCT',
          role: effectiveRole,
          specialty: specialty.trim() || 'Bác sĩ Y học cổ truyền',
          clinic_id: effectiveClinic.id,
          clinic_name: effectiveClinic.name,
          phone: phone.trim() || effectiveClinic.phone || null,
        },
        { onConflict: 'id' }
      )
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
    if (passwordForm.newPassword.length < 6) {
      onNotify('Mật khẩu mới phải có ít nhất 6 ký tự.', 'error')
      return
    }
    if (passwordForm.newPassword !== passwordForm.confirmNewPassword) {
      onNotify('Mật khẩu xác nhận không khớp.', 'error')
      return
    }

    setChangingPassword(true)
    try {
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
    if (newUserForm.password.length < 6) {
      onNotify('Mật khẩu phải có ít nhất 6 ký tự.', 'error')
      return
    }
    if (newUserForm.password !== newUserForm.confirmPassword) {
      onNotify('Mật khẩu xác nhận không khớp.', 'error')
      return
    }

    setCreatingUser(true)
    try {
      const ephemeralClient = createEphemeralAuthClient()
      const { data, error } = await ephemeralClient.auth.signUp({
        email: newUserForm.email.trim(),
        password: newUserForm.password,
        options: {
          data: {
            full_name: newUserForm.full_name.trim(),
            role: newUserForm.role,
            specialty: newUserForm.specialty.trim() || 'Y học cổ truyền',
            phone: newUserForm.phone.trim() || null,
            clinic_id: targetClinic.id,
            clinic_name: targetClinic.name,
          },
        },
      })

      if (error) throw error

      // Clear ephemeral in-memory session if auto-confirmed
      if (data.session) {
        await ephemeralClient.auth.signOut()
      }

      setCreateUserOpen(false)
      await loadStaff()

      if (data.session) {
        onNotify(
          `Đã tạo tài khoản "${newUserForm.full_name.trim()}" (${newUserForm.email.trim()}) thành công! Người dùng có thể đăng nhập ngay.`
        )
      } else {
        onNotify(
          `Đã tạo tài khoản "${newUserForm.full_name.trim()}". Người dùng cần xác nhận email (${newUserForm.email.trim()}) trước khi đăng nhập.`
        )
      }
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
              Chọn cơ sở phòng khám áp dụng cho thanh điều hướng và mẫu in phiếu khám / đơn thuốc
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
                Các tài khoản trong cùng phòng khám dùng chung toàn bộ dữ liệu bệnh nhân, phiếu khám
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
          <div className="divide-y divide-stone-100 rounded-xl border border-stone-200/80">
            {staffList.map((member) => {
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
          <div className="flex items-start gap-2.5 rounded-xl border border-emerald-200/70 bg-emerald-50/60 px-4 py-3 text-xs text-emerald-900">
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700" />
            <span>
              Toàn bộ bệnh nhân, lịch hẹn, phiếu khám và kho dược liệu được đồng bộ dùng chung trong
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
        subtitle="Tạo tài khoản đăng nhập mới cho Bác sĩ, Y sĩ hoặc Quản lý của phòng khám"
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

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-sm font-medium text-stone-700">
                Mật khẩu <span className="text-rose-500">*</span>
              </label>
              <div className="relative">
                <input
                  type={showNewPassword ? 'text' : 'password'}
                  required
                  minLength={6}
                  value={newUserForm.password}
                  onChange={(e) => setNewUserForm({ ...newUserForm, password: e.target.value })}
                  placeholder="Tối thiểu 6 ký tự"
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
                minLength={6}
                value={newUserForm.confirmPassword}
                onChange={(e) =>
                  setNewUserForm({ ...newUserForm, confirmPassword: e.target.value })
                }
                placeholder="Nhập lại mật khẩu"
                className="w-full rounded-xl border border-stone-200 px-3.5 py-2 text-sm outline-none focus:border-emerald-600"
              />
            </div>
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
              minLength={6}
              autoComplete="new-password"
              value={passwordForm.newPassword}
              onChange={(e) => setPasswordForm({ ...passwordForm, newPassword: e.target.value })}
              placeholder="Tối thiểu 6 ký tự"
              className="w-full rounded-xl border border-stone-200 px-3.5 py-2 text-sm outline-none focus:border-emerald-600"
            />
          </div>

          <div>
            <label className="mb-1 block text-sm font-medium text-stone-700">
              Xác nhận mật khẩu mới <span className="text-rose-500">*</span>
            </label>
            <input
              type={showChangePassword ? 'text' : 'password'}
              required
              minLength={6}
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
