import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  ArrowLeft,
  Calendar,
  CheckCircle2,
  ChevronRight,
  FileHeart,
  FileText,
  HeartPulse,
  Lock,
  Pill,
  Plus,
  Printer,
  Receipt,
  RefreshCw,
  Save,
  Search,
  Stethoscope,
  Trash2,
  X,
} from 'lucide-react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../contexts/AuthContext'
import { resolveRoomName, useClinicRooms } from '../lib/clinicRooms'
import { Modal } from '../components/Modal'
import { DEFAULT_PAGE_SIZE, PaginationBar, usePagination } from '../components/PaginationBar'
import {
  IndicationSlipPrint,
  PaymentReceiptPrint,
  PrescriptionSlipPrint,
} from '../components/ClinicPrintForms'
import type {
  PrescriptionPrintCategory,
  PrintableMedicalRecord,
} from '../components/ClinicPrintForms'
import { TreatmentSheetPrint } from '../components/OutpatientChartPrint'
import { usePrintPortal } from '../lib/printHelper'
import { syncNationalPrescriptionForRecord } from '../lib/nationalPrescriptionUtils'

const OutpatientChartModal = lazy(() =>
  import('../components/OutpatientChartModal').then((m) => ({ default: m.OutpatientChartModal }))
)
const CostStatementTab = lazy(() =>
  import('../components/CostStatementView').then((m) => ({ default: m.CostStatementTab }))
)
import { createDefaultChartFormData } from '../types/medicalChart'
import type { TreatmentSheetEntry } from '../types/medicalChart'
import {
  IcdDiagnosisPickerModal,
  PrescriptionOrderModal,
  ProcedureOrderModal,
  createNewDossierForPatient,
  normalizeDiagnoses,
  normalizeVitalSigns,
  serializeDiagnosesToText,
} from '../components/ClinicWorkbenchModals'
import type {
  DiagnosisEntry,
  HerbOrderRow,
  PillOrderRow,
  TreatmentOrderRow,
  VitalSignsData,
} from '../components/ClinicWorkbenchModals'
import {
  PAYMENT_METHODS,
  calculateAge,
  compareVi,
  formatCurrency,
  formatDateTime,
  scoreVietnameseMatch,
} from '../lib/format'
import { calculateInvoiceLine, generateLookupCode } from '../lib/invoiceUtils'
import type {
  ClinicInvoicePublicConfig,
  Herb,
  Json,
  OutpatientMedicalChart,
  Patient,
  RecordMedicalSupply,
  Treatment,
} from '../types/database'

interface RecordWithRelations extends PrintableMedicalRecord {
  record_medical_supplies: RecordMedicalSupply[]
  treatment_sheets?: { id: number; chart_id: number } | null
}

function getDossierKey(
  rec: Pick<RecordWithRelations, 'patient_id' | 'treatment_sheet_id' | 'exam_status'>
): string {
  if (rec.treatment_sheet_id != null) {
    return `sheet-${rec.treatment_sheet_id}`
  }
  return rec.exam_status === 'Hoàn tất'
    ? `legacy-done-${rec.patient_id}`
    : `legacy-open-${rec.patient_id}`
}

interface MedicalRecordsPageProps {
  roomName?: string
  onSyncRoomNav?: (room?: string | null) => void
  prefillExam: { patientId: number; appointmentId?: number } | null
  onClearPrefill: () => void
  initialPatientId?: number | null
  initialChartId?: number | null
  initialRecordId?: number | null
  onClearInitialPatient?: () => void
  onIssueInvoice?: (medicalRecordId: number) => void
  onNotify: (message: string, type?: 'success' | 'error') => void
}

type WorkbenchTab = 'treatment_sheet' | 'yhct_chart' | 'cost_statement'

