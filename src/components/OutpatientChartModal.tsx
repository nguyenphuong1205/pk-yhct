import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  ChevronDown,
  FileText,
  Printer,
  Save,
  Search,
  Sparkles,
  X,
} from 'lucide-react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../contexts/AuthContext'
import { usePrintPortal } from '../lib/printHelper'
import { findMatchingSignature, useDoctorSignatures } from '../lib/signatureUtils'
import {
  calculateAge,
  formatDate,
  toDateTimeLocalValue,
} from '../lib/format'
import {
  loadIcd10Catalog,
  loadIcdYhctCatalog,
  searchCatalogDiseases,
} from '../lib/icd10Catalog'
import type { CatalogDiseaseItem, DiseaseCatalogType } from '../lib/icd10Catalog'
import { OutpatientChartPrint, TreatmentSheetPrint } from './OutpatientChartPrint'
import type {
  ClinicalTemplate,
  Json,
  MedicalRecord,
  OutpatientMedicalChart,
  Patient,
  PillPrescriptionItem,
  PrescriptionItem,
  RecordTreatment,
} from '../types/database'
import {
  applyChartTemplateToFormData,
  extractChartTemplateData,
} from '../lib/chartTemplateUtils'
import {
  OUTCOME_LABELS,
  createDefaultChartFormData,
  normalizeChartFormData,
} from '../types/medicalChart'
import type { OutpatientChartFormData, TreatmentSheetEntry } from '../types/medicalChart'

interface LinkedVisitRecord extends MedicalRecord {
  prescription_items: PrescriptionItem[]
  pill_prescription_items: PillPrescriptionItem[]
  record_treatments: RecordTreatment[]
}

interface OutpatientChartModalProps {
  open?: boolean
  inline?: boolean
  resetKey?: number
  patient: Patient
  chart: OutpatientMedicalChart | null
  patientRecords: LinkedVisitRecord[]
  onClose?: () => void
  onSaved: (savedChart?: OutpatientMedicalChart) => void
  onNotify: (message: string, type?: 'success' | 'error') => void
}

type EditorTab = 'part1' | 'part2' | 'part3' | 'sheet'

const TABS: { key: EditorTab; label: string }[] = [
  { key: 'part1', label: 'Phần I: Phần chung' },
  { key: 'part2', label: 'Phần II - Bệnh án' },
  { key: 'part3', label: 'Phần III: Tổng kết ra viện' },
  { key: 'sheet', label: 'Phiếu điều trị YHCT' },
]

function IcdCodePairInput({
  label,
  catalogType,
  textValue,
  codeValue,
  onChangeText,
  onChangeCode,
  placeholder,
  multi = false,
}: {
  label: string
  catalogType: DiseaseCatalogType
  textValue: string
  codeValue: string
  onChangeText: (v: string) => void
  onChangeCode: (v: string) => void
  placeholder?: string
  multi?: boolean
}) {
  const [open, setOpen] = useState(false)
  const [items, setItems] = useState<CatalogDiseaseItem[]>([])
  const [loaded, setLoaded] = useState(false)
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const onOutside = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', onOutside)
    return () => document.removeEventListener('mousedown', onOutside)
  }, [])

  const ensureLoaded = async () => {
    if (loaded) return
    try {
      if (catalogType === 'ICD10') {
        const b = await loadIcd10Catalog()
        setItems(b.items)
      } else {
        const b = await loadIcdYhctCatalog()
        setItems(b.items)
      }
      setLoaded(true)
    } catch {
      // allow free-text entry
    }
  }

  const activeQuery = useMemo(() => {
    if (!multi) return (textValue || codeValue).trim()
    const parts = textValue.split(';')
    return (parts[parts.length - 1] ?? '').trim()
  }, [textValue, codeValue, multi])

  const selectedCodeList = useMemo(
    () =>
      codeValue
        .split(';')
        .map((c) => c.trim().toUpperCase())
        .filter(Boolean),
    [codeValue]
  )

  const suggestions = useMemo(() => {
    if (!loaded || !open) return []
    return searchCatalogDiseases(items, activeQuery, {
      limit: 18,
      activeOnly: true,
      preferLeaf: true,
    })
  }, [items, loaded, open, activeQuery])

  const handlePick = (item: CatalogDiseaseItem) => {
    if (!multi) {
      onChangeText(item.name_vi)
      onChangeCode(item.icd_code)
      setOpen(false)
      return
    }
    const existingNames = textValue
      .split(';')
      .map((s) => s.trim())
      .filter(Boolean)
    const existingCodes = codeValue
      .split(';')
      .map((s) => s.trim())
      .filter(Boolean)

    // Remove the trailing search token if it was partial text (not yet an exact saved name)
    if (
      existingNames.length > existingCodes.length &&
      existingNames[existingNames.length - 1]?.toLowerCase() === activeQuery.toLowerCase()
    ) {
      existingNames.pop()
    }

    const codeUpper = item.icd_code.toUpperCase()
    const idx = existingCodes.findIndex((c) => c.toUpperCase() === codeUpper)
    if (idx >= 0) {
      existingCodes.splice(idx, 1)
      existingNames.splice(idx, 1)
    } else {
      existingCodes.push(item.icd_code)
      existingNames.push(item.name_vi)
    }
    onChangeText(existingNames.join('; '))
    onChangeCode(existingCodes.join('; '))
  }

  return (
    <div ref={ref} className="relative">
      <label className="mb-1 block text-xs font-medium text-stone-700">
        {label}
        {multi && (
          <span className="ml-1.5 text-[10px] font-normal text-stone-400">
            (chọn nhiều mục)
          </span>
        )}
      </label>
      <div className="flex gap-1.5">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-stone-400" />
          <input
            type="text"
            value={textValue}
            onFocus={() => {
              setOpen(true)
              void ensureLoaded()
            }}
            onChange={(e) => {
              onChangeText(e.target.value)
              if (!open) {
                setOpen(true)
                void ensureLoaded()
              }
            }}
            placeholder={
              placeholder ||
              (catalogType === 'ICD10'
                ? multi
                  ? 'Chọn nhiều bệnh phụ ICD-10 (cách nhau bằng ";")...'
                  : 'Tìm tên hoặc mã ICD-10 (TT 06/2026)...'
                : multi
                  ? 'Chọn nhiều bệnh phụ YHCT (Mã U)...'
                  : 'Tìm bệnh danh YHCT (Mã U)...')
            }
            className="w-full rounded-lg border border-stone-200 py-1.5 pr-2.5 pl-8 text-xs outline-none focus:border-emerald-600"
          />
        </div>
        <input
          type="text"
          value={codeValue}
          onChange={(e) => onChangeCode(e.target.value.toUpperCase())}
          placeholder={catalogType === 'ICD10' ? 'Mã ICD' : 'Mã U'}
          className="w-28 shrink-0 rounded-lg border border-stone-200 px-2 py-1.5 font-mono text-xs uppercase outline-none focus:border-emerald-600"
        />
      </div>

      {open && suggestions.length > 0 && (
        <div className="absolute z-50 mt-1 max-h-56 w-full overflow-y-auto rounded-lg border border-stone-200 bg-white shadow-lg">
          <ul className="divide-y divide-stone-100">
            {suggestions.map((item) => {
              const checked =
                multi && selectedCodeList.includes(item.icd_code.toUpperCase())
              return (
                <li key={item.icd_code}>
                  <button
                    type="button"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => handlePick(item)}
                    className={`flex w-full items-start gap-2 px-2.5 py-1.5 text-left text-xs ${checked ? 'bg-sky-50 font-semibold text-sky-900' : 'hover:bg-emerald-50'
                      }`}
                  >
                    {multi && (
                      <input
                        type="checkbox"
                        readOnly
                        checked={checked}
                        className="mt-0.5 h-3.5 w-3.5 shrink-0 rounded border-stone-300 text-sky-600"
                      />
                    )}
                    <span className="shrink-0 rounded bg-emerald-50 px-1.5 py-0.5 font-mono text-[11px] font-bold text-emerald-900">
                      {item.icd_code}
                    </span>
                    <span className="line-clamp-2 text-stone-800">{item.name_vi}</span>
                  </button>
                </li>
              )
            })}
          </ul>
        </div>
      )}
    </div>
  )
}

function generateChartNumber(): string {
  const now = new Date()
  const yy = String(now.getFullYear()).slice(-2)
  const mm = String(now.getMonth() + 1).padStart(2, '0')
  const dd = String(now.getDate()).padStart(2, '0')
  const rand = String(Math.floor(1000 + Math.random() * 9000))
  return `BA${yy}${mm}${dd}${rand}`
}

interface ParsedVisitDiagnosis {
  isPrimary: boolean
  icdCode: string
  icdName: string
  yhctCode: string
  yhctName: string
}

function parseVisitDiagnoses(raw: unknown, fallbackText?: string | null): ParsedVisitDiagnosis[] {
  if (Array.isArray(raw) && raw.length > 0) {
    return raw
      .filter((x): x is Record<string, unknown> => Boolean(x && typeof x === 'object'))
      .map((x) => ({
        isPrimary: Boolean(x.isPrimary),
        icdCode: typeof x.icdCode === 'string' ? x.icdCode.trim() : '',
        icdName: typeof x.icdName === 'string' ? x.icdName.trim() : '',
        yhctCode: typeof x.yhctCode === 'string' ? x.yhctCode.trim() : '',
        yhctName: typeof x.yhctName === 'string' ? x.yhctName.trim() : '',
      }))
  }
  const clean = (fallbackText || '').trim()
  if (!clean) return []
  const match = clean.match(/^([A-Z][0-9]{2}(?:\.[0-9A-Z]+)?)\s*[-–]\s*(.+)$/i)
  if (match) {
    return [
      {
        isPrimary: true,
        icdCode: match[1].toUpperCase(),
        icdName: match[2].trim(),
        yhctCode: '',
        yhctName: '',
      },
    ]
  }
  return [
    {
      isPrimary: true,
      icdCode: '',
      icdName: clean,
      yhctCode: '',
      yhctName: '',
    },
  ]
}

function parseVisitVitals(raw: unknown): Record<string, string> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {}
  const obj = raw as Record<string, unknown>
  const out: Record<string, string> = {}
  for (const key of ['pulse', 'temperature', 'blood_pressure', 'respiratory_rate', 'weight', 'height', 'bmi']) {
    const val = obj[key]
    if (typeof val === 'string' && val.trim()) {
      out[key] = val.trim()
    }
  }
  return out
}

function sortVisitsChronologically(records: LinkedVisitRecord[]): LinkedVisitRecord[] {
  return [...records].sort((a, b) => {
    const ta = new Date(a.visit_date).getTime()
    const tb = new Date(b.visit_date).getTime()
    if (Number.isNaN(ta) || Number.isNaN(tb)) return a.id - b.id
    return ta - tb || a.id - b.id
  })
}

function buildTreatmentSheetEntries(records: LinkedVisitRecord[]): TreatmentSheetEntry[] {
  return sortVisitsChronologically(records).map((rec) => {
    const vitals = parseVisitVitals(rec.vital_signs)
    const vitalParts = [
      vitals.pulse ? `Mạch: ${vitals.pulse} l/p` : '',
      vitals.temperature ? `Nhiệt độ: ${vitals.temperature}°C` : '',
      vitals.blood_pressure ? `HA: ${vitals.blood_pressure} mmHg` : '',
      vitals.respiratory_rate ? `Nhịp thở: ${vitals.respiratory_rate} l/p` : '',
    ].filter(Boolean)

    const progParts = [
      rec.symptoms ? rec.symptoms.trim() : '',
      vitalParts.length > 0 ? `Sinh hiệu: ${vitalParts.join(', ')}` : '',
      rec.tongue_pulse ? `Lưỡi/Mạch: ${rec.tongue_pulse}` : '',
    ].filter(Boolean)

    const orderParts: string[] = []
    for (const rt of rec.record_treatments ?? []) {
      orderParts.push(`- ${rt.treatment_name} (${rt.sessions} lần)`)
      if (rt.notes?.trim()) {
        orderParts.push(`  ${rt.notes.trim()}`)
      }
    }
    if ((rec.prescription_items?.length ?? 0) > 0 && rec.dosage_days > 0) {
      const herbs = rec.prescription_items
        .map((h) => `${h.herb_name} ${h.dosage_grams}g`)
        .join(', ')
      orderParts.push(
        `- Thuốc thang (${rec.dosage_days} thang${rec.formula_name ? ` - ${rec.formula_name}` : ''}): ${herbs}`
      )
      if (rec.usage_instructions) {
        orderParts.push(`  Cách dùng: ${rec.usage_instructions}`)
      }
    }
    for (const p of rec.pill_prescription_items ?? []) {
      orderParts.push(
        `- ${p.medicine_name} (${p.quantity})${p.usage_instructions ? `: ${p.usage_instructions}` : ''}`
      )
    }
    if (rec.notes?.trim()) {
      orderParts.push(`- ${rec.notes.trim()}`)
    }

    const d = new Date(rec.visit_date)
    const pad = (n: number) => String(n).padStart(2, '0')
    const dateTimeLabel = Number.isNaN(d.getTime())
      ? ''
      : `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}\n${pad(d.getHours())}:${pad(d.getMinutes())}`

    return {
      id: `visit-${rec.id}`,
      date_time: dateTimeLabel,
      progression: progParts.join('\n') || 'Tái khám theo liệu trình.',
      orders: orderParts.join('\n') || 'Theo dõi tiếp.',
    }
  })
}

