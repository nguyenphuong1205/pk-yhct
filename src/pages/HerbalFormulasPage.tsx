import { useCallback, useEffect, useMemo, useState } from 'react'
import type { FormEvent } from 'react'
import {
  Download,
  Edit2,
  Leaf,
  Plus,
  ScrollText,
  Search,
  Trash2,
} from 'lucide-react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../contexts/AuthContext'
import { Modal } from '../components/Modal'
import { DEFAULT_PAGE_SIZE, PaginationBar, usePagination } from '../components/PaginationBar'
import {
  compareVi,
  normalizeVietnameseText,
  scoreVietnameseMatch,
} from '../lib/format'
import {
  HERBAL_FORMULA_CATEGORIES,
  STANDARD_HERBAL_FORMULAS,
} from '../lib/standardHerbalFormulas'
import type { Herb, HerbalFormula, HerbalFormulaItem } from '../types/database'

export interface FormulaWithItems extends HerbalFormula {
  herbal_formula_items: HerbalFormulaItem[]
}

interface FormulaIngredientDraft {
  herb_id: string
  herb_name: string
  default_grams: string
  notes: string
}

interface HerbalFormulasPageProps {
  onNotify: (message: string, type?: 'success' | 'error') => void
}

const emptyForm = () => ({
  name: '',
  category: HERBAL_FORMULA_CATEGORIES[0] as string,
  indications: '',
  description: '',
  decoction_instructions:
    'Sắc 1 thang với 800ml nước còn 300ml, chia uống ấm 2 lần/ngày sau ăn.',
  items: [{ herb_id: '', herb_name: '', default_grams: '12', notes: '' }] as FormulaIngredientDraft[],
})

