import { useEffect, useMemo, useState } from 'react'
import {
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
} from 'lucide-react'

export const DEFAULT_PAGE_SIZE = 20

export function usePagination<T>(
  items: T[],
  pageSize = DEFAULT_PAGE_SIZE,
  resetKey?: string | number
) {
  const [page, setPage] = useState(1)

  useEffect(() => {
    setPage(1)
  }, [resetKey, pageSize])

  const totalItems = items.length
  const totalPages = Math.max(1, Math.ceil(totalItems / pageSize))
  const safePage = Math.min(page, totalPages)
  const startIndex = (safePage - 1) * pageSize

  const pageItems = useMemo(
    () => items.slice(startIndex, startIndex + pageSize),
    [items, startIndex, pageSize]
  )

  return {
    page: safePage,
    setPage,
    totalPages,
    totalItems,
    pageSize,
    startIndex,
    pageItems,
  }
}

interface PaginationBarProps {
  page: number
  totalPages: number
  totalItems: number
  pageSize?: number
  onPageChange: (page: number) => void
  itemLabel?: string
  compact?: boolean
  className?: string
}

export function PaginationBar({
  page,
  totalPages,
  totalItems,
  pageSize = DEFAULT_PAGE_SIZE,
  onPageChange,
  compact = false,
  className = '',
}: PaginationBarProps) {
  const pageNumbers = useMemo(() => {
    const maxButtons = compact ? 3 : 5
    let start = Math.max(1, page - Math.floor(maxButtons / 2))
    const end = Math.min(totalPages, start + maxButtons - 1)
    start = Math.max(1, end - maxButtons + 1)
    const nums: number[] = []
    for (let i = start; i <= end; i++) nums.push(i)
    return nums
  }, [page, totalPages, compact])

  if (totalItems === 0) return null

  const startRecord = (page - 1) * pageSize + 1
  const endRecord = Math.min(page * pageSize, totalItems)

  if (compact) {
    return (
      <div
        className={`flex flex-wrap items-center justify-between gap-2 border-t border-stone-200 bg-stone-50/70 px-3 py-2.5 text-xs text-stone-600 ${className}`}
      >
        <span className="font-medium">
          <strong>{startRecord.toLocaleString('vi-VN')}</strong> -{' '}
          <strong>{endRecord.toLocaleString('vi-VN')}</strong>/
          <strong>{totalItems.toLocaleString('vi-VN')}</strong>
        </span>
        <div className="flex items-center gap-1">
          <button
            type="button"
            disabled={page <= 1}
            onClick={() => onPageChange(1)}
            title="Trang đầu"
            className="inline-flex items-center rounded-lg border border-stone-200 bg-white p-1 text-stone-700 hover:bg-stone-50 disabled:opacity-40"
          >
            <ChevronsLeft className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            disabled={page <= 1}
            onClick={() => onPageChange(Math.max(1, page - 1))}
            title="Trang trước"
            className="inline-flex items-center rounded-lg border border-stone-200 bg-white p-1 text-stone-700 hover:bg-stone-50 disabled:opacity-40"
          >
            <ChevronLeft className="h-3.5 w-3.5" />
          </button>
          <span className="px-1.5 font-mono text-[11px] font-semibold text-stone-800">
            {page}/{totalPages}
          </span>
          <button
            type="button"
            disabled={page >= totalPages}
            onClick={() => onPageChange(Math.min(totalPages, page + 1))}
            title="Trang sau"
            className="inline-flex items-center rounded-lg border border-stone-200 bg-white p-1 text-stone-700 hover:bg-stone-50 disabled:opacity-40"
          >
            <ChevronRight className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            disabled={page >= totalPages}
            onClick={() => onPageChange(totalPages)}
            title="Trang cuối"
            className="inline-flex items-center rounded-lg border border-stone-200 bg-white p-1 text-stone-700 hover:bg-stone-50 disabled:opacity-40"
          >
            <ChevronsRight className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    )
  }

  return (
    <div
      className={`flex flex-wrap items-center justify-between gap-3 border-t border-stone-200 bg-stone-50/70 px-4 py-3 text-xs text-stone-600 ${className}`}
    >
      <div className="font-medium">
        <strong>{startRecord.toLocaleString('vi-VN')}</strong> -{' '}
        <strong>{endRecord.toLocaleString('vi-VN')}</strong>/
        <strong>{totalItems.toLocaleString('vi-VN')}</strong>
      </div>

      <div className="flex items-center gap-1.5">
        <button
          type="button"
          disabled={page <= 1}
          onClick={() => onPageChange(1)}
          title="Trang đầu"
          className="inline-flex items-center rounded-lg border border-stone-200 bg-white p-1.5 text-stone-700 hover:bg-stone-50 disabled:opacity-40"
        >
          <ChevronsLeft className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          disabled={page <= 1}
          onClick={() => onPageChange(Math.max(1, page - 1))}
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
              onClick={() => onPageChange(p)}
              className={`min-w-7 rounded-lg px-2 py-1.5 font-mono text-xs font-semibold transition ${
                p === page
                  ? 'bg-emerald-700 text-white'
                  : 'border border-stone-200 bg-white text-stone-700 hover:bg-stone-50'
              }`}
            >
              {p}
            </button>
          ))}
        </div>
        <span className="px-1 font-mono font-semibold text-stone-800 sm:hidden">
          {page} / {totalPages}
        </span>

        <button
          type="button"
          disabled={page >= totalPages}
          onClick={() => onPageChange(Math.min(totalPages, page + 1))}
          className="inline-flex items-center gap-1 rounded-lg border border-stone-200 bg-white px-2.5 py-1.5 font-medium text-stone-700 hover:bg-stone-50 disabled:opacity-40"
        >
          Sau
          <ChevronRight className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          disabled={page >= totalPages}
          onClick={() => onPageChange(totalPages)}
          title="Trang cuối"
          className="inline-flex items-center rounded-lg border border-stone-200 bg-white p-1.5 text-stone-700 hover:bg-stone-50 disabled:opacity-40"
        >
          <ChevronsRight className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  )
}
