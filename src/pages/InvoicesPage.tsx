import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { createPortal } from 'react-dom'
import QRCode from 'qrcode'
import {
  AlertCircle,
  Ban,
  CloudUpload,
  Download,
  ExternalLink,
  FileCode2,
  FileDown,
  FileSpreadsheet,
  PenTool,
  Plus,
  Printer,
  Receipt,
  RefreshCw,
  RotateCcw,
  Search,
  Send,
  ShieldCheck,
  Trash2,
} from 'lucide-react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../contexts/AuthContext'
import { Modal } from '../components/Modal'
import { DEFAULT_PAGE_SIZE, PaginationBar, usePagination } from '../components/PaginationBar'
import { PatientSearchSelect } from '../components/PatientSearchSelect'
import { compareVi, formatCurrency, formatDate } from '../lib/format'
import { usePrintPortal } from '../lib/printHelper'
import {
  INVOICE_PAYMENT_METHODS,
  INVOICE_TYPES,
  VAT_RATES,
  calculateInvoiceLine,
  downloadInvoiceXml,
  exportInvoicesCsv,
  generateLookupCode,
  getProviderLabel,
  numberToVietnameseWords,
  resolveMinvoicePortalUrl,
} from '../lib/invoiceUtils'
import {
  deleteMinvoiceDraft,
  downloadMinvoicePdf,
  downloadMinvoiceXml,
  getMinvoicePortalUrl,
  publishInvoiceToMinvoice,
  signInvoiceOnMinvoice,
  syncInvoiceWithMinvoice,
  syncPendingMinvoiceBatch,
} from '../lib/minvoiceClient'
import type {
  ClinicInvoicePublicConfig,
  Invoice,
  InvoiceItem,
  MedicalRecord,
  Patient,
  PillPrescriptionItem,
  PrescriptionItem,
  RecordTreatment,
} from '../types/database'

interface InvoiceWithItems extends Invoice {
  invoice_items: InvoiceItem[]
}

interface SourceRecord extends MedicalRecord {
  patients: Pick<
    Patient,
    'id' | 'patient_code' | 'full_name' | 'cccd' | 'phone' | 'address' | 'tax_code' | 'company_name' | 'company_address'
  > | null
  prescription_items: PrescriptionItem[]
  pill_prescription_items: PillPrescriptionItem[]
  record_treatments: RecordTreatment[]
}

interface DraftLine {
  item_code: string
  item_name: string
  unit: string
  quantity: string
  unit_price: string
  vat_rate: string
}

interface InvoicesPageProps {
  prefillMedicalRecordId?: number | null
  onClearPrefill?: () => void
  onNavigateSettings?: () => void
  onOpenMedicalRecord?: (patientId: number, recordId: number, chartId?: number) => void
  onNotify: (message: string, type?: 'success' | 'error') => void
}

const STATUS_BADGE: Record<string, string> = {
  'Đã phát hành': 'bg-emerald-50 text-emerald-800 ring-emerald-200',
  'Chờ xuất': 'bg-amber-50 text-amber-800 ring-amber-200',
  'Đã hủy': 'bg-rose-50 text-rose-700 ring-rose-200',
}

function formatDotAmount(amount: number): string {
  return new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 0 }).format(
    Math.round(amount || 0)
  )
}

function formatVietnameseWordsPlain(amount: number): string {
  return numberToVietnameseWords(amount)
    .replace(/\s+chẵn\.?$/i, '')
    .replace(/\.$/, '')
}

function formatSignedTimestamp(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0')
  const h24 = date.getHours()
  const period = h24 >= 12 ? 'PM' : 'AM'
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12
  return `${pad(date.getDate())}/${pad(date.getMonth() + 1)}/${date.getFullYear()} ${pad(h12)}:${pad(date.getMinutes())} ${period}`
}

function InvoiceQrSvg({ value, size = 86 }: { value: string; size?: number }) {
  const modules = useMemo(() => {
    try {
      const qr = QRCode.create(value || 'PK-YHCT-MINH-QUAN', { errorCorrectionLevel: 'M' })
      const count = qr.modules.size
      const cells: { x: number; y: number }[] = []
      for (let y = 0; y < count; y++) {
        for (let x = 0; x < count; x++) {
          if (qr.modules.get(x, y)) cells.push({ x, y })
        }
      }
      return { count, cells }
    } catch {
      return { count: 21, cells: [] }
    }
  }, [value])

  const quiet = 1
  const viewSize = modules.count + quiet * 2

  return (
    <svg
      width={size}
      height={size}
      viewBox={`0 0 ${viewSize} ${viewSize}`}
      shapeRendering="crispEdges"
      className="block bg-white"
    >
      <rect width={viewSize} height={viewSize} fill="#ffffff" />
      {modules.cells.map((c, idx) => (
        <rect key={idx} x={c.x + quiet} y={c.y + quiet} width={1} height={1} fill="#000000" />
      ))}
    </svg>
  )
}