export function HerbalFormulasPage({ onNotify }: HerbalFormulasPageProps) {
  const { user, isManager } = useAuth()
  const [formulas, setFormulas] = useState<FormulaWithItems[]>([])
  const [herbs, setHerbs] = useState<Herb[]>([])
  const [loading, setLoading] = useState(true)
  const [importing, setImporting] = useState(false)
  const [search, setSearch] = useState('')
  const [categoryFilter, setCategoryFilter] = useState('Tất cả')

  const [modalOpen, setModalOpen] = useState(false)
  const [editing, setEditing] = useState<FormulaWithItems | null>(null)
  const [form, setForm] = useState(emptyForm())
  const [saving, setSaving] = useState(false)

  const loadData = useCallback(async () => {
    setLoading(true)
    const [formulaRes, herbRes] = await Promise.all([
      supabase
        .from('herbal_formulas')
        .select('*, herbal_formula_items(*)')
        .order('name', { ascending: true }),
      supabase
        .from('herbs')
        .select('*')
        .eq('inventory_type', 'thuoc_thang')
        .order('name', { ascending: true }),
    ])

    if (formulaRes.error) {
      onNotify('Không thể tải danh mục bài thuốc thang.', 'error')
    } else {
      const list = ((formulaRes.data as unknown as FormulaWithItems[]) ?? [])
        .map((f) => ({
          ...f,
          herbal_formula_items: [...(f.herbal_formula_items ?? [])].sort(
            (a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0) || a.id - b.id
          ),
        }))
        .sort((a, b) => compareVi(a.name, b.name))
      setFormulas(list)
    }

    if (!herbRes.error && herbRes.data) {
      setHerbs([...herbRes.data].sort((a, b) => compareVi(a.name, b.name)))
    }
    setLoading(false)
  }, [onNotify])

  useEffect(() => {
    void loadData()
  }, [loadData])

  const herbByNormName = useMemo(() => {
    const map = new Map<string, Herb>()
    for (const h of herbs) {
      map.set(normalizeVietnameseText(h.name), h)
    }
    return map
  }, [herbs])

  const herbById = useMemo(() => {
    const map = new Map<number, Herb>()
    for (const h of herbs) map.set(h.id, h)
    return map
  }, [herbs])

  const availableCategories = useMemo(
    () =>
      Array.from(
        new Set([
          ...HERBAL_FORMULA_CATEGORIES,
          ...formulas.map((f) => (f.category || '').trim()).filter(Boolean),
        ])
      ),
    [formulas]
  )

  const filtered = useMemo(() => {
    const q = search.trim()
    return formulas.filter((f) => {
      const matchCat = categoryFilter === 'Tất cả' || (f.category || 'Khác') === categoryFilter
      if (!matchCat) return false
      if (!q) return true
      const ingredientText = f.herbal_formula_items
        .map((it) => it.herb_name || (it.herb_id ? herbById.get(it.herb_id)?.name ?? '' : ''))
        .join(' ')
      return (
        scoreVietnameseMatch(
          `${f.name} ${f.category ?? ''} ${f.indications ?? ''} ${f.description ?? ''} ${ingredientText}`,
          q
        ) > 0
      )
    })
  }, [formulas, search, categoryFilter, herbById])

  const {
    page,
    setPage,
    totalPages,
    pageItems,
  } = usePagination(filtered, DEFAULT_PAGE_SIZE, `${search}|${categoryFilter}`)

  const openCreate = () => {
    if (!isManager) {
      onNotify('Chỉ tài khoản Quản lý mới có quyền thêm bài thuốc thang.', 'error')
      return
    }
    setEditing(null)
    setForm(emptyForm())
    setModalOpen(true)
  }

  const openEdit = (formula: FormulaWithItems) => {
    if (!isManager) {
      onNotify('Chỉ tài khoản Quản lý mới có quyền chỉnh sửa bài thuốc thang.', 'error')
      return
    }
    setEditing(formula)
    setForm({
      name: formula.name,
      category: formula.category || HERBAL_FORMULA_CATEGORIES[0],
      indications: formula.indications ?? '',
      description: formula.description ?? '',
      decoction_instructions: formula.decoction_instructions ?? '',
      items:
        formula.herbal_formula_items.length > 0
          ? formula.herbal_formula_items.map((it) => ({
              herb_id: it.herb_id ? String(it.herb_id) : '',
              herb_name:
                it.herb_name || (it.herb_id ? herbById.get(it.herb_id)?.name ?? '' : ''),
              default_grams: String(it.default_grams || 12),
              notes: it.notes ?? '',
            }))
          : [{ herb_id: '', herb_name: '', default_grams: '12', notes: '' }],
    })
    setModalOpen(true)
  }

  const handleImportStandardFormulas = async () => {
    if (!user || !isManager) {
      onNotify('Chỉ tài khoản Quản lý mới có quyền nạp bài thuốc mẫu.', 'error')
      return
    }
    setImporting(true)
    try {
      const existingNames = new Set(formulas.map((f) => normalizeVietnameseText(f.name)))
      const missing = STANDARD_HERBAL_FORMULAS.filter(
        (sf) => !existingNames.has(normalizeVietnameseText(sf.name))
      )
      if (missing.length === 0) {
        onNotify('Danh mục 24 bài thuốc thang cổ phương mẫu đã đầy đủ.')
        return
      }

      for (const sf of missing) {
        const { data: created, error: fErr } = await supabase
          .from('herbal_formulas')
          .insert({
            user_id: user.id,
            name: sf.name,
            category: sf.category,
            indications: sf.indications,
            description: sf.description,
            decoction_instructions: sf.decoction_instructions,
          })
          .select('id')
          .single()
        if (fErr || !created) throw fErr ?? new Error(`Không thể tạo bài thuốc ${sf.name}`)

        const itemRows = sf.items.map((it, idx) => {
          const matchedHerb = herbByNormName.get(normalizeVietnameseText(it.herb_name))
          return {
            user_id: user.id,
            formula_id: created.id,
            herb_id: matchedHerb ? matchedHerb.id : null,
            herb_name: it.herb_name,
            default_grams: it.default_grams,
            notes: it.notes ?? null,
            sort_order: idx + 1,
          }
        })
        const { error: iErr } = await supabase.from('herbal_formula_items').insert(itemRows)
        if (iErr) throw iErr
      }

      onNotify(`Đã nạp thêm ${missing.length} bài thuốc thang mẫu vào danh mục.`)
      await loadData()
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : 'Không thể nạp danh mục bài thuốc mẫu.',
        'error'
      )
    } finally {
      setImporting(false)
    }
  }

  const handleSave = async (e: FormEvent) => {
    e.preventDefault()
    if (!user || !isManager) {
      onNotify('Chỉ tài khoản Quản lý mới có quyền lưu bài thuốc thang.', 'error')
      return
    }
    const cleanName = form.name.trim()
    if (!cleanName) {
      onNotify('Vui lòng nhập tên bài thuốc thang.', 'error')
      return
    }
    const validItems = form.items
      .map((it) => ({
        herb_id: it.herb_id ? Number(it.herb_id) : null,
        herb_name: it.herb_name.trim(),
        default_grams: Math.max(1, Number(it.default_grams) || 12),
        notes: it.notes.trim() || null,
      }))
      .filter((it) => it.herb_name.length > 0)

    if (validItems.length === 0) {
      onNotify('Vui lòng nhập ít nhất 1 vị thuốc trong bài thuốc.', 'error')
      return
    }

    setSaving(true)
    try {
      const payload = {
        name: cleanName,
        category: form.category || 'Khác',
        indications: form.indications.trim() || null,
        description: form.description.trim() || null,
        decoction_instructions: form.decoction_instructions.trim() || null,
      }

      let formulaId: number
      if (editing) {
        const { error } = await supabase
          .from('herbal_formulas')
          .update(payload)
          .eq('id', editing.id)
        if (error) throw error
        formulaId = editing.id

        const { error: delErr } = await supabase
          .from('herbal_formula_items')
          .delete()
          .eq('formula_id', formulaId)
        if (delErr) throw delErr
      } else {
        const { data: inserted, error } = await supabase
          .from('herbal_formulas')
          .insert({ ...payload, user_id: user.id })
          .select('id')
          .single()
        if (error || !inserted) throw error ?? new Error('Không thể thêm bài thuốc mới.')
        formulaId = inserted.id
      }

      const { error: insItemsErr } = await supabase.from('herbal_formula_items').insert(
        validItems.map((it, idx) => {
          const autoMatched = !it.herb_id
            ? herbByNormName.get(normalizeVietnameseText(it.herb_name))
            : null
          return {
            user_id: user.id,
            formula_id: formulaId,
            herb_id: it.herb_id ?? autoMatched?.id ?? null,
            herb_name: it.herb_name,
            default_grams: it.default_grams,
            notes: it.notes,
            sort_order: idx + 1,
          }
        })
      )
      if (insItemsErr) throw insItemsErr

      onNotify(editing ? `Đã cập nhật bài thuốc "${cleanName}".` : `Đã thêm bài thuốc "${cleanName}".`)
      setModalOpen(false)
      await loadData()
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Không thể lưu bài thuốc thang.', 'error')
    } finally {
      setSaving(false)
    }
  }

  const handleDelete = async (formula: FormulaWithItems) => {
    if (!isManager) return
    if (!window.confirm(`Xóa bài thuốc mẫu "${formula.name}"?`)) return
    const { error } = await supabase.from('herbal_formulas').delete().eq('id', formula.id)
    if (error) {
      onNotify('Không thể xóa bài thuốc thang.', 'error')
      return
    }
    onNotify(`Đã xóa bài thuốc "${formula.name}".`)
    await loadData()
  }

  return (
    <div className="space-y-5">
      {/* Search + Category Filter + Actions */}
      <div className="ui-card flex flex-col gap-3 p-4">
        <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-stone-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Tìm theo tên bài thuốc, chủ trị hoặc tên vị thuốc (VD: Độc hoạt, Bát trân, Đương quy)..."
              className="w-full rounded-xl border border-stone-200 py-2 pl-10 pr-3.5 text-sm outline-none focus:border-emerald-600"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {isManager ? (
              <>
                <button
                  type="button"
                  onClick={() => void handleImportStandardFormulas()}
                  disabled={importing}
                  className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-sm font-semibold text-emerald-800 transition hover:bg-emerald-100 disabled:opacity-60"
                >
                  <Download className="h-4 w-4" />
                  {importing ? 'Đang nạp...' : 'Nạp bài thuốc mẫu'}
                </button>
                <button
                  type="button"
                  onClick={openCreate}
                  className="inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-700 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-800"
                >
                  <Plus className="h-4 w-4" />
                  Thêm bài thuốc
                </button>
              </>
            ) : (
              <span className="inline-flex items-center rounded-full bg-stone-100 px-3 py-1.5 text-xs font-medium text-stone-600">
                Chỉ xem — Quản lý mới có quyền chỉnh sửa
              </span>
            )}
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          {['Tất cả', ...availableCategories].map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setCategoryFilter(cat)}
              className={`rounded-full px-3 py-1 text-xs font-semibold transition ${
                categoryFilter === cat
                  ? 'bg-emerald-700 text-white'
                  : 'bg-stone-100 text-stone-600 hover:bg-stone-200/70'
              }`}
            >
              {cat}
            </button>
          ))}
        </div>
      </div>

      {/* Formula Cards Grid */}
      {loading ? (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-44 animate-pulse rounded-2xl bg-white ring-1 ring-stone-200/80" />
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <div className="ui-card flex flex-col items-center justify-center px-4 py-14 text-center">
          <ScrollText className="mb-3 h-10 w-10 text-stone-300" />
          <p className="text-sm font-semibold text-stone-800">
            Chưa có bài thuốc thang nào phù hợp
          </p>
          <p className="mt-1 text-xs text-stone-500">
            Thay đổi từ khóa tìm kiếm hoặc bấm &quot;Nạp bài thuốc mẫu&quot; để bổ sung 24 bài thuốc
            cổ phương YHCT chuẩn.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {pageItems.map((formula) => {
            const totalGrams = formula.herbal_formula_items.reduce(
              (sum, it) => sum + Number(it.default_grams || 0),
              0
            )
            return (
              <article
                key={formula.id}
                className="ui-card flex flex-col justify-between gap-3.5 p-5 transition hover:ring-emerald-300"
              >
                <div className="space-y-2.5">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-base font-bold text-stone-900">{formula.name}</h3>
                        <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-800 ring-1 ring-emerald-200/80">
                          {formula.category || 'Khác'}
                        </span>
                      </div>
                      {formula.description && (
                        <p className="mt-1 text-xs text-stone-500">{formula.description}</p>
                      )}
                    </div>

                    {isManager && (
                      <div className="flex shrink-0 items-center gap-1">
                        <button
                          type="button"
                          onClick={() => openEdit(formula)}
                          title="Chỉnh sửa bài thuốc"
                          className="rounded-lg p-1.5 text-stone-500 hover:bg-stone-100 hover:text-stone-900"
                        >
                          <Edit2 className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDelete(formula)}
                          title="Xóa bài thuốc"
                          className="rounded-lg p-1.5 text-stone-500 hover:bg-rose-50 hover:text-rose-600"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    )}
                  </div>

                  {formula.indications && (
                    <div className="rounded-xl bg-stone-50/90 px-3 py-2 text-xs leading-relaxed text-stone-700">
                      <span className="font-semibold text-stone-900">Chủ trị: </span>
                      {formula.indications}
                    </div>
                  )}

                  {/* Herb Ingredients Chips */}
                  <div>
                    <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-stone-500">
                      Thành phần ({formula.herbal_formula_items.length} vị • {totalGrams}g / thang)
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {formula.herbal_formula_items.map((it) => {
                        const displayName =
                          it.herb_name || (it.herb_id ? herbById.get(it.herb_id)?.name ?? '' : '')
                        const inStock =
                          (it.herb_id && herbById.has(it.herb_id)) ||
                          herbByNormName.has(normalizeVietnameseText(displayName))
                        return (
                          <span
                            key={it.id}
                            className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs ring-1 ${
                              inStock
                                ? 'bg-emerald-50/70 text-emerald-900 ring-emerald-200/80'
                                : 'bg-white text-stone-700 ring-stone-200'
                            }`}
                            title={
                              inStock
                                ? 'Có sẵn trong Kho vị thuốc thang'
                                : 'Vị thuốc mẫu (chưa nhập vào kho)'
                            }
                          >
                            {inStock && <Leaf className="h-3 w-3 text-emerald-600" />}
                            <span className="font-medium">{displayName}</span>
                            <span className="font-mono text-[11px] font-bold text-stone-500">
                              {it.default_grams}g
                            </span>
                            {it.notes && (
                              <span className="text-[10.5px] italic text-stone-500">
                                ({it.notes})
                              </span>
                            )}
                          </span>
                        )
                      })}
                    </div>
                  </div>
                </div>

                {formula.decoction_instructions && (
                  <p className="border-t border-stone-100 pt-2.5 text-xs italic text-stone-500">
                    Cách sắc &amp; dùng: {formula.decoction_instructions}
                  </p>
                )}
              </article>
            )
          })}
          </div>
          <div className="overflow-hidden rounded-2xl bg-white shadow-xs ring-1 ring-stone-200/80">
            <PaginationBar
              page={page}
              totalPages={totalPages}
              totalItems={filtered.length}
              pageSize={DEFAULT_PAGE_SIZE}
              onPageChange={setPage}
              itemLabel="bài thuốc"
              className="border-t-0"
            />
          </div>
        </div>
      )}

      {/* Create / Edit Formula Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? `Chỉnh sửa bài thuốc: ${editing.name}` : 'Thêm bài thuốc thang mẫu'}
        maxWidthClass="max-w-3xl"
      >
        <form onSubmit={handleSave} className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="sm:col-span-2">
              <label className="ui-label">
                Tên bài thuốc thang <span className="text-rose-500">*</span>
              </label>
              <input
                type="text"
                required
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                placeholder="VD: Độc hoạt tang ký sinh thang"
                className="ui-input"
              />
            </div>
            <div>
              <label className="ui-label">Nhóm công dụng</label>
              <select
                value={form.category}
                onChange={(e) => setForm({ ...form, category: e.target.value })}
                className="ui-select"
              >
                {HERBAL_FORMULA_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="ui-label">Chủ trị / Chứng trạng lâm sàng</label>
            <textarea
              rows={2}
              value={form.indications}
              onChange={(e) => setForm({ ...form, indications: e.target.value })}
              placeholder="VD: Đau cột sống thắt lưng, đau thần kinh tọa, tê mỏi chi dưới..."
              className="ui-input"
            />
          </div>

          <div>
            <label className="ui-label">Công năng / Xuất xứ</label>
            <input
              type="text"
              value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
              placeholder="VD: Khu phong thấp, bổ can thận, ích khí huyết..."
              className="ui-input"
            />
          </div>

          {/* Ingredients Editor */}
          <div className="space-y-2.5 rounded-xl border border-stone-200 bg-stone-50/60 p-3.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold uppercase tracking-wide text-stone-700">
                Thành phần vị thuốc ({form.items.length} vị)
              </span>
              <button
                type="button"
                onClick={() =>
                  setForm((prev) => ({
                    ...prev,
                    items: [
                      ...prev.items,
                      { herb_id: '', herb_name: '', default_grams: '12', notes: '' },
                    ],
                  }))
                }
                className="inline-flex items-center gap-1 rounded-lg bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-800 hover:bg-emerald-100"
              >
                <Plus className="h-3.5 w-3.5" />
                Thêm vị thuốc
              </button>
            </div>

            <div className="max-h-64 space-y-2 overflow-y-auto pr-1">
              {form.items.map((row, idx) => (
                <div
                  key={idx}
                  className="grid grid-cols-1 gap-2 rounded-lg border border-stone-200 bg-white p-2.5 sm:grid-cols-12 sm:items-center"
                >
                  <div className="sm:col-span-5">
                    <input
                      type="text"
                      list="clinic-herbs-datalist"
                      value={row.herb_name}
                      onChange={(e) => {
                        const val = e.target.value
                        const matched = herbByNormName.get(normalizeVietnameseText(val))
                        setForm((prev) => ({
                          ...prev,
                          items: prev.items.map((r, i) =>
                            i === idx
                              ? {
                                  ...r,
                                  herb_name: val,
                                  herb_id: matched ? String(matched.id) : '',
                                }
                              : r
                          ),
                        }))
                      }}
                      placeholder="Tên vị thuốc (VD: Đương quy)"
                      className="w-full rounded-lg border border-stone-200 px-2.5 py-1.5 text-xs outline-none focus:border-emerald-600"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <input
                      type="number"
                      min="1"
                      step="any"
                      value={row.default_grams}
                      onChange={(e) =>
                        setForm((prev) => ({
                          ...prev,
                          items: prev.items.map((r, i) =>
                            i === idx ? { ...r, default_grams: e.target.value } : r
                          ),
                        }))
                      }
                      placeholder="Gram"
                      className="w-full rounded-lg border border-stone-200 px-2.5 py-1.5 text-xs outline-none focus:border-emerald-600"
                    />
                  </div>
                  <div className="sm:col-span-4">
                    <input
                      type="text"
                      value={row.notes}
                      onChange={(e) =>
                        setForm((prev) => ({
                          ...prev,
                          items: prev.items.map((r, i) =>
                            i === idx ? { ...r, notes: e.target.value } : r
                          ),
                        }))
                      }
                      placeholder="Ghi chú bào chế (VD: Sắc sau, Chích...)"
                      className="w-full rounded-lg border border-stone-200 px-2.5 py-1.5 text-xs outline-none focus:border-emerald-600"
                    />
                  </div>
                  <div className="flex justify-end sm:col-span-1">
                    {form.items.length > 1 && (
                      <button
                        type="button"
                        onClick={() =>
                          setForm((prev) => ({
                            ...prev,
                            items: prev.items.filter((_, i) => i !== idx),
                          }))
                        }
                        className="rounded-lg p-1 text-stone-400 hover:bg-rose-50 hover:text-rose-600"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
            <datalist id="clinic-herbs-datalist">
              {herbs.map((h) => (
                <option key={h.id} value={h.name} />
              ))}
            </datalist>
          </div>

          <div>
            <label className="ui-label">Cách sắc &amp; Cách dùng mặc định</label>
            <input
              type="text"
              value={form.decoction_instructions}
              onChange={(e) => setForm({ ...form, decoction_instructions: e.target.value })}
              placeholder="VD: Sắc 1 thang với 800ml nước còn 300ml, chia uống ấm 2 lần sau ăn."
              className="ui-input"
            />
          </div>

          <div className="flex justify-end gap-2 border-t border-stone-200 pt-3">
            <button type="button" onClick={() => setModalOpen(false)} className="ui-btn-secondary">
              Hủy
            </button>
            <button type="submit" disabled={saving} className="ui-btn-primary">
              {saving ? 'Đang lưu...' : editing ? 'Lưu thay đổi' : 'Thêm bài thuốc'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  )
}
