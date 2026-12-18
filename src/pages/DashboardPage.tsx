import { useCallback, useEffect, useState } from 'react'
import {
  AlertTriangle,
  ArrowRight,
  CalendarDays,
  ClipboardList,
  Database,
  Leaf,
  Sparkles,
  UserPlus,
  Users,
} from 'lucide-react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../contexts/AuthContext'
import { compareVi, formatCurrency, formatDateTime } from '../lib/format'
import { seedSampleClinicData } from '../lib/seedData'
import { ReceivePatientModal } from '../components/ClinicWorkbenchModals'
import type { NavKey } from '../components/Layout'
import type { Appointment, Herb, MedicalRecord, Patient } from '../types/database'

interface AppointmentWithPatient extends Appointment {
  patients: { full_name: string; patient_code: string } | null
}

interface RecordWithPatient extends MedicalRecord {
  patients: { full_name: string; patient_code: string } | null
}

interface DashboardPageProps {
  onNavigate: (nav: NavKey) => void
  onStartExamFromAppointment: (patientId: number, appointmentId: number) => void
  onNotify: (message: string, type?: 'success' | 'error') => void
}

const STATUS_BADGE: Record<string, string> = {
  'Chờ khám': 'bg-amber-50 text-amber-800 ring-amber-200',
  'Đang điều trị': 'bg-sky-50 text-sky-800 ring-sky-200',
  'Hoàn thành': 'bg-emerald-50 text-emerald-800 ring-emerald-200',
  'Hoàn tất': 'bg-emerald-50 text-emerald-800 ring-emerald-200',
  'Đã hủy': 'bg-stone-100 text-stone-600 ring-stone-200',
}