function mergeVisitPrefill(
  base: OutpatientChartFormData,
  patientRecords: LinkedVisitRecord[],
  isNewChart: boolean
): OutpatientChartFormData {
  if (patientRecords.length === 0) return base

  const sortedAsc = sortVisitsChronologically(patientRecords)
  const firstVisit = sortedAsc[0]
  const latestVisit = sortedAsc[sortedAsc.length - 1]
  const next: OutpatientChartFormData = { ...base }

  const fillIfEmpty = <K extends keyof OutpatientChartFormData>(
    key: K,
    value: string | null | undefined,
    overwriteDefault = false
  ) => {
    const clean = (value ?? '').trim()
    if (!clean) return
    const current = String(next[key] ?? '').trim()
    if (!current || (isNewChart && overwriteDefault)) {
      next[key] = clean as OutpatientChartFormData[K]
    }
  }

  // 1. Thời gian vào viện / vào khoa / ra viện / tổng số ngày điều trị / bác sĩ
  const firstVisitLocal = toDateTimeLocalValue(firstVisit.visit_date)
  if (firstVisitLocal) {
    fillIfEmpty('admission_time', firstVisitLocal, true)
    fillIfEmpty('enter_dept_time', firstVisitLocal, true)
  }
  fillIfEmpty('total_treatment_days', String(sortedAsc.length), true)

  const allFinished = sortedAsc.every((r) => r.exam_status === 'Hoàn tất')
  if (allFinished) {
    const latestVisitLocal = toDateTimeLocalValue(latestVisit.visit_date)
    if (latestVisitLocal) {
      fillIfEmpty('discharge_time', latestVisitLocal, true)
    }
    fillIfEmpty('discharge_type', '1', true)
  }

  const latestDoctor = [...sortedAsc]
    .reverse()
    .map((r) => r.doctor_name?.trim() || '')
    .find(Boolean)
  if (latestDoctor) {
    fillIfEmpty('treating_doctor_name', latestDoctor, true)
  }

  // 2. Chẩn đoán ICD-10 & YHCT từ lượt khám mới nhất có chẩn đoán
  let diags: ParsedVisitDiagnosis[] = []
  for (let i = sortedAsc.length - 1; i >= 0; i--) {
    const parsed = parseVisitDiagnoses(sortedAsc[i].icd_diagnoses, sortedAsc[i].tcm_diagnosis)
    if (parsed.length > 0) {
      diags = parsed
      break
    }
  }
  if (diags.length > 0) {
    const primary = diags.filter((d) => d.isPrimary)
    const secondary = diags.filter((d) => !d.isPrimary)
    const joinUnique = (vals: string[]) => Array.from(new Set(vals.filter(Boolean))).join('; ')

    const yhhdMain = joinUnique(primary.map((d) => d.icdName))
    const yhhdMainCode = joinUnique(primary.map((d) => d.icdCode))
    const yhhdSub = joinUnique(secondary.map((d) => d.icdName))
    const yhhdSubCode = joinUnique(secondary.map((d) => d.icdCode))

    const yhctMain = joinUnique(primary.map((d) => d.yhctName))
    const yhctMainCode = joinUnique(primary.map((d) => d.yhctCode))
    const yhctSub = joinUnique(secondary.map((d) => d.yhctName))
    const yhctSubCode = joinUnique(secondary.map((d) => d.yhctCode))

    fillIfEmpty('yhhd_exam_main', yhhdMain)
    fillIfEmpty('yhhd_exam_main_code', yhhdMainCode)
    fillIfEmpty('yhhd_exam_sub', yhhdSub)
    fillIfEmpty('yhhd_exam_sub_code', yhhdSubCode)

    fillIfEmpty('yhct_exam_main', yhctMain)
    fillIfEmpty('yhct_exam_main_code', yhctMainCode)
    fillIfEmpty('yhct_exam_sub', yhctSub)
    fillIfEmpty('yhct_exam_sub_code', yhctSubCode)

    fillIfEmpty('part2_yhhd_main', yhhdMain)
    fillIfEmpty('part2_yhhd_main_code', yhhdMainCode)
    fillIfEmpty('part2_yhhd_sub', yhhdSub)
    fillIfEmpty('part2_yhhd_sub_code', yhhdSubCode)
    fillIfEmpty('tcm_diag_benh_danh', yhctMain)
  }

  // 3. Sinh hiệu (lấy giá trị mới nhất không rỗng)
  const mergedVitals: Record<string, string> = {}
  for (const rec of sortedAsc) {
    const v = parseVisitVitals(rec.vital_signs)
    for (const [k, val] of Object.entries(v)) {
      if (val) mergedVitals[k] = val
    }
  }
  fillIfEmpty('pulse', mergedVitals.pulse)
  fillIfEmpty('temperature', mergedVitals.temperature)
  fillIfEmpty('blood_pressure', mergedVitals.blood_pressure)
  fillIfEmpty('respiratory_rate', mergedVitals.respiratory_rate)
  fillIfEmpty('weight', mergedVitals.weight)
  fillIfEmpty('height', mergedVitals.height)
  fillIfEmpty('bmi', mergedVitals.bmi)
  if (!next.bmi && next.weight && next.height) {
    const w = parseFloat(next.weight)
    const h = parseFloat(next.height)
    if (w > 0 && h > 50) {
      const hm = h / 100
      next.bmi = (w / (hm * hm)).toFixed(1)
    }
  }

  // 4. Lý do vào viện & Quá trình bệnh lý / diễn biến
  const symptomEntries = sortedAsc
    .filter((r) => (r.symptoms || '').trim().length > 0)
    .map((r) => ({
      date: formatDate(r.visit_date),
      text: (r.symptoms || '').trim(),
    }))
  if (symptomEntries.length > 0) {
    fillIfEmpty('reason_for_visit', symptomEntries[0].text)
    fillIfEmpty('summary_reason', symptomEntries[0].text)
    const courseText =
      symptomEntries.length === 1
        ? symptomEntries[0].text
        : symptomEntries.map((e) => `- ${e.date}: ${e.text}`).join('\n')
    fillIfEmpty('summary_clinical_course', courseText)
  }

  // 5. Pháp điều trị, Phương dược & Thủ thuật không dùng thuốc
  const latestPrinciple = [...sortedAsc]
    .reverse()
    .map((r) => r.treatment_principle?.trim() || '')
    .find(Boolean)
  fillIfEmpty('tcm_treatment_principle', latestPrinciple)

  const uniqueTreatments = Array.from(
    new Set(
      sortedAsc.flatMap((r) =>
        (r.record_treatments ?? []).map((rt) => rt.treatment_name.trim()).filter(Boolean)
      )
    )
  )
  if (uniqueTreatments.length > 0) {
    if (!next.yhhd_has_procedure) next.yhhd_has_procedure = true
    if (!next.yhct_has_procedure) next.yhct_has_procedure = true
    fillIfEmpty('tcm_non_drug_method', uniqueTreatments.join(', '))
  }

  const herbalLines: string[] = []
  const seenHerbalKeys = new Set<string>()
  for (const rec of sortedAsc) {
    if ((rec.prescription_items?.length ?? 0) > 0 && rec.dosage_days > 0) {
      const herbsText = rec.prescription_items
        .map((h) => `${h.herb_name} ${h.dosage_grams}g`)
        .join(', ')
      const line = `Thuốc thang${rec.formula_name ? ` (${rec.formula_name})` : ''} × ${rec.dosage_days} thang: ${herbsText}`
      if (!seenHerbalKeys.has(line)) {
        seenHerbalKeys.add(line)
        herbalLines.push(line)
      }
    }
    for (const p of rec.pill_prescription_items ?? []) {
      const line = `${p.medicine_name} (${p.quantity})${p.usage_instructions ? ` — ${p.usage_instructions}` : ''}`
      if (!seenHerbalKeys.has(line)) {
        seenHerbalKeys.add(line)
        herbalLines.push(line)
      }
    }
  }
  if (herbalLines.length > 0) {
    fillIfEmpty('tcm_herbal_method', herbalLines.join('\n'))
  }

  const summaryYhctParts: string[] = []
  if (herbalLines.length > 0) summaryYhctParts.push('Dùng thuốc YHCT')
  if (uniqueTreatments.length > 0) summaryYhctParts.push(uniqueTreatments.join(', '))
  if (summaryYhctParts.length > 0) {
    fillIfEmpty('summary_yhct_method', summaryYhctParts.join('; '))
  }

  return next
}

