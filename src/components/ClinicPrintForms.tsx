import { useMemo } from 'react'
import QRCode from 'qrcode'
import { formatDate } from '../lib/format'
import { numberToVietnameseWords } from '../lib/invoiceUtils'
import { findMatchingSignature, useDoctorSignatures } from '../lib/signatureUtils'
import {
  buildVietQrPayload,
  resolveBankBin,
  sanitizeTransferDescription,
} from '../lib/vietQr'
import type {
  Clinic,
  MedicalRecord,
  Patient,
  PillPrescriptionItem,
  PrescriptionItem,
  Profile,
  RecordTreatment,
} from '../types/database'

export interface PrintableMedicalRecord extends MedicalRecord {
  patients: Pick<
    Patient,
    | 'full_name'
    | 'patient_code'
    | 'phone'
    | 'constitution'
    | 'date_of_birth'
    | 'gender'
    | 'address'
    | 'cccd'
    | 'bhyt_number'
    | 'tax_code'
    | 'company_name'
    | 'company_address'
  > | null
  prescription_items: PrescriptionItem[]
  pill_prescription_items: PillPrescriptionItem[]
  record_treatments: RecordTreatment[]
}

export type PrescriptionPrintCategory = 'decoction' | 'single_herbs' | 'pills'

interface PrintProps {
  record: PrintableMedicalRecord
  clinic: Clinic | null
  profile: Profile | null
  isAdmissionDay?: boolean
  invoiceLookupCode?: string | null
  bankAccount?: string | null
  bankName?: string | null
}

interface PrescriptionPrintProps extends PrintProps {
  category: PrescriptionPrintCategory
  chartNumber?: string | null
  diagnosisOverride?: string | null
}

function formatDotNumber(amount: number): string {
  return new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 0 }).format(Math.round(amount || 0))
}

function formatCommaNumber(amount: number): string {
  return new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 }).format(Math.round(amount || 0))
}

function formatPatientCodeWithBN(code: string | null | undefined): string {
  const clean = (code ?? '').trim()
  if (!clean) return ''
  return clean.toUpperCase().startsWith('BN') ? clean.toUpperCase() : `BN${clean}`
}

function formatVisitCode(visitDate: string, recordId: number): string {
  const d = new Date(visitDate)
  const yy = String(d.getFullYear()).slice(-2)
  const mm = String(d.getMonth() + 1).padStart(2, '0')
  const dd = String(d.getDate()).padStart(2, '0')
  return `${yy}${mm}${dd}${String(recordId).padStart(4, '0')}`
}

function formatReceiptCode(visitDate: string, recordId: number, paymentMethod: string): string {
  const prefix = paymentMethod === 'Chuyển khoản' ? 'BLCK' : 'BLTM'
  return `${prefix}${formatVisitCode(visitDate, recordId)}`
}

function buildDefaultTransferContent(
  patientName: string | null | undefined,
  receiptCode: string
): string {
  const cleanCode = sanitizeTransferDescription(receiptCode, 24)
  const maxNameLen = Math.max(8, 50 - cleanCode.length - 1)
  const cleanName = sanitizeTransferDescription(patientName || 'KHACH LE', maxNameLen)
  return `${cleanName} ${cleanCode}`.trim()
}

function formatVietnameseWordsPlain(amount: number): string {
  return numberToVietnameseWords(amount).replace(/\s+chẵn\.?$/i, '').replace(/\.$/, '')
}

function getYearOfBirth(dob: string | null | undefined): string {
  if (!dob) return ''
  const d = new Date(dob)
  if (Number.isNaN(d.getTime())) return ''
  return String(d.getFullYear())
}

