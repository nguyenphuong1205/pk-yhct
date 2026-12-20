import { useCallback, useEffect, useMemo, useState } from 'react'
import type { FormEvent } from 'react'
import {
  Activity,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  Clock,
  Download,
  Edit2,
  Plus,
  Search,
  Trash2,
} from 'lucide-react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../contexts/AuthContext'
import { Modal } from '../components/Modal'
import { compareVi, formatCurrency, scoreVietnameseMatch } from '../lib/format'
import {
  SERVICE_TYPES,
  STANDARD_YHCT_TREATMENTS,
  TREATMENT_CATEGORIES,
} from '../lib/yhctTreatments'
import type { Treatment } from '../types/database'

interface TreatmentsPageProps {
  onNotify: (message: string, type?: 'success' | 'error') => void
}

const emptyForm = {
  service_code: '',
  name: '',
  service_type: 'THỦ THUẬT',
  category: 'Châm cứu',
  duration_minutes: '30',
  price: '50000',
  description: '',
  is_active: true,
}

export function TreatmentsPage({ onNotify }: TreatmentsPageProps) {
  const { user, isManager } = useAuth()
  const [treatments, setTreatments] = useState<Treatment[]>([])
  const [loading, setLoading] = useState(true)
  const [importing, setImporting] = useState(false)
  const [search, setSearch] = useState('')
  const [categoryFilter, setCategoryFilter] = useState('Tất cả')
  const [page, setPage] = useState(1)
  const PAGE_SIZE = 50

  const [modalOpen, setModalOpen] = useState(false)
  const [editing, setEditing] = useState<Treatment | null>(null)
  const [form, setForm] = useState(emptyForm)
  const [saving, setSaving] = useState(false)

  const loadTreatments = useCallback(async () => {
    setLoading(true)
    const { data, error } = await supabase
      .from('treatments')
      .select('*')
      .order('service_code', { ascending: true, nullsFirst: false })
      .order('name', { ascending: true })
    if (error) {
      onNotify('Không thể tải danh mục thủ thuật YHCT.', 'error')
    } else {
      setTreatments([...(data ?? [])].sort((a, b) => compareVi(a.name, b.name)))
    }
    setLoading(false)
  }, [onNotify])

  useEffect(() => {
    void loadTreatments()
  }, [loadTreatments])

  const openCreate = () => {
    if (!isManager) {
      onNotify('Chỉ tài khoản Quản lý mới có quyền chỉnh sửa danh mục Thủ thuật YHCT.', 'error')
      return
    }
    setEditing(null)
    setForm(emptyForm)
    setModalOpen(true)
  }

  const openEdit = (t: Treatment) => {
    if (!isManager) {
      onNotify('Chỉ tài khoản Quản lý mới có quyền chỉnh sửa danh mục Thủ thuật YHCT.', 'error')
      return
    }
    setEditing(t)
    setForm({
      service_code: t.service_code ?? '',
      name: t.name,
      service_type: t.service_type || 'THỦ THUẬT',
      category: t.category || 'Khác',
      duration_minutes: String(t.duration_minutes),
      price: String(t.price),
      description: t.description ?? '',
      is_active: t.is_active,
    })
    setModalOpen(true)
  }

  const handleImportCatalog = async () => {
    if (!user || !isManager) {
      onNotify('Chỉ tài khoản Quản lý mới có quyền nạp danh mục dịch vụ.', 'error')
      return
    }
    setImporting(true)
    try {
      const existingNames = new Set(treatments.map((t) => t.name.trim().toLowerCase()))
      const existingCodes = new Set(
        treatments.map((t) => (t.service_code ?? '').trim().toLowerCase()).filter(Boolean)
      )
      const missing = STANDARD_YHCT_TREATMENTS.filter((item) => {
        const nameMatch = existingNames.has(item.name.trim().toLowerCase())
        const codeMatch = item.service_code
          ? existingCodes.has(item.service_code.trim().toLowerCase())
          : false
        return !nameMatch && !codeMatch
      })

      if (missing.length === 0) {
        onNotify('Danh mục dịch vụ / thủ thuật đã đầy đủ.')
        return
      }

      const { error } = await supabase.from('treatments').insert(
        missing.map((item) => ({
          user_id: user.id,
          service_code: item.service_code,
          name: item.name,
          service_type: item.service_type,
          category: item.category,
          duration_minutes: item.duration_minutes,
          price: item.price,
          description: item.description,
          is_active: true,
        }))
      )
      if (error) throw error
      onNotify(`Đã nạp thêm ${missing.length} dịch vụ / thủ thuật vào danh sách.`)
      void loadTreatments()
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Không thể nạp danh mục dịch vụ.', 'error')
    } finally {
      setImporting(false)
    }
  }

  const handleSave = async (e: FormEvent) => {
    e.preventDefault()
    if (!user || !isManager) {
      onNotify('Chỉ tài khoản Quản lý mới có quyền chỉnh sửa dữ liệu.', 'error')
      return
    }
    setSaving(true)

    const payload = {
      service_code: form.service_code.trim() || null,
      name: form.name.trim(),
      service_type: form.service_type || 'THỦ THUẬT',
      category: form.category || 'Khác',
      duration_minutes: Math.max(5, Number(form.duration_minutes) || 30),
      price: Math.max(0, Number(form.price) || 0),
      description: form.description.trim() || null,
      is_active: form.is_active,
    }

    try {
      if (editing) {
        const { error } = await supabase.from('treatments').update(payload).eq('id', editing.id)
        if (error) throw error
        onNotify('Đã cập nhật dịch vụ / thủ thuật.')
      } else {
        const { error } = await supabase.from('treatments').insert({ ...payload, user_id: user.id })
        if (error) throw error
        onNotify('Đã thêm dịch vụ / thủ thuật mới.')
      }
      setModalOpen(false)
      void loadTreatments()
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Không thể lưu thủ thuật.', 'error')
    } finally {
      setSaving(false)
    }
  }

  const toggleActive = async (t: Treatment) => {
    if (!isManager) {
      onNotify('Chỉ tài khoản Quản lý mới có quyền thay đổi trạng thái dịch vụ.', 'error')
      return
    }
    const { error } = await supabase
      .from('treatments')
      .update({ is_active: !t.is_active })
      .eq('id', t.id)
    if (error) {
      onNotify('Không thể thay đổi trạng thái dịch vụ.', 'error')
      return
    }
    onNotify(t.is_active ? 'Đã tạm ngưng dịch vụ.' : 'Đã kích hoạt lại dịch vụ.')
    void loadTreatments()
  }

  const handleDelete = async (t: Treatment) => {
    if (!isManager) {
      onNotify('Chỉ tài khoản Quản lý mới có quyền xóa dữ liệu.', 'error')
      return
    }
    if (!window.confirm(`Xóa thủ thuật "${t.name}"?`)) return
    const { error } = await supabase.from('treatments').delete().eq('id', t.id)
    if (error) {
      onNotify('Không thể xóa thủ thuật.', 'error')
      return
    }
    onNotify(`Đã xóa thủ thuật ${t.name}.`)
    void loadTreatments()
  }

  const availableCategories = useMemo(
    () =>
      Array.from(
        new Set([...TREATMENT_CATEGORIES, ...treatments.map((t) => t.category).filter(Boolean)])
      ),
    [treatments]
  )

  const filtered = useMemo(
    () =>
      treatments.filter((t) => {
        const q = search.trim()
        const matchQ =
          !q ||
          scoreVietnameseMatch(
            `${t.name} ${t.service_code ?? ''} ${t.service_type ?? ''} ${t.category ?? ''} ${t.description ?? ''}`,
            q
          ) > 0
        const matchCat = categoryFilter === 'Tất cả' || t.category === categoryFilter
        return matchQ && matchCat
      }),
    [treatments, search, categoryFilter]
  )

  useEffect(() => {
    setPage(1)
  }, [search, categoryFilter])

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE))
  const safePage = Math.min(page, totalPages)
  const pageItems = useMemo(() => {
    const start = (safePage - 1) * PAGE_SIZE
    return filtered.slice(start, start + PAGE_SIZE)
  }, [filtered, safePage])

  const pageNumbers = useMemo(() => {
    const pages: number[] = []
    const maxButtons = 5
    let start = Math.max(1, safePage - Math.floor(maxButtons / 2))
    const end = Math.min(totalPages, start + maxButtons - 1)
    start = Math.max(1, end - maxButtons + 1)
    for (let p = start; p <= end; p++) pages.push(p)
    return pages
  }, [safePage, totalPages])

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 rounded-2xl bg-white p-4 shadow-xs ring-1 ring-stone-200/80">
        <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-stone-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Tìm theo tên dịch vụ hoặc mã dịch vụ (VD: K0003, TT0003, TT0099)..."
              className="w-full rounded-xl border border-stone-200 py-2 pl-10 pr-3.5 text-sm outline-none focus:border-emerald-600"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {isManager ? (
              <>
                <button
                  type="button"
                  onClick={handleImportCatalog}
                  disabled={importing}
                  className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-sm font-semibold text-emerald-800 transition hover:bg-emerald-100 disabled:opacity-60"
                >
                  <Download className="h-4 w-4" />
                  {importing ? 'Đang nạp...' : 'Nạp danh mục dịch vụ'}
                </button>
                <button
                  type="button"
                  onClick={openCreate}
                  className="inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-700 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-800"
                >
                  <Plus className="h-4 w-4" />
                  Thêm thủ thuật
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

      <div className="rounded-2xl bg-white shadow-xs ring-1 ring-stone-200/80">
        {loading ? (
          <div className="space-y-3 p-5">
            {[1, 2, 3, 4, 5].map((i) => (
              <div key={i} className="h-14 animate-pulse rounded-xl bg-stone-100" />
            ))}
          </div>
        ) : filtered.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-4 py-14 text-center">
            <Activity className="mb-3 h-10 w-10 text-stone-300" />
            <p className="text-sm font-semibold text-stone-800">
              Không tìm thấy thủ thuật YHCT nào
            </p>
            <p className="mt-1 text-xs text-stone-500">
              Thử từ khóa khác hoặc nhấn &quot;Nạp danh mục dịch vụ&quot; để bổ sung danh mục.
            </p>
          </div>
        ) : (
          <>
            {/* Desktop Table */}
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-stone-200 bg-stone-50/70 text-xs font-semibold uppercase tracking-wide text-stone-500">
                    <th className="px-5 py-3.5">Mã DV</th>
                    <th className="px-4 py-3.5">Tên dịch vụ / thủ thuật</th>
                    <th className="px-4 py-3.5">Nhóm / Loại</th>
                    <th className="px-4 py-3.5">Thời lượng</th>
                    <th className="px-4 py-3.5 text-right">Đơn giá</th>
                    <th className="px-4 py-3.5 text-center">Trạng thái</th>
                    {isManager && <th className="px-5 py-3.5 text-right">Thao tác</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-100">
                  {pageItems.map((t) => (
                    <tr
                      key={t.id}
                      className={`transition hover:bg-emerald-50/25 ${
                        t.is_active ? '' : 'opacity-65'
                      }`}
                    >
                      <td className="whitespace-nowrap px-5 py-3.5">
                        {t.service_code ? (
                          <span className="inline-flex rounded-full bg-sky-50 px-2.5 py-0.5 font-mono text-xs font-semibold text-sky-800 ring-1 ring-sky-200/80">
                            {t.service_code}
                          </span>
                        ) : (
                          <span className="text-xs text-stone-400">—</span>
                        )}
                      </td>
                      <td className="px-4 py-3.5">
                        <p className="font-semibold text-stone-900">{t.name}</p>
                        {t.description && (
                          <p className="mt-0.5 text-xs text-stone-500">{t.description}</p>
                        )}
                      </td>
                      <td className="px-4 py-3.5">
                        <span className="inline-flex rounded-full bg-stone-100 px-2.5 py-0.5 text-xs font-medium text-stone-700">
                          {t.category || 'Khác'}
                        </span>
                        <p className="mt-0.5 text-[11px] text-stone-400">
                          {t.service_type || 'THỦ THUẬT'}
                        </p>
                      </td>
                      <td className="whitespace-nowrap px-4 py-3.5 text-xs text-stone-600">
                        <span className="inline-flex items-center gap-1">
                          <Clock className="h-3.5 w-3.5 text-stone-400" />
                          {t.duration_minutes} phút
                        </span>
                      </td>
                      <td className="whitespace-nowrap px-4 py-3.5 text-right font-bold text-emerald-800">
                        {formatCurrency(t.price)}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3.5 text-center">
                        {isManager ? (
                          <button
                            type="button"
                            onClick={() => toggleActive(t)}
                            className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 transition ${
                              t.is_active
                                ? 'bg-emerald-50 text-emerald-800 ring-emerald-200 hover:bg-emerald-100'
                                : 'bg-stone-100 text-stone-600 ring-stone-200 hover:bg-stone-200'
                            }`}
                          >
                            {t.is_active ? 'Đang áp dụng' : 'Tạm ngưng'}
                          </button>
                        ) : (
                          <span
                            className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ${
                              t.is_active
                                ? 'bg-emerald-50 text-emerald-800 ring-emerald-200'
                                : 'bg-stone-100 text-stone-600 ring-stone-200'
                            }`}
                          >
                            {t.is_active ? 'Đang áp dụng' : 'Tạm ngưng'}
                          </span>
                        )}
                      </td>
                      {isManager && (
                        <td className="whitespace-nowrap px-5 py-3.5">
                          <div className="flex items-center justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => openEdit(t)}
                              title="Chỉnh sửa"
                              className="rounded-lg p-1.5 text-stone-500 hover:bg-stone-100 hover:text-stone-900"
                            >
                              <Edit2 className="h-4 w-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDelete(t)}
                              title="Xóa"
                              className="rounded-lg p-1.5 text-stone-500 hover:bg-rose-50 hover:text-rose-600"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </div>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Mobile List */}
            <div className="divide-y divide-stone-100 md:hidden">
              {pageItems.map((t) => (
                <div
                  key={t.id}
                  className={`space-y-2 p-4 ${t.is_active ? '' : 'opacity-65'}`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      {t.service_code && (
                        <span className="inline-flex rounded-full bg-sky-50 px-2 py-0.5 font-mono text-[11px] font-semibold text-sky-800 ring-1 ring-sky-200/80">
                          {t.service_code}
                        </span>
                      )}
                      <span className="inline-flex rounded-full bg-stone-100 px-2 py-0.5 text-[11px] font-medium text-stone-700">
                        {t.category || 'Khác'}
                      </span>
                    </div>
                    {isManager ? (
                      <button
                        type="button"
                        onClick={() => toggleActive(t)}
                        className={`shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ring-1 ${
                          t.is_active
                            ? 'bg-emerald-50 text-emerald-800 ring-emerald-200'
                            : 'bg-stone-100 text-stone-600 ring-stone-200'
                        }`}
                      >
                        {t.is_active ? 'Đang áp dụng' : 'Tạm ngưng'}
                      </button>
                    ) : (
                      <span
                        className={`shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ring-1 ${
                          t.is_active
                            ? 'bg-emerald-50 text-emerald-800 ring-emerald-200'
                            : 'bg-stone-100 text-stone-600 ring-stone-200'
                        }`}
                      >
                        {t.is_active ? 'Đang áp dụng' : 'Tạm ngưng'}
                      </span>
                    )}
                  </div>

                  <div>
                    <p className="text-sm font-semibold text-stone-900">{t.name}</p>
                    <p className="mt-0.5 text-xs text-stone-500">
                      {t.service_type || 'THỦ THUẬT'} • {t.duration_minutes} phút
                      {t.description ? ` • ${t.description}` : ''}
                    </p>
                  </div>

                  <div className="flex items-center justify-between pt-1">
                    <p className="text-sm font-bold text-emerald-800">
                      {formatCurrency(t.price)}
                    </p>
                    {isManager && (
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => openEdit(t)}
                          className="rounded-lg border border-stone-200 p-1.5 text-stone-500 hover:bg-stone-50 hover:text-stone-900"
                        >
                          <Edit2 className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDelete(t)}
                          className="rounded-lg border border-stone-200 p-1.5 text-stone-500 hover:border-rose-200 hover:bg-rose-50 hover:text-rose-600"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              ))}
            </div>
            {/* Pagination Footer */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-stone-200 bg-stone-50/70 px-4 py-3 text-xs text-stone-600">
              <div>
                Hiển thị{' '}
                <strong>
                  {((safePage - 1) * PAGE_SIZE + 1).toLocaleString('vi-VN')}
                </strong>{' '}
                –{' '}
                <strong>
                  {Math.min(safePage * PAGE_SIZE, filtered.length).toLocaleString('vi-VN')}
                </strong>{' '}
                / <strong>{filtered.length.toLocaleString('vi-VN')}</strong> thủ thuật ({PAGE_SIZE}{' '}
                dòng / trang)
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={safePage <= 1}
                  onClick={() => setPage(1)}
                  title="Trang đầu"
                  className="inline-flex items-center rounded-lg border border-stone-200 bg-white p-1.5 text-stone-700 hover:bg-stone-50 disabled:opacity-40"
                >
                  <ChevronsLeft className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  disabled={safePage <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  className="inline-flex items-center gap-1 rounded-lg border border-stone-200 bg-white px-2.5 py-1.5 font-medium text-stone-700 hover:bg-stone-50 disabled:opacity-40"
                >
                  <ChevronLeft className="h-3.5 w-3.5" />
                  Trước
                </button>

                <div className="hidden items-center gap-1 sm:flex">
                  {pageNumbers.map((p) => (
                    <button
                      key={p}
                      type="button"
                      onClick={() => setPage(p)}
                      className={`min-w-7 rounded-lg px-2 py-1.5 font-mono text-xs font-semibold transition ${
                        p === safePage
                          ? 'bg-emerald-700 text-white'
                          : 'border border-stone-200 bg-white text-stone-700 hover:bg-stone-50'
                      }`}
                    >
                      {p}
                    </button>
                  ))}
                </div>
                <span className="px-1 font-mono font-semibold text-stone-800 sm:hidden">
                  {safePage} / {totalPages}
                </span>

                <button
                  type="button"
                  disabled={safePage >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  className="inline-flex items-center gap-1 rounded-lg border border-stone-200 bg-white px-2.5 py-1.5 font-medium text-stone-700 hover:bg-stone-50 disabled:opacity-40"
                >
                  Sau
                  <ChevronRight className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  disabled={safePage >= totalPages}
                  onClick={() => setPage(totalPages)}
                  title="Trang cuối"
                  className="inline-flex items-center rounded-lg border border-stone-200 bg-white p-1.5 text-stone-700 hover:bg-stone-50 disabled:opacity-40"
                >
                  <ChevronsRight className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          </>
        )}
      </div>

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? 'Chỉnh sửa thủ thuật / dịch vụ' : 'Thêm thủ thuật / dịch vụ mới'}
      >
        <form onSubmit={handleSave} className="space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-sm font-medium text-stone-700">Mã dịch vụ</label>
              <input
                type="text"
                value={form.service_code}
                onChange={(e) => setForm({ ...form, service_code: e.target.value })}
                placeholder="VD: K0003, TT0003"
                className="w-full rounded-xl border border-stone-200 px-3.5 py-2 font-mono text-sm outline-none focus:border-emerald-600"
              />
            </div>
            <div>
              <label className="mb-1 block text-sm font-medium text-stone-700">Loại dịch vụ</label>
              <select
                value={form.service_type}
                onChange={(e) => setForm({ ...form, service_type: e.target.value })}
                className="w-full rounded-xl border border-stone-200 bg-white px-3.5 py-2 text-sm outline-none focus:border-emerald-600"
              >
                {SERVICE_TYPES.map((st) => (
                  <option key={st} value={st}>
                    {st}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-sm font-medium text-stone-700">
                Chi tiết dịch vụ
              </label>
              <select
                value={form.category}
                onChange={(e) => setForm({ ...form, category: e.target.value })}
                className="w-full rounded-xl border border-stone-200 bg-white px-3.5 py-2 text-sm outline-none focus:border-emerald-600"
              >
                {TREATMENT_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="mb-1 block text-sm font-medium text-stone-700">
              Tên dịch vụ / thủ thuật <span className="text-rose-500">*</span>
            </label>
            <input
              type="text"
              required
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              placeholder="VD: Điện châm điều trị hội chứng tiền đình..."
              className="w-full rounded-xl border border-stone-200 px-3.5 py-2 text-sm outline-none focus:border-emerald-600"
            />
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-sm font-medium text-stone-700">
                Thời lượng (phút)
              </label>
              <input
                type="number"
                min="5"
                value={form.duration_minutes}
                onChange={(e) => setForm({ ...form, duration_minutes: e.target.value })}
                className="w-full rounded-xl border border-stone-200 px-3.5 py-2 text-sm outline-none focus:border-emerald-600"
              />
            </div>
            <div>
              <label className="mb-1 block text-sm font-medium text-stone-700">
                Đơn giá / lần (VNĐ)
              </label>
              <input
                type="number"
                min="0"
                value={form.price}
                onChange={(e) => setForm({ ...form, price: e.target.value })}
                className="w-full rounded-xl border border-stone-200 px-3.5 py-2 text-sm outline-none focus:border-emerald-600"
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-sm font-medium text-stone-700">Ghi chú / Mô tả</label>
            <textarea
              rows={2}
              value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
              placeholder="VD: VAT: KCT"
              className="w-full rounded-xl border border-stone-200 px-3.5 py-2 text-sm outline-none focus:border-emerald-600"
            />
          </div>

          <label className="flex items-center gap-2 text-sm text-stone-700">
            <input
              type="checkbox"
              checked={form.is_active}
              onChange={(e) => setForm({ ...form, is_active: e.target.checked })}
              className="h-4 w-4 rounded border-stone-300 text-emerald-700 focus:ring-emerald-600"
            />
            Đang áp dụng tại phòng khám
          </label>

          <div className="flex justify-end gap-2.5 border-t border-stone-200 pt-4">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="rounded-xl border border-stone-200 px-4 py-2 text-sm font-medium text-stone-700 hover:bg-stone-50"
            >
              Hủy
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded-xl bg-emerald-700 px-5 py-2 text-sm font-semibold text-white hover:bg-emerald-800 disabled:opacity-60"
            >
              {saving ? 'Đang lưu...' : editing ? 'Lưu thay đổi' : 'Thêm dịch vụ'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  )
}
