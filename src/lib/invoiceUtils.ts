import type { Invoice, InvoiceItem } from '../types/database'

export const INVOICE_TYPES = [
  { value: '2C', label: 'Hóa đơn bán hàng (Mẫu 2C - Hộ KD / KCT)' },
  { value: '1C', label: 'Hóa đơn GTGT (Mẫu 1C - Có thuế suất)' },
] as const

export const VAT_RATES = [
  { value: 'KCT', label: 'KCT (Không chịu thuế)', percent: 0 },
  { value: '0', label: '0%', percent: 0 },
  { value: '5', label: '5%', percent: 5 },
  { value: '8', label: '8%', percent: 8 },
  { value: '10', label: '10%', percent: 10 },
] as const

export const INVOICE_PAYMENT_METHODS = ['Tiền mặt', 'Chuyển khoản', 'TM/CK'] as const

export const INVOICE_PROVIDERS = [
  { value: 'internal', label: 'Phát hành nội bộ (Bản thể hiện PDF + Xuất XML NĐ123)' },
  { value: 'minvoice', label: 'M-Invoice 2.0 (Tích hợp API trực tiếp)' },
  { value: 'misa', label: 'MISA meInvoice' },
  { value: 'viettel', label: 'Viettel S-Invoice' },
  { value: 'vnpt', label: 'VNPT Invoice' },
  { value: 'easyinvoice', label: 'EasyInvoice (SoftDreams)' },
  { value: 'bkav', label: 'BKAV eHoadon' },
] as const

export const MINVOICE_SANDBOX_URL = 'https://0106026495-999.minvoice.site'
export const MINVOICE_SANDBOX_PORTAL_URL = 'https://staging.minvoice.com.vn/#/'

export const MINVOICE_ISSUE_MODES = [
  {
    value: 'save_draft',
    label: 'Chữ ký số USB Token — Đẩy Chờ ký (/Save)',
    description: 'Đẩy hóa đơn Chờ ký lên M-Invoice để cắm USB Token ký trên cổng M-Invoice rồi đồng bộ CQT về',
  },
  {
    value: 'save_sign',
    label: 'Chữ ký số HSM / Cloud CA — Ký & gửi CQT ngay (/SaveSign)',
    description: 'Tạo, ký số tự động trên máy chủ M-Invoice (yêu cầu HSM/Cloud CA) và gửi thẳng CQT trong 1 bước',
  },
] as const

export function resolveMinvoiceBaseUrl(
  customApiUrl: string | null | undefined,
  isSandbox: boolean,
  sellerTaxCode: string | null | undefined
): string {
  const trimmed = (customApiUrl ?? '').trim().replace(/\/+$/, '')
  if (trimmed) return trimmed
  if (isSandbox) return MINVOICE_SANDBOX_URL
  const cleanMst = (sellerTaxCode ?? '').replace(/[^0-9-]/g, '')
  return cleanMst ? `https://${cleanMst}.minvoice.app` : 'https://<MST>.minvoice.app'
}

export function resolveMinvoicePortalUrl(
  isSandbox: boolean,
  sellerTaxCode: string | null | undefined,
  customApiUrl?: string | null
): string {
  if (isSandbox) return MINVOICE_SANDBOX_PORTAL_URL
  const trimmed = (customApiUrl ?? '').trim().replace(/\/+$/, '')
  if (trimmed) {
    return /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`
  }
  const cleanMst = (sellerTaxCode ?? '').replace(/[^0-9-]/g, '')
  return cleanMst ? `https://${cleanMst}.minvoice.app` : 'https://minvoice.vn'
}

export function getProviderLabel(provider: string): string {
  return INVOICE_PROVIDERS.find((p) => p.value === provider)?.label ?? provider
}

export function getVatPercent(vatRate: string, invoiceType: string): number {
  if (invoiceType !== '1C') return 0
  return VAT_RATES.find((v) => v.value === vatRate)?.percent ?? 0
}

export function calculateInvoiceLine(
  quantity: number,
  unitPrice: number,
  vatRate: string,
  invoiceType: string
) {
  const safeQty = Math.max(0, Number(quantity) || 0)
  const safePrice = Math.max(0, Number(unitPrice) || 0)
  const amountBeforeTax = Math.round(safeQty * safePrice)
  const percent = getVatPercent(vatRate, invoiceType)
  const vatAmount = Math.round((amountBeforeTax * percent) / 100)
  const lineTotal = amountBeforeTax + vatAmount
  return { amountBeforeTax, vatAmount, lineTotal }
}

export function generateLookupCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
  let out = 'MQ'
  for (let i = 0; i < 8; i++) {
    out += chars.charAt(Math.floor(Math.random() * chars.length))
  }
  return out
}