export function DashboardPage({
  onNavigate,
  onStartExamFromAppointment,
  onNotify,
}: DashboardPageProps) {
  const { user, profile, isManager } = useAuth()
  const [loading, setLoading] = useState(true)
  const [seeding, setSeeding] = useState(false)
  const [receiveModalOpen, setReceiveModalOpen] = useState(false)
  const [receivingPatient, setReceivingPatient] = useState(false)
  const [patients, setPatients] = useState<Patient[]>([])
  const [counts, setCounts] = useState({
    patients: 0,
    todayAppointments: 0,
    monthRecords: 0,
    lowStockHerbs: 0,
    monthRevenue: 0,
  })
  const [upcomingAppointments, setUpcomingAppointments] = useState<AppointmentWithPatient[]>([])
  const [lowHerbs, setLowHerbs] = useState<Herb[]>([])
  const [recentRecords, setRecentRecords] = useState<RecordWithPatient[]>([])

  const loadDashboard = useCallback(async () => {
    setLoading(true)
    try {
      const now = new Date()
      const startOfDay = new Date(now.getFullYear(), now.getMonth(), now.getDate()).toISOString()
      const endOfDay = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999).toISOString()
      const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1).toISOString()

      const [
        { data: patientsData },
        { count: todayApptCount },
        { data: monthRecData },
        { data: allHerbs },
        { data: apptsData },
        { data: recentRecData },
      ] = await Promise.all([
        supabase.from('patients').select('*').order('full_name', { ascending: true }),
        supabase
          .from('appointments')
          .select('*', { count: 'exact', head: true })
          .gte('appointment_at', startOfDay)
          .lte('appointment_at', endOfDay)
          .neq('status', 'Đã hủy'),
        supabase
          .from('medical_records')
          .select('total_amount, payment_status')
          .gte('visit_date', startOfMonth),
        supabase.from('herbs').select('*').order('stock_quantity', { ascending: true }),
        supabase
          .from('appointments')
          .select('*, patients(full_name, patient_code)')
          .in('status', ['Chờ khám', 'Đang điều trị'])
          .order('appointment_at', { ascending: true })
          .limit(6),
        supabase
          .from('medical_records')
          .select('*, patients(full_name, patient_code)')
          .order('visit_date', { ascending: false })
          .limit(5),
      ])

      const sortedPatients = [...(patientsData ?? [])].sort((a, b) =>
        compareVi(b.patient_code, a.patient_code)
      )
      setPatients(sortedPatients)

      const lowStockList = (allHerbs ?? []).filter((h) => h.stock_quantity <= h.min_stock)
      const monthRevenue = (monthRecData ?? [])
        .filter((r) => r.payment_status === 'Đã thanh toán')
        .reduce((sum, r) => sum + Number(r.total_amount || 0), 0)

      setCounts({
        patients: sortedPatients.length,
        todayAppointments: todayApptCount ?? 0,
        monthRecords: monthRecData?.length ?? 0,
        lowStockHerbs: lowStockList.length,
        monthRevenue,
      })
      setLowHerbs(lowStockList.slice(0, 6))
      setUpcomingAppointments((apptsData as AppointmentWithPatient[]) ?? [])
      setRecentRecords((recentRecData as RecordWithPatient[]) ?? [])
    } catch {
      onNotify('Không thể tải dữ liệu tổng quan.', 'error')
    } finally {
      setLoading(false)
    }
  }, [onNotify])

  useEffect(() => {
    void loadDashboard()
  }, [loadDashboard])

  const handleSeedData = async () => {
    if (!user || !isManager) return
    setSeeding(true)
    try {
      await seedSampleClinicData(user.id)
      onNotify('Đã nạp dữ liệu mẫu Phòng khám YHCT thành công!')
      await loadDashboard()
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : 'Không thể nạp dữ liệu mẫu.',
        'error'
      )
    } finally {
      setSeeding(false)
    }
  }

  const updateApptStatus = async (id: number, status: string) => {
    const { error } = await supabase.from('appointments').update({ status }).eq('id', id)
    if (error) {
      onNotify('Không thể cập nhật trạng thái lịch hẹn.', 'error')
      return
    }
    onNotify(`Đã chuyển lịch hẹn sang "${status}".`)
    void loadDashboard()
  }

  const handleReceivePatient = async (
    patientId: number,
    roomName: string,
    examStatus: 'Chờ khám' | 'Đang điều trị'
  ) => {
    if (!user) return
    setReceivingPatient(true)
    try {
      const { error } = await supabase.from('medical_records').insert({
        user_id: user.id,
        patient_id: patientId,
        appointment_id: null,
        visit_date: new Date().toISOString(),
        room: roomName,
        exam_status: examStatus,
        doctor_name: profile?.full_name || null,
        consultation_fee: 0,
        total_amount: 0,
        dosage_days: 0,
        payment_method: 'Tiền mặt',
        payment_status: 'Chưa thanh toán',
      })
      if (error) throw error

      const pat = patients.find((p) => p.id === patientId)
      setReceiveModalOpen(false)
      onNotify(
        `Đã nhận bệnh nhân ${pat?.full_name || ''} vào ${roomName} (${examStatus}).`
      )
      await loadDashboard()
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : 'Không thể tiếp nhận bệnh nhân.',
        'error'
      )
    } finally {
      setReceivingPatient(false)
    }
  }

  const isEmptyClinic = !loading && counts.patients === 0 && counts.monthRecords === 0 && lowHerbs.length === 0

  return (
    <div className="space-y-6">
      {/* Greeting Banner */}
      <div className="flex flex-col justify-between gap-4 rounded-2xl bg-gradient-to-r from-emerald-800 via-emerald-700 to-teal-700 p-6 text-white shadow-sm sm:flex-row sm:items-center">
        <div>
          <p className="text-xs font-medium uppercase tracking-wider text-emerald-200">
            Xin chào {profile?.role || 'Bác sĩ'}
          </p>
          <h2 className="mt-1 text-xl font-bold sm:text-2xl">
            {profile?.full_name || user?.email?.split('@')[0] || 'Bác sĩ YHCT'}
          </h2>
          <p className="mt-1 text-sm text-emerald-100/90">
            Doanh thu đã thu trong tháng này:{' '}
            <strong className="font-semibold text-white">{formatCurrency(counts.monthRevenue)}</strong>
          </p>
        </div>
        <div className="flex flex-wrap gap-2.5">
          <button
            type="button"
            onClick={() => setReceiveModalOpen(true)}
            className="inline-flex items-center gap-2 rounded-xl bg-white px-4 py-2.5 text-sm font-semibold text-emerald-900 shadow-xs transition hover:bg-emerald-50"
          >
            <UserPlus className="h-4 w-4" />
            Nhận Bệnh
          </button>
          <button
            type="button"
            onClick={() => onNavigate('appointments')}
            className="inline-flex items-center gap-2 rounded-xl bg-emerald-950/30 px-4 py-2.5 text-sm font-semibold text-white ring-1 ring-white/25 transition hover:bg-emerald-950/45"
          >
            <CalendarDays className="h-4 w-4" />
            Đặt lịch hẹn
          </button>
        </div>
      </div>

      {/* Empty Clinic Sample Seed Prompt */}
      {isEmptyClinic && isManager && (
        <div className="flex flex-col items-start justify-between gap-4 rounded-2xl border border-emerald-200 bg-emerald-50/80 p-5 sm:flex-row sm:items-center">
          <div className="flex items-start gap-3.5">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-700 text-white">
              <Sparkles className="h-5 w-5" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-emerald-950">
                Phòng khám của bạn chưa có dữ liệu
              </h3>
              <p className="mt-0.5 text-sm text-emerald-800">
                Nhấn nút bên cạnh để nạp nhanh bệnh nhân, lịch hẹn, kho 10 vị thuốc Đông y, dịch vụ
                châm cứu và phiếu chỉ định mẫu vào tài khoản của bạn.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleSeedData}
            disabled={seeding}
            className="inline-flex shrink-0 items-center gap-2 rounded-xl bg-emerald-700 px-4 py-2.5 text-sm font-semibold text-white shadow-xs transition hover:bg-emerald-800 disabled:opacity-60"
          >
            <Database className="h-4 w-4" />
            {seeding ? 'Đang nạp dữ liệu...' : 'Nạp dữ liệu mẫu YHCT'}
          </button>
        </div>
      )}

      {/* KPI Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <button
          type="button"
          onClick={() => onNavigate('patients')}
          className="group rounded-2xl bg-white p-5 text-left shadow-xs ring-1 ring-stone-200/80 transition hover:ring-emerald-300"
        >
          <div className="flex items-center justify-between">
            <span className="text-sm font-medium text-stone-500">Tổng số bệnh nhân</span>
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700">
              <Users className="h-5 w-5" />
            </span>
          </div>
          <p className="mt-3 text-3xl font-bold text-stone-900">
            {loading ? '—' : counts.patients}
          </p>
          <p className="mt-1 inline-flex items-center gap-1 text-xs font-medium text-emerald-700 group-hover:underline">
            Xem hồ sơ bệnh nhân <ArrowRight className="h-3.5 w-3.5" />
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('appointments')}
          className="group rounded-2xl bg-white p-5 text-left shadow-xs ring-1 ring-stone-200/80 transition hover:ring-sky-300"
        >
          <div className="flex items-center justify-between">
            <span className="text-sm font-medium text-stone-500">Lịch hẹn hôm nay</span>
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-sky-50 text-sky-700">
              <CalendarDays className="h-5 w-5" />
            </span>
          </div>
          <p className="mt-3 text-3xl font-bold text-stone-900">
            {loading ? '—' : counts.todayAppointments}
          </p>
          <p className="mt-1 inline-flex items-center gap-1 text-xs font-medium text-sky-700 group-hover:underline">
            Quản lý lịch khám <ArrowRight className="h-3.5 w-3.5" />
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('records')}
          className="group rounded-2xl bg-white p-5 text-left shadow-xs ring-1 ring-stone-200/80 transition hover:ring-teal-300"
        >
          <div className="flex items-center justify-between">
            <span className="text-sm font-medium text-stone-500">Phiếu chỉ định tháng này</span>
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-teal-50 text-teal-700">
              <ClipboardList className="h-5 w-5" />
            </span>
          </div>
          <p className="mt-3 text-3xl font-bold text-stone-900">
            {loading ? '—' : counts.monthRecords}
          </p>
          <p className="mt-1 inline-flex items-center gap-1 text-xs font-medium text-teal-700 group-hover:underline">
            Xem đơn thuốc & phiếu chỉ định <ArrowRight className="h-3.5 w-3.5" />
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('herbs')}
          className="group rounded-2xl bg-white p-5 text-left shadow-xs ring-1 ring-stone-200/80 transition hover:ring-amber-300"
        >
          <div className="flex items-center justify-between">
            <span className="text-sm font-medium text-stone-500">Thuốc sắp hết kho</span>
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-50 text-amber-700">
              <AlertTriangle className="h-5 w-5" />
            </span>
          </div>
          <p className="mt-3 text-3xl font-bold text-stone-900">
            {loading ? '—' : counts.lowStockHerbs}
          </p>
          <p className="mt-1 inline-flex items-center gap-1 text-xs font-medium text-amber-700 group-hover:underline">
            Kiểm tra kho thuốc <ArrowRight className="h-3.5 w-3.5" />
          </p>
        </button>
      </div>

      {/* Main Grid */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        {/* Upcoming Appointments */}
        <section className="rounded-2xl bg-white p-5 shadow-xs ring-1 ring-stone-200/80 lg:col-span-2">
          <div className="mb-4 flex items-center justify-between gap-2">
            <div>
              <h3 className="text-base font-bold text-stone-900">Lịch hẹn đang chờ & đang điều trị</h3>
              <p className="text-xs text-stone-500">Cập nhật nhanh trạng thái tiếp đón bệnh nhân</p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('appointments')}
              className="text-xs font-semibold text-emerald-700 hover:underline"
            >
              Xem tất cả
            </button>
          </div>

          {loading ? (
            <div className="space-y-3">
              {[1, 2, 3].map((i) => (
                <div key={i} className="h-16 animate-pulse rounded-xl bg-stone-100" />
              ))}
            </div>
          ) : upcomingAppointments.length === 0 ? (
            <div className="rounded-xl border border-dashed border-stone-200 py-10 text-center text-sm text-stone-500">
              Hiện chưa có lịch hẹn nào đang chờ khám.
            </div>
          ) : (
            <div className="space-y-3">
              {upcomingAppointments.map((appt) => (
                <div
                  key={appt.id}
                  className="flex flex-col justify-between gap-3 rounded-xl border border-stone-200/80 p-3.5 transition hover:border-emerald-200 hover:bg-emerald-50/20 sm:flex-row sm:items-center"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-stone-900">
                        {appt.patients?.full_name || 'Bệnh nhân'}
                      </span>
                      <span className="rounded-md bg-stone-100 px-2 py-0.5 text-xs font-medium text-stone-600">
                        {appt.visit_type}
                      </span>
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ${
                          STATUS_BADGE[appt.status] || STATUS_BADGE['Chờ khám']
                        }`}
                      >
                        {appt.status}
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-stone-500">
                      {formatDateTime(appt.appointment_at)}
                      {appt.reason ? ` • ${appt.reason}` : ''}
                    </p>
                  </div>
                  <div className="flex shrink-0 flex-wrap items-center gap-2">
                    {appt.status === 'Chờ khám' && (
                      <button
                        type="button"
                        onClick={() => updateApptStatus(appt.id, 'Đang điều trị')}
                        className="rounded-lg border border-sky-200 bg-sky-50 px-2.5 py-1.5 text-xs font-semibold text-sky-800 hover:bg-sky-100"
                      >
                        Bắt đầu khám
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => onStartExamFromAppointment(appt.patient_id, appt.id)}
                      className="rounded-lg bg-emerald-700 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-800"
                    >
                      Lập phiếu chỉ định
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Low Stock Herbs */}
        <section className="rounded-2xl bg-white p-5 shadow-xs ring-1 ring-stone-200/80">
          <div className="mb-4 flex items-center justify-between gap-2">
            <div>
              <h3 className="text-base font-bold text-stone-900">Cảnh báo tồn kho thuốc</h3>
              <p className="text-xs text-stone-500">Thuốc thang &amp; thuốc thành phẩm dưới định mức</p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('herbs')}
              className="text-xs font-semibold text-emerald-700 hover:underline"
            >
              Nhập kho
            </button>
          </div>

          {loading ? (
            <div className="space-y-3">
              {[1, 2, 3].map((i) => (
                <div key={i} className="h-14 animate-pulse rounded-xl bg-stone-100" />
              ))}
            </div>
          ) : lowHerbs.length === 0 ? (
            <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-stone-200 py-10 text-center">
              <Leaf className="mb-2 h-6 w-6 text-emerald-500" />
              <p className="text-sm font-medium text-stone-700">Kho vị thuốc ổn định</p>
              <p className="mt-0.5 text-xs text-stone-500">Không có vị thuốc nào dưới định mức.</p>
            </div>
          ) : (
            <div className="space-y-2.5">
              {lowHerbs.map((herb) => (
                <div
                  key={herb.id}
                  className="flex items-center justify-between gap-3 rounded-xl border border-amber-200/80 bg-amber-50/40 px-3.5 py-2.5"
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-stone-900">{herb.name}</p>
                    <p className="text-xs text-stone-500">
                      {herb.inventory_type === 'thanh_pham'
                        ? 'Thành phẩm'
                        : herb.inventory_type === 'vat_tu'
                          ? 'Vật tư y tế'
                          : 'Thuốc thang'}{' '}
                      • Tối thiểu: {herb.min_stock} {herb.unit}
                    </p>
                  </div>
                  <span className="shrink-0 rounded-lg bg-amber-100 px-2.5 py-1 text-xs font-bold text-amber-900">
                    Còn {herb.stock_quantity} {herb.unit}
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* Recent Medical Records */}
      <section className="rounded-2xl bg-white p-5 shadow-xs ring-1 ring-stone-200/80">
        <div className="mb-4 flex items-center justify-between gap-2">
          <div>
            <h3 className="text-base font-bold text-stone-900">Phiếu chỉ định & đơn thuốc gần đây</h3>
            <p className="text-xs text-stone-500">Theo dõi biện chứng YHCT và trạng thái thanh toán</p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('records')}
            className="text-xs font-semibold text-emerald-700 hover:underline"
          >
            Xem tất cả
          </button>
        </div>

        {loading ? (
          <div className="h-24 animate-pulse rounded-xl bg-stone-100" />
        ) : recentRecords.length === 0 ? (
          <div className="rounded-xl border border-dashed border-stone-200 py-8 text-center text-sm text-stone-500">
            Chưa có phiếu chỉ định nào được lập.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] text-left text-sm">
              <thead>
                <tr className="border-b border-stone-200 text-xs font-semibold uppercase tracking-wide text-stone-500">
                  <th className="pb-3 pr-4">Bệnh nhân</th>
                  <th className="pb-3 pr-4">Chẩn đoán YHCT</th>
                  <th className="pb-3 pr-4">Phương thang</th>
                  <th className="pb-3 pr-4">Ngày khám</th>
                  <th className="pb-3 pr-4 text-right">Tổng tiền</th>
                  <th className="pb-3 text-right">Thanh toán</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100">
                {recentRecords.map((rec) => (
                  <tr key={rec.id} className="hover:bg-stone-50/70">
                    <td className="py-3 pr-4 font-medium text-stone-900">
                      <div className="flex flex-wrap items-center gap-2">
                        <span>{rec.patients?.full_name || 'Bệnh nhân'}</span>
                        {rec.exam_status && (
                          <span
                            className={`rounded-full px-2 py-0.5 text-[11px] font-medium ring-1 ${
                              STATUS_BADGE[rec.exam_status] || STATUS_BADGE['Chờ khám']
                            }`}
                          >
                            {rec.exam_status}
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="max-w-xs truncate py-3 pr-4 text-stone-600">
                      {rec.tcm_diagnosis || '—'}
                    </td>
                    <td className="py-3 pr-4 text-stone-600">
                      {rec.formula_name ? `${rec.formula_name} (${rec.dosage_days} thang)` : '—'}
                    </td>
                    <td className="py-3 pr-4 text-stone-500">{formatDateTime(rec.visit_date)}</td>
                    <td className="py-3 pr-4 text-right font-semibold text-stone-900">
                      {formatCurrency(rec.total_amount)}
                    </td>
                    <td className="py-3 text-right">
                      <span
                        className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ${
                          rec.payment_status === 'Đã thanh toán'
                            ? 'bg-emerald-50 text-emerald-800 ring-emerald-200'
                            : 'bg-amber-50 text-amber-800 ring-amber-200'
                        }`}
                      >
                        {rec.payment_status}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <ReceivePatientModal
        open={receiveModalOpen}
        patients={patients}
        defaultRoom="Phòng khám YHCT 01"
        defaultStatus="Chờ khám"
        title="Nhận bệnh nhân"
        confirmLabel="Nhận bệnh"
        saving={receivingPatient}
        onClose={() => setReceiveModalOpen(false)}
        onConfirm={handleReceivePatient}
        onPatientCreated={(created) => {
          setPatients((prev) => [created, ...prev])
          setCounts((prev) => ({ ...prev, patients: prev.patients + 1 }))
          onNotify(`Đã tạo bệnh nhân mới ${created.full_name} (Mã BN: ${created.patient_code}).`)
        }}
      />
    </div>
  )
}
