import { useEffect, useMemo, useRef, useState } from 'react'
import { Check, ChevronDown, MapPin, Search, X } from 'lucide-react'
import { compareVi } from '../lib/format'

export interface ProvinceEntry {
  code: number
  name: string
  wards: string[]
}

let cachedProvinces: ProvinceEntry[] | null = null
let pendingFetch: Promise<ProvinceEntry[]> | null = null

export async function loadVietnamAddresses(): Promise<ProvinceEntry[]> {
  if (cachedProvinces) return cachedProvinces
  if (!pendingFetch) {
    pendingFetch = fetch('/vn-addresses-v2.json')
      .then((res) => {
        if (!res.ok) throw new Error('Không thể tải danh mục Tỉnh/TP và Phường/Xã.')
        return res.json() as Promise<ProvinceEntry[]>
      })
      .then((list) => {
        const sorted = [...list]
          .map((p) => ({
            ...p,
            wards: [...(p.wards ?? [])].sort((a, b) => compareVi(a, b)),
          }))
          .sort((a, b) => compareVi(a.name, b.name))
        cachedProvinces = sorted
        return sorted
      })
      .catch(() => {
        pendingFetch = null
        return []
      })
  }
  return pendingFetch
}

function normalizeVi(str: string): string {
  return str
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .trim()
}

function stripProvincePrefix(name: string): string {
  return normalizeVi(name)
    .replace(/^(thanh pho|tp\.?|tinh)\s+/i, '')
    .trim()
}

function stripWardPrefix(name: string): string {
  return normalizeVi(name)
    .replace(/^(phuong|xa|dac khu|thi tran|p\.?|x\.?)\s+/i, '')
    .trim()
}

function parseAddress(
  rawAddress: string,
  provinces: ProvinceEntry[]
): { street: string; ward: string; province: string } {
  const trimmed = (rawAddress ?? '').trim()
  if (!trimmed || provinces.length === 0) {
    return { street: trimmed, ward: '', province: '' }
  }

  const parts = trimmed
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)

  if (parts.length < 2) {
    return { street: trimmed, ward: '', province: '' }
  }

  const lastNorm = stripProvincePrefix(parts[parts.length - 1])
  const matchedProvince = provinces.find(
    (p) =>
      normalizeVi(p.name) === normalizeVi(parts[parts.length - 1]) ||
      stripProvincePrefix(p.name) === lastNorm ||
      (lastNorm === 'hcm' && stripProvincePrefix(p.name) === 'ho chi minh') ||
      (lastNorm === 'tp hcm' && stripProvincePrefix(p.name) === 'ho chi minh')
  )

  if (!matchedProvince) {
    return { street: trimmed, ward: '', province: '' }
  }

  const remaining = parts.slice(0, -1)
  if (remaining.length === 0) {
    return { street: '', ward: '', province: matchedProvince.name }
  }

  const wardCandidate = remaining[remaining.length - 1]
  const wardNorm = normalizeVi(wardCandidate)
  const wardShort = stripWardPrefix(wardCandidate)

  const matchedWard = matchedProvince.wards.find(
    (w) => normalizeVi(w) === wardNorm || stripWardPrefix(w) === wardShort
  )

  if (matchedWard) {
    return {
      street: remaining.slice(0, -1).join(', '),
      ward: matchedWard,
      province: matchedProvince.name,
    }
  }

  return {
    street: remaining.join(', '),
    ward: '',
    province: matchedProvince.name,
  }
}

function composeAddress(street: string, ward: string, province: string): string {
  return [street.trim(), ward.trim(), province.trim()].filter(Boolean).join(', ')
}

interface SearchableComboProps {
  label: string
  options: string[]
  value: string
  onChange: (next: string) => void
  placeholder: string
  disabled?: boolean
  loading?: boolean
}