function VectorQrCode({ value, size = 104 }: { value: string; size?: number }) {
  const modules = useMemo(() => {
    try {
      const qr = QRCode.create(value || 'PK-YHCT-MINH-QUAN', { errorCorrectionLevel: 'M' })
      const count = qr.modules.size
      const cells: { x: number; y: number }[] = []
      for (let y = 0; y < count; y++) {
        for (let x = 0; x < count; x++) {
          if (qr.modules.get(x, y)) {
            cells.push({ x, y })
          }
        }
      }
      return { count, cells }
    } catch {
      return { count: 21, cells: [] }
    }
  }, [value])

  const quiet = 2
  const viewSize = modules.count + quiet * 2

  return (
    <svg
      width={size}
      height={size}
      viewBox={`0 0 ${viewSize} ${viewSize}`}
      shapeRendering="crispEdges"
      className="block border border-black bg-white"
    >
      <rect width={viewSize} height={viewSize} fill="#ffffff" />
      {modules.cells.map((c, idx) => (
        <rect
          key={idx}
          x={c.x + quiet}
          y={c.y + quiet}
          width={1}
          height={1}
          fill="#000000"
        />
      ))}
    </svg>
  )
}

/**
 * Mẫu 1 (Image 2): PHIẾU CHỈ ĐỊNH THỦ THUẬT (Khổ A5 dọc, Times New Roman, không có QR)
 */
