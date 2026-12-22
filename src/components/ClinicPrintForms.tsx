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
    | 'tax_code'
    | 'company_name'
    | 'company_address'
  > | null
  prescription_items: PrescriptionItem[]
  pill_prescription_items: PillPrescriptionItem[]
  record_treatments: RecordTreatment[]
}

interface PrintProps {
  record: PrintableMedicalRecord
  clinic: Clinic | null
  profile: Profile | null
  invoiceLookupCode?: string | null
  bankAccount?: string | null
  bankName?: string | null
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
      qty,
      unit: 'lần',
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
        ? `Thuốc thang: ${record.formula_name}`
        : 'Thuốc thang Đông y theo đơn',
      qty,
      unit: 'thang',
      unitPrice: perDay,
      total: qty * perDay,
    })
  }

  for (const pill of record.pill_prescription_items ?? []) {
    const parsedQty = parseFloat(pill.quantity)
    const qty = Number.isFinite(parsedQty) && parsedQty > 0 ? parsedQty : 1
    const unitText = pill.quantity.replace(/^[0-9.,\s]+/, '').trim() || 'hộp'
    const unitPrice = Math.max(0, Number(pill.unit_price) || 0)
    rows.push({
      name: pill.medicine_name,
      qty,
      unit: unitText,
      unitPrice,
      total: Math.round(qty * unitPrice),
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
    <div className="print-doc">
      {/* Header (no QR code per user's crossed-out mark) */}
      <div className="space-y-0.5 text-[11.5px]">
        <p className="uppercase">SỞ Y TẾ TP. HỒ CHÍ MINH</p>
        <p className="text-[12.5px] font-bold uppercase">{clinicName}</p>
        <p>Địa chỉ: {clinicAddress}</p>
        <p>Số điện thoại: {clinicPhone}</p>
      </div>

      {/* Title */}
      <h1 className="my-4 text-center text-[17px] font-bold uppercase tracking-wide">
        PHIẾU CHỈ ĐỊNH THỦ THUẬT
      </h1>

      {/* Patient Information */}
      <div className="mb-3 space-y-1 text-[12px]">
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5">
          <p>
            Họ tên BN: <strong className="uppercase">{patient?.full_name || '—'}</strong>
          </p>
          <p>Ngày sinh: {formatDate(patient?.date_of_birth)}</p>
          <p>Giới tính: {patient?.gender || '—'}</p>
        </div>

        <p>Địa chỉ: {patient?.address || ''}</p>

        <div className="grid grid-cols-2 gap-x-4">
          <p>Số điện thoại: {patient?.phone || ''}</p>
          <p>Mã LK: {visitCode}</p>
        </div>

        <div className="grid grid-cols-2 gap-x-4">
          <p>Phòng: PK01</p>
          <p>Mã bệnh nhân: {patientCodeDisplay}</p>
        </div>

        <p>Chẩn đoán: {record.tcm_diagnosis || ''}</p>
      </div>

      {/* Procedure / Indication Table */}
      <table className="w-full border-collapse border border-black text-[11.5px]">
        <thead>
          <tr>
            <th className="w-9 border border-black px-1.5 py-1.5 text-center font-bold">STT</th>
            <th className="border border-black px-2 py-1.5 text-center font-bold">
              Tên thủ thuật
            </th>
            <th className="w-10 border border-black px-1.5 py-1.5 text-center font-bold">SL</th>
            <th className="w-16 border border-black px-1.5 py-1.5 text-center font-bold">
              Đơn vị tính
            </th>
            <th className="w-20 border border-black px-2 py-1.5 text-center font-bold">Đơn giá</th>
            <th className="w-24 border border-black px-2 py-1.5 text-center font-bold">
              Thành tiền
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r, idx) => (
            <tr key={idx}>
              <td className="border border-black px-1.5 py-1.5 text-center">{idx + 1}</td>
              <td className="border border-black px-2 py-1.5 text-left">{r.name}</td>
              <td className="border border-black px-1.5 py-1.5 text-center">{r.qty}</td>
              <td className="border border-black px-1.5 py-1.5 text-center">{r.unit}</td>
              <td className="border border-black px-2 py-1.5 text-right">
                {formatCommaNumber(r.unitPrice)}
              </td>
              <td className="border border-black px-2 py-1.5 text-right">
                {formatCommaNumber(r.total)}
              </td>
            </tr>
          ))}
          <tr>
            <td className="border border-black px-1.5 py-1.5" />
            <td colSpan={4} className="border border-black px-2 py-1.5 text-left">
              Tổng cộng:
            </td>
            <td className="border border-black px-2 py-1.5 text-right font-semibold">
              {formatCommaNumber(grandTotal)}
            </td>
          </tr>
        </tbody>
      </table>

      {/* Optional detailed herb list / instructions when prescribed */}
      {record.prescription_items.length > 0 && (
        <div className="mt-2.5 text-[11px]">
          <p className="font-bold">
            Chi tiết vị thuốc thang ({record.dosage_days} thang):
          </p>
          <p>
            {record.prescription_items
              .map((h) => `${h.herb_name} ${h.dosage_grams}g${h.notes ? ` (${h.notes})` : ''}`)
              .join('; ')}
            .
          </p>
          {record.usage_instructions && (
            <p className="mt-0.5 italic">Cách dùng: {record.usage_instructions}</p>
          )}
        </div>
      )}

      {record.pill_prescription_items.some((p) => p.usage_instructions) && (
        <div className="mt-1.5 text-[11px]">
          <p className="font-bold">Hướng dẫn dùng thuốc thành phẩm:</p>
          {record.pill_prescription_items.map((p) =>
            p.usage_instructions ? (
              <p key={p.id}>
                - {p.medicine_name}: {p.usage_instructions}
              </p>
            ) : null
          )}
        </div>
      )}

      {record.notes && (
        <p className="mt-1.5 text-[11px]">
          <strong>Lời dặn:</strong> {record.notes}
        </p>
      )}

      {/* Date & Signatures */}
      <div className="mt-4 grid grid-cols-2 text-center text-[12px]">
        <div>
          <p className="invisible text-[11.5px] italic">&nbsp;</p>
          <p className="mt-1 font-bold">Bệnh nhân</p>
          <p className="text-[11px] italic">(Ký, ghi rõ họ tên)</p>
        </div>
        <div>
          <p className="text-[11.5px] italic">
            Ngày {day} tháng {month} năm {year}
          </p>
          <p className="mt-1 font-bold">Bác sĩ điều trị</p>
          <p className="text-[11px] italic">(Ký, họ tên)</p>
          <div className="print-signature-slot">
            {doctorSignature && (
              <img
                src={doctorSignature.signature_data_url}
                alt={`Chữ ký ${printedDoctorName}`}
                className="print-signature-img"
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

  const rows: {
    name: string
    qty: number | string
    unit: string
    unitPrice: number
    total: number
  }[] = [
    {
      name: 'Khám Y học cổ truyền',
      qty: 1,
      unit: 'Lần',
      unitPrice: Math.max(0, Number(record.consultation_fee) || 0),
      total: Math.max(0, Number(record.consultation_fee) || 0),
    },
  ]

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
  const lookupCode = invoiceLookupCode || receiptCode
  const lookupUrl = `${window.location.origin}/?tra-cuu=${encodeURIComponent(lookupCode)}`
  const transferContent = buildDefaultTransferContent(patient?.full_name, receiptCode)
  const resolvedBankBin = resolveBankBin(bankName)
  const vietQrPayload =
    !isPaid && resolvedBankBin && bankAccount?.trim()
      ? buildVietQrPayload({
          bankBin: resolvedBankBin,
          accountNumber: bankAccount,
          amount: grandTotal,
          description: transferContent,
        })
      : null
  const qrPayload = isPaid ? lookupUrl : vietQrPayload
  const cashierName = profile?.full_name?.trim() || record.doctor_name?.trim() || ''
  const cashierSignature = findMatchingSignature(signatures, {
    name: cashierName,
    profileId: profile?.id,
    allowDefaultWhenBlank: true,
  })
  const printedCashierName = cashierName || cashierSignature?.doctor_name || ''

  return (
    <div className="print-doc">
      {/* Header */}
      <div className="space-y-0.5 text-[11.5px]">
        <p className="text-[12.5px] font-bold uppercase">{clinicName}</p>
        <p>Địa chỉ: {clinicAddress}</p>
        <p>Điện thoại: {clinicPhone}</p>
      </div>

      {/* Centered Title & Codes */}
      <div className="my-3 text-center">
        <h1 className="text-[16px] font-bold uppercase tracking-wide">PHIẾU THANH TOÁN</h1>
        <p className="mt-0.5 text-[11.5px]">Chứng từ số: {receiptCode}</p>
        <p className="text-[11.5px]">Mã bệnh nhân: {patientCodeDisplay}</p>
      </div>

      {/* Patient & Company Info */}
      <div className="mb-3 space-y-1 text-[12px]">
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5">
          <p>
            Họ tên BN: <strong className="uppercase">{patient?.full_name || '—'}</strong>
          </p>
          <p>Năm sinh: {getYearOfBirth(patient?.date_of_birth)}</p>
          <p>Giới tính: {patient?.gender || '—'}</p>
        </div>
        <p>Địa chỉ: {patient?.company_address || patient?.address || ''}</p>
        <p>Tên đơn vị: {patient?.company_name || ''}</p>
        <p>Mã số thuế: {patient?.tax_code || ''}</p>
      </div>

      {/* Payment Table */}
      <table className="w-full border-collapse border border-black text-[11.5px]">
        <thead>
          <tr>
            <th className="w-9 border border-black px-1.5 py-1.5 text-center font-bold">STT</th>
            <th className="border border-black px-2 py-1.5 text-left font-bold">Nội dung</th>
            <th className="w-10 border border-black px-1.5 py-1.5 text-center font-bold">SL</th>
            <th className="w-14 border border-black px-1.5 py-1.5 text-center font-bold">ĐVT</th>
            <th className="w-20 border border-black px-2 py-1.5 text-right font-bold">Đơn giá</th>
            <th className="w-24 border border-black px-2 py-1.5 text-right font-bold">
              Thành tiền
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r, idx) => (
            <tr key={idx}>
              <td className="border border-black px-1.5 py-1.5 text-center">{idx + 1}</td>
              <td className="border border-black px-2 py-1.5 text-left">{r.name}</td>
              <td className="border border-black px-1.5 py-1.5 text-center">{r.qty}</td>
              <td className="border border-black px-1.5 py-1.5 text-center">{r.unit}</td>
              <td className="border border-black px-2 py-1.5 text-right">
                {formatDotNumber(r.unitPrice)}
              </td>
              <td className="border border-black px-2 py-1.5 text-right">
                {formatDotNumber(r.total)}
              </td>
            </tr>
          ))}
          <tr>
            <td className="border border-black px-1.5 py-1.5" />
            <td colSpan={4} className="border border-black px-2 py-1.5 text-left">
              Tổng cộng:
            </td>
            <td className="border border-black px-2 py-1.5 text-right">
              {formatDotNumber(grandTotal)}
            </td>
          </tr>
        </tbody>
      </table>

      {/* Payment Summary */}
      <div className="mt-2.5 space-y-1 text-[12px]">
        <p>Chiết khấu (%): 0</p>
        <p>Phương thức thanh toán: {paymentMethod}</p>
        <p className="font-bold">Tổng tiền thu: {formatDotNumber(grandTotal)}</p>
        <p>Ghi bằng chữ: {formatVietnameseWordsPlain(grandTotal)}</p>
        <p>Ghi chú: {record.notes || ''}</p>
      </div>

      {/* Bottom QR Code & Cashier Signature */}
      <div className="mt-4 flex items-start justify-between gap-4">
        <div className="flex max-w-[200px] flex-col items-center text-center">
          {qrPayload ? (
            <VectorQrCode value={qrPayload} size={102} />
          ) : (
            <div className="flex h-[102px] w-[102px] items-center justify-center border border-dashed border-black px-2 text-center text-[10px] leading-tight">
              Chưa cấu hình TK ngân hàng
            </div>
          )}
          <p className="mt-1.5 text-[11px] italic">
            {isPaid ? 'Tra cứu hóa đơn' : 'Quét mã thanh toán'}
          </p>
          {!isPaid && qrPayload && (
            <p className="mt-0.5 text-[9.5px] leading-tight">
              ND: {transferContent}
            </p>
          )}
        </div>

        <div className="mr-4 text-center text-[12px]">
          <p>
            Ngày {day} tháng {month} năm {year}
          </p>
          <p className="mt-0.5">Người thu tiền</p>
          <div className="print-signature-slot">
            {cashierSignature && (
              <img
                src={cashierSignature.signature_data_url}
                alt={`Chữ ký ${printedCashierName}`}
                className="print-signature-img"
              />
            )}
          </div>
          <p className="font-bold">{printedCashierName}</p>
        </div>
      </div>
    </div>
  )
}
