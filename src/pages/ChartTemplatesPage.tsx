import { useCallback, useEffect, useMemo, useState } from 'react'
import type { FormEvent } from 'react'
import {
  Copy,
  Edit3,
  FileText,
  Plus,
  Save,
  Search,
  Trash2,
} from 'lucide-react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../contexts/AuthContext'
import { Modal } from '../components/Modal'
import { DEFAULT_PAGE_SIZE, PaginationBar, usePagination } from '../components/PaginationBar'
import { compareVi } from '../lib/format'
import {
  loadIcd10Catalog,
  loadIcdYhctCatalog,
  searchCatalogDiseases,
} from '../lib/icd10Catalog'
import type { CatalogDiseaseItem, DiseaseCatalogType } from '../lib/icd10Catalog'
import {
  EMPTY_CHART_TEMPLATE_DATA,
  normalizeChartTemplateData,
} from '../lib/chartTemplateUtils'
import type { ChartTemplateData } from '../lib/chartTemplateUtils'
import type { ClinicalTemplate, Json } from '../types/database'

interface ChartTemplatesPageProps {
  onNotify: (message: string, type?: 'success' | 'error') => void
}

type TemplateModalTab = 'general' | 'yhhd' | 'yhct' | 'treatment' | 'summary'

const MODAL_TABS: { key: TemplateModalTab; label: string }[] = [
  { key: 'general', label: 'Thông tin & Chẩn đoán' },
  { key: 'yhhd', label: 'A. Y học hiện đại' },
  { key: 'yhct', label: 'B. Tứ chẩn & Biện chứng' },
  { key: 'treatment', label: 'C. Điều trị & Tiên lượng' },
  { key: 'summary', label: 'Tổng kết & Diễn tiến' },
]

