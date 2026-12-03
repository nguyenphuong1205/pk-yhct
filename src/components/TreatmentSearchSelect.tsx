import { useEffect, useMemo, useRef, useState } from 'react'
import { Check, ChevronDown, Search, X } from 'lucide-react'
import { formatCurrency } from '../lib/format'
import type { Treatment } from '../types/database'

interface TreatmentSearchSelectProps {
  treatments: Treatment[]
  value: string
  onChange: (treatment: Treatment | null) => void
  placeholder?: string
  required?: boolean
}

function normalizeVietnamese(str: string): string {
  return str
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .trim()
}

export function TreatmentSearchSelect({
  treatments,
  value,
  onChange,
  placeholder = 'Tìm theo tên thủ thuật hoặc mã dịch vụ...',
  required = false,
}: TreatmentSearchSelectProps) {
  const containerRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')

  const selectedTreatment = useMemo(
    () => treatments.find((t) => String(t.id) === value) ?? null,
    [treatments, value]
  )

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false)
        setQuery('')
      }
    }
    document.addEventListener('mousedown', handleOutside)
    return () => document.removeEventListener('mousedown', handleOutside)
  }, [])

  const filtered = useMemo(() => {
    const trimmed = query.trim()
    if (!trimmed) return treatments
    const normQuery = normalizeVietnamese(trimmed)
    return treatments.filter((t) => {
      const matchName = normalizeVietnamese(t.name).includes(normQuery)
      const matchCode = t.service_code ? normalizeVietnamese(t.service_code).includes(normQuery) : false
      const matchCat = normalizeVietnamese(t.category || '').includes(normQuery)
      return matchName || matchCode || matchCat
    })
  }, [treatments, query])

  const handleSelect = (treatment: Treatment) => {
    onChange(treatment)
    setQuery('')
    setOpen(false)
  }

  const handleClear = () => {
    onChange(null)
    setQuery('')
    setOpen(true)
    inputRef.current?.focus()
  }

  const displayText = selectedTreatment
    ? `${selectedTreatment.service_code ? `${selectedTreatment.service_code} — ` : ''}${selectedTreatment.name}`
    : ''

  return (
    <div ref={containerRef} className="relative">
      {required && (
        <input
          type="text"
          tabIndex={-1}
          required
          value={value}
          onChange={() => {}}
          className="pointer-events-none absolute inset-0 h-full w-full opacity-0"
          aria-hidden="true"
        />
      )}

      <div className="relative flex items-center">
        <Search className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-stone-400" />
        <input
          ref={inputRef}
          type="text"
          value={open ? query : displayText}
          onFocus={() => setOpen(true)}
          onChange={(e) => {
            setQuery(e.target.value)
            if (!open) setOpen(true)
          }}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              setOpen(false)
              setQuery('')
            } else if (e.key === 'Enter' && open && filtered.length > 0) {
              e.preventDefault()
              handleSelect(filtered[0])
            }
          }}
          placeholder={selectedTreatment ? displayText : placeholder}
          className="w-full rounded-lg border border-stone-200 bg-white py-1.5 pl-8 pr-14 text-sm text-stone-900 outline-none transition placeholder:text-stone-400 focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15"
        />
        <div className="absolute right-1.5 flex items-center gap-0.5">
          {(value || query) && (
            <button
              type="button"
              onClick={handleClear}
              aria-label="Xóa thủ thuật đã chọn"
              className="rounded p-1 text-stone-400 hover:bg-stone-100 hover:text-stone-600"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              setOpen((prev) => !prev)
              if (!open) inputRef.current?.focus()
            }}
            aria-label="Mở danh sách thủ thuật"
            className="rounded p-1 text-stone-400 hover:bg-stone-100 hover:text-stone-600"
          >
            <ChevronDown className={`h-3.5 w-3.5 transition ${open ? 'rotate-180' : ''}`} />
          </button>
        </div>
      </div>

      {open && (
        <div className="absolute z-40 mt-1 w-full min-w-[260px] overflow-hidden rounded-xl border border-stone-200 bg-white shadow-lg">
          {filtered.length === 0 ? (
            <div className="px-3.5 py-4 text-center text-xs text-stone-500">
              {treatments.length === 0
                ? 'Danh mục Thủ thuật YHCT đang trống. Vui lòng thêm trong mục Thủ thuật YHCT.'
                : `Không tìm thấy thủ thuật khớp với "${query}".`}
            </div>
          ) : (
            <ul className="max-h-56 divide-y divide-stone-100 overflow-y-auto py-1">
              {filtered.map((t) => {
                const isSelected = String(t.id) === value
                return (
                  <li key={t.id}>
                    <button
                      type="button"
                      onClick={() => handleSelect(t)}
                      className={`flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-sm transition ${
                        isSelected
                          ? 'bg-emerald-50/90 text-emerald-950'
                          : 'text-stone-800 hover:bg-stone-50'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          {t.service_code && (
                            <span className="rounded bg-sky-50 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-sky-800">
                              {t.service_code}
                            </span>
                          )}
                          <span className="truncate font-semibold">{t.name}</span>
                        </div>
                        <p className="text-xs text-stone-500">
                          {t.category || 'Khác'} •{' '}
                          <strong className="text-emerald-800">{formatCurrency(t.price)}</strong>
                        </p>
                      </div>
                      {isSelected && <Check className="h-4 w-4 shrink-0 text-emerald-700" />}
                    </button>
                  </li>
                )
              })}
            </ul>
          )}
        </div>
      )}
    </div>
  )
}