export function SearchableCombo({
  label,
  options,
  value,
  onChange,
  placeholder,
  disabled = false,
  loading = false,
}: SearchableComboProps) {
  const containerRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')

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
    const q = normalizeVi(query)
    if (!q) return options
    return options.filter((opt) => {
      const norm = normalizeVi(opt)
      if (norm.includes(q)) return true
      if (q === 'hcm' && norm.includes('ho chi minh')) return true
      if (q === 'hn' && norm.includes('ha noi')) return true
      if (q === 'dn' && norm.includes('da nang')) return true
      return false
    })
  }, [options, query])

  return (
    <div ref={containerRef} className="relative">
      <label className="mb-1 block text-xs font-medium text-stone-700">{label}</label>
      <div
        onClick={() => {
          if (disabled) return
          setOpen(true)
          window.setTimeout(() => inputRef.current?.focus(), 0)
        }}
        className={`flex items-center rounded-xl border px-3 py-2 text-sm transition ${
          disabled
            ? 'cursor-not-allowed border-stone-200 bg-stone-100 text-stone-400'
            : open
              ? 'border-emerald-600 bg-white ring-2 ring-emerald-600/15'
              : 'cursor-text border-stone-200 bg-white hover:border-stone-300'
        }`}
      >
        <Search className="mr-2 h-3.5 w-3.5 shrink-0 text-stone-400" />
        <input
          ref={inputRef}
          type="text"
          disabled={disabled}
          value={open ? query : value}
          onFocus={() => {
            if (!disabled) setOpen(true)
          }}
          onChange={(e) => {
            setQuery(e.target.value)
            if (!open) setOpen(true)
          }}
          placeholder={loading ? 'Đang tải...' : value || placeholder}
          className="w-full min-w-0 bg-transparent text-sm text-stone-900 outline-none placeholder:text-stone-400 disabled:cursor-not-allowed"
        />
        {value && !disabled ? (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation()
              onChange('')
              setQuery('')
              setOpen(false)
            }}
            aria-label={`Xóa ${label}`}
            className="ml-1 rounded p-0.5 text-stone-400 hover:bg-stone-100 hover:text-stone-600"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        ) : (
          <ChevronDown className="ml-1 h-4 w-4 shrink-0 text-stone-400" />
        )}
      </div>

      {open && !disabled && (
        <div className="absolute left-0 right-0 z-40 mt-1 max-h-56 overflow-y-auto rounded-xl border border-stone-200 bg-white p-1 shadow-lg">
          {filtered.length === 0 ? (
            <p className="px-3 py-2.5 text-center text-xs text-stone-500">
              Không tìm thấy kết quả phù hợp.
            </p>
          ) : (
            filtered.map((opt) => {
              const selected = opt === value
              return (
                <button
                  key={opt}
                  type="button"
                  onClick={() => {
                    onChange(opt)
                    setQuery('')
                    setOpen(false)
                  }}
                  className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-xs transition ${
                    selected
                      ? 'bg-emerald-50 font-semibold text-emerald-900'
                      : 'text-stone-700 hover:bg-stone-100'
                  }`}
                >
                  <span className="truncate">{opt}</span>
                  {selected && <Check className="h-3.5 w-3.5 shrink-0 text-emerald-700" />}
                </button>
              )
            })
          )}
        </div>
      )}
    </div>
  )
}

interface VietnamAddressInputProps {
  value: string
  onChange: (fullAddress: string) => void
  label?: string
}

export function VietnamAddressInput({
  value,
  onChange,
  label = 'Địa chỉ',
}: VietnamAddressInputProps) {
  const [provinces, setProvinces] = useState<ProvinceEntry[]>(cachedProvinces ?? [])
  const [loading, setLoading] = useState(!cachedProvinces)
  const [street, setStreet] = useState('')
  const [province, setProvince] = useState('')
  const [ward, setWard] = useState('')

  const lastEmittedRef = useRef<string | null>(null)

  useEffect(() => {
    let active = true
    if (cachedProvinces) {
      setProvinces(cachedProvinces)
      setLoading(false)
      return
    }
    void loadVietnamAddresses().then((list) => {
      if (!active) return
      setProvinces(list)
      setLoading(false)
    })
    return () => {
      active = false
    }
  }, [])

  // Sync external `value` (e.g. when opening Edit modal or resetting Create form)
  useEffect(() => {
    if (value === lastEmittedRef.current) return
    const parsed = parseAddress(value, provinces)
    setStreet(parsed.street)
    setProvince(parsed.province)
    setWard(parsed.ward)
  }, [value, provinces])

  const provinceNames = useMemo(() => provinces.map((p) => p.name), [provinces])

  const wardOptions = useMemo(() => {
    if (!province) return []
    return provinces.find((p) => p.name === province)?.wards ?? []
  }, [provinces, province])

  const emitChange = (nextStreet: string, nextWard: string, nextProvince: string) => {
    const composed = composeAddress(nextStreet, nextWard, nextProvince)
    lastEmittedRef.current = composed
    onChange(composed)
  }

  const handleProvinceChange = (nextProvince: string) => {
    setProvince(nextProvince)
    setWard('')
    emitChange(street, '', nextProvince)
  }

  const handleWardChange = (nextWard: string) => {
    setWard(nextWard)
    emitChange(street, nextWard, province)
  }

  const handleStreetChange = (nextStreet: string) => {
    setStreet(nextStreet)
    emitChange(nextStreet, ward, province)
  }

  return (
    <div className="space-y-2.5 rounded-xl border border-stone-200/80 bg-stone-50/50 p-3.5">
      <div className="flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 text-sm font-medium text-stone-700">
          <MapPin className="h-4 w-4 text-emerald-700" />
          {label}
        </span>
        {value && (
          <span className="truncate text-[11px] text-stone-500" title={value}>
            {value}
          </span>
        )}
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <SearchableCombo
          label="Tỉnh / Thành phố"
          options={provinceNames}
          value={province}
          onChange={handleProvinceChange}
          placeholder="Chọn Tỉnh / Thành phố..."
          loading={loading}
        />
        <SearchableCombo
          label="Phường / Xã"
          options={wardOptions}
          value={ward}
          onChange={handleWardChange}
          placeholder={province ? 'Chọn Phường / Xã...' : 'Chọn Tỉnh/TP trước'}
          disabled={!province}
        />
      </div>

      <div>
        <label className="mb-1 block text-xs font-medium text-stone-700">
          Số nhà, tên đường / ấp
        </label>
        <input
          type="text"
          value={street}
          onChange={(e) => handleStreetChange(e.target.value)}
          placeholder="VD: 123 Nguyễn Trãi / Ấp 2"
          className="w-full rounded-xl border border-stone-200 bg-white px-3.5 py-2 text-sm outline-none focus:border-emerald-600"
        />
      </div>
    </div>
  )
}
