import { useEffect, useRef } from 'react'

export type PrintPageSize = 'A4' | 'A5'

/**
 * Shared React hook to manage the clean print-portal lifecycle (`@page` rule +
 * `body.printing-prescription` toggle + `afterprint` cleanup) across all print forms.
 */
export function usePrintPortal(
  active: boolean,
  pageSize: PrintPageSize,
  onAfterPrint: () => void,
  delayMs = 110
) {
  const onAfterPrintRef = useRef(onAfterPrint)
  onAfterPrintRef.current = onAfterPrint

  useEffect(() => {
    if (!active) return

    document.body.classList.add('printing-prescription')

    const styleEl = document.createElement('style')
    styleEl.setAttribute('data-print-page-size', pageSize)
    styleEl.textContent = `@page { size: ${pageSize} portrait; margin: 0; }`
    document.head.appendChild(styleEl)

    const cleanup = () => {
      document.body.classList.remove('printing-prescription')
      styleEl.remove()
    }

    const handleAfterPrint = () => {
      cleanup()
      onAfterPrintRef.current()
    }

    window.addEventListener('afterprint', handleAfterPrint)
    const timer = window.setTimeout(() => {
      window.print()
    }, delayMs)

    return () => {
      window.clearTimeout(timer)
      window.removeEventListener('afterprint', handleAfterPrint)
      cleanup()
    }
  }, [active, pageSize, delayMs])
}
