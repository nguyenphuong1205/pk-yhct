import { useEffect, useMemo, useState } from 'react'
import { Plus, Search, Trash2 } from 'lucide-react'
import { Modal } from './Modal'
import { TreatmentSearchSelect } from './TreatmentSearchSelect'
import { MedicineSearchSelect } from './MedicineSearchSelect'
import { PatientSearchSelect } from './PatientSearchSelect'
import { formatCurrency } from '../lib/format'
import {
  loadIcd10Catalog,
  loadIcdYhctCatalog,
  searchCatalogDiseases,
} from '../lib/icd10Catalog'
import type { CatalogDiseaseItem } from '../lib/icd10Catalog'
import type { Herb, Patient, Treatment } from '../types/database'

export interface DiagnosisEntry {
  id: string
  isPrimary: boolean
  icdCode: string
  icdName: string
  yhctCode: string
  yhctName: string
}

export interface VitalSignsData {
  pulse: string
  temperature: string
  blood_pressure: string
  respiratory_rate: string
  weight: string
  height: string
  bmi: string
}

export interface TreatmentOrderRow {
  treatment_id: string
  treatment_name: string
  sessions: string
  unit_price: string
}

export interface HerbOrderRow {
  herb_id: string
  herb_name: string
  dosage_grams: string
  unit_price: string
  notes: string
}

export interface PillOrderRow {
  herb_id: string
  medicine_name: string
  quantity: string
  unit: string
  unit_price: string
  usage_instructions: string
}

export interface SupplyOrderRow {
  herb_id: string
  supply_name: string
  quantity: string
  unit: string
  unit_price: string
  notes: string
}

export const CLINIC_ROOMS = ['Phòng khám YHCT 01', 'Phòng khám YHCT 02', 'Phòng châm cứu']

