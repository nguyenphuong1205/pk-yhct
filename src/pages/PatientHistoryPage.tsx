import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  ClipboardList,
  Edit2,
  FileHeart,
  FileText,
  MapPin,
  Phone,
  Search,
  Trash2,
  User,
} from 'lucide-react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../contexts/AuthContext'
import { OutpatientChartModal } from '../components/OutpatientChartModal'
import { DEFAULT_PAGE_SIZE, PaginationBar, usePagination } from '../components/PaginationBar'
import {
  calculateAge,
  compareVi,
  formatCurrency,
  formatDate,
  formatDateTime,
} from '../lib/format'
import type {
  MedicalRecord,
  OutpatientMedicalChart,
  Patient,
  PillPrescriptionItem,
  PrescriptionItem,
  RecordMedicalSupply,
  RecordTreatment,
} from '../types/database'

interface FullMedicalRecord extends MedicalRecord {
  treatment_sheets?: { id: number; chart_id: number } | null
  prescription_items: PrescriptionItem[]
  pill_prescription_items: PillPrescriptionItem[]
  record_treatments: RecordTreatment[]
  record_medical_supplies: RecordMedicalSupply[]
}

interface PatientHistoryPageProps {
  onStartExamForPatient?: (patientId: number) => void
  onOpenTreatmentSheet?: (patientId: number, chartId: number) => void
  onNotify: (message: string, type?: 'success' | 'error') => void
}

function normalizeText(str: string): string {
  return str
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .trim()
}

function normalizeDigits(str: string): string {
  return str.replace(/[\s.-]+/g, '')
}

