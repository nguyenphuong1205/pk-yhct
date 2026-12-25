import { useCallback, useEffect, useMemo, useState } from 'react'
import type { FormEvent } from 'react'
import {
  Edit3,
  Eye,
  EyeOff,
  Mail,
  Save,
  Search,
  ShieldAlert,
  UserPlus,
  Users,
} from 'lucide-react'
import { supabase } from '../lib/supabase'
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
import { ROLE_META, type StaffRole } from '../lib/permissions'
import type { Clinic, Profile } from '../types/database'

interface ClinicUsersPageProps {
  onNotify: (message: string, type?: 'success' | 'error') => void
}

const ROLE_BADGE: Record<string, string> = {
  'Quản lý': ROLE_META['Quản lý'].badgeClass,
  'Bác sĩ': ROLE_META['Bác sĩ'].badgeClass,
  'Y sĩ': ROLE_META['Y sĩ'].badgeClass,
  'Điều dưỡng': ROLE_META['Điều dưỡng'].badgeClass,
  'Lễ tân': ROLE_META['Lễ tân'].badgeClass,
  'Nhà thuốc': ROLE_META['Nhà thuốc'].badgeClass,
}

export function ClinicUsersPage({ onNotify }: ClinicUsersPageProps) {
  const { user, profile, isManager, refreshProfile } = useAuth()
  const [clinics, setClinics] = useState<Clinic[]>([])
  const [staffList, setStaffList] = useState<Profile[]>([])
  const [loadingStaff, setLoadingStaff] = useState(true)
  const [search, setSearch] = useState('')
  const [roleFilter, setRoleFilter] = useState('Tất cả')

  const [createUserOpen, setCreateUserOpen] = useState(false)
  const [creatingUser, setCreatingUser] = useState(false)
  const [showNewPassword, setShowNewPassword] = useState(false)
  const [sendingResetForId, setSendingResetForId] = useState<string | null>(null)
  const [editingMember, setEditingMember] = useState<Profile | null>(null)
  const [savingEdit, setSavingEdit] = useState(false)
  const [editForm, setEditForm] = useState({
    full_name: '',
    role: 'Bác sĩ' as (typeof STAFF_ROLES)[number],
    specialty: '',
    phone: '',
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
    if (error) {
      onNotify('Không thể tải danh sách người dùng phòng khám.', 'error')
    } else {
      setStaffList([...(data ?? [])].sort((a, b) => compareVi(a.full_name, b.full_name)))
    }
    setLoadingStaff(false)
  }, [onNotify])

  useEffect(() => {
    if (!isManager) {
      setLoadingStaff(false)
      return
    }
    let active = true
    supabase
      .from('clinics')
      .select('*')
      .eq('is_active', true)
      .order('name', { ascending: true })
      .then(({ data }) => {
        if (active) setClinics(data ?? [])
      })
    void loadStaff()
    return () => {
      active = false
    }
  }, [isManager, loadStaff])

  const filteredStaff = useMemo(() => {
    const q = search.trim().toLowerCase()
    return staffList.filter((member) => {
      const matchRole = roleFilter === 'Tất cả' || member.role === roleFilter
      if (!matchRole) return false
      if (!q) return true
      return (
        (member.full_name ?? '').toLowerCase().includes(q) ||
        (member.email ?? '').toLowerCase().includes(q) ||
        (member.phone ?? '').toLowerCase().includes(q) ||
        (member.specialty ?? '').toLowerCase().includes(q)
      )
    })
  }, [staffList, search, roleFilter])

  const {
    page: staffPage,
    setPage: setStaffPage,
    totalPages: staffTotalPages,
    pageItems: pagedStaffList,
  } = usePagination(filteredStaff, DEFAULT_PAGE_SIZE, `${search}|${roleFilter}`)

  if (!isManager) {
    return (
      <div className="mx-auto max-w-xl rounded-2xl border border-amber-200 bg-amber-50/70 p-8 text-center">
        <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-amber-100 text-amber-700">
          <ShieldAlert className="h-6 w-6" />
        </div>
        <h2 className="text-base font-bold text-stone-900">Không có quyền truy cập</h2>
        <p className="mt-1.5 text-sm text-stone-600">
          Chức năng <strong>Quản lý người dùng</strong> chỉ được cấp quyền cho tài khoản{' '}
          <strong>Quản lý</strong>.
        </p>
      </div>
    )
  }

  const isClinicLocked = Boolean(profile?.clinic_id)

  const openCreateUserModal = () => {
    const defaultClinicId = profile?.clinic_id
      ? String(profile.clinic_id)
      : clinics[0]
        ? String(clinics[0].id)
        : ''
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

  const openEditUserModal = (member: Profile) => {
    const resolvedRole: (typeof STAFF_ROLES)[number] = STAFF_ROLES.includes(
      member.role as (typeof STAFF_ROLES)[number]
    )
      ? (member.role as (typeof STAFF_ROLES)[number])
      : 'Bác sĩ'
    setEditingMember(member)
    setEditForm({
      full_name: member.full_name || '',
      role: resolvedRole,
      specialty: member.specialty || '',
      phone: member.phone || '',
    })
  }

  const handleSaveEditUser = async (e: FormEvent) => {
    e.preventDefault()
    if (!editingMember || !isManager) return

    const cleanName = editForm.full_name.trim()
    if (!cleanName) {
      onNotify('Vui lòng nhập họ và tên người dùng.', 'error')
      return
    }

    if (
      editingMember.role === 'Quản lý' &&
      editForm.role !== 'Quản lý' &&
      staffList.filter((m) => m.role === 'Quản lý' && m.id !== editingMember.id).length === 0
    ) {
      onNotify('Phòng khám phải có ít nhất 1 tài khoản Quản lý.', 'error')
      return
    }

    setSavingEdit(true)
    try {
      const { error } = await supabase
        .from('profiles')
        .update({
          full_name: cleanName,
          role: editForm.role,
          specialty: editForm.specialty.trim(),
          phone: editForm.phone.trim() || null,
        })
        .eq('id', editingMember.id)

      if (error) throw error

      if (editingMember.id === user?.id) {
        await refreshProfile()
      }
      setEditingMember(null)
      await loadStaff()
      onNotify(`Đã cập nhật thông tin tài khoản "${cleanName}".`)
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : 'Không thể cập nhật thông tin người dùng.',
        'error'
      )
    } finally {
      setSavingEdit(false)
    }
  }

  const handleSendStaffPasswordReset = async (member: Profile) => {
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

  const handleCreateUser = async (e: FormEvent) => {
    e.preventDefault()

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
        p_specialty: newUserForm.specialty.trim(),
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

  const managerCount = staffList.filter((m) => m.role === 'Quản lý').length
  const doctorCount = staffList.filter((m) => m.role === 'Bác sĩ').length
  const assistantCount = staffList.filter((m) => m.role === 'Y sĩ').length

  return (
    <div className="space-y-5">
      {/* KPI Summary */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="rounded-2xl bg-white p-4 shadow-xs ring-1 ring-stone-200/80">
          <p className="text-xs font-medium text-stone-500">Tổng nhân sự</p>
          <p className="mt-1 text-2xl font-bold text-stone-900">{staffList.length}</p>
        </div>
        <div className="rounded-2xl bg-white p-4 shadow-xs ring-1 ring-stone-200/80">
          <p className="text-xs font-medium text-stone-500">Quản lý</p>
          <p className="mt-1 text-2xl font-bold text-amber-700">{managerCount}</p>
        </div>
        <div className="rounded-2xl bg-white p-4 shadow-xs ring-1 ring-stone-200/80">
          <p className="text-xs font-medium text-stone-500">Bác sĩ</p>
          <p className="mt-1 text-2xl font-bold text-emerald-700">{doctorCount}</p>
        </div>
        <div className="rounded-2xl bg-white p-4 shadow-xs ring-1 ring-stone-200/80">
          <p className="text-xs font-medium text-stone-500">Y sĩ</p>
          <p className="mt-1 text-2xl font-bold text-sky-700">{assistantCount}</p>
        </div>
      </div>

      {/* Toolbar */}
      <div className="flex flex-col gap-3 rounded-2xl bg-white p-4 shadow-xs ring-1 ring-stone-200/80 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-1 flex-wrap items-center gap-2.5">
          <div className="relative min-w-[220px] flex-1 sm:max-w-sm">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-stone-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Tìm theo họ tên, email, SĐT, chuyên khoa..."
              className="w-full rounded-xl border border-stone-200 py-2 pl-10 pr-3.5 text-sm outline-none focus:border-emerald-600"
            />
          </div>
          <select
            value={roleFilter}
            onChange={(e) => setRoleFilter(e.target.value)}
            className="rounded-xl border border-stone-200 bg-white px-3 py-2 text-sm text-stone-700 outline-none focus:border-emerald-600"
          >
            <option value="Tất cả">Tất cả chức vụ</option>
            {STAFF_ROLES.map((item) => (
              <option key={item} value={item}>
                {item}
              </option>
            ))}
          </select>
        </div>

        <button
          type="button"
          onClick={openCreateUserModal}
          className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl bg-emerald-700 px-4 py-2 text-sm font-semibold text-white shadow-xs transition hover:bg-emerald-800"
        >
          <UserPlus className="h-4 w-4" />
          Tạo người dùng
        </button>
      </div>

      {/* Staff List */}
      <div className="rounded-2xl bg-white shadow-xs ring-1 ring-stone-200/80">
        {loadingStaff ? (
          <div className="space-y-2.5 p-5">
            {[1, 2, 3].map((i) => (
              <div key={i} className="h-16 animate-pulse rounded-xl bg-stone-100" />
            ))}
          </div>
        ) : filteredStaff.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-4 py-14 text-center">
            <Users className="mb-3 h-10 w-10 text-stone-300" />
            <p className="text-sm font-semibold text-stone-800">
              {staffList.length === 0
                ? 'Chưa có tài khoản nhân sự nào.'
                : 'Không tìm thấy nhân sự phù hợp.'}
            </p>
            <p className="mt-1 text-xs text-stone-500">
              Các tài khoản trong cùng phòng khám dùng chung dữ liệu bệnh nhân, phiếu chỉ định và
              kho thuốc.
            </p>
          </div>
        ) : (
          <>
            <div className="divide-y divide-stone-100">
              {pagedStaffList.map((member) => {
                const isMe = member.id === user?.id
                return (
                  <div
                    key={member.id}
                    className="flex flex-col justify-between gap-2 px-5 py-3.5 transition hover:bg-emerald-50/25 sm:flex-row sm:items-center"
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
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => openEditUserModal(member)}
                        className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg border border-stone-200 bg-white px-3 py-1.5 text-xs font-medium text-stone-700 transition hover:border-emerald-300 hover:bg-emerald-50 hover:text-emerald-800"
                      >
                        <Edit3 className="h-3.5 w-3.5" />
                        Chỉnh sửa
                      </button>
                      {member.email && (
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
                  </div>
                )
              })}
            </div>

            <PaginationBar
              page={staffPage}
              totalPages={staffTotalPages}
              totalItems={filteredStaff.length}
              pageSize={DEFAULT_PAGE_SIZE}
              onPageChange={setStaffPage}
              itemLabel="nhân sự"
            />
          </>
        )}
      </div>

      {/* Edit User Modal */}
      <Modal
        open={Boolean(editingMember)}
        onClose={() => setEditingMember(null)}
        title="Chỉnh sửa thông tin người dùng"
        subtitle={editingMember?.email ? `Tài khoản: ${editingMember.email}` : undefined}
        maxWidthClass="max-w-lg"
      >
        {editingMember && (
          <form onSubmit={handleSaveEditUser} className="space-y-4">
            <div>
              <label className="mb-1 block text-sm font-medium text-stone-700">
                Email đăng nhập
              </label>
              <input
                type="email"
                disabled
                value={editingMember.email || ''}
                className="w-full cursor-not-allowed rounded-xl border border-stone-200 bg-stone-50 px-3.5 py-2 text-sm text-stone-500 outline-none"
              />
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-sm font-medium text-stone-700">
                  Họ và tên <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={editForm.full_name}
                  onChange={(e) => setEditForm({ ...editForm, full_name: e.target.value })}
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
                  value={editForm.role}
                  onChange={(e) =>
                    setEditForm({
                      ...editForm,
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
                {ROLE_META[editForm.role as StaffRole] && (
                  <p className="mt-1.5 text-[11px] leading-snug text-stone-500">
                    {ROLE_META[editForm.role as StaffRole].summary}
                  </p>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-sm font-medium text-stone-700">Chuyên khoa</label>
                <input
                  type="text"
                  value={editForm.specialty}
                  onChange={(e) => setEditForm({ ...editForm, specialty: e.target.value })}
                  placeholder="Y học cổ truyền"
                  className="w-full rounded-xl border border-stone-200 px-3.5 py-2 text-sm outline-none focus:border-emerald-600"
                />
              </div>
              <div>
                <label className="mb-1 block text-sm font-medium text-stone-700">
                  Số điện thoại
                </label>
                <input
                  type="tel"
                  value={editForm.phone}
                  onChange={(e) => setEditForm({ ...editForm, phone: e.target.value })}
                  placeholder="09xx xxx xxx"
                  className="w-full rounded-xl border border-stone-200 px-3.5 py-2 text-sm outline-none focus:border-emerald-600"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2.5 border-t border-stone-200 pt-4">
              <button
                type="button"
                onClick={() => setEditingMember(null)}
                className="rounded-xl border border-stone-200 px-4 py-2 text-sm font-medium text-stone-700 hover:bg-stone-50"
              >
                Hủy
              </button>
              <button
                type="submit"
                disabled={savingEdit}
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-700 px-5 py-2 text-sm font-semibold text-white hover:bg-emerald-800 disabled:opacity-60"
              >
                <Save className="h-4 w-4" />
                {savingEdit ? 'Đang lưu...' : 'Lưu'}
              </button>
            </div>
          </form>
        )}
      </Modal>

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
              {ROLE_META[newUserForm.role as StaffRole] && (
                <p className="mt-1.5 text-[11px] leading-snug text-stone-500">
                  {ROLE_META[newUserForm.role as StaffRole].summary}
                </p>
              )}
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
              {creatingUser ? 'Đang lưu...' : 'Lưu'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  )
}
