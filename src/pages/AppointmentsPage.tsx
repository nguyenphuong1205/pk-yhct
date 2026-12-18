import { useCallback, useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { CalendarDays, ClipboardList, Edit2, Plus, Search, Trash2 } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../contexts/AuthContext'
import { Modal } from '../components/Modal'
import {
  APPOINTMENT_STATUSES,
  VISIT_TYPES,
  compareVi,
  formatDateTime,
  toDateTimeLocalValue,
} from '../lib/format'
import type { Appointment, Patient } from '../types/database'

interface AppointmentWithPatient extends Appointment {
  patients: { full_name: string; patient_code: string; phone: string | null } | null
}

interface AppointmentsPageProps {
  onStartExam: (patientId: number, appointmentId: number) => void
  onNotify: (message: string, type?: 'success' | 'error') => void
}

const STATUS_STYLE: Record<string, string> = {
  'Chờ khám': 'bg-amber-50 text-amber-800 ring-amber-200',
  'Đang điều trị': 'bg-sky-50 text-sky-800 ring-sky-200',
  'Hoàn thành': 'bg-emerald-50 text-emerald-800 ring-emerald-200',
  'Đã hủy': 'bg-stone-100 text-stone-500 ring-stone-200',
}

export function AppointmentsPage({ onStartExam, onNotify }: AppointmentsPageProps) {
  const { user, isManager } = useAuth()
  const [appointments, setAppointments] = useState<AppointmentWithPatient[]>([])
  const [patients, setPatients] = useState<Patient[]>([])
  const [loading, setLoading] = useState(true)
  const [statusFilter, setStatusFilter] = useState('Tất cả')
  const [search, setSearch] = useState('')

  const [modalOpen, setModalOpen] = useState(false)
  const [editing, setEditing] = useState<Appointment | null>(null)
  const [saving, setSaving] = useState(false)
  const [form, setForm] = useState({
    patient_id: '',
    appointment_at: toDateTimeLocalValue(),
    visit_type: 'Khám mới',
    status: 'Chờ khám',
    reason: '',
    notes: '',
  })

  const loadData = useCallback(async () => {
    setLoading(true)
    const [{ data: apptsData, error: apptErr }, { data: patData }] = await Promise.all([
      supabase
        .from('appointments')
        .select('*, patients(full_name, patient_code, phone)')
        .order('appointment_at', { ascending: false }),
      supabase.from('patients').select('*').order('full_name', { ascending: true }),
    ])

    if (apptErr) {
      onNotify('Không thể tải danh sách lịch hẹn.', 'error')
    } else {
      setAppointments((apptsData as AppointmentWithPatient[]) ?? [])
    }
    setPatients([...(patData ?? [])].sort((a, b) => compareVi(b.patient_code, a.patient_code)))
    setLoading(false)
  }, [onNotify])

  useEffect(() => {
    void loadData()
  }, [loadData])

  const openCreate = () => {
    setEditing(null)
    setForm({
      patient_id: patients[0] ? String(patients[0].id) : '',
      appointment_at: toDateTimeLocalValue(),
      visit_type: 'Khám mới',
      status: 'Chờ khám',
      reason: '',
      notes: '',
    })
    setModalOpen(true)
  }

  const openEdit = (appt: Appointment) => {
    setEditing(appt)
    setForm({
      patient_id: String(appt.patient_id),
      appointment_at: toDateTimeLocalValue(appt.appointment_at),
      visit_type: appt.visit_type,
      status: appt.status,
      reason: appt.reason ?? '',
      notes: appt.notes ?? '',
    })
    setModalOpen(true)
  }

  const handleSave = async (e: FormEvent) => {
    e.preventDefault()
    if (!user) return
    if (!form.patient_id) {
      onNotify('Vui lòng chọn bệnh nhân (hãy thêm bệnh nhân trước nếu danh sách trống).', 'error')
      return
    }
    setSaving(true)

    const payload = {
      patient_id: Number(form.patient_id),
      appointment_at: new Date(form.appointment_at).toISOString(),
      visit_type: form.visit_type,
      status: form.status,
      reason: form.reason.trim() || null,
      notes: form.notes.trim() || null,
    }

    try {
      if (editing) {
        const { error } = await supabase.from('appointments').update(payload).eq('id', editing.id)
        if (error) throw error
        onNotify('Đã cập nhật lịch hẹn.')
      } else {
        const { error } = await supabase.from('appointments').insert({ ...payload, user_id: user.id })
        if (error) throw error
        onNotify('Đã tạo lịch hẹn mới.')
      }
      setModalOpen(false)
      void loadData()
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Không thể lưu lịch hẹn.', 'error')
    } finally {
      setSaving(false)
    }
  }

  const quickUpdateStatus = async (id: number, status: string) => {
    const { error } = await supabase.from('appointments').update({ status }).eq('id', id)
    if (error) {
      onNotify('Không thể cập nhật trạng thái.', 'error')
      return
    }
    onNotify(`Đã cập nhật trạng thái: ${status}.`)
    void loadData()
  }

  const handleDelete = async (appt: AppointmentWithPatient) => {
    if (!isManager) {
      onNotify('Chỉ tài khoản Quản lý mới có quyền xóa dữ liệu.', 'error')
      return
    }
    if (!window.confirm('Bạn có chắc muốn xóa lịch hẹn này?')) return
    const { error } = await supabase.from('appointments').delete().eq('id', appt.id)
    if (error) {
      onNotify('Không thể xóa lịch hẹn.', 'error')
      return
    }
    onNotify('Đã xóa lịch hẹn.')
    void loadData()
  }

  const filtered = appointments.filter((a) => {
    const q = search.trim().toLowerCase()
    const matchSearch =
      !q ||
      (a.patients?.full_name ?? '').toLowerCase().includes(q) ||
      (a.patients?.patient_code ?? '').toLowerCase().includes(q) ||
      (a.reason ?? '').toLowerCase().includes(q)
    const matchStatus = statusFilter === 'Tất cả' || a.status === statusFilter
    return matchSearch && matchStatus
  })

  return (
    <div className="space-y-5">
      {/* Filters & Action */}
      <div className="flex flex-col gap-3 rounded-2xl bg-white p-4 shadow-xs ring-1 ring-stone-200/80">
        <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-stone-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Tìm theo tên bệnh nhân, mã BN hoặc lý do khám..."
              className="w-full rounded-xl border border-stone-200 py-2 pl-10 pr-3.5 text-sm outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15"
            />
          </div>
          <button
            type="button"
            onClick={openCreate}
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-700 px-4 py-2 text-sm font-semibold text-white shadow-xs transition hover:bg-emerald-800"
          >
            <Plus className="h-4 w-4" />
            Tạo lịch hẹn
          </button>
        </div>

        <div className="flex flex-wrap gap-2">
          {['Tất cả', ...APPOINTMENT_STATUSES].map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => setStatusFilter(st)}
              className={`rounded-full px-3 py-1 text-xs font-semibold transition ${
                statusFilter === st
                  ? 'bg-emerald-700 text-white'
                  : 'bg-stone-100 text-stone-600 hover:bg-stone-200/70'
              }`}
            >
              {st}
            </button>
          ))}
        </div>
      </div>

      {/* List */}
      <div className="space-y-3">
        {loading ? (
          [1, 2, 3].map((i) => (
            <div key={i} className="h-24 animate-pulse rounded-2xl bg-white ring-1 ring-stone-200/80" />
          ))
        ) : filtered.length === 0 ? (
          <div className="flex flex-col items-center justify-center rounded-2xl bg-white px-4 py-14 text-center ring-1 ring-stone-200/80">
            <CalendarDays className="mb-3 h-10 w-10 text-stone-300" />
            <p className="text-sm font-semibold text-stone-800">Chưa có lịch hẹn phù hợp</p>
            <p className="mt-1 text-xs text-stone-500">
              Nhấn &quot;Tạo lịch hẹn&quot; để đặt lịch khám mới cho bệnh nhân.
            </p>
          </div>
        ) : (
          filtered.map((appt) => (
            <div
              key={appt.id}
              className="flex flex-col justify-between gap-4 rounded-2xl bg-white p-4 shadow-xs ring-1 ring-stone-200/80 transition hover:ring-emerald-200 sm:flex-row sm:items-center sm:p-5"
            >
              <div className="min-w-0 space-y-1.5">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-xs font-semibold text-emerald-800">
                    {appt.patients?.patient_code || '—'}
                  </span>
                  <h3 className="text-base font-bold text-stone-900">
                    {appt.patients?.full_name || 'Bệnh nhân'}
                  </h3>
                  <span className="rounded-md bg-stone-100 px-2 py-0.5 text-xs font-medium text-stone-700">
                    {appt.visit_type}
                  </span>
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ${
                      STATUS_STYLE[appt.status] || STATUS_STYLE['Chờ khám']
                    }`}
                  >
                    {appt.status}
                  </span>
                </div>
                <p className="text-sm text-stone-600">
                  Thời gian: <strong>{formatDateTime(appt.appointment_at)}</strong>
                  {appt.patients?.phone ? ` • SĐT: ${appt.patients.phone}` : ''}
                </p>
                {appt.reason && <p className="text-sm text-stone-500">Lý do: {appt.reason}</p>}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {appt.status === 'Chờ khám' && (
                  <button
                    type="button"
                    onClick={() => quickUpdateStatus(appt.id, 'Đang điều trị')}
                    className="rounded-xl border border-sky-200 bg-sky-50 px-3 py-1.5 text-xs font-semibold text-sky-800 hover:bg-sky-100"
                  >
                    Gọi khám
                  </button>
                )}
                {appt.status === 'Đang điều trị' && (
                  <button
                    type="button"
                    onClick={() => quickUpdateStatus(appt.id, 'Hoàn thành')}
                    className="rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-800 hover:bg-emerald-100"
                  >
                    Hoàn thành
                  </button>
                )}
                {appt.status !== 'Đã hủy' && (
                  <button
                    type="button"
                    onClick={() => onStartExam(appt.patient_id, appt.id)}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-800"
                  >
                    <ClipboardList className="h-3.5 w-3.5" />
                    Lập phiếu chỉ định
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => openEdit(appt)}
                  title="Chỉnh sửa"
                  className="rounded-xl border border-stone-200 p-2 text-stone-500 hover:bg-stone-50 hover:text-stone-900"
                >
                  <Edit2 className="h-4 w-4" />
                </button>
                {isManager && (
                  <button
                    type="button"
                    onClick={() => handleDelete(appt)}
                    title="Xóa"
                    className="rounded-xl border border-stone-200 p-2 text-stone-500 hover:border-rose-200 hover:bg-rose-50 hover:text-rose-600"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                )}
              </div>
            </div>
          ))
        )}
      </div>

      {/* Create / Edit Appointment Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? 'Cập nhật lịch hẹn' : 'Đặt lịch hẹn khám mới'}
      >
        <form onSubmit={handleSave} className="space-y-4">
          <div>
            <label className="mb-1 block text-sm font-medium text-stone-700">
              Bệnh nhân <span className="text-rose-500">*</span>
            </label>
            <select
              required
              value={form.patient_id}
              onChange={(e) => setForm({ ...form, patient_id: e.target.value })}
              className="w-full rounded-xl border border-stone-200 bg-white px-3.5 py-2 text-sm outline-none focus:border-emerald-600"
            >
              <option value="">-- Chọn bệnh nhân --</option>
              {patients.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.patient_code} — {p.full_name} {p.phone ? `(${p.phone})` : ''}
                </option>
              ))}
            </select>
            {patients.length === 0 && (
              <p className="mt-1 text-xs text-amber-700">
                Bạn cần thêm bệnh nhân trong mục &quot;Bệnh nhân&quot; trước khi tạo lịch hẹn.
              </p>
            )}
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-sm font-medium text-stone-700">
                Thời gian hẹn <span className="text-rose-500">*</span>
              </label>
              <input
                type="datetime-local"
                required
                value={form.appointment_at}
                onChange={(e) => setForm({ ...form, appointment_at: e.target.value })}
                className="w-full rounded-xl border border-stone-200 px-3.5 py-2 text-sm outline-none focus:border-emerald-600"
              />
            </div>
            <div>
              <label className="mb-1 block text-sm font-medium text-stone-700">Loại khám</label>
              <select
                value={form.visit_type}
                onChange={(e) => setForm({ ...form, visit_type: e.target.value })}
                className="w-full rounded-xl border border-stone-200 bg-white px-3.5 py-2 text-sm outline-none focus:border-emerald-600"
              >
                {VISIT_TYPES.map((vt) => (
                  <option key={vt} value={vt}>
                    {vt}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="mb-1 block text-sm font-medium text-stone-700">Trạng thái</label>
            <select
              value={form.status}
              onChange={(e) => setForm({ ...form, status: e.target.value })}
              className="w-full rounded-xl border border-stone-200 bg-white px-3.5 py-2 text-sm outline-none focus:border-emerald-600"
            >
              {APPOINTMENT_STATUSES.map((st) => (
                <option key={st} value={st}>
                  {st}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="mb-1 block text-sm font-medium text-stone-700">Lý do khám / triệu chứng</label>
            <textarea
              rows={2}
              value={form.reason}
              onChange={(e) => setForm({ ...form, reason: e.target.value })}
              placeholder="VD: Tái khám sau 7 thang thuốc, điện châm cột sống..."
              className="w-full rounded-xl border border-stone-200 px-3.5 py-2 text-sm outline-none focus:border-emerald-600"
            />
          </div>

          <div>
            <label className="mb-1 block text-sm font-medium text-stone-700">Ghi chú</label>
            <input
              type="text"
              value={form.notes}
              onChange={(e) => setForm({ ...form, notes: e.target.value })}
              className="w-full rounded-xl border border-stone-200 px-3.5 py-2 text-sm outline-none focus:border-emerald-600"
            />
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
              {saving ? 'Đang lưu...' : editing ? 'Lưu thay đổi' : 'Tạo lịch hẹn'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  )
}