export function IndicationSlipPrint({ record, clinic, profile }: PrintProps) {
  const signatures = useDoctorSignatures(clinic?.id)
  const visitDate = new Date(record.visit_date)
  const day = String(visitDate.getDate()).padStart(2, '0')
  const month = String(visitDate.getMonth() + 1).padStart(2, '0')
  const year = visitDate.getFullYear()

  const clinicName = (
    clinic?.name ||
    profile?.clinic_name ||
    'PHÒNG CHẨN TRỊ Y HỌC CỔ TRUYỀN MINH QUÂN'
  ).toUpperCase()
  const clinicAddress = clinic?.address || '138, Đường 234, Xã Bình Chánh, TP. Hồ Chí Minh'
  const clinicPhone = clinic?.phone || '0358404079'

  const patient = record.patients
  const visitCode = formatVisitCode(record.visit_date, record.id)
  const patientCodeDisplay = formatPatientCodeWithBN(patient?.patient_code)

  const rows: {
    name: string
    notes?: string | null
    qty: number | string
    unit: string
    unitPrice: number
    total: number
  }[] = []

  for (const rt of record.record_treatments ?? []) {
    const qty = Math.max(1, Number(rt.sessions) || 1)
    const unitPrice = Math.max(0, Number(rt.unit_price) || 0)
    rows.push({
      name: rt.treatment_name,
      notes: rt.notes,
      qty,
      unit: 'lần',
      unitPrice,
      total: qty * unitPrice,
    })
  }

  if (rows.length === 0 && Number(record.consultation_fee) > 0) {
    rows.push({
      name: 'Khám Y học cổ truyền',
      qty: 1,
      unit: 'lần',
      unitPrice: Number(record.consultation_fee),
      total: Number(record.consultation_fee),
    })
  }

  const grandTotal = rows.reduce((sum, r) => sum + r.total, 0)
  const doctorDisplayName = record.doctor_name?.trim() || profile?.full_name || ''
  const doctorSignature = findMatchingSignature(signatures, {
    name: doctorDisplayName,
    profileId: profile?.id,
    allowDefaultWhenBlank: true,
  })
  const printedDoctorName = doctorDisplayName || doctorSignature?.doctor_name || ''

  return (
    <div className="print-doc leading-tight">
      {/* Compact Header (no QR code) */}
      <div className="flex items-start justify-between gap-2 text-[10.5px] leading-tight">
        <div className="min-w-0 flex-1 space-y-0.5">
          <p className="uppercase">SỞ Y TẾ TP. HỒ CHÍ MINH</p>
          <p className="text-[11.5px] font-bold uppercase">{clinicName}</p>
          <p>
            Địa chỉ: {clinicAddress} • ĐT: {clinicPhone}
          </p>
        </div>
        <div className="shrink-0 space-y-0.5 text-right">
          <p>Mã LK: {visitCode}</p>
          <p>Mã BN: {patientCodeDisplay}</p>
        </div>
      </div>

      {/* Title */}
      <h1 className="my-1.5 text-center text-[15px] font-bold uppercase tracking-wide">
        PHIẾU CHỈ ĐỊNH THỦ THUẬT
      </h1>

      {/* Compact Patient Information */}
      <div className="mb-2 space-y-0.5 border-y border-dotted border-black py-1 text-[11px] leading-tight">
        <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
          <span>
            Họ tên BN: <strong className="uppercase">{patient?.full_name || '—'}</strong>
          </span>
          <span>Ngày sinh: {patient?.date_of_birth ? formatDate(patient.date_of_birth) : '—'}</span>
          <span>Giới tính: {patient?.gender || '—'}</span>
        </div>

        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5">
          <span>SĐT: {patient?.phone || '—'}</span>
          <span>Phòng: {record.room || 'PK01'}</span>
        </div>

        {patient?.address && <p>Địa chỉ: {patient.address}</p>}
        <p>Chẩn đoán: {record.tcm_diagnosis || '—'}</p>
      </div>

      {/* Procedure / Indication Table */}
      <table className="w-full border-collapse border border-black text-[11px]">
        <thead>
          <tr>
            <th className="w-8 border border-black px-1 py-1 text-center font-bold">STT</th>
            <th className="border border-black px-1.5 py-1 text-center font-bold">
              Tên thủ thuật
            </th>
            <th className="w-9 border border-black px-1 py-1 text-center font-bold">SL</th>
            <th className="w-12 border border-black px-1 py-1 text-center font-bold">ĐVT</th>
            <th className="w-18 border border-black px-1.5 py-1 text-center font-bold">Đơn giá</th>
            <th className="w-22 border border-black px-1.5 py-1 text-center font-bold">
              Thành tiền
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r, idx) => (
            <tr key={idx}>
              <td className="border border-black px-1 py-1 text-center">{idx + 1}</td>
              <td className="border border-black px-1.5 py-1 text-left">
                <span>{r.name}</span>
                {r.notes && (
                  <span className="block text-[10px] italic text-stone-700">({r.notes})</span>
                )}
              </td>
              <td className="border border-black px-1 py-1 text-center">{r.qty}</td>
              <td className="border border-black px-1 py-1 text-center">{r.unit}</td>
              <td className="border border-black px-1.5 py-1 text-right">
                {formatCommaNumber(r.unitPrice)}
              </td>
              <td className="border border-black px-1.5 py-1 text-right">
                {formatCommaNumber(r.total)}
              </td>
            </tr>
          ))}
          <tr>
            <td className="border border-black px-1 py-1" />
            <td colSpan={4} className="border border-black px-1.5 py-1 text-left font-bold">
              Tổng cộng:
            </td>
            <td className="border border-black px-1.5 py-1 text-right font-bold">
              {formatCommaNumber(grandTotal)}
            </td>
          </tr>
        </tbody>
      </table>

      {record.notes && (
        <p className="mt-1.5 text-[10.5px]">
          <strong>Lời dặn:</strong> {record.notes}
        </p>
      )}

      {/* Date & Signatures */}
      <div className="mt-2.5 grid grid-cols-2 text-center text-[11px] leading-tight">
        <div>
          <p className="invisible italic">&nbsp;</p>
          <p className="mt-0.5 font-bold">Bệnh nhân</p>
          <p className="text-[10.5px] italic">(Ký, ghi rõ họ tên)</p>
        </div>
        <div>
          <p className="italic">
            Ngày {day} tháng {month} năm {year}
          </p>
          <p className="mt-0.5 font-bold">Y/Bác sĩ điều trị</p>
          <p className="text-[10.5px] italic">(Ký, họ tên)</p>
          <div className="my-0.5 flex h-12 items-center justify-center">
            {doctorSignature && (
              <img
                src={doctorSignature.signature_data_url}
                alt={`Chữ ký ${printedDoctorName}`}
                className="max-h-11 max-w-[150px] object-contain mix-blend-multiply"
              />
            )}
          </div>
          {printedDoctorName && <p className="font-bold">{printedDoctorName}</p>}
        </div>
      </div>
    </div>
  )
}

/**
 * Mẫu 2 (Image 1): PHIẾU THANH TOÁN (Khổ A5 dọc, Times New Roman, có QR Tra cứu hóa đơn)
 */