function toLocalDateInput(d: Date): string {
  if (Number.isNaN(d.getTime())) return ''
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

function toLocalTimeInput(d: Date): string {
  if (Number.isNaN(d.getTime())) return '08:00'
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`
}

function formatVisitNumber(visitDate: string, recordId: number): string {
  const d = new Date(visitDate)
  const yy = String(d.getFullYear()).slice(-2)
  const mm = String(d.getMonth() + 1).padStart(2, '0')
  const dd = String(d.getDate()).padStart(2, '0')
  return `${yy}${mm}${dd}${String(recordId).padStart(4, '0')}`
}

function formatShortDateTime(iso: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}`
}

function formatErrorMessage(err: unknown, fallback: string): string {
  if (err && typeof err === 'object' && 'message' in err) {
    const msg = String((err as { message?: unknown }).message ?? '').trim()
    if (msg) return msg
  }
  return fallback
}

export function MedicalRecordsPage({
  roomName = 'Phòng khám YHCT 01',
  onSyncRoomNav,
  prefillExam,
  onClearPrefill,
  initialPatientId,
  initialChartId,
  initialRecordId,
  onClearInitialPatient,
  onNotify,
}: MedicalRecordsPageProps) {
  const { user, profile, clinic, isManager } = useAuth()
  const { rooms: clinicRooms } = useClinicRooms(clinic?.id)

  // Core loaded datasets
  const [records, setRecords] = useState<RecordWithRelations[]>([])
  const [patients, setPatients] = useState<Patient[]>([])
  const [herbs, setHerbs] = useState<Herb[]>([])
  const [finishedMedicines, setFinishedMedicines] = useState<Herb[]>([])
  const [treatments, setTreatments] = useState<Treatment[]>([])
  const [patientCharts, setPatientCharts] = useState<OutpatientMedicalChart[]>([])
  const [invoicedRecordMap, setInvoicedRecordMap] = useState<Record<number, string>>({})
  const [invoicedLookupMap, setInvoicedLookupMap] = useState<Record<number, string>>({})
  const [invoiceSettings, setInvoiceSettings] = useState<ClinicInvoicePublicConfig | null>(null)
  const [clinicBankInfo, setClinicBankInfo] = useState<{
    bankAccount: string | null
    bankName: string | null
  }>({ bankAccount: null, bankName: null })
  const [loading, setLoading] = useState(true)

  // Left queue filters
  const [queueSearch, setQueueSearch] = useState('')
  const selectedRoom = roomName
  const [filterFromDate, setFilterFromDate] = useState(() => toLocalDateInput(new Date()))
  const [filterToDate, setFilterToDate] = useState(() => toLocalDateInput(new Date()))
  const [statusFilter, setStatusFilter] = useState<
    'Chờ khám & Đang điều trị' | 'Chờ khám' | 'Đang điều trị' | 'Hoàn tất' | 'Tất cả'
  >('Chờ khám & Đang điều trị')

  // Active selection (null = show DS KHÁM main screen)
  const [selectedDossierKey, setSelectedDossierKey] = useState<string | null>(null)
  const [pendingOpenTarget, setPendingOpenTarget] = useState<{
    patientId: number
    chartId?: number | null
    recordId?: number | null
  } | null>(null)
  const [activeRecordId, setActiveRecordId] = useState<number | null>(null)
  const [workbenchTab, setWorkbenchTab] = useState<WorkbenchTab>('treatment_sheet')

  // Editable draft for active ĐỢT ĐIỀU TRỊ
  const [draftDiagnoses, setDraftDiagnoses] = useState<DiagnosisEntry[]>([])
  const [draftProgression, setDraftProgression] = useState('')
  const [draftOtherOrders, setDraftOtherOrders] = useState('')
  const [draftVitals, setDraftVitals] = useState<VitalSignsData>(() => normalizeVitalSigns(null))
  const [showVitals, setShowVitals] = useState(false)
  const [savingDraft, setSavingDraft] = useState(false)

  // Modals
  const [creatingVisit, setCreatingVisit] = useState(false)
  const [diagPickerMode, setDiagPickerMode] = useState<'primary' | 'secondary' | null>(null)
  const [procedureModalOpen, setProcedureModalOpen] = useState(false)
  const [prescriptionModalOpen, setPrescriptionModalOpen] = useState(false)
  const [paymentModalOpen, setPaymentModalOpen] = useState(false)
  const [paymentMethodDraft, setPaymentMethodDraft] = useState('Tiền mặt')
  const [finishConfirmOpen, setFinishConfirmOpen] = useState(false)
  const [finishingDossier, setFinishingDossier] = useState(false)
  const [editingVisitTime, setEditingVisitTime] = useState<{
    recordId: number
    patientName: string
    date: string
    time: string
  } | null>(null)
  const [savingVisitTime, setSavingVisitTime] = useState(false)
  const [loadingCharts, setLoadingCharts] = useState(false)
  const [selectedChartMode, setSelectedChartMode] = useState<'latest' | 'new' | number>('latest')
  const [newChartNonce, setNewChartNonce] = useState(0)
  const [printMenuOpen, setPrintMenuOpen] = useState(false)

  // Print portal
  const [printJob, setPrintJob] = useState<{
    record: RecordWithRelations
    type: 'indication' | 'payment' | 'treatment_sheet' | 'prescription'
    prescriptionCategory?: PrescriptionPrintCategory
  } | null>(null)

  // Load static clinic catalogs once on mount (patients, herbs, treatments, bank info)
  const loadCatalogs = useCallback(async () => {
    const [patRes, herbRes, treatRes, bankRes] = await Promise.all([
      supabase.from('patients').select('*').order('full_name', { ascending: true }),
      supabase.from('herbs').select('*').order('name', { ascending: true }),
      supabase.from('treatments').select('*').eq('is_active', true).order('name', { ascending: true }),
      supabase.rpc('get_clinic_invoice_public_config'),
    ])

    setPatients([...(patRes.data ?? [])].sort((a, b) => compareVi(b.patient_code, a.patient_code)))
    const allInv = [...(herbRes.data ?? [])].sort((a, b) => compareVi(a.name, b.name))
    setHerbs(allInv.filter((h) => h.inventory_type === 'thuoc_thang'))
    setFinishedMedicines(allInv.filter((h) => h.inventory_type === 'thanh_pham'))
    setTreatments([...(treatRes.data ?? [])].sort((a, b) => compareVi(a.name, b.name)))
    const publicCfg = Array.isArray(bankRes.data) ? (bankRes.data[0] ?? null) : null
    setInvoiceSettings(publicCfg)
    setClinicBankInfo({
      bankAccount: publicCfg?.bank_account ?? null,
      bankName: publicCfg?.bank_name ?? null,
    })
  }, [])

  const refreshHerbsStock = useCallback(async () => {
    const { data } = await supabase.from('herbs').select('*').order('name', { ascending: true })
    if (!data) return
    const allInv = [...data].sort((a, b) => compareVi(a.name, b.name))
    setHerbs(allInv.filter((h) => h.inventory_type === 'thuoc_thang'))
    setFinishedMedicines(allInv.filter((h) => h.inventory_type === 'thanh_pham'))
  }, [])

  // Reload only transactional clinic records + active invoices (2 queries instead of 6)
  const loadRecords = useCallback(
    async (silent = false): Promise<RecordWithRelations[]> => {
      if (!silent) setLoading(true)
      const [recRes, invRes] = await Promise.all([
        supabase
          .from('medical_records')
          .select(
            '*, treatment_sheets(id, chart_id), patients(full_name, patient_code, phone, constitution, date_of_birth, gender, address, cccd, bhyt_number, tax_code, company_name, company_address), prescription_items(*), pill_prescription_items(*), record_treatments(*), record_medical_supplies(*)'
          )
          .order('visit_date', { ascending: false }),
        supabase
          .from('invoices')
          .select('medical_record_id, invoice_number, lookup_code, status')
          .not('medical_record_id', 'is', null)
          .neq('status', 'Đã hủy'),
      ])

      let fetchedList: RecordWithRelations[] = []
      if (recRes.error) {
        onNotify('Không thể tải danh sách khám bệnh.', 'error')
      } else {
        fetchedList = (recRes.data as unknown as RecordWithRelations[]) ?? []
        setRecords(fetchedList)
      }

      const nextInvMap: Record<number, string> = {}
      const nextLookupMap: Record<number, string> = {}
      for (const inv of invRes.data ?? []) {
        if (inv.medical_record_id) {
          if (inv.status === 'Đã phát hành') {
            nextInvMap[inv.medical_record_id] = inv.invoice_number
          }
          if (inv.lookup_code) nextLookupMap[inv.medical_record_id] = inv.lookup_code
        }
      }
      setInvoicedRecordMap(nextInvMap)
      setInvoicedLookupMap(nextLookupMap)
      if (!silent) setLoading(false)
      return fetchedList
    },
    [onNotify]
  )

  const loadData = useCallback(async () => {
    return loadRecords(true)
  }, [loadRecords])

  useEffect(() => {
    void Promise.all([loadCatalogs(), loadRecords(false)])
  }, [loadCatalogs, loadRecords])

  // All episodes (NGÀY ĐIỀU TRỊ) strictly belonging to the active dossier (Phiếu điều trị)
  const patientEpisodes = useMemo(() => {
    if (!selectedDossierKey) return []
    return [...records]
      .filter((r) => getDossierKey(r) === selectedDossierKey)
      .sort((a, b) => new Date(a.visit_date).getTime() - new Date(b.visit_date).getTime())
  }, [records, selectedDossierKey])

  const selectedPatientId = useMemo(
    () => patientEpisodes[0]?.patient_id ?? null,
    [patientEpisodes]
  )

  const activeDossierChartId = useMemo(
    () =>
      patientEpisodes.find((ep) => ep.treatment_sheets?.chart_id != null)?.treatment_sheets
        ?.chart_id ?? null,
    [patientEpisodes]
  )

  // Load outpatient charts for selected patient
  const loadPatientCharts = useCallback(async (patientId: number) => {
    setLoadingCharts(true)
    const { data } = await supabase
      .from('outpatient_medical_charts')
      .select('*')
      .eq('patient_id', patientId)
      .order('admission_date', { ascending: false })
    setPatientCharts(data ?? [])
    setLoadingCharts(false)
  }, [])

  useEffect(() => {
    setSelectedChartMode('latest')
    if (selectedPatientId !== null) {
      void loadPatientCharts(selectedPatientId)
    } else {
      setPatientCharts([])
      setLoadingCharts(false)
    }
  }, [selectedPatientId, selectedDossierKey, loadPatientCharts])

  const activePatientChart = useMemo(() => {
    if (selectedChartMode === 'new') return null
    if (typeof selectedChartMode === 'number') {
      return patientCharts.find((c) => c.id === selectedChartMode) ?? null
    }
    if (activeDossierChartId != null) {
      return patientCharts.find((c) => c.id === activeDossierChartId) ?? null
    }
    return patientCharts[0] ?? null
  }, [selectedChartMode, patientCharts, activeDossierChartId])

  // Receive a brand-new completely BLANK dossier (1 HoSoBenhAn -> 1 PhieuDieuTri -> 1 blank NgayKham)
  const handleReceiveNewDossier = useCallback(
    async (
      patientId: number,
      roomName = 'Phòng khám YHCT 01',
      examStatus: 'Chờ khám' | 'Đang điều trị' = 'Chờ khám',
      appointmentId?: number
    ) => {
      if (!user) return
      setCreatingVisit(true)
      try {
        const result = await createNewDossierForPatient({
          userId: user.id,
          patientId,
          roomName,
          examStatus,
          doctorName: profile?.full_name || null,
          appointmentId: appointmentId ?? null,
        })

        if (result.openDossier) {
          const pat = patients.find((p) => p.id === patientId)
          onNotify(
            `Bệnh nhân ${pat?.full_name || ''} hiện đang có hồ sơ mở (${result.openDossier.latestStatus} • ${result.openDossier.count} ngày khám). Vui lòng mở hồ sơ đang khám hoặc kết thúc trước khi nhận bệnh mới.`,
            'error'
          )
          return
        }

        if (appointmentId) {
          await supabase
            .from('appointments')
            .update({ status: 'Đang điều trị' })
            .eq('id', appointmentId)
        }

        await loadData()
        const todayStr = toLocalDateInput(new Date())
        setFilterFromDate((prev) => (prev && prev > todayStr ? todayStr : prev))
        setFilterToDate((prev) => (prev && prev < todayStr ? todayStr : prev))

        const shouldOpenDetail = Boolean(appointmentId) || examStatus === 'Đang điều trị'
        if (shouldOpenDetail) {
          setSelectedDossierKey(`sheet-${result.treatmentSheetId}`)
          setActiveRecordId(result.recordId)
          setWorkbenchTab('treatment_sheet')
        }
        onNotify(
          examStatus === 'Chờ khám'
            ? 'Đã nhận bệnh nhân vào danh sách Chờ khám (hồ sơ mới).'
            : 'Đã mở hồ sơ khám mới thành công.'
        )
      } catch (err) {
        onNotify(formatErrorMessage(err, 'Không thể nhận bệnh mới.'), 'error')
      } finally {
        setCreatingVisit(false)
      }
    },
    [user, profile, patients, loadData, onNotify]
  )

  // Add another Ngày điều trị inside the CURRENTLY OPEN dossier (copies diagnoses, progression & other orders from previous day; does NOT copy Chỉ định)
  const createNextEpisodeInDossier = useCallback(
    async (
      patientId: number,
      roomName = 'Phòng khám YHCT 01',
      treatmentSheetId: number | null = null,
      currentDossierEpisodes: RecordWithRelations[] = [],
      activeDraft?: { recordId: number; progression: string; otherOrders: string }
    ) => {
      if (!user) return
      setCreatingVisit(true)
      try {
        const dossierDesc = [...currentDossierEpisodes].sort(
          (a, b) => new Date(b.visit_date).getTime() - new Date(a.visit_date).getTime()
        )

        let inheritedDiagnoses: DiagnosisEntry[] = []
        for (const rec of dossierDesc) {
          const list = normalizeDiagnoses(rec.icd_diagnoses, rec.tcm_diagnosis)
          if (list.length > 0) {
            inheritedDiagnoses = list
            break
          }
        }
        const inheritedDiagText = serializeDiagnosesToText(inheritedDiagnoses) || null

        const prevRec = dossierDesc[0] ?? null
        const copiedProgression =
          prevRec && activeDraft && activeDraft.recordId === prevRec.id
            ? activeDraft.progression.trim() || prevRec.symptoms || null
            : prevRec?.symptoms ?? null
        const copiedOtherOrders =
          prevRec && activeDraft && activeDraft.recordId === prevRec.id
            ? activeDraft.otherOrders.trim() || prevRec.notes || null
            : prevRec?.notes ?? null

        const { data, error } = await supabase
          .from('medical_records')
          .insert({
            user_id: user.id,
            patient_id: patientId,
            treatment_sheet_id: treatmentSheetId,
            appointment_id: null,
            visit_date: new Date().toISOString(),
            room: roomName,
            exam_status: 'Đang điều trị',
            doctor_name: profile?.full_name || null,
            tcm_diagnosis: inheritedDiagText,
            icd_diagnoses: inheritedDiagnoses as unknown as Json,
            symptoms: copiedProgression,
            notes: copiedOtherOrders,
            formula_name: null,
            dosage_days: 0,
            usage_instructions: null,
            consultation_fee: 0,
            total_amount: 0,
            payment_method: 'Tiền mặt',
            payment_status: 'Chưa thanh toán',
          })
          .select('id')
          .single()
        if (error) throw error

        await loadData()
        const todayStr = toLocalDateInput(new Date())
        setFilterFromDate((prev) => (prev && prev > todayStr ? todayStr : prev))
        setFilterToDate((prev) => (prev && prev < todayStr ? todayStr : prev))
        if (data?.id) setActiveRecordId(data.id)
        setWorkbenchTab('treatment_sheet')
        onNotify(
          copiedProgression && copiedOtherOrders
            ? 'Đã thêm ngày điều trị mới và sao chép Diễn tiến bệnh, Y lệnh khác từ ngày trước.'
            : copiedProgression
              ? 'Đã thêm ngày điều trị mới và sao chép Diễn tiến bệnh từ ngày trước.'
              : copiedOtherOrders
                ? 'Đã thêm ngày điều trị mới và sao chép Y lệnh khác từ ngày trước.'
                : 'Đã thêm ngày điều trị mới thành công.'
        )
      } catch (err) {
        onNotify(formatErrorMessage(err, 'Không thể tạo ngày điều trị mới.'), 'error')
      } finally {
        setCreatingVisit(false)
      }
    },
    [user, profile, loadData, onNotify]
  )

  useEffect(() => {
    if (prefillExam && user) {
      const { patientId, appointmentId } = prefillExam
      onClearPrefill()
      void handleReceiveNewDossier(
        patientId,
        selectedRoom === 'Tất cả phòng' ? 'Phòng khám YHCT 01' : selectedRoom,
        'Đang điều trị',
        appointmentId
      )
    }
  }, [prefillExam, user, onClearPrefill, handleReceiveNewDossier, selectedRoom])

  const skipNextRoomResetRef = useRef(false)

  useEffect(() => {
    if (skipNextRoomResetRef.current) {
      skipNextRoomResetRef.current = false
      return
    }
    setSelectedDossierKey(null)
    setActiveRecordId(null)
  }, [roomName])

  useEffect(() => {
    if (initialPatientId != null) {
      setPendingOpenTarget({
        patientId: initialPatientId,
        chartId: initialChartId ?? null,
        recordId: initialRecordId ?? null,
      })
      onClearInitialPatient?.()
    }
  }, [initialPatientId, initialChartId, initialRecordId, onClearInitialPatient])

  useEffect(() => {
    if (!pendingOpenTarget || loading) return
    const { patientId, chartId, recordId } = pendingOpenTarget
    const exactRecordMatch =
      recordId != null ? records.find((r) => r.id === recordId) : undefined
    const exactChartMatch =
      chartId != null
        ? records.find((r) => r.treatment_sheets?.chart_id === chartId)
        : undefined
    const openMatch = records.find(
      (r) => r.patient_id === patientId && r.exam_status !== 'Hoàn tất'
    )
    const fallbackMatch =
      exactRecordMatch ??
      exactChartMatch ??
      openMatch ??
      records.find((r) => r.patient_id === patientId)
    if (fallbackMatch) {
      const targetRoom = resolveRoomName(fallbackMatch.room, clinicRooms)
      if (targetRoom !== selectedRoom && onSyncRoomNav) {
        skipNextRoomResetRef.current = true
        onSyncRoomNav(targetRoom)
      }
      setSelectedDossierKey(getDossierKey(fallbackMatch))
      setActiveRecordId(fallbackMatch.id)
      setWorkbenchTab('treatment_sheet')
    }
    setPendingOpenTarget(null)
  }, [pendingOpenTarget, loading, records, selectedRoom, clinicRooms, onSyncRoomNav])

  // Print portal effect (A5 Phiếu chỉ định / Phiếu thanh toán, A4 Phiếu điều trị)
  const handlePrintDone = useCallback(() => setPrintJob(null), [])
  usePrintPortal(
    Boolean(printJob),
    printJob?.type === 'treatment_sheet' ? 'A4' : 'A5',
    handlePrintDone,
    100
  )

  // Build Left Queue (`DS KHÁM`) grouped by Dossier (treatment_sheet_id) for the selected date & room
  const queuePatients = useMemo(() => {
    const q = queueSearch.trim().toLowerCase()

    const byDossier = new Map<
      string,
      {
        dossierKey: string
        patientId: number
        latestRecord: RecordWithRelations
        firstRecord: RecordWithRelations
        recordsCount: number
        effectiveStatus: 'Chờ khám' | 'Đang điều trị' | 'Hoàn tất'
      }
    >()

    for (const rec of records) {
      const recDateStr = toLocalDateInput(new Date(rec.visit_date))
      if (filterFromDate && recDateStr < filterFromDate) continue
      if (filterToDate && recDateStr > filterToDate) continue
      if (resolveRoomName(rec.room, clinicRooms) !== selectedRoom) {
        continue
      }

      const patSearchText = `${rec.patients?.full_name || ''} ${rec.patients?.patient_code || ''} ${rec.patients?.phone || ''}`
      if (q && scoreVietnameseMatch(patSearchText, q) === 0) continue

      const effStatus: 'Chờ khám' | 'Đang điều trị' | 'Hoàn tất' =
        rec.exam_status === 'Hoàn tất'
          ? 'Hoàn tất'
          : rec.exam_status === 'Chờ khám'
            ? 'Chờ khám'
            : 'Đang điều trị'

      const dKey = getDossierKey(rec)
      const existing = byDossier.get(dKey)
      if (!existing) {
        byDossier.set(dKey, {
          dossierKey: dKey,
          patientId: rec.patient_id,
          latestRecord: rec,
          firstRecord: rec,
          recordsCount: 1,
          effectiveStatus: effStatus,
        })
      } else {
        existing.recordsCount += 1
        // records are ordered visit_date DESC, so later iterations are earlier visits
        existing.firstRecord = rec
        if (effStatus === 'Đang điều trị' || (effStatus === 'Chờ khám' && existing.effectiveStatus === 'Hoàn tất')) {
          existing.effectiveStatus = effStatus
        }
      }
    }

    const list = Array.from(byDossier.values())
    if (statusFilter === 'Chờ khám & Đang điều trị') {
      return list.filter(
        (x) => x.effectiveStatus === 'Chờ khám' || x.effectiveStatus === 'Đang điều trị'
      )
    }
    if (statusFilter !== 'Tất cả') {
      return list.filter((x) => x.effectiveStatus === statusFilter)
    }
    return list
  }, [records, queueSearch, filterFromDate, filterToDate, selectedRoom, clinicRooms, statusFilter])

  const {
    page: queuePage,
    setPage: setQueuePage,
    totalPages: queueTotalPages,
    startIndex: queueStartIndex,
    pageItems: pagedQueuePatients,
  } = usePagination(
    queuePatients,
    DEFAULT_PAGE_SIZE,
    `${queueSearch}|${filterFromDate}|${filterToDate}|${selectedRoom}|${statusFilter}`
  )

  // Clear selection if selected dossier no longer has episodes
  useEffect(() => {
    if (selectedDossierKey !== null && !loading && patientEpisodes.length === 0) {
      setSelectedDossierKey(null)
    }
  }, [selectedDossierKey, loading, patientEpisodes.length])

  const selectedPatient = useMemo(
    () => patients.find((p) => p.id === selectedPatientId) ?? null,
    [patients, selectedPatientId]
  )

  // Ensure activeRecordId points to an episode of selectedPatient
  useEffect(() => {
    if (patientEpisodes.length === 0) {
      setActiveRecordId(null)
      return
    }
    if (!patientEpisodes.some((ep) => ep.id === activeRecordId)) {
      setActiveRecordId(patientEpisodes[patientEpisodes.length - 1].id)
    }
  }, [patientEpisodes, activeRecordId])

  const activeRecord = useMemo(
    () => patientEpisodes.find((ep) => ep.id === activeRecordId) ?? null,
    [patientEpisodes, activeRecordId]
  )

  const unpaidNonZeroEpisodes = useMemo(
    () =>
      patientEpisodes.filter(
        (ep) => ep.payment_status !== 'Đã thanh toán' && Number(ep.total_amount || 0) !== 0
      ),
    [patientEpisodes]
  )

  const unpaidZeroEpisodes = useMemo(
    () =>
      patientEpisodes.filter(
        (ep) => ep.payment_status !== 'Đã thanh toán' && Number(ep.total_amount || 0) === 0
      ),
    [patientEpisodes]
  )

  const isDossierFinished = useMemo(
    () =>
      patientEpisodes.length > 0 &&
      patientEpisodes.every((ep) => ep.exam_status === 'Hoàn tất'),
    [patientEpisodes]
  )

  const activeRecordInvoicedNo = activeRecord ? invoicedRecordMap[activeRecord.id] : undefined
  const isLocked = Boolean(activeRecordInvoicedNo)

  // Populate draft editor whenever activeRecord changes
  const canEditSharedDiagnoses = useMemo(
    () => patientEpisodes.some((ep) => !invoicedRecordMap[ep.id]),
    [patientEpisodes, invoicedRecordMap]
  )

  // Shared ICD/YHCT diagnoses across ALL Ngày khám of the selected patient
  const sharedPatientDiagnoses = useMemo(() => {
    for (let i = patientEpisodes.length - 1; i >= 0; i--) {
      const list = normalizeDiagnoses(
        patientEpisodes[i].icd_diagnoses,
        patientEpisodes[i].tcm_diagnosis
      )
      if (list.length > 0) return list
    }
    return []
  }, [patientEpisodes])

  useEffect(() => {
    if (selectedPatientId === null) {
      setDraftDiagnoses([])
      return
    }
    setDraftDiagnoses(sharedPatientDiagnoses)
  }, [selectedPatientId, sharedPatientDiagnoses])

  // Populate per-visit draft editor whenever activeRecord changes
  useEffect(() => {
    if (!activeRecord) {
      setDraftProgression('')
      setDraftOtherOrders('')
      setDraftVitals(normalizeVitalSigns(null))
      return
    }
    setDraftProgression(activeRecord.symptoms || '')
    setDraftOtherOrders(activeRecord.notes || '')
    const vit = normalizeVitalSigns(activeRecord.vital_signs)
    setDraftVitals(vit)
    setShowVitals(Object.values(vit).some((v) => v.trim().length > 0))
  }, [activeRecord])

  // Keyboard shortcuts: Ctrl+1 (Chẩn đoán chính), Ctrl+Alt+2 (Chẩn đoán phụ), F5 (Kê đơn), F6 (Chỉ định)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!activeRecord) return
      if (e.ctrlKey && !e.altKey && e.key === '1') {
        if (!canEditSharedDiagnoses) return
        e.preventDefault()
        setDiagPickerMode('primary')
      } else if (e.ctrlKey && e.altKey && (e.key === '2' || e.key.toLowerCase() === 'p')) {
        if (!canEditSharedDiagnoses) return
        e.preventDefault()
        setDiagPickerMode('secondary')
      } else if (e.key === 'F5') {
        if (isLocked) return
        e.preventDefault()
        setPrescriptionModalOpen(true)
      } else if (e.key === 'F6') {
        if (isLocked) return
        e.preventDefault()
        setProcedureModalOpen(true)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [activeRecord, isLocked, canEditSharedDiagnoses])

  const computeRecordTotal = (rec: {
    consultation_fee: number
    dosage_days: number
    prescription_items: { dosage_grams: number; unit_price: number }[]
    pill_prescription_items: { quantity: string; unit_price: number }[]
    record_treatments: { sessions: number; unit_price: number }[]
  }) => {
    const consult = Math.max(0, Number(rec.consultation_fee) || 0)
    const treatSum = rec.record_treatments.reduce(
      (s, t) => s + Math.max(1, Number(t.sessions) || 1) * Math.max(0, Number(t.unit_price) || 0),
      0
    )
    const herbPerDay = Math.round(
      rec.prescription_items.reduce(
        (s, h) => s + Math.max(0, Number(h.dosage_grams) || 0) * Math.max(0, Number(h.unit_price) || 0),
        0
      )
    )
    const herbSum = Math.max(0, Number(rec.dosage_days) || 0) * herbPerDay
    const pillSum = rec.pill_prescription_items.reduce((s, p) => {
      const q = parseFloat(p.quantity)
      return s + (Number.isFinite(q) && q > 0 ? q : 1) * Math.max(0, Number(p.unit_price) || 0)
    }, 0)
    return Math.round(consult + treatSum + herbSum + pillSum)
  }

  const getCurrentDraftPayload = () => ({
    tcm_diagnosis: serializeDiagnosesToText(draftDiagnoses) || null,
    icd_diagnoses: draftDiagnoses as unknown as Json,
    symptoms: draftProgression.trim() || null,
    notes: draftOtherOrders.trim() || null,
    vital_signs: draftVitals as unknown as Json,
  })

  // Persist shared ICD/YHCT diagnoses across ALL unlocked Ngày khám of the selected patient
  const persistDiagnoses = async (nextDiagnoses: DiagnosisEntry[]) => {
    setDraftDiagnoses(nextDiagnoses)
    if (!selectedPatientId) return

    const unlockedIds = patientEpisodes
      .filter((ep) => !invoicedRecordMap[ep.id])
      .map((ep) => ep.id)
    if (unlockedIds.length === 0) return

    const diagText = serializeDiagnosesToText(nextDiagnoses) || null
    const diagJson = nextDiagnoses as unknown as Json
    const unlockedSet = new Set(unlockedIds)

    setRecords((prev) =>
      prev.map((r) =>
        unlockedSet.has(r.id)
          ? { ...r, tcm_diagnosis: diagText, icd_diagnoses: diagJson }
          : r
      )
    )

    const { error } = await supabase
      .from('medical_records')
      .update({
        tcm_diagnosis: diagText,
        icd_diagnoses: diagJson,
      })
      .in('id', unlockedIds)

    if (error) {
      onNotify(formatErrorMessage(error, 'Không thể lưu chẩn đoán bệnh.'), 'error')
      await loadData()
    }
  }

  // Save current ĐỢT ĐIỀU TRỊ clinical fields
  const handleSaveEpisode = async (silent = false) => {
    if (!activeRecord || !user) return
    if (isLocked) {
      if (!silent) {
        onNotify(
          `Đợt điều trị đã xuất HĐĐT số ${activeRecordInvoicedNo}, không thể chỉnh sửa.`,
          'error'
        )
      }
      return
    }
    setSavingDraft(true)
    try {
      const draftPayload = getCurrentDraftPayload()

      const { error } = await supabase
        .from('medical_records')
        .update(draftPayload)
        .eq('id', activeRecord.id)

      if (error) throw error

      await loadData()
      if (!silent) onNotify('Đã lưu thông tin đợt điều trị.')
    } catch (err) {
      onNotify(formatErrorMessage(err, 'Không thể lưu đợt điều trị.'), 'error')
    } finally {
      setSavingDraft(false)
    }
  }

  // Auto-save any unsaved draft before returning to DS KHÁM
  const handleBackToQueue = async () => {
    if (activeRecord && user && !isLocked) {
      await handleSaveEpisode(true)
    }
    setSelectedDossierKey(null)
    setActiveRecordId(null)
  }

  // Save Procedures (Chỉ định F6)
  const handleSaveProcedures = async (
    rows: TreatmentOrderRow[],
    options?: { printAfterSave?: boolean }
  ) => {
    if (!activeRecord || !user || isLocked) return
    setSavingDraft(true)
    try {
      const { error: delErr } = await supabase
        .from('record_treatments')
        .delete()
        .eq('medical_record_id', activeRecord.id)
      if (delErr) throw delErr

      const toInsert = rows.map((r) => {
        const catalogItem = treatments.find((t) => String(t.id) === r.treatment_id)
        const lockedPrice = catalogItem ? Number(catalogItem.price) : Math.max(0, Number(r.unit_price) || 0)
        return {
          user_id: user.id,
          medical_record_id: activeRecord.id,
          treatment_id: r.treatment_id ? Number(r.treatment_id) : null,
          treatment_name: catalogItem ? catalogItem.name : r.treatment_name.trim(),
          sessions: Math.max(1, Number(r.sessions) || 1),
          unit_price: lockedPrice,
          notes: r.notes.trim() || null,
        }
      })

      if (toInsert.length > 0) {
        const { error: insErr } = await supabase.from('record_treatments').insert(toInsert)
        if (insErr) throw insErr
      }

      const nextTotal = computeRecordTotal({
        consultation_fee: activeRecord.consultation_fee,
        dosage_days: activeRecord.dosage_days,
        prescription_items: activeRecord.prescription_items,
        pill_prescription_items: activeRecord.pill_prescription_items,
        record_treatments: toInsert,
      })

      const shouldPromoteToTreating =
        toInsert.length > 0 && activeRecord.exam_status === 'Chờ khám'

      const { error: updErr } = await supabase
        .from('medical_records')
        .update({
          ...getCurrentDraftPayload(),
          total_amount: nextTotal,
          ...(shouldPromoteToTreating ? { exam_status: 'Đang điều trị' } : {}),
        })
        .eq('id', activeRecord.id)
      if (updErr) throw updErr

      if (shouldPromoteToTreating && activeRecord.appointment_id) {
        await supabase
          .from('appointments')
          .update({ status: 'Đang điều trị' })
          .eq('id', activeRecord.appointment_id)
      }

      setProcedureModalOpen(false)
      const refreshed = await loadData()
      onNotify(
        shouldPromoteToTreating
          ? 'Đã lưu chỉ định thủ thuật YHCT và chuyển sang Đang điều trị.'
          : 'Đã lưu chỉ định thủ thuật YHCT.'
      )
      if (options?.printAfterSave) {
        const updatedRecord = refreshed.find((r) => r.id === activeRecord.id) ?? activeRecord
        setPrintJob({ record: updatedRecord, type: 'indication' })
      }
    } catch (err) {
      onNotify(formatErrorMessage(err, 'Không thể lưu chỉ định thủ thuật.'), 'error')
    } finally {
      setSavingDraft(false)
    }
  }

  // Save Prescription (Kê đơn F5)
  const handleSavePrescription = async (payload: {
    formulaName: string
    dosageDays: string
    usageInstructions: string
    herbRows: HerbOrderRow[]
    singleHerbRows: PillOrderRow[]
    pillRows: PillOrderRow[]
    printCategory?: PrescriptionPrintCategory
  }) => {
    if (!activeRecord || !user || isLocked) return
    setSavingDraft(true)
    try {
      const [d1, d2] = await Promise.all([
        supabase.from('prescription_items').delete().eq('medical_record_id', activeRecord.id),
        supabase.from('pill_prescription_items').delete().eq('medical_record_id', activeRecord.id),
      ])
      if (d1.error) throw d1.error
      if (d2.error) throw d2.error

      const herbsInsert = payload.herbRows.map((h) => {
        const item = herbs.find((x) => String(x.id) === h.herb_id)
        return {
          user_id: user.id,
          medical_record_id: activeRecord.id,
          herb_id: h.herb_id ? Number(h.herb_id) : null,
          herb_name: item ? item.name : h.herb_name.trim(),
          dosage_grams: Math.max(1, Number(h.dosage_grams) || 1),
          unit_price: item ? Number(item.unit_price) : Math.max(0, Number(h.unit_price) || 0),
          notes: h.notes.trim() || null,
        }
      })

      const singleHerbsInsert = payload.singleHerbRows.map((h) => {
        const item = herbs.find((x) => String(x.id) === h.herb_id)
        const qtyVal = Math.max(1, parseFloat(h.quantity) || 1)
        const unitLabel = item?.unit || h.unit || 'g'
        return {
          user_id: user.id,
          medical_record_id: activeRecord.id,
          herb_id: h.herb_id ? Number(h.herb_id) : null,
          item_type: 'vi_thuoc',
          medicine_name: item ? item.name : h.medicine_name.trim(),
          quantity: `${qtyVal} ${unitLabel}`,
          unit_price: item ? Number(item.unit_price) : Math.max(0, Number(h.unit_price) || 0),
          usage_instructions: h.usage_instructions.trim() || null,
        }
      })

      const pillsInsert = [
        ...singleHerbsInsert,
        ...payload.pillRows.map((p) => {
          const item = finishedMedicines.find((x) => String(x.id) === p.herb_id)
          const qtyVal = Math.max(1, parseFloat(p.quantity) || 1)
          const unitLabel = item?.unit || p.unit || 'Hộp'
          return {
            user_id: user.id,
            medical_record_id: activeRecord.id,
            herb_id: p.herb_id ? Number(p.herb_id) : null,
            item_type: 'thanh_pham',
            medicine_name: item ? item.name : p.medicine_name.trim(),
            quantity: `${qtyVal} ${unitLabel}`,
            unit_price: item ? Number(item.unit_price) : Math.max(0, Number(p.unit_price) || 0),
            usage_instructions: p.usage_instructions.trim() || null,
          }
        }),
      ]

      if (herbsInsert.length > 0) {
        const { error } = await supabase.from('prescription_items').insert(herbsInsert)
        if (error) throw error
      }
      if (pillsInsert.length > 0) {
        const { error } = await supabase.from('pill_prescription_items').insert(pillsInsert)
        if (error) throw error
      }

      const dosageDaysNum = herbsInsert.length > 0 ? Math.max(1, Number(payload.dosageDays) || 1) : 0
      const nextTotal = computeRecordTotal({
        consultation_fee: activeRecord.consultation_fee,
        dosage_days: dosageDaysNum,
        prescription_items: herbsInsert,
        pill_prescription_items: pillsInsert,
        record_treatments: activeRecord.record_treatments,
      })

      const hasOrders = herbsInsert.length > 0 || pillsInsert.length > 0
      const shouldPromoteToTreating = hasOrders && activeRecord.exam_status === 'Chờ khám'

      const { error: updErr } = await supabase
        .from('medical_records')
        .update({
          ...getCurrentDraftPayload(),
          formula_name: payload.formulaName.trim() || null,
          dosage_days: dosageDaysNum,
          usage_instructions: payload.usageInstructions.trim() || null,
          total_amount: nextTotal,
          ...(hasOrders
            ? { dispense_status: 'Chờ soạn', dispensed_at: null, dispensed_by: null }
            : {}),
          ...(shouldPromoteToTreating ? { exam_status: 'Đang điều trị' } : {}),
        })
        .eq('id', activeRecord.id)
      if (updErr) throw updErr

      if (shouldPromoteToTreating && activeRecord.appointment_id) {
        await supabase
          .from('appointments')
          .update({ status: 'Đang điều trị' })
          .eq('id', activeRecord.appointment_id)
      }

      // If this prescription had previously been dispensed, editing resets dispense_status
      // to 'Chờ soạn', so sync_prescription_stock restores any previously deducted stock cleanly.
      await supabase.rpc('sync_prescription_stock', {
        p_medical_record_id: activeRecord.id,
      })

      setPrescriptionModalOpen(false)
      const [refreshed] = await Promise.all([loadData(), refreshHerbsStock()])
      onNotify(
        shouldPromoteToTreating
          ? 'Đã lưu đơn thuốc và chuyển sang Đang điều trị.'
          : 'Đã lưu đơn thuốc.'
      )
      if (payload.printCategory) {
        const updatedRecord = refreshed.find((r) => r.id === activeRecord.id) ?? activeRecord
        setPrintJob({
          record: updatedRecord,
          type: 'prescription',
          prescriptionCategory: payload.printCategory,
        })
      }
    } catch (err) {
      onNotify(formatErrorMessage(err, 'Không thể lưu đơn thuốc.'), 'error')
    } finally {
      setSavingDraft(false)
    }
  }

  // Update visit_date immediately when picking a new date on ĐỢT card (preserving original HH:mm)
  const handleUpdateEpisodeDate = async (
    recordId: number,
    nextLocalDate: string,
    currentVisitIso: string
  ) => {
    if (!nextLocalDate) return
    if (invoicedRecordMap[recordId]) {
      onNotify(
        `Đợt điều trị đã xuất HĐĐT số ${invoicedRecordMap[recordId]}, không thể đổi ngày khám.`,
        'error'
      )
      return
    }
    const [year, month, day] = nextLocalDate.split('-').map(Number)
    if (!year || !month || !day) return

    const existing = new Date(currentVisitIso)
    const parsed = Number.isNaN(existing.getTime())
      ? new Date(year, month - 1, day, 8, 0, 0, 0)
      : new Date(
        year,
        month - 1,
        day,
        existing.getHours(),
        existing.getMinutes(),
        existing.getSeconds()
      )

    const updatePayload =
      activeRecord?.id === recordId && !isLocked
        ? { ...getCurrentDraftPayload(), visit_date: parsed.toISOString() }
        : { visit_date: parsed.toISOString() }

    const { error } = await supabase
      .from('medical_records')
      .update(updatePayload)
      .eq('id', recordId)

    if (error) {
      onNotify(formatErrorMessage(error, 'Không thể cập nhật ngày khám.'), 'error')
      return
    }

    await loadData()
    onNotify(`Đã cập nhật ngày khám: ${formatShortDateTime(parsed.toISOString())}`)
  }

  const openVisitTimeEditor = (rec: RecordWithRelations) => {
    if (invoicedRecordMap[rec.id]) {
      onNotify(
        `Đợt điều trị đã xuất HĐĐT số ${invoicedRecordMap[rec.id]}, không thể đổi ngày nhận bệnh.`,
        'error'
      )
      return
    }
    const d = new Date(rec.visit_date)
    setEditingVisitTime({
      recordId: rec.id,
      patientName: rec.patients?.full_name || selectedPatient?.full_name || 'Bệnh nhân',
      date: toLocalDateInput(d),
      time: toLocalTimeInput(d),
    })
  }

  const handleSaveVisitTime = async () => {
    if (!editingVisitTime) return
    const { recordId, date, time } = editingVisitTime
    if (!date || !time) {
      onNotify('Vui lòng chọn đầy đủ ngày và giờ nhận bệnh.', 'error')
      return
    }
    const [year, month, day] = date.split('-').map(Number)
    const [hours, minutes] = time.split(':').map(Number)
    if (!year || !month || !day || Number.isNaN(hours) || Number.isNaN(minutes)) return

    const parsed = new Date(year, month - 1, day, hours, minutes, 0, 0)
    if (Number.isNaN(parsed.getTime())) return

    setSavingVisitTime(true)
    try {
      const updatePayload =
        activeRecord?.id === recordId && !isLocked
          ? { ...getCurrentDraftPayload(), visit_date: parsed.toISOString() }
          : { visit_date: parsed.toISOString() }

      const { error } = await supabase
        .from('medical_records')
        .update(updatePayload)
        .eq('id', recordId)
      if (error) throw error

      setEditingVisitTime(null)
      await loadData()
      onNotify(`Đã cập nhật ngày nhận bệnh: ${formatShortDateTime(parsed.toISOString())}`)
    } catch (err) {
      onNotify(formatErrorMessage(err, 'Không thể cập nhật ngày nhận bệnh.'), 'error')
    } finally {
      setSavingVisitTime(false)
    }
  }

  // Click Kết HS: require all non-zero visits paid before finishing; 0 đ visits are auto-marked paid on finish
  const handleRequestFinishDossier = () => {
    if (!activeRecord || patientEpisodes.length === 0) return
    if (!isDossierFinished && unpaidNonZeroEpisodes.length > 0) {
      const unpaidLabels = unpaidNonZeroEpisodes
        .slice(0, 3)
        .map((ep) => formatShortDateTime(ep.visit_date))
        .join(', ')
      const moreSuffix =
        unpaidNonZeroEpisodes.length > 3 ? ` (+${unpaidNonZeroEpisodes.length - 3} ngày khác)` : ''
      onNotify(
        `Chưa thể kết thúc hồ sơ: còn ${unpaidNonZeroEpisodes.length} ngày khám chưa thanh toán (${unpaidLabels}${moreSuffix}). Vui lòng thu phí đầy đủ trước khi Kết HS.`,
        'error'
      )
      return
    }
    setFinishConfirmOpen(true)
  }

  // Confirmed Kết HS (Hoàn tất / Đang điều trị) across all episodes of the patient
  const handleConfirmFinishDossier = async () => {
    if (!activeRecord || patientEpisodes.length === 0) return
    const nextStatus: 'Hoàn tất' | 'Đang điều trị' = isDossierFinished ? 'Đang điều trị' : 'Hoàn tất'

    if (nextStatus === 'Hoàn tất' && unpaidNonZeroEpisodes.length > 0) {
      setFinishConfirmOpen(false)
      onNotify(
        `Chưa thể kết thúc hồ sơ: còn ${unpaidNonZeroEpisodes.length} ngày khám chưa thanh toán.`,
        'error'
      )
      return
    }

    setFinishingDossier(true)
    try {
      if (user && !isLocked) {
        await handleSaveEpisode(true)
      }

      const episodeIds = patientEpisodes.map((ep) => ep.id)
      let resolvedSheetId = activeRecord.treatment_sheet_id ?? null
      let resolvedChartId = activeDossierChartId

      // Legacy dossier without treatment_sheet_id: mint a dedicated chart + treatment_sheet
      // so closing it NEVER merges with older completed dossiers of the same patient.
      if (resolvedSheetId == null && user) {
        const firstEp = patientEpisodes[0] ?? activeRecord
        const admDate = new Date(firstEp.visit_date)
        const pad = (n: number) => String(n).padStart(2, '0')
        const chartNumber = `BA${String(admDate.getFullYear()).slice(-2)}${pad(admDate.getMonth() + 1)}${pad(admDate.getDate())}${Math.floor(1000 + Math.random() * 9000)}`

        const { data: newChart, error: chartErr } = await supabase
          .from('outpatient_medical_charts')
          .insert({
            user_id: user.id,
            patient_id: activeRecord.patient_id,
            chart_number: chartNumber,
            admission_date: firstEp.visit_date,
            discharge_date: nextStatus === 'Hoàn tất' ? new Date().toISOString() : null,
            department: 'Khám bệnh',
            room: firstEp.room || 'Phòng khám YHCT 01',
            status: nextStatus === 'Hoàn tất' ? 'Đã kết thúc' : 'Đang điều trị',
          })
          .select('id')
          .single()
        if (chartErr || !newChart) throw chartErr ?? new Error('Không thể tách hồ sơ bệnh án.')

        const { data: autoSheet } = await supabase
          .from('treatment_sheets')
          .select('id')
          .eq('chart_id', newChart.id)
          .maybeSingle()

        let nextSheetId = autoSheet?.id ?? null
        if (nextSheetId != null) {
          const docName = firstEp.doctor_name || profile?.full_name || null
          if (docName) {
            await supabase
              .from('treatment_sheets')
              .update({ doctor_name: docName })
              .eq('id', nextSheetId)
          }
        } else {
          const { data: newSheet, error: sheetErr } = await supabase
            .from('treatment_sheets')
            .insert({
              user_id: user.id,
              chart_id: newChart.id,
              sheet_number: 1,
              doctor_name: firstEp.doctor_name || profile?.full_name || null,
            })
            .select('id')
            .single()
          if (sheetErr || !newSheet) throw sheetErr ?? new Error('Không thể tách phiếu điều trị.')
          nextSheetId = newSheet.id
        }

        resolvedChartId = newChart.id
        resolvedSheetId = nextSheetId
      }

      const { error } = await supabase
        .from('medical_records')
        .update({
          exam_status: nextStatus,
          ...(resolvedSheetId != null ? { treatment_sheet_id: resolvedSheetId } : {}),
        })
        .in('id', episodeIds)
      if (error) throw error

      // Auto-mark any unpaid 0 đ episodes as 'Đã thanh toán' when finishing the dossier
      const autoPaidZeroIds =
        nextStatus === 'Hoàn tất' ? unpaidZeroEpisodes.map((ep) => ep.id) : []
      if (autoPaidZeroIds.length > 0) {
        const { error: zeroPayErr } = await supabase
          .from('medical_records')
          .update({ payment_status: 'Đã thanh toán' })
          .in('id', autoPaidZeroIds)
        if (zeroPayErr) throw zeroPayErr
      }

      if (resolvedChartId != null) {
        await supabase
          .from('outpatient_medical_charts')
          .update({
            status: nextStatus === 'Hoàn tất' ? 'Đã kết thúc' : 'Đang điều trị',
            discharge_date: nextStatus === 'Hoàn tất' ? new Date().toISOString() : null,
          })
          .eq('id', resolvedChartId)
      }

      if (resolvedSheetId != null) {
        setSelectedDossierKey(`sheet-${resolvedSheetId}`)
      }

      if (nextStatus === 'Hoàn tất') {
        const linkedApptIds = patientEpisodes
          .map((ep) => ep.appointment_id)
          .filter((id): id is number => id !== null)
        if (linkedApptIds.length > 0) {
          await supabase
            .from('appointments')
            .update({ status: 'Hoàn thành' })
            .in('id', linkedApptIds)
        }
      }

      setFinishConfirmOpen(false)
      await loadData()
      onNotify(
        nextStatus === 'Hoàn tất'
          ? autoPaidZeroIds.length > 0
            ? `Đã kết thúc hồ sơ khám bệnh và tự động chuyển ${autoPaidZeroIds.length} ngày điều trị 0 đ sang Đã thanh toán.`
            : 'Đã kết thúc hồ sơ khám bệnh.'
          : 'Đã mở lại hồ sơ Đang điều trị.'
      )
    } catch (err) {
      onNotify(formatErrorMessage(err, 'Không thể cập nhật trạng thái hồ sơ.'), 'error')
    } finally {
      setFinishingDossier(false)
    }
  }

  // Collect payment (Thu phí) — does NOT auto-finish dossier, auto-creates 1 e-Invoice with status 'Chờ xuất'
  const handleConfirmPayment = async () => {
    if (!activeRecord || !user) return
    if (activeRecord.payment_status === 'Đã thanh toán') {
      onNotify('Ngày khám này đã thu phí.', 'error')
      return
    }
    if (isLocked) {
      onNotify('Phiếu đã xuất HĐĐT.', 'error')
      return
    }

    const draftPayload = getCurrentDraftPayload()
    const { error } = await supabase
      .from('medical_records')
      .update({
        ...draftPayload,
        payment_status: 'Đã thanh toán',
        payment_method: paymentMethodDraft,
      })
      .eq('id', activeRecord.id)
    if (error) {
      onNotify(formatErrorMessage(error, 'Không thể xác nhận thanh toán.'), 'error')
      return
    }

    const rxHerbItems = activeRecord.prescription_items ?? []
    const rxPillItems = activeRecord.pill_prescription_items ?? []
    const hasPrescribedMedicines = rxHerbItems.length > 0 || rxPillItems.length > 0

    // Auto-assign pharmacy dispensing queue number (STT phát thuốc) immediately after Thu phí
    let assignedQueueNumber: number | null = null
    if (hasPrescribedMedicines) {
      try {
        const { data: queueData } = await supabase.rpc('checkin_pharmacy_queue', {
          p_code: activeRecord.pharmacy_qr_token || String(activeRecord.id),
        })
        if (queueData && typeof queueData === 'object' && !Array.isArray(queueData)) {
          const qNum = Number((queueData as { queue_number?: unknown }).queue_number)
          if (Number.isFinite(qNum) && qNum > 0) {
            assignedQueueNumber = qNum
          }
        }
      } catch {
        // Non-blocking: payment already succeeded, staff can still assign STT in Nhà thuốc
      }
    }
    const queueSuffix = assignedQueueNumber
      ? ` • STT phát thuốc: #${String(assignedQueueNumber).padStart(2, '0')}`
      : ''

    const recordTotal = Math.max(0, Number(activeRecord.total_amount) || 0)
    if (recordTotal <= 0) {
      setPaymentModalOpen(false)
      await loadData()
      onNotify(
        `Đã xác nhận thu phí (Tổng tiền 0 đ — không tạo Hóa đơn điện tử & Đơn thuốc quốc gia)${queueSuffix}.`
      )
      return
    }

    // Auto-create (or sync existing 'Chờ xuất') e-Invoice for this medical_record
    let invoiceCreated = false
    let skippedZeroInvoice = false
    try {
      const { data: existingInv } = await supabase
        .from('invoices')
        .select('id, status')
        .eq('medical_record_id', activeRecord.id)
        .neq('status', 'Đã hủy')
        .maybeSingle()

      const invType: '2C' | '1C' = invoiceSettings?.invoice_type === '1C' ? '1C' : '2C'
      const defVat = invoiceSettings?.default_vat_rate || 'KCT'
      const invSeries =
        invoiceSettings?.invoice_series || (invType === '1C' ? '1C26TMQ' : '2C26TMQ')
      const invPaymentMethod =
        paymentMethodDraft === 'Chuyển khoản' ? 'Chuyển khoản' : 'Tiền mặt'

      const rawLines: {
        item_code: string | null
        item_name: string
        unit: string
        quantity: number
        unit_price: number
        vat_rate: string
      }[] = []

      if (Number(activeRecord.consultation_fee) > 0) {
        rawLines.push({
          item_code: 'K0003',
          item_name: 'Khám bệnh Y học cổ truyền',
          unit: 'Lần',
          quantity: 1,
          unit_price: Number(activeRecord.consultation_fee),
          vat_rate: 'KCT',
        })
      }

      for (const tr of activeRecord.record_treatments ?? []) {
        rawLines.push({
          item_code: null,
          item_name: tr.treatment_name,
          unit: 'Lần',
          quantity: Math.max(1, Number(tr.sessions) || 1),
          unit_price: Math.max(0, Number(tr.unit_price) || 0),
          vat_rate: 'KCT',
        })
      }

      const herbItems = activeRecord.prescription_items ?? []
      if (herbItems.length > 0 && Number(activeRecord.dosage_days) > 0) {
        const perDayTotal = Math.round(
          herbItems.reduce(
            (sum, h) => sum + Number(h.dosage_grams || 0) * Number(h.unit_price || 0),
            0
          )
        )
        const formulaLabel = activeRecord.formula_name?.trim()
          ? `Thuốc thang Đông y (${activeRecord.formula_name.trim()})`
          : 'Thuốc thang Đông y theo đơn'
        rawLines.push({
          item_code: 'THUOC-THANG',
          item_name: formulaLabel,
          unit: 'Thang',
          quantity: Number(activeRecord.dosage_days),
          unit_price: perDayTotal,
          vat_rate: defVat,
        })
      }

      for (const pill of activeRecord.pill_prescription_items ?? []) {
        const parsedQty = parseFloat(pill.quantity)
        const qty = Number.isFinite(parsedQty) && parsedQty > 0 ? parsedQty : 1
        const unitMatch = pill.quantity.replace(/^[0-9.,\s]+/, '').trim()
        rawLines.push({
          item_code: null,
          item_name: pill.medicine_name,
          unit: unitMatch || 'Hộp',
          quantity: qty,
          unit_price: Math.max(0, Number(pill.unit_price) || 0),
          vat_rate: defVat,
        })
      }

      if (rawLines.length === 0) {
        rawLines.push({
          item_code: null,
          item_name: 'Dịch vụ khám chữa bệnh YHCT',
          unit: 'Lần',
          quantity: 1,
          unit_price: Math.max(0, Number(activeRecord.total_amount) || 0),
          vat_rate: 'KCT',
        })
      }

      const computedItems = rawLines.map((l, idx) => {
        const calc = calculateInvoiceLine(l.quantity, l.unit_price, l.vat_rate, invType)
        return {
          line_no: idx + 1,
          item_code: l.item_code,
          item_name: l.item_name,
          unit: l.unit,
          quantity: l.quantity,
          unit_price: l.unit_price,
          vat_rate: invType === '1C' ? l.vat_rate : 'KCT',
          amount_before_tax: calc.amountBeforeTax,
          vat_amount: calc.vatAmount,
          line_total: calc.lineTotal,
        }
      })

      const subtotal = computedItems.reduce((s, l) => s + l.amount_before_tax, 0)
      const vatAmount = computedItems.reduce((s, l) => s + l.vat_amount, 0)
      const totalAmount = computedItems.reduce((s, l) => s + l.line_total, 0)

      if (totalAmount <= 0) {
        skippedZeroInvoice = true
      } else {
        const buyerPat = selectedPatient ?? activeRecord.patients
        const buyerName = (buyerPat?.full_name || 'KHÁCH LẺ').trim().toUpperCase()
        const buyerCompany = buyerPat?.company_name?.trim() || null
        const buyerTaxCode = buyerPat?.tax_code?.trim() || null
        const buyerCccd = selectedPatient?.cccd?.trim() || null
        const buyerAddress =
          buyerPat?.company_address?.trim() || buyerPat?.address?.trim() || null
        const buyerPhone = buyerPat?.phone?.trim() || null
        const diagText = draftPayload.tcm_diagnosis

        if (!existingInv) {
          const tempInvoiceNumber = `CX-${activeRecord.id}-${Date.now().toString().slice(-4)}`
          const { data: insertedInv, error: invErr } = await supabase
            .from('invoices')
            .insert({
              user_id: user.id,
              patient_id: activeRecord.patient_id,
              medical_record_id: activeRecord.id,
              invoice_type: invType,
              invoice_series: invSeries,
              invoice_number: tempInvoiceNumber,
              status: 'Chờ xuất',
              lookup_code: generateLookupCode(),
              provider: invoiceSettings?.provider || 'internal',
              provider_sync_status: 'Nội bộ',
              seller_name:
                invoiceSettings?.seller_name ||
                clinic?.name ||
                'Phòng chẩn trị YHCT Minh Quân',
              seller_tax_code: invoiceSettings?.seller_tax_code || null,
              seller_address: invoiceSettings?.seller_address || clinic?.address || null,
              seller_phone: invoiceSettings?.seller_phone || clinic?.phone || null,
              seller_bank_account: invoiceSettings?.bank_account || null,
              seller_bank_name: invoiceSettings?.bank_name || null,
              buyer_name: buyerName,
              buyer_company: buyerCompany,
              buyer_tax_code: buyerTaxCode,
              buyer_cccd: buyerCccd,
              buyer_address: buyerAddress,
              buyer_phone: buyerPhone,
              buyer_email: null,
              payment_method: invPaymentMethod,
              subtotal,
              vat_amount: vatAmount,
              total_amount: totalAmount,
              notes: diagText ? `Chẩn đoán: ${diagText}` : null,
            })
            .select('id')
            .single()
          if (invErr || !insertedInv) throw invErr

          const { error: itemsErr } = await supabase.from('invoice_items').insert(
            computedItems.map((item) => ({
              ...item,
              user_id: user.id,
              invoice_id: insertedInv.id,
            }))
          )
          if (itemsErr) throw itemsErr
          invoiceCreated = true
        } else if (existingInv.status === 'Chờ xuất') {
          await supabase
            .from('invoices')
            .update({
              status: 'Chờ xuất',
              payment_method: invPaymentMethod,
              subtotal,
              vat_amount: vatAmount,
              total_amount: totalAmount,
              notes: diagText ? `Chẩn đoán: ${diagText}` : null,
            })
            .eq('id', existingInv.id)
          await supabase.from('invoice_items').delete().eq('invoice_id', existingInv.id)
          await supabase.from('invoice_items').insert(
            computedItems.map((item) => ({
              ...item,
              user_id: user.id,
              invoice_id: existingInv.id,
            }))
          )
        }
      }
    } catch (invErr) {
      onNotify(
        `Đã thu phí, nhưng chưa tạo được HĐĐT chờ xuất: ${formatErrorMessage(invErr, 'Lỗi hệ thống')}`,
        'error'
      )
      setPaymentModalOpen(false)
      await loadData()
      return
    }

    // Auto-create / sync National e-Prescription ONLY after Thu phí AND when total medicine cost > 0
    let rxSyncStatus: 'created' | 'updated' | 'deleted' | 'skipped' = 'skipped'
    const rxDosageDays = Number(activeRecord.dosage_days) || 0
    const rxHerbTotal =
      rxHerbItems.length > 0 && rxDosageDays > 0
        ? rxDosageDays *
        Math.round(
          rxHerbItems.reduce(
            (sum, h) => sum + Number(h.dosage_grams || 0) * Number(h.unit_price || 0),
            0
          )
        )
        : 0
    const rxPillTotal = rxPillItems.reduce((sum, p) => {
      const parsedQty = parseFloat(p.quantity)
      const qty = Number.isFinite(parsedQty) && parsedQty > 0 ? parsedQty : 1
      return sum + qty * Math.max(0, Number(p.unit_price) || 0)
    }, 0)
    const medicineTotal = rxHerbTotal + rxPillTotal

    if ((rxHerbItems.length > 0 || rxPillItems.length > 0) && medicineTotal > 0) {
      const patForRx =
        selectedPatient ?? patients.find((p) => p.id === activeRecord.patient_id) ?? null
      if (patForRx) {
        try {
          const diagCodes = Array.from(
            new Set(
              draftDiagnoses.flatMap((d) => [d.icdCode, d.yhctCode]).filter(Boolean)
            )
          ).join('; ')
          const diagText = serializeDiagnosesToText(draftDiagnoses) || null
          const parsedWeight = parseFloat(draftVitals.weight)
          rxSyncStatus = await syncNationalPrescriptionForRecord({
            userId: user.id,
            medicalRecordId: activeRecord.id,
            patient: patForRx,
            clinic,
            doctorName: activeRecord.doctor_name || doctorDisplayName,
            weight: Number.isFinite(parsedWeight) && parsedWeight > 0 ? parsedWeight : null,
            diagnosisCode: diagCodes || null,
            diagnosisName: diagText,
            formulaName: activeRecord.formula_name || null,
            dosageDays: rxDosageDays,
            usageInstructions: activeRecord.usage_instructions || null,
            otherNotes: draftOtherOrders.trim() || null,
            prescribedAt: activeRecord.visit_date || new Date().toISOString(),
            herbItems: rxHerbItems.map((h) => ({
              herb_name: h.herb_name,
              dosage_grams: Number(h.dosage_grams) || 1,
              notes: h.notes,
            })),
            pillItems: rxPillItems.map((p) => ({
              medicine_name: p.medicine_name,
              quantity: p.quantity,
              usage_instructions: p.usage_instructions,
            })),
          })
        } catch (rxErr) {
          setPaymentModalOpen(false)
          await loadData()
          onNotify(
            `Đã thu phí & tạo HĐĐT, nhưng chưa tạo được Đơn thuốc quốc gia: ${formatErrorMessage(rxErr, 'Lỗi hệ thống')}`,
            'error'
          )
          return
        }
      }
    }

    setPaymentModalOpen(false)
    await loadData()
    const rxSuffix =
      rxSyncStatus === 'created'
        ? ' và tạo Đơn thuốc quốc gia (Chờ liên thông)'
        : rxSyncStatus === 'updated'
          ? ' và cập nhật Đơn thuốc quốc gia (Chờ liên thông)'
          : ''
    onNotify(
      skippedZeroInvoice
        ? `Đã xác nhận thu phí (Tổng tiền 0 đ — không tạo Hóa đơn điện tử & Đơn thuốc quốc gia)${queueSuffix}.`
        : invoiceCreated
          ? `Đã xác nhận thu phí, tạo Hóa đơn điện tử (Chờ xuất)${rxSuffix}${queueSuffix}!`
          : `Đã xác nhận thu phí, cập nhật Hóa đơn điện tử (Chờ xuất)${rxSuffix}${queueSuffix}!`
    )
  }

  const handleDeleteEpisode = async (rec: RecordWithRelations) => {
    if (!isManager) return
    if (invoicedRecordMap[rec.id]) {
      onNotify('Đợt điều trị đã xuất HĐĐT nên không thể xóa.', 'error')
      return
    }
    if (!window.confirm('Xác nhận xóa đợt điều trị này?')) return
    const { error } = await supabase.from('medical_records').delete().eq('id', rec.id)
    if (error) {
      onNotify(formatErrorMessage(error, 'Không thể xóa đợt điều trị.'), 'error')
    } else {
      onNotify('Đã xóa đợt điều trị và hoàn lại tồn kho (nếu có).')
      await Promise.all([loadData(), refreshHerbsStock()])
    }
  }

  const doctorDisplayName = profile?.full_name || user?.email?.split('@')[0] || 'Bác sĩ YHCT'

  const isDetailView = Boolean(selectedPatient && activeRecord)

  return (
    <div className="flex min-h-[calc(100vh-5.2rem)] flex-col">
      {/* =====================================================================
       * MAIN SCREEN: DS KHÁM (Full-width Patient Queue List)
       * ===================================================================== */}
      {!isDetailView ? (
        <section className="flex flex-1 flex-col overflow-hidden rounded-2xl border border-stone-200/90 bg-white shadow-xs">
          {/* Top Filter Toolbar */}
          <div className="flex flex-col gap-2.5 border-b border-stone-200/80 bg-stone-50/40 p-4 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex flex-1 flex-wrap items-center gap-2">
              {/* Search */}
              <div className="relative min-w-[220px] flex-1 sm:max-w-xs">
                <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-stone-400" />
                <input
                  type="text"
                  value={queueSearch}
                  onChange={(e) => setQueueSearch(e.target.value)}
                  placeholder="Tìm mã BN, tên bệnh nhân..."
                  className="w-full rounded-xl border border-stone-200 bg-white py-2 pr-8 pl-9 text-sm outline-none transition focus:border-teal-600 focus:ring-2 focus:ring-teal-600/15"
                />
                {queueSearch && (
                  <button
                    type="button"
                    onClick={() => setQueueSearch('')}
                    title="Xóa tìm kiếm"
                    className="absolute top-1/2 right-2 -translate-y-1/2 rounded-md p-1 text-stone-400 hover:bg-stone-100 hover:text-stone-700"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>

              {/* Date Range Picker (Từ ngày — Đến ngày) */}
              <div className="flex flex-wrap items-center gap-1.5">
                <div className="inline-flex items-center rounded-xl border border-stone-200 bg-white px-2.5 py-1.5 transition focus-within:border-teal-600 hover:border-teal-400">
                  <Calendar className="mr-1.5 h-4 w-4 shrink-0 text-teal-600" />
                  <input
                    type="date"
                    value={filterFromDate}
                    title="Từ ngày"
                    aria-label="Từ ngày"
                    onClick={(e) => {
                      if ('showPicker' in e.currentTarget) {
                        try {
                          e.currentTarget.showPicker()
                        } catch {
                          // fallback to native behavior
                        }
                      }
                    }}
                    onChange={(e) => {
                      const nextFrom = e.target.value
                      setFilterFromDate(nextFrom)
                      if (nextFrom && filterToDate && nextFrom > filterToDate) {
                        setFilterToDate(nextFrom)
                      }
                      e.currentTarget.blur()
                    }}
                    className="cursor-pointer bg-transparent text-sm font-semibold text-teal-800 outline-none"
                  />
                  <span className="mx-1.5 text-xs font-medium text-stone-400">→</span>
                  <input
                    type="date"
                    value={filterToDate}
                    min={filterFromDate || undefined}
                    title="Đến ngày"
                    aria-label="Đến ngày"
                    onClick={(e) => {
                      if ('showPicker' in e.currentTarget) {
                        try {
                          e.currentTarget.showPicker()
                        } catch {
                          // fallback to native behavior
                        }
                      }
                    }}
                    onChange={(e) => {
                      const nextTo = e.target.value
                      setFilterToDate(nextTo)
                      if (nextTo && filterFromDate && nextTo < filterFromDate) {
                        setFilterFromDate(nextTo)
                      }
                      e.currentTarget.blur()
                    }}
                    className="cursor-pointer bg-transparent text-sm font-semibold text-teal-800 outline-none"
                  />
                </div>
                {(() => {
                  const now = new Date()
                  const todayStr = toLocalDateInput(now)

                  const weekStart = new Date(now.getFullYear(), now.getMonth(), now.getDate())
                  const dayOfWeek = weekStart.getDay()
                  weekStart.setDate(weekStart.getDate() + (dayOfWeek === 0 ? -6 : 1 - dayOfWeek))
                  const weekEnd = new Date(weekStart)
                  weekEnd.setDate(weekStart.getDate() + 6)
                  const weekFromStr = toLocalDateInput(weekStart)
                  const weekToStr = toLocalDateInput(weekEnd)

                  const monthFromStr = toLocalDateInput(
                    new Date(now.getFullYear(), now.getMonth(), 1)
                  )
                  const monthToStr = toLocalDateInput(
                    new Date(now.getFullYear(), now.getMonth() + 1, 0)
                  )

                  const presets = [
                    { label: 'Hôm nay', from: todayStr, to: todayStr },
                    { label: 'Tuần', from: weekFromStr, to: weekToStr },
                    { label: 'Tháng', from: monthFromStr, to: monthToStr },
                    { label: 'Tất cả', from: '', to: '' },
                  ] as const

                  return (
                    <div className="inline-flex shrink-0 items-center rounded-xl border border-stone-200 bg-white p-0.5">
                      {presets.map((p) => {
                        const isActive = filterFromDate === p.from && filterToDate === p.to
                        return (
                          <button
                            key={p.label}
                            type="button"
                            onClick={() => {
                              setFilterFromDate(p.from)
                              setFilterToDate(p.to)
                            }}
                            className={`rounded-lg px-2.5 py-1.5 text-xs font-semibold transition ${isActive
                              ? 'bg-teal-600 text-white shadow-2xs'
                              : 'text-stone-600 hover:bg-stone-100 hover:text-stone-900'
                              }`}
                          >
                            {p.label}
                          </button>
                        )
                      })}
                    </div>
                  )
                })()}
              </div>
            </div>
          </div>

          {/* DS KHÁM Header & Status Filter Pills */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-100 px-4 py-2.5">
            <div className="flex items-center gap-2">
              <span className="text-xs font-bold uppercase tracking-wider text-teal-900">
                DS KHÁM
              </span>
              <span className="rounded-md bg-stone-100 px-2 py-0.5 text-xs font-semibold text-stone-700 ring-1 ring-stone-200/80">
                {selectedRoom}
              </span>
              <span className="rounded-md bg-teal-50 px-2 py-0.5 text-xs font-bold text-teal-700 ring-1 ring-teal-200/70">
                {queuePatients.length} BN
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <span className="mr-1 text-xs font-medium text-stone-500">Trạng thái:</span>
              {(
                [
                  'Chờ khám & Đang điều trị',
                  'Chờ khám',
                  'Đang điều trị',
                  'Hoàn tất',
                  'Tất cả',
                ] as const
              ).map((st) => {
                const active = statusFilter === st
                return (
                  <button
                    key={st}
                    type="button"
                    onClick={() => setStatusFilter(st)}
                    className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-semibold transition ${active
                      ? 'bg-teal-700 text-white shadow-2xs'
                      : 'border border-stone-200 bg-white text-stone-600 hover:bg-stone-50'
                      }`}
                  >
                    {st === 'Chờ khám & Đang điều trị' && (
                      <span className="inline-flex items-center gap-0.5">
                        <span className="h-2 w-2 rounded-full bg-amber-400" />
                        <span className="h-2 w-2 rounded-full bg-rose-500" />
                      </span>
                    )}
                    {st === 'Chờ khám' && <span className="h-2 w-2 rounded-full bg-amber-400" />}
                    {st === 'Đang điều trị' && <span className="h-2 w-2 rounded-full bg-rose-500" />}
                    {st === 'Hoàn tất' && <span className="h-2 w-2 rounded-full bg-emerald-500" />}
                    {st}
                  </button>
                )
              })}
            </div>
          </div>

          {/* Queue Content */}
          <div className="flex-1 overflow-y-auto">
            {loading ? (
              <div className="space-y-2.5 p-4">
                {[1, 2, 3, 4].map((i) => (
                  <div key={i} className="h-16 animate-pulse rounded-xl bg-stone-100" />
                ))}
              </div>
            ) : queuePatients.length === 0 ? (
              <div className="flex flex-col items-center justify-center px-6 py-20 text-center">
                <Stethoscope className="mb-3 h-11 w-11 text-stone-300" />
                <p className="text-sm font-bold text-stone-800">
                  Chưa có bệnh nhân nào đăng ký tại {selectedRoom}
                </p>
                <p className="mt-1 text-xs text-stone-500">
                  Chỉ hiển thị bệnh nhân đăng ký khám ở {selectedRoom}. Chọn khoảng thời gian hoặc
                  trạng thái khác để xem thêm.
                </p>
              </div>
            ) : (
              <>
                {/* Desktop Table */}
                <div className="hidden overflow-x-auto md:block">
                  <table className="w-full text-left text-sm">
                    <thead>
                      <tr className="border-b border-stone-200 bg-stone-50/70 text-xs font-semibold uppercase tracking-wide text-stone-500">
                        <th className="w-12 px-4 py-3 text-center">STT</th>
                        <th className="px-4 py-3">Mã BN</th>
                        <th className="px-4 py-3">Bệnh nhân</th>
                        <th className="px-4 py-3">Bác sĩ</th>
                        <th className="px-4 py-3">Ngày Nhận Bệnh</th>
                        <th className="px-4 py-3">Chẩn đoán</th>
                        <th className="px-4 py-3 text-center">Trạng thái</th>
                        <th className="w-10 px-4 py-3" />
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-stone-100">
                      {pagedQueuePatients.map((entry, idx) => {
                        const pat = entry.latestRecord.patients
                        const age = calculateAge(pat?.date_of_birth)
                        const badgeStyle =
                          entry.effectiveStatus === 'Hoàn tất'
                            ? 'bg-emerald-50 text-emerald-700 ring-emerald-200'
                            : entry.effectiveStatus === 'Chờ khám'
                              ? 'bg-amber-50 text-amber-700 ring-amber-200'
                              : 'bg-rose-50 text-rose-600 ring-rose-200'

                        return (
                          <tr
                            key={entry.dossierKey}
                            onClick={() => {
                              setSelectedDossierKey(entry.dossierKey)
                              setActiveRecordId(entry.latestRecord.id)
                              setWorkbenchTab('treatment_sheet')
                            }}
                            className="group cursor-pointer transition hover:bg-teal-50/45"
                          >
                            <td className="px-4 py-3.5 text-center text-xs font-semibold text-stone-400">
                              {queueStartIndex + idx + 1}
                            </td>
                            <td className="px-4 py-3.5 font-mono text-xs font-semibold text-emerald-800">
                              {pat?.patient_code || '—'}
                            </td>
                            <td className="px-4 py-3.5">
                              <p className="font-bold uppercase text-stone-900 group-hover:text-teal-900">
                                {pat?.full_name || 'Chưa rõ tên'}
                              </p>
                              <p className="mt-0.5 text-xs text-stone-500">
                                {pat?.gender || '—'} • {age || '—'}
                                {pat?.phone ? ` • ${pat.phone}` : ''}
                              </p>
                            </td>
                            <td className="px-4 py-3.5 text-xs font-medium text-blue-700">
                              {entry.latestRecord.doctor_name || doctorDisplayName}
                            </td>
                            <td className="px-4 py-3.5 text-xs text-stone-600">
                              <span className="inline-flex items-center gap-1">
                                {!invoicedRecordMap[entry.latestRecord.id] ? (
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation()
                                      openVisitTimeEditor(entry.latestRecord)
                                    }}
                                    title="Nhấp để chỉnh ngày nhận bệnh"
                                    aria-label="Chỉnh ngày nhận bệnh"
                                    className="-ml-1 inline-flex items-center justify-center rounded p-1 text-teal-600 transition hover:bg-teal-100 hover:text-teal-900"
                                  >
                                    <Calendar className="h-3.5 w-3.5 shrink-0" />
                                  </button>
                                ) : (
                                  <Calendar className="h-3.5 w-3.5 shrink-0 text-stone-400" />
                                )}
                                <span>{formatShortDateTime(entry.latestRecord.visit_date)}</span>
                              </span>
                            </td>
                            <td className="max-w-xs truncate px-4 py-3.5 text-xs text-stone-600">
                              {entry.latestRecord.tcm_diagnosis || (
                                <span className="italic text-stone-400">Chưa chẩn đoán</span>
                              )}
                            </td>
                            <td className="px-4 py-3.5 text-center">
                              <span
                                className={`inline-flex rounded-md px-2 py-0.5 text-[11px] font-bold uppercase ring-1 ${badgeStyle}`}
                              >
                                {entry.effectiveStatus}
                              </span>
                            </td>
                            <td className="px-4 py-3.5 text-right text-stone-400 group-hover:text-teal-700">
                              <ChevronRight className="h-4 w-4" />
                            </td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>

                {/* Mobile Cards */}
                <div className="space-y-2 p-3 md:hidden">
                  {pagedQueuePatients.map((entry) => {
                    const pat = entry.latestRecord.patients
                    const age = calculateAge(pat?.date_of_birth)
                    const badgeStyle =
                      entry.effectiveStatus === 'Hoàn tất'
                        ? 'bg-emerald-50 text-emerald-700 ring-emerald-200'
                        : entry.effectiveStatus === 'Chờ khám'
                          ? 'bg-amber-50 text-amber-700 ring-amber-200'
                          : 'bg-rose-50 text-rose-600 ring-rose-200'

                    return (
                      <div
                        key={entry.dossierKey}
                        role="button"
                        tabIndex={0}
                        onClick={() => {
                          setSelectedDossierKey(entry.dossierKey)
                          setActiveRecordId(entry.latestRecord.id)
                          setWorkbenchTab('treatment_sheet')
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault()
                            setSelectedDossierKey(entry.dossierKey)
                            setActiveRecordId(entry.latestRecord.id)
                            setWorkbenchTab('treatment_sheet')
                          }
                        }}
                        className="w-full cursor-pointer rounded-xl border border-stone-200/90 bg-white p-3.5 text-left transition hover:border-teal-400 hover:bg-teal-50/30"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="font-mono text-[11px] font-semibold text-emerald-800">
                              {pat?.patient_code || '—'}
                            </p>
                            <p className="mt-0.5 text-sm font-bold uppercase text-stone-900">
                              {pat?.full_name || 'Chưa rõ tên'}
                            </p>
                          </div>
                          <span
                            className={`shrink-0 rounded-md px-2 py-0.5 text-[10px] font-bold uppercase ring-1 ${badgeStyle}`}
                          >
                            {entry.effectiveStatus}
                          </span>
                        </div>
                        <p className="mt-1 text-xs text-stone-500">
                          {pat?.gender || '—'} • {age || '—'}
                          {pat?.phone ? ` • ${pat.phone}` : ''}
                        </p>
                        <p className="mt-1 text-xs font-medium text-blue-700">
                          BS: {entry.latestRecord.doctor_name || doctorDisplayName}
                        </p>
                        <div className="mt-1 flex items-center gap-1 text-xs text-stone-500">
                          {!invoicedRecordMap[entry.latestRecord.id] ? (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation()
                                openVisitTimeEditor(entry.latestRecord)
                              }}
                              title="Nhấp để chỉnh ngày nhận bệnh"
                              aria-label="Chỉnh ngày nhận bệnh"
                              className="-ml-1 inline-flex items-center justify-center rounded p-1 text-teal-600 transition hover:bg-teal-100 hover:text-teal-900"
                            >
                              <Calendar className="h-3.5 w-3.5 shrink-0" />
                            </button>
                          ) : (
                            <Calendar className="h-3.5 w-3.5 shrink-0 text-stone-400" />
                          )}
                          <span>Ngày nhận bệnh: {formatShortDateTime(entry.latestRecord.visit_date)}</span>
                        </div>
                      </div>
                    )
                  })}
                </div>

                <PaginationBar
                  page={queuePage}
                  totalPages={queueTotalPages}
                  totalItems={queuePatients.length}
                  pageSize={DEFAULT_PAGE_SIZE}
                  onPageChange={setQueuePage}
                  itemLabel="hồ sơ khám"
                />
              </>
            )}
          </div>

          {/* Status Legend Footer */}
          <div className="flex items-center justify-center gap-5 border-t border-stone-100 bg-stone-50/50 px-4 py-2.5 text-xs text-stone-500">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-full bg-amber-400" />
              Chờ khám
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-full bg-rose-500" />
              Đang điều trị
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-full bg-emerald-500" />
              Hoàn tất
            </span>
          </div>
        </section>
      ) : (
        /* ===================================================================
         * DETAIL SCREEN: Active Patient Clinical Workbench (Full-width)
         * =================================================================== */
        <section className="relative flex min-w-0 flex-1 flex-col overflow-hidden rounded-xl border border-stone-200/90 bg-white shadow-2xs">
          {selectedPatient && activeRecord && (
            <>
              {/* Top Patient Header Banner */}
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-200/80 bg-white px-4 py-2.5">
                <div className="flex min-w-0 items-center gap-3">
                  <button
                    type="button"
                    disabled={savingDraft}
                    onClick={() => void handleBackToQueue()}
                    title="Quay lại danh sách khám"
                    className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-stone-200 bg-stone-50 px-2.5 py-1.5 text-xs font-semibold text-stone-700 transition hover:border-teal-300 hover:bg-teal-50 hover:text-teal-800 disabled:opacity-60"
                  >
                    <ArrowLeft className="h-3.5 w-3.5" />
                    DS khám
                  </button>
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-teal-100 text-sm font-bold text-teal-800">
                    {selectedPatient.full_name.charAt(0).toUpperCase()}
                  </div>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="truncate text-sm font-bold uppercase text-stone-900 sm:text-base">
                        {selectedPatient.full_name}
                      </h2>
                      <span className="text-xs text-stone-500">
                        ({selectedPatient.gender} • {calculateAge(selectedPatient.date_of_birth)})
                      </span>
                      {isLocked && (
                        <span className="inline-flex items-center gap-1 rounded-md bg-amber-50 px-1.5 py-0.5 text-[10.5px] font-semibold text-amber-800 ring-1 ring-amber-200">
                          <Lock className="h-3 w-3" />
                          Đã xuất HĐ {activeRecordInvoicedNo}
                        </span>
                      )}
                    </div>
                    <p className="truncate text-[11.5px] text-stone-500">
                      Số vào viện:{' '}
                      <span className="font-mono font-semibold text-stone-700">
                        {formatVisitNumber(activeRecord.visit_date, activeRecord.id)}
                      </span>{' '}
                      • Mã BN:{' '}
                      <span className="font-mono font-semibold text-stone-700">
                        {selectedPatient.patient_code}
                      </span>{' '}
                      • Bác sĩ: <strong className="text-stone-700">{doctorDisplayName}</strong>
                    </p>
                  </div>
                </div>

                {/* Action Pills */}
                <div className="relative flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    disabled={activeRecord.payment_status === 'Đã thanh toán'}
                    title={
                      activeRecord.payment_status === 'Đã thanh toán'
                        ? 'Ngày khám này đã thu phí'
                        : 'Thu phí ngày khám đang chọn'
                    }
                    onClick={() => {
                      setPaymentMethodDraft(activeRecord.payment_method || 'Tiền mặt')
                      setPaymentModalOpen(true)
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white shadow-2xs transition hover:bg-emerald-700 disabled:cursor-not-allowed disabled:bg-stone-300 disabled:text-stone-500 disabled:shadow-none"
                  >
                    <Receipt className="h-3.5 w-3.5" />
                    {activeRecord.payment_status === 'Đã thanh toán' ? 'Đã thu phí' : 'Thu phí'}
                  </button>

                  {/* Print dropdown */}
                  <div className="relative">
                    <button
                      type="button"
                      onClick={() => setPrintMenuOpen((o) => !o)}
                      title="In phiếu chỉ định / Phiếu thanh toán"
                      className="flex h-7.5 w-7.5 items-center justify-center rounded-lg border border-indigo-200 bg-indigo-50 text-indigo-700 transition hover:bg-indigo-100"
                    >
                      <Printer className="h-3.5 w-3.5" />
                    </button>
                    {printMenuOpen && (
                      <div className="absolute top-9 right-0 z-40 w-56 rounded-xl border border-stone-200 bg-white p-1 shadow-lg">
                        <button
                          type="button"
                          onClick={() => {
                            setPrintMenuOpen(false)
                            setPrintJob({ record: activeRecord, type: 'indication' })
                          }}
                          className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-xs font-medium text-stone-700 hover:bg-emerald-50 hover:text-emerald-800"
                        >
                          <Printer className="h-3.5 w-3.5" />
                          In Phiếu chỉ định (A5)
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setPrintMenuOpen(false)
                            setPrintJob({
                              record: activeRecord,
                              type: 'prescription',
                              prescriptionCategory: 'decoction',
                            })
                          }}
                          className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-xs font-medium text-stone-700 hover:bg-blue-50 hover:text-blue-800"
                        >
                          <Pill className="h-3.5 w-3.5" />
                          In Đơn bài thuốc thang (A5)
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setPrintMenuOpen(false)
                            setPrintJob({
                              record: activeRecord,
                              type: 'prescription',
                              prescriptionCategory: 'single_herbs',
                            })
                          }}
                          className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-xs font-medium text-stone-700 hover:bg-emerald-50 hover:text-emerald-800"
                        >
                          <Pill className="h-3.5 w-3.5" />
                          In Đơn vị thuốc (A5)
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setPrintMenuOpen(false)
                            setPrintJob({
                              record: activeRecord,
                              type: 'prescription',
                              prescriptionCategory: 'pills',
                            })
                          }}
                          className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-xs font-medium text-stone-700 hover:bg-indigo-50 hover:text-indigo-800"
                        >
                          <Pill className="h-3.5 w-3.5" />
                          In Đơn thuốc thành phẩm (A5)
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setPrintMenuOpen(false)
                            setPrintJob({ record: activeRecord, type: 'payment' })
                          }}
                          className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-xs font-medium text-stone-700 hover:bg-amber-50 hover:text-amber-800"
                        >
                          <Receipt className="h-3.5 w-3.5" />
                          In Phiếu thanh toán (A5)
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setPrintMenuOpen(false)
                            setPrintJob({ record: activeRecord, type: 'treatment_sheet' })
                          }}
                          className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-xs font-medium text-stone-700 hover:bg-sky-50 hover:text-sky-800"
                        >
                          <FileText className="h-3.5 w-3.5" />
                          In Phiếu điều trị (A4)
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setPrintMenuOpen(false)
                            setWorkbenchTab('yhct_chart')
                          }}
                          className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-xs font-medium text-stone-700 hover:bg-sky-50 hover:text-sky-800"
                        >
                          <FileHeart className="h-3.5 w-3.5" />
                          Mở / In Bệnh án YHCT
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setPrintMenuOpen(false)
                            setWorkbenchTab('cost_statement')
                          }}
                          className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-xs font-medium text-stone-700 hover:bg-teal-50 hover:text-teal-800"
                        >
                          <Receipt className="h-3.5 w-3.5" />
                          Mở / In Bảng kê chi phí
                        </button>
                      </div>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={handleRequestFinishDossier}
                    title={
                      !isDossierFinished && unpaidNonZeroEpisodes.length > 0
                        ? `Còn ${unpaidNonZeroEpisodes.length} ngày khám chưa thanh toán`
                        : isDossierFinished
                          ? 'Mở lại hồ sơ đang điều trị'
                          : 'Kết thúc hồ sơ khám bệnh'
                    }
                    className={`inline-flex items-center gap-1 rounded-lg px-3 py-1.5 text-xs font-bold text-white shadow-2xs transition ${isDossierFinished
                      ? 'bg-emerald-700 hover:bg-emerald-800'
                      : 'bg-orange-500 hover:bg-orange-600'
                      }`}
                  >
                    {isDossierFinished ? 'Đã kết Hồ Sơ' : 'Kết Hồ Sơ'}
                  </button>
                </div>
              </div>

              {/* Sub-Tabs Bar: Phiếu điều trị | Bệnh án YHCT | Bảng kê chi phí */}
              <div className="flex items-center gap-1 overflow-x-auto border-b border-stone-200 bg-white px-4">
                {(
                  [
                    ['treatment_sheet', 'Phiếu điều trị'],
                    ['yhct_chart', 'Bệnh án YHCT'],
                    ['cost_statement', 'Bảng kê chi phí'],
                  ] as const
                ).map(([key, label]) => {
                  const active = workbenchTab === key
                  return (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setWorkbenchTab(key)}
                      className={`relative shrink-0 px-3.5 py-2.5 text-xs font-semibold transition ${active ? 'text-teal-700' : 'text-stone-500 hover:text-stone-900'
                        }`}
                    >
                      {label}
                      {active && (
                        <span className="absolute right-0 bottom-0 left-0 h-0.5 bg-teal-600" />
                      )}
                    </button>
                  )
                })}
              </div>

              {/* =================================================================
             * TAB 1: PHIẾU ĐIỀU TRỊ
             * ================================================================= */}
              {workbenchTab === 'treatment_sheet' && (
                <div className="flex min-h-0 flex-1 flex-col">
                  {/* Shared Top Bar: ICD — CHẨN ĐOÁN BỆNH */}
                  <div className="border-b border-stone-200/90 bg-white px-4 py-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase text-indigo-900">
                          <Stethoscope className="h-3.5 w-3.5 text-indigo-600" />
                          ICD — CHẨN ĐOÁN BỆNH
                        </span>

                        {canEditSharedDiagnoses && (
                          <>
                            <button
                              type="button"
                              onClick={() => setDiagPickerMode('primary')}
                              className="inline-flex items-center gap-1 rounded-full border border-rose-200 bg-rose-50 px-2.5 py-0.5 text-[11px] font-semibold text-rose-700 hover:bg-rose-100"
                            >
                              + Chính{' '}
                              <span className="rounded bg-white/80 px-1 font-mono text-[9.5px] text-rose-600">
                                Ctrl+1
                              </span>
                            </button>
                            <button
                              type="button"
                              onClick={() => setDiagPickerMode('secondary')}
                              className="inline-flex items-center gap-1 rounded-full border border-sky-200 bg-sky-50 px-2.5 py-0.5 text-[11px] font-semibold text-sky-700 hover:bg-sky-100"
                            >
                              + Phụ{' '}
                              <span className="rounded bg-white/80 px-1 font-mono text-[9.5px] text-sky-600">
                                Ctrl+Alt
                              </span>
                            </button>
                          </>
                        )}
                      </div>
                    </div>

                    {/* Selected Shared Diagnosis Rows */}
                    <div className="mt-2 space-y-1.5">
                      {draftDiagnoses.length === 0 ? (
                        <div className="rounded-lg border border-dashed border-stone-200 bg-stone-50/60 px-3 py-2 text-xs text-stone-400">
                          Chưa chọn chẩn đoán — bấm <strong>+ Chính (Ctrl+1)</strong> để chọn mã
                          ICD-10 TT 06/2026 &amp; YHCT.
                        </div>
                      ) : (
                        draftDiagnoses.map((d) => (
                          <div
                            key={d.id}
                            className={`flex flex-wrap items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-xs ${d.isPrimary
                              ? 'border-rose-200/80 bg-rose-50/35'
                              : 'border-sky-200/80 bg-sky-50/35'
                              }`}
                          >
                            <div className="flex flex-wrap items-center gap-2">
                              <span
                                className={`rounded px-1.5 py-0.5 text-[10px] font-bold uppercase ${d.isPrimary
                                  ? 'bg-rose-100 text-rose-700'
                                  : 'bg-sky-100 text-sky-700'
                                  }`}
                              >
                                {d.isPrimary ? 'CHÍNH' : 'PHỤ'}
                              </span>
                              {d.icdCode && (
                                <span className="rounded bg-rose-100/80 px-1.5 py-0.5 font-mono text-[11px] font-bold text-rose-800">
                                  {d.icdCode}
                                </span>
                              )}
                              <span className="font-semibold text-stone-900">{d.icdName}</span>
                            </div>

                            <div className="flex items-center gap-2">
                              {(d.yhctCode || d.yhctName) && (
                                <div className="flex items-center gap-1.5">
                                  <span className="rounded bg-teal-100 px-1.5 py-0.5 text-[10px] font-bold text-teal-800">
                                    YHCT
                                  </span>
                                  {d.yhctCode && (
                                    <span className="rounded bg-emerald-100 px-1.5 py-0.5 font-mono text-[11px] font-bold text-emerald-800">
                                      {d.yhctCode}
                                    </span>
                                  )}
                                  <span className="font-medium text-stone-800">{d.yhctName}</span>
                                </div>
                              )}
                              {canEditSharedDiagnoses && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    const next = draftDiagnoses.filter((x) => x.id !== d.id)
                                    void persistDiagnoses(next)
                                  }}
                                  className="rounded p-1 text-stone-400 hover:bg-rose-100 hover:text-rose-600"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              )}
                            </div>
                          </div>
                        ))
                      )}
                    </div>
                  </div>

                  {/* Per-Visit Area: Left NGÀY ĐIỀU TRỊ | Right DIỄN TIẾN + CHỈ ĐỊNH */}
                  <div className="flex min-h-0 flex-1 flex-col md:flex-row">
                    {/* Inner Left Column: NGÀY ĐIỀU TRỊ */}
                    <div className="flex w-full shrink-0 flex-col border-b border-stone-200 bg-stone-50/40 md:w-[196px] md:border-r md:border-b-0">
                      <div className="flex items-center justify-between border-b border-stone-200/80 px-3 py-2">
                        <span className="text-[11px] font-bold uppercase tracking-wide text-stone-700">
                          NGÀY ĐIỀU TRỊ
                        </span>
                        <button
                          type="button"
                          disabled={creatingVisit}
                          onClick={() =>
                            void createNextEpisodeInDossier(
                              selectedPatient.id,
                              resolveRoomName(activeRecord.room || selectedRoom, clinicRooms),
                              activeRecord.treatment_sheet_id ?? null,
                              patientEpisodes,
                              {
                                recordId: activeRecord.id,
                                progression: draftProgression,
                                otherOrders: draftOtherOrders,
                              }
                            )
                          }
                          title="Thêm ngày điều trị mới (tự động sao chép Diễn tiến bệnh & Y lệnh khác từ ngày trước)"
                          className="rounded-md p-1 text-teal-700 transition hover:bg-teal-100 disabled:opacity-50"
                        >
                          <Plus className="h-3.5 w-3.5" />
                        </button>
                      </div>

                      <div className="flex gap-1.5 overflow-x-auto p-2 md:flex-col md:overflow-x-visible md:overflow-y-auto">
                        {patientEpisodes.map((ep) => {
                          const active = ep.id === activeRecord.id
                          return (
                            <div
                              key={ep.id}
                              onClick={async () => {
                                if (ep.id === activeRecord.id) return
                                if (user && !isLocked) {
                                  await handleSaveEpisode(true)
                                }
                                setActiveRecordId(ep.id)
                              }}
                              className={`group relative min-w-[168px] cursor-pointer rounded-xl border p-2.5 transition md:min-w-0 ${active
                                ? 'border-teal-500 bg-teal-50/80 shadow-2xs'
                                : 'border-stone-200 bg-white hover:border-teal-300'
                                }`}
                            >
                              <div className="flex items-center justify-between gap-1">
                                {!invoicedRecordMap[ep.id] ? (
                                  <div className="flex items-center gap-1">
                                    <label
                                      onClick={(e) => {
                                        e.preventDefault()
                                        e.stopPropagation()
                                        const input = e.currentTarget.querySelector('input')
                                        if (input && 'showPicker' in input) {
                                          try {
                                            input.showPicker()
                                          } catch {
                                            input.focus()
                                          }
                                        }
                                      }}
                                      title="Nhấp để chọn ngày điều trị khác"
                                      className="relative -ml-1 inline-flex cursor-pointer items-center justify-center rounded p-1 text-teal-600 transition hover:bg-teal-100 hover:text-teal-900"
                                    >
                                      <Calendar className="h-3.5 w-3.5 shrink-0" />
                                      <input
                                        type="date"
                                        value={toLocalDateInput(new Date(ep.visit_date))}
                                        onChange={(e) => {
                                          e.stopPropagation()
                                          const nextVal = e.target.value
                                          e.currentTarget.blur()
                                          void handleUpdateEpisodeDate(ep.id, nextVal, ep.visit_date)
                                        }}
                                        className="pointer-events-none absolute inset-0 h-full w-full opacity-0"
                                        tabIndex={-1}
                                      />
                                    </label>
                                    <span className="whitespace-nowrap text-[11px] font-bold text-teal-900">
                                      {formatShortDateTime(ep.visit_date)}
                                    </span>
                                  </div>
                                ) : (
                                  <p className="text-[11px] font-bold text-teal-900">
                                    {formatShortDateTime(ep.visit_date)}
                                  </p>
                                )}
                                <span
                                  title={
                                    ep.payment_status === 'Đã thanh toán'
                                      ? 'Đã thanh toán'
                                      : 'Chưa thanh toán'
                                  }
                                  className={`h-2.5 w-2.5 shrink-0 rounded-full ${ep.payment_status === 'Đã thanh toán'
                                    ? 'bg-emerald-500'
                                    : 'bg-amber-400'
                                    }`}
                                />
                              </div>
                              <p className="mt-1 truncate text-[10px] text-stone-500">
                                BS: {doctorDisplayName}
                              </p>
                              {isManager && !invoicedRecordMap[ep.id] && patientEpisodes.length > 1 && (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation()
                                    void handleDeleteEpisode(ep)
                                  }}
                                  title="Xóa đợt này"
                                  className="absolute right-1.5 bottom-1.5 hidden rounded p-0.5 text-stone-400 hover:bg-rose-50 hover:text-rose-600 group-hover:block"
                                >
                                  <Trash2 className="h-3 w-3" />
                                </button>
                              )}
                            </div>
                          )
                        })}
                      </div>
                    </div>

                    {/* Inner Right Area: Split Diễn tiến / Chỉ định + Y lệnh khác */}
                    <div className="flex min-w-0 flex-1 flex-col gap-2.5 bg-stone-50/30 p-3">
                      {/* Main 2-Column Split: Left DIỄN TIẾN BỆNH | Right CHỈ ĐỊNH + Y LỆNH KHÁC */}
                      <div className="grid min-h-0 flex-1 grid-cols-1 gap-2.5 lg:grid-cols-12">
                        {/* Left: DIỄN TIẾN BỆNH */}
                        <div className="flex flex-col rounded-xl border border-stone-200/90 bg-white shadow-2xs lg:col-span-5">
                          <div className="flex items-center justify-between border-b border-stone-100 px-3 py-2">
                            <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase text-stone-800">
                              <FileText className="h-3.5 w-3.5 text-rose-500" />
                              DIỄN TIẾN BỆNH
                            </span>
                            <button
                              type="button"
                              onClick={() => setShowVitals((v) => !v)}
                              className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold transition ${showVitals
                                ? 'border-rose-300 bg-rose-100 text-rose-800'
                                : 'border-rose-200 bg-rose-50 text-rose-600 hover:bg-rose-100'
                                }`}
                            >
                              <HeartPulse className="h-3 w-3" />
                              Tờ sinh hiệu {showVitals ? '−' : '+'}
                            </button>
                          </div>

                          {/* Collapsible Vital Signs Bar */}
                          {showVitals && (
                            <div className="grid grid-cols-4 gap-1.5 border-b border-rose-100 bg-rose-50/35 p-2.5 text-[11px]">
                              {(
                                [
                                  ['pulse', 'Mạch (l/p)'],
                                  ['temperature', 'Nhiệt (°C)'],
                                  ['blood_pressure', 'HA (mmHg)'],
                                  ['respiratory_rate', 'Nhịp thở'],
                                  ['weight', 'Cân (kg)'],
                                  ['height', 'Cao (cm)'],
                                  ['bmi', 'BMI'],
                                ] as const
                              ).map(([key, label]) => (
                                <div key={key}>
                                  <label className="block text-[10px] text-stone-500">{label}</label>
                                  <input
                                    type="text"
                                    disabled={isLocked}
                                    value={draftVitals[key]}
                                    onChange={(e) => {
                                      const val = e.target.value
                                      setDraftVitals((prev) => {
                                        const next = { ...prev, [key]: val }
                                        const w = parseFloat(next.weight)
                                        const h = parseFloat(next.height)
                                        if (w > 0 && h > 50) {
                                          next.bmi = (w / ((h / 100) * (h / 100))).toFixed(1)
                                        }
                                        return next
                                      })
                                    }}
                                    className="w-full rounded border border-stone-200 bg-white px-1.5 py-0.5 text-xs outline-none focus:border-rose-400"
                                  />
                                </div>
                              ))}
                            </div>
                          )}

                          <div className="flex flex-1 flex-col p-3">
                            <textarea
                              disabled={isLocked}
                              value={draftProgression}
                              onChange={(e) => setDraftProgression(e.target.value)}
                              placeholder="Mô tả diễn tiến bệnh..."
                              className="min-h-[260px] w-full flex-1 resize-none border-0 bg-transparent text-xs leading-relaxed text-stone-800 outline-none placeholder:text-stone-400 disabled:text-stone-500"
                            />
                          </div>
                        </div>

                        {/* Right: CHỈ ĐỊNH (Upper) + Y LỆNH KHÁC (Lower) */}
                        <div className="flex flex-col gap-2.5 lg:col-span-7">
                          {/* Upper Card: CHỈ ĐỊNH */}
                          <div className="flex min-h-[280px] flex-1 flex-col rounded-xl border border-stone-200/90 bg-white shadow-2xs">
                            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-100 px-3 py-2">
                              <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase text-emerald-900">
                                <FileText className="h-3.5 w-3.5 text-emerald-600" />
                                CHỈ ĐỊNH
                              </span>
                              <div className="flex flex-wrap items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => setPrescriptionModalOpen(true)}
                                  className="inline-flex items-center gap-1 rounded-full bg-blue-600 px-3 py-1 text-[11px] font-semibold text-white shadow-2xs transition hover:bg-blue-700"
                                >
                                  <Pill className="h-3 w-3" />
                                  Kê đơn
                                  <span className="rounded bg-blue-500 px-1 font-mono text-[9.5px]">
                                    F5
                                  </span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setProcedureModalOpen(true)}
                                  className="inline-flex items-center gap-1 rounded-full bg-emerald-600 px-3 py-1 text-[11px] font-semibold text-white shadow-2xs transition hover:bg-emerald-700"
                                >
                                  <FileText className="h-3 w-3" />
                                  Chỉ định
                                  <span className="rounded bg-emerald-500 px-1 font-mono text-[9.5px]">
                                    F6
                                  </span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => void loadData()}
                                  className="inline-flex items-center gap-1 rounded-lg border border-stone-200 bg-white px-2 py-1 text-[11px] font-medium text-stone-600 hover:bg-stone-50"
                                >
                                  <RefreshCw className="h-3 w-3" />
                                  Tải lại
                                </button>
                              </div>
                            </div>

                            <div className="flex-1 space-y-3.5 overflow-y-auto p-3.5 text-xs">
                              {/* 1. Phương pháp điều trị không dùng thuốc (Thủ thuật) */}
                              <div>
                                <div className="flex items-center justify-between">
                                  <p className="flex items-center gap-1.5 font-bold text-teal-800">
                                    <span className="h-1.5 w-1.5 rounded-full bg-teal-600" />
                                    Phương pháp điều trị không dùng thuốc
                                  </p>
                                  {!isLocked && (
                                    <button
                                      type="button"
                                      onClick={() => setProcedureModalOpen(true)}
                                      className="text-[11px] font-semibold text-emerald-700 hover:underline"
                                    >
                                      + Chỉnh sửa
                                    </button>
                                  )}
                                </div>
                                {activeRecord.record_treatments.length === 0 ? (
                                  <p className="mt-1 pl-3.5 text-[11.5px] italic text-stone-400">
                                    Chưa có chỉ định thủ thuật — bấm nút Chỉ định (F6) để thêm.
                                  </p>
                                ) : (
                                  <ul className="mt-1.5 space-y-1.5 pl-3.5">
                                    {activeRecord.record_treatments.map((rt) => (
                                      <li key={rt.id} className="text-stone-800">
                                        <div>
                                          • <strong>{rt.treatment_name}</strong> ({rt.sessions} lần)
                                        </div>
                                        {rt.notes?.trim() ? (
                                          <p className="mt-0.5 whitespace-pre-line pl-3 text-[11.5px] italic text-stone-500">
                                            {rt.notes.trim()}
                                          </p>
                                        ) : null}
                                      </li>
                                    ))}
                                  </ul>
                                )}
                              </div>

                              {/* 2. Thuốc thang Đông y */}
                              {activeRecord.prescription_items.length > 0 && (
                                <div>
                                  <div className="flex items-center justify-between gap-2">
                                    <p className="flex items-center gap-1.5 font-bold text-blue-800">
                                      <span className="h-1.5 w-1.5 rounded-full bg-blue-600" />
                                      Thuốc thang Đông y ({activeRecord.dosage_days} thang
                                      {activeRecord.formula_name ? ` — ${activeRecord.formula_name}` : ''}
                                      )
                                    </p>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setPrintJob({
                                          record: activeRecord,
                                          type: 'prescription',
                                          prescriptionCategory: 'decoction',
                                        })
                                      }
                                      title="In Đơn bài thuốc thang (A5)"
                                      className="inline-flex shrink-0 items-center gap-1 rounded-md border border-blue-200 bg-blue-50/70 px-2 py-0.5 text-[10.5px] font-semibold text-blue-700 hover:bg-blue-100"
                                    >
                                      <Printer className="h-3 w-3" />
                                      In đơn
                                    </button>
                                  </div>
                                  <p className="mt-1 pl-3.5 leading-relaxed text-stone-700">
                                    {activeRecord.prescription_items
                                      .map(
                                        (h) =>
                                          `${h.herb_name} ${h.dosage_grams}g${h.notes ? ` (${h.notes})` : ''}`
                                      )
                                      .join('; ')}
                                  </p>
                                  {activeRecord.usage_instructions && (
                                    <p className="mt-0.5 pl-3.5 italic text-stone-500">
                                      Cách dùng: {activeRecord.usage_instructions}
                                    </p>
                                  )}
                                </div>
                              )}

                              {/* 3. Vị thuốc riêng lẻ */}
                              {activeRecord.pill_prescription_items.some(
                                (p) => p.item_type === 'vi_thuoc'
                              ) && (
                                  <div>
                                    <div className="flex items-center justify-between gap-2">
                                      <p className="flex items-center gap-1.5 font-bold text-emerald-800">
                                        <span className="h-1.5 w-1.5 rounded-full bg-emerald-600" />
                                        Vị thuốc
                                      </p>
                                      <button
                                        type="button"
                                        onClick={() =>
                                          setPrintJob({
                                            record: activeRecord,
                                            type: 'prescription',
                                            prescriptionCategory: 'single_herbs',
                                          })
                                        }
                                        title="In Đơn vị thuốc (A5)"
                                        className="inline-flex shrink-0 items-center gap-1 rounded-md border border-emerald-200 bg-emerald-50/70 px-2 py-0.5 text-[10.5px] font-semibold text-emerald-800 hover:bg-emerald-100"
                                      >
                                        <Printer className="h-3 w-3" />
                                        In đơn
                                      </button>
                                    </div>
                                    <ul className="mt-1 space-y-1 pl-3.5">
                                      {activeRecord.pill_prescription_items
                                        .filter((p) => p.item_type === 'vi_thuoc')
                                        .map((p) => (
                                          <li key={p.id} className="text-stone-800">
                                            • <strong>{p.medicine_name}</strong> — {p.quantity}
                                            {p.usage_instructions ? ` — ${p.usage_instructions}` : ''}
                                          </li>
                                        ))}
                                    </ul>
                                  </div>
                                )}

                              {/* 4. Thuốc thành phẩm */}
                              {activeRecord.pill_prescription_items.some(
                                (p) => p.item_type !== 'vi_thuoc'
                              ) && (
                                  <div>
                                    <div className="flex items-center justify-between gap-2">
                                      <p className="flex items-center gap-1.5 font-bold text-indigo-800">
                                        <span className="h-1.5 w-1.5 rounded-full bg-indigo-600" />
                                        Thuốc thành phẩm
                                      </p>
                                      <button
                                        type="button"
                                        onClick={() =>
                                          setPrintJob({
                                            record: activeRecord,
                                            type: 'prescription',
                                            prescriptionCategory: 'pills',
                                          })
                                        }
                                        title="In Đơn thuốc thành phẩm (A5)"
                                        className="inline-flex shrink-0 items-center gap-1 rounded-md border border-indigo-200 bg-indigo-50/70 px-2 py-0.5 text-[10.5px] font-semibold text-indigo-700 hover:bg-indigo-100"
                                      >
                                        <Printer className="h-3 w-3" />
                                        In đơn
                                      </button>
                                    </div>
                                    <ul className="mt-1 space-y-1 pl-3.5">
                                      {activeRecord.pill_prescription_items
                                        .filter((p) => p.item_type !== 'vi_thuoc')
                                        .map((p) => (
                                          <li key={p.id} className="text-stone-800">
                                            • <strong>{p.medicine_name}</strong> — {p.quantity}
                                            {p.usage_instructions ? ` — ${p.usage_instructions}` : ''}
                                          </li>
                                        ))}
                                    </ul>
                                  </div>
                                )}

                              {/* 5. Vật tư y tế nội bộ */}
                              {activeRecord.record_medical_supplies.length > 0 && (
                                <div>
                                  <p className="flex items-center gap-1.5 font-bold text-stone-600">
                                    <span className="h-1.5 w-1.5 rounded-full bg-stone-400" />
                                    Vật tư y tế nội bộ
                                  </p>
                                  <ul className="mt-1 space-y-0.5 pl-3.5 text-stone-600">
                                    {activeRecord.record_medical_supplies.map((s) => (
                                      <li key={s.id}>
                                        • {s.supply_name}: {s.quantity} {s.unit}
                                      </li>
                                    ))}
                                  </ul>
                                </div>
                              )}

                              {/* 6. Y lệnh khác */}
                              {draftOtherOrders.trim() && (
                                <div>
                                  <p className="flex items-center gap-1.5 font-bold text-amber-800">
                                    <span className="h-1.5 w-1.5 rounded-full bg-amber-600" />
                                    Y lệnh khác
                                  </p>
                                  <p className="mt-1 whitespace-pre-line pl-3.5 leading-relaxed text-stone-700">
                                    {draftOtherOrders.trim()}
                                  </p>
                                </div>
                              )}
                            </div>

                            {/* Total & Payment Footer inside Chỉ định */}
                            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-stone-100 bg-stone-50/50 px-3.5 py-2 text-xs">
                              <div className="flex flex-wrap items-center gap-3 text-stone-600">
                                {(patientEpisodes[0]?.id === activeRecord.id ||
                                  Number(activeRecord.consultation_fee) > 0) && (
                                    <span>
                                      Phí khám:{' '}
                                      <strong className="text-stone-800">
                                        {formatCurrency(activeRecord.consultation_fee)}
                                      </strong>
                                    </span>
                                  )}
                                <span>
                                  Tổng tiền:{' '}
                                  <strong className="text-emerald-800">
                                    {formatCurrency(activeRecord.total_amount)}
                                  </strong>
                                </span>
                                <span
                                  className={`rounded-full px-2 py-0.5 text-[10.5px] font-semibold ${activeRecord.payment_status === 'Đã thanh toán'
                                    ? 'bg-emerald-100 text-emerald-800'
                                    : 'bg-amber-100 text-amber-800'
                                    }`}
                                >
                                  {activeRecord.payment_status}
                                </span>
                              </div>
                            </div>
                          </div>

                          {/* Lower Card: Y LỆNH KHÁC */}
                          <div className="rounded-xl border border-stone-200/90 bg-white shadow-2xs">
                            <div className="border-b border-stone-100 px-3 py-1.5">
                              <span className="text-xs font-bold uppercase text-stone-700">
                                Y LỆNH KHÁC
                              </span>
                            </div>
                            <div className="p-2.5">
                              <textarea
                                rows={3}
                                disabled={isLocked}
                                value={draftOtherOrders}
                                onChange={(e) => setDraftOtherOrders(e.target.value)}
                                placeholder="Nhập thông tin xử trí điều trị..."
                                className="w-full resize-none border-0 bg-transparent text-xs leading-relaxed text-stone-800 outline-none placeholder:text-stone-400 disabled:text-stone-500"
                              />
                            </div>
                          </div>
                        </div>
                      </div>

                      {/* Bottom-Right Action Strip */}
                      <div className="flex items-center justify-end gap-2 pt-0.5">
                        <button
                          type="button"
                          disabled={savingDraft || isLocked}
                          onClick={() => void handleSaveEpisode(false)}
                          title="Lưu đợt điều trị"
                          className="inline-flex items-center gap-1.5 rounded-full bg-emerald-600 px-4 py-2 text-xs font-semibold text-white shadow-md transition hover:bg-emerald-700 disabled:opacity-50"
                        >
                          <Save className="h-4 w-4" />
                          {savingDraft ? 'Đang lưu...' : 'Lưu'}
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* =================================================================
             * TAB 2: BỆNH ÁN YHCT (MS: 19/BV-01) — Inline Form
             * ================================================================= */}
              {workbenchTab === 'yhct_chart' && (
                <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
                  {patientCharts.length > 0 && (
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-200 bg-stone-50/70 px-4 py-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-[11px] font-semibold text-stone-500">
                          Hồ sơ bệnh án ({patientCharts.length}):
                        </span>
                        {patientCharts.map((ch) => {
                          const isCurrent = activePatientChart?.id === ch.id
                          return (
                            <button
                              key={ch.id}
                              type="button"
                              onClick={() => setSelectedChartMode(ch.id)}
                              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-semibold transition ${isCurrent
                                ? 'border-emerald-300 bg-emerald-50 text-emerald-800 shadow-2xs'
                                : 'border-stone-200 bg-white text-stone-600 hover:border-emerald-200 hover:text-stone-900'
                                }`}
                            >
                              <span className="font-mono">{ch.chart_number}</span>
                              <span className="text-[10.5px] font-normal text-stone-400">
                                {formatDateTime(ch.admission_date).split(' ')[0]}
                              </span>
                            </button>
                          )
                        })}
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedChartMode('new')
                          setNewChartNonce((n) => n + 1)
                        }}
                        className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-semibold transition ${selectedChartMode === 'new'
                          ? 'bg-emerald-700 text-white shadow-2xs'
                          : 'border border-emerald-200 bg-white text-emerald-700 hover:bg-emerald-50'
                          }`}
                      >
                        <Plus className="h-3.5 w-3.5" />
                        Lập bệnh án mới
                      </button>
                    </div>
                  )}

                  {loadingCharts ? (
                    <div className="flex flex-1 items-center justify-center py-12 text-xs text-stone-500">
                      Đang tải bệnh án YHCT...
                    </div>
                  ) : (
                    <Suspense
                      fallback={
                        <div className="flex flex-1 items-center justify-center py-12 text-xs text-stone-500">
                          Đang tải biểu mẫu bệnh án...
                        </div>
                      }
                    >
                      <OutpatientChartModal
                        inline
                        resetKey={newChartNonce}
                        patient={selectedPatient}
                        chart={activePatientChart}
                        patientRecords={patientEpisodes}
                        onSaved={(savedChart) => {
                          if (savedChart) {
                            setSelectedChartMode(savedChart.id)
                            setPatientCharts((prev) => {
                              const exists = prev.some((c) => c.id === savedChart.id)
                              if (exists) {
                                return prev.map((c) => (c.id === savedChart.id ? savedChart : c))
                              }
                              return [savedChart, ...prev]
                            })
                          } else {
                            void loadPatientCharts(selectedPatient.id)
                          }
                        }}
                        onNotify={onNotify}
                      />
                    </Suspense>
                  )}
                </div>
              )}

              {/* =================================================================
             * TAB 3: BẢNG KÊ CHI PHÍ (Mẫu số: 01/KBCB)
             * ================================================================= */}
              {workbenchTab === 'cost_statement' && (
                <Suspense
                  fallback={
                    <div className="flex flex-1 items-center justify-center py-12 text-xs text-stone-500">
                      Đang tải Bảng kê chi phí...
                    </div>
                  }
                >
                  <CostStatementTab
                    patient={selectedPatient}
                    episodes={patientEpisodes}
                    diagnoses={draftDiagnoses}
                    latestChart={activePatientChart}
                    clinic={clinic}
                    profile={profile}
                    visitNumber={formatVisitNumber(
                      (patientEpisodes[0] ?? activeRecord).visit_date,
                      (patientEpisodes[0] ?? activeRecord).id
                    )}
                  />
                </Suspense>
              )}
            </>
          )}
        </section>
      )}

      {/* =====================================================================
       * MODALS & PRINT PORTALS
       * ===================================================================== */}
      <IcdDiagnosisPickerModal
        open={diagPickerMode !== null}
        mode={diagPickerMode ?? 'primary'}
        existingCodes={draftDiagnoses
          .filter((d) => (diagPickerMode === 'primary' ? d.isPrimary : !d.isPrimary) && d.icdCode)
          .map((d) => d.icdCode)}
        onClose={() => setDiagPickerMode(null)}
        onConfirm={(entries) => {
          const addingPrimary = entries[0]?.isPrimary ?? false
          const existingGroupCodes = new Set(
            draftDiagnoses
              .filter((x) => (addingPrimary ? x.isPrimary : !x.isPrimary) && x.icdCode)
              .map((x) => x.icdCode.toUpperCase())
          )
          const uniqueNew = entries.filter(
            (e) => !e.icdCode || !existingGroupCodes.has(e.icdCode.toUpperCase())
          )
          const next = addingPrimary
            ? [...draftDiagnoses.filter((x) => x.isPrimary), ...uniqueNew, ...draftDiagnoses.filter((x) => !x.isPrimary)]
            : [...draftDiagnoses, ...uniqueNew]
          void persistDiagnoses(next)
        }}
      />

      {activeRecord && (
        <>
          <ProcedureOrderModal
            open={procedureModalOpen}
            treatments={treatments}
            rows={activeRecord.record_treatments.map((rt) => ({
              treatment_id: rt.treatment_id ? String(rt.treatment_id) : '',
              treatment_name: rt.treatment_name,
              sessions: String(rt.sessions),
              unit_price: String(rt.unit_price),
              notes: rt.notes || '',
            }))}
            locked={isLocked}
            saving={savingDraft}
            onClose={() => setProcedureModalOpen(false)}
            onSave={handleSaveProcedures}
          />

          <PrescriptionOrderModal
            open={prescriptionModalOpen}
            herbs={herbs}
            finishedMedicines={finishedMedicines}
            initialFormulaName={activeRecord.formula_name || ''}
            initialDosageDays={String(activeRecord.dosage_days || 0)}
            initialUsageInstructions={activeRecord.usage_instructions || ''}
            initialHerbRows={activeRecord.prescription_items.map((h) => ({
              herb_id: h.herb_id ? String(h.herb_id) : '',
              herb_name: h.herb_name,
              dosage_grams: String(h.dosage_grams),
              unit_price: String(h.unit_price),
              notes: h.notes || '',
            }))}
            initialSingleHerbRows={activeRecord.pill_prescription_items
              .filter((p) => p.item_type === 'vi_thuoc')
              .map((p) => ({
                herb_id: p.herb_id ? String(p.herb_id) : '',
                medicine_name: p.medicine_name,
                quantity: String(parseFloat(p.quantity) || 1),
                unit: p.quantity.replace(/^[0-9.,\s]+/, '').trim() || 'g',
                unit_price: String(p.unit_price),
                usage_instructions: p.usage_instructions || '',
              }))}
            initialPillRows={activeRecord.pill_prescription_items
              .filter((p) => p.item_type !== 'vi_thuoc')
              .map((p) => ({
                herb_id: p.herb_id ? String(p.herb_id) : '',
                medicine_name: p.medicine_name,
                quantity: String(parseFloat(p.quantity) || 1),
                unit: p.quantity.replace(/^[0-9.,\s]+/, '').trim() || 'Hộp',
                unit_price: String(p.unit_price),
                usage_instructions: p.usage_instructions || '',
              }))}
            locked={isLocked}
            saving={savingDraft}
            onClose={() => setPrescriptionModalOpen(false)}
            onSave={handleSavePrescription}
          />

          {/* Thu phí Modal */}
          <Modal
            open={paymentModalOpen}
            onClose={() => setPaymentModalOpen(false)}
            title="Thu phí & Thanh toán"
            subtitle={`${(selectedPatient?.full_name || '').toUpperCase()} • ${activeRecord.payment_status}`}
            maxWidthClass="max-w-xl"
          >
            {(() => {
              const feeItems: Array<{
                category: string
                name: string
                unit: string
                qty: number
                unitPrice: number
                total: number
              }> = []

              const isFirstEpisode = patientEpisodes[0]?.id === activeRecord.id
              const consultFee = Math.max(0, Number(activeRecord.consultation_fee) || 0)
              if (isFirstEpisode || consultFee > 0) {
                feeItems.push({
                  category: 'Khám bệnh',
                  name: 'Khám Y học cổ truyền',
                  unit: 'Lần',
                  qty: 1,
                  unitPrice: consultFee,
                  total: consultFee,
                })
              }

              for (const rt of activeRecord.record_treatments) {
                const qty = Math.max(1, Number(rt.sessions) || 1)
                const unitPrice = Math.max(0, Number(rt.unit_price) || 0)
                feeItems.push({
                  category: 'Thủ thuật',
                  name: rt.treatment_name,
                  unit: 'Lần',
                  qty,
                  unitPrice,
                  total: Math.round(qty * unitPrice),
                })
              }

              const herbItems = activeRecord.prescription_items ?? []
              const dosageDays = Number(activeRecord.dosage_days) || 0
              if (herbItems.length > 0 && dosageDays > 0) {
                const perDayTotal = Math.round(
                  herbItems.reduce(
                    (sum, h) => sum + Number(h.dosage_grams || 0) * Number(h.unit_price || 0),
                    0
                  )
                )
                feeItems.push({
                  category: 'Thuốc thang',
                  name: activeRecord.formula_name?.trim()
                    ? `Thuốc thang (${activeRecord.formula_name.trim()})`
                    : 'Thuốc thang Đông y',
                  unit: 'Thang',
                  qty: dosageDays,
                  unitPrice: perDayTotal,
                  total: Math.round(dosageDays * perDayTotal),
                })
              }

              for (const p of activeRecord.pill_prescription_items ?? []) {
                const parsedQty = parseFloat(p.quantity)
                const qty = Number.isFinite(parsedQty) && parsedQty > 0 ? parsedQty : 1
                const unitText =
                  p.quantity.replace(/^[0-9.,\s]+/, '').trim() ||
                  (p.item_type === 'vi_thuoc' ? 'g' : 'Hộp')
                const unitPrice = Math.max(0, Number(p.unit_price) || 0)
                feeItems.push({
                  category: p.item_type === 'vi_thuoc' ? 'Vị thuốc' : 'Thuốc thành phẩm',
                  name: p.medicine_name,
                  unit: unitText,
                  qty,
                  unitPrice,
                  total: Math.round(qty * unitPrice),
                })
              }

              const itemsGrandTotal = feeItems.reduce((sum, item) => sum + item.total, 0)
              const displayTotal =
                Number(activeRecord.total_amount) > 0
                  ? Number(activeRecord.total_amount)
                  : itemsGrandTotal

              return (
                <div className="space-y-3 text-xs">
                  {/* Compact Fee Breakdown Table */}
                  <div className="max-h-64 overflow-auto rounded-xl border border-stone-200">
                    <table className="w-full border-collapse text-left">
                      <thead className="sticky top-0 bg-stone-50 text-[11px] font-semibold text-stone-500">
                        <tr className="border-b border-stone-200">
                          <th className="w-8 px-2 py-2 text-center">#</th>
                          <th className="px-2 py-2">Khoản thu</th>
                          <th className="w-20 px-2 py-2 text-right">SL</th>
                          <th className="w-24 px-2 py-2 text-right">Đơn giá</th>
                          <th className="w-26 px-2.5 py-2 text-right">Thành tiền</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-stone-100">
                        {feeItems.length === 0 ? (
                          <tr>
                            <td
                              colSpan={5}
                              className="px-3 py-5 text-center italic text-stone-400"
                            >
                              Chưa có khoản thu nào trong đợt điều trị này.
                            </td>
                          </tr>
                        ) : (
                          feeItems.map((item, idx) => (
                            <tr key={`${item.category}-${idx}`} className="hover:bg-stone-50/60">
                              <td className="px-2 py-1.5 text-center text-stone-400">{idx + 1}</td>
                              <td className="px-2 py-1.5 font-medium text-stone-900">
                                {item.name}
                              </td>
                              <td className="whitespace-nowrap px-2 py-1.5 text-right text-stone-600">
                                {item.qty} {item.unit}
                              </td>
                              <td className="whitespace-nowrap px-2 py-1.5 text-right text-stone-600">
                                {formatCurrency(item.unitPrice)}
                              </td>
                              <td className="whitespace-nowrap px-2.5 py-1.5 text-right font-semibold text-stone-900">
                                {formatCurrency(item.total)}
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                      <tfoot>
                        <tr className="border-t border-stone-200 bg-emerald-50/70">
                          <td
                            colSpan={4}
                            className="px-2.5 py-2.5 text-right font-bold text-stone-700"
                          >
                            Tổng cộng
                          </td>
                          <td className="whitespace-nowrap px-2.5 py-2.5 text-right text-sm font-extrabold text-emerald-800">
                            {formatCurrency(displayTotal)}
                          </td>
                        </tr>
                      </tfoot>
                    </table>
                  </div>

                  {displayTotal <= 0 && (
                    <p className="rounded-lg bg-amber-50 px-3 py-1.5 text-[11.5px] font-medium text-amber-800 ring-1 ring-amber-200/80">
                      Tổng tiền bằng 0 đ — xác nhận thanh toán sẽ không tạo Hóa đơn điện tử.
                    </p>
                  )}

                  {/* Compact Payment Method + Actions Bar */}
                  <div className="flex flex-wrap items-center justify-between gap-2.5 border-t border-stone-200 pt-3">
                    <div className="inline-flex rounded-xl border border-stone-200 bg-stone-50 p-0.5">
                      {PAYMENT_METHODS.map((pm) => {
                        const active = paymentMethodDraft === pm
                        return (
                          <button
                            key={pm}
                            type="button"
                            disabled={isLocked}
                            onClick={() => {
                              setPaymentMethodDraft(pm)
                              setRecords((prev) =>
                                prev.map((r) =>
                                  r.id === activeRecord.id ? { ...r, payment_method: pm } : r
                                )
                              )
                              void supabase
                                .from('medical_records')
                                .update({ payment_method: pm })
                                .eq('id', activeRecord.id)
                            }}
                            className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition disabled:opacity-60 ${active
                                ? 'bg-white text-emerald-800 shadow-2xs ring-1 ring-stone-200'
                                : 'text-stone-600 hover:text-stone-900'
                              }`}
                          >
                            {pm}
                          </button>
                        )
                      })}
                    </div>

                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setPaymentModalOpen(false)
                          setPrintJob({
                            record: { ...activeRecord, payment_method: paymentMethodDraft },
                            type: 'payment',
                          })
                        }}
                        className="inline-flex items-center gap-1 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-800 hover:bg-amber-100"
                      >
                        <Printer className="h-3.5 w-3.5" />
                        In phiếu TT
                      </button>

                      {activeRecord.payment_status !== 'Đã thanh toán' && !isLocked && (
                        <button
                          type="button"
                          onClick={() => void handleConfirmPayment()}
                          className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-700 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-800"
                        >
                          <CheckCircle2 className="h-4 w-4" />
                          Xác nhận thu tiền
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              )
            })()}
          </Modal>

          {/* Xác nhận Kết HS Modal */}
          <Modal
            open={finishConfirmOpen}
            onClose={() => {
              if (!finishingDossier) setFinishConfirmOpen(false)
            }}
            title={isDossierFinished ? 'Xác nhận mở lại hồ sơ' : 'Xác nhận kết thúc hồ sơ'}
            maxWidthClass="max-w-md"
          >
            <div className="space-y-4 text-sm">
              <div className="rounded-xl bg-stone-50 p-3.5 ring-1 ring-stone-200/80">
                <p className="text-xs text-stone-500">Bệnh nhân</p>
                <p className="mt-0.5 font-bold uppercase text-stone-900">
                  {selectedPatient?.full_name}
                </p>
                <p className="mt-1 text-xs text-stone-600">
                  Mã BN: <span className="font-mono font-semibold">{selectedPatient?.patient_code}</span>{' '}
                  • Tổng số ngày khám: <strong>{patientEpisodes.length}</strong>{' '}
                  {unpaidZeroEpisodes.length > 0 && !isDossierFinished
                    ? `(${unpaidZeroEpisodes.length} ngày 0 đ sẽ tự động chuyển Đã thanh toán)`
                    : '(đã thanh toán đầy đủ)'}
                </p>
              </div>

              <p className="text-xs leading-relaxed text-stone-700">
                {isDossierFinished
                  ? 'Bạn có chắc chắn muốn mở lại hồ sơ này sang trạng thái Đang điều trị không?'
                  : unpaidZeroEpisodes.length > 0
                    ? `Các ngày có phát sinh chi phí đã thanh toán đầy đủ. ${unpaidZeroEpisodes.length} ngày điều trị Tổng tiền 0 đ sẽ tự động chuyển sang Đã thanh toán khi kết thúc hồ sơ. Bạn có chắc chắn muốn Kết HS không?`
                    : 'Toàn bộ các ngày khám của bệnh nhân đã được thanh toán. Bạn có chắc chắn muốn kết thúc hồ sơ khám bệnh (chuyển sang Hoàn tất) không?'}
              </p>

              <div className="flex justify-end gap-2 border-t border-stone-200 pt-3">
                <button
                  type="button"
                  disabled={finishingDossier}
                  onClick={() => setFinishConfirmOpen(false)}
                  className="rounded-xl border border-stone-200 px-4 py-2 text-xs font-medium text-stone-700 hover:bg-stone-50 disabled:opacity-50"
                >
                  Hủy
                </button>
                <button
                  type="button"
                  disabled={finishingDossier}
                  onClick={() => void handleConfirmFinishDossier()}
                  className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold text-white disabled:opacity-60 ${isDossierFinished
                    ? 'bg-emerald-700 hover:bg-emerald-800'
                    : 'bg-orange-500 hover:bg-orange-600'
                    }`}
                >
                  <CheckCircle2 className="h-4 w-4" />
                  {finishingDossier
                    ? 'Đang xử lý...'
                    : isDossierFinished
                      ? 'Xác nhận mở lại'
                      : 'Xác nhận Kết HS'}
                </button>
              </div>
            </div>
          </Modal>
        </>
      )}

      {/* Chỉnh Ngày Nhận Bệnh Modal */}
      <Modal
        open={Boolean(editingVisitTime)}
        onClose={() => {
          if (!savingVisitTime) setEditingVisitTime(null)
        }}
        title="Chỉnh Ngày Nhận Bệnh"
        subtitle={editingVisitTime ? `Bệnh nhân: ${editingVisitTime.patientName}` : undefined}
        maxWidthClass="max-w-sm"
      >
        {editingVisitTime && (
          <div className="space-y-4">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-medium text-stone-700">Ngày nhận bệnh</label>
                <input
                  type="date"
                  value={editingVisitTime.date}
                  onClick={(e) => {
                    if ('showPicker' in e.currentTarget) {
                      try {
                        e.currentTarget.showPicker()
                      } catch {
                        // fallback
                      }
                    }
                  }}
                  onChange={(e) => {
                    const nextDate = e.target.value
                    setEditingVisitTime((prev) => (prev ? { ...prev, date: nextDate } : null))
                    e.currentTarget.blur()
                  }}
                  className="w-full cursor-pointer rounded-xl border border-stone-200 bg-white px-3 py-2 text-sm font-medium text-stone-900 outline-none focus:border-teal-600"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-stone-700">Giờ nhận bệnh</label>
                <input
                  type="time"
                  value={editingVisitTime.time}
                  onChange={(e) => {
                    const nextTime = e.target.value
                    setEditingVisitTime((prev) => (prev ? { ...prev, time: nextTime } : null))
                  }}
                  className="w-full cursor-pointer rounded-xl border border-stone-200 bg-white px-3 py-2 text-sm font-medium text-stone-900 outline-none focus:border-teal-600"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 border-t border-stone-200 pt-3">
              <button
                type="button"
                disabled={savingVisitTime}
                onClick={() => setEditingVisitTime(null)}
                className="rounded-xl border border-stone-200 px-4 py-2 text-xs font-medium text-stone-700 hover:bg-stone-50 disabled:opacity-50"
              >
                Hủy
              </button>
              <button
                type="button"
                disabled={savingVisitTime || !editingVisitTime.date || !editingVisitTime.time}
                onClick={() => void handleSaveVisitTime()}
                className="rounded-xl bg-emerald-700 px-5 py-2 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-60"
              >
                {savingVisitTime ? 'Đang lưu...' : 'Lưu'}
              </button>
            </div>
          </div>
        )}
      </Modal>

      {/* Print Portal (A5 Phiếu chỉ định / Phiếu thanh toán, A4 Phiếu điều trị) */}
      {printJob &&
        createPortal(
          <div
            className={`print-prescription-portal bg-white text-black ${printJob.type === 'treatment_sheet' ? 'print-a4-sheet' : 'print-a5-sheet'
              }`}
          >
            {printJob.type === 'treatment_sheet' && selectedPatient ? (
              (() => {
                const sheetEntries: TreatmentSheetEntry[] = patientEpisodes.map((ep) => {
                  const isCurrent = ep.id === activeRecord?.id
                  const progressionText = isCurrent
                    ? draftProgression.trim()
                    : (ep.symptoms || '').trim()
                  const vitals = isCurrent
                    ? draftVitals
                    : normalizeVitalSigns(ep.vital_signs)
                  const vitalParts = [
                    vitals.pulse ? `Mạch: ${vitals.pulse} l/p` : '',
                    vitals.temperature ? `Nhiệt độ: ${vitals.temperature}°C` : '',
                    vitals.blood_pressure ? `HA: ${vitals.blood_pressure} mmHg` : '',
                    vitals.respiratory_rate ? `Nhịp thở: ${vitals.respiratory_rate} l/p` : '',
                  ].filter(Boolean)
                  const fullProgression = [
                    progressionText,
                    vitalParts.length > 0 ? `Sinh hiệu: ${vitalParts.join(', ')}` : '',
                  ]
                    .filter(Boolean)
                    .join('\n')

                  const orderLines: string[] = []
                  if (ep.record_treatments.length > 0) {
                    for (const rt of ep.record_treatments) {
                      orderLines.push(`- ${rt.treatment_name} (${rt.sessions} lần)`)
                      if (rt.notes?.trim()) {
                        orderLines.push(`  ${rt.notes.trim()}`)
                      }
                    }
                  }
                  if (ep.prescription_items.length > 0) {
                    const herbsText = ep.prescription_items
                      .map(
                        (h) =>
                          `${h.herb_name} ${h.dosage_grams}g${h.notes ? ` (${h.notes})` : ''}`
                      )
                      .join(', ')
                    orderLines.push(
                      `- Thuốc thang${ep.formula_name ? ` (${ep.formula_name})` : ''} × ${ep.dosage_days} thang: ${herbsText}`
                    )
                    if (ep.usage_instructions) {
                      orderLines.push(`  Cách dùng: ${ep.usage_instructions}`)
                    }
                  }
                  if (ep.pill_prescription_items.length > 0) {
                    for (const p of ep.pill_prescription_items) {
                      orderLines.push(
                        `- ${p.medicine_name} — ${p.quantity}${p.usage_instructions ? ` (${p.usage_instructions})` : ''}`
                      )
                    }
                  }
                  const otherText = isCurrent
                    ? draftOtherOrders.trim()
                    : (ep.notes || '').trim()
                  if (otherText) {
                    orderLines.push(`- ${otherText}`)
                  }

                  const d = new Date(ep.visit_date)
                  const pad = (n: number) => String(n).padStart(2, '0')
                  const dateTimeLabel = Number.isNaN(d.getTime())
                    ? ''
                    : `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}\n${pad(d.getHours())}:${pad(d.getMinutes())}`

                  return {
                    id: String(ep.id),
                    date_time: dateTimeLabel,
                    progression: fullProgression,
                    orders: orderLines.join('\n'),
                  }
                })

                const firstEp = patientEpisodes[0] ?? printJob.record
                return (
                  <TreatmentSheetPrint
                    patient={selectedPatient}
                    clinic={clinic}
                    profile={profile}
                    chartNumber={
                      activePatientChart?.chart_number ||
                      formatVisitNumber(firstEp.visit_date, firstEp.id)
                    }
                    archiveNumber={activePatientChart?.archive_number || ''}
                    department={activePatientChart?.department || 'Y học cổ truyền'}
                    room={firstEp.room || 'Phòng khám YHCT 01'}
                    formData={createDefaultChartFormData(selectedPatient, doctorDisplayName)}
                    treatmentSheets={sheetEntries}
                    diagnosisOverride={serializeDiagnosesToText(draftDiagnoses)}
                  />
                )
              })()
            ) : printJob.type === 'indication' ? (
              <IndicationSlipPrint
                record={printJob.record}
                clinic={clinic}
                profile={profile}
              />
            ) : printJob.type === 'prescription' ? (
              <PrescriptionSlipPrint
                record={printJob.record}
                clinic={clinic}
                profile={profile}
                category={printJob.prescriptionCategory ?? 'pills'}
                chartNumber={activePatientChart?.chart_number || ''}
                diagnosisOverride={serializeDiagnosesToText(draftDiagnoses)}
              />
            ) : (
              <PaymentReceiptPrint
                record={printJob.record}
                clinic={clinic}
                profile={profile}
                isAdmissionDay={patientEpisodes[0]?.id === printJob.record.id}
                invoiceLookupCode={invoicedLookupMap[printJob.record.id] ?? null}
                bankAccount={clinicBankInfo.bankAccount}
                bankName={clinicBankInfo.bankName}
              />
            )}
          </div>,
          document.body
        )}
    </div>
  )
}

