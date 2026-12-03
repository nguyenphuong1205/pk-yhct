import { useEffect, useMemo, useRef, useState } from 'react'
import { Check, ChevronDown, Search, X } from 'lucide-react'
import { formatCurrency } from '../lib/format'
import type { Herb } from '../types/database'

interface MedicineSearchSelectProps {
  items: Herb[]
  value: string
  onChange: (item: Herb | null) => void
  placeholder?: string
  emptyMessage?: string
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

export function MedicineSearchSelect({
  items,
  value,
  onChange,
  placeholder = 'Tìm và chọn thuốc trong kho...',
  emptyMessage = 'Kho thuốc chưa có dữ liệu. Vui lòng thêm trong mục Kho thuốc.',
  required = false,
}: MedicineSearchSelectProps) {
  const containerRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')

  const selectedItem = useMemo(
    () => items.find((i) => String(i.id) === value) ?? null,
    [items, value]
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

  const filteredItems = useMemo(() => {
    const trimmed = query.trim()
    if (!trimmed) return items
    const normQuery = normalizeVietnamese(trimmed)
    return items.filter((item) => {
      const matchName = normalizeVietnamese(item.name).includes(normQuery)
      const matchCat = normalizeVietnamese(item.category).includes(normQuery)
      const matchForm = item.dosage_form
        ? normalizeVietnamese(item.dosage_form).includes(normQuery)
        : false
      return matchName || matchCat || matchForm
    })
  }, [items, query])

  const handleSelect = (item: Herb) => {
    onChange(item)
    setQuery('')
    setOpen(false)
  }

  const handleClear = () => {
    onChange(null)
    setQuery('')
    setOpen(true)
    inputRef.current?.focus()
  }

  const displayText = selectedItem
    ? `${selectedItem.name} (tồn ${selectedItem.stock_quantity} ${selectedItem.unit})`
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
            } else if (e.key === 'Enter' && open && filteredItems.length > 0) {
              e.preventDefault()
              handleSelect(filteredItems[0])
            }
          }}
          placeholder={selectedItem ? displayText : placeholder}
          className="w-full rounded-lg border border-stone-200 bg-white py-1.5 pl-8 pr-14 text-sm text-stone-900 outline-none transition placeholder:text-stone-400 focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15"
        />
        <div className="absolute right-1.5 flex items-center gap-0.5">
          {(value || query) && (
            <button
              type="button"
              onClick={handleClear}
              aria-label="Xóa thuốc đã chọn"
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
            aria-label="Mở danh sách thuốc"
            className="rounded p-1 text-stone-400 hover:bg-stone-100 hover:text-stone-600"
          >
            <ChevronDown className={`h-3.5 w-3.5 transition ${open ? 'rotate-180' : ''}`} />
          </button>
        </div>
      </div>

      {open && (
        <div className="absolute z-40 mt-1 w-full min-w-[260px] overflow-hidden rounded-xl border border-stone-200 bg-white shadow-lg">
          {filteredItems.length === 0 ? (
            <div className="px-3.5 py-4 text-center text-xs text-stone-500">
              {items.length === 0
                ? emptyMessage
                : `Không tìm thấy thuốc khớp với "${query}" trong kho.`}
            </div>
          ) : (
            <ul className="max-h-56 divide-y divide-stone-100 overflow-y-auto py-1">
              {filteredItems.map((item) => {
                const isSelected = String(item.id) === value
                return (
                  <li key={item.id}>
                    <button
                      type="button"
                      onClick={() => handleSelect(item)}
                      className={`flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-sm transition ${
                        isSelected
                          ? 'bg-emerald-50/90 text-emerald-950'
                          : 'text-stone-800 hover:bg-stone-50'
                      }`}
                    >
                      <div className="min-w-0">
                        <p className="truncate font-semibold">{item.name}</p>
                        <p className="truncate text-xs text-stone-500">
                          {item.category}
                          {item.dosage_form ? ` • ${item.dosage_form}` : ''} • Tồn:{' '}
                          <strong className="text-stone-700">
                            {item.stock_quantity} {item.unit}
                          </strong>{' '}
                          • {formatCurrency(item.unit_price)}/{item.unit}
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
