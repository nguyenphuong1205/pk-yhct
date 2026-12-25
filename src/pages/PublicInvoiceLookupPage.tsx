import { useCallback, useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import {
  AlertTriangle,
  Building2,
  CheckCircle2,
  FileCheck2,
  LogIn,
  Printer,
  Search,
  ShieldCheck,
  XCircle,
} from 'lucide-react'
import { supabase } from '../lib/supabase'
import { formatCurrency, formatDateTime } from '../lib/format'
import { numberToVietnameseWords } from '../lib/invoiceUtils'

interface PublicInvoiceItem {
  line_no: number
  item_name: string
  unit: string
  quantity: number
  unit_price: number
  vat_rate: string
  vat_amount: number
  line_total: number
}

interface PublicInvoiceResult {
  source: 'invoice' | 'receipt'
  document_title: string
  invoice_type: string
  invoice_series: string
  invoice_number: string
  lookup_code: string
  cqt_code: string | null
  issued_at: string
  status: string
  cancel_reason: string | null
  seller_name: string
  seller_tax_code: string | null
  seller_address: string | null
  seller_phone: string | null
  buyer_name: string
  buyer_company: string | null
  buyer_tax_code: string | null
  payment_method: string
  subtotal: number
  vat_amount: number
  total_amount: number
  items: PublicInvoiceItem[]
}

interface PublicInvoiceLookupPageProps {
  initialCode: string
  onExit: () => void
}

function formatNumber(amount: number): string {
  return new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 0 }).format(Math.round(amount || 0))
}