const DIGITS = ['không', 'một', 'hai', 'ba', 'bốn', 'năm', 'sáu', 'bảy', 'tám', 'chín']

function readThreeDigits(num: number, showZeroHundred: boolean): string {
  const hundred = Math.floor(num / 100)
  const ten = Math.floor((num % 100) / 10)
  const unit = num % 10
  const parts: string[] = []

  if (hundred > 0 || showZeroHundred) {
    parts.push(`${DIGITS[hundred]} trăm`)
  }

  if (ten > 1) {
    parts.push(`${DIGITS[ten]} mươi`)
    if (unit === 1) parts.push('mốt')
    else if (unit === 4) parts.push('tư')
    else if (unit === 5) parts.push('lăm')
    else if (unit > 0) parts.push(DIGITS[unit])
  } else if (ten === 1) {
    parts.push('mười')
    if (unit === 5) parts.push('lăm')
    else if (unit > 0) parts.push(DIGITS[unit])
  } else if (unit > 0) {
    if (hundred > 0 || showZeroHundred) {
      parts.push('lẻ')
    }
    parts.push(DIGITS[unit])
  }

  return parts.join(' ')
}

export function numberToVietnameseWords(amount: number): string {
  const rounded = Math.round(Math.abs(amount || 0))
  if (rounded === 0) return 'Không đồng chẵn.'

  const units = ['', 'nghìn', 'triệu', 'tỷ', 'nghìn tỷ', 'triệu tỷ']
  const groups: number[] = []
  let n = rounded
  while (n > 0) {
    groups.push(n % 1000)
    n = Math.floor(n / 1000)
  }

  const words: string[] = []
  for (let i = groups.length - 1; i >= 0; i--) {
    const g = groups[i]
    if (g > 0) {
      const showZeroHundred = i < groups.length - 1
      const groupWords = readThreeDigits(g, showZeroHundred)
      const suffix = units[i] ? ` ${units[i]}` : ''
      words.push(`${groupWords}${suffix}`)
    }
  }

  const sentence = `${words.join(' ').trim()} đồng chẵn.`
  return sentence.charAt(0).toUpperCase() + sentence.slice(1)
}

function escapeXml(value: string | number | null | undefined): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
}

/**
 * Generates standard Vietnamese e-Invoice XML (Nghị định 123/2020/NĐ-CP & Thông tư 78/2021/TT-BTC)
 */
