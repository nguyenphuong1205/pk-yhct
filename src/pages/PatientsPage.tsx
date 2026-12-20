import { useCallback, useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import {
  AlertTriangle,
  ArrowRight,
  Edit2,
  Eye,
  Plus,
  Search,
  Stethoscope,
  Trash2,
  UserPlus,
  Phone,
  MapPin,
} from 'lucide-react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../contexts/AuthContext'
import { Modal } from '../components/Modal'
import {
  CLINIC_ROOMS,
  checkPatientOpenDossier,
  createNewDossierForPatient,
} from '../components/ClinicWorkbenchModals'
import type { OpenDossierInfo } from '../components/ClinicWorkbenchModals'
import { VietnamAddressInput } from '../components/VietnamAddressInput'
import {
  calculateAge,
  compareVi,
  formatCurrency,
  formatDate,
  formatDateTime,
} from '../lib/format'
import type { MedicalRecord, Patient } from '../types/database'

interface PatientsPageProps {
  onOpenPatientInClinic?: (patientId: number) => void
  onNotify: (message: string, type?: 'success' | 'error') => void
}

interface PatientFormState {
  patient_code: string
  full_name: string
  gender: string
  date_of_birth: string
  phone: string
  cccd: string
  address: string
  tax_code: string
  company_name: string
  company_address: string
}

const emptyForm = (nextCode: string): PatientFormState => ({
  patient_code: nextCode,
  full_name: '',
  gender: 'Nữ',
  date_of_birth: '',
  phone: '',
  cccd: '',
  address: '',
  tax_code: '',
  company_name: '',
  company_address: '',
})

export function PatientsPage({ onOpenPatientInClinic, onNotify }: PatientsPageProps) {
  const { user, profile, isManager } = useAuth()
  const [patients, setPatients] = useState<Patient[]>([])
  const [loading, setLoading] = useState(true)
  const [search, setSearch] = useState('')

  const [modalOpen, setModalOpen] = useState(false)
  const [editing, setEditing] = useState<Patient | null>(null)
  const currentYearPrefix = String(new Date().getFullYear()).slice(-2)
  const [form, setForm] = useState<PatientFormState>(emptyForm(`${currentYearPrefix}00000001`))
  const [saving, setSaving] = useState(false)

  const [detailPatient, setDetailPatient] = useState<Patient | null>(null)
  const [detailRecords, setDetailRecords] = useState<MedicalRecord[]>([])
  const [detailLoading, setDetailLoading] = useState(false)

  const [receivePatient, setReceivePatient] = useState<Patient | null>(null)
  const [receiveRoom, setReceiveRoom] = useState(CLINIC_ROOMS[0])
  const [receiveStatus, setReceiveStatus] = useState<'Chờ khám' | 'Đang điều trị'>('Chờ khám')
  const [receiving, setReceiving] = useState(false)
  const [checkingOpenDossier, setCheckingOpenDossier] = useState(false)
  const [receiveOpenDossier, setReceiveOpenDossier] = useState<OpenDossierInfo | null>(null)

  const loadPatients = useCallback(async () => {
    setLoading(true)
    const { data, error } = await supabase
      .from('patients')
      .select('*')
      .order('patient_code', { ascending: true })

    if (error) {
      onNotify('Không thể tải danh sách bệnh nhân.', 'error')
    } else {
      setPatients([...(data ?? [])].sort((a, b) => compareVi(b.patient_code, a.patient_code)))
    }
    setLoading(false)
  }, [onNotify])

  useEffect(() => {
    void loadPatients()
  }, [loadPatients])

  const generateNextCode = () => {
    const yearPrefix = String(new Date().getFullYear()).slice(-2)
    const yearRegex = new RegExp(`^${yearPrefix}(\\d{8})$`)
    const nums = patients
      .map((p) => {
        const match = p.patient_code.trim().match(yearRegex)
        return match ? Number(match[1]) : 0
      })
      .filter((n) => !Number.isNaN(n))
    const maxNum = nums.length > 0 ? Math.max(...nums) : 0
    return `${yearPrefix}${String(maxNum + 1).padStart(8, '0')}`
  }

  const openCreateModal = () => {
    setEditing(null)
    setForm(emptyForm(generateNextCode()))
    setModalOpen(true)
  }

  const openEditModal = (patient: Patient) => {
    setEditing(patient)
    setForm({
      patient_code: patient.patient_code,
      full_name: patient.full_name,
      gender: patient.gender,
      date_of_birth: patient.date_of_birth ?? '',
      phone: patient.phone ?? '',
      cccd: patient.cccd ?? '',
      address: patient.address ?? '',
      tax_code: patient.tax_code ?? '',
      company_name: patient.company_name ?? '',
      company_address: patient.company_address ?? '',
    })
    setModalOpen(true)
  }

  const openDetailModal = async (patient: Patient) => {
    setDetailPatient(patient)
    setDetailLoading(true)
    const { data } = await supabase
      .from('medical_records')
      .select('*')
      .eq('patient_id', patient.id)
      .order('visit_date', { ascending: false })
    setDetailRecords(data ?? [])
    setDetailLoading(false)
  }

  const openReceiveModal = (patient: Patient) => {
    setReceivePatient(patient)
    setReceiveRoom(CLINIC_ROOMS[0])
    setReceiveStatus('Chờ khám')
    setReceiveOpenDossier(null)
    setCheckingOpenDossier(true)
    void checkPatientOpenDossier(patient.id).then((info) => {
      setReceiveOpenDossier(info)
      setCheckingOpenDossier(false)
    })
  }

  const handleConfirmReceive = async () => {
    if (!user || !receivePatient) return
    setReceiving(true)
    try {
      const result = await createNewDossierForPatient({
        userId: user.id,
        patientId: receivePatient.id,
        roomName: receiveRoom,
        examStatus: receiveStatus,
        doctorName: profile?.full_name || null,
      })
      if (result.openDossier) {
        setReceiveOpenDossier(result.openDossier)
        onNotify(
          `Bệnh nhân ${receivePatient.full_name} hiện đang có hồ sơ mở (${result.openDossier.latestStatus} • ${result.openDossier.count} ngày khám). Vui lòng tiếp tục khám hoặc kết thúc hồ sơ hiện tại.`,
          'error'
        )
        return
      }
      onNotify(
        `Đã nhận bệnh nhân ${receivePatient.full_name} vào ${receiveRoom} (${receiveStatus}).`
      )
      setReceivePatient(null)
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : 'Không thể tiếp nhận bệnh nhân.',
        'error'
      )
    } finally {
      setReceiving(false)
    }
  }

  const handleSave = async (e: FormEvent) => {
    e.preventDefault()
    if (!user) return

    setSaving(true)

    const basePayload = {
      full_name: form.full_name.trim().toLocaleUpperCase('vi-VN'),
      gender: form.gender,
      date_of_birth: form.date_of_birth || null,
      phone: form.phone.trim() || null,
      cccd: form.cccd.trim() || null,
      address: form.address.trim() || null,
      tax_code: form.tax_code.trim() || null,
      company_name: form.company_name.trim() || null,
      company_address: form.company_address.trim() || null,
      constitution: editing?.constitution || 'Chưa phân loại',
      medical_history: editing?.medical_history ?? null,
      notes: editing?.notes ?? null,
    }

    try {
      if (editing) {
        const { error } = await supabase.from('patients').update(basePayload).eq('id', editing.id)
        if (error) throw error
        onNotify('Đã cập nhật hồ sơ bệnh nhân.')
      } else {
        const { data: created, error } = await supabase
          .from('patients')
          .insert({
            ...basePayload,
            patient_code: generateNextCode(),
            user_id: user.id,
          })
          .select('patient_code')
          .single()
        if (error) throw error
        onNotify(`Đã thêm bệnh nhân mới (Mã BN: ${created?.patient_code ?? ''}).`)
      }
      setModalOpen(false)
      void loadPatients()
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : typeof err === 'object' && err !== null && 'message' in err && typeof err.message === 'string'
            ? err.message
            : 'Không thể lưu hồ sơ bệnh nhân.'
      onNotify(
        msg.includes('unique') ? 'Mã bệnh nhân này đã tồn tại. Vui lòng thử lại.' : msg,
        'error'
      )
    } finally {
      setSaving(false)
    }
  }

  const handleDelete = async (patient: Patient) => {
    if (!isManager) {
      onNotify('Chỉ tài khoản Quản lý mới có quyền xóa dữ liệu.', 'error')
      return
    }
    const confirmed = window.confirm(
      `Bạn có chắc muốn xóa bệnh nhân "${patient.full_name}" (${patient.patient_code})? Toàn bộ lịch hẹn và phiếu chỉ định liên quan cũng sẽ bị xóa.`
    )
    if (!confirmed) return

    const { error } = await supabase.from('patients').delete().eq('id', patient.id)
    if (error) {
      onNotify('Không thể xóa bệnh nhân.', 'error')
      return
    }
    onNotify(`Đã xóa hồ sơ bệnh nhân ${patient.full_name}.`)
    void loadPatients()
  }

  const filtered = patients.filter((p) => {
    const q = search.trim().toLowerCase()
    return (
      !q ||
      p.full_name.toLowerCase().includes(q) ||
      p.patient_code.toLowerCase().includes(q) ||
      (p.phone ?? '').toLowerCase().includes(q) ||
      (p.cccd ?? '').toLowerCase().includes(q) ||
      (p.tax_code ?? '').toLowerCase().includes(q) ||
      (p.company_name ?? '').toLowerCase().includes(q)
    )
  })

  return (
    <div className="space-y-5">
      {/* Toolbar */}
      <div className="flex flex-col justify-between gap-3 rounded-2xl bg-white p-4 shadow-xs ring-1 ring-stone-200/80 sm:flex-row sm:items-center">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-stone-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Tìm theo họ tên, mã bệnh nhân, SĐT, CCCD, MST, tên công ty..."
            className="w-full rounded-xl border border-stone-200 py-2 pl-10 pr-3.5 text-sm outline-none transition focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15"
          />
        </div>

        <button
          type="button"
          onClick={openCreateModal}
          className="inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-700 px-4 py-2 text-sm font-semibold text-white shadow-xs transition hover:bg-emerald-800"
        >
          <Plus className="h-4 w-4" />
          Thêm bệnh nhân
        </button>
      </div>

      {/* Patient List */}
      <div className="rounded-2xl bg-white shadow-xs ring-1 ring-stone-200/80">
        {loading ? (
          <div className="space-y-3 p-5">
            {[1, 2, 3, 4].map((i) => (
              <div key={i} className="h-14 animate-pulse rounded-xl bg-stone-100" />
            ))}
          </div>
        ) : filtered.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-4 py-14 text-center">
            <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-stone-100 text-stone-400">
              <UserPlus className="h-6 w-6" />
            </div>
            <p className="text-sm font-semibold text-stone-800">Không tìm thấy hồ sơ bệnh nhân</p>
            <p className="mt-1 text-xs text-stone-500">
              Thêm bệnh nhân mới hoặc thay đổi từ khóa tìm kiếm.
            </p>
          </div>
        ) : (
          <>
            {/* Desktop Table */}
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-stone-200 bg-stone-50/70 text-xs font-semibold uppercase tracking-wide text-stone-500">
                    <th className="px-5 py-3.5">Mã BN</th>
                    <th className="px-4 py-3.5">Họ và tên</th>
                    <th className="px-4 py-3.5">Giới / Ngày sinh</th>
                    <th className="px-4 py-3.5">SĐT / CCCD</th>
                    <th className="px-4 py-3.5">Địa chỉ</th>
                    <th className="px-5 py-3.5 text-right">Thao tác</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-100">
                  {filtered.map((p) => (
                    <tr key={p.id} className="transition hover:bg-emerald-50/25">
                      <td className="px-5 py-3.5 font-mono text-xs font-semibold text-emerald-800">
                        {p.patient_code}
                      </td>
                      <td className="px-4 py-3.5">
                        <p className="font-semibold text-stone-900">{p.full_name}</p>
                        {p.company_name && (
                          <p className="mt-0.5 text-xs text-stone-500">
                            {p.company_name}
                            {p.tax_code ? ` • MST: ${p.tax_code}` : ''}
                          </p>
                        )}
                      </td>
                      <td className="px-4 py-3.5 text-stone-600">
                        <p>
                          <span
                            className={`inline-flex rounded-full px-2 py-0.5 text-xs font-medium ${
                              p.gender === 'Nữ'
                                ? 'bg-pink-50 text-pink-700'
                                : 'bg-sky-50 text-sky-700'
                            }`}
                          >
                            {p.gender}
                          </span>{' '}
                          <span className="text-xs text-stone-500">
                            ({calculateAge(p.date_of_birth)})
                          </span>
                        </p>
                        <p className="mt-0.5 text-xs text-stone-500">
                          {formatDate(p.date_of_birth)}
                        </p>
                      </td>
                      <td className="px-4 py-3.5 font-mono text-xs text-stone-700">
                        <p>{p.phone || '—'}</p>
                        <p className="mt-0.5 text-stone-500">
                          {p.cccd ? `CCCD: ${p.cccd}` : 'CCCD: —'}
                        </p>
                      </td>
                      <td className="max-w-xs px-4 py-3.5 text-xs text-stone-600">
                        {p.address || '—'}
                      </td>
                      <td className="px-5 py-3.5">
                        <div className="flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => openReceiveModal(p)}
                            title="Nhận bệnh"
                            aria-label="Nhận bệnh"
                            className="rounded-lg p-1.5 text-stone-500 hover:bg-emerald-50 hover:text-emerald-700"
                          >
                            <Stethoscope className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => openDetailModal(p)}
                            title="Xem lịch sử khám"
                            className="rounded-lg p-1.5 text-stone-500 hover:bg-stone-100 hover:text-emerald-700"
                          >
                            <Eye className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => openEditModal(p)}
                            title="Chỉnh sửa"
                            className="rounded-lg p-1.5 text-stone-500 hover:bg-stone-100 hover:text-stone-900"
                          >
                            <Edit2 className="h-4 w-4" />
                          </button>
                          {isManager && (
                            <button
                              type="button"
                              onClick={() => handleDelete(p)}
                              title="Xóa"
                              className="rounded-lg p-1.5 text-stone-500 hover:bg-rose-50 hover:text-rose-600"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Mobile Cards */}
            <div className="divide-y divide-stone-100 md:hidden">
              {filtered.map((p) => (
                <div key={p.id} className="space-y-2.5 p-4">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-xs font-bold text-emerald-800">
                          {p.patient_code}
                        </span>
                      </div>
                      <p className="mt-1 font-semibold text-stone-900">{p.full_name}</p>
                      <p className="text-xs text-stone-500">
                        {p.gender} • {calculateAge(p.date_of_birth)}
                      </p>
                    </div>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => openReceiveModal(p)}
                        title="Nhận bệnh"
                        aria-label="Nhận bệnh"
                        className="rounded-lg p-2 text-stone-500 hover:bg-emerald-50 hover:text-emerald-700"
                      >
                        <Stethoscope className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => openDetailModal(p)}
                        className="rounded-lg p-2 text-stone-500 hover:bg-stone-100"
                      >
                        <Eye className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => openEditModal(p)}
                        className="rounded-lg p-2 text-stone-500 hover:bg-stone-100"
                      >
                        <Edit2 className="h-4 w-4" />
                      </button>
                      {isManager && (
                        <button
                          type="button"
                          onClick={() => handleDelete(p)}
                          className="rounded-lg p-2 text-rose-500 hover:bg-rose-50"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      )}
                    </div>
                  </div>
                  {(p.phone || p.address) && (
                    <div className="space-y-1 text-xs text-stone-600">
                      {p.phone && (
                        <p className="flex items-center gap-1.5">
                          <Phone className="h-3.5 w-3.5 text-stone-400" />
                          {p.phone}
                        </p>
                      )}
                      {p.address && (
                        <p className="flex items-center gap-1.5">
                          <MapPin className="h-3.5 w-3.5 text-stone-400" />
                          {p.address}
                        </p>
                      )}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </>
        )}
      </div>

      {/* Add / Edit Patient Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? 'Cập nhật hồ sơ bệnh nhân' : 'Thêm bệnh nhân mới'}
        subtitle="Ghi nhận thông tin hành chính và thông tin xuất hóa đơn công ty (nếu có)"
      >
        <form onSubmit={handleSave} className="space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-sm font-medium text-stone-700">Mã bệnh nhân</label>
              <input
                type="text"
                readOnly
                disabled
                value={form.patient_code}
                className="w-full cursor-not-allowed rounded-xl border border-stone-200 bg-stone-100 px-3.5 py-2 font-mono text-sm font-semibold text-stone-600 outline-none"
              />
              <p className="mt-1 text-[11px] text-stone-400">
                {editing
                  ? 'Mã do hệ thống cấp cố định'
                  : 'Hệ thống tự cấp tự động (không thể sửa)'}
              </p>
            </div>
            <div className="sm:col-span-2">
              <label className="mb-1 block text-sm font-medium text-stone-700">
                Họ và tên <span className="text-rose-500">*</span>
              </label>
              <input
                type="text"
                required
                value={form.full_name}
                onChange={(e) => setForm({ ...form, full_name: e.target.value })}
                onBlur={(e) =>
                  setForm((prev) => ({
                    ...prev,
                    full_name: e.target.value.trim().toLocaleUpperCase('vi-VN'),
                  }))
                }
                placeholder="NGUYỄN VĂN A"
                className="w-full rounded-xl border border-stone-200 px-3.5 py-2 text-sm uppercase outline-none focus:border-emerald-600"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-sm font-medium text-stone-700">Giới tính</label>
              <select
                value={form.gender}
                onChange={(e) => setForm({ ...form, gender: e.target.value })}
                className="w-full rounded-xl border border-stone-200 bg-white px-3.5 py-2 text-sm outline-none focus:border-emerald-600"
              >
                <option value="Nam">Nam</option>
                <option value="Nữ">Nữ</option>
                <option value="Khác">Khác</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-sm font-medium text-stone-700">Ngày sinh</label>
              <input
                type="date"
                value={form.date_of_birth}
                onChange={(e) => setForm({ ...form, date_of_birth: e.target.value })}
                className="w-full rounded-xl border border-stone-200 px-3.5 py-2 text-sm outline-none focus:border-emerald-600"
              />
            </div>
            <div>
              <label className="mb-1 block text-sm font-medium text-stone-700">Số điện thoại</label>
              <input
                type="tel"
                value={form.phone}
                onChange={(e) => setForm({ ...form, phone: e.target.value })}
                placeholder="09xx xxx xxx"
                className="w-full rounded-xl border border-stone-200 px-3.5 py-2 text-sm outline-none focus:border-emerald-600"
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-sm font-medium text-stone-700">Số CCCD</label>
            <input
              type="text"
              value={form.cccd}
              onChange={(e) => setForm({ ...form, cccd: e.target.value })}
              placeholder="12 chữ số CCCD"
              className="w-full rounded-xl border border-stone-200 px-3.5 py-2 font-mono text-sm outline-none focus:border-emerald-600"
            />
          </div>

          <VietnamAddressInput
            value={form.address}
            onChange={(next) => setForm((prev) => ({ ...prev, address: next }))}
            label="Địa chỉ"
          />

          <div className="space-y-3 rounded-xl border border-stone-200/80 bg-stone-50/70 p-3.5">
            <p className="text-xs font-semibold uppercase tracking-wide text-stone-600">
              Thông tin công ty
            </p>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div>
                <label className="mb-1 block text-xs font-medium text-stone-700">Mã số thuế</label>
                <input
                  type="text"
                  value={form.tax_code}
                  onChange={(e) => setForm({ ...form, tax_code: e.target.value })}
                  placeholder="VD: 010xxxxxxx"
                  className="w-full rounded-xl border border-stone-200 bg-white px-3.5 py-2 font-mono text-sm outline-none focus:border-emerald-600"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="mb-1 block text-xs font-medium text-stone-700">Tên công ty</label>
                <input
                  type="text"
                  value={form.company_name}
                  onChange={(e) => setForm({ ...form, company_name: e.target.value })}
                  placeholder="VD: Công ty TNHH..."
                  className="w-full rounded-xl border border-stone-200 bg-white px-3.5 py-2 text-sm outline-none focus:border-emerald-600"
                />
              </div>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-stone-700">
                Địa chỉ công ty
              </label>
              <input
                type="text"
                value={form.company_address}
                onChange={(e) => setForm({ ...form, company_address: e.target.value })}
                placeholder="Địa chỉ trụ sở công ty trên hóa đơn"
                className="w-full rounded-xl border border-stone-200 bg-white px-3.5 py-2 text-sm outline-none focus:border-emerald-600"
              />
            </div>
          </div>

          <div className="flex justify-end gap-2.5 border-t border-stone-200 pt-4">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="rounded-xl border border-stone-200 px-4 py-2 text-sm font-medium text-stone-700 hover:bg-stone-50"
            >
              Hủy
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded-xl bg-emerald-700 px-5 py-2 text-sm font-semibold text-white hover:bg-emerald-800 disabled:opacity-60"
            >
              {saving ? 'Đang lưu...' : editing ? 'Lưu thay đổi' : 'Thêm bệnh nhân'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Patient Detail Modal */}
      <Modal
        open={Boolean(detailPatient)}
        onClose={() => setDetailPatient(null)}
        title={detailPatient?.full_name || 'Hồ sơ bệnh nhân'}
        subtitle={
          detailPatient
            ? `${detailPatient.patient_code} • ${detailPatient.gender} • Ngày sinh: ${formatDate(
                detailPatient.date_of_birth
              )}`
            : undefined
        }
      >
        {detailPatient && (
          <div className="space-y-5">
            <div className="grid grid-cols-1 gap-3 rounded-xl bg-stone-50 p-4 text-sm sm:grid-cols-2">
              <div>
                <p className="text-xs text-stone-500">Số điện thoại</p>
                <p className="font-medium text-stone-900">{detailPatient.phone || '—'}</p>
              </div>
              <div>
                <p className="text-xs text-stone-500">Số CCCD</p>
                <p className="font-mono font-medium text-stone-900">{detailPatient.cccd || '—'}</p>
              </div>
              <div className="sm:col-span-2">
                <p className="text-xs text-stone-500">Địa chỉ</p>
                <p className="font-medium text-stone-900">{detailPatient.address || '—'}</p>
              </div>
              {(detailPatient.tax_code ||
                detailPatient.company_name ||
                detailPatient.company_address) && (
                <>
                  <div>
                    <p className="text-xs text-stone-500">Mã số thuế</p>
                    <p className="font-mono font-medium text-stone-900">
                      {detailPatient.tax_code || '—'}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-stone-500">Tên công ty</p>
                    <p className="font-medium text-stone-900">
                      {detailPatient.company_name || '—'}
                    </p>
                  </div>
                  {detailPatient.company_address && (
                    <div className="sm:col-span-2">
                      <p className="text-xs text-stone-500">Địa chỉ công ty</p>
                      <p className="font-medium text-stone-900">{detailPatient.company_address}</p>
                    </div>
                  )}
                </>
              )}
              <div className="sm:col-span-2">
                <p className="text-xs text-stone-500">Tiền sử bệnh / Dị ứng</p>
                <p className="font-medium text-stone-900">{detailPatient.medical_history || 'Không ghi nhận'}</p>
              </div>
            </div>

            <div>
              <h3 className="mb-3 text-sm font-bold text-stone-900">
                Lịch sử khám bệnh ({detailRecords.length} lần)
              </h3>
              {detailLoading ? (
                <div className="h-20 animate-pulse rounded-xl bg-stone-100" />
              ) : detailRecords.length === 0 ? (
                <p className="rounded-xl border border-dashed border-stone-200 py-6 text-center text-sm text-stone-500">
                  Bệnh nhân chưa có phiếu chỉ định nào.
                </p>
              ) : (
                <div className="space-y-3">
                  {detailRecords.map((rec) => (
                    <div
                      key={rec.id}
                      className="rounded-xl border border-stone-200 p-3.5 text-sm"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-semibold text-stone-900">
                          {rec.tcm_diagnosis || 'Phiếu chỉ định & trị liệu'}
                        </span>
                        <span className="text-xs text-stone-500">{formatDateTime(rec.visit_date)}</span>
                      </div>
                      {rec.formula_name && (
                        <p className="mt-1 text-xs text-emerald-800">
                          Phương thang: <strong>{rec.formula_name}</strong> ({rec.dosage_days} thang)
                        </p>
                      )}
                      {rec.symptoms && (
                        <p className="mt-1 text-xs text-stone-600">Triệu chứng: {rec.symptoms}</p>
                      )}
                      <div className="mt-2 flex items-center justify-between text-xs">
                        <span className="font-semibold text-stone-800">
                          {formatCurrency(rec.total_amount)}
                        </span>
                        <span className="text-stone-500">{rec.payment_status}</span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </Modal>

      {/* Receive Patient Modal */}
      <Modal
        open={Boolean(receivePatient)}
        onClose={() => setReceivePatient(null)}
        title="Nhận bệnh nhân"
        subtitle="Tiếp nhận bệnh nhân vào danh sách khám của phòng khám"
        maxWidthClass="max-w-lg"
      >
        {receivePatient && (
          <div className="space-y-4">
            <div className="rounded-xl bg-emerald-50/70 p-3.5 ring-1 ring-emerald-200/80">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono text-xs font-bold text-emerald-800">
                  {receivePatient.patient_code}
                </span>
                <span className="text-sm font-bold text-stone-900">
                  {receivePatient.full_name}
                </span>
              </div>
              <p className="mt-1 text-xs text-stone-600">
                {receivePatient.gender} • {calculateAge(receivePatient.date_of_birth)}
                {receivePatient.phone ? ` • SĐT: ${receivePatient.phone}` : ''}
              </p>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-medium text-stone-700">Phòng khám</label>
                <select
                  value={receiveRoom}
                  onChange={(e) => setReceiveRoom(e.target.value)}
                  disabled={Boolean(receiveOpenDossier)}
                  className="w-full rounded-xl border border-stone-200 bg-white px-3 py-2 text-xs outline-none focus:border-emerald-600 disabled:bg-stone-100 disabled:text-stone-400"
                >
                  {CLINIC_ROOMS.map((r) => (
                    <option key={r} value={r}>
                      {r}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-stone-700">Trạng thái</label>
                <select
                  value={receiveStatus}
                  onChange={(e) =>
                    setReceiveStatus(e.target.value as 'Chờ khám' | 'Đang điều trị')
                  }
                  disabled={Boolean(receiveOpenDossier)}
                  className="w-full rounded-xl border border-stone-200 bg-white px-3 py-2 text-xs outline-none focus:border-emerald-600 disabled:bg-stone-100 disabled:text-stone-400"
                >
                  <option value="Chờ khám">Chờ khám</option>
                  <option value="Đang điều trị">Đang điều trị</option>
                </select>
              </div>
            </div>

            {checkingOpenDossier && (
              <div className="rounded-xl border border-stone-200 bg-stone-50 px-3.5 py-2.5 text-xs text-stone-500">
                Đang kiểm tra hồ sơ khám bệnh của bệnh nhân...
              </div>
            )}

            {!checkingOpenDossier && receiveOpenDossier && (
              <div className="rounded-xl border border-amber-300 bg-amber-50 p-3.5 text-xs text-amber-950">
                <div className="flex items-start gap-2.5">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                  <div className="space-y-1">
                    <p className="font-bold text-amber-900">
                      Bệnh nhân hiện đang có hồ sơ bệnh đang mở!
                    </p>
                    <p className="text-amber-800">
                      Trạng thái: <strong>{receiveOpenDossier.latestStatus}</strong> •{' '}
                      <strong>{receiveOpenDossier.count}</strong> ngày khám • Ngày nhận bệnh:{' '}
                      <strong>{formatDateTime(receiveOpenDossier.firstVisitDate)}</strong> •{' '}
                      {receiveOpenDossier.room}
                    </p>
                    <p className="text-[11.5px] text-amber-700">
                      Vui lòng mở hồ sơ đang khám để tiếp tục điều trị hoặc kết thúc hồ sơ hiện tại
                      trước khi mở hồ sơ mới.
                    </p>
                  </div>
                </div>
              </div>
            )}

            <div className="flex justify-end gap-2 border-t border-stone-200 pt-3">
              <button
                type="button"
                onClick={() => setReceivePatient(null)}
                className="rounded-xl border border-stone-200 px-4 py-2 text-xs font-medium text-stone-700 hover:bg-stone-50"
              >
                Đóng
              </button>
              {receiveOpenDossier && onOpenPatientInClinic ? (
                <button
                  type="button"
                  onClick={() => {
                    const patId = receivePatient.id
                    setReceivePatient(null)
                    onOpenPatientInClinic(patId)
                  }}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-amber-600 px-5 py-2 text-xs font-semibold text-white hover:bg-amber-700"
                >
                  Mở hồ sơ đang khám
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              ) : (
                <button
                  type="button"
                  disabled={receiving || checkingOpenDossier || Boolean(receiveOpenDossier)}
                  onClick={() => void handleConfirmReceive()}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-700 px-5 py-2 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-60"
                >
                  <Stethoscope className="h-3.5 w-3.5" />
                  {receiving ? 'Đang xử lý...' : 'Nhận bệnh'}
                </button>
              )}
            </div>
          </div>
        )}
      </Modal>
    </div>
  )
}
