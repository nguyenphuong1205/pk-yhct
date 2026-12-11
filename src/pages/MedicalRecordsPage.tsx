import { useCallback, useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  Bookmark,
  Building2,
  Calendar,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Copy,
  FileHeart,
  FileText,
  Filter,
  HeartPulse,
  History,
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
import { Modal } from '../components/Modal'
import { IndicationSlipPrint, PaymentReceiptPrint } from '../components/ClinicPrintForms'
import type { PrintableMedicalRecord } from '../components/ClinicPrintForms'
import { OutpatientChartModal } from '../components/OutpatientChartModal'
import {
  CLINIC_ROOMS,
  IcdDiagnosisPickerModal,
  PrescriptionOrderModal,
  ProcedureOrderModal,
  ReceivePatientModal,
  normalizeDiagnoses,
  normalizeVitalSigns,
  serializeDiagnosesToText,
} from '../components/ClinicWorkbenchModals'
import type {
  DiagnosisEntry,
  HerbOrderRow,
  PillOrderRow,
  SupplyOrderRow,
  TreatmentOrderRow,
  VitalSignsData,
} from '../components/ClinicWorkbenchModals'
import {
  PAYMENT_METHODS,
  calculateAge,
  compareVi,
  formatCurrency,
  formatDate,
  formatDateTime,
} from '../lib/format'
import type {
  ClinicalTemplate,
  Herb,
  Json,
  OutpatientMedicalChart,
  Patient,
  RecordMedicalSupply,
  Treatment,
} from '../types/database'

interface RecordWithRelations extends PrintableMedicalRecord {
  record_medical_supplies: RecordMedicalSupply[]
}

interface MedicalRecordsPageProps {
  prefillExam: { patientId: number; appointmentId?: number } | null
  onClearPrefill: () => void
  onIssueInvoice?: (medicalRecordId: number) => void
  onNotify: (message: string, type?: 'success' | 'error') => void
}

type WorkbenchTab = 'treatment_sheet' | 'yhct_chart' | 'disposition' | 'history'

const BUILTIN_TEMPLATES: {
  name: string
  icd_diagnoses: DiagnosisEntry[]
  progression: string
  other_orders: string
}[] = [
  {
    name: 'Đau vai gáy — Lạc chẩm (M54.2)',
    icd_diagnoses: [
      {
        id: 'tpl-1',
        isPrimary: true,
        icdCode: 'M54.2',
        icdName: 'Đau vai gáy',
        yhctCode: 'U62.311',
        yhctName: 'Lạc chẩm',
      },
    ],
    progression:
      'Đau mỏi vùng cổ vai gáy, hạn chế xoay cổ, đau tăng khi trời lạnh. Lưỡi hồng rêu trắng mỏng, mạch phù khẩn.',
    other_orders: 'Giữ ấm vùng cổ gáy, tránh nằm gối cao, tập vận động cổ nhẹ nhàng hằng ngày.',
  },
  {
    name: 'Đau thắt lưng — Yêu thống (M54.5)',
    icd_diagnoses: [
      {
        id: 'tpl-2',
        isPrimary: true,
        icdCode: 'M54.5',
        icdName: 'Đau thắt lưng',
        yhctCode: 'U62.392.5',
        yhctName: 'Yêu thống',
      },
    ],
    progression:
      'Đau âm ỉ vùng thắt lưng, cúi ngửa hạn chế, mỏi gối. Chất lưỡi nhợt rêu trắng, mạch trầm tế.',
    other_orders: 'Hạn chế mang vác nặng, chườm ấm vùng thắt lưng, tái khám đúng hẹn.',
  },
  {
    name: 'Mất ngủ — Thất miên (G47.0)',
    icd_diagnoses: [
      {
        id: 'tpl-3',
        isPrimary: true,
        icdCode: 'G47.0',
        icdName: 'Rối loạn vào giấc và/hoặc rối loạn duy trì giấc ngủ [chứng mất ngủ]',
        yhctCode: '',
        yhctName: 'Thất miên',
      },
    ],
    progression:
      'Khó vào giấc ngủ, ngủ hay tỉnh giấc, mơ nhiều, sáng dậy mệt mỏi. Lưỡi đỏ ít rêu, mạch tế sác.',
    other_orders: 'Ngâm chân nước ấm trước khi ngủ 20 phút, hạn chế trà/cà phê buổi tối.',
  },
]

function toLocalDateTimeInput(iso: string | null | undefined): string {
  if (!iso) return ''
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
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
  prefillExam,
  onClearPrefill,
  onIssueInvoice,
  onNotify,
}: MedicalRecordsPageProps) {
  const { user, profile, clinic, isManager } = useAuth()

  // Core loaded datasets
  const [records, setRecords] = useState<RecordWithRelations[]>([])
  const [patients, setPatients] = useState<Patient[]>([])
  const [herbs, setHerbs] = useState<Herb[]>([])
  const [finishedMedicines, setFinishedMedicines] = useState<Herb[]>([])
  const [medicalSupplies, setMedicalSupplies] = useState<Herb[]>([])
  const [treatments, setTreatments] = useState<Treatment[]>([])
  const [templates, setTemplates] = useState<ClinicalTemplate[]>([])
  const [patientCharts, setPatientCharts] = useState<OutpatientMedicalChart[]>([])
  const [invoicedRecordMap, setInvoicedRecordMap] = useState<Record<number, string>>({})
  const [invoicedLookupMap, setInvoicedLookupMap] = useState<Record<number, string>>({})
  const [clinicBankInfo, setClinicBankInfo] = useState<{
    bankAccount: string | null
    bankName: string | null
  }>({ bankAccount: null, bankName: null })
  const [loading, setLoading] = useState(true)

  // Left queue filters
  const [queueSearch, setQueueSearch] = useState('')
  const [selectedRoom, setSelectedRoom] = useState('Phòng khám YHCT 01')
  const [dateMode, setDateMode] = useState<'day' | 'month'>('month')
  const [cursorDate, setCursorDate] = useState(() => new Date())
  const [statusFilter, setStatusFilter] = useState<'Tất cả' | 'Chờ khám' | 'Đang khám' | 'Hoàn tất'>(
    'Tất cả'
  )
  const [statusMenuOpen, setStatusMenuOpen] = useState(false)

  // Active selection
  const [selectedPatientId, setSelectedPatientId] = useState<number | null>(null)
  const [activeRecordId, setActiveRecordId] = useState<number | null>(null)
  const [workbenchTab, setWorkbenchTab] = useState<WorkbenchTab>('treatment_sheet')

  // Editable draft for active ĐỢT ĐIỀU TRỊ
  const [draftVisitDate, setDraftVisitDate] = useState('')
  const [draftDiagnoses, setDraftDiagnoses] = useState<DiagnosisEntry[]>([])
  const [draftProgression, setDraftProgression] = useState('')
  const [draftTonguePulse, setDraftTonguePulse] = useState('')
  const [draftPrinciple, setDraftPrinciple] = useState('')
  const [draftOtherOrders, setDraftOtherOrders] = useState('')
  const [draftFollowUp, setDraftFollowUp] = useState('')
  const [draftVitals, setDraftVitals] = useState<VitalSignsData>(() => normalizeVitalSigns(null))
  const [showVitals, setShowVitals] = useState(false)
  const [savingDraft, setSavingDraft] = useState(false)

  // Modals
  const [receiveModalOpen, setReceiveModalOpen] = useState(false)
  const [creatingVisit, setCreatingVisit] = useState(false)
  const [diagPickerMode, setDiagPickerMode] = useState<'primary' | 'secondary' | null>(null)
  const [procedureModalOpen, setProcedureModalOpen] = useState(false)
  const [prescriptionModalOpen, setPrescriptionModalOpen] = useState(false)
  const [paymentModalOpen, setPaymentModalOpen] = useState(false)
  const [paymentMethodDraft, setPaymentMethodDraft] = useState('Tiền mặt')
  const [templateModalOpen, setTemplateModalOpen] = useState(false)
  const [saveTemplateOpen, setSaveTemplateOpen] = useState(false)
  const [newTemplateName, setNewTemplateName] = useState('')
  const [chartModalOpen, setChartModalOpen] = useState(false)
  const [editingChart, setEditingChart] = useState<OutpatientMedicalChart | null>(null)
  const [oldChartsModalOpen, setOldChartsModalOpen] = useState(false)
  const [printMenuOpen, setPrintMenuOpen] = useState(false)

  // Print portal
  const [printJob, setPrintJob] = useState<{
    record: RecordWithRelations
    type: 'indication' | 'payment'
  } | null>(null)

  const loadData = useCallback(async () => {
    setLoading(true)
    const [recRes, patRes, herbRes, treatRes, invRes, bankRes, tplRes] = await Promise.all([
      supabase
        .from('medical_records')
        .select(
          '*, patients(full_name, patient_code, phone, constitution, date_of_birth, gender, address, tax_code, company_name, company_address), prescription_items(*), pill_prescription_items(*), record_treatments(*), record_medical_supplies(*)'
        )
        .order('visit_date', { ascending: false }),
      supabase.from('patients').select('*').order('full_name', { ascending: true }),
      supabase.from('herbs').select('*').order('name', { ascending: true }),
      supabase.from('treatments').select('*').eq('is_active', true).order('name', { ascending: true }),
      supabase
        .from('invoices')
        .select('medical_record_id, invoice_number, lookup_code, status')
        .not('medical_record_id', 'is', null)
        .neq('status', 'Đã hủy'),
      supabase
        .from('clinic_invoice_settings')
        .select('bank_account, bank_name')
        .limit(1)
        .maybeSingle(),
      supabase.from('clinical_templates').select('*').order('created_at', { ascending: false }),
    ])

    if (recRes.error) {
      onNotify('Không thể tải danh sách khám bệnh.', 'error')
    } else {
      const list = (recRes.data as unknown as RecordWithRelations[]) ?? []
      setRecords(list)
    }

    setPatients([...(patRes.data ?? [])].sort((a, b) => compareVi(b.patient_code, a.patient_code)))
    const allInv = [...(herbRes.data ?? [])].sort((a, b) => compareVi(a.name, b.name))
    setHerbs(allInv.filter((h) => h.inventory_type === 'thuoc_thang'))
    setFinishedMedicines(allInv.filter((h) => h.inventory_type === 'thanh_pham'))
    setMedicalSupplies(allInv.filter((h) => h.inventory_type === 'vat_tu'))
    setTreatments([...(treatRes.data ?? [])].sort((a, b) => compareVi(a.name, b.name)))
    setTemplates(tplRes.data ?? [])

    const nextInvMap: Record<number, string> = {}
    const nextLookupMap: Record<number, string> = {}
    for (const inv of invRes.data ?? []) {
      if (inv.medical_record_id) {
        nextInvMap[inv.medical_record_id] = inv.invoice_number
        if (inv.lookup_code) nextLookupMap[inv.medical_record_id] = inv.lookup_code
      }
    }
    setInvoicedRecordMap(nextInvMap)
    setInvoicedLookupMap(nextLookupMap)
    setClinicBankInfo({
      bankAccount: bankRes.data?.bank_account ?? null,
      bankName: bankRes.data?.bank_name ?? null,
    })
    setLoading(false)
  }, [onNotify])

  useEffect(() => {
    void loadData()
  }, [loadData])

  // Load outpatient charts for selected patient
  const loadPatientCharts = useCallback(async (patientId: number) => {
    const { data } = await supabase
      .from('outpatient_medical_charts')
      .select('*')
      .eq('patient_id', patientId)
      .order('admission_date', { ascending: false })
    setPatientCharts(data ?? [])
  }, [])

  useEffect(() => {
    if (selectedPatientId !== null) {
      void loadPatientCharts(selectedPatientId)
    } else {
      setPatientCharts([])
    }
  }, [selectedPatientId, loadPatientCharts])

  // Handle prefillExam from Appointments/History ("Bắt đầu khám")
  const createVisitForPatient = useCallback(
    async (
      patientId: number,
      roomName = 'Phòng khám YHCT 01',
      examStatus: 'Chờ khám' | 'Đang khám' = 'Đang khám',
      appointmentId?: number
    ) => {
      if (!user) return
      setCreatingVisit(true)
      try {
        const { data, error } = await supabase
          .from('medical_records')
          .insert({
            user_id: user.id,
            patient_id: patientId,
            appointment_id: appointmentId ?? null,
            visit_date: new Date().toISOString(),
            room: roomName,
            exam_status: examStatus,
            consultation_fee: 0,
            total_amount: 0,
            dosage_days: 0,
            payment_method: 'Tiền mặt',
            payment_status: 'Chưa thanh toán',
          })
          .select('id')
          .single()
        if (error) throw error

        if (appointmentId) {
          await supabase
            .from('appointments')
            .update({ status: 'Đang khám' })
            .eq('id', appointmentId)
        }

        await loadData()
        setCursorDate(new Date())
        setSelectedPatientId(patientId)
        if (data?.id) setActiveRecordId(data.id)
        setWorkbenchTab('treatment_sheet')
        onNotify('Đã tạo đợt điều trị mới thành công.')
      } catch (err) {
        onNotify(formatErrorMessage(err, 'Không thể tạo đợt điều trị mới.'), 'error')
      } finally {
        setCreatingVisit(false)
      }
    },
    [user, loadData, onNotify]
  )

  useEffect(() => {
    if (prefillExam && user) {
      const { patientId, appointmentId } = prefillExam
      onClearPrefill()
      void createVisitForPatient(patientId, selectedRoom === 'Tất cả phòng' ? 'Phòng khám YHCT 01' : selectedRoom, 'Đang khám', appointmentId)
    }
  }, [prefillExam, user, onClearPrefill, createVisitForPatient, selectedRoom])

  // Print portal effect (A5 Phiếu chỉ định / Phiếu thanh toán)
  useEffect(() => {
    if (!printJob) return
    document.body.classList.add('printing-prescription')

    const pageStyle = document.createElement('style')
    pageStyle.id = 'dynamic-print-page-size'
    pageStyle.textContent = '@page { size: A5 portrait; margin: 0; }'
    document.head.appendChild(pageStyle)

    const cleanup = () => {
      document.body.classList.remove('printing-prescription')
      pageStyle.remove()
    }

    const handleAfterPrint = () => {
      cleanup()
      setPrintJob(null)
    }

    window.addEventListener('afterprint', handleAfterPrint)
    const timer = window.setTimeout(() => window.print(), 100)
    return () => {
      window.clearTimeout(timer)
      window.removeEventListener('afterprint', handleAfterPrint)
      cleanup()
    }
  }, [printJob])

  // Build Left Queue (`DS KHÁM`) grouped by patient for the selected day/month & room
  const queuePatients = useMemo(() => {
    const q = queueSearch.trim().toLowerCase()
    const targetYear = cursorDate.getFullYear()
    const targetMonth = cursorDate.getMonth()
    const targetDay = cursorDate.getDate()

    const byPatient = new Map<
      number,
      {
        patientId: number
        latestRecord: RecordWithRelations
        recordsCount: number
        effectiveStatus: 'Chờ khám' | 'Đang khám' | 'Hoàn tất'
      }
    >()

    for (const rec of records) {
      const d = new Date(rec.visit_date)
      if (d.getFullYear() !== targetYear || d.getMonth() !== targetMonth) continue
      if (dateMode === 'day' && d.getDate() !== targetDay) continue
      if (selectedRoom !== 'Tất cả phòng' && (rec.room || 'Phòng khám YHCT 01') !== selectedRoom) {
        continue
      }

      const patName = (rec.patients?.full_name || '').toLowerCase()
      const patCode = (rec.patients?.patient_code || '').toLowerCase()
      if (q && !patName.includes(q) && !patCode.includes(q)) continue

      const effStatus: 'Chờ khám' | 'Đang khám' | 'Hoàn tất' =
        rec.exam_status === 'Hoàn tất' || rec.payment_status === 'Đã thanh toán'
          ? 'Hoàn tất'
          : rec.exam_status === 'Chờ khám'
            ? 'Chờ khám'
            : 'Đang khám'

      const existing = byPatient.get(rec.patient_id)
      if (!existing) {
        byPatient.set(rec.patient_id, {
          patientId: rec.patient_id,
          latestRecord: rec,
          recordsCount: 1,
          effectiveStatus: effStatus,
        })
      } else {
        existing.recordsCount += 1
      }
    }

    const list = Array.from(byPatient.values())
    if (statusFilter !== 'Tất cả') {
      return list.filter((x) => x.effectiveStatus === statusFilter)
    }
    return list
  }, [records, queueSearch, cursorDate, dateMode, selectedRoom, statusFilter])

  // Auto-select first patient in queue if none selected
  useEffect(() => {
    if (queuePatients.length > 0) {
      if (
        selectedPatientId === null ||
        !patients.some((p) => p.id === selectedPatientId)
      ) {
        setSelectedPatientId(queuePatients[0].patientId)
      }
    }
  }, [queuePatients, selectedPatientId, patients])

  const selectedPatient = useMemo(
    () => patients.find((p) => p.id === selectedPatientId) ?? null,
    [patients, selectedPatientId]
  )

  // All episodes (ĐỢT ĐIỀU TRỊ) for selected patient, chronological ascending (ĐỢT 1, ĐỢT 2...)
  const patientEpisodes = useMemo(() => {
    if (selectedPatientId === null) return []
    return [...records]
      .filter((r) => r.patient_id === selectedPatientId)
      .sort((a, b) => new Date(a.visit_date).getTime() - new Date(b.visit_date).getTime())
  }, [records, selectedPatientId])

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

  const activeRecordInvoicedNo = activeRecord ? invoicedRecordMap[activeRecord.id] : undefined
  const isLocked = Boolean(activeRecordInvoicedNo)

  // Populate draft editor whenever activeRecord changes
  useEffect(() => {
    if (!activeRecord) {
      setDraftVisitDate('')
      setDraftDiagnoses([])
      setDraftProgression('')
      setDraftTonguePulse('')
      setDraftPrinciple('')
      setDraftOtherOrders('')
      setDraftFollowUp('')
      setDraftVitals(normalizeVitalSigns(null))
      return
    }
    setDraftVisitDate(toLocalDateTimeInput(activeRecord.visit_date))
    setDraftDiagnoses(normalizeDiagnoses(activeRecord.icd_diagnoses, activeRecord.tcm_diagnosis))
    setDraftProgression(activeRecord.symptoms || '')
    setDraftTonguePulse(activeRecord.tongue_pulse || '')
    setDraftPrinciple(activeRecord.treatment_principle || '')
    setDraftOtherOrders(activeRecord.notes || '')
    setDraftFollowUp(toLocalDateTimeInput(activeRecord.follow_up_at))
    const vit = normalizeVitalSigns(activeRecord.vital_signs)
    setDraftVitals(vit)
    setShowVitals(Object.values(vit).some((v) => v.trim().length > 0))
  }, [activeRecord])

  // Keyboard shortcuts: Ctrl+1 (Chẩn đoán chính), Ctrl+Alt+2 (Chẩn đoán phụ), F5 (Kê đơn), F6 (Chỉ định)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!activeRecord || isLocked) return
      if (e.ctrlKey && !e.altKey && e.key === '1') {
        e.preventDefault()
        setDiagPickerMode('primary')
      } else if (e.ctrlKey && e.altKey && (e.key === '2' || e.key.toLowerCase() === 'p')) {
        e.preventDefault()
        setDiagPickerMode('secondary')
      } else if (e.key === 'F5') {
        e.preventDefault()
        setPrescriptionModalOpen(true)
      } else if (e.key === 'F6') {
        e.preventDefault()
        setProcedureModalOpen(true)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [activeRecord, isLocked])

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

  // Save current ĐỢT ĐIỀU TRỊ clinical fields
  const handleSaveEpisode = async (silent = false) => {
    if (!activeRecord || !user) return
    if (isLocked) {
      onNotify(
        `Đợt điều trị đã xuất HĐĐT số ${activeRecordInvoicedNo}, không thể chỉnh sửa.`,
        'error'
      )
      return
    }
    setSavingDraft(true)
    try {
      const diagText = serializeDiagnosesToText(draftDiagnoses)
      const visitIso = draftVisitDate
        ? new Date(draftVisitDate).toISOString()
        : activeRecord.visit_date
      const followUpIso = draftFollowUp ? new Date(draftFollowUp).toISOString() : null

      const { error } = await supabase
        .from('medical_records')
        .update({
          visit_date: visitIso,
          tcm_diagnosis: diagText || null,
          icd_diagnoses: draftDiagnoses as unknown as Json,
          symptoms: draftProgression.trim() || null,
          tongue_pulse: draftTonguePulse.trim() || null,
          treatment_principle: draftPrinciple.trim() || null,
          notes: draftOtherOrders.trim() || null,
          vital_signs: draftVitals as unknown as Json,
          follow_up_at: followUpIso,
        })
        .eq('id', activeRecord.id)

      if (error) throw error

      // If follow_up_at was newly set, create a follow-up appointment if none exists at that exact time
      if (followUpIso && selectedPatient) {
        const { data: existingAppt } = await supabase
          .from('appointments')
          .select('id')
          .eq('patient_id', selectedPatient.id)
          .eq('appointment_at', followUpIso)
          .maybeSingle()
        if (!existingAppt) {
          await supabase.from('appointments').insert({
            user_id: user.id,
            patient_id: selectedPatient.id,
            appointment_at: followUpIso,
            visit_type: 'Tái khám',
            status: 'Chờ khám',
            reason: diagText ? `Tái khám: ${diagText}` : 'Tái khám theo hẹn bác sĩ',
          })
        }
      }

      await loadData()
      if (!silent) onNotify('Đã lưu thông tin đợt điều trị.')
    } catch (err) {
      onNotify(formatErrorMessage(err, 'Không thể lưu đợt điều trị.'), 'error')
    } finally {
      setSavingDraft(false)
    }
  }

  // Save Procedures (Chỉ định F6)
  const handleSaveProcedures = async (rows: TreatmentOrderRow[]) => {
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

      const { error: updErr } = await supabase
        .from('medical_records')
        .update({ total_amount: nextTotal })
        .eq('id', activeRecord.id)
      if (updErr) throw updErr

      setProcedureModalOpen(false)
      await loadData()
      onNotify('Đã lưu chỉ định thủ thuật YHCT.')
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
    pillRows: PillOrderRow[]
    supplyRows: SupplyOrderRow[]
  }) => {
    if (!activeRecord || !user || isLocked) return
    setSavingDraft(true)
    try {
      const [d1, d2, d3] = await Promise.all([
        supabase.from('prescription_items').delete().eq('medical_record_id', activeRecord.id),
        supabase.from('pill_prescription_items').delete().eq('medical_record_id', activeRecord.id),
        supabase.from('record_medical_supplies').delete().eq('medical_record_id', activeRecord.id),
      ])
      if (d1.error) throw d1.error
      if (d2.error) throw d2.error
      if (d3.error) throw d3.error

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

      const pillsInsert = payload.pillRows.map((p) => {
        const item = finishedMedicines.find((x) => String(x.id) === p.herb_id)
        const qtyVal = Math.max(1, parseFloat(p.quantity) || 1)
        const unitLabel = item?.unit || p.unit || 'Hộp'
        return {
          user_id: user.id,
          medical_record_id: activeRecord.id,
          herb_id: p.herb_id ? Number(p.herb_id) : null,
          medicine_name: item ? item.name : p.medicine_name.trim(),
          quantity: `${qtyVal} ${unitLabel}`,
          unit_price: item ? Number(item.unit_price) : Math.max(0, Number(p.unit_price) || 0),
          usage_instructions: p.usage_instructions.trim() || null,
        }
      })

      const suppliesInsert = payload.supplyRows.map((s) => {
        const item = medicalSupplies.find((x) => String(x.id) === s.herb_id)
        return {
          user_id: user.id,
          medical_record_id: activeRecord.id,
          herb_id: s.herb_id ? Number(s.herb_id) : null,
          supply_name: item ? item.name : s.supply_name.trim(),
          quantity: Math.max(1, Number(s.quantity) || 1),
          unit: item?.unit || s.unit || 'Cái',
          unit_price: item ? Number(item.unit_price) : Math.max(0, Number(s.unit_price) || 0),
          notes: s.notes.trim() || null,
        }
      })

      if (herbsInsert.length > 0) {
        const { error } = await supabase.from('prescription_items').insert(herbsInsert)
        if (error) throw error
      }
      if (pillsInsert.length > 0) {
        const { error } = await supabase.from('pill_prescription_items').insert(pillsInsert)
        if (error) throw error
      }
      if (suppliesInsert.length > 0) {
        const { error } = await supabase.from('record_medical_supplies').insert(suppliesInsert)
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

      const { error: updErr } = await supabase
        .from('medical_records')
        .update({
          formula_name: payload.formulaName.trim() || null,
          dosage_days: dosageDaysNum,
          usage_instructions: payload.usageInstructions.trim() || null,
          total_amount: nextTotal,
        })
        .eq('id', activeRecord.id)
      if (updErr) throw updErr

      setPrescriptionModalOpen(false)
      await loadData()
      onNotify('Đã lưu đơn thuốc & vật tư.')
    } catch (err) {
      onNotify(formatErrorMessage(err, 'Không thể lưu đơn thuốc.'), 'error')
    } finally {
      setSavingDraft(false)
    }
  }

  // Update visit_date immediately when picking a new date/time on TG ĐỢT or ĐỢT card
  const handleUpdateEpisodeDate = async (recordId: number, nextLocalDateTime: string) => {
    if (!nextLocalDateTime) return
    if (invoicedRecordMap[recordId]) {
      onNotify(
        `Đợt điều trị đã xuất HĐĐT số ${invoicedRecordMap[recordId]}, không thể đổi thời gian.`,
        'error'
      )
      return
    }
    const parsed = new Date(nextLocalDateTime)
    if (Number.isNaN(parsed.getTime())) return

    if (activeRecord?.id === recordId) {
      setDraftVisitDate(nextLocalDateTime)
    }

    const { error } = await supabase
      .from('medical_records')
      .update({ visit_date: parsed.toISOString() })
      .eq('id', recordId)

    if (error) {
      onNotify(formatErrorMessage(error, 'Không thể cập nhật thời gian đợt điều trị.'), 'error')
      return
    }

    await loadData()
    onNotify(`Đã cập nhật thời gian đợt điều trị: ${formatShortDateTime(parsed.toISOString())}`)
  }

  // Toggle Kết HS (Hoàn tất / Đang khám)
  const handleToggleFinishDossier = async () => {
    if (!activeRecord) return
    if (isLocked) {
      onNotify('Hồ sơ đã xuất HĐĐT nên không thể đổi trạng thái.', 'error')
      return
    }
    const nextStatus = activeRecord.exam_status === 'Hoàn tất' ? 'Đang khám' : 'Hoàn tất'
    const { error } = await supabase
      .from('medical_records')
      .update({ exam_status: nextStatus })
      .eq('id', activeRecord.id)
    if (error) {
      onNotify(formatErrorMessage(error, 'Không thể cập nhật trạng thái hồ sơ.'), 'error')
      return
    }
    if (activeRecord.appointment_id && nextStatus === 'Hoàn tất') {
      await supabase
        .from('appointments')
        .update({ status: 'Hoàn thành' })
        .eq('id', activeRecord.appointment_id)
    }
    await loadData()
    onNotify(nextStatus === 'Hoàn tất' ? 'Đã kết thúc hồ sơ khám bệnh.' : 'Đã mở lại hồ sơ Đang khám.')
  }

  // Collect payment (Thu phí)
  const handleConfirmPayment = async () => {
    if (!activeRecord) return
    if (isLocked) {
      onNotify('Phiếu đã xuất HĐĐT.', 'error')
      return
    }
    const { error } = await supabase
      .from('medical_records')
      .update({
        payment_status: 'Đã thanh toán',
        payment_method: paymentMethodDraft,
        exam_status: 'Hoàn tất',
      })
      .eq('id', activeRecord.id)
    if (error) {
      onNotify(formatErrorMessage(error, 'Không thể xác nhận thanh toán.'), 'error')
      return
    }
    setPaymentModalOpen(false)
    await loadData()
    onNotify('Đã xác nhận thu phí thành công!')
  }

  // Copy from previous episode (Sao chép)
  const handleCopyPreviousEpisode = () => {
    if (!activeRecord || isLocked) return
    const idx = patientEpisodes.findIndex((e) => e.id === activeRecord.id)
    if (idx <= 0) {
      onNotify('Đây là đợt điều trị đầu tiên, chưa có đợt trước để sao chép.', 'error')
      return
    }
    const prev = patientEpisodes[idx - 1]
    setDraftDiagnoses(normalizeDiagnoses(prev.icd_diagnoses, prev.tcm_diagnosis))
    setDraftProgression(prev.symptoms || '')
    setDraftOtherOrders(prev.notes || '')
    setDraftPrinciple(prev.treatment_principle || '')
    onNotify(`Đã sao chép chẩn đoán & diễn biến từ ĐỢT ${idx}. Nhấn nút Lưu để ghi nhận.`)
  }

  // Save current episode as reusable clinical template (Lưu mẫu)
  const handleSaveTemplate = async () => {
    if (!user || !newTemplateName.trim()) return
    const { error } = await supabase.from('clinical_templates').insert({
      user_id: user.id,
      name: newTemplateName.trim(),
      icd_diagnoses: draftDiagnoses as unknown as Json,
      progression: draftProgression.trim() || null,
      other_orders: draftOtherOrders.trim() || null,
      treatment_principle: draftPrinciple.trim() || null,
    })
    if (error) {
      onNotify(formatErrorMessage(error, 'Không thể lưu mẫu bệnh án.'), 'error')
      return
    }
    setSaveTemplateOpen(false)
    setNewTemplateName('')
    await loadData()
    onNotify('Đã lưu vào danh sách BA thường gặp.')
  }

  const handleApplyTemplate = (tpl: {
    icd_diagnoses: DiagnosisEntry[]
    progression: string
    other_orders: string
  }) => {
    if (isLocked) return
    if (tpl.icd_diagnoses.length > 0) setDraftDiagnoses(tpl.icd_diagnoses)
    if (tpl.progression) setDraftProgression(tpl.progression)
    if (tpl.other_orders) setDraftOtherOrders(tpl.other_orders)
    setTemplateModalOpen(false)
    onNotify('Đã áp dụng mẫu BA thường gặp. Nhấn nút Lưu để ghi nhận.')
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
      onNotify('Đã xóa đợt điều trị.')
      await loadData()
    }
  }

  // Date navigation helpers
  const stepDate = (delta: number) => {
    setCursorDate((prev) => {
      const next = new Date(prev)
      if (dateMode === 'day') next.setDate(next.getDate() + delta)
      else next.setMonth(next.getMonth() + delta)
      return next
    })
  }

  const dateLabel =
    dateMode === 'day'
      ? `${String(cursorDate.getDate()).padStart(2, '0')}/${String(cursorDate.getMonth() + 1).padStart(2, '0')}/${cursorDate.getFullYear()}`
      : `Tháng ${String(cursorDate.getMonth() + 1).padStart(2, '0')}/${cursorDate.getFullYear()}`

  const doctorDisplayName = profile?.full_name || user?.email?.split('@')[0] || 'Bác sĩ YHCT'

  return (
    <div className="flex min-h-[calc(100vh-5.2rem)] flex-col gap-2.5 lg:flex-row">
      {/* =====================================================================
       * LEFT PANEL: DS KHÁM (Queue Sidebar matching screenshot)
       * ===================================================================== */}
      <aside className="flex w-full shrink-0 flex-col rounded-xl border border-stone-200/90 bg-white shadow-2xs lg:w-[262px]">
        {/* Search + Add + Clear */}
        <div className="space-y-2 border-b border-stone-100 p-2.5">
          <div className="flex items-center gap-1">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-stone-400" />
              <input
                type="text"
                value={queueSearch}
                onChange={(e) => setQueueSearch(e.target.value)}
                placeholder="Tìm mã BN, tên..."
                className="w-full rounded-lg border border-stone-200 bg-stone-50/40 py-1.5 pr-2 pl-7.5 text-xs outline-none focus:border-teal-600 focus:bg-white"
              />
            </div>
            <button
              type="button"
              onClick={() => setReceiveModalOpen(true)}
              title="Tiếp nhận bệnh nhân mới vào khám"
              className="flex h-7.5 w-7.5 shrink-0 items-center justify-center rounded-lg border border-teal-200 bg-teal-50 text-teal-700 transition hover:bg-teal-100"
            >
              <Plus className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setQueueSearch('')}
              title="Xóa tìm kiếm"
              className="flex h-7.5 w-7.5 shrink-0 items-center justify-center rounded-lg border border-stone-200 bg-white text-stone-400 transition hover:bg-stone-50 hover:text-stone-700"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>

          {/* Room selector */}
          <div className="relative flex items-center">
            <Building2 className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-teal-600" />
            <select
              value={selectedRoom}
              onChange={(e) => setSelectedRoom(e.target.value)}
              className="w-full rounded-lg border border-stone-200 bg-white py-1.5 pr-2 pl-7.5 text-xs font-semibold text-stone-800 outline-none focus:border-teal-600"
            >
              {CLINIC_ROOMS.map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
              <option value="Tất cả phòng">Tất cả phòng khám</option>
            </select>
          </div>

          {/* Day/Month toggle + Date Stepper + Today */}
          <div className="flex items-center gap-1 text-[11px]">
            <div className="inline-flex rounded-lg border border-stone-200 bg-stone-50 p-0.5">
              <button
                type="button"
                onClick={() => setDateMode('day')}
                className={`rounded-md px-2 py-0.5 font-medium transition ${
                  dateMode === 'day'
                    ? 'bg-white text-teal-700 shadow-2xs'
                    : 'text-stone-500 hover:text-stone-800'
                }`}
              >
                Ngày
              </button>
              <button
                type="button"
                onClick={() => setDateMode('month')}
                className={`rounded-md px-2 py-0.5 font-medium transition ${
                  dateMode === 'month'
                    ? 'bg-white text-teal-700 shadow-2xs'
                    : 'text-stone-500 hover:text-stone-800'
                }`}
              >
                Tháng
              </button>
            </div>

            <div className="flex flex-1 items-center justify-between rounded-lg border border-stone-200 bg-white px-1 py-0.5">
              <button
                type="button"
                onClick={() => stepDate(-1)}
                className="rounded p-0.5 text-stone-500 hover:bg-stone-100"
              >
                <ChevronLeft className="h-3 w-3" />
              </button>
              <span className="truncate font-semibold text-teal-800">{dateLabel}</span>
              <button
                type="button"
                onClick={() => stepDate(1)}
                className="rounded p-0.5 text-stone-500 hover:bg-stone-100"
              >
                <ChevronRight className="h-3 w-3" />
              </button>
            </div>

            <button
              type="button"
              onClick={() => setCursorDate(new Date())}
              className="shrink-0 rounded-lg border border-stone-200 bg-white px-1.5 py-1 font-medium text-stone-600 hover:bg-stone-50"
            >
              Hôm nay
            </button>
          </div>

          {/* Reload Data Button */}
          <button
            type="button"
            onClick={() => void loadData()}
            disabled={loading}
            className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-teal-200 bg-teal-50/70 py-1.5 text-xs font-semibold text-teal-800 transition hover:bg-teal-100/70 disabled:opacity-60"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Tải dữ liệu
          </button>
        </div>

        {/* DS KHÁM Header */}
        <div className="relative flex items-center justify-between border-b border-stone-100 px-3 py-2">
          <span className="text-[11px] font-bold uppercase tracking-wider text-teal-900">
            DS KHÁM
          </span>
          <div className="flex items-center gap-1.5">
            <span className="rounded-md bg-teal-50 px-2 py-0.5 text-[11px] font-bold text-teal-700 ring-1 ring-teal-200/70">
              {queuePatients.length} BN
            </span>
            <button
              type="button"
              onClick={() => setStatusMenuOpen((o) => !o)}
              title="Lọc theo trạng thái khám"
              className={`rounded-md p-1 transition ${
                statusFilter !== 'Tất cả'
                  ? 'bg-teal-100 text-teal-800'
                  : 'text-stone-400 hover:bg-stone-100 hover:text-stone-700'
              }`}
            >
              <Filter className="h-3.5 w-3.5" />
            </button>
          </div>

          {statusMenuOpen && (
            <div className="absolute top-9 right-2 z-30 w-36 rounded-xl border border-stone-200 bg-white p-1 shadow-lg">
              {(['Tất cả', 'Chờ khám', 'Đang khám', 'Hoàn tất'] as const).map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => {
                    setStatusFilter(st)
                    setStatusMenuOpen(false)
                  }}
                  className={`flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-xs ${
                    statusFilter === st
                      ? 'bg-teal-50 font-semibold text-teal-800'
                      : 'text-stone-700 hover:bg-stone-50'
                  }`}
                >
                  <span>{st}</span>
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Queue List */}
        <div className="max-h-72 flex-1 space-y-1.5 overflow-y-auto p-2 lg:max-h-none">
          {loading ? (
            <div className="space-y-2 p-1">
              {[1, 2, 3].map((i) => (
                <div key={i} className="h-20 animate-pulse rounded-xl bg-stone-100" />
              ))}
            </div>
          ) : queuePatients.length === 0 ? (
            <div className="rounded-xl border border-dashed border-stone-200 px-3 py-8 text-center">
              <p className="text-xs font-medium text-stone-500">Chưa có bệnh nhân trong kỳ này</p>
              <button
                type="button"
                onClick={() => setReceiveModalOpen(true)}
                className="mt-2 inline-flex items-center gap-1 rounded-lg bg-teal-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-teal-700"
              >
                <Plus className="h-3 w-3" />
                Tiếp nhận BN
              </button>
            </div>
          ) : (
            queuePatients.map((entry) => {
              const pat = entry.latestRecord.patients
              const isSelected = selectedPatientId === entry.patientId
              const age = calculateAge(pat?.date_of_birth)
              const badgeStyle =
                entry.effectiveStatus === 'Hoàn tất'
                  ? 'bg-emerald-50 text-emerald-700 ring-emerald-200'
                  : entry.effectiveStatus === 'Chờ khám'
                    ? 'bg-amber-50 text-amber-700 ring-amber-200'
                    : 'bg-rose-50 text-rose-600 ring-rose-200'

              return (
                <button
                  key={entry.patientId}
                  type="button"
                  onClick={() => {
                    setSelectedPatientId(entry.patientId)
                    setActiveRecordId(entry.latestRecord.id)
                  }}
                  className={`w-full rounded-xl border p-2.5 text-left transition ${
                    isSelected
                      ? 'border-sky-400 bg-sky-50/75 shadow-2xs'
                      : 'border-stone-200/80 bg-white hover:border-teal-300 hover:bg-stone-50/70'
                  }`}
                >
                  <div className="flex items-start justify-between gap-1.5">
                    <p className="truncate text-xs font-bold uppercase text-stone-900">
                      {pat?.full_name || 'Chưa rõ tên'}
                    </p>
                    <span
                      className={`shrink-0 rounded px-1.5 py-0.5 text-[9.5px] font-bold uppercase ring-1 ${badgeStyle}`}
                    >
                      {entry.effectiveStatus}
                    </span>
                  </div>
                  <p className="mt-0.5 text-[11px] text-stone-500">
                    {pat?.gender || '—'} • {age || '—'}
                  </p>
                  {isSelected && (
                    <p className="mt-0.5 truncate text-[11px] font-medium text-blue-600">
                      BS: {doctorDisplayName}
                    </p>
                  )}
                  <p className="mt-1 flex items-center gap-1 text-[10.5px] text-stone-500">
                    <Clock className="h-3 w-3 shrink-0 text-stone-400" />
                    <span className="truncate">
                      Vào viện: {formatShortDateTime(entry.latestRecord.visit_date)}
                    </span>
                  </p>
                </button>
              )
            })
          )}
        </div>

        {/* Status Legend Footer */}
        <div className="flex items-center justify-center gap-3 border-t border-stone-100 px-2 py-2 text-[10.5px] text-stone-500">
          <span className="inline-flex items-center gap-1">
            <span className="h-2 w-2 rounded-full bg-amber-400" />
            Chờ khám
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-2 w-2 rounded-full bg-rose-500" />
            Đang khám
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-2 w-2 rounded-full bg-emerald-500" />
            Hoàn tất
          </span>
        </div>
      </aside>

      {/* =====================================================================
       * RIGHT WORKSPACE: Active Patient Clinical Workbench
       * ===================================================================== */}
      <section className="relative flex min-w-0 flex-1 flex-col overflow-hidden rounded-xl border border-stone-200/90 bg-white shadow-2xs">
        {!selectedPatient || !activeRecord ? (
          <div className="flex flex-1 flex-col items-center justify-center px-6 py-20 text-center">
            <Stethoscope className="mb-3 h-11 w-11 text-stone-300" />
            <p className="text-sm font-bold text-stone-800">
              Chọn bệnh nhân trong DS KHÁM hoặc tiếp nhận mới
            </p>
            <p className="mt-1 text-xs text-stone-500">
              Bấm nút <strong>+</strong> ở góc trái để tiếp nhận bệnh nhân vào Phòng khám YHCT.
            </p>
            <button
              type="button"
              onClick={() => setReceiveModalOpen(true)}
              className="mt-4 inline-flex items-center gap-1.5 rounded-xl bg-emerald-700 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-800"
            >
              <Plus className="h-4 w-4" />
              Tiếp nhận bệnh nhân mới
            </button>
          </div>
        ) : (
          <>
            {/* Top Patient Header Banner */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-200/80 bg-white px-4 py-2.5">
              <div className="flex min-w-0 items-center gap-3">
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
                    <span className="rounded-md bg-teal-50 px-1.5 py-0.5 text-[10.5px] font-semibold text-teal-700 ring-1 ring-teal-200/80">
                      {patientEpisodes.length > 1 ? 'Cũ' : 'Mới'}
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

              {/* Action Pills matching screenshot */}
              <div className="relative flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setPaymentMethodDraft(activeRecord.payment_method || 'Tiền mặt')
                    setPaymentModalOpen(true)
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white shadow-2xs transition hover:bg-emerald-700"
                >
                  <Receipt className="h-3.5 w-3.5" />
                  Thu phí
                </button>

                <button
                  type="button"
                  onClick={() => setTemplateModalOpen(true)}
                  className="rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 text-xs font-semibold text-emerald-800 transition hover:bg-emerald-100"
                >
                  BA thường gặp
                </button>

                <button
                  type="button"
                  onClick={() => setOldChartsModalOpen(true)}
                  className="rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-xs font-semibold text-amber-800 transition hover:bg-amber-100"
                >
                  BA cũ ({patientCharts.length})
                </button>

                <button
                  type="button"
                  onClick={() => setWorkbenchTab('history')}
                  className="rounded-lg border border-sky-200 bg-sky-50 px-2.5 py-1.5 text-xs font-semibold text-sky-800 transition hover:bg-sky-100"
                >
                  LS Khám bệnh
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
                    <div className="absolute top-9 right-0 z-40 w-48 rounded-xl border border-stone-200 bg-white p-1 shadow-lg">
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
                          setEditingChart(patientCharts[0] ?? null)
                          setChartModalOpen(true)
                        }}
                        className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-xs font-medium text-stone-700 hover:bg-sky-50 hover:text-sky-800"
                      >
                        <FileHeart className="h-3.5 w-3.5" />
                        Mở / In Bệnh án YHCT
                      </button>
                    </div>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => void handleToggleFinishDossier()}
                  className={`inline-flex items-center gap-1 rounded-lg px-3 py-1.5 text-xs font-bold text-white shadow-2xs transition ${
                    activeRecord.exam_status === 'Hoàn tất'
                      ? 'bg-emerald-700 hover:bg-emerald-800'
                      : 'bg-orange-500 hover:bg-orange-600'
                  }`}
                >
                  {activeRecord.exam_status === 'Hoàn tất' ? 'Đã kết HS' : 'Kết HS'}
                </button>
              </div>
            </div>

            {/* Sub-Tabs Bar: Phiếu điều trị | Bệnh án YHCT | Xử trí | Hồ sơ Bệnh án */}
            <div className="flex items-center gap-1 overflow-x-auto border-b border-stone-200 bg-white px-4">
              {(
                [
                  ['treatment_sheet', 'Phiếu điều trị'],
                  ['yhct_chart', 'Bệnh án YHCT'],
                  ['disposition', 'Xử trí'],
                  ['history', 'Hồ sơ Bệnh án'],
                ] as const
              ).map(([key, label]) => {
                const active = workbenchTab === key
                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setWorkbenchTab(key)}
                    className={`relative shrink-0 px-3.5 py-2.5 text-xs font-semibold transition ${
                      active ? 'text-teal-700' : 'text-stone-500 hover:text-stone-900'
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
             * TAB 1: PHIẾU ĐIỀU TRỊ (Exact screenshot layout!)
             * ================================================================= */}
            {workbenchTab === 'treatment_sheet' && (
              <div className="flex min-h-0 flex-1 flex-col md:flex-row">
                {/* Inner Left Column: ĐỢT ĐIỀU TRỊ */}
                <div className="flex w-full shrink-0 flex-col border-b border-stone-200 bg-stone-50/40 md:w-[155px] md:border-r md:border-b-0">
                  <div className="flex items-center justify-between border-b border-stone-200/80 px-3 py-2">
                    <span className="text-[11px] font-bold uppercase tracking-wide text-stone-700">
                      ĐỢT ĐIỀU TRỊ
                    </span>
                    <button
                      type="button"
                      disabled={creatingVisit}
                      onClick={() =>
                        void createVisitForPatient(
                          selectedPatient.id,
                          selectedRoom === 'Tất cả phòng' ? 'Phòng khám YHCT 01' : selectedRoom,
                          'Đang khám'
                        )
                      }
                      title="Thêm đợt điều trị mới cho bệnh nhân này"
                      className="rounded-md p-1 text-teal-700 transition hover:bg-teal-100 disabled:opacity-50"
                    >
                      <Plus className="h-3.5 w-3.5" />
                    </button>
                  </div>

                  <div className="flex gap-1.5 overflow-x-auto p-2 md:flex-col md:overflow-x-visible md:overflow-y-auto">
                    {patientEpisodes.map((ep, idx) => {
                      const active = ep.id === activeRecord.id
                      return (
                        <div
                          key={ep.id}
                          onClick={() => setActiveRecordId(ep.id)}
                          className={`group relative min-w-[128px] cursor-pointer rounded-xl border p-2.5 transition md:min-w-0 ${
                            active
                              ? 'border-teal-500 bg-teal-50/80 shadow-2xs'
                              : 'border-stone-200 bg-white hover:border-teal-300'
                          }`}
                        >
                          <div className="flex items-center justify-between">
                            <span className="text-xs font-bold text-teal-900">ĐỢT {idx + 1}</span>
                            <span
                              className={`h-2 w-2 rounded-full ${
                                ep.payment_status === 'Đã thanh toán' ||
                                ep.exam_status === 'Hoàn tất'
                                  ? 'bg-emerald-500'
                                  : 'bg-teal-500'
                              }`}
                            />
                          </div>
                          {!invoicedRecordMap[ep.id] ? (
                            <label
                              onClick={(e) => {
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
                              title="Nhấp để chọn ngày / giờ khác cho đợt điều trị này"
                              className="relative mt-1 inline-flex cursor-pointer items-center gap-1 rounded px-1 py-0.5 -ml-1 text-[10.5px] font-medium text-stone-600 transition hover:bg-teal-100/80 hover:text-teal-900"
                            >
                              <Calendar className="h-2.5 w-2.5 shrink-0 text-teal-600" />
                              <span>{formatShortDateTime(ep.visit_date)}</span>
                              <input
                                type="datetime-local"
                                value={toLocalDateTimeInput(ep.visit_date)}
                                onChange={(e) => {
                                  e.stopPropagation()
                                  void handleUpdateEpisodeDate(ep.id, e.target.value)
                                }}
                                className="pointer-events-none absolute inset-0 h-full w-full opacity-0"
                                tabIndex={-1}
                              />
                            </label>
                          ) : (
                            <p className="mt-1 text-[10.5px] font-medium text-stone-600">
                              {formatShortDateTime(ep.visit_date)}
                            </p>
                          )}
                          <p className="mt-0.5 truncate text-[10px] text-stone-400">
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

                {/* Inner Right Area: ICD Strip + Split Diễn tiến / Chỉ định + Y lệnh khác */}
                <div className="flex min-w-0 flex-1 flex-col gap-2.5 bg-stone-50/30 p-3">
                  {/* Top Bar: ICD — CHẨN ĐOÁN BỆNH + Kê đơn (F5) + Chỉ định (F6) */}
                  <div className="rounded-xl border border-stone-200/90 bg-white p-2.5 shadow-2xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase text-indigo-900">
                          <Stethoscope className="h-3.5 w-3.5 text-indigo-600" />
                          ICD — CHẨN ĐOÁN BỆNH
                        </span>
                        {!isLocked && (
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

                        <div className="flex items-center gap-1.5 pl-1">
                          <span className="text-[11px] font-semibold text-stone-500">TG ĐỢT</span>
                          <input
                            type="datetime-local"
                            disabled={isLocked}
                            value={draftVisitDate}
                            title={
                              isLocked
                                ? 'Đợt điều trị đã xuất HĐĐT, không thể đổi thời gian'
                                : 'Nhấp để chọn ngày / giờ khác'
                            }
                            onClick={(e) => {
                              if (!isLocked && 'showPicker' in e.currentTarget) {
                                try {
                                  e.currentTarget.showPicker()
                                } catch {
                                  // fallback to native behavior
                                }
                              }
                            }}
                            onChange={(e) => {
                              const nextVal = e.target.value
                              setDraftVisitDate(nextVal)
                              if (activeRecord && nextVal) {
                                void handleUpdateEpisodeDate(activeRecord.id, nextVal)
                              }
                            }}
                            className="cursor-pointer rounded-lg border border-stone-200 bg-white px-2 py-1 text-xs font-medium text-stone-800 outline-none transition hover:border-teal-400 focus:border-teal-600 disabled:cursor-not-allowed disabled:bg-stone-100"
                          />
                        </div>
                      </div>

                      {/* Kê đơn (F5) & Chỉ định (F6) */}
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setPrescriptionModalOpen(true)}
                          className="inline-flex items-center gap-1.5 rounded-full bg-blue-600 px-3.5 py-1.5 text-xs font-semibold text-white shadow-2xs transition hover:bg-blue-700"
                        >
                          <Pill className="h-3.5 w-3.5" />
                          Kê đơn
                          <span className="rounded bg-blue-500 px-1 font-mono text-[10px]">F5</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setProcedureModalOpen(true)}
                          className="inline-flex items-center gap-1.5 rounded-full bg-emerald-600 px-3.5 py-1.5 text-xs font-semibold text-white shadow-2xs transition hover:bg-emerald-700"
                        >
                          <FileText className="h-3.5 w-3.5" />
                          Chỉ định
                          <span className="rounded bg-emerald-500 px-1 font-mono text-[10px]">
                            F6
                          </span>
                        </button>
                      </div>
                    </div>

                    {/* Selected Diagnosis Rows */}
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
                            className={`flex flex-wrap items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-xs ${
                              d.isPrimary
                                ? 'border-rose-200/80 bg-rose-50/35'
                                : 'border-sky-200/80 bg-sky-50/35'
                            }`}
                          >
                            <div className="flex flex-wrap items-center gap-2">
                              <span
                                className={`rounded px-1.5 py-0.5 text-[10px] font-bold uppercase ${
                                  d.isPrimary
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
                              {!isLocked && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setDraftDiagnoses((prev) => prev.filter((x) => x.id !== d.id))
                                  }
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
                          className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold transition ${
                            showVitals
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

                        {/* Optional compact Tongue/Pulse & Treatment Principle line */}
                        <div className="mt-2 grid grid-cols-1 gap-2 border-t border-stone-100 pt-2 sm:grid-cols-2">
                          <input
                            type="text"
                            disabled={isLocked}
                            value={draftTonguePulse}
                            onChange={(e) => setDraftTonguePulse(e.target.value)}
                            placeholder="Chất lưỡi & mạch tượng..."
                            className="rounded-lg border border-stone-200 bg-stone-50/50 px-2.5 py-1 text-[11px] outline-none focus:border-teal-600 focus:bg-white"
                          />
                          <input
                            type="text"
                            disabled={isLocked}
                            value={draftPrinciple}
                            onChange={(e) => setDraftPrinciple(e.target.value)}
                            placeholder="Pháp trị YHCT..."
                            className="rounded-lg border border-stone-200 bg-stone-50/50 px-2.5 py-1 text-[11px] outline-none focus:border-teal-600 focus:bg-white"
                          />
                        </div>
                      </div>

                      {/* Bottom Bar: TÁI KHÁM + Sao chép + Lưu mẫu */}
                      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-stone-100 bg-stone-50/50 px-3 py-2">
                        <div className="flex items-center gap-1.5">
                          <Calendar className="h-3.5 w-3.5 text-stone-500" />
                          <span className="text-[11px] font-bold uppercase text-stone-600">
                            TÁI KHÁM
                          </span>
                          <input
                            type="datetime-local"
                            disabled={isLocked}
                            value={draftFollowUp}
                            onClick={(e) => {
                              if (!isLocked && 'showPicker' in e.currentTarget) {
                                try {
                                  e.currentTarget.showPicker()
                                } catch {
                                  // fallback
                                }
                              }
                            }}
                            onChange={(e) => setDraftFollowUp(e.target.value)}
                            className="cursor-pointer rounded-lg border border-stone-200 bg-white px-2 py-1 text-[11px] outline-none hover:border-teal-400 focus:border-teal-600 disabled:cursor-not-allowed disabled:bg-stone-100"
                          />
                        </div>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={isLocked}
                            onClick={handleCopyPreviousEpisode}
                            className="inline-flex items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-2.5 py-1 text-[11px] font-semibold text-amber-800 hover:bg-amber-100 disabled:opacity-50"
                          >
                            <Copy className="h-3 w-3" />
                            Sao chép
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setNewTemplateName(
                                draftDiagnoses[0]?.icdName
                                  ? `${draftDiagnoses[0].icdName} (${draftDiagnoses[0].icdCode})`
                                  : ''
                              )
                              setSaveTemplateOpen(true)
                            }}
                            className="inline-flex items-center gap-1 rounded-full border border-violet-200 bg-violet-50 px-2.5 py-1 text-[11px] font-semibold text-violet-700 hover:bg-violet-100"
                          >
                            <Bookmark className="h-3 w-3" />
                            Lưu mẫu
                          </button>
                        </div>
                      </div>
                    </div>

                    {/* Right: CHỈ ĐỊNH (Upper) + Y LỆNH KHÁC (Lower) */}
                    <div className="flex flex-col gap-2.5 lg:col-span-7">
                      {/* Upper Card: CHỈ ĐỊNH */}
                      <div className="flex min-h-[280px] flex-1 flex-col rounded-xl border border-stone-200/90 bg-white shadow-2xs">
                        <div className="flex items-center justify-between border-b border-stone-100 px-3 py-2">
                          <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase text-emerald-900">
                            <FileText className="h-3.5 w-3.5 text-emerald-600" />
                            CHỈ ĐỊNH
                          </span>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => void loadData()}
                              className="inline-flex items-center gap-1 rounded-lg border border-stone-200 bg-white px-2 py-0.5 text-[11px] font-medium text-stone-600 hover:bg-stone-50"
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
                              <ul className="mt-1.5 space-y-1 pl-3.5">
                                {activeRecord.record_treatments.map((rt) => (
                                  <li key={rt.id} className="text-stone-800">
                                    • <strong>{rt.treatment_name}</strong> ({rt.sessions} lần ×{' '}
                                    {formatCurrency(rt.unit_price)}) —{' '}
                                    <span className="text-stone-500">
                                      ({formatDate(activeRecord.visit_date)})
                                    </span>
                                  </li>
                                ))}
                              </ul>
                            )}
                          </div>

                          {/* 2. Thuốc thang Đông y */}
                          {activeRecord.prescription_items.length > 0 && (
                            <div>
                              <p className="flex items-center gap-1.5 font-bold text-blue-800">
                                <span className="h-1.5 w-1.5 rounded-full bg-blue-600" />
                                Thuốc thang Đông y ({activeRecord.dosage_days} thang
                                {activeRecord.formula_name ? ` — ${activeRecord.formula_name}` : ''}
                                )
                              </p>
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

                          {/* 3. Thuốc thành phẩm */}
                          {activeRecord.pill_prescription_items.length > 0 && (
                            <div>
                              <p className="flex items-center gap-1.5 font-bold text-indigo-800">
                                <span className="h-1.5 w-1.5 rounded-full bg-indigo-600" />
                                Thuốc thành phẩm
                              </p>
                              <ul className="mt-1 space-y-1 pl-3.5">
                                {activeRecord.pill_prescription_items.map((p) => (
                                  <li key={p.id} className="text-stone-800">
                                    • <strong>{p.medicine_name}</strong> — {p.quantity} (
                                    {formatCurrency(p.unit_price)})
                                    {p.usage_instructions ? ` — ${p.usage_instructions}` : ''}
                                  </li>
                                ))}
                              </ul>
                            </div>
                          )}

                          {/* 4. Vật tư y tế nội bộ */}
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
                        </div>

                        {/* Total & Payment Footer inside Chỉ định */}
                        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-stone-100 bg-stone-50/50 px-3.5 py-2 text-xs">
                          <div className="flex flex-wrap items-center gap-3 text-stone-600">
                            <span>
                              Phí khám:{' '}
                              <strong className="text-stone-800">
                                {formatCurrency(activeRecord.consultation_fee)}
                              </strong>
                            </span>
                            <span>
                              Tổng tiền:{' '}
                              <strong className="text-emerald-800">
                                {formatCurrency(activeRecord.total_amount)}
                              </strong>
                            </span>
                            <span
                              className={`rounded-full px-2 py-0.5 text-[10.5px] font-semibold ${
                                activeRecord.payment_status === 'Đã thanh toán'
                                  ? 'bg-emerald-100 text-emerald-800'
                                  : 'bg-amber-100 text-amber-800'
                              }`}
                            >
                              {activeRecord.payment_status}
                            </span>
                          </div>

                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() =>
                                setPrintJob({ record: activeRecord, type: 'indication' })
                              }
                              className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-white px-2 py-1 text-[11px] font-semibold text-emerald-800 hover:bg-emerald-50"
                            >
                              <Printer className="h-3 w-3" />
                              In phiếu CĐ
                            </button>
                            <button
                              type="button"
                              onClick={() => setPrintJob({ record: activeRecord, type: 'payment' })}
                              className="inline-flex items-center gap-1 rounded-lg border border-amber-200 bg-white px-2 py-1 text-[11px] font-semibold text-amber-800 hover:bg-amber-50"
                            >
                              <Printer className="h-3 w-3" />
                              In phiếu TT
                            </button>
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

                  {/* Bottom-Right Action Strip (matching exact 3 floating icons in screenshot) */}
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
                    <button
                      type="button"
                      onClick={() => setPrintJob({ record: activeRecord, type: 'indication' })}
                      title="In Phiếu chỉ định (A5)"
                      className="flex h-9 w-9 items-center justify-center rounded-full bg-sky-500 text-white shadow-md transition hover:bg-sky-600"
                    >
                      <Printer className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setEditingChart(patientCharts[0] ?? null)
                        setChartModalOpen(true)
                      }}
                      title="Mở Bệnh án ngoại trú YHCT (MS: 19/BV-01)"
                      className="flex h-9 w-9 items-center justify-center rounded-full bg-violet-500 text-white shadow-md transition hover:bg-violet-600"
                    >
                      <FileHeart className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* =================================================================
             * TAB 2: BỆNH ÁN YHCT (MS: 19/BV-01)
             * ================================================================= */}
            {workbenchTab === 'yhct_chart' && (
              <div className="flex-1 space-y-4 overflow-y-auto p-5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h3 className="text-sm font-bold text-stone-900">
                      Bệnh án ngoại trú Y học cổ truyền (MS: 19/BV-01)
                    </h3>
                    <p className="text-xs text-stone-500">
                      Lập bệnh án chuẩn 5 trang + Phiếu điều trị YHCT cho bệnh nhân{' '}
                      <strong>{selectedPatient.full_name}</strong>.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setEditingChart(null)
                      setChartModalOpen(true)
                    }}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-700 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-800"
                  >
                    <Plus className="h-4 w-4" />
                    Lập bệnh án mới
                  </button>
                </div>

                {patientCharts.length === 0 ? (
                  <div className="rounded-2xl border border-dashed border-stone-200 py-12 text-center">
                    <FileHeart className="mx-auto h-9 w-9 text-stone-300" />
                    <p className="mt-2 text-sm font-semibold text-stone-700">
                      Chưa có bệnh án ngoại trú YHCT nào
                    </p>
                    <p className="mt-1 text-xs text-stone-500">
                      Nhấn &quot;Lập bệnh án mới&quot; để khởi tạo theo mẫu MS: 19/BV-01.
                    </p>
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    {patientCharts.map((ch) => (
                      <div
                        key={ch.id}
                        className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-stone-200 bg-white p-4 hover:border-emerald-300"
                      >
                        <div className="space-y-1">
                          <div className="flex items-center gap-2">
                            <span className="rounded bg-emerald-50 px-2 py-0.5 font-mono text-xs font-bold text-emerald-800">
                              {ch.chart_number}
                            </span>
                            <span className="rounded-full bg-stone-100 px-2 py-0.5 text-[11px] font-medium text-stone-600">
                              {ch.status}
                            </span>
                            {ch.treatment_result && (
                              <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-800">
                                KQ: {ch.treatment_result}
                              </span>
                            )}
                          </div>
                          <p className="text-xs text-stone-500">
                            Vào viện: {formatDateTime(ch.admission_date)} • Khoa:{' '}
                            {ch.department || 'Khám bệnh'}
                          </p>
                          {(ch.main_diagnosis_yhhd || ch.main_diagnosis_yhct) && (
                            <p className="text-xs text-stone-800">
                              {ch.main_diagnosis_yhhd_code ? `[${ch.main_diagnosis_yhhd_code}] ` : ''}
                              {ch.main_diagnosis_yhhd}
                              {ch.main_diagnosis_yhct ? ` — YHCT: ${ch.main_diagnosis_yhct}` : ''}
                            </p>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setEditingChart(ch)
                            setChartModalOpen(true)
                          }}
                          className="rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-1.5 text-xs font-semibold text-emerald-800 hover:bg-emerald-100"
                        >
                          Mở / Chỉnh sửa &amp; In
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* =================================================================
             * TAB 3: XỬ TRÍ
             * ================================================================= */}
            {workbenchTab === 'disposition' && (
              <div className="flex-1 space-y-4 overflow-y-auto p-5">
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                  <div className="space-y-3 rounded-xl border border-stone-200 p-4">
                    <h3 className="text-sm font-bold text-stone-900">Trạng thái &amp; Kết thúc khám</h3>
                    <div className="flex flex-wrap gap-2">
                      {(['Chờ khám', 'Đang khám', 'Hoàn tất'] as const).map((st) => (
                        <button
                          key={st}
                          type="button"
                          disabled={isLocked}
                          onClick={async () => {
                            const { error } = await supabase
                              .from('medical_records')
                              .update({ exam_status: st })
                              .eq('id', activeRecord.id)
                            if (error) {
                              onNotify(formatErrorMessage(error, 'Lỗi cập nhật trạng thái.'), 'error')
                            } else {
                              await loadData()
                              onNotify(`Đã chuyển trạng thái sang "${st}".`)
                            }
                          }}
                          className={`rounded-xl px-3.5 py-2 text-xs font-semibold transition ${
                            activeRecord.exam_status === st
                              ? 'bg-emerald-700 text-white'
                              : 'border border-stone-200 bg-white text-stone-700 hover:bg-stone-50'
                          }`}
                        >
                          {st}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="space-y-3 rounded-xl border border-stone-200 p-4">
                    <h3 className="text-sm font-bold text-stone-900">Thanh toán &amp; Hóa đơn</h3>
                    <p className="text-xs text-stone-600">
                      Tổng tiền thanh toán:{' '}
                      <strong className="text-base text-emerald-800">
                        {formatCurrency(activeRecord.total_amount)}
                      </strong>{' '}
                      ({activeRecord.payment_status})
                    </p>
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setPaymentMethodDraft(activeRecord.payment_method || 'Tiền mặt')
                          setPaymentModalOpen(true)
                        }}
                        className="rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-700"
                      >
                        Thu phí &amp; In phiếu TT
                      </button>
                      {onIssueInvoice && (
                        <button
                          type="button"
                          disabled={Boolean(activeRecordInvoicedNo)}
                          onClick={() => onIssueInvoice(activeRecord.id)}
                          className="rounded-xl border border-sky-200 bg-sky-50 px-3.5 py-2 text-xs font-semibold text-sky-800 hover:bg-sky-100 disabled:opacity-50"
                        >
                          {activeRecordInvoicedNo
                            ? `Đã xuất HĐ ${activeRecordInvoicedNo}`
                            : 'Xuất Hóa đơn điện tử'}
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* =================================================================
             * TAB 4: HỒ SƠ BỆNH ÁN (Full Visit Timeline)
             * ================================================================= */}
            {workbenchTab === 'history' && (
              <div className="flex-1 space-y-3 overflow-y-auto p-5">
                <div className="flex items-center gap-2">
                  <History className="h-4 w-4 text-emerald-700" />
                  <h3 className="text-sm font-bold text-stone-900">
                    Lịch sử các đợt điều trị ({patientEpisodes.length} lượt)
                  </h3>
                </div>
                {[...patientEpisodes].reverse().map((ep, revIdx) => {
                  const epNumber = patientEpisodes.length - revIdx
                  return (
                    <div
                      key={ep.id}
                      className="rounded-xl border border-stone-200 bg-white p-4 text-xs"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-100 pb-2">
                        <div className="flex items-center gap-2">
                          <span className="rounded bg-teal-50 px-2 py-0.5 font-bold text-teal-800">
                            ĐỢT {epNumber}
                          </span>
                          <span className="text-stone-500">{formatDateTime(ep.visit_date)}</span>
                          <span className="rounded-full bg-stone-100 px-2 py-0.5 font-medium text-stone-600">
                            {ep.payment_status}
                          </span>
                        </div>
                        <div className="flex items-center gap-2">
                          <strong className="text-emerald-800">
                            {formatCurrency(ep.total_amount)}
                          </strong>
                          <button
                            type="button"
                            onClick={() => {
                              setActiveRecordId(ep.id)
                              setWorkbenchTab('treatment_sheet')
                            }}
                            className="rounded-lg border border-stone-200 px-2.5 py-1 font-semibold text-stone-700 hover:bg-stone-50"
                          >
                            Mở đợt này
                          </button>
                        </div>
                      </div>
                      {ep.tcm_diagnosis && (
                        <p className="mt-2 font-semibold text-stone-900">
                          Chẩn đoán: {ep.tcm_diagnosis}
                        </p>
                      )}
                      {ep.symptoms && (
                        <p className="mt-1 whitespace-pre-line text-stone-600">
                          Diễn biến: {ep.symptoms}
                        </p>
                      )}
                      {ep.record_treatments.length > 0 && (
                        <p className="mt-1 text-stone-700">
                          Thủ thuật:{' '}
                          {ep.record_treatments
                            .map((t) => `${t.treatment_name} (${t.sessions} lần)`)
                            .join(', ')}
                        </p>
                      )}
                    </div>
                  )
                })}
              </div>
            )}
          </>
        )}
      </section>

      {/* =====================================================================
       * MODALS & PRINT PORTALS
       * ===================================================================== */}
      <ReceivePatientModal
        open={receiveModalOpen}
        patients={patients}
        defaultRoom={selectedRoom === 'Tất cả phòng' ? 'Phòng khám YHCT 01' : selectedRoom}
        saving={creatingVisit}
        onClose={() => setReceiveModalOpen(false)}
        onConfirm={async (patId, roomName, st) => {
          setReceiveModalOpen(false)
          await createVisitForPatient(patId, roomName, st)
        }}
      />

      <IcdDiagnosisPickerModal
        open={diagPickerMode !== null}
        mode={diagPickerMode ?? 'primary'}
        existingCodes={draftDiagnoses
          .filter((d) => (diagPickerMode === 'primary' ? d.isPrimary : !d.isPrimary) && d.icdCode)
          .map((d) => d.icdCode)}
        onClose={() => setDiagPickerMode(null)}
        onConfirm={(entries) => {
          setDraftDiagnoses((prev) => {
            const addingPrimary = entries[0]?.isPrimary ?? false
            const existingGroupCodes = new Set(
              prev
                .filter((x) => (addingPrimary ? x.isPrimary : !x.isPrimary) && x.icdCode)
                .map((x) => x.icdCode.toUpperCase())
            )
            const uniqueNew = entries.filter(
              (e) => !e.icdCode || !existingGroupCodes.has(e.icdCode.toUpperCase())
            )
            if (addingPrimary) {
              const primaries = [...prev.filter((x) => x.isPrimary), ...uniqueNew]
              const secondaries = prev.filter((x) => !x.isPrimary)
              return [...primaries, ...secondaries]
            }
            return [...prev, ...uniqueNew]
          })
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
            medicalSupplies={medicalSupplies}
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
            initialPillRows={activeRecord.pill_prescription_items.map((p) => ({
              herb_id: p.herb_id ? String(p.herb_id) : '',
              medicine_name: p.medicine_name,
              quantity: String(parseFloat(p.quantity) || 1),
              unit: p.quantity.replace(/^[0-9.,\s]+/, '').trim() || 'Hộp',
              unit_price: String(p.unit_price),
              usage_instructions: p.usage_instructions || '',
            }))}
            initialSupplyRows={activeRecord.record_medical_supplies.map((s) => ({
              herb_id: s.herb_id ? String(s.herb_id) : '',
              supply_name: s.supply_name,
              quantity: String(s.quantity),
              unit: s.unit || 'Cái',
              unit_price: String(s.unit_price),
              notes: s.notes || '',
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
          >
            <div className="space-y-4 text-sm">
              <div className="rounded-xl bg-emerald-50/70 p-4 ring-1 ring-emerald-200/80">
                <p className="text-xs text-stone-600">
                  Bệnh nhân: <strong className="uppercase">{selectedPatient?.full_name}</strong>
                </p>
                <p className="mt-1 text-lg font-bold text-emerald-800">
                  Tổng tiền thu: {formatCurrency(activeRecord.total_amount)}
                </p>
                <p className="mt-0.5 text-xs text-stone-600">
                  Trạng thái hiện tại: <strong>{activeRecord.payment_status}</strong>
                </p>
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-stone-700">
                  Phương thức thanh toán
                </label>
                <select
                  disabled={isLocked}
                  value={paymentMethodDraft}
                  onChange={(e) => setPaymentMethodDraft(e.target.value)}
                  className="w-full rounded-xl border border-stone-200 bg-white px-3 py-2 text-sm outline-none focus:border-emerald-600"
                >
                  {PAYMENT_METHODS.map((pm) => (
                    <option key={pm} value={pm}>
                      {pm}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-stone-200 pt-3">
                <div className="flex gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setPaymentModalOpen(false)
                      setPrintJob({ record: activeRecord, type: 'payment' })
                    }}
                    className="inline-flex items-center gap-1 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-800 hover:bg-amber-100"
                  >
                    <Printer className="h-3.5 w-3.5" />
                    In Phiếu TT (QR)
                  </button>
                  {onIssueInvoice && !activeRecordInvoicedNo && (
                    <button
                      type="button"
                      onClick={() => {
                        setPaymentModalOpen(false)
                        onIssueInvoice(activeRecord.id)
                      }}
                      className="inline-flex items-center gap-1 rounded-xl border border-sky-200 bg-sky-50 px-3 py-2 text-xs font-semibold text-sky-800 hover:bg-sky-100"
                    >
                      <Receipt className="h-3.5 w-3.5" />
                      Xuất HĐĐT
                    </button>
                  )}
                </div>

                {activeRecord.payment_status !== 'Đã thanh toán' && !isLocked && (
                  <button
                    type="button"
                    onClick={() => void handleConfirmPayment()}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-700 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-800"
                  >
                    <CheckCircle2 className="h-4 w-4" />
                    Xác nhận đã thu tiền
                  </button>
                )}
              </div>
            </div>
          </Modal>
        </>
      )}

      {/* BA thường gặp Modal */}
      <Modal
        open={templateModalOpen}
        onClose={() => setTemplateModalOpen(false)}
        title="Bệnh án thường gặp (Áp dụng nhanh)"
      >
        <div className="space-y-2.5">
          {[
            ...templates.map((t) => ({
              id: `db-${t.id}`,
              name: t.name,
              icd_diagnoses: normalizeDiagnoses(t.icd_diagnoses, ''),
              progression: t.progression || '',
              other_orders: t.other_orders || '',
            })),
            ...BUILTIN_TEMPLATES.map((t, i) => ({ id: `builtin-${i}`, ...t })),
          ].map((tpl) => (
            <button
              key={tpl.id}
              type="button"
              onClick={() => handleApplyTemplate(tpl)}
              className="w-full rounded-xl border border-stone-200 bg-white p-3 text-left transition hover:border-emerald-400 hover:bg-emerald-50/40"
            >
              <p className="text-xs font-bold text-stone-900">{tpl.name}</p>
              {tpl.progression && (
                <p className="mt-1 line-clamp-2 text-[11px] text-stone-500">{tpl.progression}</p>
              )}
            </button>
          ))}
        </div>
      </Modal>

      {/* Lưu mẫu Modal */}
      <Modal
        open={saveTemplateOpen}
        onClose={() => setSaveTemplateOpen(false)}
        title="Lưu mẫu BA thường gặp"
      >
        <div className="space-y-3">
          <div>
            <label className="mb-1 block text-xs font-medium text-stone-700">
              Tên mẫu bệnh án <span className="text-rose-500">*</span>
            </label>
            <input
              type="text"
              value={newTemplateName}
              onChange={(e) => setNewTemplateName(e.target.value)}
              placeholder="VD: Đau vai gáy thể phong hàn (M54.2)"
              className="w-full rounded-xl border border-stone-200 px-3 py-2 text-sm outline-none focus:border-emerald-600"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setSaveTemplateOpen(false)}
              className="rounded-xl border border-stone-200 px-4 py-2 text-xs font-medium text-stone-700"
            >
              Hủy
            </button>
            <button
              type="button"
              disabled={!newTemplateName.trim()}
              onClick={() => void handleSaveTemplate()}
              className="rounded-xl bg-violet-600 px-4 py-2 text-xs font-semibold text-white hover:bg-violet-700 disabled:opacity-50"
            >
              Lưu mẫu
            </button>
          </div>
        </div>
      </Modal>

      {/* BA cũ Modal */}
      <Modal
        open={oldChartsModalOpen}
        onClose={() => setOldChartsModalOpen(false)}
        title={`Bệnh án cũ — ${selectedPatient?.full_name || ''}`}
      >
        {patientCharts.length === 0 ? (
          <p className="py-6 text-center text-xs text-stone-500">
            Bệnh nhân chưa có Bệnh án ngoại trú YHCT nào được lưu.
          </p>
        ) : (
          <div className="space-y-2">
            {patientCharts.map((ch) => (
              <div
                key={ch.id}
                className="flex items-center justify-between gap-2 rounded-xl border border-stone-200 p-3 text-xs"
              >
                <div>
                  <p className="font-mono font-bold text-emerald-800">{ch.chart_number}</p>
                  <p className="text-stone-500">{formatDateTime(ch.admission_date)}</p>
                  {ch.main_diagnosis_yhhd && (
                    <p className="text-stone-800">{ch.main_diagnosis_yhhd}</p>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setOldChartsModalOpen(false)
                    setEditingChart(ch)
                    setChartModalOpen(true)
                  }}
                  className="rounded-lg bg-emerald-50 px-3 py-1.5 font-semibold text-emerald-800 hover:bg-emerald-100"
                >
                  Mở xem
                </button>
              </div>
            ))}
          </div>
        )}
      </Modal>

      {/* MS: 19/BV-01 Outpatient Chart Modal */}
      {selectedPatient && (
        <OutpatientChartModal
          open={chartModalOpen}
          patient={selectedPatient}
          chart={editingChart}
          patientRecords={patientEpisodes}
          onClose={() => {
            setChartModalOpen(false)
            setEditingChart(null)
          }}
          onSaved={() => {
            setChartModalOpen(false)
            setEditingChart(null)
            void loadPatientCharts(selectedPatient.id)
          }}
          onNotify={onNotify}
        />
      )}

      {/* A5 Print Portal (Phiếu chỉ định / Phiếu thanh toán with VietQR) */}
      {printJob &&
        createPortal(
          <div className="print-prescription-portal print-a5-sheet bg-white text-black">
            {printJob.type === 'indication' ? (
              <IndicationSlipPrint
                record={printJob.record}
                clinic={clinic}
                profile={profile}
              />
            ) : (
              <PaymentReceiptPrint
                record={printJob.record}
                clinic={clinic}
                profile={profile}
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