export function PaymentReceiptPrint({
  record,
  clinic,
  profile,
  isAdmissionDay = true,
  invoiceLookupCode,
  bankAccount,
  bankName,
}: PrintProps) {
  const signatures = useDoctorSignatures(clinic?.id)
  const visitDate = new Date(record.visit_date)
  const day = String(visitDate.getDate()).padStart(2, '0')
  const month = String(visitDate.getMonth() + 1).padStart(2, '0')
  const year = visitDate.getFullYear()

  const clinicName = (
    clinic?.name ||
    profile?.clinic_name ||
    'PHÒNG CHẨN TRỊ Y HỌC CỔ TRUYỀN MINH QUÂN'
  ).toUpperCase()
  const clinicAddress = clinic?.address || '138, Đường 234, Xã Bình Chánh, TP. Hồ Chí Minh'
  const clinicPhone = clinic?.phone || '0358404079'

  const patient = record.patients
  const paymentMethod = record.payment_method || 'Tiền mặt'
  const receiptCode = formatReceiptCode(record.visit_date, record.id, paymentMethod)
  const patientCodeDisplay = formatPatientCodeWithBN(patient?.patient_code)

  const hasExamTreatmentRow = (record.record_treatments ?? []).some((rt) =>
    (rt.treatment_name || '').trim().toLowerCase().startsWith('khám ')
  )
  const consultFee = Math.max(0, Number(record.consultation_fee) || 0)

  const rows: {
    name: string
    qty: number | string
    unit: string
    unitPrice: number
    total: number
  }[] = []

  // Phí khám chỉ tính 1 lần vào ngày nhận bệnh
  if ((isAdmissionDay || consultFee > 0) && !hasExamTreatmentRow) {
    rows.push({
      name: 'Khám Y học cổ truyền',
      qty: 1,
      unit: 'Lần',
      unitPrice: consultFee,
      total: consultFee,
    })
  }

  for (const rt of record.record_treatments ?? []) {
    const qty = Math.max(1, Number(rt.sessions) || 1)
    const unitPrice = Math.max(0, Number(rt.unit_price) || 0)
    rows.push({
      name: rt.treatment_name,
      qty,
      unit: 'Lần',
      unitPrice,
      total: qty * unitPrice,
    })
  }

  if (record.prescription_items.length > 0 && Number(record.dosage_days) > 0) {
    const perDay = Math.round(
      record.prescription_items.reduce(
        (sum, h) => sum + Number(h.dosage_grams || 0) * Number(h.unit_price || 0),
        0
      )
    )
    const qty = Number(record.dosage_days)
    rows.push({
      name: record.formula_name
        ? `Thuốc thang (${record.formula_name})`
        : 'Thuốc thang Đông y',
      qty,
      unit: 'Thang',
      unitPrice: perDay,
      total: qty * perDay,
    })
  }

  for (const pill of record.pill_prescription_items ?? []) {
    const parsedQty = parseFloat(pill.quantity)
    const qty = Number.isFinite(parsedQty) && parsedQty > 0 ? parsedQty : 1
    const unitText = pill.quantity.replace(/^[0-9.,\s]+/, '').trim() || 'Hộp'
    const unitPrice = Math.max(0, Number(pill.unit_price) || 0)
    rows.push({
      name: pill.medicine_name,
      qty,
      unit: unitText,
      unitPrice,
      total: Math.round(qty * unitPrice),
    })
  }

  const grandTotal = rows.reduce((sum, r) => sum + r.total, 0)
  const isPaid = record.payment_status === 'Đã thanh toán'
  const isBankTransfer = paymentMethod.toLowerCase().includes('chuyển khoản')
  const lookupCode = invoiceLookupCode || record.pharmacy_qr_token || receiptCode
  const lookupUrl = `${window.location.origin}/?tra-cuu=${encodeURIComponent(lookupCode)}`
  const transferContent = buildDefaultTransferContent(patient?.full_name, receiptCode)
  const resolvedBankBin = resolveBankBin(bankName)
  const vietQrPayload =
    isBankTransfer && !isPaid && resolvedBankBin && bankAccount?.trim()
      ? buildVietQrPayload({
        bankBin: resolvedBankBin,
        accountNumber: bankAccount,
        amount: grandTotal,
        description: transferContent,
      })
      : null
  const qrPayload = isBankTransfer ? (isPaid ? lookupUrl : vietQrPayload) : null
  const cashierName = profile?.full_name?.trim() || record.doctor_name?.trim() || ''
  const cashierSignature = findMatchingSignature(signatures, {
    name: cashierName,
    profileId: profile?.id,
    allowDefaultWhenBlank: true,
  })
  const printedCashierName = cashierName || cashierSignature?.doctor_name || ''
  const patientAddr = (patient?.company_address || patient?.address || '').trim()

  return (
    <div className="print-doc leading-tight">
      {/* Compact Header */}
      <div className="space-y-0.5 text-[10.5px] leading-tight">
        <p className="text-[11.5px] font-bold uppercase">{clinicName}</p>
        <p>
          Địa chỉ: {clinicAddress} • ĐT: {clinicPhone}
        </p>
      </div>

      {/* Centered Title & Codes */}
      <div className="my-1.5 text-center">
        <h1 className="text-[15px] font-bold uppercase tracking-wide">PHIẾU THANH TOÁN</h1>
        <p className="mt-0.5 text-[10.5px]">
          Chứng từ số: <strong>{receiptCode}</strong> • Mã BN: <strong>{patientCodeDisplay}</strong>
        </p>
      </div>

      {/* Compact Patient & Company Info */}
      <div className="mb-2 space-y-0.5 border-y border-dotted border-black py-1 text-[11px] leading-tight">
        <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
          <span>
            Họ tên BN: <strong className="uppercase">{patient?.full_name || '—'}</strong>
          </span>
          <span>Năm sinh: {getYearOfBirth(patient?.date_of_birth) || '—'}</span>
          <span>Giới tính: {patient?.gender || '—'}</span>
        </div>
        {patientAddr && <p>Địa chỉ: {patientAddr}</p>}
        {(patient?.company_name || patient?.tax_code) && (
          <div className="flex flex-wrap items-baseline gap-x-4 gap-y-0.5">
            {patient?.company_name && <span>Đơn vị: {patient.company_name}</span>}
            {patient?.tax_code && <span>MST: {patient.tax_code}</span>}
          </div>
        )}
      </div>

      {/* Payment Table */}
      <table className="w-full border-collapse border border-black text-[11px]">
        <thead>
          <tr>
            <th className="w-8 border border-black px-1 py-1 text-center font-bold">STT</th>
            <th className="border border-black px-1.5 py-1 text-left font-bold">Nội dung</th>
            <th className="w-9 border border-black px-1 py-1 text-center font-bold">SL</th>
            <th className="w-12 border border-black px-1 py-1 text-center font-bold">ĐVT</th>
            <th className="w-18 border border-black px-1.5 py-1 text-right font-bold">Đơn giá</th>
            <th className="w-22 border border-black px-1.5 py-1 text-right font-bold">
              Thành tiền
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r, idx) => (
            <tr key={idx}>
              <td className="border border-black px-1 py-1 text-center">{idx + 1}</td>
              <td className="border border-black px-1.5 py-1 text-left">{r.name}</td>
              <td className="border border-black px-1 py-1 text-center">{r.qty}</td>
              <td className="border border-black px-1 py-1 text-center">{r.unit}</td>
              <td className="border border-black px-1.5 py-1 text-right">
                {formatDotNumber(r.unitPrice)}
              </td>
              <td className="border border-black px-1.5 py-1 text-right">
                {formatDotNumber(r.total)}
              </td>
            </tr>
          ))}
          <tr>
            <td className="border border-black px-1 py-1" />
            <td colSpan={4} className="border border-black px-1.5 py-1 text-left font-bold">
              Tổng cộng:
            </td>
            <td className="border border-black px-1.5 py-1 text-right font-bold">
              {formatDotNumber(grandTotal)}
            </td>
          </tr>
        </tbody>
      </table>

      {/* Compact Payment Summary */}
      <div className="mt-1.5 space-y-0.5 text-[11px] leading-tight">
        <div className="flex flex-wrap items-baseline justify-between gap-x-4">
          <span>
            Phương thức thanh toán: <strong>{paymentMethod}</strong>
          </span>
          <span className="font-bold">Tổng tiền thu: {formatDotNumber(grandTotal)} đ</span>
        </div>
        <p className="italic">Bằng chữ: {formatVietnameseWordsPlain(grandTotal)}</p>
        {record.notes && <p>Ghi chú: {record.notes}</p>}
      </div>

      {/* Bottom QR Code (only for Chuyển khoản) & Cashier Signature */}
      <div
        className={`mt-2.5 flex items-start gap-4 ${isBankTransfer ? 'justify-between' : 'justify-end'
          }`}
      >
        {isBankTransfer && (
          <div className="flex max-w-[180px] flex-col items-center text-center">
            {qrPayload ? (
              <VectorQrCode value={qrPayload} size={88} />
            ) : (
              <div className="flex h-[88px] w-[88px] items-center justify-center border border-dashed border-black px-1.5 text-center text-[9.5px] leading-tight">
                Chưa cấu hình TK ngân hàng
              </div>
            )}
            <p className="mt-1 text-[10px] italic">
              {isPaid ? 'Tra cứu hóa đơn' : 'Quét mã chuyển khoản'}
            </p>
            {!isPaid && qrPayload && (
              <p className="mt-0.5 text-[9px] leading-tight">ND: {transferContent}</p>
            )}
          </div>
        )}

        <div className="mr-2 text-center text-[11px] leading-tight">
          <p>
            Ngày {day} tháng {month} năm {year}
          </p>
          <p className="mt-0.5 font-bold">Người thu tiền</p>
          <div className="my-0.5 flex h-12 items-center justify-center">
            {cashierSignature && (
              <img
                src={cashierSignature.signature_data_url}
                alt={`Chữ ký ${printedCashierName}`}
                className="max-h-11 max-w-[150px] object-contain mix-blend-multiply"
              />
            )}
          </div>
          <p className="font-bold">{printedCashierName}</p>
        </div>
      </div>
    </div>
  )
}

