import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  ClipboardPlus,
  Plus,
  Printer,
  Save,
  Search,
  Trash2,
  X,
} from 'lucide-react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../contexts/AuthContext'
import { formatDateTime } from '../lib/format'
import {
  loadIcd10Catalog,
  loadIcdYhctCatalog,
  searchCatalogDiseases,
} from '../lib/icd10Catalog'
import type { CatalogDiseaseItem, DiseaseCatalogType } from '../lib/icd10Catalog'
import { OutpatientChartPrint, TreatmentSheetPrint } from './OutpatientChartPrint'
import type {
  MedicalRecord,
  OutpatientMedicalChart,
  Patient,
  PillPrescriptionItem,
  PrescriptionItem,
  RecordTreatment,
} from '../types/database'
import {
  OUTCOME_LABELS,
  createDefaultChartFormData,
  normalizeChartFormData,
  normalizeTreatmentSheets,
} from '../types/medicalChart'
import type { OutpatientChartFormData, TreatmentSheetEntry } from '../types/medicalChart'

interface LinkedVisitRecord extends MedicalRecord {
  prescription_items: PrescriptionItem[]
  pill_prescription_items: PillPrescriptionItem[]
  record_treatments: RecordTreatment[]
}

interface OutpatientChartModalProps {
  open: boolean
  patient: Patient
  chart: OutpatientMedicalChart | null
  patientRecords: LinkedVisitRecord[]
  onClose: () => void
  onSaved: () => void
  onNotify: (message: string, type?: 'success' | 'error') => void
}

type EditorTab = 'part1' | 'part2a' | 'part2bc' | 'part3' | 'sheet'

