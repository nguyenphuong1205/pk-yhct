import { useEffect, useMemo, useRef, useState } from 'react'
import { Check, ChevronDown, Phone, Search, UserPlus, X } from 'lucide-react'
import type { Patient } from '../types/database'

interface PatientSearchSelectProps {
  patients: Patient[]
  value: string
  onChange: (patientId: string) => void
  placeholder?: string
  required?: boolean
  onCreateNew?: (initialQuery: string) => void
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

function normalizePhone(str: string): string {
  return str.replace(/[\s.-]+/g, '')
}

export function PatientSearchSelect({
  patients,
  value,
  onChange,
  placeholder = 'Tìm theo tên, số điện thoại hoặc mã BN...',
  required = false,
  onCreateNew,
}: PatientSearchSelectProps) {
  const containerRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')

  const selectedPatient = useMemo(
    () => patients.find((p) => String(p.id) === value) ?? null,
    [patients, value]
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

  const filteredPatients = useMemo(() => {
    const trimmed = query.trim()
    if (!trimmed) return patients

    const normQuery = normalizeVietnamese(trimmed)
    const digitsQuery = normalizePhone(trimmed)

    return patients.filter((p) => {
      const matchName = normalizeVietnamese(p.full_name).includes(normQuery)
      const matchCode = normalizeVietnamese(p.patient_code).includes(normQuery)
      const matchPhone =
        digitsQuery.length > 0 && normalizePhone(p.phone ?? '').includes(digitsQuery)
      const matchCccd =
        digitsQuery.length > 0 && normalizePhone(p.cccd ?? '').includes(digitsQuery)
      return matchName || matchCode || matchPhone || matchCccd
    })
  }, [patients, query])

  const handleSelect = (patient: Patient) => {
    onChange(String(patient.id))
    setQuery('')
    setOpen(false)
  }

  const handleClear = () => {
    onChange('')
    setQuery('')
    setOpen(true)
    inputRef.current?.focus()
  }

  const displayText = selectedPatient
    ? `${selectedPatient.patient_code} — ${selectedPatient.full_name}${
        selectedPatient.phone ? ` (${selectedPatient.phone})` : ''
      }`
    : ''

  return (
    <div ref={containerRef} className="relative">
      {/* Hidden input to keep native form validation */}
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
        <Search className="pointer-events-none absolute left-3.5 h-4 w-4 text-stone-400" />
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
            } else if (e.key === 'Enter' && open && filteredPatients.length > 0) {
              e.preventDefault()
              handleSelect(filteredPatients[0])
            }
          }}
          placeholder={selectedPatient ? displayText : placeholder}
          className="w-full rounded-xl border border-stone-200 bg-white py-2 pl-10 pr-16 text-sm text-stone-900 outline-none transition placeholder:text-stone-400 focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15"
        />
        <div className="absolute right-2 flex items-center gap-0.5">
          {(value || query) && (
            <button
              type="button"
              onClick={handleClear}
              aria-label="Xóa lựa chọn bệnh nhân"
              className="rounded-lg p-1 text-stone-400 hover:bg-stone-100 hover:text-stone-600"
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
            aria-label="Mở danh sách bệnh nhân"
            className="rounded-lg p-1 text-stone-400 hover:bg-stone-100 hover:text-stone-600"
          >
            <ChevronDown className={`h-4 w-4 transition ${open ? 'rotate-180' : ''}`} />
          </button>
        </div>
      </div>

      {open && (
        <div className="absolute z-40 mt-1.5 w-full overflow-hidden rounded-xl border border-stone-200 bg-white shadow-lg">
          {filteredPatients.length === 0 ? (
            <div className="space-y-2.5 px-4 py-5 text-center">
              <p className="text-xs text-stone-500">
                {patients.length === 0
                  ? 'Chưa có bệnh nhân nào trong danh sách.'
                  : `Không tìm thấy bệnh nhân khớp với "${query}".`}
              </p>
              {onCreateNew && (
                <button
                  type="button"
                  onClick={() => {
                    const currentQuery = query.trim()
                    setOpen(false)
                    setQuery('')
                    onCreateNew(currentQuery)
                  }}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-700 px-3.5 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-emerald-800"
                >
                  <UserPlus className="h-3.5 w-3.5" />
                  Tạo Bệnh Nhân mới
                </button>
              )}
            </div>
          ) : (
            <>
              <ul className="max-h-56 divide-y divide-stone-100 overflow-y-auto py-1">
                {filteredPatients.map((p) => {
                  const isSelected = String(p.id) === value
                  return (
                    <li key={p.id}>
                      <button
                        type="button"
                        onClick={() => handleSelect(p)}
                        className={`flex w-full items-center justify-between gap-3 px-3.5 py-2.5 text-left text-sm transition ${
                          isSelected
                            ? 'bg-emerald-50/90 text-emerald-950'
                            : 'text-stone-800 hover:bg-stone-50'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-mono text-xs font-semibold text-emerald-800">
                              {p.patient_code}
                            </span>
                            <span className="truncate font-semibold">{p.full_name}</span>
                          </div>
                          <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-stone-500">
                            {p.phone && (
                              <span className="inline-flex items-center gap-1">
                                <Phone className="h-3 w-3 text-stone-400" />
                                {p.phone}
                              </span>
                            )}
                            <span>{p.gender}</span>
                          </div>
                        </div>
                        {isSelected && <Check className="h-4 w-4 shrink-0 text-emerald-700" />}
                      </button>
                    </li>
                  )
                })}
              </ul>
              {onCreateNew && (
                <div className="border-t border-stone-100 bg-stone-50/80 px-3 py-2">
                  <button
                    type="button"
                    onClick={() => {
                      const currentQuery = query.trim()
                      setOpen(false)
                      setQuery('')
                      onCreateNew(currentQuery)
                    }}
                    className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-emerald-200 bg-white px-3 py-1.5 text-xs font-semibold text-emerald-800 transition hover:bg-emerald-50"
                  >
                    <UserPlus className="h-3.5 w-3.5" />
                    Tạo Bệnh Nhân mới
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      )}
    </div>
  )
}