/**
 * Mẫu 3: ĐƠN THUỐC RIÊNG (Khổ A5 dọc, Times New Roman — theo chuẩn mẫu Đơn thuốc YHCT/dược liệu)
 * Tách riêng cho từng loại:
 *  - 'decoction': Bài thuốc thang
 *  - 'single_herbs': Vị thuốc riêng lẻ
 *  - 'pills': Thuốc thành phẩm
 */
export function PrescriptionSlipPrint({
  record,
  clinic,
  profile,
  category,
  chartNumber,
  diagnosisOverride,
}: PrescriptionPrintProps) {
  const signatures = useDoctorSignatures(clinic?.id)
  const visitDate = new Date(record.visit_date)
  const validDate = !Number.isNaN(visitDate.getTime())
  const hh = validDate ? String(visitDate.getHours()).padStart(2, '0') : '__'
  const mm = validDate ? String(visitDate.getMinutes()).padStart(2, '0') : '__'
  const day = validDate ? String(visitDate.getDate()).padStart(2, '0') : '__'
  const month = validDate ? String(visitDate.getMonth() + 1).padStart(2, '0') : '__'
  const year = validDate ? String(visitDate.getFullYear()) : '____'

  const clinicName = (
    clinic?.name ||
    profile?.clinic_name ||
    'PHÒNG CHẨN TRỊ Y HỌC CỔ TRUYỀN MINH QUÂN'
  ).toUpperCase()
  const clinicAddress = clinic?.address || '138, Đường 234, Xã Bình Chánh, TP. Hồ Chí Minh'
  const clinicPhone = clinic?.phone || '0358404079'
  const facilityPrefix = (clinic?.code || '79001').replace(/[^A-Z0-9]/gi, '').toUpperCase().slice(0, 5) || '79001'

  const patient = record.patients
  const visitCode = formatVisitCode(record.visit_date, record.id)
  const typeSuffix = category === 'decoction' ? 'T' : category === 'single_herbs' ? 'V' : 'Y'
  const prescriptionCode = `${facilityPrefix}${visitCode}-${typeSuffix}`
  const qrToken = (record.pharmacy_qr_token || String(record.id)).trim().toUpperCase()
  const pharmacyQrPayload = `${window.location.origin}/?phat-thuoc=${encodeURIComponent(
    `${qrToken}-${typeSuffix}`
  )}`

  const vitalWeight =
    record.vital_signs &&
      typeof record.vital_signs === 'object' &&
      !Array.isArray(record.vital_signs) &&
      'weight' in record.vital_signs &&
      typeof (record.vital_signs as Record<string, unknown>).weight === 'string'
      ? ((record.vital_signs as Record<string, unknown>).weight as string).trim()
      : ''

  const diagnosisText = (diagnosisOverride && diagnosisOverride.trim()) || record.tcm_diagnosis || ''

  const doctorDisplayName = record.doctor_name?.trim() || profile?.full_name || ''
  const doctorSignature = findMatchingSignature(signatures, {
    name: doctorDisplayName,
    profileId: profile?.id,
    allowDefaultWhenBlank: true,
  })
  const printedDoctorName = doctorDisplayName || doctorSignature?.doctor_name || ''

  const subtitle =
    category === 'decoction'
      ? '(Dành cho kê đơn thuốc cổ truyền, thuốc dược liệu — Bài thuốc thang)'
      : category === 'single_herbs'
        ? '(Dành cho kê đơn thuốc cổ truyền, thuốc dược liệu — Vị thuốc)'
        : '(Dành cho kê đơn thuốc cổ truyền, thuốc dược liệu)'

  const singleHerbItems = (record.pill_prescription_items ?? []).filter(
    (p) => p.item_type === 'vi_thuoc'
  )
  const finishedPillItems = (record.pill_prescription_items ?? []).filter(
    (p) => p.item_type !== 'vi_thuoc'
  )

  const medicineLines: {
    name: string
    qty: string
    unit: string
    instruction?: string | null
  }[] =
    category === 'decoction'
      ? (record.prescription_items ?? []).map((h) => ({
        name: h.herb_name,
        qty: String(h.dosage_grams),
        unit: 'g',
        instruction: h.notes,
      }))
      : (category === 'single_herbs' ? singleHerbItems : finishedPillItems).map((p) => {
        const parsedQty = parseFloat(p.quantity)
        const qty = Number.isFinite(parsedQty) && parsedQty > 0 ? String(parsedQty) : '1'
        const unit =
          p.quantity.replace(/^[0-9.,\s]+/, '').trim() ||
          (category === 'single_herbs' ? 'g' : 'Hộp')
        return {
          name: p.medicine_name,
          qty,
          unit,
          instruction: p.usage_instructions,
        }
      })

  return (
    <div className="print-doc leading-tight">
      {/* Top Header (Compact + Pharmacy Queue QR) */}
      <div className="flex items-start justify-between gap-2 text-[10.5px] leading-tight">
        <div className="min-w-0 flex-1 space-y-0.5">
          <p className="font-bold">Mã đơn thuốc: {prescriptionCode}</p>
          <p className="font-bold uppercase">{clinicName}</p>
          <p>Địa chỉ: {clinicAddress}</p>
          <p>
            ĐT: {clinicPhone} • <span className="uppercase">{record.room || 'PHÒNG KHÁM YHCT 01'}</span>
          </p>
        </div>
        <div className="flex shrink-0 items-start gap-2">
          <div className="space-y-0.5 text-right">
            <p>Số phiếu: {visitCode}</p>
            {chartNumber && <p>Số BA: {chartNumber}</p>}
            {record.pharmacy_queue_number != null && (
              <p className="font-bold">
                STT phát: #{String(record.pharmacy_queue_number).padStart(2, '0')}
              </p>
            )}
          </div>
          <div className="flex flex-col items-center">
            <VectorQrCode value={pharmacyQrPayload} size={54} />
            <span className="mt-0.5 text-[8.5px] italic">Quét lấy STT</span>
          </div>
        </div>
      </div>

      {/* Centered Title */}
      <div className="my-1.5 text-center">
        <h1 className="text-[15px] font-bold uppercase tracking-wide">ĐƠN THUỐC</h1>
        <p className="text-[10.5px] italic">{subtitle}</p>
      </div>

      {/* Compact Patient Info (4 concise lines) */}
      <div className="space-y-0.5 border-y border-dotted border-black py-1.5 text-[11px] leading-tight">
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5">
          <span>
            Họ tên: <strong className="uppercase">{patient?.full_name || '—'}</strong>
          </span>
          <span>Ngày sinh: {patient?.date_of_birth ? formatDate(patient.date_of_birth) : '—'}</span>
          <span className="inline-flex items-center gap-2">
            <span>Giới:</span>
            <span className="inline-flex items-center gap-0.5">
              <span className="print-checkbox">{patient?.gender === 'Nam' ? 'X' : ''}</span>
              <span>Nam</span>
            </span>
            <span className="inline-flex items-center gap-0.5">
              <span className="print-checkbox">{patient?.gender === 'Nữ' ? 'X' : ''}</span>
              <span>Nữ</span>
            </span>
          </span>
        </div>

        <div className="flex flex-wrap items-baseline gap-x-4 gap-y-0.5">
          <span>SĐT: {patient?.phone || '—'}</span>
          {patient?.cccd && <span>CCCD: {patient.cccd}</span>}
          {vitalWeight && <span>Cân nặng: {vitalWeight} kg</span>}
          {patient?.bhyt_number && <span>BHYT: {patient.bhyt_number}</span>}
        </div>

        {patient?.address && <p>Địa chỉ: {patient.address}</p>}
        <p>Chẩn đoán: {diagnosisText || '—'}</p>
      </div>

      {/* Medicines List */}
      <div className="mt-1.5 text-[11px] leading-snug">
        <p className="font-bold">Thuốc điều trị:</p>

        {category === 'decoction' && (record.formula_name || Number(record.dosage_days) > 0) && (
          <p className="mt-0.5 pl-2 font-bold">
            {record.formula_name ? `Bài thuốc: ${record.formula_name}` : 'Thuốc thang Đông y'}
            {Number(record.dosage_days) > 0 ? ` — Số lượng: ${record.dosage_days} thang` : ''}
          </p>
        )}

        <div
          className={
            category === 'decoction' && medicineLines.length > 6
              ? 'mt-1 grid grid-cols-2 gap-x-4 gap-y-0.5 pl-2'
              : 'mt-1 space-y-0.5 pl-2'
          }
        >
          {medicineLines.map((item, idx) => (
            <div key={idx}>
              <div className="flex items-baseline justify-between gap-1.5">
                <span className="min-w-0 flex-1">
                  {idx + 1}. {item.name}
                </span>
                <span className="w-10 shrink-0 text-right">{item.qty}</span>
                <span className="w-10 shrink-0 text-left">{item.unit}</span>
              </div>
              {item.instruction && (
                <p className="pl-3.5 text-[10.5px] italic">- {item.instruction}</p>
              )}
            </div>
          ))}
        </div>

        {category === 'decoction' && record.usage_instructions && (
          <p className="mt-1 text-[10.5px]">
            <strong>Cách sắc &amp; dùng:</strong> {record.usage_instructions}
          </p>
        )}

        {record.notes && (
          <p className="mt-1 text-[10.5px]">
            <strong>Lời dặn:</strong> {record.notes}
          </p>
        )}
      </div>

      {/* Right-Aligned Prescriber Signature */}
      <div className="mt-2.5 flex justify-end">
        <div className="w-56 text-center text-[11px] leading-tight">
          <p>
            {hh} giờ {mm} phút, ngày {day} tháng {month} năm {year}
          </p>
          <p className="mt-0.5 font-bold">Y/Bác sĩ điều trị</p>
          <p className="italic">(ký và ghi rõ họ tên)</p>
          <div className="my-0.5 flex h-12 items-center justify-center">
            {doctorSignature && (
              <img
                src={doctorSignature.signature_data_url}
                alt={`Chữ ký ${printedDoctorName}`}
                className="max-h-11 max-w-[150px] object-contain mix-blend-multiply"
              />
            )}
          </div>
          {printedDoctorName && <p className="font-bold">{printedDoctorName}</p>}
        </div>
      </div>

      {/* Bottom Standard Footer */}
      <div className="mt-2.5 border-t border-dotted border-black pt-1 text-[10px] leading-tight">
        <p>
          - Khám bệnh lại xin mang theo đơn này.
          {record.follow_up_at ? ` Ngày hẹn tái khám: ${formatDate(record.follow_up_at)}` : ''}
        </p>
      </div>
    </div>
  )
}