export function generateInvoiceXml(invoice: Invoice, items: InvoiceItem[]): string {
  const issuedDate = invoice.issued_at.slice(0, 10)
  const formNo = invoice.invoice_type === '1C' ? '1' : '2'
  const invoiceTitle =
    invoice.invoice_type === '1C' ? 'HÓA ĐƠN GIÁ TRỊ GIA TĂNG' : 'HÓA ĐƠN BÁN HÀNG'
  const paymentCode =
    invoice.payment_method === 'Tiền mặt'
      ? 'TM'
      : invoice.payment_method === 'Chuyển khoản'
        ? 'CK'
        : 'TM/CK'

  const itemsXml = items
    .map((item, idx) => {
      const vatTag =
        invoice.invoice_type === '1C'
          ? `\n          <TSuat>${escapeXml(item.vat_rate === 'KCT' ? 'KCT' : `${item.vat_rate}%`)}</TSuat>`
          : ''
      return `        <HHDVu>
          <TChat>1</TChat>
          <STT>${idx + 1}</STT>
          <MHHDVu>${escapeXml(item.item_code || '')}</MHHDVu>
          <THHDVu>${escapeXml(item.item_name)}</THHDVu>
          <DVTinh>${escapeXml(item.unit)}</DVTinh>
          <SLuong>${escapeXml(item.quantity)}</SLuong>
          <DGia>${escapeXml(item.unit_price)}</DGia>
          <ThTien>${escapeXml(item.amount_before_tax)}</ThTien>${vatTag}
        </HHDVu>`
    })
    .join('\n')

  return `<?xml version="1.0" encoding="UTF-8"?>
<HDon>
  <DLHDon Id="ID1">
    <TTChung>
      <PBan>2.0.1</PBan>
      <THDon>${escapeXml(invoiceTitle)}</THDon>
      <KHMSHDon>${formNo}</KHMSHDon>
      <KHHDon>${escapeXml(invoice.invoice_series)}</KHHDon>
      <SHDon>${escapeXml(invoice.invoice_number)}</SHDon>
      <NLap>${escapeXml(issuedDate)}</NLap>
      <DVTTe>VND</DVTTe>
      <TGia>1</TGia>
      <HTTToan>${escapeXml(paymentCode)}</HTTToan>
      <MTCuu>${escapeXml(invoice.lookup_code)}</MTCuu>
      ${invoice.cqt_code ? `<MCCQT>${escapeXml(invoice.cqt_code)}</MCCQT>` : ''}
    </TTChung>
    <NDHDon>
      <NBan>
        <Ten>${escapeXml(invoice.seller_name)}</Ten>
        <MST>${escapeXml(invoice.seller_tax_code || '')}</MST>
        <DChi>${escapeXml(invoice.seller_address || '')}</DChi>
        <SDThoai>${escapeXml(invoice.seller_phone || '')}</SDThoai>
        <STKNHang>${escapeXml(invoice.seller_bank_account || '')}</STKNHang>
        <TNHang>${escapeXml(invoice.seller_bank_name || '')}</TNHang>
      </NBan>
      <NMua>
        <Ten>${escapeXml(invoice.buyer_company || '')}</Ten>
        <MST>${escapeXml(invoice.buyer_tax_code || '')}</MST>
        <DChi>${escapeXml(invoice.buyer_address || '')}</DChi>
        <HVTNMHang>${escapeXml(invoice.buyer_name)}</HVTNMHang>
        <CCCDan>${escapeXml(invoice.buyer_cccd || '')}</CCCDan>
        <SDThoai>${escapeXml(invoice.buyer_phone || '')}</SDThoai>
        <DCTDTu>${escapeXml(invoice.buyer_email || '')}</DCTDTu>
      </NMua>
      <DSHHDVu>
${itemsXml}
      </DSHHDVu>
      <TToan>
        <TgTCThue>${escapeXml(invoice.subtotal)}</TgTCThue>
        <TgTThue>${escapeXml(invoice.vat_amount)}</TgTThue>
        <TgTTTBSo>${escapeXml(invoice.total_amount)}</TgTTTBSo>
        <TgTTTBChu>${escapeXml(numberToVietnameseWords(invoice.total_amount))}</TgTTTBChu>
      </TToan>
    </NDHDon>
  </DLHDon>
</HDon>`
}

export function downloadInvoiceXml(invoice: Invoice, items: InvoiceItem[]): void {
  const xml = generateInvoiceXml(invoice, items)
  const blob = new Blob([xml], { type: 'application/xml;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = `HDDT_${invoice.invoice_series}_${invoice.invoice_number}.xml`
  document.body.appendChild(link)
  link.click()
  document.body.removeChild(link)
  URL.revokeObjectURL(url)
}

function csvCell(value: string | number | null | undefined): string {
  const raw = String(value ?? '')
  return `"${raw.replace(/"/g, '""')}"`
}

export function exportInvoicesCsv(invoices: Invoice[]): void {
  const headers = [
    'Loại HĐ',
    'Ký hiệu',
    'Số hóa đơn',
    'Ngày lập',
    'Trạng thái',
    'Mã tra cứu',
    'Người mua',
    'Đơn vị / Công ty',
    'MST người mua',
    'CCCD',
    'Thanh toán',
    'Tiền hàng',
    'Tiền thuế GTGT',
    'Tổng thanh toán',
    'Nhà cung cấp HĐĐT',
    'Đồng bộ CQT',
  ]

  const rows = invoices.map((inv) =>
    [
      inv.invoice_type,
      inv.invoice_series,
      inv.invoice_number,
      inv.issued_at.slice(0, 10),
      inv.status,
      inv.lookup_code,
      inv.buyer_name,
      inv.buyer_company || '',
      inv.buyer_tax_code || '',
      inv.buyer_cccd || '',
      inv.payment_method,
      inv.subtotal,
      inv.vat_amount,
      inv.total_amount,
      getProviderLabel(inv.provider),
      inv.provider_sync_status,
    ]
      .map(csvCell)
      .join(',')
  )

  const bom = '\uFEFF'
  const csvContent = bom + [headers.map(csvCell).join(','), ...rows].join('\r\n')
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = `BangKe_HoaDonDienTu_${new Date().toISOString().slice(0, 10)}.csv`
  document.body.appendChild(link)
  link.click()
  document.body.removeChild(link)
  URL.revokeObjectURL(url)
}