export function normalizeDiagnoses(raw: unknown, fallbackText?: string | null): DiagnosisEntry[] {
  if (Array.isArray(raw) && raw.length > 0) {
    return raw
      .filter((x): x is Record<string, unknown> => Boolean(x && typeof x === 'object'))
      .map((x, idx) => ({
        id: typeof x.id === 'string' ? x.id : `diag-${idx}`,
        isPrimary: Boolean(x.isPrimary),
        icdCode: typeof x.icdCode === 'string' ? x.icdCode : '',
        icdName: typeof x.icdName === 'string' ? x.icdName : '',
        yhctCode: typeof x.yhctCode === 'string' ? x.yhctCode : '',
        yhctName: typeof x.yhctName === 'string' ? x.yhctName : '',
      }))
  }
  const clean = (fallbackText || '').trim()
  if (!clean) return []
  const match = clean.match(/^([A-Z][0-9]{2}(?:\.[0-9A-Z]+)?)\s*[-–]\s*(.+)$/i)
  if (match) {
    return [
      {
        id: 'diag-legacy-0',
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
      id: 'diag-legacy-0',
      isPrimary: true,
      icdCode: '',
      icdName: clean,
      yhctCode: '',
      yhctName: '',
    },
  ]
}

export function serializeDiagnosesToText(list: DiagnosisEntry[]): string {
  return list
    .map((d) => {
      const yhhd = d.icdCode
        ? `${d.icdCode}${d.icdName ? ` - ${d.icdName}` : ''}`
        : d.icdName
      const yhct = d.yhctName
        ? `(${d.yhctCode ? `${d.yhctCode} - ` : ''}${d.yhctName})`
        : ''
      return [yhhd, yhct].filter(Boolean).join(' ').trim()
    })
    .filter(Boolean)
    .join('; ')
}

export function normalizeVitalSigns(raw: unknown): VitalSignsData {
  const empty: VitalSignsData = {
    pulse: '',
    temperature: '',
    blood_pressure: '',
    respiratory_rate: '',
    weight: '',
    height: '',
    bmi: '',
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return empty
  const o = raw as Partial<VitalSignsData>
  return {
    pulse: typeof o.pulse === 'string' ? o.pulse : '',
    temperature: typeof o.temperature === 'string' ? o.temperature : '',
    blood_pressure: typeof o.blood_pressure === 'string' ? o.blood_pressure : '',
    respiratory_rate: typeof o.respiratory_rate === 'string' ? o.respiratory_rate : '',
    weight: typeof o.weight === 'string' ? o.weight : '',
    height: typeof o.height === 'string' ? o.height : '',
    bmi: typeof o.bmi === 'string' ? o.bmi : '',
  }
}

/* ============================================================================
 * 1. ICD-10 + ICDYHCT Diagnosis Picker Modal (+ Chính Ctrl+1 / + Phụ Ctrl+Alt)
 *    - Supports multi-select for BOTH primary (CHÍNH) and secondary (PHỤ) diagnoses!
 * ============================================================================ */
export function IcdDiagnosisPickerModal({
  open,
  mode,
  existingCodes = [],
  onClose,
  onConfirm,
}: {
  open: boolean
  mode: 'primary' | 'secondary'
  existingCodes?: string[]
  onClose: () => void
  onConfirm: (entries: DiagnosisEntry[]) => void
}) {
  const isPrimaryMode = mode === 'primary'
  const [icd10Items, setIcd10Items] = useState<CatalogDiseaseItem[]>([])
  const [yhctItems, setYhctItems] = useState<CatalogDiseaseItem[]>([])
  const [loading, setLoading] = useState(false)

  const [icdQuery, setIcdQuery] = useState('')
  const [yhctQuery, setYhctQuery] = useState('')
  const [selectedIcd, setSelectedIcd] = useState<{ code: string; name: string }>({
    code: '',
    name: '',
  })
  const [selectedYhct, setSelectedYhct] = useState<{ code: string; name: string }>({
    code: '',
    name: '',
  })
  const [queuedItems, setQueuedItems] = useState<DiagnosisEntry[]>([])

  useEffect(() => {
    if (!open) return
    setIcdQuery('')
    setYhctQuery('')
    setSelectedIcd({ code: '', name: '' })
    setSelectedYhct({ code: '', name: '' })
    setQueuedItems([])

    if (icd10Items.length > 0 && yhctItems.length > 0) return
    setLoading(true)
    Promise.all([loadIcd10Catalog(), loadIcdYhctCatalog()])
      .then(([b10, bYhct]) => {
        setIcd10Items(b10.items)
        setYhctItems(bYhct.items)
      })
      .finally(() => setLoading(false))
  }, [open, icd10Items.length, yhctItems.length])

  const icdMatches = useMemo(
    () =>
      searchCatalogDiseases(icd10Items, icdQuery, {
        limit: 25,
        activeOnly: true,
        preferLeaf: true,
      }),
    [icd10Items, icdQuery]
  )

  const yhctMatches = useMemo(() => {
    const q = yhctQuery.trim() || selectedIcd.code.trim()
    return searchCatalogDiseases(yhctItems, q, { limit: 25, activeOnly: true })
  }, [yhctItems, yhctQuery, selectedIcd.code])

  const existingSet = useMemo(
    () => new Set(existingCodes.map((c) => c.toUpperCase())),
    [existingCodes]
  )

  const queuedCodeSet = useMemo(
    () => new Set(queuedItems.map((q) => q.icdCode.toUpperCase()).filter(Boolean)),
    [queuedItems]
  )

  const toggleIcdQuick = (item: CatalogDiseaseItem) => {
    const codeUpper = item.icd_code.toUpperCase()
    setQueuedItems((prev) => {
      const existsIdx = prev.findIndex((x) => x.icdCode.toUpperCase() === codeUpper)
      if (existsIdx >= 0) {
        return prev.filter((_, i) => i !== existsIdx)
      }
      return [
        ...prev,
        {
          id: `diag-${Date.now()}-${Math.random()}`,
          isPrimary: isPrimaryMode,
          icdCode: item.icd_code,
          icdName: item.name_vi,
          yhctCode: '',
          yhctName: '',
        },
      ]
    })
    setSelectedIcd({ code: item.icd_code, name: item.name_vi })
  }

  const handleAttachYhct = (item: CatalogDiseaseItem) => {
    setSelectedYhct({ code: item.icd_code, name: item.name_vi })
    if (selectedIcd.code) {
      const codeUpper = selectedIcd.code.toUpperCase()
      setQueuedItems((prev) => {
        const idx = prev.findIndex((x) => x.icdCode.toUpperCase() === codeUpper)
        if (idx >= 0) {
          return prev.map((x, i) =>
            i === idx ? { ...x, yhctCode: item.icd_code, yhctName: item.name_vi } : x
          )
        }
        return [
          ...prev,
          {
            id: `diag-${Date.now()}-${Math.random()}`,
            isPrimary: isPrimaryMode,
            icdCode: selectedIcd.code,
            icdName: selectedIcd.name,
            yhctCode: item.icd_code,
            yhctName: item.name_vi,
          },
        ]
      })
    }
  }

  const handleAddCurrentPairToQueue = () => {
    const icdCode = selectedIcd.code.trim().toUpperCase()
    const icdName = selectedIcd.name.trim() || icdQuery.trim()
    const yhctCode = selectedYhct.code.trim().toUpperCase()
    const yhctName = selectedYhct.name.trim() || yhctQuery.trim()
    if (!icdName && !yhctName) return

    setQueuedItems((prev) => {
      if (icdCode) {
        const existingIdx = prev.findIndex((x) => x.icdCode.toUpperCase() === icdCode)
        if (existingIdx >= 0) {
          return prev.map((x, i) =>
            i === existingIdx ? { ...x, icdName, yhctCode, yhctName } : x
          )
        }
      }
      return [
        ...prev,
        {
          id: `diag-${Date.now()}-${Math.random()}`,
          isPrimary: isPrimaryMode,
          icdCode,
          icdName,
          yhctCode,
          yhctName,
        },
      ]
    })
    setSelectedIcd({ code: '', name: '' })
    setSelectedYhct({ code: '', name: '' })
    setIcdQuery('')
    setYhctQuery('')
  }

  const handleSubmit = () => {
    const finalList = [...queuedItems]
    const icdCode = selectedIcd.code.trim().toUpperCase()
    const icdName = selectedIcd.name.trim() || icdQuery.trim()
    const yhctCode = selectedYhct.code.trim().toUpperCase()
    const yhctName = selectedYhct.name.trim() || yhctQuery.trim()

    if (icdName || yhctName) {
      const alreadyQueued =
        (icdCode && finalList.some((x) => x.icdCode.toUpperCase() === icdCode)) ||
        (!icdCode &&
          finalList.some(
            (x) =>
              x.icdName.toLowerCase() === icdName.toLowerCase() &&
              x.yhctName.toLowerCase() === yhctName.toLowerCase()
          ))
      if (!alreadyQueued) {
        finalList.push({
          id: `diag-${Date.now()}-${Math.random()}`,
          isPrimary: isPrimaryMode,
          icdCode,
          icdName,
          yhctCode,
          yhctName,
        })
      }
    }

    if (finalList.length === 0) return
    onConfirm(finalList)
    onClose()
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={
        isPrimaryMode
          ? 'Chọn Chẩn đoán CHÍNH (có thể chọn nhiều bệnh — ICD-10 & ICDYHCT)'
          : 'Chọn Chẩn đoán PHỤ / Bệnh kèm theo (có thể chọn nhiều bệnh)'
      }
      maxWidthClass="max-w-4xl"
    >
      <div className="space-y-3.5">
        {/* Selected Queue Chips */}
        <div
          className={`rounded-xl border p-2.5 ${
            isPrimaryMode
              ? 'border-rose-200 bg-rose-50/50'
              : 'border-sky-200 bg-sky-50/50'
          }`}
        >
          <div className="mb-1.5 flex items-center justify-between">
            <span
              className={`text-[11px] font-bold uppercase ${
                isPrimaryMode ? 'text-rose-900' : 'text-sky-900'
              }`}
            >
              {isPrimaryMode
                ? `Chẩn đoán chính đã chọn (${queuedItems.length})`
                : `Chẩn đoán phụ đã chọn (${queuedItems.length})`}
            </span>
            <span className={`text-[11px] ${isPrimaryMode ? 'text-rose-700' : 'text-sky-700'}`}>
              Tích chọn nhiều bệnh bên dưới hoặc ghép thêm mã YHCT
            </span>
          </div>
          {queuedItems.length === 0 ? (
            <p className="text-xs italic text-stone-500">
              Chưa chọn bệnh nào — bấm trực tiếp vào các bệnh trong danh sách để tích chọn nhiều mục.
            </p>
          ) : (
            <div className="flex flex-wrap gap-1.5">
              {queuedItems.map((q) => (
                <span
                  key={q.id}
                  className={`inline-flex items-center gap-1.5 rounded-lg border bg-white px-2 py-1 text-xs shadow-2xs ${
                    isPrimaryMode ? 'border-rose-200' : 'border-sky-200'
                  }`}
                >
                  <span
                    className={`rounded px-1 py-0.5 font-mono text-[10.5px] font-bold ${
                      isPrimaryMode
                        ? 'bg-rose-100 text-rose-800'
                        : 'bg-sky-100 text-sky-800'
                    }`}
                  >
                    {q.icdCode || (isPrimaryMode ? 'CHÍNH' : 'PHỤ')}
                  </span>
                  <span className="max-w-[200px] truncate font-medium text-stone-800">
                    {q.icdName || q.yhctName}
                  </span>
                  {q.yhctName && q.icdName && (
                    <span className="rounded bg-teal-50 px-1 py-0.5 text-[10px] font-semibold text-teal-800">
                      YHCT: {q.yhctCode ? `${q.yhctCode} ` : ''}
                      {q.yhctName}
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={() =>
                      setQueuedItems((prev) => prev.filter((x) => x.id !== q.id))
                    }
                    className="rounded p-0.5 text-stone-400 hover:bg-rose-50 hover:text-rose-600"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </span>
              ))}
            </div>
          )}
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {/* Left: ICD-10 */}
          <div className="flex flex-col rounded-xl border border-stone-200 p-3">
            <div className="mb-2 flex items-center justify-between">
              <span
                className={`text-xs font-bold uppercase ${
                  isPrimaryMode ? 'text-rose-700' : 'text-sky-800'
                }`}
              >
                1. Chẩn đoán YHHĐ (ICD-10 TT 06/2026)
              </span>
              {selectedIcd.code && (
                <span
                  className={`rounded px-1.5 py-0.5 font-mono text-[11px] font-bold ${
                    isPrimaryMode
                      ? 'bg-rose-50 text-rose-700'
                      : 'bg-sky-50 text-sky-700'
                  }`}
                >
                  {selectedIcd.code}
                </span>
              )}
            </div>
            <div className="relative mb-2">
              <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-stone-400" />
              <input
                type="text"
                autoFocus
                value={icdQuery}
                onChange={(e) => setIcdQuery(e.target.value)}
                placeholder="Tìm mã (VD: M54.2, I10, E11) hoặc tên bệnh..."
                className="w-full rounded-lg border border-stone-200 py-1.5 pr-3 pl-8 text-xs outline-none focus:border-emerald-600"
              />
            </div>
            <div className="h-56 overflow-y-auto rounded-lg border border-stone-100">
              {loading ? (
                <p className="p-4 text-center text-xs text-stone-400">Đang nạp ICD-10...</p>
              ) : (
                <ul className="divide-y divide-stone-100">
                  {icdMatches.map((item) => {
                    const codeUpper = item.icd_code.toUpperCase()
                    const isChecked = queuedCodeSet.has(codeUpper)
                    const isAlreadyInRecord = existingSet.has(codeUpper)
                    return (
                      <li key={item.icd_code}>
                        <button
                          type="button"
                          onClick={() => toggleIcdQuick(item)}
                          className={`flex w-full items-start gap-2 px-2.5 py-1.5 text-left text-xs transition ${
                            isChecked
                              ? isPrimaryMode
                                ? 'bg-rose-50 font-semibold text-rose-950'
                                : 'bg-sky-50 font-semibold text-sky-950'
                              : 'hover:bg-stone-50'
                          }`}
                        >
                          <input
                            type="checkbox"
                            readOnly
                            checked={isChecked}
                            className={`mt-0.5 h-3.5 w-3.5 shrink-0 rounded border-stone-300 ${
                              isPrimaryMode ? 'text-rose-600' : 'text-sky-600'
                            }`}
                          />
                          <span
                            className={`shrink-0 rounded px-1.5 py-0.5 font-mono text-[11px] font-bold ${
                              isPrimaryMode
                                ? 'bg-rose-100 text-rose-800'
                                : 'bg-sky-100 text-sky-800'
                            }`}
                          >
                            {item.icd_code}
                          </span>
                          <span className="flex-1 text-stone-800">
                            {item.name_vi}
                            {isAlreadyInRecord && (
                              <span className="ml-1.5 rounded bg-stone-100 px-1 py-0.5 text-[10px] font-medium text-stone-500">
                                Đã có
                              </span>
                            )}
                          </span>
                        </button>
                      </li>
                    )
                  })}
                </ul>
              )}
            </div>
            <input
              type="text"
              value={selectedIcd.name}
              onChange={(e) => setSelectedIcd((p) => ({ ...p, name: e.target.value }))}
              placeholder="Tên bệnh YHHĐ (có thể nhập tự do)..."
              className="mt-2 w-full rounded-lg border border-stone-200 px-2.5 py-1.5 text-xs outline-none focus:border-emerald-600"
            />
          </div>

          {/* Right: ICDYHCT */}
          <div className="flex flex-col rounded-xl border border-stone-200 p-3">
            <div className="mb-2 flex items-center justify-between">
              <span className="text-xs font-bold uppercase text-teal-700">
                2. Chẩn đoán YHCT (ICDYHCT - Mã U)
              </span>
              {selectedYhct.code && (
                <span className="rounded bg-teal-50 px-1.5 py-0.5 font-mono text-[11px] font-bold text-teal-700">
                  {selectedYhct.code}
                </span>
              )}
            </div>
            <div className="relative mb-2">
              <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-stone-400" />
              <input
                type="text"
                value={yhctQuery}
                onChange={(e) => setYhctQuery(e.target.value)}
                placeholder="Tìm mã U (VD: U62) hoặc bệnh danh YHCT..."
                className="w-full rounded-lg border border-stone-200 py-1.5 pr-3 pl-8 text-xs outline-none focus:border-emerald-600"
              />
            </div>
            <div className="h-56 overflow-y-auto rounded-lg border border-stone-100">
              {loading ? (
                <p className="p-4 text-center text-xs text-stone-400">Đang nạp ICDYHCT...</p>
              ) : yhctMatches.length === 0 ? (
                <p className="p-4 text-center text-xs text-stone-400">
                  Không có mã U khớp tự động — nhập từ khóa để tìm.
                </p>
              ) : (
                <ul className="divide-y divide-stone-100">
                  {yhctMatches.map((item) => {
                    const active = selectedYhct.code === item.icd_code
                    return (
                      <li key={item.icd_code}>
                        <button
                          type="button"
                          onClick={() => handleAttachYhct(item)}
                          className={`flex w-full items-start gap-2 px-2.5 py-1.5 text-left text-xs transition ${
                            active ? 'bg-teal-50 font-semibold text-teal-900' : 'hover:bg-stone-50'
                          }`}
                        >
                          <span className="shrink-0 rounded bg-teal-50 px-1.5 py-0.5 font-mono text-[11px] font-bold text-teal-700">
                            {item.icd_code}
                          </span>
                          <span className="flex-1 text-stone-800">{item.name_vi}</span>
                        </button>
                      </li>
                    )
                  })}
                </ul>
              )}
            </div>
            <div className="mt-2 flex gap-1.5">
              <input
                type="text"
                value={selectedYhct.name}
                onChange={(e) => setSelectedYhct((p) => ({ ...p, name: e.target.value }))}
                placeholder="Bệnh danh YHCT (VD: Lạc chẩm, Yêu thống)..."
                className="flex-1 rounded-lg border border-stone-200 px-2.5 py-1.5 text-xs outline-none focus:border-emerald-600"
              />
              <button
                type="button"
                onClick={handleAddCurrentPairToQueue}
                disabled={
                  !selectedIcd.name.trim() &&
                  !selectedYhct.name.trim() &&
                  !icdQuery.trim() &&
                  !yhctQuery.trim()
                }
                className={`inline-flex shrink-0 items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-semibold disabled:opacity-40 ${
                  isPrimaryMode
                    ? 'border-rose-200 bg-rose-50 text-rose-800 hover:bg-rose-100'
                    : 'border-sky-200 bg-sky-50 text-sky-800 hover:bg-sky-100'
                }`}
              >
                <Plus className="h-3.5 w-3.5" />
                Thêm dòng
              </button>
            </div>
          </div>
        </div>

        <div className="flex justify-end gap-2 border-t border-stone-200 pt-3">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-stone-200 px-4 py-2 text-xs font-medium text-stone-700 hover:bg-stone-50"
          >
            Hủy
          </button>
          <button
            type="button"
            onClick={handleSubmit}
            className={`rounded-xl px-5 py-2 text-xs font-semibold text-white ${
              isPrimaryMode
                ? 'bg-rose-600 hover:bg-rose-700'
                : 'bg-sky-600 hover:bg-sky-700'
            }`}
          >
            {isPrimaryMode
              ? queuedItems.length > 0
                ? `Thêm ${queuedItems.length} chẩn đoán CHÍNH`
                : 'Thêm chẩn đoán CHÍNH'
              : queuedItems.length > 0
                ? `Thêm ${queuedItems.length} chẩn đoán PHỤ`
                : 'Thêm chẩn đoán PHỤ'}
          </button>
        </div>
      </div>
    </Modal>
  )
}

/* ============================================================================
 * 2. Procedure Order Modal (Chỉ định F6 — Locked catalog unit prices!)
 * ============================================================================ */
export function ProcedureOrderModal({
  open,
  treatments,
  rows,
  locked,
  saving,
  onClose,
  onSave,
}: {
  open: boolean
  treatments: Treatment[]
  rows: TreatmentOrderRow[]
  locked: boolean
  saving: boolean
  onClose: () => void
  onSave: (nextRows: TreatmentOrderRow[]) => Promise<void>
}) {
  const [draft, setDraft] = useState<TreatmentOrderRow[]>([])

  useEffect(() => {
    if (open) {
      setDraft(
        rows.length > 0
          ? rows.map((r) => ({ ...r }))
          : [{ treatment_id: '', treatment_name: '', sessions: '1', unit_price: '0' }]
      )
    }
  }, [open, rows])

  const addRow = () =>
    setDraft((prev) => [
      ...prev,
      { treatment_id: '', treatment_name: '', sessions: '1', unit_price: '0' },
    ])

  const total = draft.reduce(
    (sum, r) => sum + Math.max(1, Number(r.sessions) || 1) * Math.max(0, Number(r.unit_price) || 0),
    0
  )

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Chỉ định Thủ thuật YHCT (F6)"
      maxWidthClass="max-w-3xl"
    >
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <p className="text-xs text-stone-500">
            Đơn giá thủ thuật lấy cố định từ Danh mục Thủ thuật YHCT.
          </p>
          {!locked && (
            <button
              type="button"
              onClick={addRow}
              className="inline-flex items-center gap-1 rounded-lg bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-800 hover:bg-emerald-100"
            >
              <Plus className="h-3.5 w-3.5" />
              Thêm thủ thuật
            </button>
          )}
        </div>

        <div className="space-y-2">
          {draft.map((row, idx) => (
            <div
              key={idx}
              className="grid grid-cols-1 gap-2 rounded-xl border border-stone-200 bg-stone-50/60 p-3 sm:grid-cols-12 sm:items-end"
            >
              <div className="sm:col-span-6">
                <label className="mb-1 block text-[11px] font-medium text-stone-500">
                  Tên thủ thuật
                </label>
                <TreatmentSearchSelect
                  treatments={treatments}
                  value={row.treatment_id}
                  onChange={(t) =>
                    setDraft((prev) =>
                      prev.map((r, i) =>
                        i === idx
                          ? {
                              ...r,
                              treatment_id: t ? String(t.id) : '',
                              treatment_name: t ? t.name : '',
                              unit_price: t ? String(t.price) : '0',
                            }
                          : r
                      )
                    )
                  }
                />
              </div>
              <div className="sm:col-span-2">
                <label className="mb-1 block text-[11px] font-medium text-stone-500">Số lần</label>
                <input
                  type="number"
                  min="1"
                  disabled={locked}
                  value={row.sessions}
                  onChange={(e) =>
                    setDraft((prev) =>
                      prev.map((r, i) => (i === idx ? { ...r, sessions: e.target.value } : r))
                    )
                  }
                  className="w-full rounded-lg border border-stone-200 bg-white px-2.5 py-1.5 text-xs outline-none focus:border-emerald-600 disabled:bg-stone-100"
                />
              </div>
              <div className="sm:col-span-3">
                <label className="mb-1 block text-[11px] font-medium text-stone-500">
                  Đơn giá (cố định)
                </label>
                <input
                  type="text"
                  readOnly
                  tabIndex={-1}
                  value={formatCurrency(Number(row.unit_price) || 0)}
                  className="w-full cursor-not-allowed rounded-lg border border-stone-200 bg-stone-100 px-2.5 py-1.5 text-right text-xs font-medium text-stone-600"
                />
              </div>
              <div className="flex justify-end sm:col-span-1">
                {!locked && (
                  <button
                    type="button"
                    onClick={() => setDraft((prev) => prev.filter((_, i) => i !== idx))}
                    className="rounded-lg p-1.5 text-stone-400 hover:bg-rose-50 hover:text-rose-600"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>

        <div className="flex items-center justify-between border-t border-stone-200 pt-3">
          <p className="text-sm font-bold text-emerald-800">
            Tổng tiền thủ thuật: {formatCurrency(total)}
          </p>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-stone-200 px-4 py-2 text-xs font-medium text-stone-700 hover:bg-stone-50"
            >
              Đóng
            </button>
            {!locked && (
              <button
                type="button"
                disabled={saving}
                onClick={() =>
                  void onSave(draft.filter((r) => r.treatment_name.trim().length > 0))
                }
                className="rounded-xl bg-emerald-700 px-5 py-2 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-60"
              >
                {saving ? 'Đang lưu...' : 'Lưu chỉ định'}
              </button>
            )}
          </div>
        </div>
      </div>
    </Modal>
  )
}

/* ============================================================================
 * 3. Prescription Order Modal (Kê đơn F5 — Thuốc thang + Thành phẩm + Vật tư)
 * ============================================================================ */
export function PrescriptionOrderModal({
  open,
  herbs,
  finishedMedicines,
  medicalSupplies,
  initialFormulaName,
  initialDosageDays,
  initialUsageInstructions,
  initialHerbRows,
  initialPillRows,
  initialSupplyRows,
  locked,
  saving,
  onClose,
  onSave,
}: {
  open: boolean
  herbs: Herb[]
  finishedMedicines: Herb[]
  medicalSupplies: Herb[]
  initialFormulaName: string
  initialDosageDays: string
  initialUsageInstructions: string
  initialHerbRows: HerbOrderRow[]
  initialPillRows: PillOrderRow[]
  initialSupplyRows: SupplyOrderRow[]
  locked: boolean
  saving: boolean
  onClose: () => void
  onSave: (payload: {
    formulaName: string
    dosageDays: string
    usageInstructions: string
    herbRows: HerbOrderRow[]
    pillRows: PillOrderRow[]
    supplyRows: SupplyOrderRow[]
  }) => Promise<void>
}) {
  const [tab, setTab] = useState<'decoction' | 'pills' | 'supplies'>('decoction')
  const [formulaName, setFormulaName] = useState('')
  const [dosageDays, setDosageDays] = useState('0')
  const [usageInstructions, setUsageInstructions] = useState('')
  const [herbRows, setHerbRows] = useState<HerbOrderRow[]>([])
  const [pillRows, setPillRows] = useState<PillOrderRow[]>([])
  const [supplyRows, setSupplyRows] = useState<SupplyOrderRow[]>([])

  useEffect(() => {
    if (!open) return
    setFormulaName(initialFormulaName)
    setDosageDays(initialDosageDays || '0')
    setUsageInstructions(initialUsageInstructions)
    setHerbRows(initialHerbRows.map((r) => ({ ...r })))
    setPillRows(initialPillRows.map((r) => ({ ...r })))
    setSupplyRows(initialSupplyRows.map((r) => ({ ...r })))
    if (initialHerbRows.length > 0) setTab('decoction')
    else if (initialPillRows.length > 0) setTab('pills')
    else setTab('decoction')
  }, [
    open,
    initialFormulaName,
    initialDosageDays,
    initialUsageInstructions,
    initialHerbRows,
    initialPillRows,
    initialSupplyRows,
  ])

  const decoctionTotal =
    Math.max(0, Number(dosageDays) || 0) *
    Math.round(
      herbRows.reduce(
        (s, h) => s + Math.max(0, Number(h.dosage_grams) || 0) * Math.max(0, Number(h.unit_price) || 0),
        0
      )
    )

  const pillTotal = pillRows.reduce(
    (s, p) => s + Math.max(0, parseFloat(p.quantity) || 0) * Math.max(0, Number(p.unit_price) || 0),
    0
  )

  return (
    <Modal open={open} onClose={onClose} title="Kê đơn thuốc & Vật tư (F5)" maxWidthClass="max-w-4xl">
      <div className="space-y-4">
        {/* Tabs */}
        <div className="flex flex-wrap gap-2 border-b border-stone-200 pb-2.5">
          {(
            [
              ['decoction', `Thuốc thang Đông y (${herbRows.length})`],
              ['pills', `Thuốc thành phẩm (${pillRows.length})`],
              ['supplies', `Vật tư y tế nội bộ (${supplyRows.length})`],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setTab(key)}
              className={`rounded-xl px-3.5 py-1.5 text-xs font-semibold transition ${
                tab === key
                  ? 'bg-blue-600 text-white'
                  : 'bg-stone-100 text-stone-600 hover:bg-stone-200'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {tab === 'decoction' && (
          <div className="space-y-3">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="sm:col-span-2">
                <label className="mb-1 block text-xs font-medium text-stone-700">
                  Tên bài thuốc / Phương thang
                </label>
                <input
                  type="text"
                  disabled={locked}
                  value={formulaName}
                  onChange={(e) => setFormulaName(e.target.value)}
                  placeholder="VD: Độc hoạt tang ký sinh gia giảm"
                  className="w-full rounded-lg border border-stone-200 px-3 py-1.5 text-xs outline-none focus:border-blue-600 disabled:bg-stone-100"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-stone-700">Số thang</label>
                <input
                  type="number"
                  min="0"
                  disabled={locked}
                  value={dosageDays}
                  onChange={(e) => setDosageDays(e.target.value)}
                  className="w-full rounded-lg border border-stone-200 px-3 py-1.5 text-xs outline-none focus:border-blue-600 disabled:bg-stone-100"
                />
              </div>
            </div>

            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-stone-700">Danh sách vị thuốc</span>
              {!locked && (
                <button
                  type="button"
                  onClick={() => {
                    if (Number(dosageDays) <= 0) setDosageDays('5')
                    setHerbRows((prev) => [
                      ...prev,
                      { herb_id: '', herb_name: '', dosage_grams: '12', unit_price: '0', notes: '' },
                    ])
                  }}
                  className="inline-flex items-center gap-1 rounded-lg bg-blue-50 px-2.5 py-1 text-xs font-semibold text-blue-700 hover:bg-blue-100"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Thêm vị thuốc
                </button>
              )}
            </div>

            <div className="space-y-2">
              {herbRows.map((row, idx) => (
                <div
                  key={idx}
                  className="grid grid-cols-1 gap-2 rounded-lg border border-stone-200 bg-stone-50/70 p-2.5 sm:grid-cols-12 sm:items-center"
                >
                  <div className="sm:col-span-5">
                    <select
                      disabled={locked}
                      value={row.herb_id}
                      onChange={(e) => {
                        const h = herbs.find((x) => String(x.id) === e.target.value)
                        setHerbRows((prev) =>
                          prev.map((r, i) =>
                            i === idx
                              ? {
                                  ...r,
                                  herb_id: e.target.value,
                                  herb_name: h ? h.name : '',
                                  unit_price: h ? String(h.unit_price) : '0',
                                }
                              : r
                          )
                        )
                      }}
                      className="w-full rounded-lg border border-stone-200 bg-white px-2.5 py-1.5 text-xs outline-none focus:border-blue-600"
                    >
                      <option value="">-- Chọn vị thuốc --</option>
                      {herbs.map((h) => (
                        <option key={h.id} value={h.id}>
                          {h.name} (tồn {h.stock_quantity} {h.unit})
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="sm:col-span-2">
                    <input
                      type="number"
                      min="1"
                      disabled={locked}
                      value={row.dosage_grams}
                      onChange={(e) =>
                        setHerbRows((prev) =>
                          prev.map((r, i) =>
                            i === idx ? { ...r, dosage_grams: e.target.value } : r
                          )
                        )
                      }
                      placeholder="Gram"
                      className="w-full rounded-lg border border-stone-200 bg-white px-2 py-1.5 text-xs outline-none"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <input
                      type="text"
                      readOnly
                      value={`${formatCurrency(Number(row.unit_price) || 0)}/g`}
                      className="w-full cursor-not-allowed rounded-lg border border-stone-200 bg-stone-100 px-2 py-1.5 text-right text-xs text-stone-600"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <input
                      type="text"
                      disabled={locked}
                      value={row.notes}
                      onChange={(e) =>
                        setHerbRows((prev) =>
                          prev.map((r, i) => (i === idx ? { ...r, notes: e.target.value } : r))
                        )
                      }
                      placeholder="Sắc sau..."
                      className="w-full rounded-lg border border-stone-200 bg-white px-2 py-1.5 text-xs outline-none"
                    />
                  </div>
                  <div className="flex justify-end sm:col-span-1">
                    {!locked && (
                      <button
                        type="button"
                        onClick={() => setHerbRows((prev) => prev.filter((_, i) => i !== idx))}
                        className="rounded p-1 text-stone-400 hover:bg-rose-50 hover:text-rose-600"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-stone-700">
                Cách sắc &amp; Cách dùng thuốc thang
              </label>
              <input
                type="text"
                disabled={locked}
                value={usageInstructions}
                onChange={(e) => setUsageInstructions(e.target.value)}
                placeholder="VD: Ngày sắc 1 thang, chia uống 2 lần sau ăn..."
                className="w-full rounded-lg border border-stone-200 px-3 py-1.5 text-xs outline-none focus:border-blue-600 disabled:bg-stone-100"
              />
            </div>
          </div>
        )}

        {tab === 'pills' && (
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-stone-700">
                Thuốc thành phẩm (đơn giá cố định từ kho)
              </span>
              {!locked && (
                <button
                  type="button"
                  onClick={() =>
                    setPillRows((prev) => [
                      ...prev,
                      {
                        herb_id: '',
                        medicine_name: '',
                        quantity: '1',
                        unit: 'Hộp',
                        unit_price: '0',
                        usage_instructions: '',
                      },
                    ])
                  }
                  className="inline-flex items-center gap-1 rounded-lg bg-blue-50 px-2.5 py-1 text-xs font-semibold text-blue-700 hover:bg-blue-100"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Thêm thuốc thành phẩm
                </button>
              )}
            </div>

            <div className="space-y-2">
              {pillRows.map((row, idx) => (
                <div
                  key={idx}
                  className="grid grid-cols-1 gap-2 rounded-lg border border-stone-200 bg-stone-50/70 p-2.5 sm:grid-cols-12 sm:items-end"
                >
                  <div className="sm:col-span-5">
                    <label className="mb-0.5 block text-[11px] text-stone-500">Tên thuốc</label>
                    <MedicineSearchSelect
                      items={finishedMedicines}
                      value={row.herb_id}
                      onChange={(m) =>
                        setPillRows((prev) =>
                          prev.map((r, i) =>
                            i === idx
                              ? {
                                  ...r,
                                  herb_id: m ? String(m.id) : '',
                                  medicine_name: m ? m.name : '',
                                  unit: m?.unit || 'Hộp',
                                  unit_price: m ? String(m.unit_price) : '0',
                                }
                              : r
                          )
                        )
                      }
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="mb-0.5 block text-[11px] text-stone-500">
                      SL ({row.unit})
                    </label>
                    <input
                      type="number"
                      min="1"
                      disabled={locked}
                      value={row.quantity}
                      onChange={(e) =>
                        setPillRows((prev) =>
                          prev.map((r, i) => (i === idx ? { ...r, quantity: e.target.value } : r))
                        )
                      }
                      className="w-full rounded-lg border border-stone-200 bg-white px-2 py-1.5 text-xs"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="mb-0.5 block text-[11px] text-stone-500">Đơn giá</label>
                    <input
                      type="text"
                      readOnly
                      value={formatCurrency(Number(row.unit_price) || 0)}
                      className="w-full cursor-not-allowed rounded-lg border border-stone-200 bg-stone-100 px-2 py-1.5 text-right text-xs text-stone-600"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="mb-0.5 block text-[11px] text-stone-500">Cách dùng</label>
                    <input
                      type="text"
                      disabled={locked}
                      value={row.usage_instructions}
                      onChange={(e) =>
                        setPillRows((prev) =>
                          prev.map((r, i) =>
                            i === idx ? { ...r, usage_instructions: e.target.value } : r
                          )
                        )
                      }
                      placeholder="Sáng 2, chiều 2"
                      className="w-full rounded-lg border border-stone-200 bg-white px-2 py-1.5 text-xs"
                    />
                  </div>
                  <div className="flex justify-end sm:col-span-1">
                    {!locked && (
                      <button
                        type="button"
                        onClick={() => setPillRows((prev) => prev.filter((_, i) => i !== idx))}
                        className="rounded p-1 text-stone-400 hover:bg-rose-50 hover:text-rose-600"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {tab === 'supplies' && (
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-stone-700">
                Vật tư tiêu hao nội bộ (không in lên phiếu thu BN)
              </span>
              {!locked && (
                <button
                  type="button"
                  onClick={() =>
                    setSupplyRows((prev) => [
                      ...prev,
                      {
                        herb_id: '',
                        supply_name: '',
                        quantity: '1',
                        unit: 'Cái',
                        unit_price: '0',
                        notes: '',
                      },
                    ])
                  }
                  className="inline-flex items-center gap-1 rounded-lg bg-stone-100 px-2.5 py-1 text-xs font-semibold text-stone-700 hover:bg-stone-200"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Thêm vật tư
                </button>
              )}
            </div>

            <div className="space-y-2">
              {supplyRows.map((row, idx) => (
                <div
                  key={idx}
                  className="grid grid-cols-1 gap-2 rounded-lg border border-stone-200 bg-stone-50/70 p-2.5 sm:grid-cols-12 sm:items-end"
                >
                  <div className="sm:col-span-6">
                    <MedicineSearchSelect
                      items={medicalSupplies}
                      value={row.herb_id}
                      onChange={(m) =>
                        setSupplyRows((prev) =>
                          prev.map((r, i) =>
                            i === idx
                              ? {
                                  ...r,
                                  herb_id: m ? String(m.id) : '',
                                  supply_name: m ? m.name : '',
                                  unit: m?.unit || 'Cái',
                                  unit_price: m ? String(m.unit_price) : '0',
                                }
                              : r
                          )
                        )
                      }
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <input
                      type="number"
                      min="1"
                      disabled={locked}
                      value={row.quantity}
                      onChange={(e) =>
                        setSupplyRows((prev) =>
                          prev.map((r, i) => (i === idx ? { ...r, quantity: e.target.value } : r))
                        )
                      }
                      className="w-full rounded-lg border border-stone-200 bg-white px-2 py-1.5 text-xs"
                    />
                  </div>
                  <div className="sm:col-span-3">
                    <input
                      type="text"
                      disabled={locked}
                      value={row.notes}
                      onChange={(e) =>
                        setSupplyRows((prev) =>
                          prev.map((r, i) => (i === idx ? { ...r, notes: e.target.value } : r))
                        )
                      }
                      placeholder="Ghi chú..."
                      className="w-full rounded-lg border border-stone-200 bg-white px-2 py-1.5 text-xs"
                    />
                  </div>
                  <div className="flex justify-end sm:col-span-1">
                    {!locked && (
                      <button
                        type="button"
                        onClick={() => setSupplyRows((prev) => prev.filter((_, i) => i !== idx))}
                        className="rounded p-1 text-stone-400 hover:bg-rose-50 hover:text-rose-600"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-stone-200 pt-3">
          <div className="text-xs text-stone-600">
            Thuốc thang: <strong className="text-stone-900">{formatCurrency(decoctionTotal)}</strong> •
            Thành phẩm: <strong className="text-stone-900">{formatCurrency(pillTotal)}</strong>
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-stone-200 px-4 py-2 text-xs font-medium text-stone-700 hover:bg-stone-50"
            >
              Đóng
            </button>
            {!locked && (
              <button
                type="button"
                disabled={saving}
                onClick={() =>
                  void onSave({
                    formulaName,
                    dosageDays,
                    usageInstructions,
                    herbRows: herbRows.filter((h) => h.herb_name.trim().length > 0),
                    pillRows: pillRows.filter((p) => p.medicine_name.trim().length > 0),
                    supplyRows: supplyRows.filter((s) => s.supply_name.trim().length > 0),
                  })
                }
                className="rounded-xl bg-blue-600 px-5 py-2 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-60"
              >
                {saving ? 'Đang lưu...' : 'Lưu đơn thuốc'}
              </button>
            )}
          </div>
        </div>
      </div>
    </Modal>
  )
}

/* ============================================================================
 * 4. Quick Receive Patient Into Queue Modal (+ button in DS KHÁM)
 * ============================================================================ */
export function ReceivePatientModal({
  open,
  patients,
  defaultRoom,
  saving,
  onClose,
  onConfirm,
}: {
  open: boolean
  patients: Patient[]
  defaultRoom: string
  saving: boolean
  onClose: () => void
  onConfirm: (patientId: number, room: string, examStatus: 'Chờ khám' | 'Đang khám') => Promise<void>
}) {
  const [patientId, setPatientId] = useState('')
  const [room, setRoom] = useState(defaultRoom)
  const [examStatus, setExamStatus] = useState<'Chờ khám' | 'Đang khám'>('Đang khám')

  useEffect(() => {
    if (open) {
      setPatientId('')
      setRoom(defaultRoom)
      setExamStatus('Đang khám')
    }
  }, [open, defaultRoom])

  return (
    <Modal open={open} onClose={onClose} title="Tiếp nhận bệnh nhân vào Phòng khám">
      <div className="space-y-4">
        <div>
          <label className="mb-1 block text-xs font-medium text-stone-700">
            Chọn bệnh nhân <span className="text-rose-500">*</span>
          </label>
          <PatientSearchSelect patients={patients} value={patientId} onChange={setPatientId} />
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs font-medium text-stone-700">Phòng khám</label>
            <select
              value={room}
              onChange={(e) => setRoom(e.target.value)}
              className="w-full rounded-xl border border-stone-200 bg-white px-3 py-2 text-xs outline-none focus:border-emerald-600"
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
              value={examStatus}
              onChange={(e) => setExamStatus(e.target.value as 'Chờ khám' | 'Đang khám')}
              className="w-full rounded-xl border border-stone-200 bg-white px-3 py-2 text-xs outline-none focus:border-emerald-600"
            >
              <option value="Đang khám">Đang khám</option>
              <option value="Chờ khám">Chờ khám</option>
            </select>
          </div>
        </div>

        <div className="flex justify-end gap-2 border-t border-stone-200 pt-3">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-stone-200 px-4 py-2 text-xs font-medium text-stone-700 hover:bg-stone-50"
          >
            Hủy
          </button>
          <button
            type="button"
            disabled={!patientId || saving}
            onClick={() => void onConfirm(Number(patientId), room, examStatus)}
            className="rounded-xl bg-emerald-700 px-5 py-2 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-60"
          >
            {saving ? 'Đang tạo...' : 'Tiếp nhận vào khám'}
          </button>
        </div>
      </div>
    </Modal>
  )
}