export function OutpatientChartModal({
  open = true,
  inline = false,
  resetKey = 0,
  patient,
  chart,
  patientRecords,
  onClose,
  onSaved,
  onNotify,
}: OutpatientChartModalProps) {
  const { user, clinic, profile, permissions } = useAuth()
  const doctorSignatures = useDoctorSignatures(clinic?.id)
  const [activeTab, setActiveTab] = useState<EditorTab>('part1')
  const [chartNumber, setChartNumber] = useState('')
  const [archiveNumber, setArchiveNumber] = useState('')
  const [department, setDepartment] = useState('Khám bệnh')
  const [room, setRoom] = useState('PK01')
  const [status, setStatus] = useState<'Đang điều trị' | 'Đã kết thúc'>('Đang điều trị')
  const [formData, setFormData] = useState<OutpatientChartFormData>(() =>
    mergeVisitPrefill(
      createDefaultChartFormData(patient, profile?.full_name),
      patientRecords,
      !chart
    )
  )
  const treatmentSheets = useMemo(
    () => buildTreatmentSheetEntries(patientRecords),
    [patientRecords]
  )
  const directorSig = useMemo(
    () =>
      findMatchingSignature(doctorSignatures, {
        name: formData.director_name,
        titleKeyword: 'giam doc',
        allowDefaultWhenBlank: false,
      }),
    [doctorSignatures, formData.director_name]
  )
  const headOfDeptSig = useMemo(
    () =>
      findMatchingSignature(doctorSignatures, {
        name: formData.head_of_dept_name,
        titleKeyword: 'truong khoa',
        allowDefaultWhenBlank: false,
      }),
    [doctorSignatures, formData.head_of_dept_name]
  )
  const treatingDoctorSig = useMemo(
    () =>
      findMatchingSignature(doctorSignatures, {
        name: formData.treating_doctor_name,
        profileId: profile?.id,
        allowDefaultWhenBlank: true,
      }),
    [doctorSignatures, formData.treating_doctor_name, profile?.id]
  )
  const [saving, setSaving] = useState(false)
  const [printMode, setPrintMode] = useState<'chart' | 'sheet' | null>(null)
  const [chartTemplates, setChartTemplates] = useState<ClinicalTemplate[]>([])
  const [templateMenuOpen, setTemplateMenuOpen] = useState(false)
  const [savingAsTemplate, setSavingAsTemplate] = useState(false)
  const templateMenuRef = useRef<HTMLDivElement>(null)
  const justSavedChartIdRef = useRef<number | null>(null)
  const patientRecordsRef = useRef(patientRecords)
  patientRecordsRef.current = patientRecords

  const loadChartTemplates = useCallback(async () => {
    if (!permissions.canEditClinical) return
    const { data } = await supabase
      .from('clinical_templates')
      .select('*')
      .order('name', { ascending: true })
    setChartTemplates(data ?? [])
  }, [permissions.canEditClinical])

  useEffect(() => {
    if (!inline && !open) return
    void loadChartTemplates()
  }, [inline, open, loadChartTemplates])

  useEffect(() => {
    if (!templateMenuOpen) return
    const onOutside = (e: MouseEvent) => {
      if (templateMenuRef.current && !templateMenuRef.current.contains(e.target as Node)) {
        setTemplateMenuOpen(false)
      }
    }
    document.addEventListener('mousedown', onOutside)
    return () => document.removeEventListener('mousedown', onOutside)
  }, [templateMenuOpen])

  const handleApplyChartTemplate = (tpl: ClinicalTemplate) => {
    setFormData((prev) => applyChartTemplateToFormData(prev, tpl))
    setTemplateMenuOpen(false)
    onNotify(`Đã áp dụng bệnh án mẫu "${tpl.name}".`)
  }

  const handleSaveCurrentAsTemplate = async () => {
    if (!user || !profile?.clinic_id) return
    const suggested =
      formData.yhhd_exam_main.trim() ||
      formData.yhct_exam_main.trim() ||
      formData.tcm_diag_benh_danh.trim() ||
      ''
    const tplName = window.prompt('Nhập tên Bệnh án mẫu muốn lưu:', suggested)
    if (!tplName || !tplName.trim()) return

    setSavingAsTemplate(true)
    try {
      const tplData = extractChartTemplateData(formData)
      const icdDiagnoses: Array<Record<string, unknown>> = []
      if (tplData.yhhd_exam_main || tplData.yhct_exam_main) {
        icdDiagnoses.push({
          id: 'primary',
          icdCode: tplData.yhhd_exam_main_code,
          icdName: tplData.yhhd_exam_main,
          yhctCode: tplData.yhct_exam_main_code,
          yhctName: tplData.yhct_exam_main,
          isPrimary: true,
        })
      }

      const { error } = await supabase.from('clinical_templates').insert({
        clinic_id: profile.clinic_id,
        user_id: user.id,
        name: tplName.trim(),
        treatment_principle: tplData.tcm_treatment_principle.trim() || null,
        icd_diagnoses: icdDiagnoses as unknown as Json,
        chart_data: tplData as unknown as Json,
      })
      if (error) throw error
      setTemplateMenuOpen(false)
      onNotify(`Đã lưu bệnh án mẫu "${tplName.trim()}" vào danh mục Bệnh án mẫu!`)
      await loadChartTemplates()
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : 'Không thể lưu bệnh án mẫu.',
        'error'
      )
    } finally {
      setSavingAsTemplate(false)
    }
  }

  useEffect(() => {
    if (!inline && !open) return
    if (chart && justSavedChartIdRef.current === chart.id) {
      justSavedChartIdRef.current = null
      return
    }
    const visits = patientRecordsRef.current
    const sortedAsc = sortVisitsChronologically(visits)
    const defaultRoom = sortedAsc[0]?.room || 'PK01'

    setActiveTab('part1')
    if (chart) {
      setChartNumber(chart.chart_number)
      setArchiveNumber(chart.archive_number ?? '')
      setDepartment(chart.department || 'Khám bệnh')
      setRoom(chart.room || defaultRoom)
      setStatus(chart.status === 'Đã kết thúc' ? 'Đã kết thúc' : 'Đang điều trị')
      const normalized = normalizeChartFormData(chart.form_data, patient, profile?.full_name)
      setFormData(mergeVisitPrefill(normalized, visits, false))
    } else {
      setChartNumber(generateChartNumber())
      setArchiveNumber('')
      setDepartment('Khám bệnh')
      setRoom(defaultRoom)
      setStatus('Đang điều trị')
      const defaults = createDefaultChartFormData(patient, profile?.full_name)
      setFormData(mergeVisitPrefill(defaults, visits, true))
    }
  }, [inline, open, resetKey, chart, patient, profile?.full_name])

  const handlePrintDone = useCallback(() => setPrintMode(null), [])
  usePrintPortal(Boolean(printMode), 'A4', handlePrintDone, 120)

  if (!inline && !open) return null

  const patch = <K extends keyof OutpatientChartFormData>(
    key: K,
    val: OutpatientChartFormData[K]
  ) => {
    setFormData((prev) => {
      const next = { ...prev, [key]: val }
      if (key === 'weight' || key === 'height') {
        const w = parseFloat(next.weight)
        const h = parseFloat(next.height)
        if (w > 0 && h > 50) {
          const hm = h / 100
          next.bmi = (w / (hm * hm)).toFixed(1)
        }
      }
      return next
    })
  }

  const toggleRiskFactor = (code: '1' | '2' | '3' | '4' | '5') => {
    setFormData((prev) => {
      const exists = prev.risk_factors.includes(code)
      return {
        ...prev,
        risk_factors: exists
          ? prev.risk_factors.filter((c) => c !== code)
          : [...prev.risk_factors, code],
      }
    })
  }

  const handleSave = async () => {
    if (!user) return
    if (!permissions.canEditClinical) {
      onNotify(
        `Vai trò ${permissions.role} chỉ có quyền xem, không được chỉnh sửa Bệnh án ngoại trú.`,
        'error'
      )
      return
    }
    setSaving(true)
    try {
      const admissionIso = formData.admission_time
        ? new Date(formData.admission_time).toISOString()
        : new Date().toISOString()
      const dischargeIso = formData.discharge_time
        ? new Date(formData.discharge_time).toISOString()
        : null

      const payload = {
        patient_id: patient.id,
        chart_number: chartNumber.trim() || generateChartNumber(),
        archive_number: archiveNumber.trim() || null,
        admission_date: admissionIso,
        discharge_date: dischargeIso,
        department: department.trim() || 'Khám bệnh',
        room: room.trim() || 'PK01',
        main_diagnosis_yhhd:
          formData.yhhd_exam_main.trim() || formData.part2_yhhd_main.trim() || null,
        main_diagnosis_yhhd_code:
          formData.yhhd_exam_main_code.trim() || formData.part2_yhhd_main_code.trim() || null,
        main_diagnosis_yhct:
          formData.yhct_exam_main.trim() || formData.tcm_diag_benh_danh.trim() || null,
        main_diagnosis_yhct_code: formData.yhct_exam_main_code.trim() || null,
        treatment_result: formData.treatment_outcome
          ? OUTCOME_LABELS[formData.treatment_outcome] ?? null
          : null,
        status,
        form_data: formData as unknown as import('../types/database').Json,
        treatment_sheets: treatmentSheets as unknown as import('../types/database').Json,
      }

      let savedChart: OutpatientMedicalChart | undefined
      if (chart) {
        const { data: updated, error } = await supabase
          .from('outpatient_medical_charts')
          .update(payload)
          .eq('id', chart.id)
          .select('*')
          .single()
        if (error) throw error
        savedChart = updated as OutpatientMedicalChart
        justSavedChartIdRef.current = savedChart.id
        onNotify('Đã lưu cập nhật Bệnh án ngoại trú YHCT.')
      } else {
        const { data: inserted, error } = await supabase
          .from('outpatient_medical_charts')
          .insert({ ...payload, user_id: user.id })
          .select('*')
          .single()
        if (error) throw error
        savedChart = inserted as OutpatientMedicalChart
        justSavedChartIdRef.current = savedChart.id
        onNotify('Đã lập Bệnh án ngoại trú YHCT mới thành công!')
      }
      onSaved(savedChart)
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : 'Không thể lưu bệnh án.',
        'error'
      )
    } finally {
      setSaving(false)
    }
  }

  return (
    <div
      className={
        inline
          ? 'flex min-h-0 flex-1 flex-col overflow-hidden bg-white'
          : 'fixed inset-0 z-50 flex items-center justify-center bg-stone-950/55 p-2 sm:p-4'
      }
    >
      <div
        className={
          inline
            ? 'flex min-h-0 flex-1 flex-col overflow-hidden bg-white'
            : 'flex max-h-[95vh] w-full max-w-6xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl ring-1 ring-stone-200'
        }
      >
        {/* Top Header */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-200 bg-stone-50 px-4 py-3 sm:px-5">
          <div className="min-w-0">
            <h2 className="truncate text-sm font-bold text-stone-900 sm:text-base">
              BỆNH ÁN NGOẠI TRÚ Y HỌC CỔ TRUYỀN (MS: 19/BV-01)
            </h2>
            <p className="truncate text-xs text-stone-500">
              BN: <strong className="uppercase text-stone-800">{patient.full_name}</strong> (
              {patient.patient_code}) • Số vào viện:{' '}
              <span className="font-mono font-semibold text-emerald-800">{chartNumber}</span>
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {permissions.canEditClinical && (
              <div ref={templateMenuRef} className="relative">
                <button
                  type="button"
                  onClick={() => setTemplateMenuOpen((prev) => !prev)}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-amber-200 bg-amber-50 px-3 py-1.5 text-xs font-semibold text-amber-900 hover:bg-amber-100"
                >
                  <FileText className="h-3.5 w-3.5" />
                  Bệnh án mẫu
                  <ChevronDown className="h-3.5 w-3.5" />
                </button>
                {templateMenuOpen && (
                  <div className="absolute right-0 z-40 mt-1.5 w-72 overflow-hidden rounded-xl border border-stone-200 bg-white shadow-xl">
                    <div className="border-b border-stone-100 bg-stone-50/80 px-3 py-2 text-[11px] font-bold text-stone-600">
                      Áp dụng bệnh án mẫu ({chartTemplates.length})
                    </div>
                    <div className="max-h-60 overflow-y-auto divide-y divide-stone-100">
                      {chartTemplates.length === 0 ? (
                        <p className="px-3 py-4 text-center text-[11px] text-stone-400">
                          Chưa có bệnh án mẫu nào. Bạn có thể tạo trong menu Dữ liệu → Bệnh án mẫu
                          hoặc lưu ngay bệnh án hiện tại.
                        </p>
                      ) : (
                        chartTemplates.map((tpl) => (
                          <button
                            key={tpl.id}
                            type="button"
                            onClick={() => handleApplyChartTemplate(tpl)}
                            className="flex w-full flex-col gap-0.5 px-3 py-2 text-left text-xs transition hover:bg-emerald-50"
                          >
                            <span className="font-semibold text-stone-900">{tpl.name}</span>
                            {tpl.notes && (
                              <span className="line-clamp-1 text-[10.5px] text-stone-500">
                                {tpl.notes}
                              </span>
                            )}
                          </button>
                        ))
                      )}
                    </div>
                    <div className="border-t border-stone-100 bg-stone-50/60 p-2">
                      <button
                        type="button"
                        disabled={savingAsTemplate}
                        onClick={() => void handleSaveCurrentAsTemplate()}
                        className="flex w-full items-center justify-center gap-1.5 rounded-lg bg-emerald-700 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-emerald-800 disabled:opacity-60"
                      >
                        <Sparkles className="h-3.5 w-3.5" />
                        {savingAsTemplate ? 'Đang lưu mẫu...' : 'Lưu bệnh án hiện tại làm mẫu'}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}
            <button
              type="button"
              onClick={() => setPrintMode('chart')}
              className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-800 hover:bg-emerald-100"
            >
              <Printer className="h-3.5 w-3.5" />
              In Bệnh án (5 trang)
            </button>
            <button
              type="button"
              onClick={() => setPrintMode('sheet')}
              className="inline-flex items-center gap-1.5 rounded-xl border border-sky-200 bg-sky-50 px-3 py-1.5 text-xs font-semibold text-sky-800 hover:bg-sky-100"
            >
              <Printer className="h-3.5 w-3.5" />
              In Phiếu điều trị
            </button>
            {permissions.canEditClinical ? (
              <button
                type="button"
                disabled={saving}
                onClick={() => void handleSave()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-700 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-60"
              >
                <Save className="h-3.5 w-3.5" />
                {saving ? 'Đang lưu...' : 'Lưu'}
              </button>
            ) : (
              <span className="inline-flex items-center rounded-xl bg-stone-100 px-3 py-1.5 text-xs font-semibold text-stone-600">
                Chỉ xem ({permissions.role})
              </span>
            )}
            {!inline && onClose && (
              <button
                type="button"
                onClick={onClose}
                aria-label="Đóng"
                className="rounded-xl p-1.5 text-stone-500 hover:bg-stone-200/70"
              >
                <X className="h-5 w-5" />
              </button>
            )}
          </div>
        </div>

        {/* Tab Bar */}
        <div className="flex items-center gap-1 overflow-x-auto border-b border-stone-200 bg-white px-4 pt-1">
          {TABS.map((t) => {
            const active = activeTab === t.key
            return (
              <button
                key={t.key}
                type="button"
                onClick={() => setActiveTab(t.key)}
                className={`relative shrink-0 px-3.5 py-2.5 text-xs font-semibold transition sm:text-sm ${active ? 'text-emerald-800' : 'text-stone-500 hover:text-stone-900'
                  }`}
              >
                {t.label}
                {t.key === 'sheet' && treatmentSheets.length > 0 && (
                  <span className="ml-1.5 rounded-full bg-emerald-100 px-1.5 py-0.5 text-[10px] font-bold text-emerald-800">
                    {treatmentSheets.length}
                  </span>
                )}
                {active && (
                  <span className="absolute right-0 bottom-0 left-0 h-0.5 bg-emerald-700" />
                )}
              </button>
            )
          })}
        </div>

        {/* Scrollable Form Body */}
        <div className="flex-1 overflow-y-auto bg-stone-50/70 p-4 sm:p-6">
          <div className="mx-auto max-w-6xl">
            {/* ===================== TAB 1: PHẦN I - PHẦN CHUNG ===================== */}
            {activeTab === 'part1' && (
              <div className="space-y-5">
                {/* I. HÀNH CHÍNH */}
                <section className="overflow-hidden rounded-xl border border-stone-200 bg-white shadow-2xs">
                  <div className="flex items-center gap-2 border-b border-stone-100 bg-emerald-50/60 px-4 py-2.5">
                    <span className="flex h-5 w-5 items-center justify-center rounded-md bg-emerald-700 text-[11px] font-bold text-white">
                      I
                    </span>
                    <h3 className="text-xs font-bold uppercase tracking-wide text-emerald-900">
                      HÀNH CHÍNH
                    </h3>
                  </div>

                  <div className="space-y-4 p-4">
                    {/* Hàng 1: 1. Họ và tên | 2. Ngày sinh & Tuổi | 3. Giới tính */}
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-12">
                      <div className="sm:col-span-5">
                        <label className="mb-1 block text-xs font-medium text-stone-700">
                          1. Họ và tên (In hoa)
                        </label>
                        <input
                          type="text"
                          readOnly
                          value={patient.full_name.toUpperCase()}
                          className="w-full rounded-lg border border-stone-200 bg-stone-50 px-3 py-2 text-xs font-semibold uppercase text-stone-800 outline-none"
                        />
                      </div>
                      <div className="sm:col-span-3">
                        <label className="mb-1 block text-xs font-medium text-stone-700">
                          2. Ngày tháng năm sinh
                        </label>
                        <input
                          type="text"
                          readOnly
                          value={formatDate(patient.date_of_birth)}
                          className="w-full rounded-lg border border-stone-200 bg-stone-50 px-3 py-2 text-xs text-stone-800 outline-none"
                        />
                      </div>
                      <div className="sm:col-span-2">
                        <label className="mb-1 block text-xs font-medium text-stone-700">
                          Tuổi
                        </label>
                        <input
                          type="text"
                          readOnly
                          value={calculateAge(patient.date_of_birth)}
                          className="w-full rounded-lg border border-stone-200 bg-stone-50 px-3 py-2 text-xs text-stone-800 outline-none"
                        />
                      </div>
                      <div className="sm:col-span-2">
                        <label className="mb-1 block text-xs font-medium text-stone-700">
                          3. Giới tính
                        </label>
                        <input
                          type="text"
                          readOnly
                          value={patient.gender || '—'}
                          className="w-full rounded-lg border border-stone-200 bg-stone-50 px-3 py-2 text-xs text-stone-800 outline-none"
                        />
                      </div>
                    </div>

                    {/* Hàng 2: 4. Nghề nghiệp | 5. Dân tộc | 6. Quốc tịch */}
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-12">
                      <div className="sm:col-span-4">
                        <label className="mb-1 block text-xs font-medium text-stone-700">
                          4. Nghề nghiệp
                        </label>
                        <input
                          type="text"
                          value={formData.occupation}
                          onChange={(e) => patch('occupation', e.target.value)}
                          placeholder="VD: Nhân viên văn phòng..."
                          className="w-full rounded-lg border border-stone-200 px-3 py-2 text-xs outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15"
                        />
                      </div>
                      <div className="flex gap-2 sm:col-span-4">
                        <div className="flex-1">
                          <label className="mb-1 block text-xs font-medium text-stone-700">
                            5. Dân tộc
                          </label>
                          <input
                            type="text"
                            value={formData.ethnicity}
                            onChange={(e) => patch('ethnicity', e.target.value)}
                            className="w-full rounded-lg border border-stone-200 px-3 py-2 text-xs outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15"
                          />
                        </div>
                        <div className="w-16">
                          <label className="mb-1 block text-xs font-medium text-stone-700">Mã</label>
                          <input
                            type="text"
                            maxLength={2}
                            value={formData.ethnicity_code}
                            onChange={(e) => patch('ethnicity_code', e.target.value)}
                            className="w-full rounded-lg border border-stone-200 px-2 py-2 text-center font-mono text-xs outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15"
                          />
                        </div>
                      </div>
                      <div className="flex gap-2 sm:col-span-4">
                        <div className="flex-1">
                          <label className="mb-1 block text-xs font-medium text-stone-700">
                            6. Quốc tịch
                          </label>
                          <input
                            type="text"
                            value={formData.nationality}
                            onChange={(e) => patch('nationality', e.target.value)}
                            className="w-full rounded-lg border border-stone-200 px-3 py-2 text-xs outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15"
                          />
                        </div>
                        <div className="w-16">
                          <label className="mb-1 block text-xs font-medium text-stone-700">Mã</label>
                          <input
                            type="text"
                            maxLength={2}
                            value={formData.nationality_code}
                            onChange={(e) => patch('nationality_code', e.target.value)}
                            className="w-full rounded-lg border border-stone-200 px-2 py-2 text-center font-mono text-xs outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15"
                          />
                        </div>
                      </div>
                    </div>

                    {/* Hàng 3: 7. Địa chỉ */}
                    <div className="rounded-lg border border-stone-100 bg-stone-50/70 p-3">
                      <p className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-stone-500">
                        7. Địa chỉ liên hệ
                      </p>
                      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-5">
                        <div>
                          <label className="mb-1 block text-[11px] font-medium text-stone-600">
                            Số nhà
                          </label>
                          <input
                            type="text"
                            value={formData.house_number}
                            onChange={(e) => patch('house_number', e.target.value)}
                            className="w-full rounded-lg border border-stone-200 bg-white px-2.5 py-1.5 text-xs outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15"
                          />
                        </div>
                        <div>
                          <label className="mb-1 block text-[11px] font-medium text-stone-600">
                            Thôn, phố
                          </label>
                          <input
                            type="text"
                            value={formData.hamlet_street}
                            onChange={(e) => patch('hamlet_street', e.target.value)}
                            className="w-full rounded-lg border border-stone-200 bg-white px-2.5 py-1.5 text-xs outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15"
                          />
                        </div>
                        <div>
                          <label className="mb-1 block text-[11px] font-medium text-stone-600">
                            Xã, phường
                          </label>
                          <input
                            type="text"
                            value={formData.ward_commune}
                            onChange={(e) => patch('ward_commune', e.target.value)}
                            className="w-full rounded-lg border border-stone-200 bg-white px-2.5 py-1.5 text-xs outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15"
                          />
                        </div>
                        <div>
                          <label className="mb-1 block text-[11px] font-medium text-stone-600">
                            Huyện (Q, Tx, Tp)
                          </label>
                          <input
                            type="text"
                            value={formData.district}
                            onChange={(e) => patch('district', e.target.value)}
                            className="w-full rounded-lg border border-stone-200 bg-white px-2.5 py-1.5 text-xs outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15"
                          />
                        </div>
                        <div>
                          <label className="mb-1 block text-[11px] font-medium text-stone-600">
                            Tỉnh, thành phố
                          </label>
                          <input
                            type="text"
                            value={formData.province}
                            onChange={(e) => patch('province', e.target.value)}
                            className="w-full rounded-lg border border-stone-200 bg-white px-2.5 py-1.5 text-xs outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15"
                          />
                        </div>
                      </div>
                    </div>

                    {/* Hàng 4: 8. Nơi làm việc | 9. Đối tượng | 10. BHYT */}
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-12">
                      <div className="sm:col-span-3">
                        <label className="mb-1 block text-xs font-medium text-stone-700">
                          8. Nơi làm việc
                        </label>
                        <input
                          type="text"
                          value={formData.workplace}
                          onChange={(e) => patch('workplace', e.target.value)}
                          className="w-full rounded-lg border border-stone-200 px-3 py-2 text-xs outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15"
                        />
                      </div>
                      <div className="sm:col-span-2">
                        <label className="mb-1 block text-xs font-medium text-stone-700">
                          9. Đối tượng
                        </label>
                        <select
                          value={formData.patient_category}
                          onChange={(e) =>
                            patch(
                              'patient_category',
                              e.target.value as OutpatientChartFormData['patient_category']
                            )
                          }
                          className="w-full rounded-lg border border-stone-200 bg-white px-2.5 py-2 text-xs outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15"
                        >
                          <option value="">-- Chọn --</option>
                          <option value="1">1. BHYT</option>
                          <option value="2">2. Thu phí</option>
                          <option value="3">3. Miễn</option>
                          <option value="4">4. Khác</option>
                        </select>
                      </div>
                      <div className="sm:col-span-4">
                        <label className="mb-1 block text-xs font-medium text-stone-700">
                          10. Số thẻ BHYT
                        </label>
                        <input
                          type="text"
                          value={formData.bhyt_number}
                          onChange={(e) => patch('bhyt_number', e.target.value.toUpperCase())}
                          placeholder="VD: DN479..."
                          className="w-full rounded-lg border border-stone-200 px-3 py-2 font-mono text-xs uppercase outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15"
                        />
                      </div>
                      <div className="sm:col-span-3">
                        <label className="mb-1 block text-xs font-medium text-stone-700">
                          BHYT giá trị từ ngày
                        </label>
                        <input
                          type="date"
                          value={formData.bhyt_valid_from}
                          onChange={(e) => patch('bhyt_valid_from', e.target.value)}
                          className="w-full rounded-lg border border-stone-200 px-3 py-2 text-xs outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15"
                        />
                      </div>
                    </div>

                    {/* Hàng 5: 12. Thân nhân */}
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-12">
                      <div className="sm:col-span-8">
                        <label className="mb-1 block text-xs font-medium text-stone-700">
                          12. Họ tên, địa chỉ thân nhân khi cần báo tin
                        </label>
                        <input
                          type="text"
                          value={formData.relative_info}
                          onChange={(e) => patch('relative_info', e.target.value)}
                          placeholder="Họ và tên, quan hệ, địa chỉ..."
                          className="w-full rounded-lg border border-stone-200 px-3 py-2 text-xs outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15"
                        />
                      </div>
                      <div className="sm:col-span-4">
                        <label className="mb-1 block text-xs font-medium text-stone-700">
                          Số điện thoại thân nhân
                        </label>
                        <input
                          type="text"
                          value={formData.relative_phone}
                          onChange={(e) => patch('relative_phone', e.target.value)}
                          placeholder="09xx..."
                          className="w-full rounded-lg border border-stone-200 px-3 py-2 text-xs outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15"
                        />
                      </div>
                    </div>
                  </div>
                </section>

                {/* II. QUẢN LÝ NGƯỜI BỆNH */}
                <section className="overflow-hidden rounded-xl border border-stone-200 bg-white shadow-2xs">
                  <div className="flex items-center gap-2 border-b border-stone-100 bg-emerald-50/60 px-4 py-2.5">
                    <span className="flex h-5 w-5 items-center justify-center rounded-md bg-emerald-700 text-[11px] font-bold text-white">
                      II
                    </span>
                    <h3 className="text-xs font-bold uppercase tracking-wide text-emerald-900">
                      QUẢN LÝ NGƯỜI BỆNH
                    </h3>
                  </div>

                  <div className="space-y-4 p-4">
                    {/* 13 -> 14 -> 15 */}
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                      <div>
                        <label className="mb-1 block text-xs font-medium text-stone-700">
                          13. Thời gian vào viện
                        </label>
                        <input
                          type="datetime-local"
                          value={formData.admission_time}
                          onChange={(e) => patch('admission_time', e.target.value)}
                          className="w-full rounded-lg border border-stone-200 px-3 py-2 text-xs outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-xs font-medium text-stone-700">
                          14. Tiếp nhận
                        </label>
                        <label className="flex h-[34px] cursor-pointer items-center gap-2 rounded-lg border border-stone-200 bg-stone-50/70 px-3 text-xs font-medium text-stone-700 transition hover:border-emerald-300">
                          <input
                            type="checkbox"
                            checked={formData.direct_to_exam}
                            onChange={(e) => patch('direct_to_exam', e.target.checked)}
                            className="h-4 w-4 rounded border-stone-300 text-emerald-700"
                          />
                          Trực tiếp vào Khoa Khám bệnh
                        </label>
                      </div>
                      <div>
                        <label className="mb-1 block text-xs font-medium text-stone-700">
                          15. Nơi giới thiệu
                        </label>
                        <select
                          value={formData.referral_source}
                          onChange={(e) =>
                            patch(
                              'referral_source',
                              e.target.value as OutpatientChartFormData['referral_source']
                            )
                          }
                          className="w-full rounded-lg border border-stone-200 bg-white px-2.5 py-2 text-xs outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15"
                        >
                          <option value="">-- Chọn --</option>
                          <option value="1">1. Cơ quan y tế</option>
                          <option value="2">2. Tự đến</option>
                          <option value="3">3. Khác</option>
                        </select>
                      </div>
                    </div>

                    {/* 16 -> 17 */}
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                      <div>
                        <label className="mb-1 block text-xs font-medium text-stone-700">
                          16. Vào khoa
                        </label>
                        <input
                          type="text"
                          value={formData.enter_dept_name}
                          onChange={(e) => patch('enter_dept_name', e.target.value)}
                          className="w-full rounded-lg border border-stone-200 px-3 py-2 text-xs outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-xs font-medium text-stone-700">
                          Thời gian vào khoa
                        </label>
                        <input
                          type="datetime-local"
                          value={formData.enter_dept_time}
                          onChange={(e) => patch('enter_dept_time', e.target.value)}
                          className="w-full rounded-lg border border-stone-200 px-3 py-2 text-xs outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-xs font-medium text-stone-700">
                          17. Chuyển viện
                        </label>
                        <select
                          value={formData.transfer_type}
                          onChange={(e) =>
                            patch(
                              'transfer_type',
                              e.target.value as OutpatientChartFormData['transfer_type']
                            )
                          }
                          className="w-full rounded-lg border border-stone-200 bg-white px-2.5 py-2 text-xs outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15"
                        >
                          <option value="">Không</option>
                          <option value="1">1. Chuyển đến</option>
                          <option value="2">2. Chuyển đi</option>
                          <option value="3">3. CK</option>
                        </select>
                      </div>
                    </div>

                    {/* 18 -> 19 */}
                    <div className="grid grid-cols-1 gap-3 border-t border-stone-100 pt-3 sm:grid-cols-3">
                      <div>
                        <label className="mb-1 block text-xs font-medium text-stone-700">
                          18. Thời gian ra viện
                        </label>
                        <input
                          type="datetime-local"
                          value={formData.discharge_time}
                          onChange={(e) => patch('discharge_time', e.target.value)}
                          className="w-full rounded-lg border border-stone-200 px-3 py-2 text-xs outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-xs font-medium text-stone-700">
                          Hình thức ra viện
                        </label>
                        <select
                          value={formData.discharge_type}
                          onChange={(e) =>
                            patch(
                              'discharge_type',
                              e.target.value as OutpatientChartFormData['discharge_type']
                            )
                          }
                          className="w-full rounded-lg border border-stone-200 bg-white px-2.5 py-2 text-xs outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15"
                        >
                          <option value="">-- Chọn --</option>
                          <option value="1">1. Ra viện</option>
                          <option value="2">2. Chuyển viện</option>
                          <option value="3">3. Trốn viện</option>
                          <option value="4">4. Xin ra viện</option>
                        </select>
                      </div>
                      <div>
                        <label className="mb-1 block text-xs font-medium text-stone-700">
                          19. Tổng số ngày điều trị
                        </label>
                        <input
                          type="number"
                          min="0"
                          value={formData.total_treatment_days}
                          onChange={(e) => patch('total_treatment_days', e.target.value)}
                          placeholder="0"
                          className="w-full rounded-lg border border-stone-200 px-3 py-2 text-xs outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15"
                        />
                      </div>
                    </div>
                  </div>
                </section>

                {/* III. CHẨN ĐOÁN YHHĐ & YHCT */}
                <section className="overflow-hidden rounded-xl border border-stone-200 bg-white shadow-2xs">
                  <div className="flex items-center gap-2 border-b border-stone-100 bg-emerald-50/60 px-4 py-2.5">
                    <span className="flex h-5 w-5 items-center justify-center rounded-md bg-emerald-700 text-[11px] font-bold text-white">
                      III
                    </span>
                    <h3 className="text-xs font-bold uppercase tracking-wide text-emerald-900">
                      CHẨN ĐOÁN
                    </h3>
                  </div>

                  <div className="grid grid-cols-1 gap-4 p-4 lg:grid-cols-2">
                    {/* YHHĐ */}
                    <div className="space-y-3 rounded-xl border border-sky-200/80 bg-sky-50/20 p-4">
                      <p className="border-b border-sky-100 pb-2 text-xs font-bold uppercase text-sky-900">
                        Chẩn đoán theo YHHĐ (ICD-10)
                      </p>
                      <IcdCodePairInput
                        label="20. Nơi chuyển đến"
                        catalogType="ICD10"
                        textValue={formData.yhhd_referral_diag}
                        codeValue={formData.yhhd_referral_code}
                        onChangeText={(v) => patch('yhhd_referral_diag', v)}
                        onChangeCode={(v) => patch('yhhd_referral_code', v)}
                      />
                      <IcdCodePairInput
                        label="21. Khoa Khám bệnh — Bệnh chính"
                        catalogType="ICD10"
                        multi
                        textValue={formData.yhhd_exam_main}
                        codeValue={formData.yhhd_exam_main_code}
                        onChangeText={(v) => patch('yhhd_exam_main', v)}
                        onChangeCode={(v) => patch('yhhd_exam_main_code', v)}
                      />
                      <IcdCodePairInput
                        label="21. Khoa Khám bệnh — Bệnh kèm theo"
                        catalogType="ICD10"
                        multi
                        textValue={formData.yhhd_exam_sub}
                        codeValue={formData.yhhd_exam_sub_code}
                        onChangeText={(v) => patch('yhhd_exam_sub', v)}
                        onChangeCode={(v) => patch('yhhd_exam_sub_code', v)}
                      />
                      <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-stone-700">
                        <input
                          type="checkbox"
                          checked={formData.yhhd_has_procedure}
                          onChange={(e) => patch('yhhd_has_procedure', e.target.checked)}
                          className="h-3.5 w-3.5 rounded border-stone-300 text-emerald-700"
                        />
                        Có thực hiện thủ thuật
                      </label>
                      <div className="border-t border-sky-100 pt-2.5 space-y-3">
                        <IcdCodePairInput
                          label="22. Ra viện — Bệnh chính"
                          catalogType="ICD10"
                          multi
                          textValue={formData.yhhd_discharge_main}
                          codeValue={formData.yhhd_discharge_main_code}
                          onChangeText={(v) => patch('yhhd_discharge_main', v)}
                          onChangeCode={(v) => patch('yhhd_discharge_main_code', v)}
                        />
                        <IcdCodePairInput
                          label="22. Ra viện — Bệnh kèm theo"
                          catalogType="ICD10"
                          multi
                          textValue={formData.yhhd_discharge_sub}
                          codeValue={formData.yhhd_discharge_sub_code}
                          onChangeText={(v) => patch('yhhd_discharge_sub', v)}
                          onChangeCode={(v) => patch('yhhd_discharge_sub_code', v)}
                        />
                        <div className="flex items-center gap-5 text-xs font-medium text-stone-700">
                          <label className="inline-flex cursor-pointer items-center gap-1.5">
                            <input
                              type="checkbox"
                              checked={formData.yhhd_has_accident}
                              onChange={(e) => patch('yhhd_has_accident', e.target.checked)}
                              className="h-3.5 w-3.5 rounded border-stone-300 text-emerald-700"
                            />
                            Tai biến
                          </label>
                          <label className="inline-flex cursor-pointer items-center gap-1.5">
                            <input
                              type="checkbox"
                              checked={formData.yhhd_has_complication}
                              onChange={(e) => patch('yhhd_has_complication', e.target.checked)}
                              className="h-3.5 w-3.5 rounded border-stone-300 text-emerald-700"
                            />
                            Biến chứng
                          </label>
                        </div>
                      </div>
                    </div>

                    {/* YHCT */}
                    <div className="space-y-3 rounded-xl border border-emerald-200/80 bg-emerald-50/20 p-4">
                      <p className="border-b border-emerald-100 pb-2 text-xs font-bold uppercase text-emerald-900">
                        Chẩn đoán theo YHCT (ICDYHCT - Mã U)
                      </p>
                      <IcdCodePairInput
                        label="23. Nơi chuyển đến"
                        catalogType="ICDYHCT"
                        textValue={formData.yhct_referral_diag}
                        codeValue={formData.yhct_referral_code}
                        onChangeText={(v) => patch('yhct_referral_diag', v)}
                        onChangeCode={(v) => patch('yhct_referral_code', v)}
                      />
                      <IcdCodePairInput
                        label="24. Khoa Khám bệnh — Bệnh chính"
                        catalogType="ICDYHCT"
                        multi
                        textValue={formData.yhct_exam_main}
                        codeValue={formData.yhct_exam_main_code}
                        onChangeText={(v) => patch('yhct_exam_main', v)}
                        onChangeCode={(v) => patch('yhct_exam_main_code', v)}
                      />
                      <IcdCodePairInput
                        label="24. Khoa Khám bệnh — Bệnh kèm theo"
                        catalogType="ICDYHCT"
                        multi
                        textValue={formData.yhct_exam_sub}
                        codeValue={formData.yhct_exam_sub_code}
                        onChangeText={(v) => patch('yhct_exam_sub', v)}
                        onChangeCode={(v) => patch('yhct_exam_sub_code', v)}
                      />
                      <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-stone-700">
                        <input
                          type="checkbox"
                          checked={formData.yhct_has_procedure}
                          onChange={(e) => patch('yhct_has_procedure', e.target.checked)}
                          className="h-3.5 w-3.5 rounded border-stone-300 text-emerald-700"
                        />
                        Có thực hiện thủ thuật
                      </label>
                      <div className="border-t border-emerald-100 pt-2.5 space-y-3">
                        <IcdCodePairInput
                          label="25. Ra viện — Bệnh chính"
                          catalogType="ICDYHCT"
                          multi
                          textValue={formData.yhct_discharge_main}
                          codeValue={formData.yhct_discharge_main_code}
                          onChangeText={(v) => patch('yhct_discharge_main', v)}
                          onChangeCode={(v) => patch('yhct_discharge_main_code', v)}
                        />
                        <IcdCodePairInput
                          label="25. Ra viện — Bệnh kèm theo"
                          catalogType="ICDYHCT"
                          multi
                          textValue={formData.yhct_discharge_sub}
                          codeValue={formData.yhct_discharge_sub_code}
                          onChangeText={(v) => patch('yhct_discharge_sub', v)}
                          onChangeCode={(v) => patch('yhct_discharge_sub_code', v)}
                        />
                        <div className="flex items-center gap-5 text-xs font-medium text-stone-700">
                          <label className="inline-flex cursor-pointer items-center gap-1.5">
                            <input
                              type="checkbox"
                              checked={formData.yhct_has_accident}
                              onChange={(e) => patch('yhct_has_accident', e.target.checked)}
                              className="h-3.5 w-3.5 rounded border-stone-300 text-emerald-700"
                            />
                            Tai biến
                          </label>
                          <label className="inline-flex cursor-pointer items-center gap-1.5">
                            <input
                              type="checkbox"
                              checked={formData.yhct_has_complication}
                              onChange={(e) => patch('yhct_has_complication', e.target.checked)}
                              className="h-3.5 w-3.5 rounded border-stone-300 text-emerald-700"
                            />
                            Biến chứng
                          </label>
                        </div>
                      </div>
                    </div>
                  </div>
                </section>

                {/* IV. KẾT QUẢ ĐIỀU TRỊ */}
                <section className="overflow-hidden rounded-xl border border-stone-200 bg-white shadow-2xs">
                  <div className="flex items-center gap-2 border-b border-stone-100 bg-emerald-50/60 px-4 py-2.5">
                    <span className="flex h-5 w-5 items-center justify-center rounded-md bg-emerald-700 text-[11px] font-bold text-white">
                      IV
                    </span>
                    <h3 className="text-xs font-bold uppercase tracking-wide text-emerald-900">
                      KẾT QUẢ ĐIỀU TRỊ
                    </h3>
                  </div>

                  <div className="flex flex-wrap items-center gap-2.5 p-4">
                    {(
                      [
                        ['', 'Chưa kết thúc'],
                        ['1', '26. Khỏi'],
                        ['2', '27. Đỡ'],
                        ['3', '28. Không thay đổi'],
                        ['4', '29. Nặng hơn'],
                        ['5', '30. Tử vong'],
                      ] as const
                    ).map(([val, lbl]) => {
                      const active = formData.treatment_outcome === val
                      return (
                        <button
                          key={val || 'none'}
                          type="button"
                          onClick={() => patch('treatment_outcome', val)}
                          className={`rounded-lg border px-3.5 py-2 text-xs font-semibold transition ${active
                              ? 'border-emerald-600 bg-emerald-50 text-emerald-800 shadow-2xs'
                              : 'border-stone-200 bg-white text-stone-600 hover:border-stone-300 hover:bg-stone-50'
                            }`}
                        >
                          {lbl}
                        </button>
                      )
                    })}
                  </div>
                </section>

                {/* PHẦN CHỮ KÝ TÁCH RIÊNG */}
                <section className="rounded-xl border border-stone-200 bg-white px-6 py-7 shadow-2xs">
                  <div className="mb-6 border-t border-dashed border-stone-200" />
                  <div className="grid grid-cols-1 gap-8 sm:grid-cols-3">
                    <div className="flex flex-col items-center text-center sm:pt-7">
                      <p className="text-xs font-bold text-stone-800">Giám đốc</p>
                      <p className="mt-0.5 text-[11px] italic text-stone-400">(Ký, ghi rõ họ tên)</p>
                      <div className="my-2 flex h-14 w-full items-center justify-center">
                        {directorSig && (
                          <img
                            src={directorSig.signature_data_url}
                            alt={`Chữ ký ${directorSig.doctor_name}`}
                            className="max-h-13 max-w-[160px] object-contain mix-blend-multiply"
                          />
                        )}
                      </div>
                      <input
                        type="text"
                        value={formData.director_name}
                        onChange={(e) => patch('director_name', e.target.value)}
                        placeholder={directorSig?.doctor_name || 'Nhập họ tên Giám đốc...'}
                        className="w-full max-w-[280px] rounded-lg border border-stone-200 px-3 py-2 text-center text-xs outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15"
                      />
                    </div>

                    <div className="flex flex-col items-center text-center sm:pt-7">
                      <p className="text-xs font-bold text-stone-800">Trưởng khoa</p>
                      <p className="mt-0.5 text-[11px] italic text-stone-400">(Ký, ghi rõ họ tên)</p>
                      <div className="my-2 flex h-14 w-full items-center justify-center">
                        {headOfDeptSig && (
                          <img
                            src={headOfDeptSig.signature_data_url}
                            alt={`Chữ ký ${headOfDeptSig.doctor_name}`}
                            className="max-h-13 max-w-[160px] object-contain mix-blend-multiply"
                          />
                        )}
                      </div>
                      <input
                        type="text"
                        value={formData.head_of_dept_name}
                        onChange={(e) => patch('head_of_dept_name', e.target.value)}
                        placeholder={headOfDeptSig?.doctor_name || 'Nhập họ tên Trưởng khoa...'}
                        className="w-full max-w-[280px] rounded-lg border border-stone-200 px-3 py-2 text-center text-xs outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15"
                      />
                    </div>

                    <div className="flex flex-col items-center text-center">
                      <div className="mb-1.5 flex items-center justify-center gap-1.5 text-[11px] italic text-stone-500">
                        <span>Ngày ký:</span>
                        <input
                          type="date"
                          value={formData.sign_date}
                          onChange={(e) => patch('sign_date', e.target.value)}
                          className="rounded-md border border-stone-200 bg-stone-50/70 px-2 py-0.5 text-[11px] not-italic text-stone-700 outline-none focus:border-emerald-600"
                        />
                      </div>
                      <p className="text-xs font-bold text-stone-800">
                        Thầy thuốc khám bệnh, chữa bệnh
                      </p>
                      <p className="mt-0.5 text-[11px] italic text-stone-400">(Ký, ghi rõ họ tên)</p>
                      <div className="my-2 flex h-14 w-full items-center justify-center">
                        {treatingDoctorSig && (
                          <img
                            src={treatingDoctorSig.signature_data_url}
                            alt={`Chữ ký ${treatingDoctorSig.doctor_name}`}
                            className="max-h-13 max-w-[160px] object-contain mix-blend-multiply"
                          />
                        )}
                      </div>
                      <input
                        type="text"
                        value={formData.treating_doctor_name}
                        onChange={(e) => patch('treating_doctor_name', e.target.value)}
                        placeholder={treatingDoctorSig?.doctor_name || 'Nhập họ tên Thầy thuốc...'}
                        className="w-full max-w-[280px] rounded-lg border border-stone-200 px-3 py-2 text-center text-xs outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15"
                      />
                    </div>
                  </div>
                </section>
              </div>
            )}

            {/* ===================== TAB 2: PHẦN II - BỆNH ÁN ===================== */}
            {activeTab === 'part2' && (
              <div className="space-y-5">
                {/* CARD A: Y HỌC HIỆN ĐẠI */}
                <section className="overflow-hidden rounded-xl border border-stone-200 bg-white shadow-2xs">
                  <div className="flex items-center gap-2 border-b border-sky-100 bg-sky-50/70 px-4 py-2.5">
                    <span className="flex h-5 w-5 items-center justify-center rounded-md bg-sky-700 text-[11px] font-bold text-white">
                      A
                    </span>
                    <h3 className="text-xs font-bold uppercase tracking-wide text-sky-950">
                      Y HỌC HIỆN ĐẠI
                    </h3>
                  </div>

                  <div className="space-y-4 p-4">
                    <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
                      <div className="lg:col-span-5">
                        <label className="mb-1 block text-xs font-bold text-stone-800">
                          I. Lý do vào viện
                        </label>
                        <textarea
                          rows={3}
                          value={formData.reason_for_visit}
                          onChange={(e) => patch('reason_for_visit', e.target.value)}
                          placeholder="Triệu chứng chính khiến người bệnh đến khám..."
                          className="w-full rounded-lg border border-stone-200 px-3 py-2 text-xs outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15"
                        />
                      </div>
                      <div className="lg:col-span-7">
                        <label className="mb-1 block text-xs font-bold text-stone-800">
                          II. Bệnh sử
                        </label>
                        <textarea
                          rows={3}
                          value={formData.history_of_present_illness}
                          onChange={(e) => patch('history_of_present_illness', e.target.value)}
                          placeholder="Quá trình khởi phát, diễn biến, đã điều trị trước đó..."
                          className="w-full rounded-lg border border-stone-200 px-3 py-2 text-xs outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15"
                        />
                      </div>
                    </div>

                    {/* III. TIỀN SỬ */}
                    <div className="space-y-3 rounded-xl border border-stone-200 bg-stone-50/50 p-3.5">
                      <p className="text-xs font-bold text-stone-800">III. Tiền sử</p>
                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                        <div>
                          <label className="mb-1 block text-[11px] font-medium text-stone-600">
                            1. Tiền sử bản thân
                          </label>
                          <input
                            type="text"
                            value={formData.personal_history}
                            onChange={(e) => patch('personal_history', e.target.value)}
                            placeholder="Bệnh lý nền, phẫu thuật, chấn thương..."
                            className="w-full rounded-lg border border-stone-200 bg-white px-3 py-1.5 text-xs outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15"
                          />
                        </div>
                        <div>
                          <label className="mb-1 block text-[11px] font-medium text-stone-600">
                            2. Tiền sử gia đình
                          </label>
                          <input
                            type="text"
                            value={formData.family_history}
                            onChange={(e) => patch('family_history', e.target.value)}
                            placeholder="Bệnh lý di truyền, bệnh mãn tính trong gia đình..."
                            className="w-full rounded-lg border border-stone-200 bg-white px-3 py-1.5 text-xs outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15"
                          />
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-3 rounded-lg border border-stone-200/80 bg-white px-3 py-2 text-xs text-stone-700">
                        <span className="font-semibold text-stone-600">Yếu tố liên quan:</span>
                        {(
                          [
                            ['1', '1. Dị ứng'],
                            ['2', '2. Rượu'],
                            ['3', '3. Ma tuý'],
                            ['4', '4. Thuốc lá'],
                            ['5', '5. Khác'],
                          ] as const
                        ).map(([code, lbl]) => (
                          <label key={code} className="inline-flex cursor-pointer items-center gap-1.5">
                            <input
                              type="checkbox"
                              checked={formData.risk_factors.includes(code)}
                              onChange={() => toggleRiskFactor(code)}
                              className="h-3.5 w-3.5 rounded border-stone-300 text-emerald-700"
                            />
                            {lbl}
                          </label>
                        ))}
                      </div>

                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                        <div>
                          <label className="mb-1 block text-[11px] font-medium text-stone-600">
                            Mô tả yếu tố liên quan (nếu có)
                          </label>
                          <input
                            type="text"
                            value={formData.risk_description}
                            onChange={(e) => patch('risk_description', e.target.value)}
                            className="w-full rounded-lg border border-stone-200 bg-white px-3 py-1.5 text-xs outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15"
                          />
                        </div>
                        <div>
                          <label className="mb-1 block text-[11px] font-medium text-stone-600">
                            Đặc điểm liên quan đến bệnh tật
                          </label>
                          <input
                            type="text"
                            value={formData.disease_related_traits}
                            onChange={(e) => patch('disease_related_traits', e.target.value)}
                            className="w-full rounded-lg border border-stone-200 bg-white px-3 py-1.5 text-xs outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15"
                          />
                        </div>
                      </div>
                    </div>

                    {/* IV. KHÁM BỆNH + SINH HIỆU */}
                    <div className="space-y-3.5 rounded-xl border border-stone-200 p-4">
                      <p className="text-xs font-bold text-stone-800">IV. Khám bệnh</p>
                      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
                        <div className="flex flex-col lg:col-span-7">
                          <label className="mb-1 block text-xs font-semibold text-stone-700">
                            4.1 Khám toàn thân (ý thức, da niêm mạc, hạch, tuyến giáp...)
                          </label>
                          <textarea
                            rows={6}
                            value={formData.general_exam}
                            onChange={(e) => patch('general_exam', e.target.value)}
                            className="w-full flex-1 rounded-lg border border-stone-200 px-3 py-2 text-xs outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15"
                          />
                        </div>
                        <div className="rounded-xl border border-stone-200/80 bg-stone-50/80 p-3 lg:col-span-5">
                          <p className="mb-2 text-[11px] font-bold uppercase tracking-wide text-stone-500">
                            Chỉ số sinh hiệu
                          </p>
                          <div className="grid grid-cols-2 gap-2.5">
                            <div>
                              <label className="mb-0.5 block text-[11px] font-medium text-stone-600">
                                Mạch (lần/phút)
                              </label>
                              <input
                                type="text"
                                value={formData.pulse}
                                onChange={(e) => patch('pulse', e.target.value)}
                                className="w-full rounded-lg border border-stone-200 bg-white px-2.5 py-1.5 text-xs outline-none focus:border-emerald-600"
                              />
                            </div>
                            <div>
                              <label className="mb-0.5 block text-[11px] font-medium text-stone-600">
                                Nhiệt độ (°C)
                              </label>
                              <input
                                type="text"
                                value={formData.temperature}
                                onChange={(e) => patch('temperature', e.target.value)}
                                className="w-full rounded-lg border border-stone-200 bg-white px-2.5 py-1.5 text-xs outline-none focus:border-emerald-600"
                              />
                            </div>
                            <div>
                              <label className="mb-0.5 block text-[11px] font-medium text-stone-600">
                                Huyết áp (mmHg)
                              </label>
                              <input
                                type="text"
                                value={formData.blood_pressure}
                                onChange={(e) => patch('blood_pressure', e.target.value)}
                                placeholder="120/80"
                                className="w-full rounded-lg border border-stone-200 bg-white px-2.5 py-1.5 text-xs outline-none focus:border-emerald-600"
                              />
                            </div>
                            <div>
                              <label className="mb-0.5 block text-[11px] font-medium text-stone-600">
                                Nhịp thở (lần/phút)
                              </label>
                              <input
                                type="text"
                                value={formData.respiratory_rate}
                                onChange={(e) => patch('respiratory_rate', e.target.value)}
                                className="w-full rounded-lg border border-stone-200 bg-white px-2.5 py-1.5 text-xs outline-none focus:border-emerald-600"
                              />
                            </div>
                            <div>
                              <label className="mb-0.5 block text-[11px] font-medium text-stone-600">
                                Cân nặng (kg)
                              </label>
                              <input
                                type="text"
                                value={formData.weight}
                                onChange={(e) => patch('weight', e.target.value)}
                                className="w-full rounded-lg border border-stone-200 bg-white px-2.5 py-1.5 text-xs outline-none focus:border-emerald-600"
                              />
                            </div>
                            <div>
                              <label className="mb-0.5 block text-[11px] font-medium text-stone-600">
                                Chiều cao (cm)
                              </label>
                              <input
                                type="text"
                                value={formData.height}
                                onChange={(e) => patch('height', e.target.value)}
                                className="w-full rounded-lg border border-stone-200 bg-white px-2.5 py-1.5 text-xs outline-none focus:border-emerald-600"
                              />
                            </div>
                            <div className="col-span-2">
                              <label className="mb-0.5 block text-[11px] font-medium text-stone-600">
                                BMI (tự tính từ cân nặng &amp; chiều cao)
                              </label>
                              <input
                                type="text"
                                value={formData.bmi}
                                onChange={(e) => patch('bmi', e.target.value)}
                                className="w-full rounded-lg border border-stone-200 bg-white px-2.5 py-1.5 font-mono text-xs outline-none focus:border-emerald-600"
                              />
                            </div>
                          </div>
                        </div>
                      </div>

                      <div className="border-t border-stone-100 pt-3">
                        <p className="mb-2 text-xs font-semibold text-stone-700">4.2 Khám bộ phận</p>
                        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                          {(
                            [
                              ['organ_circulatory', 'Tuần hoàn'],
                              ['organ_respiratory', 'Hô hấp'],
                              ['organ_digestive', 'Tiêu hóa'],
                              ['organ_urogenital', 'Tiết niệu - sinh dục'],
                              ['organ_neurological', 'Thần kinh'],
                              ['organ_musculoskeletal', 'Cơ xương khớp'],
                              ['organ_ent', 'Tai - Mũi - Họng'],
                              ['organ_dental', 'Răng - Hàm - Mặt'],
                              ['organ_eye', 'Mắt'],
                              ['organ_endocrine_other', 'Nội tiết, dinh dưỡng & bệnh lý khác'],
                            ] as const
                          ).map(([field, lbl], idx) => (
                            <div key={field} className={idx === 9 ? 'sm:col-span-2 lg:col-span-3' : ''}>
                              <label className="mb-0.5 block text-[11px] font-medium text-stone-600">
                                {lbl}
                              </label>
                              <input
                                type="text"
                                value={formData[field]}
                                onChange={(e) => patch(field, e.target.value)}
                                className="w-full rounded-lg border border-stone-200 px-2.5 py-1.5 text-xs outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15"
                              />
                            </div>
                          ))}
                        </div>
                      </div>
                    </div>

                    {/* V. CẬN LÂM SÀNG & VI. CHẨN ĐOÁN YHHĐ */}
                    <div>
                      <label className="mb-1 block text-xs font-bold text-stone-800">
                        V. Tóm tắt kết quả cận lâm sàng
                      </label>
                      <textarea
                        rows={2}
                        value={formData.paraclinical_summary}
                        onChange={(e) => patch('paraclinical_summary', e.target.value)}
                        placeholder="Kết quả xét nghiệm máu, X-quang, siêu âm, MRI..."
                        className="w-full rounded-lg border border-stone-200 px-3 py-2 text-xs outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15"
                      />
                    </div>

                    <div className="space-y-3 rounded-xl border border-sky-200/80 bg-sky-50/20 p-4">
                      <p className="text-xs font-bold text-sky-950">VI. Chẩn đoán YHHĐ (ICD-10)</p>
                      <IcdCodePairInput
                        label="Bệnh chính"
                        catalogType="ICD10"
                        multi
                        textValue={formData.part2_yhhd_main}
                        codeValue={formData.part2_yhhd_main_code}
                        onChangeText={(v) => patch('part2_yhhd_main', v)}
                        onChangeCode={(v) => patch('part2_yhhd_main_code', v)}
                      />
                      <IcdCodePairInput
                        label="Bệnh kèm theo (nếu có)"
                        catalogType="ICD10"
                        multi
                        textValue={formData.part2_yhhd_sub}
                        codeValue={formData.part2_yhhd_sub_code}
                        onChangeText={(v) => patch('part2_yhhd_sub', v)}
                        onChangeCode={(v) => patch('part2_yhhd_sub_code', v)}
                      />
                      <IcdCodePairInput
                        label="Chẩn đoán phân biệt"
                        catalogType="ICD10"
                        textValue={formData.part2_yhhd_diff}
                        codeValue={formData.part2_yhhd_diff_code}
                        onChangeText={(v) => patch('part2_yhhd_diff', v)}
                        onChangeCode={(v) => patch('part2_yhhd_diff_code', v)}
                      />
                    </div>
                  </div>
                </section>

                {/* CARD B: Y HỌC CỔ TRUYỀN */}
                <section className="overflow-hidden rounded-xl border border-stone-200 bg-white shadow-2xs">
                  <div className="flex items-center gap-2 border-b border-emerald-100 bg-emerald-50/70 px-4 py-2.5">
                    <span className="flex h-5 w-5 items-center justify-center rounded-md bg-emerald-700 text-[11px] font-bold text-white">
                      B
                    </span>
                    <h3 className="text-xs font-bold uppercase tracking-wide text-emerald-950">
                      Y HỌC CỔ TRUYỀN (Tứ chẩn — Biện chứng — Chẩn đoán)
                    </h3>
                  </div>

                  <div className="space-y-4 p-4">
                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                      <div>
                        <label className="mb-1 block text-xs font-bold text-stone-800">
                          I. Vọng chẩn
                        </label>
                        <textarea
                          rows={3}
                          value={formData.tcm_vong_chan}
                          onChange={(e) => patch('tcm_vong_chan', e.target.value)}
                          placeholder="Thần, sắc, hình thái, chất lưỡi, rêu lưỡi..."
                          className="w-full rounded-lg border border-stone-200 px-3 py-2 text-xs outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-xs font-bold text-stone-800">
                          II. Văn chẩn
                        </label>
                        <textarea
                          rows={3}
                          value={formData.tcm_van_chan_hear}
                          onChange={(e) => patch('tcm_van_chan_hear', e.target.value)}
                          placeholder="Tiếng nói, hơi thở, ho, mùi cơ thể..."
                          className="w-full rounded-lg border border-stone-200 px-3 py-2 text-xs outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-xs font-bold text-stone-800">
                          III. Vấn chẩn
                        </label>
                        <textarea
                          rows={4}
                          value={formData.tcm_van_chan_ask}
                          onChange={(e) => patch('tcm_van_chan_ask', e.target.value)}
                          placeholder="Hàn nhiệt, mồ hôi, đau nhức, ăn uống, đại tiểu tiện, giấc ngủ..."
                          className="w-full rounded-lg border border-stone-200 px-3 py-2 text-xs outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15"
                        />
                      </div>
                      <div className="space-y-2 rounded-xl border border-stone-200 bg-stone-50/60 p-3">
                        <p className="text-xs font-bold text-stone-800">IV. Thiết chẩn</p>
                        <div>
                          <label className="mb-0.5 block text-[11px] font-medium text-stone-600">
                            1. Xúc chẩn
                          </label>
                          <input
                            type="text"
                            value={formData.tcm_xuc_chan}
                            onChange={(e) => patch('tcm_xuc_chan', e.target.value)}
                            placeholder="Da, cơ nhục, bụng, kinh lạc..."
                            className="w-full rounded-lg border border-stone-200 bg-white px-2.5 py-1.5 text-xs outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15"
                          />
                        </div>
                        <div className="grid grid-cols-2 gap-2">
                          <div>
                            <label className="mb-0.5 block text-[11px] font-medium text-stone-600">
                              2. Mạch tay trái
                            </label>
                            <input
                              type="text"
                              value={formData.tcm_pulse_left}
                              onChange={(e) => patch('tcm_pulse_left', e.target.value)}
                              placeholder="Trầm, huyền, tế..."
                              className="w-full rounded-lg border border-stone-200 bg-white px-2.5 py-1.5 text-xs outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15"
                            />
                          </div>
                          <div>
                            <label className="mb-0.5 block text-[11px] font-medium text-stone-600">
                              Mạch tay phải
                            </label>
                            <input
                              type="text"
                              value={formData.tcm_pulse_right}
                              onChange={(e) => patch('tcm_pulse_right', e.target.value)}
                              placeholder="Trầm, hoạt, sác..."
                              className="w-full rounded-lg border border-stone-200 bg-white px-2.5 py-1.5 text-xs outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15"
                            />
                          </div>
                        </div>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                      <div>
                        <label className="mb-1 block text-xs font-bold text-stone-800">
                          V. Tóm tắt tứ chẩn
                        </label>
                        <textarea
                          rows={3}
                          value={formData.tcm_four_exam_summary}
                          onChange={(e) => patch('tcm_four_exam_summary', e.target.value)}
                          className="w-full rounded-lg border border-stone-200 px-3 py-2 text-xs outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-xs font-bold text-stone-800">
                          VI. Biện chứng luận trị
                        </label>
                        <textarea
                          rows={3}
                          value={formData.tcm_bien_chung}
                          onChange={(e) => patch('tcm_bien_chung', e.target.value)}
                          className="w-full rounded-lg border border-stone-200 px-3 py-2 text-xs outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15"
                        />
                      </div>
                    </div>

                    {/* VII. CHẨN ĐOÁN YHCT */}
                    <div className="space-y-2.5 rounded-xl border border-emerald-200/80 bg-emerald-50/20 p-4">
                      <p className="text-xs font-bold text-emerald-950">VII. Chẩn đoán YHCT</p>
                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                        {(
                          [
                            ['tcm_diag_benh_danh', '1. Bệnh danh'],
                            ['tcm_diag_bat_cuong', '2. Bát cương'],
                            ['tcm_diag_nguyen_nhan', '3. Nguyên nhân'],
                            ['tcm_diag_tang_phu', '4. Tạng phủ'],
                            ['tcm_diag_kinh_mach', '5. Kinh mạch'],
                            ['tcm_diag_dinh_vi', '6. Định vị bệnh (dinh, vệ, khí, huyết)'],
                          ] as const
                        ).map(([field, lbl]) => (
                          <div key={field}>
                            <label className="mb-1 block text-[11px] font-medium text-stone-600">
                              {lbl}
                            </label>
                            <input
                              type="text"
                              value={formData[field]}
                              onChange={(e) => patch(field, e.target.value)}
                              className="w-full rounded-lg border border-stone-200 bg-white px-2.5 py-1.5 text-xs outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15"
                            />
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                </section>

                {/* CARD C: ĐIỀU TRỊ & TIÊN LƯỢNG */}
                <section className="overflow-hidden rounded-xl border border-stone-200 bg-white shadow-2xs">
                  <div className="flex items-center gap-2 border-b border-amber-100 bg-amber-50/70 px-4 py-2.5">
                    <span className="flex h-5 w-5 items-center justify-center rounded-md bg-amber-600 text-[11px] font-bold text-white">
                      C
                    </span>
                    <h3 className="text-xs font-bold uppercase tracking-wide text-amber-950">
                      ĐIỀU TRỊ &amp; TIÊN LƯỢNG
                    </h3>
                  </div>

                  <div className="space-y-4 p-4">
                    <div>
                      <label className="mb-1 block text-xs font-semibold text-stone-700">
                        I.1. Pháp điều trị (YHCT)
                      </label>
                      <input
                        type="text"
                        value={formData.tcm_treatment_principle}
                        onChange={(e) => patch('tcm_treatment_principle', e.target.value)}
                        placeholder="VD: Khu phong tán hàn, thông kinh hoạt lạc..."
                        className="w-full rounded-lg border border-stone-200 px-3 py-2 text-xs outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15"
                      />
                    </div>
                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                      <div>
                        <label className="mb-1 block text-xs font-semibold text-stone-700">
                          I.2. Phương dược
                        </label>
                        <textarea
                          rows={3}
                          value={formData.tcm_herbal_method}
                          onChange={(e) => patch('tcm_herbal_method', e.target.value)}
                          placeholder="Bài thuốc, thành phần, cách dùng..."
                          className="w-full rounded-lg border border-stone-200 px-3 py-2 text-xs outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-xs font-semibold text-stone-700">
                          I.2. Phương pháp điều trị không dùng thuốc
                        </label>
                        <textarea
                          rows={3}
                          value={formData.tcm_non_drug_method}
                          onChange={(e) => patch('tcm_non_drug_method', e.target.value)}
                          placeholder="Châm cứu, xoa bóp bấm huyệt, cứu ngải, giác hơi..."
                          className="w-full rounded-lg border border-stone-200 px-3 py-2 text-xs outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15"
                        />
                      </div>
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-semibold text-stone-700">
                        II. Y học hiện đại — Hướng điều trị (phương pháp, chế độ dinh dưỡng, chăm sóc)
                      </label>
                      <textarea
                        rows={2}
                        value={formData.modern_treatment_direction}
                        onChange={(e) => patch('modern_treatment_direction', e.target.value)}
                        className="w-full rounded-lg border border-stone-200 px-3 py-2 text-xs outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-semibold text-stone-700">
                        III. Dự hậu (Tiên lượng)
                      </label>
                      <input
                        type="text"
                        value={formData.prognosis}
                        onChange={(e) => patch('prognosis', e.target.value)}
                        className="w-full rounded-lg border border-stone-200 px-3 py-2 text-xs outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15"
                      />
                    </div>
                  </div>
                </section>

                {/* PHẦN CHỮ KÝ PHẦN II */}
                <section className="rounded-xl border border-stone-200 bg-white px-6 py-7 shadow-2xs">
                  <div className="mb-6 border-t border-dashed border-stone-200" />
                  <div className="flex justify-center sm:justify-end">
                    <div className="flex w-full max-w-xs flex-col items-center text-center">
                      <div className="mb-1.5 flex items-center justify-center gap-1.5 text-[11px] italic text-stone-500">
                        <span>Ngày giờ ký:</span>
                        <input
                          type="datetime-local"
                          value={formData.part2_sign_datetime}
                          onChange={(e) => patch('part2_sign_datetime', e.target.value)}
                          className="rounded-md border border-stone-200 bg-stone-50/70 px-2 py-0.5 text-[11px] not-italic text-stone-700 outline-none focus:border-emerald-600"
                        />
                      </div>
                      <p className="text-xs font-bold text-stone-800">
                        Thầy thuốc khám bệnh, chữa bệnh
                      </p>
                      <p className="mt-0.5 text-[11px] italic text-stone-400">(Ký, ghi rõ họ tên)</p>
                      <div className="my-2 flex h-14 w-full items-center justify-center">
                        {treatingDoctorSig && (
                          <img
                            src={treatingDoctorSig.signature_data_url}
                            alt={`Chữ ký ${treatingDoctorSig.doctor_name}`}
                            className="max-h-13 max-w-[160px] object-contain mix-blend-multiply"
                          />
                        )}
                      </div>
                      <input
                        type="text"
                        value={formData.treating_doctor_name}
                        onChange={(e) => patch('treating_doctor_name', e.target.value)}
                        placeholder={treatingDoctorSig?.doctor_name || 'Nhập họ tên Thầy thuốc...'}
                        className="w-full max-w-[280px] rounded-lg border border-stone-200 px-3 py-2 text-center text-xs outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15"
                      />
                    </div>
                  </div>
                </section>
              </div>
            )}

            {/* ===================== TAB 3: PHẦN III - TỔNG KẾT RA VIỆN ===================== */}
            {activeTab === 'part3' && (
              <div className="space-y-5">
                <section className="overflow-hidden rounded-xl border border-stone-200 bg-white shadow-2xs">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-100 bg-emerald-50/60 px-4 py-2.5">
                    <div className="flex items-center gap-2">
                      <span className="flex h-5 w-5 items-center justify-center rounded-md bg-emerald-700 text-[11px] font-bold text-white">
                        III
                      </span>
                      <h3 className="text-xs font-bold uppercase tracking-wide text-emerald-900">
                        TỔNG KẾT BỆNH ÁN RA VIỆN
                      </h3>
                    </div>
                  </div>

                  <div className="space-y-4 p-4">
                    <div>
                      <label className="mb-1 block text-xs font-bold text-stone-800">
                        1. Lý do vào viện
                      </label>
                      <input
                        type="text"
                        value={formData.summary_reason}
                        onChange={(e) => patch('summary_reason', e.target.value)}
                        placeholder={formData.reason_for_visit || 'Để trống sẽ tự lấy từ Phần II'}
                        className="w-full rounded-lg border border-stone-200 px-3 py-2 text-xs outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15"
                      />
                    </div>
                    <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                      <div>
                        <label className="mb-1 block text-xs font-bold text-stone-800">
                          2. Quá trình bệnh lý và diễn biến lâm sàng
                        </label>
                        <textarea
                          rows={4}
                          value={formData.summary_clinical_course}
                          onChange={(e) => patch('summary_clinical_course', e.target.value)}
                          className="w-full rounded-lg border border-stone-200 px-3 py-2 text-xs outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-xs font-bold text-stone-800">
                          3. Kết quả xét nghiệm cận lâm sàng
                        </label>
                        <textarea
                          rows={4}
                          value={formData.summary_paraclinical}
                          onChange={(e) => patch('summary_paraclinical', e.target.value)}
                          placeholder={formData.paraclinical_summary || 'Để trống sẽ tự lấy từ Phần II'}
                          className="w-full rounded-lg border border-stone-200 px-3 py-2 text-xs outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15"
                        />
                      </div>
                    </div>

                    {/* 4. Chẩn đoán vào viện */}
                    <div className="space-y-2.5 rounded-xl border border-stone-200 bg-stone-50/50 p-3.5">
                      <p className="text-xs font-bold text-stone-800">4. Chẩn đoán vào viện</p>
                      <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
                        <div className="space-y-2.5 rounded-xl border border-sky-200/80 bg-white p-3">
                          <p className="text-[11px] font-bold uppercase text-sky-900">
                            Y học hiện đại (ICD-10)
                          </p>
                          <IcdCodePairInput
                            label="Bệnh chính"
                            catalogType="ICD10"
                            multi
                            textValue={formData.yhhd_exam_main}
                            codeValue={formData.yhhd_exam_main_code}
                            onChangeText={(v) => patch('yhhd_exam_main', v)}
                            onChangeCode={(v) => patch('yhhd_exam_main_code', v)}
                          />
                          <IcdCodePairInput
                            label="Bệnh kèm theo"
                            catalogType="ICD10"
                            multi
                            textValue={formData.yhhd_exam_sub}
                            codeValue={formData.yhhd_exam_sub_code}
                            onChangeText={(v) => patch('yhhd_exam_sub', v)}
                            onChangeCode={(v) => patch('yhhd_exam_sub_code', v)}
                          />
                        </div>
                        <div className="space-y-2.5 rounded-xl border border-emerald-200/80 bg-white p-3">
                          <p className="text-[11px] font-bold uppercase text-emerald-900">
                            Y học cổ truyền (ICDYHCT)
                          </p>
                          <IcdCodePairInput
                            label="Bệnh chính"
                            catalogType="ICDYHCT"
                            multi
                            textValue={formData.yhct_exam_main}
                            codeValue={formData.yhct_exam_main_code}
                            onChangeText={(v) => patch('yhct_exam_main', v)}
                            onChangeCode={(v) => patch('yhct_exam_main_code', v)}
                          />
                          <IcdCodePairInput
                            label="Bệnh kèm theo"
                            catalogType="ICDYHCT"
                            multi
                            textValue={formData.yhct_exam_sub}
                            codeValue={formData.yhct_exam_sub_code}
                            onChangeText={(v) => patch('yhct_exam_sub', v)}
                            onChangeCode={(v) => patch('yhct_exam_sub_code', v)}
                          />
                        </div>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                      <div>
                        <label className="mb-1 block text-xs font-bold text-stone-800">
                          5. Phương pháp điều trị — YHHĐ
                        </label>
                        <input
                          type="text"
                          value={formData.summary_yhhd_method}
                          onChange={(e) => patch('summary_yhhd_method', e.target.value)}
                          className="w-full rounded-lg border border-stone-200 px-3 py-2 text-xs outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-xs font-bold text-stone-800">
                          5. Phương pháp điều trị — YHCT
                        </label>
                        <input
                          type="text"
                          value={formData.summary_yhct_method}
                          onChange={(e) => patch('summary_yhct_method', e.target.value)}
                          className="w-full rounded-lg border border-stone-200 px-3 py-2 text-xs outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15"
                        />
                      </div>
                    </div>

                    {/* 6. Kết quả điều trị */}
                    <div>
                      <label className="mb-1.5 block text-xs font-bold text-stone-800">
                        6. Kết quả điều trị
                      </label>
                      <div className="flex flex-wrap items-center gap-2">
                        {(
                          [
                            ['', 'Chưa kết thúc'],
                            ['1', '1. Khỏi'],
                            ['2', '2. Đỡ'],
                            ['3', '3. Không thay đổi'],
                            ['4', '4. Nặng hơn'],
                            ['5', '5. Tử vong'],
                          ] as const
                        ).map(([val, lbl]) => {
                          const active = formData.treatment_outcome === val
                          return (
                            <button
                              key={val || 'none'}
                              type="button"
                              onClick={() => patch('treatment_outcome', val)}
                              className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition ${
                                active
                                  ? 'border-emerald-600 bg-emerald-50 text-emerald-800 shadow-2xs'
                                  : 'border-stone-200 bg-white text-stone-600 hover:border-stone-300 hover:bg-stone-50'
                              }`}
                            >
                              {lbl}
                            </button>
                          )
                        })}
                      </div>
                    </div>

                    {/* 7. Chẩn đoán ra viện */}
                    <div className="space-y-2.5 rounded-xl border border-stone-200 bg-stone-50/50 p-3.5">
                      <p className="text-xs font-bold text-stone-800">7. Chẩn đoán ra viện</p>
                      <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
                        <div className="space-y-2.5 rounded-xl border border-sky-200/80 bg-white p-3">
                          <p className="text-[11px] font-bold uppercase text-sky-900">
                            Y học hiện đại (ICD-10)
                          </p>
                          <IcdCodePairInput
                            label="Bệnh chính"
                            catalogType="ICD10"
                            multi
                            textValue={formData.yhhd_discharge_main}
                            codeValue={formData.yhhd_discharge_main_code}
                            onChangeText={(v) => patch('yhhd_discharge_main', v)}
                            onChangeCode={(v) => patch('yhhd_discharge_main_code', v)}
                          />
                          <IcdCodePairInput
                            label="Bệnh kèm theo"
                            catalogType="ICD10"
                            multi
                            textValue={formData.yhhd_discharge_sub}
                            codeValue={formData.yhhd_discharge_sub_code}
                            onChangeText={(v) => patch('yhhd_discharge_sub', v)}
                            onChangeCode={(v) => patch('yhhd_discharge_sub_code', v)}
                          />
                        </div>
                        <div className="space-y-2.5 rounded-xl border border-emerald-200/80 bg-white p-3">
                          <p className="text-[11px] font-bold uppercase text-emerald-900">
                            Y học cổ truyền (ICDYHCT)
                          </p>
                          <IcdCodePairInput
                            label="Bệnh chính"
                            catalogType="ICDYHCT"
                            multi
                            textValue={formData.yhct_discharge_main}
                            codeValue={formData.yhct_discharge_main_code}
                            onChangeText={(v) => patch('yhct_discharge_main', v)}
                            onChangeCode={(v) => patch('yhct_discharge_main_code', v)}
                          />
                          <IcdCodePairInput
                            label="Bệnh kèm theo"
                            catalogType="ICDYHCT"
                            multi
                            textValue={formData.yhct_discharge_sub}
                            codeValue={formData.yhct_discharge_sub_code}
                            onChangeText={(v) => patch('yhct_discharge_sub', v)}
                            onChangeCode={(v) => patch('yhct_discharge_sub_code', v)}
                          />
                        </div>
                      </div>
                    </div>

                    <div>
                      <label className="mb-1 block text-xs font-bold text-stone-800">
                        8. Tình trạng người bệnh khi ra viện
                      </label>
                      <textarea
                        rows={2}
                        value={formData.summary_discharge_condition}
                        onChange={(e) => patch('summary_discharge_condition', e.target.value)}
                        className="w-full rounded-lg border border-stone-200 px-3 py-2 text-xs outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-bold text-stone-800">
                        9. Hướng điều trị và các chế độ tiếp
                      </label>
                      <textarea
                        rows={2}
                        value={formData.summary_next_plan}
                        onChange={(e) => patch('summary_next_plan', e.target.value)}
                        className="w-full rounded-lg border border-stone-200 px-3 py-2 text-xs outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15"
                      />
                    </div>
                  </div>
                </section>

                {/* PHẦN CHỮ KÝ PHẦN III */}
                <section className="rounded-xl border border-stone-200 bg-white px-6 py-7 shadow-2xs">
                  <div className="mb-6 border-t border-dashed border-stone-200" />
                  <div className="flex justify-center sm:justify-end">
                    <div className="flex w-full max-w-xs flex-col items-center text-center">
                      <div className="mb-1.5 flex items-center justify-center gap-1.5 text-[11px] italic text-stone-500">
                        <span>Ngày ký:</span>
                        <input
                          type="date"
                          value={formData.summary_sign_date}
                          onChange={(e) => patch('summary_sign_date', e.target.value)}
                          className="rounded-md border border-stone-200 bg-stone-50/70 px-2 py-0.5 text-[11px] not-italic text-stone-700 outline-none focus:border-emerald-600"
                        />
                      </div>
                      <p className="text-xs font-bold text-stone-800">
                        Thầy thuốc khám bệnh, chữa bệnh
                      </p>
                      <p className="mt-0.5 text-[11px] italic text-stone-400">(Ký, ghi rõ họ tên)</p>
                      <div className="my-2 flex h-14 w-full items-center justify-center">
                        {treatingDoctorSig && (
                          <img
                            src={treatingDoctorSig.signature_data_url}
                            alt={`Chữ ký ${treatingDoctorSig.doctor_name}`}
                            className="max-h-13 max-w-[160px] object-contain mix-blend-multiply"
                          />
                        )}
                      </div>
                      <input
                        type="text"
                        value={formData.treating_doctor_name}
                        onChange={(e) => patch('treating_doctor_name', e.target.value)}
                        placeholder={treatingDoctorSig?.doctor_name || 'Nhập họ tên Thầy thuốc...'}
                        className="w-full max-w-[280px] rounded-lg border border-stone-200 px-3 py-2 text-center text-xs outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15"
                      />
                    </div>
                  </div>
                </section>
              </div>
            )}

            {/* ===================== TAB 4: PHIẾU ĐIỀU TRỊ YHCT ===================== */}
            {activeTab === 'sheet' && (
              <div className="space-y-4">
                <div className="flex flex-wrap items-end justify-between gap-3 rounded-xl border border-stone-200 bg-white p-4 shadow-2xs">
                  <div className="flex flex-wrap items-center gap-3">
                    <div>
                      <label className="mb-1 block text-xs font-medium text-stone-700">Tờ số</label>
                      <input
                        type="text"
                        value={formData.sheet_number}
                        onChange={(e) => patch('sheet_number', e.target.value)}
                        className="w-20 rounded-lg border border-stone-200 bg-white px-2.5 py-1.5 text-xs outline-none focus:border-emerald-600"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-medium text-stone-700">Giường</label>
                      <input
                        type="text"
                        value={formData.bed}
                        onChange={(e) => patch('bed', e.target.value)}
                        className="w-24 rounded-lg border border-stone-200 bg-white px-2.5 py-1.5 text-xs outline-none focus:border-emerald-600"
                      />
                    </div>
                  </div>

                  <span className="rounded-full bg-emerald-50 px-3 py-1 text-xs font-medium text-emerald-800 ring-1 ring-emerald-200/80">
                    Tự động đồng bộ từ Phiếu điều trị ({treatmentSheets.length} ngày)
                  </span>
                </div>

                <div className="overflow-x-auto rounded-xl border border-stone-200 bg-white shadow-2xs">
                  <table className="w-full min-w-[700px] border-collapse text-left text-xs">
                    <thead>
                      <tr className="border-b border-stone-200 bg-stone-50 font-semibold text-stone-700">
                        <th className="w-36 px-3.5 py-2.5">NGÀY GIỜ</th>
                        <th className="w-[42%] px-3.5 py-2.5">DIỄN BIẾN BỆNH</th>
                        <th className="px-3.5 py-2.5">CHỈ ĐỊNH ĐIỀU TRỊ</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-stone-100">
                      {treatmentSheets.length === 0 ? (
                        <tr>
                          <td colSpan={3} className="px-4 py-10 text-center text-stone-500">
                            Chưa có dữ liệu diễn biến điều trị từ tab <strong>Phiếu điều trị</strong>.
                          </td>
                        </tr>
                      ) : (
                        treatmentSheets.map((row) => (
                          <tr key={row.id} className="align-top hover:bg-stone-50/60">
                            <td className="whitespace-pre-line px-3.5 py-3 font-mono text-[11.5px] font-medium text-stone-700">
                              {row.date_time}
                            </td>
                            <td className="whitespace-pre-line px-3.5 py-3 leading-relaxed text-stone-800">
                              {row.progression}
                            </td>
                            <td className="whitespace-pre-line px-3.5 py-3 leading-relaxed text-stone-800">
                              {row.orders}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Dedicated clean A4 Print Portal */}
      {printMode &&
        createPortal(
          <div className="print-prescription-portal print-a4-sheet bg-white text-black">
            {printMode === 'chart' ? (
              <OutpatientChartPrint
                patient={patient}
                clinic={clinic}
                profile={profile}
                chartNumber={chartNumber}
                archiveNumber={archiveNumber}
                department={department}
                room={room}
                formData={formData}
                treatmentSheets={treatmentSheets}
              />
            ) : (
              <TreatmentSheetPrint
                patient={patient}
                clinic={clinic}
                profile={profile}
                chartNumber={chartNumber}
                archiveNumber={archiveNumber}
                department={department}
                room={room}
                formData={formData}
                treatmentSheets={treatmentSheets}
              />
            )}
          </div>,
          document.body
        )}
    </div>
  )
}
