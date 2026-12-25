import { useCallback, useEffect, useState } from 'react'
import {
  AlertTriangle,
  ArrowRight,
  ClipboardList,
  Database,
  Leaf,
  PackageMinus,
  Sparkles,
  Stethoscope,
  UserPlus,
  Users,
} from 'lucide-react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../contexts/AuthContext'
import { compareVi, formatCurrency, formatDateTime } from '../lib/format'
import { seedSampleClinicData } from '../lib/seedData'
import {
  ReceivePatientModal,
  createNewDossierForPatient,
} from '../components/ClinicWorkbenchModals'
import { DEFAULT_PAGE_SIZE, PaginationBar, usePagination } from '../components/PaginationBar'
import type { NavKey } from '../components/Layout'
import type { Herb, MedicalRecord, Patient } from '../types/database'

type LowStockHerbItem = Pick<
  Herb,
  'id' | 'name' | 'inventory_type' | 'stock_quantity' | 'min_stock' | 'unit'
>

interface RecordWithPatient extends MedicalRecord {
  patients: { full_name: string; patient_code: string } | null
}

interface OverdueDossierItem {
  patientId: number
  patientName: string
  patientCode: string
  firstVisitDate: string
  daysSinceAdmission: number
  examStatus: string
  room: string
  diagnosis: string | null
  episodeCount: number
  unpaidCount: number
}

