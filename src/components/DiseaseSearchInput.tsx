import { useEffect, useMemo, useRef, useState } from 'react'
import { Search, Star, X } from 'lucide-react'
import { supabase } from '../lib/supabase'
import {
  loadIcd10Catalog,
  mergeCatalogWithDbDiseases,
  searchCatalogDiseases,
} from '../lib/icd10Catalog'
import type { CatalogDiseaseItem } from '../lib/icd10Catalog'

interface DiseaseSearchInputProps {
  value: string
  onChange: (nextValue: string) => void
  disabled?: boolean
  placeholder?: string
}

export function DiseaseSearchInput({
  value,
  onChange,
  disabled = false,
  placeholder = 'Nhập mã ICD-10 (VD: M54.2) hoặc tên bệnh (TT 06/2026/TT-BYT)...',
}: DiseaseSearchInputProps) {
  const [open, setOpen] = useState(false)
  const [catalogItems, setCatalogItems] = useState<CatalogDiseaseItem[]>([])
  const [loadingCatalog, setLoadingCatalog] = useState(false)
  const [loaded, setLoaded] = useState(false)
  const containerRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false)
      }
    }
    document.addEventListener('mousedown', handleClickOutside)
    return () => document.removeEventListener('mousedown', handleClickOutside)
  }, [])

  const ensureLoaded = async () => {
    if (loaded || loadingCatalog) return
    setLoadingCatalog(true)
    try {
      const [bundle, dbRes] = await Promise.all([
        loadIcd10Catalog(),
        supabase.from('diseases').select('*').limit(5000),
      ])
      const merged = mergeCatalogWithDbDiseases(bundle, dbRes.data ?? [])
      setCatalogItems(merged)
      setLoaded(true)
    } catch {
      // Fall back to manual free-text input silently
    } finally {
      setLoadingCatalog(false)
    }
  }

  // Extract the segment after the last ";" so doctors can add multiple diagnoses cleanly
  const activeQuery = useMemo(() => {
    const parts = value.split(';')
    return (parts[parts.length - 1] ?? '').trim()
  }, [value])

  const suggestions = useMemo(() => {
    if (!loaded || catalogItems.length === 0) return []
    return searchCatalogDiseases(catalogItems, activeQuery, {
      limit: 25,
      activeOnly: true,
      preferLeaf: true,
    })
  }, [catalogItems, loaded, activeQuery])

  const handleSelect = (item: CatalogDiseaseItem) => {
    const formatted = `${item.icd_code} - ${item.name_vi}`
    const parts = value.split(';')
    if (parts.length > 1) {
      parts[parts.length - 1] = ` ${formatted}`
      onChange(parts.join(';').trim())
    } else {
      onChange(formatted)
    }
    setOpen(false)
  }

  return (
    <div ref={containerRef} className="relative">
      <div className="relative">
        <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-stone-400" />
        <input
          type="text"
          disabled={disabled}
          value={value}
          onFocus={() => {
            if (!disabled) {
              setOpen(true)
              void ensureLoaded()
            }
          }}
          onChange={(e) => {
            onChange(e.target.value)
            if (!open) {
              setOpen(true)
              void ensureLoaded()
            }
          }}
          placeholder={placeholder}
          className="w-full rounded-xl border border-stone-200 py-2 pr-8 pl-8.5 text-sm outline-none focus:border-emerald-600 disabled:bg-stone-50 disabled:text-stone-600"
        />
        {value && !disabled && (
          <button
            type="button"
            onClick={() => onChange('')}
            aria-label="Xóa chẩn đoán"
            className="absolute top-1/2 right-2.5 -translate-y-1/2 rounded p-0.5 text-stone-400 hover:bg-stone-100 hover:text-stone-600"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        )}
      </div>

      {open && !disabled && (
        <div className="absolute z-40 mt-1 max-h-72 w-full overflow-y-auto rounded-xl border border-stone-200 bg-white shadow-lg">
          <div className="sticky top-0 flex items-center justify-between border-b border-stone-100 bg-stone-50/95 px-3 py-1.5 text-[11px] text-stone-500">
            <span>
              {activeQuery
                ? `Kết quả ICD-10 (TT 06/2026) cho "${activeQuery}"`
                : 'Gợi ý bệnh hay dùng (ICD-10 TT 06/2026/TT-BYT)'}
            </span>
            <span className="text-[10px] text-stone-400">Dùng dấu &quot;;&quot; để thêm bệnh kèm</span>
          </div>

          {loadingCatalog ? (
            <div className="px-3 py-4 text-center text-xs text-stone-500">
              Đang nạp danh mục ICD-10 TT 06/2026/TT-BYT...
            </div>
          ) : suggestions.length === 0 ? (
            <div className="px-3 py-4 text-center text-xs text-stone-500">
              Không tìm thấy mã ICD-10 phù hợp — bạn vẫn có thể nhập tự do.
            </div>
          ) : (
            <ul className="divide-y divide-stone-100">
              {suggestions.map((item) => (
                <li key={item.icd_code}>
                  <button
                    type="button"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => handleSelect(item)}
                    className="flex w-full items-start gap-2.5 px-3 py-2 text-left transition hover:bg-emerald-50/70"
                  >
                    <span className="mt-0.5 shrink-0 rounded-md bg-emerald-50 px-1.5 py-0.5 font-mono text-xs font-bold text-emerald-900 ring-1 ring-emerald-200/80">
                      {item.icd_code}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <p className="truncate text-xs font-semibold text-stone-900">
                          {item.name_vi}
                        </p>
                        {item.is_favorite && (
                          <Star className="h-3 w-3 shrink-0 fill-amber-400 text-amber-500" />
                        )}
                      </div>
                      <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-stone-500">
                        {item.yhct_name && (
                          <span className="font-medium text-amber-800">
                            YHCT: {item.yhct_name}
                          </span>
                        )}
                        {item.not_primary_diagnosis && (
                          <span className="rounded bg-amber-100 px-1.5 text-[10px] font-medium text-amber-800">
                            Không làm bệnh chính
                          </span>
                        )}
                        {item.sex_restriction === 'F' && (
                          <span className="rounded bg-pink-50 px-1.5 text-[10px] font-medium text-pink-700">
                            Chỉ Nữ
                          </span>
                        )}
                        {item.sex_restriction === 'M' && (
                          <span className="rounded bg-sky-50 px-1.5 text-[10px] font-medium text-sky-700">
                            Chỉ Nam
                          </span>
                        )}
                      </div>
                    </div>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  )
}