function TemplateIcdPicker({
  label,
  catalogType,
  textValue,
  codeValue,
  onChangeText,
  onChangeCode,
  placeholder,
}: {
  label: string
  catalogType: DiseaseCatalogType
  textValue: string
  codeValue: string
  onChangeText: (v: string) => void
  onChangeCode: (v: string) => void
  placeholder?: string
}) {
  const [open, setOpen] = useState(false)
  const [items, setItems] = useState<CatalogDiseaseItem[]>([])
  const [loaded, setLoaded] = useState(false)

  const ensureLoaded = async () => {
    if (loaded) return
    try {
      const bundle =
        catalogType === 'ICD10' ? await loadIcd10Catalog() : await loadIcdYhctCatalog()
      setItems(bundle.items)
      setLoaded(true)
    } catch {
      // fallback to manual input
    }
  }

  const results = useMemo(() => {
    if (!open || items.length === 0) return []
    const q = (textValue || codeValue).trim()
    return searchCatalogDiseases(items, q, { limit: 20 })
  }, [open, items, textValue, codeValue])

  return (
    <div className="relative">
      <label className="mb-1 block text-xs font-semibold text-stone-700">{label}</label>
      <div className="flex gap-2">
        <input
          type="text"
          value={textValue}
          onFocus={() => {
            setOpen(true)
            void ensureLoaded()
          }}
          onBlur={() => window.setTimeout(() => setOpen(false), 180)}
          onChange={(e) => {
            onChangeText(e.target.value)
            setOpen(true)
          }}
          placeholder={placeholder}
          className="flex-1 rounded-xl border border-stone-200 px-3 py-2 text-xs outline-none focus:border-emerald-600"
        />
        <input
          type="text"
          value={codeValue}
          onChange={(e) => onChangeCode(e.target.value)}
          placeholder="Mã ICD"
          className="w-24 shrink-0 rounded-xl border border-stone-200 px-2.5 py-2 text-center font-mono text-xs font-semibold outline-none focus:border-emerald-600"
        />
      </div>
      {open && results.length > 0 && (
        <div className="absolute left-0 right-0 z-30 mt-1 max-h-52 overflow-y-auto rounded-xl border border-stone-200 bg-white py-1 shadow-lg">
          {results.map((item) => (
            <button
              key={`${item.icd_code}-${item.name_vi}`}
              type="button"
              onMouseDown={(e) => {
                e.preventDefault()
                onChangeText(item.name_vi)
                onChangeCode(item.icd_code)
                setOpen(false)
              }}
              className="flex w-full items-baseline gap-2 px-3 py-1.5 text-left text-xs hover:bg-emerald-50"
            >
              <span className="shrink-0 font-mono font-bold text-emerald-700">{item.icd_code}</span>
              <span className="truncate text-stone-700">{item.name_vi}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

export function ChartTemplatesPage({ onNotify }: ChartTemplatesPageProps) {
  const { user, profile, isManager, permissions } = useAuth()
  const [templates, setTemplates] = useState<ClinicalTemplate[]>([])
  const [loading, setLoading] = useState(true)
  const [search, setSearch] = useState('')

  // Modal state
  const [modalOpen, setModalOpen] = useState(false)
  const [editing, setEditing] = useState<ClinicalTemplate | null>(null)
  const [modalTab, setModalTab] = useState<TemplateModalTab>('general')
  const [name, setName] = useState('')
  const [notes, setNotes] = useState('')
  const [progression, setProgression] = useState('')
  const [otherOrders, setOtherOrders] = useState('')
  const [chartData, setChartData] = useState<ChartTemplateData>({ ...EMPTY_CHART_TEMPLATE_DATA })
  const [saving, setSaving] = useState(false)

  const canEdit = permissions.canEditClinical || permissions.canManageCatalogs

  const loadTemplates = useCallback(async () => {
    setLoading(true)
    const { data, error } = await supabase
      .from('clinical_templates')
      .select('*')
      .order('updated_at', { ascending: false })
    if (error) {
      onNotify(`Không thể tải danh sách bệnh án mẫu: ${error.message}`, 'error')
    } else {
      setTemplates(data ?? [])
    }
    setLoading(false)
  }, [onNotify])

  useEffect(() => {
    void loadTemplates()
  }, [loadTemplates])

  const patchChart = <K extends keyof ChartTemplateData>(key: K, value: ChartTemplateData[K]) => {
    setChartData((prev) => ({ ...prev, [key]: value }))
  }

  const openCreateModal = () => {
    setEditing(null)
    setModalTab('general')
    setName('')
    setNotes('')
    setProgression('')
    setOtherOrders('')
    setChartData({ ...EMPTY_CHART_TEMPLATE_DATA })
    setModalOpen(true)
  }

  const openEditModal = (tpl: ClinicalTemplate) => {
    setEditing(tpl)
    setModalTab('general')
    setName(tpl.name)
    setNotes(tpl.notes || '')
    setProgression(tpl.progression || '')
    setOtherOrders(tpl.other_orders || '')
    const normalized = normalizeChartTemplateData(tpl.chart_data)
    if (!normalized.tcm_treatment_principle && tpl.treatment_principle) {
      normalized.tcm_treatment_principle = tpl.treatment_principle
    }
    setChartData(normalized)
    setModalOpen(true)
  }

  const openDuplicateModal = (tpl: ClinicalTemplate) => {
    setEditing(null)
    setModalTab('general')
    setName(`${tpl.name} (Bản sao)`)
    setNotes(tpl.notes || '')
    setProgression(tpl.progression || '')
    setOtherOrders(tpl.other_orders || '')
    setChartData(normalizeChartTemplateData(tpl.chart_data))
    setModalOpen(true)
  }

  const handleSave = async (e: FormEvent) => {
    e.preventDefault()
    if (!user || !profile?.clinic_id) return
    const cleanName = name.trim()
    if (!cleanName) {
      onNotify('Vui lòng nhập tên bệnh án mẫu.', 'error')
      return
    }

    setSaving(true)
    try {
      // Keep synchronized main diagnoses
      const syncedData: ChartTemplateData = {
        ...chartData,
        part2_yhhd_main: chartData.part2_yhhd_main.trim() || chartData.yhhd_exam_main.trim(),
        part2_yhhd_main_code:
          chartData.part2_yhhd_main_code.trim() || chartData.yhhd_exam_main_code.trim(),
        yhhd_discharge_main:
          chartData.yhhd_discharge_main.trim() || chartData.yhhd_exam_main.trim(),
        yhhd_discharge_main_code:
          chartData.yhhd_discharge_main_code.trim() || chartData.yhhd_exam_main_code.trim(),
        yhct_discharge_main:
          chartData.yhct_discharge_main.trim() || chartData.yhct_exam_main.trim(),
        yhct_discharge_main_code:
          chartData.yhct_discharge_main_code.trim() || chartData.yhct_exam_main_code.trim(),
      }

      const icdDiagnoses: Array<Record<string, unknown>> = []
      if (syncedData.yhhd_exam_main || syncedData.yhct_exam_main) {
        icdDiagnoses.push({
          id: 'primary',
          icdCode: syncedData.yhhd_exam_main_code,
          icdName: syncedData.yhhd_exam_main,
          yhctCode: syncedData.yhct_exam_main_code,
          yhctName: syncedData.yhct_exam_main,
          isPrimary: true,
        })
      }

      const payload = {
        name: cleanName,
        notes: notes.trim() || null,
        progression: progression.trim() || null,
        other_orders: otherOrders.trim() || null,
        treatment_principle: syncedData.tcm_treatment_principle.trim() || null,
        icd_diagnoses: icdDiagnoses as unknown as Json,
        chart_data: syncedData as unknown as Json,
      }

      if (editing) {
        const { error } = await supabase
          .from('clinical_templates')
          .update(payload)
          .eq('id', editing.id)
        if (error) throw error
        onNotify(`Đã cập nhật bệnh án mẫu "${cleanName}".`)
      } else {
        const { error } = await supabase.from('clinical_templates').insert({
          ...payload,
          clinic_id: profile.clinic_id,
          user_id: user.id,
        })
        if (error) throw error
        onNotify(`Đã thêm bệnh án mẫu "${cleanName}".`)
      }

      setModalOpen(false)
      await loadTemplates()
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : 'Không thể lưu bệnh án mẫu.',
        'error'
      )
    } finally {
      setSaving(false)
    }
  }

  const handleDelete = async (tpl: ClinicalTemplate) => {
    if (!window.confirm(`Xác nhận xóa bệnh án mẫu "${tpl.name}"?`)) return
    const { error } = await supabase.from('clinical_templates').delete().eq('id', tpl.id)
    if (error) {
      onNotify(`Không thể xóa bệnh án mẫu: ${error.message}`, 'error')
      return
    }
    onNotify(`Đã xóa bệnh án mẫu "${tpl.name}".`)
    await loadTemplates()
  }

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    const list = templates.filter((t) => {
      if (!q) return true
      const d = normalizeChartTemplateData(t.chart_data)
      return (
        t.name.toLowerCase().includes(q) ||
        (t.notes || '').toLowerCase().includes(q) ||
        d.yhhd_exam_main.toLowerCase().includes(q) ||
        d.yhhd_exam_main_code.toLowerCase().includes(q) ||
        d.yhct_exam_main.toLowerCase().includes(q) ||
        d.yhct_exam_main_code.toLowerCase().includes(q) ||
        d.tcm_diag_benh_danh.toLowerCase().includes(q) ||
        d.tcm_treatment_principle.toLowerCase().includes(q)
      )
    })
    return list.sort((a, b) => compareVi(a.name, b.name))
  }, [templates, search])

  const { page, setPage, totalPages, pageItems } = usePagination(
    filtered,
    DEFAULT_PAGE_SIZE,
    search
  )

  return (
    <div className="space-y-5">
      {/* Toolbar */}
      <div className="flex flex-col gap-3 rounded-2xl bg-white p-4 shadow-xs ring-1 ring-stone-200/80 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative flex-1 sm:max-w-md">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-stone-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Tìm theo tên bệnh án mẫu, mã ICD, bệnh danh YHCT, pháp điều trị..."
            className="w-full rounded-xl border border-stone-200 bg-stone-50/70 py-2 pl-10 pr-3.5 text-sm outline-none transition focus:border-emerald-600 focus:bg-white"
          />
        </div>

        <div className="flex items-center gap-2.5">
          <span className="rounded-xl bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-800 ring-1 ring-emerald-200">
            Tổng: {filtered.length} mẫu
          </span>
          {canEdit && (
            <button
              type="button"
              onClick={openCreateModal}
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-700 px-4 py-2 text-sm font-semibold text-white shadow-xs transition hover:bg-emerald-800"
            >
              <Plus className="h-4 w-4" />
              Thêm bệnh án mẫu
            </button>
          )}
        </div>
      </div>

      {/* Table */}
      <div className="overflow-hidden rounded-2xl bg-white shadow-xs ring-1 ring-stone-200/80">
        {loading ? (
          <div className="space-y-3 p-5">
            {[1, 2, 3].map((i) => (
              <div key={i} className="h-14 animate-pulse rounded-xl bg-stone-100" />
            ))}
          </div>
        ) : filtered.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-4 py-16 text-center">
            <FileText className="mb-3 h-10 w-10 text-stone-300" />
            <p className="text-sm font-semibold text-stone-800">
              {search ? 'Không tìm thấy bệnh án mẫu phù hợp' : 'Chưa có bệnh án mẫu nào'}
            </p>
            <p className="mt-1 text-xs text-stone-500">
              Bấm <strong>Thêm bệnh án mẫu</strong> để tạo mẫu mới, hoặc bấm <strong>Lưu làm mẫu</strong>{' '}
              trực tiếp từ một Bệnh án YHCT đã lập.
            </p>
          </div>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-stone-200 bg-stone-50/80 text-[11px] font-semibold uppercase tracking-wide text-stone-500">
                    <th className="w-12 px-4 py-3 text-center">STT</th>
                    <th className="px-4 py-3">Tên bệnh án mẫu</th>
                    <th className="px-4 py-3">Chẩn đoán YHHĐ / YHCT</th>
                    <th className="px-4 py-3">Pháp điều trị / Phương pháp</th>
                    <th className="whitespace-nowrap px-4 py-3 text-right">Thao tác</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-100">
                  {pageItems.map((tpl, idx) => {
                    const d = normalizeChartTemplateData(tpl.chart_data)
                    return (
                      <tr key={tpl.id} className="transition hover:bg-emerald-50/20">
                        <td className="px-4 py-3 text-center font-mono text-stone-400">
                          {(page - 1) * DEFAULT_PAGE_SIZE + idx + 1}
                        </td>
                        <td className="max-w-xs px-4 py-3">
                          <p className="font-bold text-stone-900">{tpl.name}</p>
                          {tpl.notes && (
                            <p className="mt-0.5 line-clamp-1 text-[11px] text-stone-500">
                              {tpl.notes}
                            </p>
                          )}
                        </td>
                        <td className="max-w-xs px-4 py-3">
                          {d.yhhd_exam_main ? (
                            <p className="text-stone-800">
                              {d.yhhd_exam_main_code && (
                                <span className="mr-1 font-mono font-semibold text-emerald-700">
                                  [{d.yhhd_exam_main_code}]
                                </span>
                              )}
                              {d.yhhd_exam_main}
                            </p>
                          ) : null}
                          {d.yhct_exam_main || d.tcm_diag_benh_danh ? (
                            <p className="mt-0.5 text-[11px] text-stone-500">
                              {d.yhct_exam_main_code && (
                                <span className="mr-1 font-mono font-semibold text-sky-700">
                                  [{d.yhct_exam_main_code}]
                                </span>
                              )}
                              {d.yhct_exam_main || d.tcm_diag_benh_danh}
                            </p>
                          ) : null}
                          {!d.yhhd_exam_main && !d.yhct_exam_main && !d.tcm_diag_benh_danh && (
                            <span className="text-stone-400">—</span>
                          )}
                        </td>
                        <td className="max-w-xs px-4 py-3 text-stone-600">
                          <p className="line-clamp-2">
                            {d.tcm_treatment_principle ||
                              tpl.treatment_principle ||
                              d.tcm_non_drug_method ||
                              '—'}
                          </p>
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 text-right">
                          <div className="inline-flex items-center gap-1">
                            {canEdit && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => openEditModal(tpl)}
                                  title="Chỉnh sửa"
                                  className="rounded-lg p-1.5 text-stone-500 hover:bg-emerald-50 hover:text-emerald-700"
                                >
                                  <Edit3 className="h-4 w-4" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => openDuplicateModal(tpl)}
                                  title="Nhân bản mẫu"
                                  className="rounded-lg p-1.5 text-stone-500 hover:bg-sky-50 hover:text-sky-700"
                                >
                                  <Copy className="h-4 w-4" />
                                </button>
                              </>
                            )}
                            {isManager && (
                              <button
                                type="button"
                                onClick={() => void handleDelete(tpl)}
                                title="Xóa bệnh án mẫu"
                                className="rounded-lg p-1.5 text-stone-400 hover:bg-rose-50 hover:text-rose-700"
                              >
                                <Trash2 className="h-4 w-4" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>

            <PaginationBar
              page={page}
              totalPages={totalPages}
              totalItems={filtered.length}
              pageSize={DEFAULT_PAGE_SIZE}
              onPageChange={setPage}
            />
          </>
        )}
      </div>

      {/* Add / Edit Template Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? `Chỉnh sửa bệnh án mẫu: ${editing.name}` : 'Thêm bệnh án mẫu YHCT'}
        subtitle="Thiết lập sẵn nội dung chuyên môn để áp dụng nhanh khi lập Bệnh án ngoại trú YHCT"
        maxWidthClass="max-w-4xl"
      >
        <form onSubmit={handleSave} className="space-y-4">
          {/* Sub-tabs */}
          <div className="flex flex-wrap gap-1.5 rounded-xl bg-stone-100 p-1">
            {MODAL_TABS.map((t) => (
              <button
                key={t.key}
                type="button"
                onClick={() => setModalTab(t.key)}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${modalTab === t.key
                    ? 'bg-white text-emerald-800 shadow-2xs ring-1 ring-emerald-200'
                    : 'text-stone-600 hover:text-stone-900'
                  }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          {modalTab === 'general' && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-stone-700">
                    Tên bệnh án mẫu <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="VD: Đau thắt lưng — Yêu thống (Thể phong hàn thấp)"
                    className="w-full rounded-xl border border-stone-200 px-3 py-2 text-xs outline-none focus:border-emerald-600"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-stone-700">
                    Mô tả ngắn / Ghi chú
                  </label>
                  <input
                    type="text"
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="VD: Dùng cho bệnh nhân thoái hóa cột sống thắt lưng ngoại trú"
                    className="w-full rounded-xl border border-stone-200 px-3 py-2 text-xs outline-none focus:border-emerald-600"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3.5 rounded-xl border border-stone-200 bg-stone-50/50 p-3.5 sm:grid-cols-2">
                <TemplateIcdPicker
                  label="Chẩn đoán YHHĐ — Bệnh chính (ICD-10)"
                  catalogType="ICD10"
                  textValue={chartData.yhhd_exam_main}
                  codeValue={chartData.yhhd_exam_main_code}
                  onChangeText={(v) => patchChart('yhhd_exam_main', v)}
                  onChangeCode={(v) => patchChart('yhhd_exam_main_code', v)}
                  placeholder="Tìm mã hoặc tên bệnh YHHĐ..."
                />
                <TemplateIcdPicker
                  label="Chẩn đoán YHCT — Bệnh chính"
                  catalogType="ICDYHCT"
                  textValue={chartData.yhct_exam_main}
                  codeValue={chartData.yhct_exam_main_code}
                  onChangeText={(v) => patchChart('yhct_exam_main', v)}
                  onChangeCode={(v) => patchChart('yhct_exam_main_code', v)}
                  placeholder="Tìm mã hoặc tên chứng/bệnh YHCT..."
                />
                <TemplateIcdPicker
                  label="Chẩn đoán YHHĐ — Bệnh kèm theo"
                  catalogType="ICD10"
                  textValue={chartData.yhhd_exam_sub}
                  codeValue={chartData.yhhd_exam_sub_code}
                  onChangeText={(v) => patchChart('yhhd_exam_sub', v)}
                  onChangeCode={(v) => patchChart('yhhd_exam_sub_code', v)}
                  placeholder="Bệnh kèm theo YHHĐ (nếu có)..."
                />
                <TemplateIcdPicker
                  label="Chẩn đoán YHCT — Bệnh kèm theo"
                  catalogType="ICDYHCT"
                  textValue={chartData.yhct_exam_sub}
                  codeValue={chartData.yhct_exam_sub_code}
                  onChangeText={(v) => patchChart('yhct_exam_sub', v)}
                  onChangeCode={(v) => patchChart('yhct_exam_sub_code', v)}
                  placeholder="Bệnh kèm theo YHCT (nếu có)..."
                />
              </div>
            </div>
          )}

          {modalTab === 'yhhd' && (
            <div className="space-y-3.5">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-stone-700">
                    I. Lý do vào viện
                  </label>
                  <textarea
                    rows={2}
                    value={chartData.reason_for_visit}
                    onChange={(e) => patchChart('reason_for_visit', e.target.value)}
                    placeholder="VD: Đau mỏi vùng cột sống thắt lưng lan xuống chân..."
                    className="w-full rounded-xl border border-stone-200 px-3 py-2 text-xs outline-none focus:border-emerald-600"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-stone-700">
                    II. Quá trình bệnh lý (Bệnh sử)
                  </label>
                  <textarea
                    rows={2}
                    value={chartData.history_of_present_illness}
                    onChange={(e) => patchChart('history_of_present_illness', e.target.value)}
                    placeholder="Diễn tiến bệnh lý điển hình..."
                    className="w-full rounded-xl border border-stone-200 px-3 py-2 text-xs outline-none focus:border-emerald-600"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-stone-700">
                    Tiền sử bản thân
                  </label>
                  <input
                    type="text"
                    value={chartData.personal_history}
                    onChange={(e) => patchChart('personal_history', e.target.value)}
                    placeholder="VD: Chưa ghi nhận bệnh lý mạn tính / dị ứng thuốc..."
                    className="w-full rounded-xl border border-stone-200 px-3 py-2 text-xs outline-none focus:border-emerald-600"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-stone-700">
                    Tiền sử gia đình
                  </label>
                  <input
                    type="text"
                    value={chartData.family_history}
                    onChange={(e) => patchChart('family_history', e.target.value)}
                    placeholder="VD: Chưa ghi nhận bệnh lý liên quan"
                    className="w-full rounded-xl border border-stone-200 px-3 py-2 text-xs outline-none focus:border-emerald-600"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-stone-700">
                  Khám toàn thân
                </label>
                <textarea
                  rows={2}
                  value={chartData.general_exam}
                  onChange={(e) => patchChart('general_exam', e.target.value)}
                  placeholder="VD: Bệnh tỉnh, tiếp xúc tốt, da niêm hồng, không phù, tuyến giáp không to..."
                  className="w-full rounded-xl border border-stone-200 px-3 py-2 text-xs outline-none focus:border-emerald-600"
                />
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-stone-700">
                    Cơ xương khớp
                  </label>
                  <textarea
                    rows={2}
                    value={chartData.organ_musculoskeletal}
                    onChange={(e) => patchChart('organ_musculoskeletal', e.target.value)}
                    className="w-full rounded-xl border border-stone-200 px-3 py-2 text-xs outline-none focus:border-emerald-600"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-stone-700">
                    Thần kinh
                  </label>
                  <textarea
                    rows={2}
                    value={chartData.organ_neurological}
                    onChange={(e) => patchChart('organ_neurological', e.target.value)}
                    className="w-full rounded-xl border border-stone-200 px-3 py-2 text-xs outline-none focus:border-emerald-600"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-stone-700">
                    Tuần hoàn
                  </label>
                  <input
                    type="text"
                    value={chartData.organ_circulatory}
                    onChange={(e) => patchChart('organ_circulatory', e.target.value)}
                    placeholder="VD: Nhịp tim đều, T1 T2 rõ, không âm thổi bệnh lý"
                    className="w-full rounded-xl border border-stone-200 px-3 py-2 text-xs outline-none focus:border-emerald-600"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-stone-700">
                    Hô hấp
                  </label>
                  <input
                    type="text"
                    value={chartData.organ_respiratory}
                    onChange={(e) => patchChart('organ_respiratory', e.target.value)}
                    placeholder="VD: Lồng ngực cân đối, rì rào phế nang êm dịu 2 phế trường"
                    className="w-full rounded-xl border border-stone-200 px-3 py-2 text-xs outline-none focus:border-emerald-600"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-stone-700">
                    Tiêu hóa
                  </label>
                  <input
                    type="text"
                    value={chartData.organ_digestive}
                    onChange={(e) => patchChart('organ_digestive', e.target.value)}
                    placeholder="VD: Bụng mềm, gan lách không sờ chạm"
                    className="w-full rounded-xl border border-stone-200 px-3 py-2 text-xs outline-none focus:border-emerald-600"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-stone-700">
                    Tóm tắt cận lâm sàng
                  </label>
                  <input
                    type="text"
                    value={chartData.paraclinical_summary}
                    onChange={(e) => patchChart('paraclinical_summary', e.target.value)}
                    className="w-full rounded-xl border border-stone-200 px-3 py-2 text-xs outline-none focus:border-emerald-600"
                  />
                </div>
              </div>
            </div>
          )}

          {modalTab === 'yhct' && (
            <div className="space-y-3.5">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-stone-700">
                    I. Vọng chẩn
                  </label>
                  <textarea
                    rows={2}
                    value={chartData.tcm_vong_chan}
                    onChange={(e) => patchChart('tcm_vong_chan', e.target.value)}
                    placeholder="Thần, sắc, hình thái, chất lưỡi, rêu lưỡi..."
                    className="w-full rounded-xl border border-stone-200 px-3 py-2 text-xs outline-none focus:border-emerald-600"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-stone-700">
                    II. Văn chẩn
                  </label>
                  <textarea
                    rows={2}
                    value={chartData.tcm_van_chan_hear}
                    onChange={(e) => patchChart('tcm_van_chan_hear', e.target.value)}
                    placeholder="Tiếng nói, hơi thở, mùi cơ thể..."
                    className="w-full rounded-xl border border-stone-200 px-3 py-2 text-xs outline-none focus:border-emerald-600"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-stone-700">
                    III. Vấn chẩn
                  </label>
                  <textarea
                    rows={2}
                    value={chartData.tcm_van_chan_ask}
                    onChange={(e) => patchChart('tcm_van_chan_ask', e.target.value)}
                    placeholder="Hàn nhiệt, mồ hôi, ăn ngủ, đại tiểu tiện, đau..."
                    className="w-full rounded-xl border border-stone-200 px-3 py-2 text-xs outline-none focus:border-emerald-600"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-stone-700">
                    IV. Xúc chẩn (Thiết chẩn)
                  </label>
                  <textarea
                    rows={2}
                    value={chartData.tcm_xuc_chan}
                    onChange={(e) => patchChart('tcm_xuc_chan', e.target.value)}
                    placeholder="Da, cơ nhục, khớp, ấn đau cự án / thiện án..."
                    className="w-full rounded-xl border border-stone-200 px-3 py-2 text-xs outline-none focus:border-emerald-600"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-stone-700">
                    Mạch tay trái
                  </label>
                  <input
                    type="text"
                    value={chartData.tcm_pulse_left}
                    onChange={(e) => patchChart('tcm_pulse_left', e.target.value)}
                    placeholder="VD: Trầm tế nhược"
                    className="w-full rounded-xl border border-stone-200 px-3 py-2 text-xs outline-none focus:border-emerald-600"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-stone-700">
                    Mạch tay phải
                  </label>
                  <input
                    type="text"
                    value={chartData.tcm_pulse_right}
                    onChange={(e) => patchChart('tcm_pulse_right', e.target.value)}
                    placeholder="VD: Trầm huyền"
                    className="w-full rounded-xl border border-stone-200 px-3 py-2 text-xs outline-none focus:border-emerald-600"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-stone-700">
                    V. Tóm tắt Tứ chẩn
                  </label>
                  <textarea
                    rows={2}
                    value={chartData.tcm_four_exam_summary}
                    onChange={(e) => patchChart('tcm_four_exam_summary', e.target.value)}
                    className="w-full rounded-xl border border-stone-200 px-3 py-2 text-xs outline-none focus:border-emerald-600"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-stone-700">
                    VI. Biện chứng luận trị
                  </label>
                  <textarea
                    rows={2}
                    value={chartData.tcm_bien_chung}
                    onChange={(e) => patchChart('tcm_bien_chung', e.target.value)}
                    className="w-full rounded-xl border border-stone-200 px-3 py-2 text-xs outline-none focus:border-emerald-600"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 rounded-xl border border-stone-200 bg-stone-50/50 p-3 sm:grid-cols-3">
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-stone-700">
                    1. Bệnh danh
                  </label>
                  <input
                    type="text"
                    value={chartData.tcm_diag_benh_danh}
                    onChange={(e) => patchChart('tcm_diag_benh_danh', e.target.value)}
                    className="w-full rounded-lg border border-stone-200 bg-white px-2.5 py-1.5 text-xs outline-none focus:border-emerald-600"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-stone-700">
                    2. Bát cương
                  </label>
                  <input
                    type="text"
                    value={chartData.tcm_diag_bat_cuong}
                    onChange={(e) => patchChart('tcm_diag_bat_cuong', e.target.value)}
                    className="w-full rounded-lg border border-stone-200 bg-white px-2.5 py-1.5 text-xs outline-none focus:border-emerald-600"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-stone-700">
                    3. Nguyên nhân
                  </label>
                  <input
                    type="text"
                    value={chartData.tcm_diag_nguyen_nhan}
                    onChange={(e) => patchChart('tcm_diag_nguyen_nhan', e.target.value)}
                    className="w-full rounded-lg border border-stone-200 bg-white px-2.5 py-1.5 text-xs outline-none focus:border-emerald-600"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-stone-700">
                    4. Tạng phủ
                  </label>
                  <input
                    type="text"
                    value={chartData.tcm_diag_tang_phu}
                    onChange={(e) => patchChart('tcm_diag_tang_phu', e.target.value)}
                    className="w-full rounded-lg border border-stone-200 bg-white px-2.5 py-1.5 text-xs outline-none focus:border-emerald-600"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-stone-700">
                    5. Kinh mạch
                  </label>
                  <input
                    type="text"
                    value={chartData.tcm_diag_kinh_mach}
                    onChange={(e) => patchChart('tcm_diag_kinh_mach', e.target.value)}
                    className="w-full rounded-lg border border-stone-200 bg-white px-2.5 py-1.5 text-xs outline-none focus:border-emerald-600"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-stone-700">
                    6. Định vị (dinh, vệ, khí, huyết)
                  </label>
                  <input
                    type="text"
                    value={chartData.tcm_diag_dinh_vi}
                    onChange={(e) => patchChart('tcm_diag_dinh_vi', e.target.value)}
                    className="w-full rounded-lg border border-stone-200 bg-white px-2.5 py-1.5 text-xs outline-none focus:border-emerald-600"
                  />
                </div>
              </div>
            </div>
          )}

          {modalTab === 'treatment' && (
            <div className="space-y-3.5">
              <div>
                <label className="mb-1 block text-xs font-semibold text-stone-700">
                  I.1. Pháp điều trị (YHCT)
                </label>
                <textarea
                  rows={2}
                  value={chartData.tcm_treatment_principle}
                  onChange={(e) => patchChart('tcm_treatment_principle', e.target.value)}
                  placeholder="VD: Khu phong tán hàn, trừ thấp, hoạt huyết thông kinh lạc, bổ can thận"
                  className="w-full rounded-xl border border-stone-200 px-3 py-2 text-xs outline-none focus:border-emerald-600"
                />
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-stone-700">
                    I.2. Phương dược (Thuốc thang / thành phẩm)
                  </label>
                  <textarea
                    rows={3}
                    value={chartData.tcm_herbal_method}
                    onChange={(e) => patchChart('tcm_herbal_method', e.target.value)}
                    placeholder="VD: Độc hoạt tang ký sinh gia giảm..."
                    className="w-full rounded-xl border border-stone-200 px-3 py-2 text-xs outline-none focus:border-emerald-600"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-stone-700">
                    I.2. Phương pháp không dùng thuốc
                  </label>
                  <textarea
                    rows={3}
                    value={chartData.tcm_non_drug_method}
                    onChange={(e) => patchChart('tcm_non_drug_method', e.target.value)}
                    placeholder="VD: Điện châm, xoa bóp bấm huyệt, chiếu đèn hồng ngoại, cứu ngải..."
                    className="w-full rounded-xl border border-stone-200 px-3 py-2 text-xs outline-none focus:border-emerald-600"
                  />
                </div>
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-stone-700">
                    II. Hướng điều trị YHHĐ
                  </label>
                  <textarea
                    rows={2}
                    value={chartData.modern_treatment_direction}
                    onChange={(e) => patchChart('modern_treatment_direction', e.target.value)}
                    className="w-full rounded-xl border border-stone-200 px-3 py-2 text-xs outline-none focus:border-emerald-600"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-stone-700">
                    III. Dự hậu (Tiên lượng)
                  </label>
                  <textarea
                    rows={2}
                    value={chartData.prognosis}
                    onChange={(e) => patchChart('prognosis', e.target.value)}
                    placeholder="VD: Khá, đáp ứng tốt với liệu trình châm cứu & xoa bóp bấm huyệt"
                    className="w-full rounded-xl border border-stone-200 px-3 py-2 text-xs outline-none focus:border-emerald-600"
                  />
                </div>
              </div>
            </div>
          )}

          {modalTab === 'summary' && (
            <div className="space-y-3.5">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-stone-700">
                    Quá trình bệnh lý &amp; diễn biến lâm sàng (Tổng kết)
                  </label>
                  <textarea
                    rows={2}
                    value={chartData.summary_clinical_course}
                    onChange={(e) => patchChart('summary_clinical_course', e.target.value)}
                    className="w-full rounded-xl border border-stone-200 px-3 py-2 text-xs outline-none focus:border-emerald-600"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-stone-700">
                    Phương pháp điều trị YHCT (Tổng kết)
                  </label>
                  <textarea
                    rows={2}
                    value={chartData.summary_yhct_method}
                    onChange={(e) => patchChart('summary_yhct_method', e.target.value)}
                    className="w-full rounded-xl border border-stone-200 px-3 py-2 text-xs outline-none focus:border-emerald-600"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-stone-700">
                    Tình trạng người bệnh khi ra viện
                  </label>
                  <textarea
                    rows={2}
                    value={chartData.summary_discharge_condition}
                    onChange={(e) => patchChart('summary_discharge_condition', e.target.value)}
                    placeholder="VD: Đỡ đau nhiều, vận động cột sống linh hoạt hơn, ăn ngủ tốt"
                    className="w-full rounded-xl border border-stone-200 px-3 py-2 text-xs outline-none focus:border-emerald-600"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-stone-700">
                    Hướng điều trị và chế độ tiếp theo
                  </label>
                  <textarea
                    rows={2}
                    value={chartData.summary_next_plan}
                    onChange={(e) => patchChart('summary_next_plan', e.target.value)}
                    placeholder="VD: Duy trì tập vận động nhẹ nhàng, giữ ấm vùng đau, tái khám khi cần"
                    className="w-full rounded-xl border border-stone-200 px-3 py-2 text-xs outline-none focus:border-emerald-600"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 border-t border-stone-100 pt-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-stone-700">
                    Diễn tiến bệnh mẫu (cho Phiếu điều trị)
                  </label>
                  <textarea
                    rows={2}
                    value={progression}
                    onChange={(e) => setProgression(e.target.value)}
                    placeholder="VD: Bệnh tỉnh, tiếp xúc tốt, đau vùng cổ vai gáy giảm..."
                    className="w-full rounded-xl border border-stone-200 px-3 py-2 text-xs outline-none focus:border-emerald-600"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-stone-700">
                    Y lệnh khác mẫu (cho Phiếu điều trị)
                  </label>
                  <textarea
                    rows={2}
                    value={otherOrders}
                    onChange={(e) => setOtherOrders(e.target.value)}
                    placeholder="VD: Chế độ ăn uống thanh đạm, tránh mang vác nặng..."
                    className="w-full rounded-xl border border-stone-200 px-3 py-2 text-xs outline-none focus:border-emerald-600"
                  />
                </div>
              </div>
            </div>
          )}

          <div className="flex items-center justify-end gap-2 border-t border-stone-100 pt-3">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="rounded-xl border border-stone-200 px-4 py-2 text-xs font-semibold text-stone-700 hover:bg-stone-50"
            >
              Hủy
            </button>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-700 px-5 py-2 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-60"
            >
              <Save className="h-3.5 w-3.5" />
              {saving ? 'Đang lưu...' : 'Lưu'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  )
}