interface DashboardPageProps {
  onNavigate: (nav: NavKey) => void
  onOpenPatientInClinic: (patientId: number) => void
  onOpenSupplyExport: () => void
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
  onOpenPatientInClinic,
  onOpenSupplyExport,
  onNotify,
}: DashboardPageProps) {
  const { user, profile, isManager } = useAuth()
  const [loading, setLoading] = useState(true)
  const [seeding, setSeeding] = useState(false)
  const [receiveModalOpen, setReceiveModalOpen] = useState(false)
  const [receivingPatient, setReceivingPatient] = useState(false)
  const [patients, setPatients] = useState<Patient[]>([])
  const [patientsLoaded, setPatientsLoaded] = useState(false)
  const [counts, setCounts] = useState({
    patients: 0,
    todayVisits: 0,
    monthRecords: 0,
    lowStockHerbs: 0,
    monthRevenue: 0,
  })
  const [overdueDossiers, setOverdueDossiers] = useState<OverdueDossierItem[]>([])
  const [lowHerbs, setLowHerbs] = useState<LowStockHerbItem[]>([])
  const [recentRecords, setRecentRecords] = useState<RecordWithPatient[]>([])

  const {
    page: overduePage,
    setPage: setOverduePage,
    totalPages: overdueTotalPages,
    pageItems: pagedOverdueDossiers,
  } = usePagination(overdueDossiers, DEFAULT_PAGE_SIZE)

  const {
    page: lowHerbPage,
    setPage: setLowHerbPage,
    totalPages: lowHerbTotalPages,
    pageItems: pagedLowHerbs,
  } = usePagination(lowHerbs, DEFAULT_PAGE_SIZE)

  const ensurePatientsLoaded = useCallback(async () => {
    if (patientsLoaded) return
    const { data } = await supabase
      .from('patients')
      .select('*')
      .order('full_name', { ascending: true })
    const sortedPatients = [...(data ?? [])].sort((a, b) =>
      compareVi(b.patient_code, a.patient_code)
    )
    setPatients(sortedPatients)
    setPatientsLoaded(true)
  }, [patientsLoaded])

  const openReceiveModal = () => {
    setReceiveModalOpen(true)
    void ensurePatientsLoaded()
  }

  const loadDashboard = useCallback(async () => {
    setLoading(true)
    try {
      const now = new Date()
      const startOfDay = new Date(now.getFullYear(), now.getMonth(), now.getDate()).toISOString()
      const endOfDay = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999).toISOString()
      const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1).toISOString()
      const oneMonthAgo = new Date(
        now.getFullYear(),
        now.getMonth() - 1,
        now.getDate(),
        23,
        59,
        59,
        999
      )

      const [
        { count: patientCount },
        { count: todayVisitsCount },
        { data: monthRecData },
        { data: allHerbs },
        { data: unfinishedRecData },
        { data: recentRecData },
      ] = await Promise.all([
        supabase.from('patients').select('*', { count: 'exact', head: true }),
        supabase
          .from('medical_records')
          .select('*', { count: 'exact', head: true })
          .gte('visit_date', startOfDay)
          .lte('visit_date', endOfDay),
        supabase
          .from('medical_records')
          .select('total_amount, payment_status')
          .gte('visit_date', startOfMonth),
        supabase
          .from('herbs')
          .select('id, name, inventory_type, stock_quantity, min_stock, unit')
          .order('stock_quantity', { ascending: true }),
        supabase
          .from('medical_records')
          .select(
            'id, patient_id, visit_date, exam_status, payment_status, total_amount, room, tcm_diagnosis, patients(full_name, patient_code)'
          )
          .neq('exam_status', 'Hoàn tất')
          .order('visit_date', { ascending: true }),
        supabase
          .from('medical_records')
          .select(
            'id, patient_id, visit_date, exam_status, payment_status, tcm_diagnosis, formula_name, dosage_days, total_amount, patients(full_name, patient_code)'
          )
          .order('visit_date', { ascending: false })
          .limit(5),
      ])

      // Group unfinished medical records by patient to find Phiếu điều trị >= 1 month old
      const groupedUnfinished = new Map<number, RecordWithPatient[]>()
      for (const rec of (unfinishedRecData as unknown as RecordWithPatient[]) ?? []) {
        const list = groupedUnfinished.get(rec.patient_id) ?? []
        list.push(rec)
        groupedUnfinished.set(rec.patient_id, list)
      }

      const overdueList: OverdueDossierItem[] = []
      for (const [patientId, recs] of groupedUnfinished.entries()) {
        if (recs.length === 0) continue
        const firstRec = recs[0]
        const latestRec = recs[recs.length - 1]
        const firstDate = new Date(firstRec.visit_date)
        if (Number.isNaN(firstDate.getTime()) || firstDate > oneMonthAgo) continue

        const daysSinceAdmission = Math.max(
          30,
          Math.floor((now.getTime() - firstDate.getTime()) / (1000 * 60 * 60 * 24))
        )
        const unpaidCount = recs.filter(
          (r) => r.payment_status !== 'Đã thanh toán' && Number(r.total_amount || 0) !== 0
        ).length

        overdueList.push({
          patientId,
          patientName: latestRec.patients?.full_name || 'Bệnh nhân',
          patientCode: latestRec.patients?.patient_code || '',
          firstVisitDate: firstRec.visit_date,
          daysSinceAdmission,
          examStatus: latestRec.exam_status || 'Đang điều trị',
          room: latestRec.room || 'Phòng khám YHCT 01',
          diagnosis: latestRec.tcm_diagnosis,
          episodeCount: recs.length,
          unpaidCount,
        })
      }
      overdueList.sort(
        (a, b) => new Date(a.firstVisitDate).getTime() - new Date(b.firstVisitDate).getTime()
      )

      const lowStockList = ((allHerbs as LowStockHerbItem[]) ?? []).filter(
        (h) => h.stock_quantity <= h.min_stock
      )
      const monthRevenue = (monthRecData ?? [])
        .filter((r) => r.payment_status === 'Đã thanh toán')
        .reduce((sum, r) => sum + Number(r.total_amount || 0), 0)

      setCounts({
        patients: patientCount ?? 0,
        todayVisits: todayVisitsCount ?? 0,
        monthRecords: monthRecData?.length ?? 0,
        lowStockHerbs: lowStockList.length,
        monthRevenue,
      })
      setLowHerbs(lowStockList.slice(0, 6))
      setOverdueDossiers(overdueList)
      setRecentRecords((recentRecData as unknown as RecordWithPatient[]) ?? [])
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

  const handleReceivePatient = async (
    patientId: number,
    roomName: string,
    examStatus: 'Chờ khám' | 'Đang điều trị'
  ) => {
    if (!user) return
    setReceivingPatient(true)
    try {
      const result = await createNewDossierForPatient({
        userId: user.id,
        patientId,
        roomName,
        examStatus,
        doctorName: profile?.full_name || null,
      })
      if (result.openDossier) {
        const pat = patients.find((p) => p.id === patientId)
        onNotify(
          `Bệnh nhân ${pat?.full_name || ''} hiện đang có hồ sơ mở (${result.openDossier.latestStatus} • ${result.openDossier.count} ngày khám). Vui lòng mở hồ sơ đang khám hoặc kết thúc trước khi nhận bệnh mới.`,
          'error'
        )
        return
      }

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
            onClick={openReceiveModal}
            className="inline-flex items-center gap-2 rounded-xl bg-white px-4 py-2.5 text-sm font-semibold text-emerald-900 shadow-xs transition hover:bg-emerald-50"
          >
            <UserPlus className="h-4 w-4" />
            Nhận Bệnh
          </button>
          <button
            type="button"
            onClick={() => onNavigate('records')}
            className="inline-flex items-center gap-2 rounded-xl bg-emerald-950/30 px-4 py-2.5 text-sm font-semibold text-white ring-1 ring-white/25 transition hover:bg-emerald-950/45"
          >
            <Stethoscope className="h-4 w-4" />
            Phòng khám
          </button>
          <button
            type="button"
            onClick={onOpenSupplyExport}
            title="Mở nhanh xuất kho Vật tư y tế"
            className="inline-flex items-center gap-2 rounded-xl bg-emerald-950/30 px-4 py-2.5 text-sm font-semibold text-white ring-1 ring-white/25 transition hover:bg-emerald-950/45"
          >
            <PackageMinus className="h-4 w-4" />
            Xuất kho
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
          onClick={() => onNavigate('records')}
          className="group rounded-2xl bg-white p-5 text-left shadow-xs ring-1 ring-stone-200/80 transition hover:ring-sky-300"
        >
          <div className="flex items-center justify-between">
            <span className="text-sm font-medium text-stone-500">Tiếp nhận hôm nay</span>
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-sky-50 text-sky-700">
              <Stethoscope className="h-5 w-5" />
            </span>
          </div>
          <p className="mt-3 text-3xl font-bold text-stone-900">
            {loading ? '—' : counts.todayVisits}
          </p>
          <p className="mt-1 inline-flex items-center gap-1 text-xs font-medium text-sky-700 group-hover:underline">
            Mở Phòng khám <ArrowRight className="h-3.5 w-3.5" />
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
        {/* Overdue Unfinished Dossiers (>= 1 month since admission) */}
        <section className="rounded-2xl bg-white p-5 shadow-xs ring-1 ring-stone-200/80 lg:col-span-2">
          <div className="mb-4 flex items-center justify-between gap-2">
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-base font-bold text-stone-900">Danh sách hồ sơ cần đóng</h3>
                {overdueDossiers.length > 0 && (
                  <span className="rounded-full bg-rose-50 px-2 py-0.5 text-xs font-bold text-rose-700 ring-1 ring-rose-200">
                    {overdueDossiers.length} hồ sơ
                  </span>
                )}
              </div>
              <p className="text-xs text-stone-500">
                Các phiếu điều trị chưa hoàn tất có ngày nhận bệnh cách hôm nay từ 1 tháng trở lên
              </p>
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
            <div className="space-y-3">
              {[1, 2, 3].map((i) => (
                <div key={i} className="h-16 animate-pulse rounded-xl bg-stone-100" />
              ))}
            </div>
          ) : overdueDossiers.length === 0 ? (
            <div className="rounded-xl border border-dashed border-stone-200 py-10 text-center text-sm text-stone-500">
              Không có phiếu điều trị nào quá 1 tháng chưa hoàn tất.
            </div>
          ) : (
            <div className="space-y-3">
              {pagedOverdueDossiers.map((item) => (
                <div
                  key={item.patientId}
                  className="flex flex-col justify-between gap-3 rounded-xl border border-amber-200/80 bg-amber-50/25 p-3.5 transition hover:border-amber-300 hover:bg-amber-50/50 sm:flex-row sm:items-center"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold uppercase text-stone-900">
                        {item.patientName}
                      </span>
                      {item.patientCode && (
                        <span className="rounded-md bg-stone-100 px-2 py-0.5 font-mono text-xs font-medium text-stone-600">
                          {item.patientCode}
                        </span>
                      )}
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ${
                          STATUS_BADGE[item.examStatus] || STATUS_BADGE['Đang điều trị']
                        }`}
                      >
                        {item.examStatus}
                      </span>
                      <span className="rounded-full bg-rose-50 px-2 py-0.5 text-xs font-semibold text-rose-700 ring-1 ring-rose-200">
                        Quá {item.daysSinceAdmission} ngày
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-stone-600">
                      Ngày nhận bệnh: <strong>{formatDateTime(item.firstVisitDate)}</strong> •{' '}
                      {item.episodeCount} ngày khám •{' '}
                      {item.unpaidCount > 0 ? (
                        <span className="font-semibold text-amber-700">
                          Còn {item.unpaidCount} ngày chưa thanh toán
                        </span>
                      ) : (
                        <span className="font-semibold text-emerald-700">
                          Đã thanh toán đầy đủ (sẵn sàng Kết HS)
                        </span>
                      )}
                    </p>
                    {item.diagnosis && (
                      <p className="mt-0.5 truncate text-xs text-stone-500">
                        Chẩn đoán: {item.diagnosis}
                      </p>
                    )}
                  </div>
                  <div className="flex shrink-0 flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => onOpenPatientInClinic(item.patientId)}
                      className="rounded-lg bg-orange-500 px-3 py-1.5 text-xs font-semibold text-white hover:bg-orange-600"
                    >
                      Mở hồ sơ
                    </button>
                  </div>
                </div>
              ))}
              {overdueDossiers.length > DEFAULT_PAGE_SIZE && (
                <PaginationBar
                  page={overduePage}
                  totalPages={overdueTotalPages}
                  totalItems={overdueDossiers.length}
                  pageSize={DEFAULT_PAGE_SIZE}
                  onPageChange={setOverduePage}
                  itemLabel="hồ sơ"
                  className="mt-2 rounded-xl border border-stone-200"
                />
              )}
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
            <div className="flex shrink-0 items-center gap-3">
              <button
                type="button"
                onClick={onOpenSupplyExport}
                className="text-xs font-semibold text-amber-700 hover:underline"
              >
                Xuất kho
              </button>
              <button
                type="button"
                onClick={() => onNavigate('herbs')}
                className="text-xs font-semibold text-emerald-700 hover:underline"
              >
                Nhập kho
              </button>
            </div>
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
              {pagedLowHerbs.map((herb) => (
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
              {lowHerbs.length > DEFAULT_PAGE_SIZE && (
                <PaginationBar
                  page={lowHerbPage}
                  totalPages={lowHerbTotalPages}
                  totalItems={lowHerbs.length}
                  pageSize={DEFAULT_PAGE_SIZE}
                  onPageChange={setLowHerbPage}
                  itemLabel="mục kho"
                  compact
                  className="mt-2 rounded-xl border border-stone-200"
                />
              )}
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
        onOpenExistingDossier={onOpenPatientInClinic}
        onPatientCreated={(created) => {
          setPatients((prev) => [created, ...prev])
          setCounts((prev) => ({ ...prev, patients: prev.patients + 1 }))
          onNotify(`Đã tạo bệnh nhân mới ${created.full_name} (Mã BN: ${created.patient_code}).`)
        }}
      />
    </div>
  )
}