function InvoicePrintDocument({
  invoice,
  sellerEmail,
}: {
  invoice: InvoiceWithItems
  sellerEmail?: string | null
}) {
  const isVat = invoice.invoice_type === '1C'
  const issued = new Date(invoice.issued_at)
  const day = String(issued.getDate()).padStart(2, '0')
  const month = String(issued.getMonth() + 1).padStart(2, '0')
  const year = issued.getFullYear()
  const sortedItems = [...(invoice.invoice_items ?? [])].sort((a, b) => a.line_no - b.line_no)
  const fillerRowCount = Math.max(0, 5 - sortedItems.length)

  const lookupBaseUrl =
    typeof window !== 'undefined' ? `${window.location.origin}/` : 'https://tracuuhoadon.minvoice.com.vn/'
  const qrPayload = `${lookupBaseUrl}?tra-cuu=${encodeURIComponent(invoice.lookup_code || invoice.invoice_number)}`

  // Group VAT breakdown summary rows (e.g. KCT, 0%, 5%, 8%, 10%)
  const vatGroups = useMemo(() => {
    const map = new Map<
      string,
      { rate: string; label: string; rateDisplay: string; subtotal: number; vat: number; total: number }
    >()
    for (const item of sortedItems) {
      const rate = isVat ? item.vat_rate || 'KCT' : 'KCT'
      const existing = map.get(rate)
      const amtBefore = Number(item.amount_before_tax) || 0
      const amtVat = isVat ? Number(item.vat_amount) || 0 : 0
      const amtTotal = isVat ? Number(item.line_total) || 0 : amtBefore
      if (existing) {
        existing.subtotal += amtBefore
        existing.vat += amtVat
        existing.total += amtTotal
      } else {
        const isKct = rate === 'KCT'
        map.set(rate, {
          rate,
          label: isKct ? 'Tổng tiền KCT GTGT' : `Tổng tiền chịu thuế suất ${rate}%`,
          rateDisplay: isKct ? '/' : `${rate}%`,
          subtotal: amtBefore,
          vat: amtVat,
          total: amtTotal,
        })
      }
    }
    if (map.size === 0) {
      map.set('KCT', {
        rate: 'KCT',
        label: 'Tổng tiền KCT GTGT',
        rateDisplay: '/',
        subtotal: Number(invoice.subtotal) || 0,
        vat: Number(invoice.vat_amount) || 0,
        total: Number(invoice.total_amount) || 0,
      })
    }
    return Array.from(map.values())
  }, [sortedItems, isVat, invoice.subtotal, invoice.vat_amount, invoice.total_amount])

  const sellerBankDisplay = [invoice.seller_bank_account, invoice.seller_bank_name]
    .filter(Boolean)
    .join(' - ')

  return (
    <div className="print-doc print-invoice-frame">
      {/* Inner crisp white sheet with hairline double frame */}
      <div className="print-invoice-inner">
        {invoice.status === 'Đã hủy' && (
          <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center">
            <span className="-rotate-24 rounded-2xl border-4 border-rose-500/45 px-8 py-3 text-5xl font-black tracking-widest text-rose-500/35">
              ĐÃ HỦY
            </span>
          </div>
        )}

        {/* Top Header */}
        <div className="grid grid-cols-12 items-start gap-2 pb-2">
          <div className="col-span-2" />
          <div className="col-span-7 text-center">
            <h2 className="text-[17px] font-bold uppercase tracking-wide text-[#007a3d]">
              {isVat ? 'HÓA ĐƠN GIÁ TRỊ GIA TĂNG' : 'HÓA ĐƠN BÁN HÀNG'}
            </h2>
            <p className="text-[13px] font-bold italic text-[#007a3d]">
              {isVat ? '(VAT INVOICE)' : '(SALES INVOICE)'}
            </p>
            <p className="mt-0.5 text-[11.5px]">(Bản thể hiện của hóa đơn điện tử)</p>
            <p className="text-[11.5px] italic">(Electronic invoice display)</p>
            <p className="mt-0.5 text-[11.5px]">
              Ngày <em>(date)</em> {day} tháng <em>(month)</em> {month} năm <em>(year)</em> {year}
            </p>
            <p className="mt-0.5 text-[11.5px] font-bold">
              Mã của cơ quan thuế:{' '}
              <span>{invoice.cqt_code || (invoice.status === 'Chờ xuất' ? '(Chờ cấp mã)' : '')}</span>
            </p>
          </div>
          <div className="col-span-3 pt-4 text-[11.5px] leading-relaxed">
            <p>
              Ký hiệu <em>(Serial No)</em>:{' '}
              <strong className="font-bold text-black">{invoice.invoice_series}</strong>
            </p>
            <p className="mt-0.5 flex items-baseline gap-2">
              <span>
                Số <em>(No.)</em>:
              </span>
              <strong className="text-[14px] font-bold text-[#dc2626]">
                {invoice.invoice_number}
              </strong>
            </p>
          </div>
        </div>

        {/* Seller Info + QR Code */}
        <div className="flex items-start justify-between gap-3 border-t border-black py-2 text-[11.5px] leading-snug">
          <div className="min-w-0 flex-1 space-y-1">
            <p>
              Đơn vị bán hàng <em>(Seller)</em>:{' '}
              <strong className="text-[12.5px] uppercase text-[#007a3d]">
                {invoice.seller_name}
              </strong>
            </p>
            <p>
              Mã số thuế <em>(Tax code)</em>:{' '}
              <strong className="tracking-wide">{invoice.seller_tax_code || ''}</strong>
            </p>
            <p>
              Địa chỉ <em>(Address)</em>: {invoice.seller_address || ''}
            </p>
            <div className="grid grid-cols-12 gap-2">
              <p className="col-span-5">
                Điện thoại <em>(Tel)</em>: {invoice.seller_phone || ''}
              </p>
              <p className="col-span-7">Email: {sellerEmail || ''}</p>
            </div>
            <p>
              Số tài khoản <em>(A/C No)</em>: {sellerBankDisplay}
            </p>
          </div>
          <div className="shrink-0 pt-0.5">
            <InvoiceQrSvg value={qrPayload} size={86} />
          </div>
        </div>

        {/* Buyer Info */}
        <div className="space-y-1 border-t border-black py-2 text-[11.5px] leading-snug">
          <p>
            Họ tên người mua hàng <em>(Buyer&apos;s fullname)</em>:{' '}
            <span className="uppercase">{invoice.buyer_name}</span>
          </p>
          <p>
            Tên đơn vị <em>(Company&apos;s name)</em>: {invoice.buyer_company || ''}
          </p>
          <p>
            Địa chỉ <em>(Address)</em>: {invoice.buyer_address || ''}
          </p>
          <p>
            Mã số thuế <em>(Tax code)</em>: {invoice.buyer_tax_code || ''}
          </p>
          <p>
            Hình thức thanh toán <em>(Payment method)</em>: {invoice.payment_method}
          </p>
          <p>
            Căn cước công dân <em>(Identity card)</em>: {invoice.buyer_cccd || ''}
          </p>
        </div>

        {/* Main Items Table */}
        <table className="mt-1 w-full border-collapse border border-black text-[11px]">
          <thead>
            <tr className="border-b border-black text-center align-middle leading-tight">
              <th className="w-[5%] border-r border-black px-1 py-2 font-bold">
                STT
                <br />
                <span className="font-normal italic">(No.)</span>
              </th>
              <th className="w-[27%] border-r border-black px-1.5 py-2 font-bold">
                Tên hàng hóa, dịch vụ
                <br />
                <span className="font-normal italic">(Description)</span>
              </th>
              <th className="w-[7%] border-r border-black px-1 py-2 font-bold">
                ĐVT
                <br />
                <span className="font-normal italic">(Unit)</span>
              </th>
              <th className="w-[9%] border-r border-black px-1 py-2 font-bold">
                Số lượng
                <br />
                <span className="font-normal italic">(Quantity)</span>
              </th>
              <th className="w-[10%] border-r border-black px-1 py-2 font-bold">
                Đơn giá
                <br />
                <span className="font-normal italic">(Unit price)</span>
              </th>
              <th className="w-[12%] border-r border-black px-1 py-2 font-bold">
                Thành tiền
                <br />
                chưa thuế
                <br />
                <span className="font-normal italic">(Amount before VAT)</span>
              </th>
              <th className="w-[7%] border-r border-black px-1 py-2 font-bold">
                Thuế
                <br />
                suất
                <br />
                <span className="font-normal italic">(VAT rate)</span>
              </th>
              <th className="w-[11%] border-r border-black px-1 py-2 font-bold">
                Tiền thuế
                <br />
                <span className="font-normal italic">(VAT amount)</span>
              </th>
              <th className="w-[12%] px-1 py-2 font-bold">
                Thành tiền
                <br />
                sau thuế
                <br />
                <span className="font-normal italic">(Total amount)</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {sortedItems.map((item, idx) => {
              const rateDisplay = !isVat || item.vat_rate === 'KCT' ? 'KCT' : `${item.vat_rate}%`
              const vatAmt = isVat ? Number(item.vat_amount) || 0 : 0
              const afterTax = isVat
                ? Number(item.line_total) || 0
                : Number(item.amount_before_tax) || 0
              return (
                <tr key={item.id ?? idx} className="border-b border-dotted border-stone-500">
                  <td className="border-r border-black px-1 py-1.5 text-center align-top">
                    {idx + 1}
                  </td>
                  <td className="border-r border-black px-1.5 py-1.5 align-top">
                    {item.item_name}
                  </td>
                  <td className="border-r border-black px-1 py-1.5 text-center align-top">
                    {item.unit}
                  </td>
                  <td className="border-r border-black px-1 py-1.5 text-right align-top">
                    {item.quantity}
                  </td>
                  <td className="border-r border-black px-1 py-1.5 text-right align-top">
                    {formatDotAmount(item.unit_price)}
                  </td>
                  <td className="border-r border-black px-1 py-1.5 text-right align-top">
                    {formatDotAmount(item.amount_before_tax)}
                  </td>
                  <td className="border-r border-black px-1 py-1.5 text-center align-top">
                    {rateDisplay}
                  </td>
                  <td className="border-r border-black px-1 py-1.5 text-right align-top">
                    {formatDotAmount(vatAmt)}
                  </td>
                  <td className="px-1 py-1.5 text-right align-top">{formatDotAmount(afterTax)}</td>
                </tr>
              )
            })}
            {Array.from({ length: fillerRowCount }).map((_, idx) => (
              <tr
                key={`filler-${idx}`}
                className={
                  idx < fillerRowCount - 1 ? 'border-b border-dotted border-stone-500' : ''
                }
              >
                <td className="h-6 border-r border-black px-1">&nbsp;</td>
                <td className="border-r border-black px-1.5">&nbsp;</td>
                <td className="border-r border-black px-1">&nbsp;</td>
                <td className="border-r border-black px-1">&nbsp;</td>
                <td className="border-r border-black px-1">&nbsp;</td>
                <td className="border-r border-black px-1">&nbsp;</td>
                <td className="border-r border-black px-1">&nbsp;</td>
                <td className="border-r border-black px-1">&nbsp;</td>
                <td className="px-1">&nbsp;</td>
              </tr>
            ))}
          </tbody>
        </table>

        {/* Attached VAT Summary Sub-Table */}
        <table className="w-full border-collapse border-x border-b border-t-2 border-black text-[11px]">
          <thead>
            <tr className="border-b border-black text-center align-middle leading-tight">
              <th className="w-[37%] border-r border-black px-2 py-2 font-bold">
                Tổng hợp
                <br />
                <span className="font-normal italic">(Summary)</span>
              </th>
              <th className="w-[10%] border-r border-black px-1 py-2 font-bold">
                Thuế suất
                <br />
                <span className="font-normal italic">(VAT rate)</span>
              </th>
              <th className="w-[18%] border-r border-black px-1.5 py-2 font-bold">
                Tổng tiền chưa thuế
                <br />
                <span className="font-normal italic">(Amount before VAT)</span>
              </th>
              <th className="w-[15%] border-r border-black px-1.5 py-2 font-bold">
                Tổng tiền thuế
                <br />
                <span className="font-normal italic">(VAT amount)</span>
              </th>
              <th className="w-[20%] px-1.5 py-2 font-bold">
                Giá trị thanh toán
                <br />
                <span className="font-normal italic">(Total amount)</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {vatGroups.map((g) => (
              <tr key={g.rate} className="border-b border-black">
                <td className="border-r border-black px-2 py-1">
                  {g.label} <em>(Total amount)</em> :
                </td>
                <td className="border-r border-black px-1 py-1 text-center">{g.rateDisplay}</td>
                <td className="border-r border-black px-1.5 py-1 text-right">
                  {formatDotAmount(g.subtotal)}
                </td>
                <td className="border-r border-black px-1.5 py-1 text-right">
                  {formatDotAmount(g.vat)}
                </td>
                <td className="px-1.5 py-1 text-right">{formatDotAmount(g.total)}</td>
              </tr>
            ))}
            <tr className="border-b border-black font-bold">
              <td className="border-r border-black px-2 py-1">
                Tổng cộng tiền thanh toán <em className="font-normal">(Total payment)</em>:
              </td>
              <td className="border-r border-black px-1 py-1 text-center" />
              <td className="border-r border-black px-1.5 py-1 text-right">
                {formatDotAmount(invoice.subtotal)}
              </td>
              <td className="border-r border-black px-1.5 py-1 text-right">
                {formatDotAmount(invoice.vat_amount)}
              </td>
              <td className="px-1.5 py-1 text-right">{formatDotAmount(invoice.total_amount)}</td>
            </tr>
            <tr>
              <td colSpan={5} className="px-2 py-1.5 font-bold">
                Tổng số tiền viết bằng chữ : &nbsp;
                <span>{formatVietnameseWordsPlain(invoice.total_amount)}</span>
              </td>
            </tr>
          </tbody>
        </table>

        {invoice.status === 'Đã hủy' && invoice.cancel_reason && (
          <p className="mt-2 text-[11px] font-bold text-rose-700">
            Lý do hủy hóa đơn: {invoice.cancel_reason}
          </p>
        )}

        {/* Signatures */}
        <div className="mt-5 grid grid-cols-2 gap-6 text-center text-[11.5px]">
          <div>
            <p>
              <strong>Người mua hàng</strong> <em>(Buyer)</em>
            </p>
            <p className="italic">(Ký, ghi rõ họ tên)</p>
            <p className="italic">(Sign, Fullname)</p>
          </div>
          <div className="flex flex-col items-center">
            <p>
              <strong>Người bán hàng</strong> <em>(Seller)</em>
            </p>
            <p className="italic">(Ký, ghi rõ họ tên)</p>
            <p className="italic">(Sign, Fullname)</p>

            {invoice.status === 'Đã phát hành' ? (
              <div className="relative mt-2 w-full max-w-[295px] overflow-hidden border-[1.5px] border-[#22c55e] bg-[#f7fef9] px-2.5 py-1.5 text-left text-[10.5px] leading-snug text-[#16a34a]">
                <svg
                  viewBox="0 0 64 64"
                  className="pointer-events-none absolute right-2 top-1/2 h-11 w-11 -translate-y-1/2 text-[#16a34a]/80"
                  fill="none"
                >
                  <path
                    d="M12 34 L26 48 L54 16"
                    stroke="currentColor"
                    strokeWidth="7"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
                <p className="relative z-10 font-semibold">Signature valid</p>
                <p className="relative z-10 mt-0.5 font-semibold uppercase">
                  Được ký bởi: {invoice.seller_name}
                </p>
                <p className="relative z-10 mt-0.5 font-semibold">
                  Ngày ký: {formatSignedTimestamp(issued)}
                </p>
              </div>
            ) : (
              <div className="mt-3 w-full max-w-[260px] rounded border border-dashed border-amber-400 bg-amber-50/50 px-3 py-2 text-[11px] italic text-amber-800">
                Hóa đơn đang ở trạng thái <strong>{invoice.status}</strong> — chưa ký số
              </div>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="mt-10 text-center text-[10px] leading-relaxed text-black">
          <p>
            Tra cứu hóa đơn tại website: {lookupBaseUrl} - Mã tra cứu:{' '}
            <strong className="font-normal">{invoice.lookup_code}</strong>
          </p>
          <p className="italic">
            (Khởi tạo từ Hệ thống Hóa đơn điện tử - {invoice.seller_name}
            {invoice.seller_tax_code ? ` - MST: ${invoice.seller_tax_code}` : ''}
            {invoice.seller_phone ? ` - Hotline: ${invoice.seller_phone}` : ''})
          </p>
        </div>
      </div>
    </div>
  )
}

export function InvoicesPage({
  prefillMedicalRecordId,
  onClearPrefill,
  onNavigateSettings,
  onOpenMedicalRecord,
  onNotify,
}: InvoicesPageProps) {
  const { user, clinic, isManager } = useAuth()
  const [invoices, setInvoices] = useState<InvoiceWithItems[]>([])
  const [settings, setSettings] = useState<ClinicInvoicePublicConfig | null>(null)
  const [patients, setPatients] = useState<Patient[]>([])
  const [records, setRecords] = useState<SourceRecord[]>([])
  const [loading, setLoading] = useState(true)

  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState('Tất cả')
  const [typeFilter, setTypeFilter] = useState('Tất cả')

  // Create invoice modal state
  const [createOpen, setCreateOpen] = useState(false)
  const [saving, setSaving] = useState(false)
  const [selectedRecordId, setSelectedRecordId] = useState('')
  const [invoiceType, setInvoiceType] = useState<'2C' | '1C'>('2C')
  const [invoiceSeries, setInvoiceSeries] = useState('2C26TMQ')
  const [paymentMethod, setPaymentMethod] = useState<(typeof INVOICE_PAYMENT_METHODS)[number]>('Tiền mặt')
  const [buyerForm, setBuyerForm] = useState({
    patient_id: null as number | null,
    buyer_name: '',
    buyer_company: '',
    buyer_tax_code: '',
    buyer_cccd: '',
    buyer_address: '',
    buyer_phone: '',
    buyer_email: '',
    notes: '',
  })
  const [lines, setLines] = useState<DraftLine[]>([])

  // Preview & Print state
  const [previewInvoice, setPreviewInvoice] = useState<InvoiceWithItems | null>(null)
  const [printInvoice, setPrintInvoice] = useState<InvoiceWithItems | null>(null)
  const [busyInvoiceId, setBusyInvoiceId] = useState<number | null>(null)
  const [busyActionLabel, setBusyActionLabel] = useState<string>('')

  const isMinvoiceActive = settings?.provider === 'minvoice'
  const isMinvoiceReady = Boolean(isMinvoiceActive && settings?.provider_configured)

  const loadAll = useCallback(async () => {
    setLoading(true)
    const [invRes, setRes, patRes, recRes] = await Promise.all([
      supabase
        .from('invoices')
        .select('*, invoice_items(*)')
        .order('issued_at', { ascending: false })
        .order('id', { ascending: false }),
      supabase.rpc('get_clinic_invoice_public_config'),
      supabase.from('patients').select('*'),
      supabase
        .from('medical_records')
        .select(
          '*, patients(id, patient_code, full_name, cccd, phone, address, tax_code, company_name, company_address), prescription_items(*), pill_prescription_items(*), record_treatments(*)'
        )
        .order('visit_date', { ascending: false })
        .limit(80),
    ])

    if (invRes.error) {
      onNotify('Không thể tải danh sách hóa đơn điện tử.', 'error')
    } else {
      const nextInvoices = (invRes.data as unknown as InvoiceWithItems[]) ?? []
      setInvoices(nextInvoices)
      setPreviewInvoice((prev) =>
        prev ? (nextInvoices.find((i) => i.id === prev.id) ?? prev) : null
      )
    }
    if (!setRes.error && Array.isArray(setRes.data)) {
      setSettings(setRes.data[0] ?? null)
    }
    if (!patRes.error && patRes.data) {
      setPatients([...patRes.data].sort((a, b) => compareVi(b.patient_code, a.patient_code)))
    }
    if (!recRes.error && recRes.data) {
      setRecords((recRes.data as unknown as SourceRecord[]) ?? [])
    }
    setLoading(false)
  }, [onNotify])

  useEffect(() => {
    void loadAll()
  }, [loadAll])

  const handlePrintDone = useCallback(() => setPrintInvoice(null), [])
  usePrintPortal(Boolean(printInvoice), 'A4', handlePrintDone, 100)

  const buildLinesFromRecord = useCallback(
    (rec: SourceRecord, defaultVat: string): DraftLine[] => {
      const next: DraftLine[] = []
      if (Number(rec.consultation_fee) > 0) {
        next.push({
          item_code: 'K0003',
          item_name: 'Khám bệnh Y học cổ truyền',
          unit: 'Lần',
          quantity: '1',
          unit_price: String(rec.consultation_fee),
          vat_rate: 'KCT',
        })
      }

      for (const tr of rec.record_treatments ?? []) {
        next.push({
          item_code: '',
          item_name: tr.treatment_name,
          unit: 'Lần',
          quantity: String(tr.sessions || 1),
          unit_price: String(tr.unit_price || 0),
          vat_rate: 'KCT',
        })
      }

      const herbItems = rec.prescription_items ?? []
      if (herbItems.length > 0 && Number(rec.dosage_days) > 0) {
        const perDayTotal = herbItems.reduce(
          (sum, h) => sum + Number(h.dosage_grams || 0) * Number(h.unit_price || 0),
          0
        )
        const formulaLabel = rec.formula_name?.trim()
          ? `Thuốc thang Đông y (${rec.formula_name.trim()})`
          : 'Thuốc thang Đông y theo đơn'
        next.push({
          item_code: 'THUOC-THANG',
          item_name: formulaLabel,
          unit: 'Thang',
          quantity: String(rec.dosage_days),
          unit_price: String(Math.round(perDayTotal)),
          vat_rate: defaultVat,
        })
      }

      for (const pill of rec.pill_prescription_items ?? []) {
        const parsedQty = parseFloat(pill.quantity)
        const qty = Number.isFinite(parsedQty) && parsedQty > 0 ? parsedQty : 1
        const unitMatch = pill.quantity.replace(/^[0-9.,\s]+/, '').trim()
        next.push({
          item_code: '',
          item_name: pill.medicine_name,
          unit: unitMatch || 'Hộp',
          quantity: String(qty),
          unit_price: String(pill.unit_price || 0),
          vat_rate: defaultVat,
        })
      }

      if (next.length === 0) {
        next.push({
          item_code: '',
          item_name: 'Dịch vụ khám chữa bệnh YHCT',
          unit: 'Lần',
          quantity: '1',
          unit_price: String(rec.total_amount || 0),
          vat_rate: 'KCT',
        })
      }

      return next
    },
    []
  )

  const populateFromRecord = useCallback(
    (rec: SourceRecord, invType: '2C' | '1C', defVat: string) => {
      const patientFallback = patients.find((p) => p.id === rec.patient_id) ?? null
      setSelectedRecordId(String(rec.id))
      setInvoiceType(invType)
      setInvoiceSeries(
        settings?.invoice_series || (invType === '1C' ? '1C26TMQ' : '2C26TMQ')
      )
      setPaymentMethod(
        rec.payment_method === 'Chuyển khoản' ? 'Chuyển khoản' : 'Tiền mặt'
      )
      const resolvedCompany = rec.patients?.company_name || patientFallback?.company_name || ''
      const resolvedTaxCode = rec.patients?.tax_code || patientFallback?.tax_code || ''
      const resolvedCompanyAddress =
        rec.patients?.company_address || patientFallback?.company_address || ''
      const resolvedAddress = rec.patients?.address || patientFallback?.address || ''

      setBuyerForm({
        patient_id: rec.patients?.id ?? patientFallback?.id ?? rec.patient_id,
        buyer_name: (rec.patients?.full_name || patientFallback?.full_name || 'KHÁCH LẺ').toUpperCase(),
        buyer_company: resolvedCompany,
        buyer_tax_code: resolvedTaxCode,
        buyer_cccd: rec.patients?.cccd || patientFallback?.cccd || '',
        buyer_address: resolvedCompanyAddress || resolvedAddress,
        buyer_phone: rec.patients?.phone || patientFallback?.phone || '',
        buyer_email: '',
        notes: rec.tcm_diagnosis ? `Chẩn đoán: ${rec.tcm_diagnosis}` : '',
      })
      setLines(buildLinesFromRecord(rec, defVat))
    },
    [buildLinesFromRecord, patients, settings?.invoice_series]
  )

  const handleSelectPatientForBuyer = (patientIdStr: string) => {
    if (!patientIdStr) {
      setBuyerForm((prev) => ({ ...prev, patient_id: null }))
      return
    }
    const found = patients.find((p) => String(p.id) === patientIdStr)
    if (!found) return
    setBuyerForm((prev) => ({
      ...prev,
      patient_id: found.id,
      buyer_name: found.full_name.toUpperCase(),
      buyer_company: found.company_name || '',
      buyer_tax_code: found.tax_code || '',
      buyer_cccd: found.cccd || '',
      buyer_address: found.company_address || found.address || prev.buyer_address,
      buyer_phone: found.phone || prev.buyer_phone,
    }))
  }

  const handleBuyerNameChange = (rawValue: string) => {
    const upper = rawValue.toUpperCase()
    const normalized = upper.trim().toLowerCase()
    const matched = normalized
      ? patients.find((p) => p.full_name.trim().toLowerCase() === normalized)
      : undefined

    setBuyerForm((prev) => ({
      ...prev,
      buyer_name: upper,
      patient_id: matched ? matched.id : prev.patient_id,
      buyer_company:
        matched?.company_name && !prev.buyer_company ? matched.company_name : prev.buyer_company,
      buyer_tax_code:
        matched?.tax_code && !prev.buyer_tax_code ? matched.tax_code : prev.buyer_tax_code,
      buyer_cccd: matched?.cccd && !prev.buyer_cccd ? matched.cccd : prev.buyer_cccd,
      buyer_address:
        (matched?.company_address || matched?.address) && !prev.buyer_address
          ? matched.company_address || matched.address || ''
          : prev.buyer_address,
      buyer_phone: matched?.phone && !prev.buyer_phone ? matched.phone : prev.buyer_phone,
    }))
  }

  // Auto-open when arriving from MedicalRecordsPage "Xuất HĐĐT"
  useEffect(() => {
    if (!prefillMedicalRecordId || loading) return

    const existing = invoices.find(
      (inv) => inv.medical_record_id === prefillMedicalRecordId && inv.status !== 'Đã hủy'
    )
    if (existing) {
      setPreviewInvoice(existing)
      onNotify(
        `Phiếu chỉ định này đã có hóa đơn điện tử số ${existing.invoice_number} (${existing.invoice_series}).`
      )
      onClearPrefill?.()
      return
    }

    const foundRecord = records.find((r) => r.id === prefillMedicalRecordId)
    if (foundRecord) {
      const defType: '2C' | '1C' = settings?.invoice_type === '1C' ? '1C' : '2C'
      const defVat = settings?.default_vat_rate || 'KCT'
      populateFromRecord(foundRecord, defType, defVat)
      setCreateOpen(true)
    }
    onClearPrefill?.()
  }, [
    prefillMedicalRecordId,
    loading,
    invoices,
    records,
    settings,
    populateFromRecord,
    onClearPrefill,
    onNotify,
  ])

  const handleSelectSourceRecord = (recordIdStr: string) => {
    setSelectedRecordId(recordIdStr)
    if (!recordIdStr) return
    const rec = records.find((r) => String(r.id) === recordIdStr)
    if (rec) {
      populateFromRecord(rec, invoiceType, settings?.default_vat_rate || 'KCT')
    }
  }

  const handleInvoiceTypeChange = (nextType: '2C' | '1C') => {
    setInvoiceType(nextType)
    setInvoiceSeries((prev) => {
      if (prev.startsWith('1C') && nextType === '2C') return `2C${prev.slice(2)}`
      if (prev.startsWith('2C') && nextType === '1C') return `1C${prev.slice(2)}`
      return prev || (nextType === '1C' ? '1C26TMQ' : '2C26TMQ')
    })
  }

  const addLine = () => {
    setLines((prev) => [
      ...prev,
      {
        item_code: '',
        item_name: '',
        unit: 'Lần',
        quantity: '1',
        unit_price: '0',
        vat_rate: settings?.default_vat_rate || 'KCT',
      },
    ])
  }

  const updateLine = (idx: number, field: keyof DraftLine, value: string) => {
    setLines((prev) => prev.map((row, i) => (i === idx ? { ...row, [field]: value } : row)))
  }

  const removeLine = (idx: number) => {
    setLines((prev) => prev.filter((_, i) => i !== idx))
  }

  // Live totals calculation
  const computedLines = lines.map((line) => ({
    ...line,
    ...calculateInvoiceLine(
      Number(line.quantity) || 0,
      Number(line.unit_price) || 0,
      line.vat_rate,
      invoiceType
    ),
  }))
  const draftSubtotal = computedLines.reduce((sum, l) => sum + l.amountBeforeTax, 0)
  const draftVat = computedLines.reduce((sum, l) => sum + l.vatAmount, 0)
  const draftTotal = computedLines.reduce((sum, l) => sum + l.lineTotal, 0)

  const handleCreateInvoice = async (e: FormEvent, asDraft: boolean) => {
    e.preventDefault()
    if (!user) return

    const validLines = computedLines.filter(
      (l) => l.item_name.trim() && (Number(l.quantity) || 0) > 0
    )
    if (!buyerForm.buyer_name.trim()) {
      onNotify('Vui lòng nhập họ tên người mua hàng.', 'error')
      return
    }
    if (validLines.length === 0) {
      onNotify('Vui lòng thêm ít nhất 1 dòng hàng hóa / dịch vụ.', 'error')
      return
    }

    setSaving(true)
    try {
      let invoiceNumber = `CX-${Date.now().toString().slice(-6)}`
      let seriesToUse = invoiceSeries.trim().toUpperCase() || (invoiceType === '1C' ? '1C26TMQ' : '2C26TMQ')
      const provider = settings?.provider || 'internal'
      const useMinvoiceOnCreate = !asDraft && provider === 'minvoice'

      if (!asDraft && !useMinvoiceOnCreate) {
        const { data: alloc, error: allocErr } = await supabase.rpc('allocate_next_invoice_number')
        if (allocErr) throw allocErr
        const parsed = alloc as { invoice_number?: string; invoice_series?: string } | null
        if (!parsed?.invoice_number) {
          throw new Error('Không thể cấp số hóa đơn tự động.')
        }
        invoiceNumber = parsed.invoice_number
        if (!invoiceSeries.trim() && parsed.invoice_series) {
          seriesToUse = parsed.invoice_series
        }
      }

      const syncStatus =
        asDraft || provider === 'internal'
          ? 'Nội bộ'
          : useMinvoiceOnCreate
            ? 'Đang gửi M-Invoice'
            : 'Chưa đồng bộ CQT'

      const { data: insertedInv, error: invErr } = await supabase
        .from('invoices')
        .insert({
          user_id: user.id,
          patient_id: buyerForm.patient_id,
          medical_record_id: selectedRecordId ? Number(selectedRecordId) : null,
          invoice_type: invoiceType,
          invoice_series: seriesToUse,
          invoice_number: invoiceNumber,
          status: asDraft || useMinvoiceOnCreate ? 'Chờ xuất' : 'Đã phát hành',
          lookup_code: generateLookupCode(),
          provider,
          provider_sync_status: syncStatus,
          seller_name: settings?.seller_name || clinic?.name || 'Phòng chẩn trị YHCT Minh Quân',
          seller_tax_code: settings?.seller_tax_code || null,
          seller_address: settings?.seller_address || clinic?.address || null,
          seller_phone: settings?.seller_phone || clinic?.phone || null,
          seller_bank_account: settings?.bank_account || null,
          seller_bank_name: settings?.bank_name || null,
          buyer_name: buyerForm.buyer_name.trim().toUpperCase(),
          buyer_company: buyerForm.buyer_company.trim() || null,
          buyer_tax_code: buyerForm.buyer_tax_code.trim() || null,
          buyer_cccd: buyerForm.buyer_cccd.trim() || null,
          buyer_address: buyerForm.buyer_address.trim() || null,
          buyer_phone: buyerForm.buyer_phone.trim() || null,
          buyer_email: buyerForm.buyer_email.trim() || null,
          payment_method: paymentMethod,
          subtotal: draftSubtotal,
          vat_amount: draftVat,
          total_amount: draftTotal,
          notes: buyerForm.notes.trim() || null,
        })
        .select()
        .single()

      if (invErr || !insertedInv) throw invErr ?? new Error('Không thể lưu hóa đơn.')

      const { data: insertedItems, error: itemsErr } = await supabase
        .from('invoice_items')
        .insert(
          validLines.map((l, idx) => ({
            user_id: user.id,
            invoice_id: insertedInv.id,
            line_no: idx + 1,
            item_code: l.item_code.trim() || null,
            item_name: l.item_name.trim(),
            unit: l.unit.trim() || 'Lần',
            quantity: Number(l.quantity) || 1,
            unit_price: Math.max(0, Number(l.unit_price) || 0),
            vat_rate: invoiceType === '1C' ? l.vat_rate : 'KCT',
            amount_before_tax: l.amountBeforeTax,
            vat_amount: l.vatAmount,
            line_total: l.lineTotal,
          }))
        )
        .select()

      if (itemsErr) throw itemsErr

      if (useMinvoiceOnCreate) {
        const mvRes = await publishInvoiceToMinvoice(insertedInv.id)
        setCreateOpen(false)
        onNotify(mvRes.message || 'Đã gửi hóa đơn lên M-Invoice thành công!')
        await loadAll()
        return
      }

      const fullCreated: InvoiceWithItems = {
        ...insertedInv,
        invoice_items: insertedItems ?? [],
      }

      setCreateOpen(false)
      setPreviewInvoice(fullCreated)
      onNotify(
        asDraft
          ? 'Đã lưu hóa đơn ở trạng thái Chờ xuất thành công.'
          : `Đã phát hành Hóa đơn điện tử số ${invoiceNumber} (${seriesToUse}) thành công!`
      )
      await loadAll()
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : 'Không thể phát hành hóa đơn điện tử.',
        'error'
      )
    } finally {
      setSaving(false)
    }
  }

  const handlePublishDraft = async (inv: InvoiceWithItems) => {
    setBusyInvoiceId(inv.id)
    setBusyActionLabel(isMinvoiceActive ? 'Đang gửi M-Invoice...' : 'Đang phát hành...')
    try {
      if (isMinvoiceActive) {
        if (!isMinvoiceReady) {
          onNotify(
            'Chưa cấu hình đầy đủ tài khoản & mật khẩu M-Invoice 2.0 trong Cài đặt phòng khám.',
            'error'
          )
          return
        }
        // If already pushed as Chờ ký draft on M-Invoice, sign it directly
        if (inv.external_invoice_id) {
          const signRes = await signInvoiceOnMinvoice(inv.id)
          onNotify(signRes.message || 'Đã ký số & gửi CQT thành công!')
        } else {
          const res = await publishInvoiceToMinvoice(inv.id)
          onNotify(res.message || 'Đã đẩy hóa đơn lên M-Invoice thành công!')
        }
        await loadAll()
        return
      }

      const { data: alloc, error: allocErr } = await supabase.rpc('allocate_next_invoice_number')
      if (allocErr) throw allocErr
      const parsed = alloc as { invoice_number?: string } | null
      if (!parsed?.invoice_number) throw new Error('Không thể cấp số hóa đơn.')

      const syncStatus =
        (settings?.provider || inv.provider) === 'internal' ? 'Nội bộ' : 'Chưa đồng bộ CQT'

      const { error } = await supabase
        .from('invoices')
        .update({
          invoice_number: parsed.invoice_number,
          status: 'Đã phát hành',
          issued_at: new Date().toISOString(),
          provider_sync_status: syncStatus,
        })
        .eq('id', inv.id)
      if (error) throw error

      onNotify(`Đã phát hành chính thức hóa đơn số ${parsed.invoice_number}.`)
      await loadAll()
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Không thể phát hành hóa đơn.', 'error')
      await loadAll()
    } finally {
      setBusyInvoiceId(null)
      setBusyActionLabel('')
    }
  }

  const handleSyncMinvoice = async (inv: InvoiceWithItems) => {
    setBusyInvoiceId(inv.id)
    setBusyActionLabel('Đang đồng bộ CQT...')
    try {
      const res = await syncInvoiceWithMinvoice(inv.id)
      onNotify(res.message || 'Đã đồng bộ trạng thái M-Invoice.')
      await loadAll()
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Không thể đồng bộ M-Invoice.', 'error')
    } finally {
      setBusyInvoiceId(null)
      setBusyActionLabel('')
    }
  }

  const [syncingAll, setSyncingAll] = useState(false)
  const [autoSyncEnabled, setAutoSyncEnabled] = useState<boolean>(() => {
    try {
      const saved = window.localStorage.getItem('mq_minvoice_auto_sync')
      return saved === null ? true : saved === '1'
    } catch {
      return true
    }
  })
  const [lastAutoSyncAt, setLastAutoSyncAt] = useState<Date | null>(null)
  const syncInFlightRef = useRef(false)
  const lastSyncTsRef = useRef(0)

  const toggleAutoSync = () => {
    setAutoSyncEnabled((prev) => {
      const next = !prev
      try {
        window.localStorage.setItem('mq_minvoice_auto_sync', next ? '1' : '0')
      } catch {
        // ignore storage error
      }
      return next
    })
  }

  const isUsbDraftMode = isMinvoiceActive && settings?.provider_issue_mode === 'save_draft'
  const [openingPortal, setOpeningPortal] = useState(false)
  const handleOpenMinvoicePortal = async () => {
    if (openingPortal) return
    setOpeningPortal(true)
    try {
      const res = await getMinvoicePortalUrl()
      const url =
        res.portalUrl ||
        resolveMinvoicePortalUrl(Boolean(settings?.provider_is_sandbox), settings?.seller_tax_code)
      window.open(url, '_blank', 'noopener,noreferrer')
    } catch {
      const fallbackUrl = resolveMinvoicePortalUrl(
        Boolean(settings?.provider_is_sandbox),
        settings?.seller_tax_code
      )
      window.open(fallbackUrl, '_blank', 'noopener,noreferrer')
    } finally {
      setOpeningPortal(false)
    }
  }
  const syncableMinvoiceInvoices = useMemo(
    () =>
      invoices.filter(
        (i) =>
          i.provider === 'minvoice' &&
          Boolean(i.external_invoice_id) &&
          i.status !== 'Đã hủy' &&
          (i.status === 'Chờ xuất' ||
            !i.cqt_code ||
            (i.external_status_code != null && i.external_status_code !== 4))
      ),
    [invoices]
  )

  const runMinvoiceBatchSync = useCallback(
    async (manual = false) => {
      if (!isMinvoiceReady) return
      if (syncInFlightRef.current) return
      if (!manual && syncableMinvoiceInvoices.length === 0) return
      if (!manual && Date.now() - lastSyncTsRef.current < 8000) return

      syncInFlightRef.current = true
      setSyncingAll(true)
      try {
        const res = await syncPendingMinvoiceBatch(manual)
        lastSyncTsRef.current = Date.now()
        setLastAutoSyncAt(new Date())

        if (res.updatedCount > 0) {
          await loadAll()
          onNotify(
            res.newlyIssuedCount > 0
              ? `Tự động đồng bộ M-Invoice: ${res.newlyIssuedCount} hóa đơn đã ký số & phát hành${res.contentUpdatedCount ? ` (${res.contentUpdatedCount} hóa đơn cập nhật nội dung)` : ''}!`
              : res.contentUpdatedCount && res.contentUpdatedCount > 0
                ? `Đồng bộ M-Invoice: đã cập nhật nội dung & chi tiết cho ${res.contentUpdatedCount} hóa đơn.`
                : res.newlyCqtCount > 0
                  ? `Tự động đồng bộ M-Invoice: đã nhận mã CQT cho ${res.newlyCqtCount} hóa đơn.`
                  : res.message || `Đã đồng bộ ${res.updatedCount} hóa đơn từ M-Invoice.`
          )
        } else if (manual) {
          onNotify(res.message || 'Đã kiểm tra đồng bộ — chưa có thay đổi mới từ M-Invoice.')
        }
      } catch (err) {
        if (manual) {
          onNotify(
            err instanceof Error ? err.message : 'Không thể đồng bộ hàng loạt từ M-Invoice.',
            'error'
          )
        }
      } finally {
        syncInFlightRef.current = false
        setSyncingAll(false)
      }
    },
    [isMinvoiceReady, syncableMinvoiceInvoices.length, loadAll, onNotify]
  )

  // Auto-sync on tab return (focus / visibilitychange) + every 20s while pending M-Invoice invoices exist
  useEffect(() => {
    if (!autoSyncEnabled || !isMinvoiceReady || syncableMinvoiceInvoices.length === 0) return

    const triggerIfVisible = () => {
      if (document.visibilityState === 'visible') {
        void runMinvoiceBatchSync(false)
      }
    }

    // Check shortly after entering page / pushing a draft
    const initialTimer = window.setTimeout(triggerIfVisible, 1500)
    // Poll every 20s while page is visible and pending invoices remain
    const intervalId = window.setInterval(triggerIfVisible, 20_000)

    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        void runMinvoiceBatchSync(false)
      }
    }
    const onFocus = () => {
      void runMinvoiceBatchSync(false)
    }

    document.addEventListener('visibilitychange', onVisibility)
    window.addEventListener('focus', onFocus)

    return () => {
      window.clearTimeout(initialTimer)
      window.clearInterval(intervalId)
      document.removeEventListener('visibilitychange', onVisibility)
      window.removeEventListener('focus', onFocus)
    }
  }, [autoSyncEnabled, isMinvoiceReady, syncableMinvoiceInvoices.length, runMinvoiceBatchSync])

  const handleDownloadMinvoicePdf = async (inv: InvoiceWithItems) => {
    setBusyInvoiceId(inv.id)
    setBusyActionLabel('Đang tải PDF M-Invoice...')
    try {
      await downloadMinvoicePdf(inv.id, true)
      onNotify('Đã mở bản PDF chính thức từ M-Invoice.')
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : 'Không thể tải PDF chính thức từ M-Invoice.',
        'error'
      )
    } finally {
      setBusyInvoiceId(null)
      setBusyActionLabel('')
    }
  }

  const handleDownloadMinvoiceXml = async (inv: InvoiceWithItems) => {
    if (!inv.external_invoice_id) {
      downloadInvoiceXml(inv, inv.invoice_items ?? [])
      return
    }
    setBusyInvoiceId(inv.id)
    setBusyActionLabel('Đang tải XML M-Invoice...')
    try {
      await downloadMinvoiceXml(inv.id)
      onNotify('Đã tải file XML chính thức từ M-Invoice.')
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : 'Không thể tải XML chính thức từ M-Invoice.',
        'error'
      )
    } finally {
      setBusyInvoiceId(null)
      setBusyActionLabel('')
    }
  }

  const handleCancelInvoice = async (inv: InvoiceWithItems) => {
    if (!isManager) {
      onNotify('Chỉ tài khoản Quản lý mới có quyền hủy hóa đơn đã phát hành.', 'error')
      return
    }
    const reason = window.prompt(
      `Nhập lý do hủy hóa đơn số ${inv.invoice_number} (${inv.invoice_series}):`,
      'Sai thông tin người mua / Điều chỉnh theo yêu cầu khách hàng'
    )
    if (reason === null) return

    const { error } = await supabase
      .from('invoices')
      .update({
        status: 'Đã hủy',
        cancel_reason: reason.trim() || 'Hủy hóa đơn theo yêu cầu',
      })
      .eq('id', inv.id)
    if (error) {
      onNotify('Không thể hủy hóa đơn.', 'error')
      return
    }
    onNotify(`Đã hủy hóa đơn số ${inv.invoice_number}.`)
    setPreviewInvoice(null)
    await loadAll()
  }

  const activeInvoiceRecordIds = useMemo(
    () =>
      new Set(
        invoices
          .filter((i) => i.status !== 'Đã hủy' && i.medical_record_id != null)
          .map((i) => i.medical_record_id as number)
      ),
    [invoices]
  )

  const handleRecreateFromCancelled = async (inv: InvoiceWithItems) => {
    if (!inv.medical_record_id) {
      onNotify('Hóa đơn này không gắn với ngày khám nào để mở lại.', 'error')
      return
    }
    if (activeInvoiceRecordIds.has(inv.medical_record_id)) {
      onNotify('Ngày khám này đã có hóa đơn mới đang hoạt động.', 'error')
      return
    }
    if (
      !window.confirm(
        `Chuyển ngày khám gắn với hóa đơn đã hủy ${inv.invoice_number} về trạng thái "Chưa thanh toán" để chỉnh sửa và thu phí lại?`
      )
    ) {
      return
    }

    try {
      const { data: rec, error: recFetchErr } = await supabase
        .from('medical_records')
        .select(
          'id, patient_id, payment_status, exam_status, treatment_sheet_id, treatment_sheets(chart_id)'
        )
        .eq('id', inv.medical_record_id)
        .maybeSingle()

      if (recFetchErr) throw recFetchErr
      if (!rec) {
        onNotify('Không tìm thấy ngày khám gắn với hóa đơn này.', 'error')
        return
      }

      const wasFinished = rec.exam_status === 'Hoàn tất'
      const { error: updErr } = await supabase
        .from('medical_records')
        .update({
          payment_status: 'Chưa thanh toán',
          ...(wasFinished ? { exam_status: 'Đang điều trị' } : {}),
        })
        .eq('id', rec.id)
      if (updErr) throw updErr

      const sheet = rec.treatment_sheets as { chart_id: number | null } | null
      if (wasFinished && sheet?.chart_id) {
        await supabase
          .from('outpatient_medical_charts')
          .update({ status: 'Đang điều trị' })
          .eq('id', sheet.chart_id)
      }

      setPreviewInvoice(null)
      onNotify(
        'Đã chuyển ngày khám về trạng thái Chưa thanh toán — đang mở Ngày khám để chỉnh sửa.'
      )
      if (onOpenMedicalRecord) {
        onOpenMedicalRecord(rec.patient_id, rec.id, sheet?.chart_id ?? undefined)
      } else {
        await loadAll()
      }
    } catch (err) {
      onNotify(
        err instanceof Error
          ? err.message
          : 'Không thể chuyển ngày khám về trạng thái Chưa thanh toán.',
        'error'
      )
    }
  }

  const handleDeleteDraft = async (inv: InvoiceWithItems) => {
    if (!isManager) {
      onNotify('Chỉ tài khoản Quản lý mới có quyền xóa hóa đơn.', 'error')
      return
    }
    if (inv.status !== 'Chờ xuất') {
      onNotify('Hóa đơn đã phát hành không thể xóa, chỉ có thể Hủy để lưu vết kế toán.', 'error')
      return
    }
    if (!window.confirm(`Xóa hóa đơn chờ xuất "${inv.invoice_number}"?`)) return
    if (inv.external_invoice_id && isMinvoiceReady) {
      try {
        await deleteMinvoiceDraft(inv.id)
      } catch (err) {
        onNotify(
          err instanceof Error
            ? `Không thể xóa bản Chờ ký trên M-Invoice: ${err.message}`
            : 'Không thể xóa bản Chờ ký trên M-Invoice.',
          'error'
        )
        return
      }
    }
    const { error } = await supabase.from('invoices').delete().eq('id', inv.id)
    if (error) {
      onNotify('Không thể xóa hóa đơn.', 'error')
      return
    }
    onNotify('Đã xóa hóa đơn.')
    await loadAll()
  }

  const filtered = useMemo(
    () =>
      invoices.filter((inv) => {
        const q = search.trim().toLowerCase()
        const matchQ =
          !q ||
          inv.invoice_number.toLowerCase().includes(q) ||
          inv.invoice_series.toLowerCase().includes(q) ||
          inv.buyer_name.toLowerCase().includes(q) ||
          (inv.buyer_company ?? '').toLowerCase().includes(q) ||
          (inv.buyer_tax_code ?? '').toLowerCase().includes(q) ||
          (inv.buyer_cccd ?? '').toLowerCase().includes(q) ||
          inv.lookup_code.toLowerCase().includes(q)
        const matchStatus = statusFilter === 'Tất cả' || inv.status === statusFilter
        const matchType = typeFilter === 'Tất cả' || inv.invoice_type === typeFilter
        return matchQ && matchStatus && matchType
      }),
    [invoices, search, statusFilter, typeFilter]
  )

  const {
    page,
    setPage,
    totalPages,
    pageItems,
  } = usePagination(filtered, DEFAULT_PAGE_SIZE, `${search}|${statusFilter}|${typeFilter}`)

  const issuedInvoices = invoices.filter((i) => i.status === 'Đã phát hành')
  const pendingInvoicesCount = invoices.filter((i) => i.status === 'Chờ xuất').length
  const totalIssuedAmount = issuedInvoices.reduce((sum, i) => sum + Number(i.total_amount || 0), 0)
  const cancelledCount = invoices.filter((i) => i.status === 'Đã hủy').length

  return (
    <div className="space-y-5">
      {/* KPI Summary */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="rounded-2xl bg-white p-4 shadow-xs ring-1 ring-stone-200/80">
          <p className="text-xs font-medium text-stone-500">Tổng hóa đơn</p>
          <p className="mt-1 text-2xl font-bold text-stone-900">{invoices.length}</p>
          <p className="mt-0.5 text-[11px] text-stone-400">
            {pendingInvoicesCount > 0 ? (
              <span className="font-semibold text-sky-700">{pendingInvoicesCount} chờ xuất</span>
            ) : (
              `Ký hiệu: ${settings?.invoice_series || '2C26TMQ'}`
            )}
          </p>
        </div>
        <div className="rounded-2xl bg-white p-4 shadow-xs ring-1 ring-stone-200/80">
          <p className="text-xs font-medium text-stone-500">Đã phát hành</p>
          <p className="mt-1 text-2xl font-bold text-emerald-700">{issuedInvoices.length}</p>
          <p className="mt-0.5 text-[11px] text-stone-400">
            Số tiếp theo: {String(settings?.next_invoice_number ?? 1).padStart(8, '0')}
          </p>
        </div>
        <div className="rounded-2xl bg-white p-4 shadow-xs ring-1 ring-stone-200/80">
          <p className="text-xs font-medium text-stone-500">Doanh thu đã xuất HĐ</p>
          <p className="mt-1 text-xl font-bold text-emerald-800">
            {formatCurrency(totalIssuedAmount)}
          </p>
          <p className="mt-0.5 text-[11px] text-stone-400">
            {getProviderLabel(settings?.provider || 'internal').split('(')[0].trim()}
          </p>
        </div>
        <div className="rounded-2xl bg-white p-4 shadow-xs ring-1 ring-stone-200/80">
          <p className="text-xs font-medium text-stone-500">Hóa đơn đã hủy</p>
          <p className="mt-1 text-2xl font-bold text-rose-700">{cancelledCount}</p>
          {onNavigateSettings && (
            <button
              type="button"
              onClick={onNavigateSettings}
              className="mt-0.5 text-[11px] font-semibold text-emerald-700 hover:underline"
            >
              Cấu hình MST & Nhà cung cấp →
            </button>
          )}
        </div>
      </div>

      {/* Missing Tax Code Banner */}
      {!loading && !settings?.seller_tax_code && onNavigateSettings && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-200 bg-amber-50/80 px-4 py-3 text-xs text-amber-900">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 shrink-0 text-amber-700" />
            <span>
              Bạn chưa cấu hình <strong>Mã số thuế phòng khám</strong> và thông tin ngân hàng cho
              mẫu Hóa đơn điện tử.
            </span>
          </div>
          <button
            type="button"
            onClick={onNavigateSettings}
            className="rounded-lg bg-amber-700 px-3 py-1.5 font-semibold text-white hover:bg-amber-800"
          >
            Cài đặt ngay
          </button>
        </div>
      )}

      {/* M-Invoice 2.0 Integration Status Banner */}
      {!loading && isMinvoiceActive && (
        <div
          className={`flex flex-wrap items-center justify-between gap-3 rounded-2xl border px-4 py-3 text-xs ${
            isMinvoiceReady
              ? settings?.provider_is_sandbox
                ? 'border-amber-200 bg-amber-50/70 text-amber-900'
                : 'border-emerald-200 bg-emerald-50/70 text-emerald-900'
              : 'border-sky-200 bg-sky-50/70 text-sky-900'
          }`}
        >
          <div className="flex flex-wrap items-center gap-2">
            <CloudUpload className="h-4 w-4 shrink-0" />
            <span className="font-semibold">
              M-Invoice 2.0 ({settings?.provider_is_sandbox ? 'Môi trường Test / Sandbox' : 'Môi trường Thật / Production'})
            </span>
            {isMinvoiceReady ? (
              <span className="rounded-full bg-white/80 px-2 py-0.5 text-[11px] font-semibold">
                {isUsbDraftMode
                  ? 'Chế độ: USB Token — Đẩy Chờ ký (/Save)'
                  : 'Chế độ: HSM/Cloud — Phát hành & Ký ngay (/SaveSign)'}
              </span>
            ) : (
              <span className="font-medium text-rose-700">
                • Chờ Quản lý thiết lập tài khoản &amp; mật khẩu API
              </span>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {isMinvoiceReady && (
              <>
                <button
                  type="button"
                  onClick={toggleAutoSync}
                  title="Tự động đồng bộ trạng thái & mã CQT khi quay lại tab hoặc mỗi 20 giây"
                  className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11px] font-semibold transition ${
                    autoSyncEnabled
                      ? 'border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                      : 'border-stone-300 bg-white text-stone-600 hover:bg-stone-50'
                  }`}
                >
                  <span
                    className={`h-2 w-2 rounded-full ${
                      autoSyncEnabled
                        ? syncingAll || syncableMinvoiceInvoices.length > 0
                          ? 'animate-pulse bg-emerald-500'
                          : 'bg-emerald-500'
                        : 'bg-stone-400'
                    }`}
                  />
                  Tự động đồng bộ: {autoSyncEnabled ? 'BẬT' : 'TẮT'}
                  {lastAutoSyncAt && autoSyncEnabled && (
                    <span className="font-mono text-[10px] opacity-75">
                      ({lastAutoSyncAt.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit', second: '2-digit' })})
                    </span>
                  )}
                </button>
                {isUsbDraftMode && (
                  <button
                    type="button"
                    disabled={openingPortal}
                    onClick={() => void handleOpenMinvoicePortal()}
                    className="inline-flex items-center gap-1 rounded-lg bg-amber-700 px-3 py-1.5 font-semibold text-white hover:bg-amber-800 disabled:opacity-60"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                    Mở M-Invoice ký USB
                  </button>
                )}
                {syncableMinvoiceInvoices.length > 0 && (
                  <button
                    type="button"
                    disabled={syncingAll}
                    onClick={() => void runMinvoiceBatchSync(true)}
                    className="inline-flex items-center gap-1 rounded-lg border border-sky-300 bg-white px-3 py-1.5 font-semibold text-sky-800 hover:bg-sky-50 disabled:opacity-60"
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${syncingAll ? 'animate-spin' : ''}`} />
                    {syncingAll
                      ? 'Đang đồng bộ...'
                      : `Đồng bộ ngay (${syncableMinvoiceInvoices.length})`}
                  </button>
                )}
              </>
            )}
            {onNavigateSettings && (
              <button
                type="button"
                onClick={onNavigateSettings}
                className="rounded-lg border border-current/20 bg-white/80 px-3 py-1.5 font-semibold hover:bg-white"
              >
                Cấu hình M-Invoice →
              </button>
            )}
          </div>
        </div>
      )}

      {/* Toolbar */}
      <div className="flex flex-col gap-3 rounded-2xl bg-white p-4 shadow-xs ring-1 ring-stone-200/80 lg:flex-row lg:items-center">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-stone-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Tìm theo số hóa đơn, tên người mua, MST, CCCD, mã tra cứu..."
            className="w-full rounded-xl border border-stone-200 py-2 pl-10 pr-3.5 text-sm outline-none focus:border-emerald-600"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="rounded-xl border border-stone-200 bg-white px-3 py-2 text-sm text-stone-700 outline-none focus:border-emerald-600"
          >
            <option value="Tất cả">Tất cả trạng thái</option>
            <option value="Chờ xuất">Chờ xuất</option>
            <option value="Đã phát hành">Đã phát hành</option>
            <option value="Đã hủy">Đã hủy</option>
          </select>

          <select
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value)}
            className="rounded-xl border border-stone-200 bg-white px-3 py-2 text-sm text-stone-700 outline-none focus:border-emerald-600"
          >
            <option value="Tất cả">Tất cả mẫu HĐ</option>
            <option value="2C">Mẫu 2C (Bán hàng)</option>
            <option value="1C">Mẫu 1C (GTGT)</option>
          </select>

          <button
            type="button"
            disabled={filtered.length === 0}
            onClick={() => exportInvoicesCsv(filtered)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-stone-200 bg-white px-3.5 py-2 text-sm font-medium text-stone-700 hover:bg-stone-50 disabled:opacity-50"
          >
            <FileSpreadsheet className="h-4 w-4 text-emerald-700" />
            Xuất Excel
          </button>
        </div>
      </div>

      {/* Invoices List */}
      <div className="rounded-2xl bg-white shadow-xs ring-1 ring-stone-200/80">
        {loading ? (
          <div className="space-y-3 p-5">
            {[1, 2, 3, 4].map((i) => (
              <div key={i} className="h-14 animate-pulse rounded-xl bg-stone-100" />
            ))}
          </div>
        ) : filtered.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-4 py-14 text-center">
            <Receipt className="mb-3 h-10 w-10 text-stone-300" />
            <p className="text-sm font-semibold text-stone-800">Chưa có hóa đơn điện tử nào</p>
            <p className="mt-1 text-xs text-stone-500">
              Hóa đơn điện tử ở trạng thái Chờ xuất sẽ tự động được tạo khi nhấn &quot;Thu phí&quot;
              trong trang Phòng khám.
            </p>
          </div>
        ) : (
          <>
            {/* Desktop Table */}
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-stone-200 bg-stone-50/70 text-xs font-semibold uppercase tracking-wide text-stone-500">
                    <th className="px-5 py-3.5">Số HĐ / Ký hiệu</th>
                    <th className="px-4 py-3.5">Ngày lập</th>
                    <th className="px-4 py-3.5">Người mua / Đơn vị</th>
                    <th className="px-4 py-3.5">Mẫu &amp; TT</th>
                    <th className="px-4 py-3.5 text-right">Tổng tiền</th>
                    <th className="px-4 py-3.5 text-center">Trạng thái</th>
                    <th className="px-5 py-3.5 text-right">Thao tác</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-100">
                  {pageItems.map((inv) => (
                    <tr
                      key={inv.id}
                      className={`transition hover:bg-emerald-50/25 ${
                        inv.status === 'Đã hủy' ? 'opacity-65' : ''
                      }`}
                    >
                      <td className="whitespace-nowrap px-5 py-3.5">
                        <p className="font-mono text-xs font-bold text-emerald-800">
                          {inv.invoice_number}
                        </p>
                        <p className="font-mono text-[11px] text-stone-500">
                          {inv.invoice_series} • {inv.lookup_code}
                        </p>
                      </td>
                      <td className="whitespace-nowrap px-4 py-3.5 text-xs text-stone-600">
                        {formatDate(inv.issued_at)}
                      </td>
                      <td className="px-4 py-3.5">
                        <p className="font-semibold text-stone-900">{inv.buyer_name}</p>
                        {(inv.buyer_company || inv.buyer_tax_code || inv.buyer_cccd) && (
                          <p className="mt-0.5 text-xs text-stone-500">
                            {[
                              inv.buyer_company,
                              inv.buyer_tax_code ? `MST: ${inv.buyer_tax_code}` : '',
                              inv.buyer_cccd ? `CCCD: ${inv.buyer_cccd}` : '',
                            ]
                              .filter(Boolean)
                              .join(' • ')}
                          </p>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3.5 text-xs">
                        <span className="inline-flex rounded-full bg-stone-100 px-2 py-0.5 font-mono font-semibold text-stone-700">
                          {inv.invoice_type}
                        </span>
                        <p className="mt-0.5 text-stone-500">{inv.payment_method}</p>
                      </td>
                      <td className="whitespace-nowrap px-4 py-3.5 text-right">
                        <p className="font-bold text-emerald-800">
                          {formatCurrency(inv.total_amount)}
                        </p>
                        {inv.invoice_type === '1C' && inv.vat_amount > 0 && (
                          <p className="text-[11px] text-stone-400">
                            VAT: {formatCurrency(inv.vat_amount)}
                          </p>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3.5 text-center">
                        <span
                          className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ${
                            STATUS_BADGE[inv.status] || STATUS_BADGE['Chờ xuất']
                          }`}
                        >
                          {inv.status}
                        </span>
                        {(inv.provider === 'minvoice' || inv.external_invoice_id) && (
                          <p className="mt-1 text-[10px] font-medium text-sky-700">
                            {inv.provider_sync_status}
                          </p>
                        )}
                        {inv.external_last_error && (
                          <p
                            title={inv.external_last_error}
                            className="mt-0.5 inline-flex max-w-[150px] items-center gap-0.5 truncate text-[10px] text-rose-600"
                          >
                            <AlertCircle className="h-3 w-3 shrink-0" />
                            <span className="truncate">{inv.external_last_error}</span>
                          </p>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-5 py-3.5">
                        <div className="flex items-center justify-end gap-1">
                          {inv.status === 'Chờ xuất' && (
                            isUsbDraftMode && inv.external_invoice_id ? (
                              <>
                                <button
                                  type="button"
                                  disabled={openingPortal}
                                  onClick={() => void handleOpenMinvoicePortal()}
                                  title="Mở cổng M-Invoice để cắm USB Token ký số hóa đơn này"
                                  className="inline-flex items-center gap-1 rounded-lg bg-amber-50 px-2.5 py-1.5 text-xs font-semibold text-amber-800 ring-1 ring-amber-200 hover:bg-amber-100 disabled:opacity-60"
                                >
                                  <ExternalLink className="h-3.5 w-3.5" />
                                  Ký USB
                                </button>
                                <button
                                  type="button"
                                  disabled={busyInvoiceId === inv.id}
                                  onClick={() => void handleSyncMinvoice(inv)}
                                  title="Đồng bộ trạng thái, nội dung & chi tiết từ M-Invoice"
                                  className="inline-flex items-center gap-1 rounded-lg bg-sky-50 px-2.5 py-1.5 text-xs font-semibold text-sky-800 ring-1 ring-sky-200 hover:bg-sky-100 disabled:opacity-50"
                                >
                                  <RefreshCw
                                    className={`h-3.5 w-3.5 ${busyInvoiceId === inv.id ? 'animate-spin' : ''}`}
                                  />
                                  Đồng bộ
                                </button>
                              </>
                            ) : (
                              <button
                                type="button"
                                disabled={busyInvoiceId === inv.id}
                                onClick={() => void handlePublishDraft(inv)}
                                title={
                                  isMinvoiceActive
                                    ? inv.external_invoice_id
                                      ? 'Ký số & gửi CQT trên M-Invoice'
                                      : isUsbDraftMode
                                        ? 'Đẩy hóa đơn lên M-Invoice ở trạng thái Chờ ký (dùng USB Token ký)'
                                        : 'Phát hành hóa đơn lên M-Invoice 2.0'
                                    : 'Phát hành chính thức'
                                }
                                className="inline-flex items-center gap-1 rounded-lg bg-emerald-50 px-2.5 py-1.5 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 disabled:opacity-50"
                              >
                                {busyInvoiceId === inv.id ? (
                                  <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                                ) : inv.external_invoice_id ? (
                                  <PenTool className="h-3.5 w-3.5" />
                                ) : (
                                  <Send className="h-3.5 w-3.5" />
                                )}
                                {busyInvoiceId === inv.id
                                  ? busyActionLabel || 'Đang xử lý...'
                                  : inv.external_invoice_id
                                    ? 'Ký CQT'
                                    : isUsbDraftMode
                                      ? 'Đẩy M-Invoice'
                                      : 'Phát hành'}
                              </button>
                            )
                          )}
                          {(inv.external_invoice_id || inv.external_key_api) &&
                            !(inv.status === 'Chờ xuất' && isUsbDraftMode && inv.external_invoice_id) && (
                            <button
                              type="button"
                              disabled={busyInvoiceId === inv.id}
                              onClick={() => void handleSyncMinvoice(inv)}
                              title="Đồng bộ trạng thái, nội dung & chi tiết từ M-Invoice"
                              className="rounded-lg p-1.5 text-stone-500 hover:bg-sky-50 hover:text-sky-700 disabled:opacity-50"
                            >
                              <RefreshCw
                                className={`h-4 w-4 ${busyInvoiceId === inv.id ? 'animate-spin' : ''}`}
                              />
                            </button>
                          )}
                          {inv.external_invoice_id && (
                            <button
                              type="button"
                              disabled={busyInvoiceId === inv.id}
                              onClick={() => void handleDownloadMinvoicePdf(inv)}
                              title="Xem / Tải PDF chính thức từ M-Invoice"
                              className="rounded-lg p-1.5 text-stone-500 hover:bg-emerald-50 hover:text-emerald-700 disabled:opacity-50"
                            >
                              <FileDown className="h-4 w-4" />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => setPreviewInvoice(inv)}
                            title="Xem & In bản thể hiện"
                            className="rounded-lg p-1.5 text-stone-500 hover:bg-stone-100 hover:text-emerald-700"
                          >
                            <Printer className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            disabled={busyInvoiceId === inv.id}
                            onClick={() => void handleDownloadMinvoiceXml(inv)}
                            title={
                              inv.external_invoice_id
                                ? 'Tải XML chính thức từ M-Invoice'
                                : 'Tải XML chuẩn NĐ123/TT78'
                            }
                            className="rounded-lg p-1.5 text-stone-500 hover:bg-stone-100 hover:text-sky-700 disabled:opacity-50"
                          >
                            <FileCode2 className="h-4 w-4" />
                          </button>
                          {inv.status === 'Đã hủy' &&
                            inv.medical_record_id != null &&
                            !activeInvoiceRecordIds.has(inv.medical_record_id) && (
                              <button
                                type="button"
                                onClick={() => void handleRecreateFromCancelled(inv)}
                                title="Tạo lại — Chuyển ngày khám về Chưa thanh toán để chỉnh sửa"
                                aria-label="Tạo lại"
                                className="rounded-lg p-1.5 text-stone-500 hover:bg-amber-50 hover:text-amber-700"
                              >
                                <RotateCcw className="h-4 w-4" />
                              </button>
                            )}
                          {isManager && inv.status === 'Đã phát hành' && (
                            <button
                              type="button"
                              onClick={() => void handleCancelInvoice(inv)}
                              title="Hủy hóa đơn"
                              className="rounded-lg p-1.5 text-stone-500 hover:bg-rose-50 hover:text-rose-600"
                            >
                              <Ban className="h-4 w-4" />
                            </button>
                          )}
                          {isManager && inv.status === 'Chờ xuất' && (
                            <button
                              type="button"
                              onClick={() => void handleDeleteDraft(inv)}
                              title="Xóa hóa đơn chờ xuất"
                              className="rounded-lg p-1.5 text-stone-500 hover:bg-rose-50 hover:text-rose-600"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Mobile List */}
            <div className="divide-y divide-stone-100 md:hidden">
              {pageItems.map((inv) => (
                <div
                  key={inv.id}
                  className={`space-y-2 p-4 ${inv.status === 'Đã hủy' ? 'opacity-65' : ''}`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="font-mono text-xs font-bold text-emerald-800">
                        {inv.invoice_series} • {inv.invoice_number}
                      </p>
                      <p className="text-sm font-semibold text-stone-900">{inv.buyer_name}</p>
                    </div>
                    <span
                      className={`shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ring-1 ${
                        STATUS_BADGE[inv.status] || STATUS_BADGE['Chờ xuất']
                      }`}
                    >
                      {inv.status}
                    </span>
                  </div>

                  <p className="text-xs text-stone-500">
                    {formatDate(inv.issued_at)} • Mẫu {inv.invoice_type} • {inv.payment_method}
                  </p>

                  <div className="flex items-center justify-between pt-1">
                    <p className="text-sm font-bold text-emerald-800">
                      {formatCurrency(inv.total_amount)}
                    </p>
                    <div className="flex items-center gap-1.5">
                      {inv.status === 'Chờ xuất' && (
                        isUsbDraftMode && inv.external_invoice_id ? (
                          <>
                            <button
                              type="button"
                              disabled={openingPortal}
                              onClick={() => void handleOpenMinvoicePortal()}
                              className="inline-flex items-center gap-1 rounded-lg bg-amber-600 px-2.5 py-1.5 text-xs font-semibold text-white disabled:opacity-60"
                            >
                              <ExternalLink className="h-3.5 w-3.5" />
                              Ký USB
                            </button>
                            <button
                              type="button"
                              disabled={busyInvoiceId === inv.id}
                              onClick={() => void handleSyncMinvoice(inv)}
                              className="inline-flex items-center gap-1 rounded-lg bg-sky-50 px-2.5 py-1.5 text-xs font-semibold text-sky-800"
                            >
                              <RefreshCw
                                className={`h-3.5 w-3.5 ${busyInvoiceId === inv.id ? 'animate-spin' : ''}`}
                              />
                              Đồng bộ
                            </button>
                          </>
                        ) : (
                          <button
                            type="button"
                            disabled={busyInvoiceId === inv.id}
                            onClick={() => void handlePublishDraft(inv)}
                            className="inline-flex items-center gap-1 rounded-lg bg-emerald-700 px-2.5 py-1.5 text-xs font-semibold text-white disabled:opacity-50"
                          >
                            <Send className="h-3.5 w-3.5" />
                            {isUsbDraftMode ? 'Đẩy M-Invoice' : 'Phát hành'}
                          </button>
                        )
                      )}
                      {inv.status === 'Đã hủy' &&
                        inv.medical_record_id != null &&
                        !activeInvoiceRecordIds.has(inv.medical_record_id) && (
                          <button
                            type="button"
                            onClick={() => void handleRecreateFromCancelled(inv)}
                            title="Tạo lại — Chuyển ngày khám về Chưa thanh toán để chỉnh sửa"
                            className="inline-flex items-center gap-1 rounded-lg bg-amber-50 px-2.5 py-1.5 text-xs font-semibold text-amber-800 hover:bg-amber-100"
                          >
                            <RotateCcw className="h-3.5 w-3.5" />
                            Tạo lại
                          </button>
                        )}
                      <button
                        type="button"
                        onClick={() => setPreviewInvoice(inv)}
                        className="inline-flex items-center gap-1 rounded-lg bg-emerald-50 px-2.5 py-1.5 text-xs font-semibold text-emerald-800"
                      >
                        <Printer className="h-3.5 w-3.5" />
                        Xem / In
                      </button>
                      <button
                        type="button"
                        onClick={() => downloadInvoiceXml(inv, inv.invoice_items ?? [])}
                        className="rounded-lg border border-stone-200 p-1.5 text-stone-600"
                      >
                        <Download className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>

            <PaginationBar
              page={page}
              totalPages={totalPages}
              totalItems={filtered.length}
              pageSize={DEFAULT_PAGE_SIZE}
              onPageChange={setPage}
              itemLabel="hóa đơn"
            />
          </>
        )}
      </div>

      {/* Create Invoice Modal */}
      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Lập Hóa đơn điện tử mới"
        subtitle="Hỗ trợ mẫu 2C (Hóa đơn bán hàng) & 1C (Hóa đơn GTGT) theo Nghị định 123/2020/NĐ-CP"
        maxWidthClass="max-w-4xl"
      >
        <form onSubmit={(e) => void handleCreateInvoice(e, false)} className="space-y-5">
          {/* Source Record & Invoice Type */}
          <div className="grid grid-cols-1 gap-4 rounded-xl bg-stone-50 p-4 sm:grid-cols-3">
            <div className="sm:col-span-3">
              <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-stone-600">
                Lấy dữ liệu từ Phiếu chỉ định (tùy chọn)
              </label>
              <select
                value={selectedRecordId}
                onChange={(e) => handleSelectSourceRecord(e.target.value)}
                className="w-full rounded-xl border border-stone-200 bg-white px-3.5 py-2 text-sm outline-none focus:border-emerald-600"
              >
                <option value="">-- Nhập hóa đơn lẻ thủ công --</option>
                {records.map((r) => {
                  const existingInv = invoices.find(
                    (inv) => inv.medical_record_id === r.id && inv.status !== 'Đã hủy'
                  )
                  return (
                    <option key={r.id} value={r.id} disabled={Boolean(existingInv)}>
                      {formatDate(r.visit_date)} — {r.patients?.patient_code}{' '}
                      {r.patients?.full_name} ({formatCurrency(r.total_amount)})
                      {existingInv ? ` — [Đã xuất HĐ ${existingInv.invoice_number}]` : ''}
                    </option>
                  )
                })}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-stone-700">Loại hóa đơn</label>
              <select
                value={invoiceType}
                onChange={(e) => handleInvoiceTypeChange(e.target.value as '2C' | '1C')}
                className="w-full rounded-xl border border-stone-200 bg-white px-3 py-2 text-sm outline-none focus:border-emerald-600"
              >
                {INVOICE_TYPES.map((t) => (
                  <option key={t.value} value={t.value}>
                    {t.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-stone-700">
                Ký hiệu hóa đơn
              </label>
              <input
                type="text"
                required
                value={invoiceSeries}
                onChange={(e) => setInvoiceSeries(e.target.value.toUpperCase())}
                placeholder="VD: 2C26TMQ"
                className="w-full rounded-xl border border-stone-200 bg-white px-3 py-2 font-mono text-sm uppercase outline-none focus:border-emerald-600"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-stone-700">
                Hình thức thanh toán
              </label>
              <select
                value={paymentMethod}
                onChange={(e) =>
                  setPaymentMethod(e.target.value as (typeof INVOICE_PAYMENT_METHODS)[number])
                }
                className="w-full rounded-xl border border-stone-200 bg-white px-3 py-2 text-sm outline-none focus:border-emerald-600"
              >
                {INVOICE_PAYMENT_METHODS.map((pm) => (
                  <option key={pm} value={pm}>
                    {pm}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Buyer Details */}
          <div className="space-y-3">
            <h3 className="text-sm font-bold text-stone-900">1. Thông tin người mua hàng</h3>

            <div>
              <label className="mb-1 block text-xs font-medium text-stone-700">
                Chọn nhanh bệnh nhân (tự điền Họ tên, Số CCCD, SĐT, Địa chỉ)
              </label>
              <PatientSearchSelect
                patients={patients}
                value={buyerForm.patient_id ? String(buyerForm.patient_id) : ''}
                onChange={handleSelectPatientForBuyer}
                placeholder="Tìm bệnh nhân theo tên, mã BN, SĐT hoặc số CCCD..."
              />
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-medium text-stone-700">
                  Họ tên người mua <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={buyerForm.buyer_name}
                  onChange={(e) => handleBuyerNameChange(e.target.value)}
                  placeholder="NGUYỄN VĂN A"
                  className="w-full rounded-xl border border-stone-200 px-3 py-2 text-sm uppercase outline-none focus:border-emerald-600"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-stone-700">
                  Tên đơn vị / Công ty (nếu xuất cho tổ chức)
                </label>
                <input
                  type="text"
                  value={buyerForm.buyer_company}
                  onChange={(e) => setBuyerForm({ ...buyerForm, buyer_company: e.target.value })}
                  placeholder="Công ty TNHH..."
                  className="w-full rounded-xl border border-stone-200 px-3 py-2 text-sm outline-none focus:border-emerald-600"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div>
                <label className="mb-1 block text-xs font-medium text-stone-700">
                  Mã số thuế (người mua)
                </label>
                <input
                  type="text"
                  value={buyerForm.buyer_tax_code}
                  onChange={(e) => setBuyerForm({ ...buyerForm, buyer_tax_code: e.target.value })}
                  placeholder="010xxxxxxx"
                  className="w-full rounded-xl border border-stone-200 px-3 py-2 font-mono text-sm outline-none focus:border-emerald-600"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-stone-700">Số CCCD</label>
                <input
                  type="text"
                  value={buyerForm.buyer_cccd}
                  onChange={(e) => setBuyerForm({ ...buyerForm, buyer_cccd: e.target.value })}
                  placeholder="12 chữ số"
                  className="w-full rounded-xl border border-stone-200 px-3 py-2 font-mono text-sm outline-none focus:border-emerald-600"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-stone-700">
                  Email nhận HĐĐT
                </label>
                <input
                  type="email"
                  value={buyerForm.buyer_email}
                  onChange={(e) => setBuyerForm({ ...buyerForm, buyer_email: e.target.value })}
                  placeholder="khachhang@email.com"
                  className="w-full rounded-xl border border-stone-200 px-3 py-2 text-sm outline-none focus:border-emerald-600"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="sm:col-span-2">
                <label className="mb-1 block text-xs font-medium text-stone-700">Địa chỉ</label>
                <input
                  type="text"
                  value={buyerForm.buyer_address}
                  onChange={(e) => setBuyerForm({ ...buyerForm, buyer_address: e.target.value })}
                  placeholder="Địa chỉ người mua / công ty"
                  className="w-full rounded-xl border border-stone-200 px-3 py-2 text-sm outline-none focus:border-emerald-600"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-stone-700">
                  Số điện thoại
                </label>
                <input
                  type="tel"
                  value={buyerForm.buyer_phone}
                  onChange={(e) => setBuyerForm({ ...buyerForm, buyer_phone: e.target.value })}
                  placeholder="09xx xxx xxx"
                  className="w-full rounded-xl border border-stone-200 px-3 py-2 text-sm outline-none focus:border-emerald-600"
                />
              </div>
            </div>
          </div>

          {/* Line Items */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-stone-900">
                2. Chi tiết hàng hóa, dịch vụ khám chữa bệnh
              </h3>
              <button
                type="button"
                onClick={addLine}
                className="inline-flex items-center gap-1 rounded-lg bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-800 hover:bg-emerald-100"
              >
                <Plus className="h-3.5 w-3.5" />
                Thêm dòng
              </button>
            </div>

            <div className="space-y-2">
              {computedLines.map((line, idx) => (
                <div
                  key={idx}
                  className="grid grid-cols-12 items-end gap-2 rounded-xl border border-stone-200 bg-white p-3"
                >
                  <div className="col-span-12 sm:col-span-4">
                    <label className="mb-1 block text-[11px] font-medium text-stone-500">
                      Tên dịch vụ / thuốc
                    </label>
                    <input
                      type="text"
                      required
                      value={line.item_name}
                      onChange={(e) => updateLine(idx, 'item_name', e.target.value)}
                      placeholder="Tên dịch vụ / thuốc..."
                      className="w-full rounded-lg border border-stone-200 px-2.5 py-1.5 text-xs outline-none focus:border-emerald-600"
                    />
                  </div>
                  <div className="col-span-4 sm:col-span-1">
                    <label className="mb-1 block text-[11px] font-medium text-stone-500">ĐVT</label>
                    <input
                      type="text"
                      value={line.unit}
                      onChange={(e) => updateLine(idx, 'unit', e.target.value)}
                      className="w-full rounded-lg border border-stone-200 px-2 py-1.5 text-xs outline-none focus:border-emerald-600"
                    />
                  </div>
                  <div className="col-span-4 sm:col-span-1">
                    <label className="mb-1 block text-[11px] font-medium text-stone-500">SL</label>
                    <input
                      type="number"
                      min="0.01"
                      step="0.01"
                      value={line.quantity}
                      onChange={(e) => updateLine(idx, 'quantity', e.target.value)}
                      className="w-full rounded-lg border border-stone-200 px-2 py-1.5 text-xs outline-none focus:border-emerald-600"
                    />
                  </div>
                  <div className="col-span-4 sm:col-span-2">
                    <label className="mb-1 block text-[11px] font-medium text-stone-500">
                      Đơn giá (VNĐ)
                    </label>
                    <input
                      type="number"
                      min="0"
                      value={line.unit_price}
                      onChange={(e) => updateLine(idx, 'unit_price', e.target.value)}
                      className="w-full rounded-lg border border-stone-200 px-2 py-1.5 text-xs outline-none focus:border-emerald-600"
                    />
                  </div>
                  {invoiceType === '1C' && (
                    <div className="col-span-6 sm:col-span-2">
                      <label className="mb-1 block text-[11px] font-medium text-stone-500">
                        Thuế suất
                      </label>
                      <select
                        value={line.vat_rate}
                        onChange={(e) => updateLine(idx, 'vat_rate', e.target.value)}
                        className="w-full rounded-lg border border-stone-200 bg-white px-2 py-1.5 text-xs outline-none focus:border-emerald-600"
                      >
                        {VAT_RATES.map((v) => (
                          <option key={v.value} value={v.value}>
                            {v.label}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                  <div
                    className={`${
                      invoiceType === '1C' ? 'col-span-6 sm:col-span-2' : 'col-span-12 sm:col-span-4'
                    } flex items-center justify-between gap-2`}
                  >
                    <div className="text-right">
                      <p className="text-[11px] text-stone-400">Thành tiền</p>
                      <p className="text-xs font-bold text-emerald-800">
                        {formatCurrency(line.lineTotal)}
                      </p>
                    </div>
                    {lines.length > 1 && (
                      <button
                        type="button"
                        onClick={() => removeLine(idx)}
                        className="rounded-lg p-1.5 text-stone-400 hover:bg-rose-50 hover:text-rose-600"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Notes & Summary */}
          <div className="grid grid-cols-1 gap-4 rounded-xl border border-emerald-200/70 bg-emerald-50/40 p-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-stone-700">
                Ghi chú hóa đơn
              </label>
              <textarea
                rows={2}
                value={buyerForm.notes}
                onChange={(e) => setBuyerForm({ ...buyerForm, notes: e.target.value })}
                placeholder="Ghi chú thêm (nếu có)..."
                className="w-full rounded-xl border border-stone-200 bg-white px-3 py-2 text-xs outline-none focus:border-emerald-600"
              />
            </div>

            <div className="space-y-1 text-right text-xs">
              <p className="text-stone-600">
                Cộng tiền hàng: <strong className="text-stone-900">{formatCurrency(draftSubtotal)}</strong>
              </p>
              {invoiceType === '1C' && (
                <p className="text-stone-600">
                  Tiền thuế GTGT: <strong className="text-stone-900">{formatCurrency(draftVat)}</strong>
                </p>
              )}
              <p className="text-base font-extrabold text-emerald-900">
                Tổng thanh toán: {formatCurrency(draftTotal)}
              </p>
              <p className="text-[11px] italic text-stone-600">
                Bằng chữ: {numberToVietnameseWords(draftTotal)}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap justify-end gap-2.5 border-t border-stone-200 pt-4">
            <button
              type="button"
              onClick={() => setCreateOpen(false)}
              className="rounded-xl border border-stone-200 px-4 py-2 text-sm font-medium text-stone-700 hover:bg-stone-50"
            >
              Hủy
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={(e) => void handleCreateInvoice(e, true)}
              className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2 text-sm font-semibold text-emerald-800 hover:bg-emerald-100 disabled:opacity-60"
            >
              Lưu
            </button>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-700 px-5 py-2 text-sm font-semibold text-white hover:bg-emerald-800 disabled:opacity-60"
            >
              <Send className="h-4 w-4" />
              {saving ? 'Đang phát hành...' : 'Phát hành Hóa đơn điện tử'}
            </button>
          </div>
        </form>
      </Modal>

      {/* A4 Preview Modal */}
      <Modal
        open={Boolean(previewInvoice)}
        onClose={() => setPreviewInvoice(null)}
        title={
          previewInvoice
            ? `Bản thể hiện HĐĐT — ${previewInvoice.invoice_series} / ${previewInvoice.invoice_number}`
            : ''
        }
        subtitle={
          previewInvoice
            ? `Trạng thái: ${previewInvoice.status} • ${previewInvoice.provider_sync_status}`
            : ''
        }
        maxWidthClass="max-w-4xl"
      >
        {previewInvoice && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-stone-50 px-4 py-2.5">
              <div className="flex flex-wrap items-center gap-2">
                {previewInvoice.status === 'Chờ xuất' && (
                  <button
                    type="button"
                    disabled={busyInvoiceId === previewInvoice.id}
                    onClick={async () => {
                      await handlePublishDraft(previewInvoice)
                      setPreviewInvoice(null)
                    }}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-sky-700 px-4 py-2 text-xs font-semibold text-white hover:bg-sky-800 disabled:opacity-50"
                  >
                    {busyInvoiceId === previewInvoice.id ? (
                      <RefreshCw className="h-4 w-4 animate-spin" />
                    ) : previewInvoice.external_invoice_id ? (
                      <PenTool className="h-4 w-4" />
                    ) : (
                      <Send className="h-4 w-4" />
                    )}
                    {previewInvoice.external_invoice_id
                      ? 'Ký số & Gửi CQT (M-Invoice)'
                      : isMinvoiceActive
                        ? 'Phát hành lên M-Invoice'
                        : 'Phát hành HĐĐT'}
                  </button>
                )}
                {(previewInvoice.external_invoice_id || previewInvoice.external_key_api) && (
                  <button
                    type="button"
                    disabled={busyInvoiceId === previewInvoice.id}
                    onClick={() => void handleSyncMinvoice(previewInvoice)}
                    title="Đồng bộ trạng thái, thông tin người mua, danh sách dịch vụ & tổng tiền từ M-Invoice"
                    className="inline-flex items-center gap-1.5 rounded-xl border border-sky-200 bg-white px-3.5 py-2 text-xs font-semibold text-sky-800 hover:bg-sky-50 disabled:opacity-50"
                  >
                    <RefreshCw
                      className={`h-4 w-4 ${busyInvoiceId === previewInvoice.id ? 'animate-spin' : ''}`}
                    />
                    Đồng bộ M-Invoice
                  </button>
                )}
                {previewInvoice.external_invoice_id && (
                  <button
                    type="button"
                    disabled={busyInvoiceId === previewInvoice.id}
                    onClick={() => void handleDownloadMinvoicePdf(previewInvoice)}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-800 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-900 disabled:opacity-50"
                  >
                    <FileDown className="h-4 w-4" />
                    PDF chính thức (M-Invoice)
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setPrintInvoice(previewInvoice)}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-700 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-800"
                >
                  <Printer className="h-4 w-4" />
                  In / Lưu PDF (A4)
                </button>
                <button
                  type="button"
                  disabled={busyInvoiceId === previewInvoice.id}
                  onClick={() => void handleDownloadMinvoiceXml(previewInvoice)}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-sky-200 bg-sky-50 px-3.5 py-2 text-xs font-semibold text-sky-800 hover:bg-sky-100 disabled:opacity-50"
                >
                  <FileCode2 className="h-4 w-4" />
                  {previewInvoice.external_invoice_id
                    ? 'Tải XML (M-Invoice)'
                    : 'Tải XML (NĐ123/TT78)'}
                </button>
              </div>
              {previewInvoice.status === 'Đã hủy' &&
                previewInvoice.medical_record_id != null &&
                !activeInvoiceRecordIds.has(previewInvoice.medical_record_id) && (
                  <button
                    type="button"
                    onClick={() => void handleRecreateFromCancelled(previewInvoice)}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2 text-xs font-semibold text-amber-800 hover:bg-amber-100"
                  >
                    <RotateCcw className="h-4 w-4" />
                    Tạo lại (Chuyển Chưa thu phí)
                  </button>
                )}
              {isManager && previewInvoice.status === 'Đã phát hành' && (
                <button
                  type="button"
                  onClick={() => void handleCancelInvoice(previewInvoice)}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-100"
                >
                  <Ban className="h-4 w-4" />
                  Hủy hóa đơn
                </button>
              )}
            </div>

            <InvoicePrintDocument
              invoice={previewInvoice}
              sellerEmail={settings?.seller_email}
            />
          </div>
        )}
      </Modal>

      {/* Dedicated A4 Print Portal */}
      {printInvoice &&
        createPortal(
          <div className="print-prescription-portal print-a4-sheet">
            <InvoicePrintDocument
              invoice={printInvoice}
              sellerEmail={settings?.seller_email}
            />
          </div>,
          document.body
        )}
    </div>
  )
}
