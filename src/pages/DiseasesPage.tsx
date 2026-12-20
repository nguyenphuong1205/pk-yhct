import { useCallback, useDeferredValue, useEffect, useMemo, useState } from 'react'
import type { FormEvent } from 'react'
import {
  AlertCircle,
  BookOpen,
  ChevronLeft,
  ChevronRight,
  Database,
  Download,
  Edit2,
  ListFilter,
  Plus,
  RefreshCw,
  RotateCcw,
  Trash2,
} from 'lucide-react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../contexts/AuthContext'
import { Modal } from '../components/Modal'
import {
  fetchLatestIcd10Catalog,
  fetchLatestIcdYhctCatalog,
  loadIcd10Catalog,
  loadIcdYhctCatalog,
  mergeCatalogItemsWithDb,
  normalizeVietnameseSearch,
} from '../lib/icd10Catalog'
import type {
  CatalogDiseaseItem,
  DiseaseCatalogType,
  Icd10CatalogBundle,
  IcdYhctCatalogBundle,
} from '../lib/icd10Catalog'
import type { Disease } from '../types/database'

interface DiseasesPageProps {
  onNotify: (message: string, type?: 'success' | 'error') => void
}

interface ColumnFilters {
  icd_code: string
  name_vi: string
  disease_group: string
  is_chronic: string
  description: string
  is_active: string
  not_primary: string
}

const emptyFilters: ColumnFilters = {
  icd_code: '',
  name_vi: '',
  disease_group: '',
  is_chronic: '',
  description: '',
  is_active: '',
  not_primary: '',
}

const emptyForm = {
  icd_code: '',
  name_vi: '',
  name_en: '',
  disease_group: '',
  is_chronic: false,
  group_code: '',
  group_name: '',
  description: 'TT 06/2026/TT-BYT ngày 02/04/2026',
  is_active: true,
  not_primary_diagnosis: false,
  yhct_name: '',
  coding_guidance: '',
  notes: '',
  is_favorite: false,
}