const TABS: { key: EditorTab; label: string }[] = [
  { key: 'part1', label: 'Phần I: Phần chung' },
  { key: 'part2a', label: 'Phần II-A: YHHĐ' },
  { key: 'part2bc', label: 'Phần II-B & C: YHCT & Điều trị' },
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
                    className={`flex w-full items-start gap-2 px-2.5 py-1.5 text-left text-xs ${
                      checked ? 'bg-sky-50 font-semibold text-sky-900' : 'hover:bg-emerald-50'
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

export function OutpatientChartModal({
  open,
  patient,
  chart,
  patientRecords,
  onClose,
  onSaved,
  onNotify,
}: OutpatientChartModalProps) {
  const { user, clinic, profile } = useAuth()
  const [activeTab, setActiveTab] = useState<EditorTab>('part1')
  const [chartNumber, setChartNumber] = useState('')
  const [archiveNumber, setArchiveNumber] = useState('')
  const [department, setDepartment] = useState('Khám bệnh')
  const [room, setRoom] = useState('PK01')
  const [status, setStatus] = useState<'Đang điều trị' | 'Đã kết thúc'>('Đang điều trị')
  const [formData, setFormData] = useState<OutpatientChartFormData>(() =>
    createDefaultChartFormData(patient, profile?.full_name)
  )
  const [treatmentSheets, setTreatmentSheets] = useState<TreatmentSheetEntry[]>([])
  const [saving, setSaving] = useState(false)
  const [printMode, setPrintMode] = useState<'chart' | 'sheet' | null>(null)

  useEffect(() => {
    if (!open) return
    setActiveTab('part1')
    if (chart) {
      setChartNumber(chart.chart_number)
      setArchiveNumber(chart.archive_number ?? '')
      setDepartment(chart.department || 'Khám bệnh')
      setRoom(chart.room || 'PK01')
      setStatus(chart.status === 'Đã kết thúc' ? 'Đã kết thúc' : 'Đang điều trị')
      setFormData(normalizeChartFormData(chart.form_data, patient, profile?.full_name))
      setTreatmentSheets(normalizeTreatmentSheets(chart.treatment_sheets))
    } else {
      setChartNumber(generateChartNumber())
      setArchiveNumber('')
      setDepartment('Khám bệnh')
      setRoom('PK01')
      setStatus('Đang điều trị')
      setFormData(createDefaultChartFormData(patient, profile?.full_name))
      setTreatmentSheets([])
    }
  }, [open, chart, patient, profile?.full_name])

  // Trigger clean A4 print portal when user clicks Print Chart or Print Treatment Sheet
  useEffect(() => {
    if (!printMode) return
    document.body.classList.add('printing-prescription')

    const pageStyle = document.createElement('style')
    pageStyle.id = 'dynamic-chart-print-page-size'
    pageStyle.textContent = '@page { size: A4 portrait; margin: 0; }'
    document.head.appendChild(pageStyle)

    const cleanup = () => {
      document.body.classList.remove('printing-prescription')
      pageStyle.remove()
    }

    const handleAfterPrint = () => {
      cleanup()
      setPrintMode(null)
    }

    window.addEventListener('afterprint', handleAfterPrint)
    const timer = window.setTimeout(() => {
      window.print()
    }, 120)

    return () => {
      window.clearTimeout(timer)
      window.removeEventListener('afterprint', handleAfterPrint)
      cleanup()
    }
  }, [printMode])

  if (!open) return null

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

  const addSheetRow = () => {
    const now = new Date()
    const pad = (n: number) => String(n).padStart(2, '0')
    const dt = `${pad(now.getDate())}/${pad(now.getMonth() + 1)}/${now.getFullYear()}\n${pad(now.getHours())}:${pad(now.getMinutes())}`
    setTreatmentSheets((prev) => [
      ...prev,
      { id: `row-${Date.now()}-${Math.random()}`, date_time: dt, progression: '', orders: '' },
    ])
  }

  const updateSheetRow = (idx: number, field: keyof TreatmentSheetEntry, val: string) => {
    setTreatmentSheets((prev) =>
      prev.map((row, i) => (i === idx ? { ...row, [field]: val } : row))
    )
  }

  const removeSheetRow = (idx: number) => {
    setTreatmentSheets((prev) => prev.filter((_, i) => i !== idx))
  }

  const handlePullFromVisits = () => {
    if (patientRecords.length === 0) {
      onNotify('Bệnh nhân chưa có phiếu chỉ định nào để đồng bộ.', 'error')
      return
    }
    const pulled: TreatmentSheetEntry[] = [...patientRecords]
      .reverse()
      .map((rec) => {
        const progParts = [
          rec.symptoms ? `Triệu chứng: ${rec.symptoms}` : '',
          rec.tongue_pulse ? `Lưỡi/Mạch: ${rec.tongue_pulse}` : '',
          rec.tcm_diagnosis ? `Chẩn đoán: ${rec.tcm_diagnosis}` : '',
        ].filter(Boolean)

        const orderParts: string[] = []
        for (const rt of rec.record_treatments ?? []) {
          orderParts.push(`- ${rt.treatment_name} (${rt.sessions} lần)`)
        }
        if ((rec.prescription_items?.length ?? 0) > 0 && rec.dosage_days > 0) {
          const herbs = rec.prescription_items
            .map((h) => `${h.herb_name} ${h.dosage_grams}g`)
            .join(', ')
          orderParts.push(
            `- Thuốc thang (${rec.dosage_days} thang${rec.formula_name ? ` - ${rec.formula_name}` : ''}): ${herbs}`
          )
        }
        for (const p of rec.pill_prescription_items ?? []) {
          orderParts.push(
            `- ${p.medicine_name} (${p.quantity})${p.usage_instructions ? `: ${p.usage_instructions}` : ''}`
          )
        }
        if (rec.notes) {
          orderParts.push(`Lời dặn: ${rec.notes}`)
        }

        return {
          id: `visit-${rec.id}`,
          date_time: formatDateTime(rec.visit_date),
          progression: progParts.join('\n') || 'Tái khám theo liệu trình.',
          orders: orderParts.join('\n') || 'Theo dõi tiếp.',
        }
      })

    setTreatmentSheets(pulled)
    onNotify(`Đã đồng bộ ${pulled.length} lượt khám từ Phiếu chỉ định vào Phiếu điều trị.`)
  }

  const handleSave = async () => {
    if (!user) return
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

      if (chart) {
        const { error } = await supabase
          .from('outpatient_medical_charts')
          .update(payload)
          .eq('id', chart.id)
        if (error) throw error
        onNotify('Đã lưu cập nhật Bệnh án ngoại trú YHCT.')
      } else {
        const { error } = await supabase
          .from('outpatient_medical_charts')
          .insert({ ...payload, user_id: user.id })
        if (error) throw error
        onNotify('Đã lập Bệnh án ngoại trú YHCT mới thành công!')
      }
      onSaved()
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
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-stone-950/55 p-2 sm:p-4">
      <div className="flex max-h-[95vh] w-full max-w-6xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl ring-1 ring-stone-200">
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
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleSave()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-700 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-60"
            >
              <Save className="h-3.5 w-3.5" />
              {saving ? 'Đang lưu...' : 'Lưu bệnh án'}
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Đóng"
              className="rounded-xl p-1.5 text-stone-500 hover:bg-stone-200/70"
            >
              <X className="h-5 w-5" />
            </button>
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
        <div className="flex-1 overflow-y-auto p-4 sm:p-6">
          {/* ===================== TAB 1: PHẦN I - PHẦN CHUNG ===================== */}
          {activeTab === 'part1' && (
            <div className="space-y-6">
              {/* Header Info */}
              <div className="grid grid-cols-1 gap-3 rounded-xl border border-stone-200 bg-stone-50/70 p-4 sm:grid-cols-6">
                <div className="sm:col-span-2">
                  <label className="mb-1 block text-xs font-medium text-stone-700">
                    Đơn vị chủ quản
                  </label>
                  <input
                    type="text"
                    value={formData.managing_unit}
                    onChange={(e) => patch('managing_unit', e.target.value)}
                    className="w-full rounded-lg border border-stone-200 bg-white px-2.5 py-1.5 text-xs outline-none focus:border-emerald-600"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-stone-700">Khoa</label>
                  <input
                    type="text"
                    value={department}
                    onChange={(e) => setDepartment(e.target.value)}
                    className="w-full rounded-lg border border-stone-200 bg-white px-2.5 py-1.5 text-xs outline-none focus:border-emerald-600"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-stone-700">Buồng</label>
                  <input
                    type="text"
                    value={room}
                    onChange={(e) => setRoom(e.target.value)}
                    className="w-full rounded-lg border border-stone-200 bg-white px-2.5 py-1.5 text-xs outline-none focus:border-emerald-600"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-stone-700">
                    Số vào viện
                  </label>
                  <input
                    type="text"
                    value={chartNumber}
                    onChange={(e) => setChartNumber(e.target.value)}
                    className="w-full rounded-lg border border-stone-200 bg-white px-2.5 py-1.5 font-mono text-xs outline-none focus:border-emerald-600"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-stone-700">
                    Trạng thái BA
                  </label>
                  <select
                    value={status}
                    onChange={(e) =>
                      setStatus(e.target.value as 'Đang điều trị' | 'Đã kết thúc')
                    }
                    className="w-full rounded-lg border border-stone-200 bg-white px-2.5 py-1.5 text-xs outline-none focus:border-emerald-600"
                  >
                    <option value="Đang điều trị">Đang điều trị</option>
                    <option value="Đã kết thúc">Đã kết thúc</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-stone-700">Mã YT</label>
                  <input
                    type="text"
                    value={formData.medical_id}
                    onChange={(e) => patch('medical_id', e.target.value)}
                    className="w-full rounded-lg border border-stone-200 bg-white px-2.5 py-1.5 font-mono text-xs outline-none focus:border-emerald-600"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-stone-700">
                    Số lưu trữ
                  </label>
                  <input
                    type="text"
                    value={archiveNumber}
                    onChange={(e) => setArchiveNumber(e.target.value)}
                    className="w-full rounded-lg border border-stone-200 bg-white px-2.5 py-1.5 font-mono text-xs outline-none focus:border-emerald-600"
                  />
                </div>
              </div>

              {/* I. HÀNH CHÍNH */}
              <div className="space-y-3">
                <h3 className="text-xs font-bold uppercase tracking-wide text-emerald-800">
                  I. HÀNH CHÍNH
                </h3>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
                  <div>
                    <label className="mb-1 block text-xs font-medium text-stone-700">
                      4. Nghề nghiệp
                    </label>
                    <input
                      type="text"
                      value={formData.occupation}
                      onChange={(e) => patch('occupation', e.target.value)}
                      className="w-full rounded-lg border border-stone-200 px-2.5 py-1.5 text-xs outline-none focus:border-emerald-600"
                    />
                  </div>
                  <div className="flex gap-1.5">
                    <div className="flex-1">
                      <label className="mb-1 block text-xs font-medium text-stone-700">
                        5. Dân tộc
                      </label>
                      <input
                        type="text"
                        value={formData.ethnicity}
                        onChange={(e) => patch('ethnicity', e.target.value)}
                        className="w-full rounded-lg border border-stone-200 px-2.5 py-1.5 text-xs outline-none focus:border-emerald-600"
                      />
                    </div>
                    <div className="w-16">
                      <label className="mb-1 block text-xs font-medium text-stone-700">Mã</label>
                      <input
                        type="text"
                        maxLength={2}
                        value={formData.ethnicity_code}
                        onChange={(e) => patch('ethnicity_code', e.target.value)}
                        className="w-full rounded-lg border border-stone-200 px-2 py-1.5 font-mono text-xs outline-none focus:border-emerald-600"
                      />
                    </div>
                  </div>
                  <div className="flex gap-1.5">
                    <div className="flex-1">
                      <label className="mb-1 block text-xs font-medium text-stone-700">
                        6. Quốc tịch
                      </label>
                      <input
                        type="text"
                        value={formData.nationality}
                        onChange={(e) => patch('nationality', e.target.value)}
                        className="w-full rounded-lg border border-stone-200 px-2.5 py-1.5 text-xs outline-none focus:border-emerald-600"
                      />
                    </div>
                    <div className="w-16">
                      <label className="mb-1 block text-xs font-medium text-stone-700">Mã</label>
                      <input
                        type="text"
                        maxLength={2}
                        value={formData.nationality_code}
                        onChange={(e) => patch('nationality_code', e.target.value)}
                        className="w-full rounded-lg border border-stone-200 px-2 py-1.5 font-mono text-xs outline-none focus:border-emerald-600"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-stone-700">
                      8. Nơi làm việc
                    </label>
                    <input
                      type="text"
                      value={formData.workplace}
                      onChange={(e) => patch('workplace', e.target.value)}
                      className="w-full rounded-lg border border-stone-200 px-2.5 py-1.5 text-xs outline-none focus:border-emerald-600"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-5">
                  <div>
                    <label className="mb-1 block text-xs font-medium text-stone-700">
                      7. Số nhà
                    </label>
                    <input
                      type="text"
                      value={formData.house_number}
                      onChange={(e) => patch('house_number', e.target.value)}
                      className="w-full rounded-lg border border-stone-200 px-2.5 py-1.5 text-xs outline-none focus:border-emerald-600"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-stone-700">
                      Thôn, phố
                    </label>
                    <input
                      type="text"
                      value={formData.hamlet_street}
                      onChange={(e) => patch('hamlet_street', e.target.value)}
                      className="w-full rounded-lg border border-stone-200 px-2.5 py-1.5 text-xs outline-none focus:border-emerald-600"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-stone-700">
                      Xã, phường
                    </label>
                    <input
                      type="text"
                      value={formData.ward_commune}
                      onChange={(e) => patch('ward_commune', e.target.value)}
                      className="w-full rounded-lg border border-stone-200 px-2.5 py-1.5 text-xs outline-none focus:border-emerald-600"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-stone-700">
                      Huyện (Q, Tx, Tp)
                    </label>
                    <input
                      type="text"
                      value={formData.district}
                      onChange={(e) => patch('district', e.target.value)}
                      className="w-full rounded-lg border border-stone-200 px-2.5 py-1.5 text-xs outline-none focus:border-emerald-600"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-stone-700">
                      Tỉnh, thành phố
                    </label>
                    <input
                      type="text"
                      value={formData.province}
                      onChange={(e) => patch('province', e.target.value)}
                      className="w-full rounded-lg border border-stone-200 px-2.5 py-1.5 text-xs outline-none focus:border-emerald-600"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
                  <div>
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
                      className="w-full rounded-lg border border-stone-200 bg-white px-2.5 py-1.5 text-xs outline-none focus:border-emerald-600"
                    >
                      <option value="">-- Chọn --</option>
                      <option value="1">1. BHYT</option>
                      <option value="2">2. Thu phí</option>
                      <option value="3">3. Miễn</option>
                      <option value="4">4. Khác</option>
                    </select>
                  </div>
                  <div className="sm:col-span-2">
                    <label className="mb-1 block text-xs font-medium text-stone-700">
                      10. Số thẻ BHYT
                    </label>
                    <input
                      type="text"
                      value={formData.bhyt_number}
                      onChange={(e) => patch('bhyt_number', e.target.value.toUpperCase())}
                      placeholder="VD: DN479..."
                      className="w-full rounded-lg border border-stone-200 px-2.5 py-1.5 font-mono text-xs uppercase outline-none focus:border-emerald-600"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-stone-700">
                      BHYT có giá trị từ ngày
                    </label>
                    <input
                      type="date"
                      value={formData.bhyt_valid_from}
                      onChange={(e) => patch('bhyt_valid_from', e.target.value)}
                      className="w-full rounded-lg border border-stone-200 px-2.5 py-1.5 text-xs outline-none focus:border-emerald-600"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <div className="sm:col-span-2">
                    <label className="mb-1 block text-xs font-medium text-stone-700">
                      12. Họ tên, địa chỉ thân nhân khi cần báo tin
                    </label>
                    <input
                      type="text"
                      value={formData.relative_info}
                      onChange={(e) => patch('relative_info', e.target.value)}
                      className="w-full rounded-lg border border-stone-200 px-2.5 py-1.5 text-xs outline-none focus:border-emerald-600"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-stone-700">
                      SĐT thân nhân
                    </label>
                    <input
                      type="text"
                      value={formData.relative_phone}
                      onChange={(e) => patch('relative_phone', e.target.value)}
                      className="w-full rounded-lg border border-stone-200 px-2.5 py-1.5 text-xs outline-none focus:border-emerald-600"
                    />
                  </div>
                </div>
              </div>

              {/* II. QUẢN LÝ NGƯỜI BỆNH */}
              <div className="space-y-3 border-t border-stone-200 pt-4">
                <h3 className="text-xs font-bold uppercase tracking-wide text-emerald-800">
                  II. QUẢN LÝ NGƯỜI BỆNH
                </h3>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
                  <div>
                    <label className="mb-1 block text-xs font-medium text-stone-700">
                      13. Thời gian vào viện
                    </label>
                    <input
                      type="datetime-local"
                      value={formData.admission_time}
                      onChange={(e) => patch('admission_time', e.target.value)}
                      className="w-full rounded-lg border border-stone-200 px-2.5 py-1.5 text-xs outline-none focus:border-emerald-600"
                    />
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
                      className="w-full rounded-lg border border-stone-200 bg-white px-2.5 py-1.5 text-xs outline-none focus:border-emerald-600"
                    >
                      <option value="">-- Chọn --</option>
                      <option value="1">1. Cơ quan y tế</option>
                      <option value="2">2. Tự đến</option>
                      <option value="3">3. Khác</option>
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-stone-700">
                      16. Vào khoa
                    </label>
                    <input
                      type="text"
                      value={formData.enter_dept_name}
                      onChange={(e) => patch('enter_dept_name', e.target.value)}
                      className="w-full rounded-lg border border-stone-200 px-2.5 py-1.5 text-xs outline-none focus:border-emerald-600"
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
                      className="w-full rounded-lg border border-stone-200 px-2.5 py-1.5 text-xs outline-none focus:border-emerald-600"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-5">
                  <label className="flex items-center gap-2 pt-4 text-xs font-medium text-stone-700">
                    <input
                      type="checkbox"
                      checked={formData.direct_to_exam}
                      onChange={(e) => patch('direct_to_exam', e.target.checked)}
                      className="h-4 w-4 rounded border-stone-300 text-emerald-700"
                    />
                    14. Trực tiếp Khoa KB
                  </label>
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
                      className="w-full rounded-lg border border-stone-200 bg-white px-2.5 py-1.5 text-xs outline-none focus:border-emerald-600"
                    >
                      <option value="">Không</option>
                      <option value="1">1. Chuyển đến</option>
                      <option value="2">2. Chuyển đi</option>
                      <option value="3">3. CK</option>
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-stone-700">
                      18. Thời gian ra viện
                    </label>
                    <input
                      type="datetime-local"
                      value={formData.discharge_time}
                      onChange={(e) => patch('discharge_time', e.target.value)}
                      className="w-full rounded-lg border border-stone-200 px-2.5 py-1.5 text-xs outline-none focus:border-emerald-600"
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
                      className="w-full rounded-lg border border-stone-200 bg-white px-2.5 py-1.5 text-xs outline-none focus:border-emerald-600"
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
                      19. Tổng số ngày ĐT
                    </label>
                    <input
                      type="number"
                      min="0"
                      value={formData.total_treatment_days}
                      onChange={(e) => patch('total_treatment_days', e.target.value)}
                      className="w-full rounded-lg border border-stone-200 px-2.5 py-1.5 text-xs outline-none focus:border-emerald-600"
                    />
                  </div>
                </div>
              </div>

              {/* III. CHẨN ĐOÁN YHHĐ & YHCT */}
              <div className="space-y-3 border-t border-stone-200 pt-4">
                <h3 className="text-xs font-bold uppercase tracking-wide text-emerald-800">
                  III. CHẨN ĐOÁN
                </h3>
                <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                  {/* YHHĐ */}
                  <div className="space-y-2.5 rounded-xl border border-stone-200 p-3.5">
                    <p className="text-xs font-bold uppercase text-stone-800">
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
                    <label className="inline-flex items-center gap-2 text-xs text-stone-700">
                      <input
                        type="checkbox"
                        checked={formData.yhhd_has_procedure}
                        onChange={(e) => patch('yhhd_has_procedure', e.target.checked)}
                        className="h-3.5 w-3.5 rounded border-stone-300 text-emerald-700"
                      />
                      + Thủ thuật
                    </label>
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
                    <div className="flex items-center gap-4 text-xs text-stone-700">
                      <label className="inline-flex items-center gap-1.5">
                        <input
                          type="checkbox"
                          checked={formData.yhhd_has_accident}
                          onChange={(e) => patch('yhhd_has_accident', e.target.checked)}
                          className="h-3.5 w-3.5 rounded border-stone-300 text-emerald-700"
                        />
                        + Tai biến
                      </label>
                      <label className="inline-flex items-center gap-1.5">
                        <input
                          type="checkbox"
                          checked={formData.yhhd_has_complication}
                          onChange={(e) => patch('yhhd_has_complication', e.target.checked)}
                          className="h-3.5 w-3.5 rounded border-stone-300 text-emerald-700"
                        />
                        + Biến chứng
                      </label>
                    </div>
                  </div>

                  {/* YHCT */}
                  <div className="space-y-2.5 rounded-xl border border-stone-200 p-3.5">
                    <p className="text-xs font-bold uppercase text-stone-800">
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
                    <label className="inline-flex items-center gap-2 text-xs text-stone-700">
                      <input
                        type="checkbox"
                        checked={formData.yhct_has_procedure}
                        onChange={(e) => patch('yhct_has_procedure', e.target.checked)}
                        className="h-3.5 w-3.5 rounded border-stone-300 text-emerald-700"
                      />
                      + Thủ thuật
                    </label>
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
                    <div className="flex items-center gap-4 text-xs text-stone-700">
                      <label className="inline-flex items-center gap-1.5">
                        <input
                          type="checkbox"
                          checked={formData.yhct_has_accident}
                          onChange={(e) => patch('yhct_has_accident', e.target.checked)}
                          className="h-3.5 w-3.5 rounded border-stone-300 text-emerald-700"
                        />
                        + Tai biến
                      </label>
                      <label className="inline-flex items-center gap-1.5">
                        <input
                          type="checkbox"
                          checked={formData.yhct_has_complication}
                          onChange={(e) => patch('yhct_has_complication', e.target.checked)}
                          className="h-3.5 w-3.5 rounded border-stone-300 text-emerald-700"
                        />
                        + Biến chứng
                      </label>
                    </div>
                  </div>
                </div>
              </div>

              {/* IV. KẾT QUẢ ĐIỀU TRỊ & CHỮ KÝ */}
              <div className="space-y-3 border-t border-stone-200 pt-4">
                <h3 className="text-xs font-bold uppercase tracking-wide text-emerald-800">
                  IV. KẾT QUẢ ĐIỀU TRỊ &amp; KÝ XÁC NHẬN
                </h3>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
                  <div>
                    <label className="mb-1 block text-xs font-medium text-stone-700">
                      Kết quả điều trị
                    </label>
                    <select
                      value={formData.treatment_outcome}
                      onChange={(e) =>
                        patch(
                          'treatment_outcome',
                          e.target.value as OutpatientChartFormData['treatment_outcome']
                        )
                      }
                      className="w-full rounded-lg border border-stone-200 bg-white px-2.5 py-1.5 text-xs outline-none focus:border-emerald-600"
                    >
                      <option value="">-- Chưa kết thúc --</option>
                      <option value="1">26. Khỏi</option>
                      <option value="2">27. Đỡ</option>
                      <option value="3">28. Không thay đổi</option>
                      <option value="4">29. Nặng hơn</option>
                      <option value="5">30. Tử vong</option>
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-stone-700">
                      Giám đốc
                    </label>
                    <input
                      type="text"
                      value={formData.director_name}
                      onChange={(e) => patch('director_name', e.target.value)}
                      className="w-full rounded-lg border border-stone-200 px-2.5 py-1.5 text-xs outline-none focus:border-emerald-600"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-stone-700">
                      Trưởng khoa
                    </label>
                    <input
                      type="text"
                      value={formData.head_of_dept_name}
                      onChange={(e) => patch('head_of_dept_name', e.target.value)}
                      className="w-full rounded-lg border border-stone-200 px-2.5 py-1.5 text-xs outline-none focus:border-emerald-600"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-stone-700">
                      Thầy thuốc khám, chữa bệnh
                    </label>
                    <input
                      type="text"
                      value={formData.treating_doctor_name}
                      onChange={(e) => patch('treating_doctor_name', e.target.value)}
                      className="w-full rounded-lg border border-stone-200 px-2.5 py-1.5 text-xs outline-none focus:border-emerald-600"
                    />
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* ===================== TAB 2: PHẦN II - A. Y HỌC HIỆN ĐẠI ===================== */}
          {activeTab === 'part2a' && (
            <div className="space-y-4">
              <div>
                <label className="mb-1 block text-xs font-bold text-stone-800">
                  I. LÝ DO VÀO VIỆN
                </label>
                <textarea
                  rows={2}
                  value={formData.reason_for_visit}
                  onChange={(e) => patch('reason_for_visit', e.target.value)}
                  className="w-full rounded-lg border border-stone-200 px-3 py-2 text-xs outline-none focus:border-emerald-600"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-bold text-stone-800">II. BỆNH SỬ</label>
                <textarea
                  rows={3}
                  value={formData.history_of_present_illness}
                  onChange={(e) => patch('history_of_present_illness', e.target.value)}
                  className="w-full rounded-lg border border-stone-200 px-3 py-2 text-xs outline-none focus:border-emerald-600"
                />
              </div>

              <div className="space-y-2.5 rounded-xl border border-stone-200 p-3.5">
                <p className="text-xs font-bold text-stone-800">III. TIỀN SỬ</p>
                <input
                  type="text"
                  value={formData.personal_history}
                  onChange={(e) => patch('personal_history', e.target.value)}
                  placeholder="1. Tiền sử bản thân..."
                  className="w-full rounded-lg border border-stone-200 px-2.5 py-1.5 text-xs outline-none focus:border-emerald-600"
                />
                <div className="flex flex-wrap items-center gap-4 text-xs text-stone-700">
                  <span className="font-medium">Yếu tố liên quan:</span>
                  {(
                    [
                      ['1', '1. Dị ứng'],
                      ['2', '2. Rượu'],
                      ['3', '3. Ma tuý'],
                      ['4', '4. Thuốc lá'],
                      ['5', '5. Khác'],
                    ] as const
                  ).map(([code, lbl]) => (
                    <label key={code} className="inline-flex items-center gap-1.5">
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
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  <input
                    type="text"
                    value={formData.risk_description}
                    onChange={(e) => patch('risk_description', e.target.value)}
                    placeholder="Mô tả yếu tố liên quan (nếu có)..."
                    className="w-full rounded-lg border border-stone-200 px-2.5 py-1.5 text-xs outline-none focus:border-emerald-600"
                  />
                  <input
                    type="text"
                    value={formData.disease_related_traits}
                    onChange={(e) => patch('disease_related_traits', e.target.value)}
                    placeholder="Đặc điểm liên quan đến bệnh tật..."
                    className="w-full rounded-lg border border-stone-200 px-2.5 py-1.5 text-xs outline-none focus:border-emerald-600"
                  />
                </div>
                <input
                  type="text"
                  value={formData.family_history}
                  onChange={(e) => patch('family_history', e.target.value)}
                  placeholder="2. Tiền sử gia đình..."
                  className="w-full rounded-lg border border-stone-200 px-2.5 py-1.5 text-xs outline-none focus:border-emerald-600"
                />
              </div>

              {/* IV. KHÁM BỆNH + SINH HIỆU */}
              <div className="space-y-3 rounded-xl border border-stone-200 p-3.5">
                <p className="text-xs font-bold text-stone-800">IV. KHÁM BỆNH</p>
                <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
                  <div className="lg:col-span-7">
                    <label className="mb-1 block text-xs font-medium text-stone-700">
                      4.1 Khám toàn thân (ý thức, da niêm mạc, hạch, tuyến giáp...)
                    </label>
                    <textarea
                      rows={5}
                      value={formData.general_exam}
                      onChange={(e) => patch('general_exam', e.target.value)}
                      className="w-full rounded-lg border border-stone-200 px-3 py-2 text-xs outline-none focus:border-emerald-600"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-2 rounded-xl bg-stone-50 p-3 lg:col-span-5">
                    <div>
                      <label className="mb-0.5 block text-[11px] font-medium text-stone-600">
                        Mạch (lần/phút)
                      </label>
                      <input
                        type="text"
                        value={formData.pulse}
                        onChange={(e) => patch('pulse', e.target.value)}
                        className="w-full rounded border border-stone-200 bg-white px-2 py-1 text-xs"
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
                        className="w-full rounded border border-stone-200 bg-white px-2 py-1 text-xs"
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
                        className="w-full rounded border border-stone-200 bg-white px-2 py-1 text-xs"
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
                        className="w-full rounded border border-stone-200 bg-white px-2 py-1 text-xs"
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
                        className="w-full rounded border border-stone-200 bg-white px-2 py-1 text-xs"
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
                        className="w-full rounded border border-stone-200 bg-white px-2 py-1 text-xs"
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
                        className="w-full rounded border border-stone-200 bg-white px-2 py-1 font-mono text-xs"
                      />
                    </div>
                  </div>
                </div>

                <p className="text-xs font-semibold text-stone-700">4.2 Khám bộ phận</p>
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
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
                  ).map(([field, lbl]) => (
                    <div key={field}>
                      <label className="mb-0.5 block text-[11px] font-medium text-stone-600">
                        {lbl}
                      </label>
                      <input
                        type="text"
                        value={formData[field]}
                        onChange={(e) => patch(field, e.target.value)}
                        className="w-full rounded-lg border border-stone-200 px-2.5 py-1.5 text-xs outline-none focus:border-emerald-600"
                      />
                    </div>
                  ))}
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-bold text-stone-800">
                  V. TÓM TẮT KẾT QUẢ CẬN LÂM SÀNG
                </label>
                <textarea
                  rows={2}
                  value={formData.paraclinical_summary}
                  onChange={(e) => patch('paraclinical_summary', e.target.value)}
                  className="w-full rounded-lg border border-stone-200 px-3 py-2 text-xs outline-none focus:border-emerald-600"
                />
              </div>

              <div className="space-y-2.5 rounded-xl border border-stone-200 p-3.5">
                <p className="text-xs font-bold text-stone-800">VI. CHẨN ĐOÁN YHHĐ</p>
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
          )}

          {/* ===================== TAB 3: PHẦN II - B. YHCT & C. ĐIỀU TRỊ ===================== */}
          {activeTab === 'part2bc' && (
            <div className="space-y-4">
              <h3 className="text-xs font-bold uppercase tracking-wide text-emerald-800">
                B. Y HỌC CỔ TRUYỀN (Tứ chẩn — Biện chứng — Chẩn đoán)
              </h3>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-bold text-stone-800">
                    I. VỌNG CHẨN
                  </label>
                  <textarea
                    rows={3}
                    value={formData.tcm_vong_chan}
                    onChange={(e) => patch('tcm_vong_chan', e.target.value)}
                    placeholder="Thần, sắc, hình thái, chất lưỡi, rêu lưỡi..."
                    className="w-full rounded-lg border border-stone-200 px-3 py-2 text-xs outline-none focus:border-emerald-600"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-bold text-stone-800">
                    II. VĂN CHẨN
                  </label>
                  <textarea
                    rows={3}
                    value={formData.tcm_van_chan_hear}
                    onChange={(e) => patch('tcm_van_chan_hear', e.target.value)}
                    placeholder="Tiếng nói, hơi thở, ho, mùi cơ thể..."
                    className="w-full rounded-lg border border-stone-200 px-3 py-2 text-xs outline-none focus:border-emerald-600"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-bold text-stone-800">
                    III. VẤN CHẨN
                  </label>
                  <textarea
                    rows={3}
                    value={formData.tcm_van_chan_ask}
                    onChange={(e) => patch('tcm_van_chan_ask', e.target.value)}
                    placeholder="Hàn nhiệt, mồ hôi, đau nhức, ăn uống, đại tiểu tiện, giấc ngủ..."
                    className="w-full rounded-lg border border-stone-200 px-3 py-2 text-xs outline-none focus:border-emerald-600"
                  />
                </div>
                <div className="space-y-2">
                  <label className="block text-xs font-bold text-stone-800">
                    IV. THIẾT CHẨN
                  </label>
                  <input
                    type="text"
                    value={formData.tcm_xuc_chan}
                    onChange={(e) => patch('tcm_xuc_chan', e.target.value)}
                    placeholder="1. Xúc chẩn (da, cơ nhục, bụng, kinh lạc...)"
                    className="w-full rounded-lg border border-stone-200 px-2.5 py-1.5 text-xs outline-none focus:border-emerald-600"
                  />
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      type="text"
                      value={formData.tcm_pulse_left}
                      onChange={(e) => patch('tcm_pulse_left', e.target.value)}
                      placeholder="+ Mạch tay trái..."
                      className="w-full rounded-lg border border-stone-200 px-2.5 py-1.5 text-xs outline-none focus:border-emerald-600"
                    />
                    <input
                      type="text"
                      value={formData.tcm_pulse_right}
                      onChange={(e) => patch('tcm_pulse_right', e.target.value)}
                      placeholder="+ Mạch tay phải..."
                      className="w-full rounded-lg border border-stone-200 px-2.5 py-1.5 text-xs outline-none focus:border-emerald-600"
                    />
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-bold text-stone-800">
                    V. TÓM TẮT TỨ CHẨN
                  </label>
                  <textarea
                    rows={3}
                    value={formData.tcm_four_exam_summary}
                    onChange={(e) => patch('tcm_four_exam_summary', e.target.value)}
                    className="w-full rounded-lg border border-stone-200 px-3 py-2 text-xs outline-none focus:border-emerald-600"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-bold text-stone-800">
                    VI. BIỆN CHỨNG LUẬN TRỊ
                  </label>
                  <textarea
                    rows={3}
                    value={formData.tcm_bien_chung}
                    onChange={(e) => patch('tcm_bien_chung', e.target.value)}
                    className="w-full rounded-lg border border-stone-200 px-3 py-2 text-xs outline-none focus:border-emerald-600"
                  />
                </div>
              </div>

              {/* VII. CHẨN ĐOÁN YHCT */}
              <div className="space-y-2.5 rounded-xl border border-stone-200 p-3.5">
                <p className="text-xs font-bold text-stone-800">VII. CHẨN ĐOÁN YHCT</p>
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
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
                      <label className="mb-0.5 block text-[11px] font-medium text-stone-600">
                        {lbl}
                      </label>
                      <input
                        type="text"
                        value={formData[field]}
                        onChange={(e) => patch(field, e.target.value)}
                        className="w-full rounded-lg border border-stone-200 px-2.5 py-1.5 text-xs outline-none focus:border-emerald-600"
                      />
                    </div>
                  ))}
                </div>
              </div>

              {/* C. ĐIỀU TRỊ */}
              <div className="space-y-3 border-t border-stone-200 pt-4">
                <h3 className="text-xs font-bold uppercase tracking-wide text-emerald-800">
                  C. ĐIỀU TRỊ &amp; TIÊN LƯỢNG
                </h3>
                <div>
                  <label className="mb-1 block text-xs font-medium text-stone-700">
                    I.1. Pháp điều trị (YHCT)
                  </label>
                  <input
                    type="text"
                    value={formData.tcm_treatment_principle}
                    onChange={(e) => patch('tcm_treatment_principle', e.target.value)}
                    className="w-full rounded-lg border border-stone-200 px-2.5 py-1.5 text-xs outline-none focus:border-emerald-600"
                  />
                </div>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-xs font-medium text-stone-700">
                      I.2. Phương dược
                    </label>
                    <textarea
                      rows={3}
                      value={formData.tcm_herbal_method}
                      onChange={(e) => patch('tcm_herbal_method', e.target.value)}
                      className="w-full rounded-lg border border-stone-200 px-3 py-2 text-xs outline-none focus:border-emerald-600"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-stone-700">
                      I.2. Phương pháp điều trị không dùng thuốc
                    </label>
                    <textarea
                      rows={3}
                      value={formData.tcm_non_drug_method}
                      onChange={(e) => patch('tcm_non_drug_method', e.target.value)}
                      placeholder="Châm cứu, xoa bóp bấm huyệt, cứu ngải, giác hơi..."
                      className="w-full rounded-lg border border-stone-200 px-3 py-2 text-xs outline-none focus:border-emerald-600"
                    />
                  </div>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-stone-700">
                    II. Y học hiện đại — Hướng điều trị (phương pháp, chế độ dinh dưỡng, chăm sóc)
                  </label>
                  <textarea
                    rows={2}
                    value={formData.modern_treatment_direction}
                    onChange={(e) => patch('modern_treatment_direction', e.target.value)}
                    className="w-full rounded-lg border border-stone-200 px-3 py-2 text-xs outline-none focus:border-emerald-600"
                  />
                </div>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <div className="sm:col-span-2">
                    <label className="mb-1 block text-xs font-medium text-stone-700">
                      III. Dự hậu (Tiên lượng)
                    </label>
                    <input
                      type="text"
                      value={formData.prognosis}
                      onChange={(e) => patch('prognosis', e.target.value)}
                      className="w-full rounded-lg border border-stone-200 px-2.5 py-1.5 text-xs outline-none focus:border-emerald-600"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-stone-700">
                      Ngày giờ ký Phần II
                    </label>
                    <input
                      type="datetime-local"
                      value={formData.part2_sign_datetime}
                      onChange={(e) => patch('part2_sign_datetime', e.target.value)}
                      className="w-full rounded-lg border border-stone-200 px-2.5 py-1.5 text-xs outline-none focus:border-emerald-600"
                    />
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* ===================== TAB 4: PHẦN III - TỔNG KẾT RA VIỆN ===================== */}
          {activeTab === 'part3' && (
            <div className="space-y-4">
              <p className="rounded-lg bg-emerald-50 px-3 py-2 text-xs text-emerald-900">
                Các mục Chẩn đoán vào viện / ra viện (mục 4 &amp; 7) và Kết quả điều trị (mục 6) tự
                động đồng bộ từ Phần I khi in.
              </p>
              <div>
                <label className="mb-1 block text-xs font-bold text-stone-800">
                  1. Lý do vào viện
                </label>
                <input
                  type="text"
                  value={formData.summary_reason}
                  onChange={(e) => patch('summary_reason', e.target.value)}
                  placeholder={formData.reason_for_visit || 'Để trống sẽ tự lấy từ Phần II'}
                  className="w-full rounded-lg border border-stone-200 px-3 py-1.5 text-xs outline-none focus:border-emerald-600"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-bold text-stone-800">
                  2. Quá trình bệnh lý và diễn biến lâm sàng
                </label>
                <textarea
                  rows={3}
                  value={formData.summary_clinical_course}
                  onChange={(e) => patch('summary_clinical_course', e.target.value)}
                  className="w-full rounded-lg border border-stone-200 px-3 py-2 text-xs outline-none focus:border-emerald-600"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-bold text-stone-800">
                  3. Kết quả xét nghiệm cận lâm sàng
                </label>
                <textarea
                  rows={2}
                  value={formData.summary_paraclinical}
                  onChange={(e) => patch('summary_paraclinical', e.target.value)}
                  placeholder={formData.paraclinical_summary || 'Để trống sẽ tự lấy từ Phần II'}
                  className="w-full rounded-lg border border-stone-200 px-3 py-2 text-xs outline-none focus:border-emerald-600"
                />
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-bold text-stone-800">
                    5. Phương pháp điều trị — YHHĐ
                  </label>
                  <input
                    type="text"
                    value={formData.summary_yhhd_method}
                    onChange={(e) => patch('summary_yhhd_method', e.target.value)}
                    className="w-full rounded-lg border border-stone-200 px-3 py-1.5 text-xs outline-none focus:border-emerald-600"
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
                    className="w-full rounded-lg border border-stone-200 px-3 py-1.5 text-xs outline-none focus:border-emerald-600"
                  />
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
                  className="w-full rounded-lg border border-stone-200 px-3 py-2 text-xs outline-none focus:border-emerald-600"
                />
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div className="sm:col-span-2">
                  <label className="mb-1 block text-xs font-bold text-stone-800">
                    9. Hướng điều trị và các chế độ tiếp
                  </label>
                  <textarea
                    rows={2}
                    value={formData.summary_next_plan}
                    onChange={(e) => patch('summary_next_plan', e.target.value)}
                    className="w-full rounded-lg border border-stone-200 px-3 py-2 text-xs outline-none focus:border-emerald-600"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-bold text-stone-800">
                    Ngày ký tổng kết
                  </label>
                  <input
                    type="date"
                    value={formData.summary_sign_date}
                    onChange={(e) => patch('summary_sign_date', e.target.value)}
                    className="w-full rounded-lg border border-stone-200 px-2.5 py-1.5 text-xs outline-none focus:border-emerald-600"
                  />
                </div>
              </div>
            </div>
          )}

          {/* ===================== TAB 5: PHIẾU ĐIỀU TRỊ YHCT ===================== */}
          {activeTab === 'sheet' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-end justify-between gap-3 rounded-xl border border-stone-200 bg-stone-50/70 p-3.5">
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

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={handlePullFromVisits}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-amber-200 bg-amber-50 px-3 py-1.5 text-xs font-semibold text-amber-800 hover:bg-amber-100"
                  >
                    <ClipboardPlus className="h-3.5 w-3.5" />
                    Kéo từ Phiếu chỉ định ({patientRecords.length})
                  </button>
                  <button
                    type="button"
                    onClick={addSheetRow}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-800"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Thêm dòng diễn biến
                  </button>
                </div>
              </div>

              <div className="overflow-x-auto rounded-xl border border-stone-200">
                <table className="w-full min-w-[700px] border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-stone-200 bg-stone-50 font-semibold text-stone-700">
                      <th className="w-36 px-3 py-2.5">NGÀY GIỜ</th>
                      <th className="w-[40%] px-3 py-2.5">DIỄN BIẾN BỆNH</th>
                      <th className="px-3 py-2.5">CHỈ ĐỊNH ĐIỀU TRỊ</th>
                      <th className="w-10 px-2 py-2.5" />
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-stone-100">
                    {treatmentSheets.length === 0 ? (
                      <tr>
                        <td colSpan={4} className="px-4 py-8 text-center text-stone-500">
                          Chưa có diễn biến điều trị. Nhấn <strong>&quot;Thêm dòng diễn biến&quot;</strong>{' '}
                          hoặc <strong>&quot;Kéo từ Phiếu chỉ định&quot;</strong>.
                        </td>
                      </tr>
                    ) : (
                      treatmentSheets.map((row, idx) => (
                        <tr key={row.id} className="align-top">
                          <td className="p-2">
                            <textarea
                              rows={3}
                              value={row.date_time}
                              onChange={(e) => updateSheetRow(idx, 'date_time', e.target.value)}
                              placeholder="DD/MM/YYYY HH:mm"
                              className="w-full rounded border border-stone-200 px-2 py-1 text-xs outline-none focus:border-emerald-600"
                            />
                          </td>
                          <td className="p-2">
                            <textarea
                              rows={3}
                              value={row.progression}
                              onChange={(e) => updateSheetRow(idx, 'progression', e.target.value)}
                              placeholder="Ghi nhận triệu chứng, tiến triển..."
                              className="w-full rounded border border-stone-200 px-2 py-1 text-xs outline-none focus:border-emerald-600"
                            />
                          </td>
                          <td className="p-2">
                            <textarea
                              rows={3}
                              value={row.orders}
                              onChange={(e) => updateSheetRow(idx, 'orders', e.target.value)}
                              placeholder="Đơn thuốc, thủ thuật, y lệnh..."
                              className="w-full rounded border border-stone-200 px-2 py-1 text-xs outline-none focus:border-emerald-600"
                            />
                          </td>
                          <td className="p-2 text-center">
                            <button
                              type="button"
                              onClick={() => removeSheetRow(idx)}
                              className="rounded p-1 text-stone-400 hover:bg-rose-50 hover:text-rose-600"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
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
