import { useCallback, useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import {
  AlertTriangle,
  Edit2,
  Leaf,
  Package,
  PackageMinus,
  PackagePlus,
  Pill,
  Plus,
  Search,
  Syringe,
  Trash2,
} from 'lucide-react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../contexts/AuthContext'
import { Modal } from '../components/Modal'
import { DEFAULT_PAGE_SIZE, PaginationBar, usePagination } from '../components/PaginationBar'
import {
  FINISHED_MEDICINE_CATEGORIES,
  HERB_CATEGORIES,
  MEDICAL_SUPPLY_CATEGORIES,
  compareVi,
  formatCurrency,
} from '../lib/format'
import type { InventoryType } from '../lib/format'
import type { Herb } from '../types/database'

interface HerbsPageProps {
  initialTab?: InventoryType
  openExportOnMount?: boolean
  onClearInitialIntent?: () => void
  onNotify: (message: string, type?: 'success' | 'error') => void
}

interface SupplyExportRow {
  herb_id: string
  quantity: string
}

const getCategoriesForType = (type: InventoryType) => {
  if (type === 'thuoc_thang') return HERB_CATEGORIES
  if (type === 'thanh_pham') return FINISHED_MEDICINE_CATEGORIES
  return MEDICAL_SUPPLY_CATEGORIES
}

const createEmptyForm = (type: InventoryType) => ({
  inventory_type: type,
  name: '',
  category:
    type === 'thuoc_thang'
      ? 'Bổ khí'
      : type === 'thanh_pham'
        ? 'Viên hoàn'
        : 'Kim châm cứu & Cấy chỉ',
  taste_nature: '',
  dosage_form: '',
  manufacturer: '',
  unit: type === 'thuoc_thang' ? 'g' : 'hộp',
  stock_quantity: type === 'thuoc_thang' ? '500' : '20',
  min_stock: type === 'thuoc_thang' ? '200' : '5',
  unit_price: type === 'thuoc_thang' ? '700' : type === 'thanh_pham' ? '120000' : '50000',
  notes: '',
})

export function HerbsPage({
  initialTab,
  openExportOnMount,
  onClearInitialIntent,
  onNotify,
}: HerbsPageProps) {
  const { user, isManager } = useAuth()
  const [items, setItems] = useState<Herb[]>([])
  const [loading, setLoading] = useState(true)
  const [activeTab, setActiveTab] = useState<InventoryType>(initialTab ?? 'thuoc_thang')
  const [search, setSearch] = useState('')
  const [categoryFilter, setCategoryFilter] = useState('Tất cả')
  const [onlyLowStock, setOnlyLowStock] = useState(false)

  const [modalOpen, setModalOpen] = useState(false)
  const [editing, setEditing] = useState<Herb | null>(null)
  const [form, setForm] = useState(createEmptyForm('thuoc_thang'))
  const [saving, setSaving] = useState(false)

  const [restockItem, setRestockItem] = useState<Herb | null>(null)
  const [restockDelta, setRestockDelta] = useState('500')

  const [exportModalOpen, setExportModalOpen] = useState(false)
  const [exportRows, setExportRows] = useState<SupplyExportRow[]>([{ herb_id: '', quantity: '1' }])
  const [exporting, setExporting] = useState(false)

  const loadItems = useCallback(async () => {
    setLoading(true)
    const { data, error } = await supabase
      .from('herbs')
      .select('*')
      .order('name', { ascending: true })
    if (error) {
      onNotify('Không thể tải dữ liệu kho thuốc & vật tư.', 'error')
    } else {
      setItems([...(data ?? [])].sort((a, b) => compareVi(a.name, b.name)))
    }
    setLoading(false)
  }, [onNotify])

  useEffect(() => {
    void loadItems()
  }, [loadItems])

  useEffect(() => {
    if (!initialTab && !openExportOnMount) return
    if (initialTab) {
      setActiveTab(initialTab)
      setCategoryFilter('Tất cả')
      setSearch('')
    }
    if (openExportOnMount) {
      setActiveTab('vat_tu')
      setExportRows([{ herb_id: '', quantity: '1' }])
      setExportModalOpen(true)
    }
    onClearInitialIntent?.()
  }, [initialTab, openExportOnMount, onClearInitialIntent])

  const openSupplyExportModal = (preselected?: Herb) => {
    setExportRows([
      {
        herb_id: preselected ? String(preselected.id) : '',
        quantity: '1',
      },
    ])
    setExportModalOpen(true)
  }

  const handleExportSupplies = async (e: FormEvent) => {
    e.preventDefault()
    const aggregated = new Map<number, number>()
    for (const row of exportRows) {
      const herbId = Number(row.herb_id)
      const qty = Number(row.quantity)
      if (!herbId) continue
      if (Number.isNaN(qty) || qty <= 0) {
        onNotify('Số lượng xuất kho phải lớn hơn 0.', 'error')
        return
      }
      aggregated.set(herbId, (aggregated.get(herbId) ?? 0) + qty)
    }

    if (aggregated.size === 0) {
      onNotify('Vui lòng chọn ít nhất một vật tư y tế cần xuất kho.', 'error')
      return
    }

    // Client-side precheck against current stock
    for (const [herbId, qty] of aggregated.entries()) {
      const found = supplyItems.find((s) => s.id === herbId)
      if (!found) {
        onNotify('Vật tư y tế không hợp lệ.', 'error')
        return
      }
      if (qty > Number(found.stock_quantity)) {
        onNotify(
          `"${found.name}" chỉ còn tồn ${found.stock_quantity} ${found.unit}, không đủ xuất ${qty} ${found.unit}.`,
          'error'
        )
        return
      }
    }

    setExporting(true)
    try {
      const payload = Array.from(aggregated.entries()).map(([herb_id, quantity]) => ({
        herb_id,
        quantity,
      }))
      const { error } = await supabase.rpc('export_medical_supplies', {
        p_items: payload,
      })
      if (error) throw error
      onNotify(`Đã xuất kho ${payload.length} loại vật tư y tế thành công.`)
      setExportModalOpen(false)
      await loadItems()
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : typeof err === 'object' &&
              err !== null &&
              'message' in err &&
              typeof err.message === 'string'
            ? err.message
            : 'Không thể xuất kho vật tư y tế.'
      onNotify(msg, 'error')
    } finally {
      setExporting(false)
    }
  }

  const switchTab = (next: InventoryType) => {
    setActiveTab(next)
    setCategoryFilter('Tất cả')
    setSearch('')
  }

  const openCreate = () => {
    if (!isManager) {
      onNotify('Chỉ tài khoản Quản lý mới có quyền thêm kho thuốc & vật tư.', 'error')
      return
    }
    setEditing(null)
    setForm(createEmptyForm(activeTab))
    setModalOpen(true)
  }

  const openEdit = (item: Herb) => {
    if (!isManager) {
      onNotify('Chỉ tài khoản Quản lý mới có quyền chỉnh sửa kho thuốc & vật tư.', 'error')
      return
    }
    const invType: InventoryType =
      item.inventory_type === 'thanh_pham'
        ? 'thanh_pham'
        : item.inventory_type === 'vat_tu'
          ? 'vat_tu'
          : 'thuoc_thang'
    setEditing(item)
    setForm({
      inventory_type: invType,
      name: item.name,
      category: item.category,
      taste_nature: item.taste_nature ?? '',
      dosage_form: item.dosage_form ?? '',
      manufacturer: item.manufacturer ?? '',
      unit: item.unit,
      stock_quantity: String(item.stock_quantity),
      min_stock: String(item.min_stock),
      unit_price: String(item.unit_price),
      notes: item.notes ?? '',
    })
    setModalOpen(true)
  }

  const handleSave = async (e: FormEvent) => {
    e.preventDefault()
    if (!user) return
    if (!isManager) {
      onNotify('Chỉ tài khoản Quản lý mới có quyền thêm/sửa kho thuốc & vật tư.', 'error')
      return
    }
    setSaving(true)

    const payload = {
      inventory_type: form.inventory_type,
      name: form.name.trim(),
      category: form.category,
      taste_nature: form.inventory_type === 'thuoc_thang' ? form.taste_nature.trim() || null : null,
      dosage_form: form.inventory_type !== 'thuoc_thang' ? form.dosage_form.trim() || null : null,
      manufacturer: form.inventory_type !== 'thuoc_thang' ? form.manufacturer.trim() || null : null,
      unit: form.unit.trim() || (form.inventory_type === 'thuoc_thang' ? 'g' : 'hộp'),
      stock_quantity: Math.max(0, Number(form.stock_quantity) || 0),
      min_stock: Math.max(0, Number(form.min_stock) || 0),
      unit_price: Math.max(0, Number(form.unit_price) || 0),
      notes: form.notes.trim() || null,
    }

    try {
      if (editing) {
        const { error } = await supabase.from('herbs').update(payload).eq('id', editing.id)
        if (error) throw error
        onNotify(`Đã cập nhật "${payload.name}".`)
      } else {
        const { error } = await supabase.from('herbs').insert({ ...payload, user_id: user.id })
        if (error) throw error
        const label =
          payload.inventory_type === 'thanh_pham'
            ? 'thuốc thành phẩm'
            : payload.inventory_type === 'vat_tu'
              ? 'vật tư y tế'
              : 'vị thuốc thang'
        onNotify(`Đã thêm ${label} "${payload.name}" vào kho.`)
      }
      setModalOpen(false)
      setActiveTab(form.inventory_type)
      void loadItems()
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Không thể lưu dữ liệu kho.', 'error')
    } finally {
      setSaving(false)
    }
  }

  const handleRestock = async (e: FormEvent) => {
    e.preventDefault()
    if (!restockItem) return
    if (!isManager) {
      onNotify('Chỉ tài khoản Quản lý mới có quyền nhập kho.', 'error')
      return
    }
    const delta = Number(restockDelta)
    if (Number.isNaN(delta) || delta <= 0) {
      onNotify('Vui lòng nhập số lượng nhập kho lớn hơn 0.', 'error')
      return
    }
    const nextQty = Number(restockItem.stock_quantity) + delta
    const { error } = await supabase
      .from('herbs')
      .update({ stock_quantity: nextQty })
      .eq('id', restockItem.id)
    if (error) {
      onNotify('Không thể cập nhật tồn kho.', 'error')
      return
    }
    onNotify(`Đã nhập thêm ${delta} ${restockItem.unit} ${restockItem.name}.`)
    setRestockItem(null)
    void loadItems()
  }

  const handleDelete = async (item: Herb) => {
    if (!isManager) {
      onNotify('Chỉ tài khoản Quản lý mới có quyền xóa dữ liệu.', 'error')
      return
    }
    if (!window.confirm(`Xóa "${item.name}" khỏi kho?`)) return
    const { error } = await supabase.from('herbs').delete().eq('id', item.id)
    if (error) {
      onNotify('Không thể xóa mục này khỏi kho.', 'error')
      return
    }
    onNotify(`Đã xóa "${item.name}".`)
    void loadItems()
  }

  const decoctionItems = items.filter((i) => i.inventory_type === 'thuoc_thang')
  const finishedItems = items.filter((i) => i.inventory_type === 'thanh_pham')
  const supplyItems = items.filter((i) => i.inventory_type === 'vat_tu')

  const decoctionLowCount = decoctionItems.filter((i) => i.stock_quantity <= i.min_stock).length
  const finishedLowCount = finishedItems.filter((i) => i.stock_quantity <= i.min_stock).length
  const supplyLowCount = supplyItems.filter((i) => i.stock_quantity <= i.min_stock).length

  const currentWarehouseItems =
    activeTab === 'thuoc_thang'
      ? decoctionItems
      : activeTab === 'thanh_pham'
        ? finishedItems
        : supplyItems
  const currentCategories = getCategoriesForType(activeTab)

  const filtered = currentWarehouseItems.filter((h) => {
    const q = search.trim().toLowerCase()
    const matchQ =
      !q ||
      h.name.toLowerCase().includes(q) ||
      h.category.toLowerCase().includes(q) ||
      (h.manufacturer ?? '').toLowerCase().includes(q) ||
      (h.dosage_form ?? '').toLowerCase().includes(q) ||
      (h.notes ?? '').toLowerCase().includes(q)
    const matchCat = categoryFilter === 'Tất cả' || h.category === categoryFilter
    const matchLow = !onlyLowStock || h.stock_quantity <= h.min_stock
    return matchQ && matchCat && matchLow
  })

  const {
    page,
    setPage,
    totalPages,
    pageItems,
  } = usePagination(
    filtered,
    DEFAULT_PAGE_SIZE,
    `${activeTab}|${search}|${categoryFilter}|${onlyLowStock}`
  )

  const pageItemLabel =
    activeTab === 'thuoc_thang'
      ? 'vị thuốc'
      : activeTab === 'thanh_pham'
        ? 'thuốc thành phẩm'
        : 'vật tư'

  const formCategories = getCategoriesForType(form.inventory_type)

  const addButtonLabel =
    activeTab === 'thuoc_thang'
      ? 'Thêm vị thuốc thang'
      : activeTab === 'thanh_pham'
        ? 'Thêm thuốc thành phẩm'
        : 'Thêm vật tư y tế'

  return (
    <div className="space-y-5">
      {/* Three-Warehouse Switcher */}
      <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
        <button
          type="button"
          onClick={() => switchTab('thuoc_thang')}
          className={`flex items-center justify-between gap-3 rounded-2xl p-4 text-left transition ${
            activeTab === 'thuoc_thang'
              ? 'bg-emerald-700 text-white shadow-sm ring-1 ring-emerald-700'
              : 'bg-white text-stone-800 shadow-xs ring-1 ring-stone-200/80 hover:ring-emerald-300'
          }`}
        >
          <div className="flex min-w-0 items-center gap-3">
            <div
              className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${
                activeTab === 'thuoc_thang'
                  ? 'bg-white/15 text-emerald-50'
                  : 'bg-emerald-50 text-emerald-700'
              }`}
            >
              <Leaf className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <p className="truncate text-sm font-bold">Kho vị thuốc thang</p>
              <p
                className={`truncate text-xs ${
                  activeTab === 'thuoc_thang' ? 'text-emerald-100' : 'text-stone-500'
                }`}
              >
                Dược liệu bốc thuốc thang
              </p>
            </div>
          </div>
          <div className="shrink-0 text-right">
            <p className="text-xl font-bold">{decoctionItems.length}</p>
            {decoctionLowCount > 0 && (
              <span
                className={`inline-block rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                  activeTab === 'thuoc_thang'
                    ? 'bg-amber-400/25 text-amber-100'
                    : 'bg-amber-100 text-amber-900'
                }`}
              >
                {decoctionLowCount} sắp hết
              </span>
            )}
          </div>
        </button>

        <button
          type="button"
          onClick={() => switchTab('thanh_pham')}
          className={`flex items-center justify-between gap-3 rounded-2xl p-4 text-left transition ${
            activeTab === 'thanh_pham'
              ? 'bg-emerald-700 text-white shadow-sm ring-1 ring-emerald-700'
              : 'bg-white text-stone-800 shadow-xs ring-1 ring-stone-200/80 hover:ring-emerald-300'
          }`}
        >
          <div className="flex min-w-0 items-center gap-3">
            <div
              className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${
                activeTab === 'thanh_pham'
                  ? 'bg-white/15 text-emerald-50'
                  : 'bg-teal-50 text-teal-700'
              }`}
            >
              <Pill className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <p className="truncate text-sm font-bold">Kho thuốc thành phẩm</p>
              <p
                className={`truncate text-xs ${
                  activeTab === 'thanh_pham' ? 'text-emerald-100' : 'text-stone-500'
                }`}
              >
                Viên hoàn, viên nang, cao lỏng...
              </p>
            </div>
          </div>
          <div className="shrink-0 text-right">
            <p className="text-xl font-bold">{finishedItems.length}</p>
            {finishedLowCount > 0 && (
              <span
                className={`inline-block rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                  activeTab === 'thanh_pham'
                    ? 'bg-amber-400/25 text-amber-100'
                    : 'bg-amber-100 text-amber-900'
                }`}
              >
                {finishedLowCount} sắp hết
              </span>
            )}
          </div>
        </button>

        <button
          type="button"
          onClick={() => switchTab('vat_tu')}
          className={`flex items-center justify-between gap-3 rounded-2xl p-4 text-left transition ${
            activeTab === 'vat_tu'
              ? 'bg-emerald-700 text-white shadow-sm ring-1 ring-emerald-700'
              : 'bg-white text-stone-800 shadow-xs ring-1 ring-stone-200/80 hover:ring-emerald-300'
          }`}
        >
          <div className="flex min-w-0 items-center gap-3">
            <div
              className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${
                activeTab === 'vat_tu'
                  ? 'bg-white/15 text-emerald-50'
                  : 'bg-sky-50 text-sky-700'
              }`}
            >
              <Syringe className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <p className="truncate text-sm font-bold">Kho vật tư y tế</p>
              <p
                className={`truncate text-xs ${
                  activeTab === 'vat_tu' ? 'text-emerald-100' : 'text-stone-500'
                }`}
              >
                Kim châm, điếu ngải, bông cồn...
              </p>
            </div>
          </div>
          <div className="shrink-0 text-right">
            <p className="text-xl font-bold">{supplyItems.length}</p>
            {supplyLowCount > 0 && (
              <span
                className={`inline-block rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                  activeTab === 'vat_tu'
                    ? 'bg-amber-400/25 text-amber-100'
                    : 'bg-amber-100 text-amber-900'
                }`}
              >
                {supplyLowCount} sắp hết
              </span>
            )}
          </div>
        </button>
      </div>

      {/* Toolbar */}
      <div className="flex flex-col gap-3 rounded-2xl bg-white p-4 shadow-xs ring-1 ring-stone-200/80 lg:flex-row lg:items-center">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-stone-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={
              activeTab === 'thuoc_thang'
                ? 'Tìm vị thuốc thang, nhóm dược liệu, công năng...'
                : activeTab === 'thanh_pham'
                  ? 'Tìm thuốc thành phẩm, dạng bào chế, nhà sản xuất...'
                  : 'Tìm kim châm, điếu ngải, bông cồn, găng tay, hãng sản xuất...'
            }
            className="w-full rounded-xl border border-stone-200 py-2 pl-10 pr-3.5 text-sm outline-none focus:border-emerald-600"
          />
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className="rounded-xl border border-stone-200 bg-white px-3 py-2 text-sm text-stone-700 outline-none focus:border-emerald-600"
          >
            <option value="Tất cả">
              {activeTab === 'thuoc_thang'
                ? 'Tất cả nhóm dược liệu'
                : activeTab === 'thanh_pham'
                  ? 'Tất cả dạng thuốc'
                  : 'Tất cả nhóm vật tư'}
            </option>
            {currentCategories.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={() => setOnlyLowStock((prev) => !prev)}
            className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-sm font-medium transition ${
              onlyLowStock
                ? 'border-amber-300 bg-amber-50 text-amber-900'
                : 'border-stone-200 bg-white text-stone-600 hover:bg-stone-50'
            }`}
          >
            <AlertTriangle className="h-4 w-4" />
            Sắp hết
          </button>

          {activeTab === 'vat_tu' && (
            <button
              type="button"
              onClick={() => openSupplyExportModal()}
              className="inline-flex items-center gap-1.5 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2 text-sm font-semibold text-amber-900 transition hover:bg-amber-100"
            >
              <PackageMinus className="h-4 w-4" />
              Xuất kho vật tư
            </button>
          )}

          {isManager ? (
            <button
              type="button"
              onClick={openCreate}
              className="inline-flex items-center gap-2 rounded-xl bg-emerald-700 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-800"
            >
              <Plus className="h-4 w-4" />
              {addButtonLabel}
            </button>
          ) : (
            <span className="inline-flex items-center rounded-full bg-stone-100 px-3 py-1.5 text-xs font-medium text-stone-600">
              Chỉ xem • Quản lý cập nhật kho
            </span>
          )}
        </div>
      </div>

      {/* Items List */}
      <div className="rounded-2xl bg-white shadow-xs ring-1 ring-stone-200/80">
        {loading ? (
          <div className="space-y-3 p-5">
            {[1, 2, 3, 4, 5].map((i) => (
              <div key={i} className="h-14 animate-pulse rounded-xl bg-stone-100" />
            ))}
          </div>
        ) : filtered.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-4 py-14 text-center">
            {activeTab === 'thuoc_thang' ? (
              <Leaf className="mb-3 h-10 w-10 text-stone-300" />
            ) : activeTab === 'thanh_pham' ? (
              <Package className="mb-3 h-10 w-10 text-stone-300" />
            ) : (
              <Syringe className="mb-3 h-10 w-10 text-stone-300" />
            )}
            <p className="text-sm font-semibold text-stone-800">
              {activeTab === 'thuoc_thang'
                ? 'Kho các vị thuốc thang chưa có dữ liệu phù hợp'
                : activeTab === 'thanh_pham'
                  ? 'Kho thuốc thành phẩm chưa có dữ liệu phù hợp'
                  : 'Kho vật tư y tế chưa có dữ liệu phù hợp'}
            </p>
            <p className="mt-1 text-xs text-stone-500">
              {activeTab === 'thuoc_thang'
                ? 'Thêm các vị thuốc Đông y (Đương quy, Hoàng kỳ, Cam thảo...) để sử dụng khi kê đơn thuốc thang.'
                : activeTab === 'thanh_pham'
                  ? 'Thêm thuốc viên hoàn, viên nang, cao lỏng, thuốc xoa bóp... để sử dụng khi kê đơn thuốc thành phẩm.'
                  : 'Thêm kim châm cứu dùng 1 lần, điếu ngải, bông cồn, chỉ catgut, găng tay y tế... để theo dõi tồn kho.'}
            </p>
          </div>
        ) : (
          <>
            {/* Desktop Table */}
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-stone-200 bg-stone-50/70 text-xs font-semibold uppercase tracking-wide text-stone-500">
                    <th className="px-5 py-3.5">
                      {activeTab === 'thuoc_thang'
                        ? 'Tên vị thuốc'
                        : activeTab === 'thanh_pham'
                          ? 'Tên thuốc thành phẩm'
                          : 'Tên vật tư y tế'}
                    </th>
                    <th className="px-4 py-3.5">
                      {activeTab === 'thuoc_thang'
                        ? 'Nhóm dược liệu'
                        : activeTab === 'thanh_pham'
                          ? 'Dạng bào chế / Nhóm'
                          : 'Nhóm vật tư'}
                    </th>
                    <th className="px-4 py-3.5">
                      {activeTab === 'thuoc_thang' ? 'Tính vị' : 'Quy cách / Hãng'}
                    </th>
                    <th className="px-4 py-3.5 text-right">Tồn kho</th>
                    <th className="px-4 py-3.5 text-right">Đơn giá</th>
                    {(isManager || activeTab === 'vat_tu') && (
                      <th className="px-5 py-3.5 text-right">Thao tác</th>
                    )}
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-100">
                  {pageItems.map((item) => {
                    const isLow = item.stock_quantity <= item.min_stock
                    return (
                      <tr
                        key={item.id}
                        className={`transition ${
                          isLow ? 'bg-amber-50/35 hover:bg-amber-50/60' : 'hover:bg-emerald-50/25'
                        }`}
                      >
                        <td className="px-5 py-3.5">
                          <div className="flex flex-wrap items-center gap-2">
                            <p className="font-semibold text-stone-900">{item.name}</p>
                            {isLow && (
                              <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-900">
                                <AlertTriangle className="h-3 w-3" />
                                Sắp hết
                              </span>
                            )}
                          </div>
                          {item.notes && (
                            <p className="mt-0.5 line-clamp-1 text-xs text-stone-500">
                              {item.notes}
                            </p>
                          )}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3.5">
                          <span
                            className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-medium ${
                              activeTab === 'thuoc_thang'
                                ? 'bg-emerald-50 text-emerald-800'
                                : activeTab === 'thanh_pham'
                                  ? 'bg-teal-50 text-teal-800'
                                  : 'bg-sky-50 text-sky-800'
                            }`}
                          >
                            {item.category}
                          </span>
                        </td>
                        <td className="px-4 py-3.5 text-xs text-stone-600">
                          {activeTab === 'thuoc_thang' ? (
                            <span>{item.taste_nature || '—'}</span>
                          ) : (
                            <div className="space-y-0.5">
                              {item.dosage_form && <p>{item.dosage_form}</p>}
                              {item.manufacturer && (
                                <p className="text-stone-400">{item.manufacturer}</p>
                              )}
                              {!item.dosage_form && !item.manufacturer && <span>—</span>}
                            </div>
                          )}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3.5 text-right">
                          <p className={`font-bold ${isLow ? 'text-amber-700' : 'text-stone-900'}`}>
                            {item.stock_quantity}{' '}
                            <span className="text-xs font-medium text-stone-500">{item.unit}</span>
                          </p>
                          <p className="text-[11px] text-stone-400">
                            Tối thiểu: {item.min_stock} {item.unit}
                          </p>
                        </td>
                        <td className="whitespace-nowrap px-4 py-3.5 text-right">
                          <p className="font-semibold text-emerald-800">
                            {formatCurrency(item.unit_price)}
                          </p>
                          <p className="text-[11px] text-stone-400">/ {item.unit}</p>
                        </td>
                        {(isManager || activeTab === 'vat_tu') && (
                          <td className="whitespace-nowrap px-5 py-3.5">
                            <div className="flex items-center justify-end gap-1.5">
                              {activeTab === 'vat_tu' && (
                                <button
                                  type="button"
                                  onClick={() => openSupplyExportModal(item)}
                                  className="inline-flex items-center gap-1 rounded-lg bg-amber-50 px-2.5 py-1.5 text-xs font-semibold text-amber-800 transition hover:bg-amber-100"
                                >
                                  <PackageMinus className="h-3.5 w-3.5" />
                                  Xuất kho
                                </button>
                              )}
                              {isManager && (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setRestockItem(item)
                                      setRestockDelta(
                                        item.inventory_type === 'thuoc_thang' ? '500' : '10'
                                      )
                                    }}
                                    className="inline-flex items-center gap-1 rounded-lg bg-emerald-50 px-2.5 py-1.5 text-xs font-semibold text-emerald-800 transition hover:bg-emerald-100"
                                  >
                                    <PackagePlus className="h-3.5 w-3.5" />
                                    Nhập kho
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => openEdit(item)}
                                    title="Chỉnh sửa"
                                    className="rounded-lg p-1.5 text-stone-500 hover:bg-stone-100 hover:text-stone-900"
                                  >
                                    <Edit2 className="h-4 w-4" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleDelete(item)}
                                    title="Xóa"
                                    className="rounded-lg p-1.5 text-stone-500 hover:bg-rose-50 hover:text-rose-600"
                                  >
                                    <Trash2 className="h-4 w-4" />
                                  </button>
                                </>
                              )}
                            </div>
                          </td>
                        )}
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>

            {/* Mobile List */}
            <div className="divide-y divide-stone-100 md:hidden">
              {pageItems.map((item) => {
                const isLow = item.stock_quantity <= item.min_stock
                return (
                  <div
                    key={item.id}
                    className={`space-y-2 p-4 ${isLow ? 'bg-amber-50/35' : ''}`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <span
                        className={`inline-flex rounded-full px-2.5 py-0.5 text-[11px] font-medium ${
                          activeTab === 'thuoc_thang'
                            ? 'bg-emerald-50 text-emerald-800'
                            : activeTab === 'thanh_pham'
                              ? 'bg-teal-50 text-teal-800'
                              : 'bg-sky-50 text-sky-800'
                        }`}
                      >
                        {item.category}
                      </span>
                      {isLow && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-900">
                          <AlertTriangle className="h-3 w-3" />
                          Sắp hết
                        </span>
                      )}
                    </div>

                    <div>
                      <p className="text-sm font-semibold text-stone-900">{item.name}</p>
                      {activeTab === 'thuoc_thang' ? (
                        item.taste_nature && (
                          <p className="mt-0.5 text-xs text-stone-500">
                            Tính vị: {item.taste_nature}
                          </p>
                        )
                      ) : (
                        (item.dosage_form || item.manufacturer) && (
                          <p className="mt-0.5 text-xs text-stone-500">
                            {[item.dosage_form, item.manufacturer].filter(Boolean).join(' • ')}
                          </p>
                        )
                      )}
                      {item.notes && (
                        <p className="mt-0.5 line-clamp-1 text-xs text-stone-500">{item.notes}</p>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                      <div className="flex items-baseline gap-3 text-xs">
                        <span>
                          Tồn:{' '}
                          <strong className={isLow ? 'text-amber-700' : 'text-stone-900'}>
                            {item.stock_quantity} {item.unit}
                          </strong>
                        </span>
                        <span className="font-semibold text-emerald-800">
                          {formatCurrency(item.unit_price)}/{item.unit}
                        </span>
                      </div>

                      {(isManager || activeTab === 'vat_tu') && (
                        <div className="flex items-center gap-1.5">
                          {activeTab === 'vat_tu' && (
                            <button
                              type="button"
                              onClick={() => openSupplyExportModal(item)}
                              className="inline-flex items-center gap-1 rounded-lg bg-amber-50 px-2.5 py-1.5 text-xs font-semibold text-amber-800 hover:bg-amber-100"
                            >
                              <PackageMinus className="h-3.5 w-3.5" />
                              Xuất kho
                            </button>
                          )}
                          {isManager && (
                            <>
                              <button
                                type="button"
                                onClick={() => {
                                  setRestockItem(item)
                                  setRestockDelta(
                                    item.inventory_type === 'thuoc_thang' ? '500' : '10'
                                  )
                                }}
                                className="inline-flex items-center gap-1 rounded-lg bg-emerald-50 px-2.5 py-1.5 text-xs font-semibold text-emerald-800 hover:bg-emerald-100"
                              >
                                <PackagePlus className="h-3.5 w-3.5" />
                                Nhập kho
                              </button>
                              <button
                                type="button"
                                onClick={() => openEdit(item)}
                                className="rounded-lg border border-stone-200 p-1.5 text-stone-500 hover:bg-stone-50 hover:text-stone-900"
                              >
                                <Edit2 className="h-4 w-4" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDelete(item)}
                                className="rounded-lg border border-stone-200 p-1.5 text-stone-500 hover:border-rose-200 hover:bg-rose-50 hover:text-rose-600"
                              >
                                <Trash2 className="h-4 w-4" />
                              </button>
                            </>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                )
              })}
            </div>

            <PaginationBar
              page={page}
              totalPages={totalPages}
              totalItems={filtered.length}
              pageSize={DEFAULT_PAGE_SIZE}
              onPageChange={setPage}
              itemLabel={pageItemLabel}
            />
          </>
        )}
      </div>

      {/* Add / Edit Item Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={
          editing
            ? form.inventory_type === 'thanh_pham'
              ? 'Chỉnh sửa thuốc thành phẩm'
              : form.inventory_type === 'vat_tu'
                ? 'Chỉnh sửa vật tư y tế'
                : 'Chỉnh sửa vị thuốc thang'
            : form.inventory_type === 'thanh_pham'
              ? 'Thêm thuốc thành phẩm mới'
              : form.inventory_type === 'vat_tu'
                ? 'Thêm vật tư y tế mới'
                : 'Thêm vị thuốc thang mới'
        }
      >
        <form onSubmit={handleSave} className="space-y-4">
          <div>
            <label className="mb-1 block text-sm font-medium text-stone-700">Phân loại kho</label>
            <div className="grid grid-cols-3 gap-1.5 rounded-xl bg-stone-100 p-1">
              <button
                type="button"
                onClick={() =>
                  setForm((prev) => ({
                    ...prev,
                    inventory_type: 'thuoc_thang',
                    category: 'Bổ khí',
                    unit: editing ? prev.unit : 'g',
                  }))
                }
                className={`rounded-lg px-2 py-2 text-xs font-semibold transition ${
                  form.inventory_type === 'thuoc_thang'
                    ? 'bg-white text-emerald-800 shadow-xs'
                    : 'text-stone-500 hover:text-stone-800'
                }`}
              >
                Thuốc thang
              </button>
              <button
                type="button"
                onClick={() =>
                  setForm((prev) => ({
                    ...prev,
                    inventory_type: 'thanh_pham',
                    category: 'Viên hoàn',
                    unit: editing ? prev.unit : 'hộp',
                  }))
                }
                className={`rounded-lg px-2 py-2 text-xs font-semibold transition ${
                  form.inventory_type === 'thanh_pham'
                    ? 'bg-white text-emerald-800 shadow-xs'
                    : 'text-stone-500 hover:text-stone-800'
                }`}
              >
                Thành phẩm
              </button>
              <button
                type="button"
                onClick={() =>
                  setForm((prev) => ({
                    ...prev,
                    inventory_type: 'vat_tu',
                    category: 'Kim châm cứu & Cấy chỉ',
                    unit: editing ? prev.unit : 'hộp',
                  }))
                }
                className={`rounded-lg px-2 py-2 text-xs font-semibold transition ${
                  form.inventory_type === 'vat_tu'
                    ? 'bg-white text-emerald-800 shadow-xs'
                    : 'text-stone-500 hover:text-stone-800'
                }`}
              >
                Vật tư y tế
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-sm font-medium text-stone-700">
                {form.inventory_type === 'thuoc_thang'
                  ? 'Tên vị thuốc'
                  : form.inventory_type === 'thanh_pham'
                    ? 'Tên thuốc thành phẩm'
                    : 'Tên vật tư y tế'}{' '}
                <span className="text-rose-500">*</span>
              </label>
              <input
                type="text"
                required
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                placeholder={
                  form.inventory_type === 'thuoc_thang'
                    ? 'VD: Đương quy, Hoàng kỳ...'
                    : form.inventory_type === 'thanh_pham'
                      ? 'VD: Hoàn Lục Vị, Viên dưỡng tâm...'
                      : 'VD: Kim châm cứu Khánh Phong 0.30x40mm, Điếu ngải...'
                }
                className="w-full rounded-xl border border-stone-200 px-3.5 py-2 text-sm outline-none focus:border-emerald-600"
              />
            </div>
            <div>
              <label className="mb-1 block text-sm font-medium text-stone-700">
                {form.inventory_type === 'thuoc_thang'
                  ? 'Nhóm dược liệu'
                  : form.inventory_type === 'thanh_pham'
                    ? 'Dạng bào chế / Nhóm'
                    : 'Nhóm vật tư y tế'}
              </label>
              <select
                value={form.category}
                onChange={(e) => setForm({ ...form, category: e.target.value })}
                className="w-full rounded-xl border border-stone-200 bg-white px-3.5 py-2 text-sm outline-none focus:border-emerald-600"
              >
                {formCategories.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {form.inventory_type === 'thuoc_thang' ? (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-sm font-medium text-stone-700">Tính vị</label>
                <input
                  type="text"
                  value={form.taste_nature}
                  onChange={(e) => setForm({ ...form, taste_nature: e.target.value })}
                  placeholder="VD: Ngọt, cay - Ôn"
                  className="w-full rounded-xl border border-stone-200 px-3.5 py-2 text-sm outline-none focus:border-emerald-600"
                />
              </div>
              <div>
                <label className="mb-1 block text-sm font-medium text-stone-700">Đơn vị tính</label>
                <input
                  type="text"
                  value={form.unit}
                  onChange={(e) => setForm({ ...form, unit: e.target.value })}
                  placeholder="g / kg / thang"
                  className="w-full rounded-xl border border-stone-200 px-3.5 py-2 text-sm outline-none focus:border-emerald-600"
                />
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <div>
                <label className="mb-1 block text-sm font-medium text-stone-700">
                  Quy cách đóng gói
                </label>
                <input
                  type="text"
                  value={form.dosage_form}
                  onChange={(e) => setForm({ ...form, dosage_form: e.target.value })}
                  placeholder={
                    form.inventory_type === 'thanh_pham'
                      ? 'VD: Hộp 3 vỉ x 10 viên'
                      : 'VD: Hộp 100 kim / Gói 10 điếu'
                  }
                  className="w-full rounded-xl border border-stone-200 px-3.5 py-2 text-sm outline-none focus:border-emerald-600"
                />
              </div>
              <div>
                <label className="mb-1 block text-sm font-medium text-stone-700">
                  {form.inventory_type === 'thanh_pham' ? 'Nhà sản xuất' : 'Thương hiệu / Nguồn'}
                </label>
                <input
                  type="text"
                  value={form.manufacturer}
                  onChange={(e) => setForm({ ...form, manufacturer: e.target.value })}
                  placeholder={
                    form.inventory_type === 'thanh_pham'
                      ? 'VD: Traphaco / Tự bào chế'
                      : 'VD: Khánh Phong / Hoa Đà'
                  }
                  className="w-full rounded-xl border border-stone-200 px-3.5 py-2 text-sm outline-none focus:border-emerald-600"
                />
              </div>
              <div>
                <label className="mb-1 block text-sm font-medium text-stone-700">Đơn vị tính</label>
                <input
                  type="text"
                  value={form.unit}
                  onChange={(e) => setForm({ ...form, unit: e.target.value })}
                  placeholder={
                    form.inventory_type === 'thanh_pham'
                      ? 'hộp / lọ / chai / vỉ'
                      : 'hộp / gói / chai / cái'
                  }
                  className="w-full rounded-xl border border-stone-200 px-3.5 py-2 text-sm outline-none focus:border-emerald-600"
                />
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-sm font-medium text-stone-700">Tồn kho hiện tại</label>
              <input
                type="number"
                min="0"
                step="0.01"
                value={form.stock_quantity}
                onChange={(e) => setForm({ ...form, stock_quantity: e.target.value })}
                className="w-full rounded-xl border border-stone-200 px-3.5 py-2 text-sm outline-none focus:border-emerald-600"
              />
            </div>
            <div>
              <label className="mb-1 block text-sm font-medium text-stone-700">Định mức tối thiểu</label>
              <input
                type="number"
                min="0"
                step="0.01"
                value={form.min_stock}
                onChange={(e) => setForm({ ...form, min_stock: e.target.value })}
                className="w-full rounded-xl border border-stone-200 px-3.5 py-2 text-sm outline-none focus:border-emerald-600"
              />
            </div>
            <div>
              <label className="mb-1 block text-sm font-medium text-stone-700">Đơn giá (VNĐ)</label>
              <input
                type="number"
                min="0"
                value={form.unit_price}
                onChange={(e) => setForm({ ...form, unit_price: e.target.value })}
                className="w-full rounded-xl border border-stone-200 px-3.5 py-2 text-sm outline-none focus:border-emerald-600"
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-sm font-medium text-stone-700">
              {form.inventory_type === 'thuoc_thang'
                ? 'Công năng / Ghi chú'
                : form.inventory_type === 'thanh_pham'
                  ? 'Chỉ định / Hướng dẫn sử dụng mặc định'
                  : 'Ghi chú sử dụng / Bảo quản'}
            </label>
            <textarea
              rows={2}
              value={form.notes}
              onChange={(e) => setForm({ ...form, notes: e.target.value })}
              placeholder={
                form.inventory_type === 'thuoc_thang'
                  ? 'Bổ khí huyết, điều kinh chỉ thống...'
                  : form.inventory_type === 'thanh_pham'
                    ? 'VD: Uống 2 viên/lần, ngày 2 lần sau ăn'
                    : 'VD: Bảo quản nơi khô ráo, kiểm tra hạn tiệt trùng trước khi dùng...'
              }
              className="w-full rounded-xl border border-stone-200 px-3.5 py-2 text-sm outline-none focus:border-emerald-600"
            />
          </div>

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
              {saving ? 'Đang lưu...' : editing ? 'Lưu thay đổi' : 'Thêm vào kho'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Quick Restock Modal */}
      <Modal
        open={Boolean(restockItem)}
        onClose={() => setRestockItem(null)}
        title={`Nhập kho: ${restockItem?.name ?? ''}`}
        maxWidthClass="max-w-md"
      >
        {restockItem && (
          <form onSubmit={handleRestock} className="space-y-4">
            <p className="text-sm text-stone-600">
              Tồn kho hiện tại:{' '}
              <strong>
                {restockItem.stock_quantity} {restockItem.unit}
              </strong>
            </p>
            <div>
              <label className="mb-1 block text-sm font-medium text-stone-700">
                Số lượng nhập thêm ({restockItem.unit})
              </label>
              <input
                type="number"
                min="1"
                step="0.01"
                required
                value={restockDelta}
                onChange={(e) => setRestockDelta(e.target.value)}
                className="w-full rounded-xl border border-stone-200 px-3.5 py-2 text-sm outline-none focus:border-emerald-600"
              />
            </div>
            <div className="flex justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setRestockItem(null)}
                className="rounded-xl border border-stone-200 px-4 py-2 text-sm font-medium text-stone-700 hover:bg-stone-50"
              >
                Hủy
              </button>
              <button
                type="submit"
                className="rounded-xl bg-emerald-700 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-800"
              >
                Xác nhận nhập kho
              </button>
            </div>
          </form>
        )}
      </Modal>
      {/* Medical Supply Export Modal (Xuất kho Vật tư y tế) */}
      <Modal
        open={exportModalOpen}
        onClose={() => setExportModalOpen(false)}
        title="Xuất kho Vật tư y tế"
        subtitle="Chọn vật tư y tế cần xuất dùng tại phòng khám — tồn kho sẽ tự động trừ sau khi xác nhận"
        maxWidthClass="max-w-2xl"
      >
        <form onSubmit={handleExportSupplies} className="space-y-4">
          {supplyItems.length === 0 ? (
            <p className="rounded-xl border border-dashed border-stone-200 py-8 text-center text-sm text-stone-500">
              Kho vật tư y tế hiện chưa có mặt hàng nào.
            </p>
          ) : (
            <>
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-stone-600">
                  Danh sách vật tư xuất kho ({supplyItems.length} mặt hàng trong kho)
                </span>
                <button
                  type="button"
                  onClick={() =>
                    setExportRows((prev) => [...prev, { herb_id: '', quantity: '1' }])
                  }
                  className="inline-flex items-center gap-1 rounded-lg bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-800 hover:bg-amber-100"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Thêm dòng
                </button>
              </div>

              <div className="space-y-2.5">
                {exportRows.map((row, idx) => {
                  const selectedSupply = supplyItems.find((s) => String(s.id) === row.herb_id)
                  return (
                    <div
                      key={idx}
                      className="grid grid-cols-1 gap-2.5 rounded-xl border border-stone-200 bg-stone-50/70 p-3 sm:grid-cols-12 sm:items-end"
                    >
                      <div className="sm:col-span-7">
                        <label className="mb-1 block text-xs font-medium text-stone-600">
                          Vật tư y tế <span className="text-rose-500">*</span>
                        </label>
                        <select
                          required
                          value={row.herb_id}
                          onChange={(e) =>
                            setExportRows((prev) =>
                              prev.map((r, i) =>
                                i === idx ? { ...r, herb_id: e.target.value } : r
                              )
                            )
                          }
                          className="w-full rounded-xl border border-stone-200 bg-white px-3 py-2 text-sm outline-none focus:border-emerald-600"
                        >
                          <option value="">-- Chọn vật tư y tế --</option>
                          {supplyItems.map((s) => (
                            <option key={s.id} value={String(s.id)}>
                              {s.name} (Tồn: {s.stock_quantity} {s.unit})
                            </option>
                          ))}
                        </select>
                      </div>

                      <div className="sm:col-span-4">
                        <label className="mb-1 block text-xs font-medium text-stone-600">
                          Số lượng xuất{selectedSupply ? ` (${selectedSupply.unit})` : ''}
                        </label>
                        <input
                          type="number"
                          min="0.01"
                          step="any"
                          max={selectedSupply ? Number(selectedSupply.stock_quantity) : undefined}
                          required
                          value={row.quantity}
                          onChange={(e) =>
                            setExportRows((prev) =>
                              prev.map((r, i) =>
                                i === idx ? { ...r, quantity: e.target.value } : r
                              )
                            )
                          }
                          className="w-full rounded-xl border border-stone-200 bg-white px-3 py-2 text-sm outline-none focus:border-emerald-600"
                        />
                      </div>

                      <div className="flex justify-end sm:col-span-1">
                        {exportRows.length > 1 && (
                          <button
                            type="button"
                            onClick={() =>
                              setExportRows((prev) => prev.filter((_, i) => i !== idx))
                            }
                            title="Xóa dòng"
                            className="rounded-lg p-2 text-stone-400 hover:bg-rose-50 hover:text-rose-600"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        )}
                      </div>
                    </div>
                  )
                })}
              </div>
            </>
          )}

          <div className="flex justify-end gap-2.5 border-t border-stone-200 pt-3">
            <button
              type="button"
              onClick={() => setExportModalOpen(false)}
              className="rounded-xl border border-stone-200 px-4 py-2 text-sm font-medium text-stone-700 hover:bg-stone-50"
            >
              Hủy
            </button>
            <button
              type="submit"
              disabled={exporting || supplyItems.length === 0}
              className="inline-flex items-center gap-1.5 rounded-xl bg-amber-600 px-5 py-2 text-sm font-semibold text-white hover:bg-amber-700 disabled:opacity-60"
            >
              <PackageMinus className="h-4 w-4" />
              {exporting ? 'Đang xuất kho...' : 'Xác nhận xuất kho'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  )
}