export function DiseasesPage({ onNotify }: DiseasesPageProps) {
  const { user, isManager } = useAuth()
  const [activeTab, setActiveTab] = useState<DiseaseCatalogType>('ICD10')

  const [icd10Bundle, setIcd10Bundle] = useState<Icd10CatalogBundle | null>(null)
  const [yhctBundle, setYhctBundle] = useState<IcdYhctCatalogBundle | null>(null)
  const [dbRows, setDbRows] = useState<Disease[]>([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)

  const [filters, setFilters] = useState<ColumnFilters>(emptyFilters)
  const deferredFilters = useDeferredValue(filters)
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(50)

  const [selectedCodes, setSelectedCodes] = useState<Set<string>>(new Set())
  const [focusedCode, setFocusedCode] = useState<string | null>(null)

  const [modalOpen, setModalOpen] = useState(false)
  const [editingItem, setEditingItem] = useState<CatalogDiseaseItem | null>(null)
  const [form, setForm] = useState(emptyForm)
  const [saving, setSaving] = useState(false)

  const [syncingDb, setSyncingDb] = useState(false)
  const [syncMode, setSyncMode] = useState<'update' | 'save' | null>(null)
  const [syncStage, setSyncStage] = useState<string>('')
  const [syncProgress, setSyncProgress] = useState<{ done: number; total: number } | null>(null)

  const loadAll = useCallback(async () => {
    setLoading(true)
    setLoadError(null)
    try {
      const [b10, bYhct, dbRes] = await Promise.all([
        loadIcd10Catalog(),
        loadIcdYhctCatalog(),
        supabase
          .from('diseases')
          .select('*')
          .order('icd_code', { ascending: true })
          .limit(20000),
      ])
      setIcd10Bundle(b10)
      setYhctBundle(bYhct)
      if (dbRes.error) {
        onNotify('Không thể tải dữ liệu tùy chỉnh danh mục bệnh từ CSDL.', 'error')
      } else {
        setDbRows(dbRes.data ?? [])
      }
    } catch (err) {
      setLoadError(
        err instanceof Error ? err.message : 'Không thể tải Danh mục bệnh tật.'
      )
    } finally {
      setLoading(false)
    }
  }, [onNotify])

  useEffect(() => {
    void loadAll()
  }, [loadAll])

  const icd10Items = useMemo(() => {
    if (!icd10Bundle) return []
    return mergeCatalogItemsWithDb(icd10Bundle.items, dbRows, 'ICD10')
  }, [icd10Bundle, dbRows])

  const yhctItems = useMemo(() => {
    if (!yhctBundle) return []
    return mergeCatalogItemsWithDb(yhctBundle.items, dbRows, 'ICDYHCT')
  }, [yhctBundle, dbRows])

  const currentItems = activeTab === 'ICD10' ? icd10Items : yhctItems

  const hasAnyFilter = useMemo(
    () => Object.values(filters).some((v) => v.trim().length > 0),
    [filters]
  )

  const filteredItems = useMemo(() => {
    const fCode = normalizeVietnameseSearch(deferredFilters.icd_code)
    const fName = normalizeVietnameseSearch(deferredFilters.name_vi)
    const fDiseaseGroup = normalizeVietnameseSearch(deferredFilters.disease_group)
    const fChronic = normalizeVietnameseSearch(deferredFilters.is_chronic)
    const fDesc = normalizeVietnameseSearch(deferredFilters.description)
    const fActive = normalizeVietnameseSearch(deferredFilters.is_active)
    const fNotPrimary = normalizeVietnameseSearch(deferredFilters.not_primary)

    if (
      !fCode &&
      !fName &&
      !fDiseaseGroup &&
      !fChronic &&
      !fDesc &&
      !fActive &&
      !fNotPrimary
    ) {
      return currentItems
    }

    const nameTokens = fName ? fName.split(/\s+/).filter(Boolean) : []
    const dgTokens = fDiseaseGroup ? fDiseaseGroup.split(/\s+/).filter(Boolean) : []

    return currentItems.filter((item) => {
      if (fCode && !item.icd_code.toLowerCase().includes(fCode)) return false

      if (nameTokens.length > 0) {
        // Fast pre-check against pre-computed accent-free search_key before per-field normalize
        for (let i = 0; i < nameTokens.length; i++) {
          if (!item.search_key.includes(nameTokens[i])) return false
        }
        const nameNorm = normalizeVietnameseSearch(
          `${item.name_vi} ${item.name_en} ${item.yhct_name ?? ''}`
        )
        for (let i = 0; i < nameTokens.length; i++) {
          if (!nameNorm.includes(nameTokens[i])) return false
        }
      }

      if (dgTokens.length > 0) {
        for (let i = 0; i < dgTokens.length; i++) {
          if (!item.search_key.includes(dgTokens[i])) return false
        }
        const dgNorm = normalizeVietnameseSearch(item.disease_group)
        for (let i = 0; i < dgTokens.length; i++) {
          if (!dgNorm.includes(dgTokens[i])) return false
        }
      }

      if (fChronic) {
        const chronicText = item.is_chronic ? 'x co man tinh' : 'khong'
        if (!chronicText.includes(fChronic)) return false
      }

      if (fDesc && !normalizeVietnameseSearch(item.description).includes(fDesc)) {
        return false
      }

      if (fActive) {
        const activeText = item.is_active ? 'x co hieu luc' : 'khong huy'
        if (!activeText.includes(fActive)) return false
      }

      if (fNotPrimary) {
        const npText = item.not_primary_diagnosis ? 'co' : 'khong'
        if (!npText.includes(fNotPrimary)) return false
      }

      return true
    })
  }, [currentItems, deferredFilters])

  useEffect(() => {
    setPage(1)
  }, [filters, activeTab, pageSize])

  const handleTabChange = (nextTab: DiseaseCatalogType) => {
    setActiveTab(nextTab)
    setFilters(emptyFilters)
    setSelectedCodes(new Set())
    setFocusedCode(null)
    setPage(1)
  }

  const totalPages = Math.max(1, Math.ceil(filteredItems.length / pageSize))
  const safePage = Math.min(page, totalPages)
  const pageItems = useMemo(() => {
    const start = (safePage - 1) * pageSize
    return filteredItems.slice(start, start + pageSize)
  }, [filteredItems, safePage, pageSize])

  const allPageSelected =
    pageItems.length > 0 && pageItems.every((item) => selectedCodes.has(item.icd_code))

  const toggleSelectAllOnPage = () => {
    setSelectedCodes((prev) => {
      const next = new Set(prev)
      if (allPageSelected) {
        for (const item of pageItems) next.delete(item.icd_code)
      } else {
        for (const item of pageItems) next.add(item.icd_code)
      }
      return next
    })
  }

  const toggleSelectOne = (code: string) => {
    setSelectedCodes((prev) => {
      const next = new Set(prev)
      if (next.has(code)) next.delete(code)
      else next.add(code)
      return next
    })
  }

  const focusedItem = useMemo(
    () => (focusedCode ? currentItems.find((i) => i.icd_code === focusedCode) ?? null : null),
    [currentItems, focusedCode]
  )

  const openCreateModal = () => {
    if (!isManager) {
      onNotify('Chỉ tài khoản Quản lý mới có quyền thêm mã bệnh mới.', 'error')
      return
    }
    setEditingItem(null)
    setForm({
      ...emptyForm,
      description:
        activeTab === 'ICD10'
          ? 'TT 06/2026/TT-BYT ngày 02/04/2026'
          : 'QĐ 7603/QĐ-BYT & QĐ 1978/QĐ-BYT',
    })
    setModalOpen(true)
  }

  const openEditModal = (item: CatalogDiseaseItem) => {
    setEditingItem(item)
    setForm({
      icd_code: item.icd_code,
      name_vi: item.name_vi,
      name_en: item.name_en,
      disease_group: item.disease_group,
      is_chronic: item.is_chronic,
      group_code: item.group_code,
      group_name: item.group_name,
      description: item.description,
      is_active: item.is_active,
      not_primary_diagnosis: item.not_primary_diagnosis,
      yhct_name: item.yhct_name ?? '',
      coding_guidance: item.coding_guidance,
      notes: item.notes ?? '',
      is_favorite: item.is_favorite,
    })
    setModalOpen(true)
  }

  const handleSave = async (e: FormEvent) => {
    e.preventDefault()
    if (!user || !isManager) {
      onNotify('Chỉ tài khoản Quản lý mới có quyền chỉnh sửa Danh mục bệnh tật.', 'error')
      return
    }

    const code = form.icd_code.trim().toUpperCase()
    const nameVi = form.name_vi.trim()
    if (!code || !nameVi) {
      onNotify('Vui lòng nhập đầy đủ Mã bệnh và Tên bệnh.', 'error')
      return
    }

    setSaving(true)
    try {
      const isCustomRecord = editingItem ? editingItem.is_custom : true
      const payload = {
        user_id: user.id,
        catalog_type: activeTab,
        icd_code: code,
        name_vi: nameVi,
        name_en: form.name_en.trim() || null,
        yhct_name: form.yhct_name.trim() || null,
        disease_group: form.disease_group.trim() || null,
        is_chronic: form.is_chronic,
        group_code: form.group_code.trim() || null,
        group_name: form.group_name.trim() || null,
        description:
          form.description.trim() ||
          (activeTab === 'ICD10'
            ? 'TT 06/2026/TT-BYT ngày 02/04/2026'
            : 'QĐ 7603/QĐ-BYT & QĐ 1978/QĐ-BYT'),
        chapter_code: editingItem?.chapter_code || null,
        section_id: editingItem?.section_id || null,
        type_code: editingItem?.type_code || null,
        is_leaf: editingItem ? editingItem.is_leaf : true,
        is_active: form.is_active,
        not_primary_diagnosis: form.not_primary_diagnosis,
        superseded: editingItem?.superseded ?? false,
        mortality_only: editingItem?.mortality_only ?? false,
        sex_restriction: editingItem?.sex_restriction ?? null,
        dagger_asterisk: editingItem?.dagger_asterisk ?? null,
        coding_guidance: form.coding_guidance.trim() || null,
        replaced_by: editingItem?.replaced_by || null,
        is_favorite: form.is_favorite,
        is_custom: isCustomRecord,
        source_standard: editingItem ? editingItem.source_standard : 'Tùy chỉnh phòng khám',
        notes: form.notes.trim() || null,
      }

      const { data, error } = await supabase
        .from('diseases')
        .upsert(payload, { onConflict: 'clinic_id,catalog_type,icd_code' })
        .select()
        .single()

      if (error) throw error
      if (data) {
        setDbRows((prev) => {
          const idx = prev.findIndex(
            (r) =>
              (r.catalog_type || 'ICD10') === data.catalog_type &&
              r.icd_code.toUpperCase() === data.icd_code.toUpperCase()
          )
          if (idx >= 0) {
            const next = [...prev]
            next[idx] = data
            return next
          }
          return [data, ...prev]
        })
      }
      setModalOpen(false)
      onNotify(
        editingItem
          ? `Đã cập nhật mã bệnh ${code}.`
          : `Đã thêm mới mã bệnh ${code} vào danh mục ${activeTab}.`
      )
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Không thể lưu mã bệnh.', 'error')
    } finally {
      setSaving(false)
    }
  }

  const handleDeleteSelected = async () => {
    if (!isManager) return
    const targetItems = currentItems.filter(
      (item) => selectedCodes.has(item.icd_code) && item.is_custom && item.db_id
    )
    if (targetItems.length === 0) {
      onNotify('Chỉ có thể xóa các mã bệnh tùy chỉnh do phòng khám thêm mới.', 'error')
      return
    }
    if (!window.confirm(`Xác nhận xóa ${targetItems.length} mã bệnh tùy chỉnh đã chọn?`)) {
      return
    }
    const ids = targetItems.map((t) => t.db_id as number)
    const { error } = await supabase.from('diseases').delete().in('id', ids)
    if (error) {
      onNotify('Không thể xóa các mã bệnh đã chọn.', 'error')
    } else {
      setDbRows((prev) => prev.filter((r) => !ids.includes(r.id)))
      setSelectedCodes(new Set())
      onNotify(`Đã xóa ${ids.length} mã bệnh tùy chỉnh.`)
    }
  }

  const handleSyncToDatabase = async () => {
    if (!user || !isManager) return
    const itemsToSync = activeTab === 'ICD10' ? icd10Items : yhctItems
    if (itemsToSync.length === 0) return

    if (
      !window.confirm(
        `Nạp toàn bộ ${itemsToSync.length.toLocaleString('vi-VN')} mã ${activeTab} vào bảng CSDL Supabase?`
      )
    ) {
      return
    }

    setSyncingDb(true)
    setSyncMode('save')
    setSyncStage(`Đang nạp danh mục ${activeTab} vào Supabase...`)
    const rowsToUpsert = itemsToSync.map((item) => ({
      user_id: user.id,
      catalog_type: activeTab,
      icd_code: item.icd_code,
      name_vi: item.name_vi,
      name_en: item.name_en || null,
      yhct_name: item.yhct_name,
      disease_group: item.disease_group || null,
      is_chronic: item.is_chronic,
      group_code: item.group_code || null,
      group_name: item.group_name || null,
      description: item.description,
      chapter_code: item.chapter_code || null,
      section_id: item.section_id || null,
      type_code: item.type_code || null,
      is_leaf: item.is_leaf,
      is_active: item.is_active,
      not_primary_diagnosis: item.not_primary_diagnosis,
      superseded: item.superseded,
      mortality_only: item.mortality_only,
      sex_restriction: item.sex_restriction,
      dagger_asterisk: item.dagger_asterisk,
      coding_guidance: item.coding_guidance || null,
      replaced_by: item.replaced_by || null,
      is_favorite: item.is_favorite,
      is_custom: item.is_custom,
      source_standard: item.source_standard,
      notes: item.notes,
    }))

    const BATCH_SIZE = 500
    setSyncProgress({ done: 0, total: rowsToUpsert.length })
    try {
      for (let i = 0; i < rowsToUpsert.length; i += BATCH_SIZE) {
        const batch = rowsToUpsert.slice(i, i + BATCH_SIZE)
        const { error } = await supabase
          .from('diseases')
          .upsert(batch, { onConflict: 'clinic_id,catalog_type,icd_code' })
        if (error) throw error
        setSyncProgress({
          done: Math.min(i + BATCH_SIZE, rowsToUpsert.length),
          total: rowsToUpsert.length,
        })
      }
      onNotify(
        `Đã nạp đồng bộ thành công ${rowsToUpsert.length.toLocaleString('vi-VN')} mã ${activeTab} vào CSDL Supabase.`
      )
      await loadAll()
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Đồng bộ CSDL gặp lỗi.', 'error')
    } finally {
      setSyncingDb(false)
      setSyncMode(null)
      setSyncStage('')
      setSyncProgress(null)
    }
  }

  const handleUpdateFromOfficialSource = async () => {
    if (!user || !isManager || syncingDb) return
    if (
      !window.confirm(
        `Kiểm tra, tải danh mục ${activeTab} mới nhất từ nguồn chuẩn Bộ Y tế và cập nhật đồng bộ lên CSDL Supabase?\n(Các mã bệnh tùy chỉnh và đánh dấu Hay dùng/Mãn tính của phòng khám vẫn được giữ nguyên.)`
      )
    ) {
      return
    }

    setSyncingDb(true)
    setSyncMode('update')
    setSyncStage(`Đang tải danh mục ${activeTab} mới nhất từ nguồn chuẩn Bộ Y tế...`)
    setSyncProgress({ done: 0, total: 1 })

    try {
      let freshItems: CatalogDiseaseItem[] = []
      let fromUpstream = false
      let upstreamVersion = ''

      if (activeTab === 'ICDYHCT') {
        const baseIcd10 = icd10Bundle ?? (await loadIcd10Catalog())
        const result = await fetchLatestIcdYhctCatalog(baseIcd10)
        setYhctBundle(result.bundle)
        freshItems = result.bundle.items
        fromUpstream = result.fromUpstream
        upstreamVersion = result.upstreamVersion
      } else {
        const result = await fetchLatestIcd10Catalog()
        setIcd10Bundle(result.bundle)
        freshItems = result.bundle.items
        fromUpstream = result.fromUpstream
        upstreamVersion = result.upstreamVersion
      }

      // Preserve local clinic flags (is_favorite, is_chronic, notes) while refreshing official fields
      const existingByCode = new Map<string, Disease>()
      for (const row of dbRows) {
        if ((row.catalog_type || 'ICD10').toUpperCase() === activeTab) {
          existingByCode.set(row.icd_code.trim().toUpperCase(), row)
        }
      }

      const rowsToUpsert = freshItems.map((item) => {
        const existing = existingByCode.get(item.icd_code.trim().toUpperCase())
        return {
          user_id: user.id,
          catalog_type: activeTab,
          icd_code: item.icd_code,
          name_vi: item.name_vi,
          name_en: item.name_en || null,
          yhct_name: item.yhct_name,
          disease_group: item.disease_group || null,
          is_chronic: existing ? existing.is_chronic : item.is_chronic,
          group_code: item.group_code || null,
          group_name: item.group_name || null,
          description: item.description,
          chapter_code: item.chapter_code || null,
          section_id: item.section_id || null,
          type_code: item.type_code || null,
          is_leaf: item.is_leaf,
          is_active: item.is_active,
          not_primary_diagnosis: item.not_primary_diagnosis,
          superseded: item.superseded,
          mortality_only: item.mortality_only,
          sex_restriction: item.sex_restriction,
          dagger_asterisk: item.dagger_asterisk,
          coding_guidance: item.coding_guidance || null,
          replaced_by: item.replaced_by || null,
          is_favorite: existing ? existing.is_favorite : item.is_favorite,
          is_custom: false,
          source_standard: item.source_standard,
          notes: existing ? existing.notes : item.notes,
        }
      })

      const BATCH_SIZE = 500
      setSyncStage(`Đang cập nhật đồng bộ ${activeTab} lên Supabase...`)
      setSyncProgress({ done: 0, total: rowsToUpsert.length })

      for (let i = 0; i < rowsToUpsert.length; i += BATCH_SIZE) {
        const batch = rowsToUpsert.slice(i, i + BATCH_SIZE)
        const { error } = await supabase
          .from('diseases')
          .upsert(batch, { onConflict: 'clinic_id,catalog_type,icd_code' })
        if (error) throw error
        setSyncProgress({
          done: Math.min(i + BATCH_SIZE, rowsToUpsert.length),
          total: rowsToUpsert.length,
        })
      }

      const { data: refreshedDb, error: dbErr } = await supabase
        .from('diseases')
        .select('*')
        .order('icd_code', { ascending: true })
        .limit(25000)
      if (!dbErr && refreshedDb) {
        setDbRows(refreshedDb)
      }

      const sourceNote = fromUpstream
        ? `nguồn chuẩn Bộ Y tế (VN Core ${upstreamVersion})`
        : `gói dữ liệu cục bộ mới nhất (${upstreamVersion})`
      onNotify(
        `Đã cập nhật ${rowsToUpsert.length.toLocaleString('vi-VN')} mã ${activeTab} từ ${sourceNote} và đồng bộ CSDL Supabase.`
      )
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : `Cập nhật danh mục ${activeTab} gặp lỗi.`,
        'error'
      )
    } finally {
      setSyncingDb(false)
      setSyncMode(null)
      setSyncStage('')
      setSyncProgress(null)
    }
  }

  const handleExportCsv = () => {
    const header = [
      'Mã bệnh',
      'Tên bệnh',
      'Nhóm bệnh',
      'Mãn tính',
      'Mô tả',
      'Hiệu lực',
      'Chống chỉ định (bệnh chính)',
    ]
    const esc = (v: string) => `"${(v || '').replace(/"/g, '""')}"`
    const lines = [header.map(esc).join(',')]
    for (const item of filteredItems) {
      lines.push(
        [
          item.icd_code,
          item.name_vi,
          item.disease_group,
          item.is_chronic ? 'x' : '',
          item.description,
          item.is_active ? 'x' : '',
          item.not_primary_diagnosis ? 'Có' : 'Không',
        ]
          .map(esc)
          .join(',')
      )
    }
    const blob = new Blob(['\uFEFF' + lines.join('\r\n')], {
      type: 'text/csv;charset=utf-8;',
    })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `danh-muc-${activeTab.toLowerCase()}-${new Date().toISOString().slice(0, 10)}.csv`
    a.click()
    URL.revokeObjectURL(url)
    onNotify(`Đã xuất ${filteredItems.length.toLocaleString('vi-VN')} dòng ra tệp CSV.`)
  }

  const updateFilter = (key: keyof ColumnFilters, value: string) => {
    setFilters((prev) => ({ ...prev, [key]: value }))
  }

  const filterCell = (
    key: keyof ColumnFilters,
    placeholder = '',
    widthClass = 'w-full'
  ) => (
    <div className="flex items-center gap-1">
      <input
        type="text"
        value={filters[key]}
        onChange={(e) => updateFilter(key, e.target.value)}
        placeholder={placeholder}
        className={`${widthClass} min-w-0 rounded border border-stone-200 bg-white px-2 py-1 text-xs text-stone-800 outline-none transition focus:border-blue-500`}
      />
      <ListFilter
        className={`h-3.5 w-3.5 shrink-0 ${
          filters[key].trim() ? 'text-blue-600' : 'text-stone-400'
        }`}
      />
    </div>
  )

  return (
    <div className="space-y-3">
      {/* Main Card matching screenshot structure */}
      <div className="overflow-hidden rounded-xl border border-stone-200 bg-white shadow-xs">
        {/* Top Tab Bar: ICD10 | ICDYHCT + Compact Toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-200 bg-white px-3 pt-1">
          <div className="flex items-center gap-1">
            {(
              [
                {
                  key: 'ICD10' as DiseaseCatalogType,
                  label: 'ICD10',
                  count: icd10Items.length,
                },
                {
                  key: 'ICDYHCT' as DiseaseCatalogType,
                  label: 'ICDYHCT',
                  count: yhctItems.length,
                },
              ] as const
            ).map((tab) => {
              const isActive = activeTab === tab.key
              return (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => handleTabChange(tab.key)}
                  className={`relative px-4 py-2.5 text-sm font-semibold transition ${
                    isActive
                      ? 'text-blue-600'
                      : 'text-stone-600 hover:text-stone-900'
                  }`}
                >
                  <span>{tab.label}</span>
                  <span
                    className={`ml-1.5 rounded-full px-1.5 py-0.5 text-[10px] font-medium ${
                      isActive
                        ? 'bg-blue-50 text-blue-700'
                        : 'bg-stone-100 text-stone-500'
                    }`}
                  >
                    {tab.count.toLocaleString('vi-VN')}
                  </span>
                  {isActive && (
                    <span className="absolute right-0 bottom-0 left-0 h-0.5 bg-blue-600" />
                  )}
                </button>
              )
            })}
          </div>

          <div className="flex flex-wrap items-center gap-1.5 py-1.5">
            {hasAnyFilter && (
              <button
                type="button"
                onClick={() => setFilters(emptyFilters)}
                className="inline-flex items-center gap-1 rounded-lg border border-stone-200 bg-white px-2.5 py-1.5 text-xs font-medium text-stone-600 hover:bg-stone-50"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Xóa lọc
              </button>
            )}

            {focusedItem && (
              <button
                type="button"
                onClick={() => openEditModal(focusedItem)}
                className="inline-flex items-center gap-1 rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-1.5 text-xs font-semibold text-blue-700 hover:bg-blue-100"
              >
                <Edit2 className="h-3.5 w-3.5" />
                {isManager ? `Sửa (${focusedItem.icd_code})` : `Chi tiết (${focusedItem.icd_code})`}
              </button>
            )}

            {!isManager && (
              <span className="inline-flex items-center rounded-full bg-stone-100 px-2.5 py-1 text-[11px] font-medium text-stone-600">
                Chỉ xem — Quản lý mới được chỉnh sửa
              </span>
            )}

            {isManager && selectedCodes.size > 0 && (
              <button
                type="button"
                onClick={() => void handleDeleteSelected()}
                className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-100"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Xóa tùy chỉnh
              </button>
            )}

            <button
              type="button"
              onClick={handleExportCsv}
              disabled={loading || filteredItems.length === 0}
              className="inline-flex items-center gap-1 rounded-lg border border-stone-200 bg-white px-2.5 py-1.5 text-xs font-medium text-stone-700 hover:bg-stone-50 disabled:opacity-50"
            >
              <Download className="h-3.5 w-3.5" />
              Xuất CSV
            </button>

            {isManager && (
              <>
                <button
                  type="button"
                  onClick={() => void handleUpdateFromOfficialSource()}
                  disabled={loading || syncingDb}
                  title={`Kiểm tra, tải danh mục ${activeTab} mới nhất từ nguồn chuẩn Bộ Y tế và đồng bộ CSDL`}
                  className="inline-flex items-center gap-1 rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-1.5 text-xs font-semibold text-blue-700 hover:bg-blue-100 disabled:opacity-60"
                >
                  <RefreshCw
                    className={`h-3.5 w-3.5 ${syncMode === 'update' ? 'animate-spin' : ''}`}
                  />
                  {syncMode === 'update' && syncProgress && syncProgress.total > 1
                    ? `${syncProgress.done.toLocaleString('vi-VN')}/${syncProgress.total.toLocaleString('vi-VN')}`
                    : syncMode === 'update'
                      ? 'Đang tải...'
                      : 'Cập nhật'}
                </button>
                <button
                  type="button"
                  onClick={() => void handleSyncToDatabase()}
                  disabled={loading || syncingDb}
                  title={`Nạp toàn bộ danh mục ${activeTab} vào bảng diseases trên Supabase`}
                  className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 disabled:opacity-60"
                >
                  <Database className="h-3.5 w-3.5" />
                  {syncMode === 'save' && syncProgress
                    ? `${syncProgress.done.toLocaleString('vi-VN')}/${syncProgress.total.toLocaleString('vi-VN')}`
                    : 'Lưu CSDL'}
                </button>
                <button
                  type="button"
                  onClick={openCreateModal}
                  className="inline-flex items-center gap-1 rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-800"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Thêm mới
                </button>
              </>
            )}
          </div>
        </div>

        {/* Sync Progress */}
        {syncingDb && syncProgress && (
          <div className="border-b border-emerald-200 bg-emerald-50/70 px-4 py-2.5">
            <div className="mb-1 flex items-center justify-between text-xs font-semibold text-emerald-900">
              <span>{syncStage || `Đang nạp danh mục ${activeTab} vào Supabase...`}</span>
              <span>
                {Math.round((syncProgress.done / Math.max(1, syncProgress.total)) * 100)}%
              </span>
            </div>
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-emerald-200">
              <div
                className="h-full rounded-full bg-emerald-700 transition-all"
                style={{
                  width: `${Math.round((syncProgress.done / Math.max(1, syncProgress.total)) * 100)}%`,
                }}
              />
            </div>
          </div>
        )}

        {/* Load Error */}
        {loadError && (
          <div className="flex items-start gap-2.5 border-b border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-800">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
            <span>{loadError}</span>
          </div>
        )}

        {/* Grid Table matching screenshot columns + inline column filter row */}
        <div className="overflow-x-auto">
          <table className="w-full min-w-[920px] border-collapse text-left text-xs">
            <thead>
              {/* Row 1: Column Labels */}
              <tr className="border-b border-stone-200/80 bg-stone-50/80 text-[12px] font-semibold text-stone-700">
                <th className="w-10 px-2.5 py-2.5 text-center">
                  <input
                    type="checkbox"
                    checked={allPageSelected}
                    onChange={toggleSelectAllOnPage}
                    aria-label="Chọn tất cả trang này"
                    className="h-4 w-4 rounded border-stone-300 text-blue-600 focus:ring-blue-500"
                  />
                </th>
                <th className="w-28 border-l border-stone-200/80 px-2.5 py-2.5">Mã bệnh</th>
                <th className="min-w-[260px] border-l border-stone-200/80 px-2.5 py-2.5">
                  Tên bệnh
                </th>
                <th className="w-56 border-l border-stone-200/80 px-2.5 py-2.5">Nhóm bệnh</th>
                <th className="w-24 border-l border-stone-200/80 px-2.5 py-2.5">Mãn tính</th>
                <th className="w-56 border-l border-stone-200/80 px-2.5 py-2.5">Mô tả</th>
                <th className="w-28 border-l border-stone-200/80 px-2.5 py-2.5">Hiệu lực</th>
                <th className="w-44 border-l border-stone-200/80 px-2.5 py-2.5">
                  Chống chỉ định (bệnh chính)
                </th>
              </tr>

              {/* Row 2: Inline Filter Inputs */}
              <tr className="border-b border-stone-200 bg-stone-50/40">
                <th className="px-2.5 py-1.5" />
                <th className="px-2 py-1.5">{filterCell('icd_code')}</th>
                <th className="px-2 py-1.5">{filterCell('name_vi')}</th>
                <th className="px-2 py-1.5">{filterCell('disease_group')}</th>
                <th className="px-2 py-1.5">{filterCell('is_chronic')}</th>
                <th className="px-2 py-1.5">{filterCell('description')}</th>
                <th className="px-2 py-1.5">{filterCell('is_active')}</th>
                <th className="px-2 py-1.5">{filterCell('not_primary')}</th>
              </tr>
            </thead>

            <tbody className="divide-y divide-stone-100">
              {loading ? (
                <tr>
                  <td colSpan={8} className="px-4 py-12 text-center text-stone-500">
                    <div className="mx-auto h-6 w-6 animate-spin rounded-full border-2 border-blue-200 border-t-blue-600" />
                    <p className="mt-2.5 text-xs">
                      Đang nạp dữ liệu danh mục bệnh tật theo TT 06/2026/TT-BYT...
                    </p>
                  </td>
                </tr>
              ) : pageItems.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-4 py-12 text-center text-stone-500">
                    <BookOpen className="mx-auto h-7 w-7 text-stone-300" />
                    <p className="mt-2 text-xs font-medium">
                      Không tìm thấy mã bệnh nào khớp bộ lọc.
                    </p>
                  </td>
                </tr>
              ) : (
                pageItems.map((item) => {
                  const isChecked = selectedCodes.has(item.icd_code)
                  const isFocused = focusedCode === item.icd_code
                  return (
                    <tr
                      key={`${item.catalog_type}-${item.icd_code}`}
                      onClick={() => setFocusedCode(item.icd_code)}
                      onDoubleClick={() => openEditModal(item)}
                      className={`cursor-pointer transition ${
                        isChecked || isFocused
                          ? 'bg-sky-50/90'
                          : 'bg-white hover:bg-stone-50/90'
                      }`}
                    >
                      <td
                        className="px-2.5 py-2 text-center"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <input
                          type="checkbox"
                          checked={isChecked}
                          onChange={() => toggleSelectOne(item.icd_code)}
                          aria-label={`Chọn ${item.icd_code}`}
                          className="h-4 w-4 rounded border-stone-300 text-blue-600 focus:ring-blue-500"
                        />
                      </td>

                      <td className="px-2.5 py-2 font-mono text-[12px] font-medium text-stone-800">
                        {item.icd_code}
                        {item.dagger_asterisk === 'D'
                          ? '†'
                          : item.dagger_asterisk === 'A'
                            ? '*'
                            : ''}
                      </td>

                      <td
                        className="max-w-[320px] truncate px-2.5 py-2 text-[12px] text-stone-900"
                        title={
                          item.name_en && item.name_en !== item.name_vi
                            ? `${item.name_vi}\n(${item.name_en})`
                            : item.name_vi
                        }
                      >
                        {item.name_vi}
                      </td>

                      <td
                        className="max-w-[210px] truncate px-2.5 py-2 text-[12px] text-stone-700"
                        title={item.disease_group}
                      >
                        {item.disease_group}
                      </td>

                      <td className="px-2.5 py-2 text-center text-[12px] text-stone-700">
                        {item.is_chronic ? 'x' : ''}
                      </td>

                      <td
                        className="max-w-[230px] truncate px-2.5 py-2 text-[12px] text-stone-700"
                        title={item.description}
                      >
                        {item.description}
                      </td>

                      <td className="px-2.5 py-2 text-[12px] text-stone-800">
                        {item.is_active ? 'x' : ''}
                      </td>

                      <td className="px-2.5 py-2">
                        {item.not_primary_diagnosis ? (
                          <span className="inline-block rounded-xs border border-rose-600 bg-rose-50 px-2 py-0.5 text-[11px] font-semibold text-rose-700">
                            Có
                          </span>
                        ) : (
                          <span className="inline-block rounded-xs border border-stone-600 bg-white px-2 py-0.5 text-[11px] font-medium text-stone-800">
                            Không
                          </span>
                        )}
                      </td>
                    </tr>
                  )
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination Footer */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-stone-200 bg-stone-50/70 px-4 py-2.5 text-xs text-stone-600">
          <div className="flex flex-wrap items-center gap-3">
            <span>
              Hiển thị{' '}
              <strong>
                {filteredItems.length === 0
                  ? 0
                  : ((safePage - 1) * pageSize + 1).toLocaleString('vi-VN')}
              </strong>{' '}
              –{' '}
              <strong>
                {Math.min(safePage * pageSize, filteredItems.length).toLocaleString('vi-VN')}
              </strong>{' '}
              / <strong>{filteredItems.length.toLocaleString('vi-VN')}</strong> bản ghi
            </span>
            <span className="hidden text-stone-400 sm:inline">•</span>
            <span className="hidden text-[11px] text-stone-500 sm:inline">
              {isManager
                ? 'Nhấp đúp vào một dòng để xem hướng dẫn mã hóa hoặc chỉnh sửa'
                : 'Nhấp đúp vào một dòng để xem chi tiết & hướng dẫn mã hóa'}
            </span>
          </div>

          <div className="flex items-center gap-2">
            <select
              value={pageSize}
              onChange={(e) => setPageSize(Number(e.target.value))}
              className="rounded-lg border border-stone-200 bg-white px-2 py-1 text-xs outline-none focus:border-blue-500"
            >
              <option value={25}>25 / trang</option>
              <option value={50}>50 / trang</option>
              <option value={100}>100 / trang</option>
              <option value={200}>200 / trang</option>
            </select>

            <button
              type="button"
              disabled={safePage <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="inline-flex items-center gap-1 rounded-lg border border-stone-200 bg-white px-2.5 py-1 font-medium text-stone-700 hover:bg-stone-50 disabled:opacity-40"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
              Trước
            </button>
            <span className="font-mono font-semibold text-stone-800">
              {safePage} / {totalPages}
            </span>
            <button
              type="button"
              disabled={safePage >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="inline-flex items-center gap-1 rounded-lg border border-stone-200 bg-white px-2.5 py-1 font-medium text-stone-700 hover:bg-stone-50 disabled:opacity-40"
            >
              Sau
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </div>

      {/* Create / Edit / View Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={
          editingItem
            ? isManager
              ? `Chi tiết & Chỉnh sửa mã bệnh (${activeTab}): ${editingItem.icd_code}`
              : `Chi tiết mã bệnh (${activeTab}): ${editingItem.icd_code}`
            : `Thêm mới mã bệnh (${activeTab})`
        }
      >
        <form onSubmit={handleSave} className="space-y-3.5 text-sm">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-stone-700">
                Mã bệnh <span className="text-rose-500">*</span>
              </label>
              <input
                type="text"
                required
                disabled={Boolean(editingItem) || !isManager}
                value={form.icd_code}
                onChange={(e) => setForm({ ...form, icd_code: e.target.value.toUpperCase() })}
                placeholder={activeTab === 'ICD10' ? 'VD: M54.2' : 'VD: U62.392.5'}
                className="w-full rounded-xl border border-stone-200 px-3 py-2 font-mono text-sm uppercase outline-none focus:border-blue-500 disabled:bg-stone-100 disabled:text-stone-500"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-medium text-stone-700">
                Nhóm bệnh
              </label>
              <input
                type="text"
                disabled={!isManager}
                value={form.disease_group}
                onChange={(e) => setForm({ ...form, disease_group: e.target.value })}
                placeholder="VD: Bệnh truyền nhiễm đường ruột"
                className="w-full rounded-xl border border-stone-200 px-3 py-2 text-sm outline-none focus:border-blue-500 disabled:bg-stone-100 disabled:text-stone-600"
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-stone-700">
              Tên bệnh <span className="text-rose-500">*</span>
            </label>
            <input
              type="text"
              required
              disabled={!isManager || Boolean(editingItem && !editingItem.is_custom)}
              value={form.name_vi}
              onChange={(e) => setForm({ ...form, name_vi: e.target.value })}
              placeholder="VD: Đau vai gáy"
              className="w-full rounded-xl border border-stone-200 px-3 py-2 text-sm outline-none focus:border-blue-500 disabled:bg-stone-100 disabled:text-stone-600"
            />
            {editingItem?.name_en && editingItem.name_en !== editingItem.name_vi && (
              <p className="mt-1 text-[11px] italic text-stone-500">
                Tiếng Anh: {editingItem.name_en}
              </p>
            )}
          </div>

          {activeTab === 'ICDYHCT' && (
            <div>
              <label className="mb-1 block text-xs font-medium text-stone-700">
                Mã ICD-10 tương ứng (TT 06/2026/TT-BYT)
              </label>
              <input
                type="text"
                disabled={!isManager}
                value={form.group_code}
                onChange={(e) => setForm({ ...form, group_code: e.target.value.toUpperCase() })}
                placeholder="VD: M54.2, K64"
                className="w-full rounded-xl border border-stone-200 px-3 py-2 font-mono text-sm uppercase outline-none focus:border-blue-500 disabled:bg-stone-100 disabled:text-stone-600"
              />
            </div>
          )}

          <div>
            <label className="mb-1 block text-xs font-medium text-stone-700">Mô tả</label>
            <input
              type="text"
              disabled={!isManager}
              value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
              placeholder="TT 06/2026/TT-BYT ngày 02/04/2026"
              className="w-full rounded-xl border border-stone-200 px-3 py-2 text-sm outline-none focus:border-blue-500 disabled:bg-stone-100 disabled:text-stone-600"
            />
          </div>

          <div className="grid grid-cols-2 gap-3 rounded-xl border border-stone-200 bg-stone-50/70 p-3 sm:grid-cols-4">
            <label className="inline-flex items-center gap-2 text-xs font-medium text-stone-700">
              <input
                type="checkbox"
                disabled={!isManager}
                checked={form.is_chronic}
                onChange={(e) => setForm({ ...form, is_chronic: e.target.checked })}
                className="h-4 w-4 rounded border-stone-300 text-blue-600 focus:ring-blue-500 disabled:opacity-60"
              />
              <span>Mãn tính</span>
            </label>

            <label className="inline-flex items-center gap-2 text-xs font-medium text-stone-700">
              <input
                type="checkbox"
                disabled={!isManager}
                checked={form.is_active}
                onChange={(e) => setForm({ ...form, is_active: e.target.checked })}
                className="h-4 w-4 rounded border-stone-300 text-blue-600 focus:ring-blue-500 disabled:opacity-60"
              />
              <span>Hiệu lực</span>
            </label>

            <label className="inline-flex items-center gap-2 text-xs font-medium text-stone-700">
              <input
                type="checkbox"
                disabled={!isManager}
                checked={form.not_primary_diagnosis}
                onChange={(e) =>
                  setForm({ ...form, not_primary_diagnosis: e.target.checked })
                }
                className="h-4 w-4 rounded border-stone-300 text-rose-600 focus:ring-rose-500 disabled:opacity-60"
              />
              <span>CCĐ bệnh chính</span>
            </label>

            <label className="inline-flex items-center gap-2 text-xs font-medium text-stone-700">
              <input
                type="checkbox"
                disabled={!isManager}
                checked={form.is_favorite}
                onChange={(e) => setForm({ ...form, is_favorite: e.target.checked })}
                className="h-4 w-4 rounded border-stone-300 text-amber-500 focus:ring-amber-500 disabled:opacity-60"
              />
              <span>Hay dùng ★</span>
            </label>
          </div>

          {editingItem?.coding_guidance && (
            <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-3 text-xs text-amber-950">
              <p className="font-semibold">
                Hướng dẫn mã hóa (
                {activeTab === 'ICD10'
                  ? 'TT 06/2026/TT-BYT'
                  : 'QĐ 7603 / QĐ 1978 / QĐ 2552 / QĐ 2738'}
                ):
              </p>
              <p className="mt-1 whitespace-pre-line leading-relaxed">
                {editingItem.coding_guidance}
              </p>
            </div>
          )}

          <div className="flex justify-end gap-2 border-t border-stone-200 pt-3">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="rounded-xl border border-stone-200 px-4 py-2 text-xs font-medium text-stone-700 hover:bg-stone-50"
            >
              Đóng
            </button>
            {isManager && (
              <button
                type="submit"
                disabled={saving}
                className="rounded-xl bg-blue-600 px-5 py-2 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-60"
              >
                {saving ? 'Đang lưu...' : 'Lưu thay đổi'}
              </button>
            )}
          </div>
        </form>
      </Modal>
    </div>
  )
}