export function PublicInvoiceLookupPage({ initialCode, onExit }: PublicInvoiceLookupPageProps) {
  const [queryCode, setQueryCode] = useState(initialCode.trim().toUpperCase())
  const [loading, setLoading] = useState(false)
  const [searched, setSearched] = useState(false)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const [result, setResult] = useState<PublicInvoiceResult | null>(null)

  const performLookup = useCallback(async (rawCode: string) => {
    const clean = rawCode.trim().toUpperCase()
    if (!clean) {
      setResult(null)
      setSearched(false)
      setErrorMsg(null)
      return
    }

    setLoading(true)
    setErrorMsg(null)
    setSearched(true)

    try {
      const { data, error } = await supabase.rpc('lookup_public_invoice', {
        p_code: clean,
      })

      if (error) {
        throw error
      }

      if (data && typeof data === 'object' && !Array.isArray(data)) {
        setResult(data as unknown as PublicInvoiceResult)
      } else {
        setResult(null)
      }
    } catch (err) {
      setResult(null)
      setErrorMsg(
        err instanceof Error ? err.message : 'Không thể kết nối máy chủ để tra cứu hóa đơn.'
      )
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    const trimmed = initialCode.trim().toUpperCase()
    setQueryCode(trimmed)
    if (trimmed) {
      void performLookup(trimmed)
    }
  }, [initialCode, performLookup])

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault()
    const clean = queryCode.trim().toUpperCase()
    const nextUrl = clean
      ? `${window.location.pathname}?tra-cuu=${encodeURIComponent(clean)}`
      : `${window.location.pathname}?tra-cuu=`
    window.history.replaceState({}, '', nextUrl)
    void performLookup(clean)
  }

  const isCancelled = result?.status === 'Đã hủy'
  const isVatInvoice = result?.invoice_type === '1C'

  return (
    <div className="min-h-screen bg-[#F6F8F5] text-stone-800 print:min-h-0 print:bg-white">
      {/* Top Bar */}
      <header className="border-b border-stone-200/80 bg-white print:hidden">
        <div className="mx-auto flex max-w-4xl flex-wrap items-center justify-between gap-3 px-4 py-3.5 sm:px-6">
          <div className="flex items-center gap-3">
            <img
              src="/logo-minh-quan.jpg"
              alt="Logo Phòng chẩn trị YHCT Minh Quân"
              className="h-10 w-10 rounded-full bg-white object-cover p-0.5 ring-1 ring-stone-200"
            />
            <div>
              <p className="text-sm font-bold text-stone-900">
                <span className="font-extrabold text-emerald-800">Minh Quân Care</span> • Phòng chẩn
                trị Y học Cổ truyền Minh Quân
              </p>
              <p className="text-xs text-stone-500">Cổng tra cứu Hóa đơn &amp; Chứng từ thanh toán</p>
            </div>
          </div>

          <button
            type="button"
            onClick={onExit}
            className="inline-flex items-center gap-1.5 rounded-xl border border-stone-200 bg-white px-3.5 py-2 text-xs font-semibold text-stone-700 transition hover:border-emerald-300 hover:bg-emerald-50 hover:text-emerald-800"
          >
            <LogIn className="h-3.5 w-3.5" />
            Đăng nhập hệ thống
          </button>
        </div>
      </header>

      <main className="mx-auto max-w-4xl px-4 py-6 sm:px-6 sm:py-8 print:max-w-none print:p-[10mm]">
        {/* Search Card */}
        <section className="rounded-2xl bg-white p-5 shadow-xs ring-1 ring-stone-200/80 print:hidden">
          <div className="mb-3 flex items-center gap-2 text-emerald-800">
            <ShieldCheck className="h-5 w-5" />
            <h1 className="text-base font-bold text-stone-900">
              Tra cứu & Kiểm tra tính hợp lệ hóa đơn
            </h1>
          </div>
          <p className="mb-4 text-xs text-stone-500">
            Nhập <strong>Mã tra cứu hóa đơn điện tử</strong> hoặc <strong>Số chứng từ</strong>{' '}
            (VD: <span className="font-mono">BLTM2612030002</span>) in trên phiếu thanh toán để kiểm
            tra thông tin.
          </p>

          <form onSubmit={handleSubmit} className="flex flex-col gap-2.5 sm:flex-row">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-stone-400" />
              <input
                type="text"
                value={queryCode}
                onChange={(e) => setQueryCode(e.target.value.toUpperCase())}
                placeholder="Nhập mã tra cứu hoặc chứng từ số..."
                className="w-full rounded-xl border border-stone-200 bg-stone-50/50 py-2.5 pr-4 pl-10 font-mono text-sm uppercase outline-none transition focus:border-emerald-600 focus:bg-white"
              />
            </div>
            <button
              type="submit"
              disabled={loading || !queryCode.trim()}
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-700 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-emerald-800 disabled:opacity-60"
            >
              <FileCheck2 className="h-4 w-4" />
              {loading ? 'Đang tra cứu...' : 'Kiểm tra'}
            </button>
          </form>
        </section>

        {/* Loading State */}
        {loading && (
          <div className="mt-6 rounded-2xl bg-white p-10 text-center shadow-xs ring-1 ring-stone-200/80">
            <div className="mx-auto h-8 w-8 animate-spin rounded-full border-2 border-emerald-200 border-t-emerald-700" />
            <p className="mt-3 text-sm font-medium text-stone-600">
              Đang xác thực thông tin hóa đơn...
            </p>
          </div>
        )}

        {/* Error State */}
        {!loading && errorMsg && (
          <div className="mt-6 flex items-start gap-3 rounded-2xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-red-600" />
            <div>
              <p className="font-semibold">Lỗi tra cứu</p>
              <p className="mt-0.5 text-xs text-red-700">{errorMsg}</p>
            </div>
          </div>
        )}

        {/* Not Found State */}
        {!loading && !errorMsg && searched && !result && (
          <div className="mt-6 rounded-2xl bg-white p-8 text-center shadow-xs ring-1 ring-stone-200/80">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-amber-50 text-amber-600">
              <XCircle className="h-6 w-6" />
            </div>
            <h2 className="mt-3 text-base font-bold text-stone-900">
              Không tìm thấy hóa đơn / chứng từ đã thanh toán
            </h2>
            <p className="mx-auto mt-1.5 max-w-md text-xs leading-relaxed text-stone-500">
              Mã <span className="font-mono font-semibold text-stone-700">{queryCode}</span> không
              tồn tại trong hệ thống hoặc phiếu chưa được xác nhận thanh toán. Vui lòng kiểm tra lại
              mã hoặc liên hệ phòng khám.
            </p>
          </div>
        )}

        {/* Verification Result */}
        {!loading && result && (
          <article className="mt-6 overflow-hidden rounded-2xl bg-white shadow-xs ring-1 ring-stone-200/80 print:mt-0 print:rounded-none print:shadow-none print:ring-0">
            {/* Verification Status Banner */}
            <div
              className={`flex flex-wrap items-center justify-between gap-3 border-b px-5 py-3.5 print:border-stone-300 ${
                isCancelled
                  ? 'border-red-200 bg-red-50 text-red-900'
                  : 'border-emerald-200 bg-emerald-50/80 text-emerald-900'
              }`}
            >
              <div className="flex items-center gap-2.5">
                {isCancelled ? (
                  <XCircle className="h-5 w-5 shrink-0 text-red-600" />
                ) : (
                  <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-700" />
                )}
                <div>
                  <p className="text-sm font-bold">
                    {isCancelled
                      ? 'Hóa đơn đã bị hủy'
                      : result.source === 'invoice'
                        ? 'Hóa đơn điện tử hợp lệ — Đã xác thực'
                        : 'Chứng từ thanh toán hợp lệ — Đã thanh toán'}
                  </p>
                  {isCancelled && result.cancel_reason && (
                    <p className="text-xs text-red-700">Lý do hủy: {result.cancel_reason}</p>
                  )}
                </div>
              </div>

              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-stone-200 bg-white px-3 py-1.5 text-xs font-semibold text-stone-700 shadow-2xs transition hover:bg-stone-50 print:hidden"
              >
                <Printer className="h-3.5 w-3.5" />
                In / Lưu PDF
              </button>
            </div>

            <div className="space-y-6 p-5 sm:p-7">
              {/* Seller & Document Header */}
              <div className="flex flex-col justify-between gap-4 border-b border-stone-200 pb-5 sm:flex-row">
                <div className="space-y-1">
                  <div className="flex items-center gap-2 text-emerald-800">
                    <Building2 className="h-4 w-4 shrink-0" />
                    <h2 className="text-sm font-bold uppercase tracking-wide text-stone-900">
                      {result.seller_name}
                    </h2>
                  </div>
                  {result.seller_tax_code && (
                    <p className="text-xs text-stone-600">
                      Mã số thuế:{' '}
                      <span className="font-mono font-semibold text-stone-800">
                        {result.seller_tax_code}
                      </span>
                    </p>
                  )}
                  {result.seller_address && (
                    <p className="text-xs text-stone-600">Địa chỉ: {result.seller_address}</p>
                  )}
                  {result.seller_phone && (
                    <p className="text-xs text-stone-600">Điện thoại: {result.seller_phone}</p>
                  )}
                </div>

                <div className="rounded-xl bg-stone-50 px-4 py-3 text-xs ring-1 ring-stone-200/70 sm:min-w-[230px]">
                  <p className="text-sm font-bold uppercase text-emerald-900">
                    {result.document_title}
                  </p>
                  <div className="mt-2 space-y-1 text-stone-600">
                    <p>
                      Ký hiệu:{' '}
                      <strong className="font-mono text-stone-900">{result.invoice_series}</strong>
                    </p>
                    <p>
                      {result.source === 'invoice' ? 'Số hóa đơn:' : 'Chứng từ số:'}{' '}
                      <strong className="font-mono text-stone-900">{result.invoice_number}</strong>
                    </p>
                    <p>
                      Ngày lập:{' '}
                      <strong className="text-stone-900">{formatDateTime(result.issued_at)}</strong>
                    </p>
                    <p>
                      Mã tra cứu:{' '}
                      <strong className="font-mono text-emerald-800">{result.lookup_code}</strong>
                    </p>
                    {result.cqt_code && (
                      <p>
                        Mã CQT:{' '}
                        <strong className="font-mono text-stone-900">{result.cqt_code}</strong>
                      </p>
                    )}
                  </div>
                </div>
              </div>

              {/* Buyer Info */}
              <div className="grid grid-cols-1 gap-2 rounded-xl bg-stone-50/70 p-4 text-xs sm:grid-cols-2">
                <p className="text-stone-600">
                  Họ tên khách hàng / BN:{' '}
                  <strong className="uppercase text-stone-900">{result.buyer_name}</strong>
                </p>
                <p className="text-stone-600">
                  Hình thức thanh toán:{' '}
                  <strong className="text-stone-900">{result.payment_method}</strong>
                </p>
                {result.buyer_company && (
                  <p className="text-stone-600">
                    Tên đơn vị: <strong className="text-stone-900">{result.buyer_company}</strong>
                  </p>
                )}
                {result.buyer_tax_code && (
                  <p className="text-stone-600">
                    Mã số thuế:{' '}
                    <strong className="font-mono text-stone-900">{result.buyer_tax_code}</strong>
                  </p>
                )}
              </div>

              {/* Line Items Table */}
              <div className="overflow-x-auto rounded-xl border border-stone-200">
                <table className="w-full border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-stone-200 bg-stone-50 text-stone-700">
                      <th className="w-10 px-3 py-2.5 text-center font-semibold">STT</th>
                      <th className="px-3 py-2.5 font-semibold">Nội dung hàng hóa, dịch vụ</th>
                      <th className="w-16 px-3 py-2.5 text-center font-semibold">ĐVT</th>
                      <th className="w-14 px-3 py-2.5 text-center font-semibold">SL</th>
                      <th className="w-24 px-3 py-2.5 text-right font-semibold">Đơn giá</th>
                      {isVatInvoice && (
                        <th className="w-20 px-3 py-2.5 text-center font-semibold">Thuế suất</th>
                      )}
                      <th className="w-28 px-3 py-2.5 text-right font-semibold">Thành tiền</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-stone-100">
                    {result.items.map((item) => (
                      <tr key={item.line_no}>
                        <td className="px-3 py-2.5 text-center text-stone-500">{item.line_no}</td>
                        <td className="px-3 py-2.5 font-medium text-stone-900">{item.item_name}</td>
                        <td className="px-3 py-2.5 text-center text-stone-600">{item.unit}</td>
                        <td className="px-3 py-2.5 text-center text-stone-700">{item.quantity}</td>
                        <td className="px-3 py-2.5 text-right font-mono text-stone-700">
                          {formatNumber(item.unit_price)}
                        </td>
                        {isVatInvoice && (
                          <td className="px-3 py-2.5 text-center text-stone-600">
                            {item.vat_rate}
                          </td>
                        )}
                        <td className="px-3 py-2.5 text-right font-mono font-semibold text-stone-900">
                          {formatNumber(item.line_total)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Totals */}
              <div className="flex flex-col items-end gap-1.5 border-t border-stone-200 pt-4 text-sm">
                {isVatInvoice && (
                  <>
                    <div className="flex w-full max-w-xs justify-between text-xs text-stone-600">
                      <span>Cộng tiền hàng:</span>
                      <span className="font-mono font-medium">
                        {formatCurrency(result.subtotal)}
                      </span>
                    </div>
                    <div className="flex w-full max-w-xs justify-between text-xs text-stone-600">
                      <span>Tiền thuế GTGT:</span>
                      <span className="font-mono font-medium">
                        {formatCurrency(result.vat_amount)}
                      </span>
                    </div>
                  </>
                )}
                <div className="flex w-full max-w-xs justify-between text-base font-bold text-emerald-900">
                  <span>Tổng tiền thanh toán:</span>
                  <span className="font-mono">{formatCurrency(result.total_amount)}</span>
                </div>
                <p className="w-full text-right text-xs italic text-stone-600">
                  Số tiền viết bằng chữ: {numberToVietnameseWords(result.total_amount)}
                </p>
              </div>
            </div>
          </article>
        )}
      </main>
    </div>
  )
}