export function PatientHistoryPage({
  onOpenTreatmentSheet,
  onNotify,
}: PatientHistoryPageProps) {
  const { isManager } = useAuth()
  const [patients, setPatients] = useState<Patient[]>([])
  const [loadingPatients, setLoadingPatients] = useState(true)
  const [search, setSearch] = useState('')
  const [selectedPatientId, setSelectedPatientId] = useState<number | null>(null)

  const [charts, setCharts] = useState<OutpatientMedicalChart[]>([])
  const [records, setRecords] = useState<FullMedicalRecord[]>([])
  const [loadingHistory, setLoadingHistory] = useState(false)

  const [chartModalOpen, setChartModalOpen] = useState(false)
  const [editingChart, setEditingChart] = useState<OutpatientMedicalChart | null>(null)

  const loadPatients = useCallback(async () => {
    setLoadingPatients(true)
    const { data, error } = await supabase
      .from('patients')
      .select('*')
      .order('patient_code', { ascending: true })

    if (error) {
      onNotify('Không thể tải danh sách bệnh nhân.', 'error')
    } else {
      const list = [...(data ?? [])].sort((a, b) => compareVi(b.patient_code, a.patient_code))
      setPatients(list)
      setSelectedPatientId((prev) => prev ?? (list[0]?.id ?? null))
    }
    setLoadingPatients(false)
  }, [onNotify])

  useEffect(() => {
    void loadPatients()
  }, [loadPatients])

  const loadPatientHistory = useCallback(
    async (patientId: number) => {
      setLoadingHistory(true)
      const [chartRes, recRes] = await Promise.all([
        supabase
          .from('outpatient_medical_charts')
          .select('*')
          .eq('patient_id', patientId)
          .order('admission_date', { ascending: false }),
        supabase
          .from('medical_records')
          .select(
            '*, treatment_sheets(id, chart_id), prescription_items(*), pill_prescription_items(*), record_treatments(*), record_medical_supplies(*)'
          )
          .eq('patient_id', patientId)
          .order('visit_date', { ascending: false }),
      ])

      if (chartRes.error) {
        onNotify('Không thể tải danh sách bệnh án ngoại trú.', 'error')
      } else {
        setCharts(chartRes.data ?? [])
      }
      if (recRes.error) {
        onNotify('Không thể tải lịch sử khám bệnh.', 'error')
      } else {
        setRecords((recRes.data as FullMedicalRecord[]) ?? [])
      }
      setLoadingHistory(false)
    },
    [onNotify]
  )

  useEffect(() => {
    if (selectedPatientId !== null) {
      void loadPatientHistory(selectedPatientId)
    } else {
      setCharts([])
      setRecords([])
    }
  }, [selectedPatientId, loadPatientHistory])

  const handleDeleteChart = async (chart: OutpatientMedicalChart) => {
    if (!isManager) return
    if (!window.confirm(`Xác nhận xóa Bệnh án số ${chart.chart_number}?`)) return
    const { error } = await supabase
      .from('outpatient_medical_charts')
      .delete()
      .eq('id', chart.id)
    if (error) {
      onNotify('Không thể xóa bệnh án.', 'error')
    } else {
      onNotify(`Đã xóa bệnh án số ${chart.chart_number}.`)
      if (selectedPatientId !== null) void loadPatientHistory(selectedPatientId)
    }
  }

  const filteredPatients = useMemo(() => {
    const trimmed = search.trim()
    if (!trimmed) return patients
    const normQ = normalizeText(trimmed)
    const digitsQ = normalizeDigits(trimmed)
    return patients.filter((p) => {
      const matchName = normalizeText(p.full_name).includes(normQ)
      const matchCode = normalizeText(p.patient_code).includes(normQ)
      const matchPhone = digitsQ.length > 0 && normalizeDigits(p.phone ?? '').includes(digitsQ)
      const matchCccd = digitsQ.length > 0 && normalizeDigits(p.cccd ?? '').includes(digitsQ)
      return matchName || matchCode || matchPhone || matchCccd
    })
  }, [patients, search])

  const selectedPatient = useMemo(
    () => patients.find((p) => p.id === selectedPatientId) ?? null,
    [patients, selectedPatientId]
  )

  const totalSpent = useMemo(
    () => records.reduce((sum, r) => sum + Number(r.total_amount || 0), 0),
    [records]
  )

  const {
    page: patientPage,
    setPage: setPatientPage,
    totalPages: patientTotalPages,
    pageItems: pagedPatients,
  } = usePagination(filteredPatients, DEFAULT_PAGE_SIZE, search)

  const {
    page: chartPage,
    setPage: setChartPage,
    totalPages: chartTotalPages,
    pageItems: pagedCharts,
  } = usePagination(charts, DEFAULT_PAGE_SIZE, selectedPatientId ?? 0)

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
      {/* Left Column: Search & Patient Selector */}
      <aside className="flex flex-col rounded-2xl bg-white shadow-xs ring-1 ring-stone-200/80 lg:col-span-4 lg:max-h-[calc(100vh-8.5rem)]">
        <div className="border-b border-stone-200/80 p-4">
          <h2 className="text-sm font-bold text-stone-900">Tìm kiếm bệnh nhân</h2>
          <p className="mt-0.5 text-xs text-stone-500">
            Nhập họ tên, số điện thoại, CCCD hoặc mã BN
          </p>
          <div className="relative mt-3">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-stone-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="VD: Nguyễn, 090..., 079..."
              className="w-full rounded-xl border border-stone-200 bg-white py-2 pl-9 pr-3 text-sm outline-none transition focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15"
            />
          </div>
          <p className="mt-2 text-xs text-stone-400">
            Hiển thị {filteredPatients.length} / {patients.length} bệnh nhân
          </p>
        </div>

        <div className="max-h-72 flex-1 divide-y divide-stone-100 overflow-y-auto lg:max-h-none">
          {loadingPatients ? (
            <div className="space-y-2.5 p-4">
              {[1, 2, 3, 4, 5].map((i) => (
                <div key={i} className="h-14 animate-pulse rounded-xl bg-stone-100" />
              ))}
            </div>
          ) : filteredPatients.length === 0 ? (
            <div className="px-4 py-10 text-center text-xs text-stone-500">
              Không tìm thấy bệnh nhân phù hợp.
            </div>
          ) : (
            pagedPatients.map((p) => {
              const active = p.id === selectedPatientId
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setSelectedPatientId(p.id)}
                  className={`flex w-full items-start justify-between gap-2 px-4 py-3 text-left transition ${
                    active
                      ? 'bg-emerald-50/90 ring-1 ring-inset ring-emerald-200/80'
                      : 'hover:bg-stone-50'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-xs font-semibold text-emerald-800">
                        {p.patient_code}
                      </span>
                      <span
                        className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
                          p.gender === 'Nữ'
                            ? 'bg-pink-50 text-pink-700'
                            : 'bg-sky-50 text-sky-700'
                        }`}
                      >
                        {p.gender}
                      </span>
                    </div>
                    <p
                      className={`mt-1 truncate text-sm font-semibold ${
                        active ? 'text-emerald-950' : 'text-stone-900'
                      }`}
                    >
                      {p.full_name}
                    </p>
                    <p className="mt-0.5 truncate text-xs text-stone-500">
                      {p.phone || 'Chưa có SĐT'} • {formatDate(p.date_of_birth)}
                    </p>
                  </div>
                </button>
              )
            })
          )}
        </div>

        <PaginationBar
          page={patientPage}
          totalPages={patientTotalPages}
          totalItems={filteredPatients.length}
          pageSize={DEFAULT_PAGE_SIZE}
          onPageChange={setPatientPage}
          itemLabel="bệnh nhân"
          compact
          className="rounded-b-2xl"
        />
      </aside>

      {/* Right Column: Full Patient Dossier & Medical History */}
      <section className="space-y-5 lg:col-span-8">
        {!selectedPatient ? (
          <div className="flex flex-col items-center justify-center rounded-2xl bg-white px-6 py-20 text-center shadow-xs ring-1 ring-stone-200/80">
            <FileText className="mb-3 h-10 w-10 text-stone-300" />
            <p className="text-sm font-semibold text-stone-800">Chọn một bệnh nhân để xem bệnh án</p>
            <p className="mt-1 text-xs text-stone-500">
              Tìm kiếm và chọn bệnh nhân ở cột bên trái để xem toàn bộ lịch sử khám bệnh &amp; đơn
              thuốc.
            </p>
          </div>
        ) : (
          <>
            {/* Patient Info Card */}
            <div className="rounded-2xl bg-white p-5 shadow-xs ring-1 ring-stone-200/80">
              <div className="flex flex-col justify-between gap-4 border-b border-stone-100 pb-4 sm:flex-row sm:items-start">
                <div className="flex items-start gap-3.5">
                  <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-emerald-100 text-lg font-bold text-emerald-800">
                    <User className="h-6 w-6" />
                  </div>
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs font-bold text-emerald-800">
                        {selectedPatient.patient_code}
                      </span>
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${
                          selectedPatient.gender === 'Nữ'
                            ? 'bg-pink-50 text-pink-700'
                            : 'bg-sky-50 text-sky-700'
                        }`}
                      >
                        {selectedPatient.gender} • {calculateAge(selectedPatient.date_of_birth)}
                      </span>
                    </div>
                    <h2 className="mt-1 text-lg font-bold text-stone-900">
                      {selectedPatient.full_name}
                    </h2>
                    <div className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1 text-xs text-stone-600">
                      <span>Ngày sinh: {formatDate(selectedPatient.date_of_birth)}</span>
                      {selectedPatient.phone && (
                        <span className="inline-flex items-center gap-1">
                          <Phone className="h-3.5 w-3.5 text-stone-400" />
                          {selectedPatient.phone}
                        </span>
                      )}
                      {selectedPatient.cccd && (
                        <span className="font-mono">CCCD: {selectedPatient.cccd}</span>
                      )}
                    </div>
                    {selectedPatient.address && (
                      <p className="mt-1 flex items-start gap-1 text-xs text-stone-500">
                        <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-stone-400" />
                        <span>{selectedPatient.address}</span>
                      </p>
                    )}
                  </div>
                </div>
              </div>

              {/* Quick Patient Stats */}
              <div className="mt-4 grid grid-cols-3 gap-3">
                <div className="rounded-xl bg-stone-50 p-3">
                  <p className="text-[11px] font-medium text-stone-500">Tổng lượt khám</p>
                  <p className="mt-1 text-lg font-bold text-stone-900">{records.length}</p>
                </div>
                <div className="rounded-xl bg-stone-50 p-3">
                  <p className="text-[11px] font-medium text-stone-500">Tổng chi phí</p>
                  <p className="mt-1 text-lg font-bold text-emerald-800">
                    {formatCurrency(totalSpent)}
                  </p>
                </div>
                <div className="rounded-xl bg-stone-50 p-3">
                  <p className="text-[11px] font-medium text-stone-500">Lần khám gần nhất</p>
                  <p className="mt-1 text-sm font-bold text-stone-900">
                    {records[0] ? formatDate(records[0].visit_date) : 'Chưa khám'}
                  </p>
                </div>
              </div>
            </div>

            {/* Section Header: Bệnh án YHCT */}
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-2 rounded-xl bg-emerald-700 px-4 py-2 text-sm font-semibold text-white shadow-xs">
                <FileHeart className="h-4 w-4" />
                Bệnh án YHCT ({charts.length})
              </span>
            </div>

            {/* Content Area */}
            {loadingHistory ? (
              <div className="space-y-3">
                {[1, 2].map((i) => (
                  <div
                    key={i}
                    className="h-44 animate-pulse rounded-2xl bg-white ring-1 ring-stone-200/80"
                  />
                ))}
              </div>
            ) : charts.length === 0 ? (
              <div className="flex flex-col items-center justify-center rounded-2xl bg-white px-4 py-14 text-center shadow-xs ring-1 ring-stone-200/80">
                <FileHeart className="mb-3 h-10 w-10 text-stone-300" />
                <p className="text-sm font-semibold text-stone-800">
                  Bệnh nhân chưa có Bệnh án ngoại trú YHCT (MS: 19/BV-01)
                </p>
                <p className="mt-1 text-xs text-stone-500">
                  Bệnh án sẽ tự động hiển thị tại đây sau khi bệnh nhân được tiếp nhận khám tại
                  Phòng khám.
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                {pagedCharts.map((chart) => {
                  const linkedCount = records.filter(
                    (r) => r.treatment_sheets?.chart_id === chart.id
                  ).length
                  const sheetCount =
                    linkedCount > 0
                      ? linkedCount
                      : Array.isArray(chart.treatment_sheets)
                        ? chart.treatment_sheets.length
                        : 0
                  return (
                    <article
                      key={chart.id}
                      className="rounded-2xl bg-white p-4 shadow-xs ring-1 ring-stone-200/80 transition hover:ring-emerald-300"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="rounded-lg bg-emerald-50 px-2.5 py-0.5 font-mono text-xs font-bold text-emerald-800">
                              {chart.chart_number}
                            </span>
                            <span className="rounded-full bg-stone-100 px-2 py-0.5 text-[11px] font-medium text-stone-700">
                              MS: 19/BV-01
                            </span>
                            <span
                              className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ring-1 ${
                                chart.status === 'Đã kết thúc'
                                  ? 'bg-emerald-50 text-emerald-800 ring-emerald-200'
                                  : 'bg-sky-50 text-sky-800 ring-sky-200'
                              }`}
                            >
                              {chart.status}
                            </span>
                            {chart.treatment_result && (
                              <span className="rounded-full bg-amber-50 px-2.5 py-0.5 text-[11px] font-semibold text-amber-800 ring-1 ring-amber-200">
                                KQ: {chart.treatment_result}
                              </span>
                            )}
                          </div>

                          <p className="text-xs text-stone-500">
                            Ngày vào viện: <strong>{formatDateTime(chart.admission_date)}</strong> •
                            Khoa: {chart.department || 'Khám bệnh'} • Buồng: {chart.room || 'PK01'}{' '}
                            • Phiếu điều trị: {sheetCount} ngày
                          </p>

                          {(chart.main_diagnosis_yhhd || chart.main_diagnosis_yhct) && (
                            <div className="space-y-0.5 pt-1 text-xs">
                              {chart.main_diagnosis_yhhd && (
                                <p className="text-stone-800">
                                  <span className="font-semibold text-stone-600">YHHĐ:</span>{' '}
                                  {chart.main_diagnosis_yhhd_code && (
                                    <span className="mr-1 font-mono font-semibold text-emerald-800">
                                      [{chart.main_diagnosis_yhhd_code}]
                                    </span>
                                  )}
                                  {chart.main_diagnosis_yhhd}
                                </p>
                              )}
                              {chart.main_diagnosis_yhct && (
                                <p className="text-stone-800">
                                  <span className="font-semibold text-stone-600">YHCT:</span>{' '}
                                  {chart.main_diagnosis_yhct_code && (
                                    <span className="mr-1 font-mono font-semibold text-amber-800">
                                      [{chart.main_diagnosis_yhct_code}]
                                    </span>
                                  )}
                                  {chart.main_diagnosis_yhct}
                                </p>
                              )}
                            </div>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5">
                          {onOpenTreatmentSheet && (
                            <button
                              type="button"
                              onClick={() => onOpenTreatmentSheet(selectedPatient.id, chart.id)}
                              className="inline-flex items-center gap-1.5 rounded-xl border border-sky-200 bg-sky-50 px-3 py-1.5 text-xs font-semibold text-sky-800 hover:bg-sky-100"
                            >
                              <ClipboardList className="h-3.5 w-3.5" />
                              Mở Phiếu điều trị
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => {
                              setEditingChart(chart)
                              setChartModalOpen(true)
                            }}
                            className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-800 hover:bg-emerald-100"
                          >
                            <Edit2 className="h-3.5 w-3.5" />
                            Mở / In bệnh án
                          </button>
                          {isManager && (
                            <button
                              type="button"
                              onClick={() => void handleDeleteChart(chart)}
                              title="Xóa bệnh án"
                              className="rounded-xl border border-stone-200 p-1.5 text-stone-500 hover:border-rose-200 hover:bg-rose-50 hover:text-rose-600"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          )}
                        </div>
                      </div>
                    </article>
                  )
                })}
                {charts.length > 0 && (
                  <div className="overflow-hidden rounded-2xl bg-white shadow-xs ring-1 ring-stone-200/80">
                    <PaginationBar
                      page={chartPage}
                      totalPages={chartTotalPages}
                      totalItems={charts.length}
                      pageSize={DEFAULT_PAGE_SIZE}
                      onPageChange={setChartPage}
                      itemLabel="bệnh án"
                      className="border-t-0"
                    />
                  </div>
                )}
              </div>
            )}
          </>
        )}
      </section>

      {selectedPatient && (
        <OutpatientChartModal
          open={chartModalOpen}
          patient={selectedPatient}
          chart={editingChart}
          patientRecords={
            editingChart
              ? (() => {
                  const linked = records.filter(
                    (r) => r.treatment_sheets?.chart_id === editingChart.id
                  )
                  return linked.length > 0 ? linked : records
                })()
              : records
          }
          onClose={() => {
            setChartModalOpen(false)
            setEditingChart(null)
          }}
          onSaved={() => {
            setChartModalOpen(false)
            setEditingChart(null)
            if (selectedPatientId !== null) {
              void loadPatientHistory(selectedPatientId)
            }
          }}
          onNotify={onNotify}
        />
      )}
    </div>
  )
}
