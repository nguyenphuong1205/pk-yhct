import { useCallback, useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { Printer } from 'lucide-react'
import { formatDate } from '../lib/format'
import { numberToVietnameseWords } from '../lib/invoiceUtils'
import { usePrintPortal } from '../lib/printHelper'
import { findMatchingSignature, useDoctorSignatures } from '../lib/signatureUtils'
import type { DiagnosisEntry } from './ClinicWorkbenchModals'
import type {
  Clinic,
  MedicalRecord,
  OutpatientMedicalChart,
  Patient,
  PillPrescriptionItem,
  PrescriptionItem,
  Profile,
  RecordMedicalSupply,
  RecordTreatment,
} from '../types/database'

export interface CostStatementEpisode extends MedicalRecord {
  prescription_items: PrescriptionItem[]
  pill_prescription_items: PillPrescriptionItem[]
  record_treatments: RecordTreatment[]
  record_medical_supplies?: RecordMedicalSupply[]
}

interface CostStatementLine {
  name: string
  unit: string
  quantity: number
  unitPrice: number
  total: number
}

interface CostStatementGroup {
  title: string
  items: CostStatementLine[]
}

export interface CostStatementTabProps {
  patient: Patient
  episodes: CostStatementEpisode[]
  diagnoses: DiagnosisEntry[]
  latestChart: OutpatientMedicalChart | null
  clinic: Clinic | null
  profile: Profile | null
  visitNumber: string
}

interface CostStatementDocumentProps {
  patient: Patient
  episodes: CostStatementEpisode[]
  diagnoses: DiagnosisEntry[]
  clinic: Clinic | null
  profile: Profile | null
  visitNumber: string
  examNumber: string
  areaCode: string
  dischargeStatus: string
  managingUnit: string
}

const DISCHARGE_STATUS_OPTIONS = [
  '',
  'Khỏi',
  'Đỡ',
  'Không thay đổi',
  'Nặng hơn',
  'Tử vong',
] as const

function formatDotNumber(amount: number): string {
  return new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 0 }).format(
    Math.round(amount || 0)
  )
}

function formatVietnameseWordsPlain(amount: number): string {
  return numberToVietnameseWords(amount)
    .replace(/\s+chẵn\.?$/i, '')
    .replace(/\.$/, '')
}

function formatPatientCodeWithBN(code: string | null | undefined): string {
  const clean = (code ?? '').trim()
  if (!clean) return ''
  return clean.toUpperCase().startsWith('BN') ? clean.toUpperCase() : `BN${clean}`
}

function formatHourMinuteDate(iso: string | null | undefined): string {
  if (!iso) return ''
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${pad(d.getHours())} giờ ${pad(d.getMinutes())} phút, ngày ${pad(d.getDate())}/${pad(
    d.getMonth() + 1
  )}/${d.getFullYear()}`
}

function buildFullPatientAddress(patient: Patient): string {
  if (patient.address && patient.address.trim()) return patient.address.trim()
  return [
    patient.address_house_no,
    patient.address_street,
    patient.address_ward,
    patient.address_province,
  ]
    .map((s) => (s ?? '').trim())
    .filter(Boolean)
    .join(', ')
}

function aggregateCostGroups(episodes: CostStatementEpisode[]): {
  groups: CostStatementGroup[]
  grandTotal: number
} {
  // 1. Khám bệnh — chỉ tính 1 lần duy nhất vào ngày nhận bệnh
  const firstEpisode = episodes[0] ?? null
  let totalConsultFee = Math.max(0, Number(firstEpisode?.consultation_fee) || 0)
  if (totalConsultFee === 0) {
    // Fallback if consultation_fee was recorded on another day
    totalConsultFee = episodes.reduce(
      (sum, ep) => sum + Math.max(0, Number(ep.consultation_fee) || 0),
      0
    )
  }

  let examItemName = 'Khám Y học cổ truyền'
  for (const ep of episodes) {
    for (const rt of ep.record_treatments ?? []) {
      if ((rt.treatment_name || '').trim().toLowerCase().startsWith('khám ')) {
        const fee = Math.max(0, Number(rt.unit_price) || 0)
        if (totalConsultFee === 0 && fee > 0) {
          totalConsultFee = fee
          examItemName = rt.treatment_name
        }
      }
    }
  }

  const examGroup: CostStatementGroup = {
    title: '1. Khám bệnh',
    items: [
      {
        name: examItemName,
        unit: 'Lần',
        quantity: 1,
        unitPrice: totalConsultFee,
        total: totalConsultFee,
      },
    ],
  }

  // 4. Thuốc, dịch truyền (Thuốc thang + Thuốc thành phẩm)
  const medicineMap = new Map<string, CostStatementLine>()
  const addLine = (map: Map<string, CostStatementLine>, line: CostStatementLine) => {
    const key = `${line.name.toLowerCase()}||${line.unit.toLowerCase()}||${line.unitPrice}`
    const existing = map.get(key)
    if (existing) {
      existing.quantity += line.quantity
      existing.total += line.total
    } else {
      map.set(key, { ...line })
    }
  }

  for (const ep of episodes) {
    if ((ep.prescription_items?.length ?? 0) > 0 && Number(ep.dosage_days) > 0) {
      const perDay = Math.round(
        ep.prescription_items.reduce(
          (sum, h) => sum + Number(h.dosage_grams || 0) * Number(h.unit_price || 0),
          0
        )
      )
      const qty = Number(ep.dosage_days)
      const name = ep.formula_name
        ? `Thuốc thang: ${ep.formula_name}`
        : 'Thuốc thang Đông y theo đơn'
      addLine(medicineMap, {
        name,
        unit: 'Thang',
        quantity: qty,
        unitPrice: perDay,
        total: qty * perDay,
      })
    }

    for (const pill of ep.pill_prescription_items ?? []) {
      const parsedQty = parseFloat(pill.quantity)
      const qty = Number.isFinite(parsedQty) && parsedQty > 0 ? parsedQty : 1
      const unitText = pill.quantity.replace(/^[0-9.,\s]+/, '').trim() || 'Hộp'
      const unitPrice = Math.max(0, Number(pill.unit_price) || 0)
      addLine(medicineMap, {
        name: pill.medicine_name,
        unit: unitText.charAt(0).toUpperCase() + unitText.slice(1),
        quantity: qty,
        unitPrice,
        total: Math.round(qty * unitPrice),
      })
    }
  }

  // 6.1. Thủ thuật (loại trừ dịch vụ Khám bệnh đã tính 1 lần ở mục 1)
  const treatmentMap = new Map<string, CostStatementLine>()
  for (const ep of episodes) {
    for (const rt of ep.record_treatments ?? []) {
      if ((rt.treatment_name || '').trim().toLowerCase().startsWith('khám ')) continue
      const qty = Math.max(1, Number(rt.sessions) || 1)
      const unitPrice = Math.max(0, Number(rt.unit_price) || 0)
      addLine(treatmentMap, {
        name: rt.treatment_name,
        unit: 'Lần',
        quantity: qty,
        unitPrice,
        total: qty * unitPrice,
      })
    }
  }

  // 7. Vật tư y tế (nếu có)
  const supplyMap = new Map<string, CostStatementLine>()
  for (const ep of episodes) {
    for (const sup of ep.record_medical_supplies ?? []) {
      const qty = Math.max(1, Number(sup.quantity) || 1)
      const unitText = (sup.unit || '').trim() || 'Cái'
      const unitPrice = Math.max(0, Number(sup.unit_price) || 0)
      addLine(supplyMap, {
        name: sup.supply_name,
        unit: unitText.charAt(0).toUpperCase() + unitText.slice(1),
        quantity: qty,
        unitPrice,
        total: Math.round(qty * unitPrice),
      })
    }
  }

  const groups: CostStatementGroup[] = [examGroup]
  if (medicineMap.size > 0) {
    groups.push({
      title: '4. Thuốc, dịch truyền',
      items: Array.from(medicineMap.values()),
    })
  }
  if (treatmentMap.size > 0) {
    groups.push({
      title: '6.1. Thủ thuật',
      items: Array.from(treatmentMap.values()),
    })
  }
  if (supplyMap.size > 0) {
    groups.push({
      title: '7. Vật tư y tế',
      items: Array.from(supplyMap.values()),
    })
  }

  const grandTotal = groups.reduce(
    (sum, g) => sum + g.items.reduce((s, item) => s + item.total, 0),
    0
  )

  return { groups, grandTotal }
}

/**
 * Mẫu số: 01/KBCB — BẢNG KÊ CHI PHÍ (A4 dọc, Times New Roman)
 */
export function CostStatementDocument({
  patient,
  episodes,
  diagnoses,
  clinic,
  profile,
  visitNumber,
  examNumber,
  areaCode,
  dischargeStatus,
  managingUnit,
}: CostStatementDocumentProps) {
  const sortedAsc = useMemo(
    () =>
      [...episodes].sort((a, b) => {
        const ta = new Date(a.visit_date).getTime()
        const tb = new Date(b.visit_date).getTime()
        if (Number.isNaN(ta) || Number.isNaN(tb)) return a.id - b.id
        return ta - tb || a.id - b.id
      }),
    [episodes]
  )

  const firstEp = sortedAsc[0] ?? null
  const lastEp = sortedAsc[sortedAsc.length - 1] ?? null
  const allFinished = sortedAsc.length > 0 && sortedAsc.every((ep) => ep.exam_status === 'Hoàn tất')

  const clinicName = (
    clinic?.name ||
    profile?.clinic_name ||
    'PHÒNG CHẨN TRỊ Y HỌC CỔ TRUYỀN MINH QUÂN'
  ).toUpperCase()

  const patientCodeDisplay = formatPatientCodeWithBN(patient.patient_code)
  const fullAddress = buildFullPatientAddress(patient)
  const startDateOnly = firstEp ? formatDate(firstEp.visit_date) : ''
  const endDateOnly = allFinished && lastEp ? formatDate(lastEp.visit_date) : ''

  const primaryDiags = diagnoses.filter((d) => d.isPrimary)
  const secondaryDiags = diagnoses.filter((d) => !d.isPrimary)
  const joinUnique = (vals: string[]) => Array.from(new Set(vals.filter(Boolean))).join('; ')

  const primaryDiagNames = joinUnique(primaryDiags.map((d) => d.icdName || d.yhctName))
  const primaryDiagCodes = joinUnique(primaryDiags.map((d) => d.icdCode || d.yhctCode))
  const secondaryDiagNames = joinUnique(secondaryDiags.map((d) => d.icdName || d.yhctName))
  const secondaryDiagCodes = joinUnique(secondaryDiags.map((d) => d.icdCode || d.yhctCode))

  const { groups, grandTotal } = useMemo(() => aggregateCostGroups(sortedAsc), [sortedAsc])

  const signDateObj = lastEp ? new Date(lastEp.visit_date) : new Date()
  const signDay = String(signDateObj.getDate()).padStart(2, '0')
  const signMonth = String(signDateObj.getMonth() + 1).padStart(2, '0')
  const signYear = signDateObj.getFullYear()

  const signatures = useDoctorSignatures(clinic?.id)
  const preparerName = profile?.full_name?.trim() || lastEp?.doctor_name?.trim() || ''
  const preparerSignature = findMatchingSignature(signatures, {
    name: preparerName,
    profileId: profile?.id,
    allowDefaultWhenBlank: true,
  })
  const printedPreparerName = preparerName || preparerSignature?.doctor_name || ''
  const accountantSignature = findMatchingSignature(signatures, {
    titleKeyword: 'ke toan',
    allowDefaultWhenBlank: false,
  })

  return (
    <div className="print-doc-lg flex min-h-[270mm] flex-col justify-between">
      <div>
        {/* Header */}
        <div className="grid grid-cols-12 items-start gap-2 text-[12px]">
          <div className="col-span-7 font-bold uppercase leading-snug">
            <p>{managingUnit || 'SỞ Y TẾ TP.HCM'}</p>
            <p>{clinicName}</p>
          </div>
          <div className="col-span-5 pl-4 font-bold leading-snug">
            <p>Mẫu số: 01/KBCB</p>
            <p>Mã số người bệnh: {patientCodeDisplay}</p>
            <p>Số vào viện: {visitNumber}</p>
            <p>Số khám bệnh: {examNumber}</p>
          </div>
        </div>

        {/* Title */}
        <h2 className="my-4 text-center text-[15px] font-bold uppercase tracking-wide">
          BẢNG KÊ CHI PHÍ
        </h2>

        {/* I. Phần Hành chính */}
        <div className="space-y-1.5 text-[12px]">
          <p className="font-bold">I. Phần Hành chính:</p>

          <div className="flex flex-wrap items-baseline gap-x-4">
            <span>
              (1) Họ tên người bệnh :{' '}
              <strong className="text-[13px] uppercase">{patient.full_name}</strong>
            </span>
            <span>Ngày,tháng,năm sinh: {formatDate(patient.date_of_birth)} ;</span>
            <span>Giới tính: {patient.gender || '—'}</span>
          </div>

          <div className="flex flex-wrap items-baseline justify-between gap-x-4">
            <span className="flex-1">(2) Địa chỉ hiện tại: {fullAddress || '—'}</span>
            <span className="shrink-0">(3) Mã khu vực: {areaCode}</span>
          </div>

          <p>(4) Đến khám: {formatHourMinuteDate(firstEp?.visit_date) || '—'}</p>

          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
            <div className="flex flex-wrap items-baseline gap-x-4">
              <span>
                (5) Kết thúc khám/ điều trị:{' '}
                {allFinished && lastEp ? formatHourMinuteDate(lastEp.visit_date) : ''}
              </span>
              <span>Tổng số ngày điều trị: {Math.max(1, sortedAsc.length)} ngày</span>
            </div>
            <div className="flex items-center gap-1.5">
              <span>(6) Tình trạng ra viện:</span>
              <span className="inline-block min-w-[92px] border border-black px-2 py-0.5 text-center text-[11.5px]">
                {dischargeStatus || '\u00A0'}
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
            <span className="flex-1">(7) Chẩn đoán xác định: {primaryDiagNames}</span>
            <div className="flex items-center gap-1.5">
              <span>(8) Mã bệnh:</span>
              <span className="inline-block min-w-[110px] border border-black px-2 py-0.5 text-center text-[11.5px]">
                {primaryDiagCodes || '\u00A0'}
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
            <span className="flex-1">(9) Bệnh kèm theo: {secondaryDiagNames}</span>
            <div className="flex items-center gap-1.5">
              <span>(10) Mã bệnh kèm theo:</span>
              <span className="inline-block min-w-[180px] border border-black px-2 py-0.5 text-center text-[11.5px]">
                {secondaryDiagCodes || '\u00A0'}
              </span>
            </div>
          </div>
        </div>

        {/* II. Chi phí khám bệnh, chữa bệnh */}
        <div className="mt-3 space-y-2 text-[12px]">
          <div>
            <p className="font-bold">II. Chi phí khám bệnh, chữa bệnh:</p>
            <p>
              (Chi phí KBCB tính từ ngày {startDateOnly} đến {endDateOnly})
            </p>
          </div>

          <table className="w-full border-collapse border border-black text-[11.5px]">
            <thead>
              <tr className="text-center font-bold">
                <th className="w-[42%] border border-black px-2 py-2">Nội dung</th>
                <th className="w-[13%] border border-black px-2 py-2">Đơn vị tính</th>
                <th className="w-[12%] border border-black px-2 py-2">Số lượng</th>
                <th className="w-[16%] border border-black px-2 py-2">Đơn giá BV</th>
                <th className="w-[17%] border border-black px-2 py-2">Thành tiền BV</th>
              </tr>
              <tr className="text-center italic">
                <th className="border border-black px-2 py-1 font-normal">(1)</th>
                <th className="border border-black px-2 py-1 font-normal">(2)</th>
                <th className="border border-black px-2 py-1 font-normal">(3)</th>
                <th className="border border-black px-2 py-1 font-normal">(4)</th>
                <th className="border border-black px-2 py-1 font-normal">(5)</th>
              </tr>
            </thead>
            <tbody>
              {groups.map((group) => (
                <GroupRows key={group.title} group={group} />
              ))}
              <tr>
                <td colSpan={5} className="border border-black px-2 py-1.5 text-right font-bold">
                  Tổng cộng: {formatDotNumber(grandTotal)}
                </td>
              </tr>
            </tbody>
          </table>

          <div className="pt-2 text-[12.5px]">
            <p>
              Tổng chi phí lần khám bệnh/ cả đợt điều trị (làm tròn đến đơn vị đồng):{' '}
              <strong>{formatDotNumber(grandTotal)} đồng</strong>
            </p>
            <p className="italic">
              (Viết bằng chữ: {formatVietnameseWordsPlain(grandTotal)})
            </p>
          </div>
        </div>

        {/* Signatures */}
        <div className="mt-7 grid grid-cols-3 gap-2 text-center text-[12px]">
          <div className="pt-5">
            <p className="font-bold uppercase">NGƯỜI LẬP BẢNG KÊ</p>
            <p className="italic">(Ký, ghi rõ họ tên)</p>
            <div className="print-signature-slot">
              {preparerSignature && (
                <img
                  src={preparerSignature.signature_data_url}
                  alt={`Chữ ký ${printedPreparerName}`}
                  className="print-signature-img"
                />
              )}
            </div>
            {printedPreparerName && <p className="font-bold">{printedPreparerName}</p>}
          </div>
          <div className="pt-5">
            <p className="font-bold uppercase">XÁC NHẬN CỦA NGƯỜI BỆNH</p>
            <p className="italic">(Ký, ghi rõ họ tên)</p>
            <p className="mt-0.5 text-[11px] font-bold">
              (Tôi đã nhận......phim.......Xquang/CT/MRI/...)
            </p>
          </div>
          <div>
            <p className="italic">
              Ngày {signDay} tháng {signMonth} năm {signYear}
            </p>
            <p className="mt-0.5 font-bold uppercase">KẾ TOÁN VIỆN PHÍ</p>
            <p className="italic">(Ký, ghi rõ họ tên)</p>
            <div className="print-signature-slot">
              {accountantSignature && (
                <img
                  src={accountantSignature.signature_data_url}
                  alt={`Chữ ký ${accountantSignature.doctor_name}`}
                  className="print-signature-img"
                />
              )}
            </div>
            {accountantSignature?.doctor_name && (
              <p className="font-bold">{accountantSignature.doctor_name}</p>
            )}
          </div>
        </div>
      </div>

      {/* Footer */}
      <div className="mt-8 text-right text-[11px]">Trang 1/1</div>
    </div>
  )
}

function GroupRows({ group }: { group: CostStatementGroup }) {
  return (
    <>
      <tr>
        <td colSpan={4} className="border border-black px-2 py-1.5 font-bold">
          {group.title}
        </td>
        <td className="border border-black px-2 py-1.5" />
      </tr>
      {group.items.map((item, idx) => (
        <tr key={`${group.title}-${idx}`}>
          <td className="border border-black px-2 py-1.5">{item.name}</td>
          <td className="border border-black px-2 py-1.5 text-center">{item.unit}</td>
          <td className="border border-black px-2 py-1.5 text-center">{item.quantity}</td>
          <td className="border border-black px-2 py-1.5 text-right">
            {formatDotNumber(item.unitPrice)}
          </td>
          <td className="border border-black px-2 py-1.5 text-right">
            {formatDotNumber(item.total)}
          </td>
        </tr>
      ))}
    </>
  )
}

/**
 * Tab Bảng kê chi phí (Mẫu số: 01/KBCB) — hiển thị trực tiếp trong trang Phòng khám
 */
export function CostStatementTab({
  patient,
  episodes,
  diagnoses,
  latestChart,
  clinic,
  profile,
  visitNumber,
}: CostStatementTabProps) {
  const [examNumber, setExamNumber] = useState('')
  const [areaCode, setAreaCode] = useState('79')
  const [dischargeStatus, setDischargeStatus] = useState<string>(
    latestChart?.treatment_result || ''
  )
  const [printing, setPrinting] = useState(false)

  // Sync discharge status when switching patient or when chart's treatment_result updates
  useEffect(() => {
    setDischargeStatus(latestChart?.treatment_result || '')
  }, [patient.id, latestChart?.treatment_result])

  const handlePrintDone = useCallback(() => setPrinting(false), [])
  usePrintPortal(printing, 'A4', handlePrintDone, 120)

  const managingUnit =
    (latestChart?.form_data &&
    typeof latestChart.form_data === 'object' &&
    !Array.isArray(latestChart.form_data) &&
    typeof (latestChart.form_data as Record<string, unknown>).managing_unit === 'string' &&
    ((latestChart.form_data as Record<string, unknown>).managing_unit as string).trim()) ||
    'SỞ Y TẾ TP.HCM'

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden bg-stone-50/70">
      {/* Top Controls Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-stone-200 bg-white px-4 py-2.5 sm:px-5">
        <div className="flex flex-wrap items-center gap-3">
          <div>
            <label className="mb-0.5 block text-[11px] font-medium text-stone-500">
              Số khám bệnh
            </label>
            <input
              type="text"
              value={examNumber}
              onChange={(e) => setExamNumber(e.target.value)}
              placeholder="Để trống nếu không có"
              className="w-36 rounded-lg border border-stone-200 px-2.5 py-1 text-xs outline-none focus:border-emerald-600"
            />
          </div>
          <div>
            <label className="mb-0.5 block text-[11px] font-medium text-stone-500">
              Mã khu vực
            </label>
            <input
              type="text"
              value={areaCode}
              onChange={(e) => setAreaCode(e.target.value)}
              className="w-20 rounded-lg border border-stone-200 px-2.5 py-1 text-center font-mono text-xs outline-none focus:border-emerald-600"
            />
          </div>
          <div>
            <label className="mb-0.5 block text-[11px] font-medium text-stone-500">
              Tình trạng ra viện
            </label>
            <select
              value={dischargeStatus}
              onChange={(e) => setDischargeStatus(e.target.value)}
              className="rounded-lg border border-stone-200 bg-white px-2.5 py-1 text-xs outline-none focus:border-emerald-600"
            >
              <option value="">-- Chưa chọn --</option>
              {DISCHARGE_STATUS_OPTIONS.filter(Boolean).map((opt) => (
                <option key={opt} value={opt}>
                  {opt}
                </option>
              ))}
            </select>
          </div>
        </div>

        <button
          type="button"
          onClick={() => setPrinting(true)}
          className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-700 px-4 py-2 text-xs font-semibold text-white shadow-2xs transition hover:bg-emerald-800"
        >
          <Printer className="h-3.5 w-3.5" />
          In Bảng kê chi phí (A4)
        </button>
      </div>

      {/* Live A4 Paper Preview */}
      <div className="flex-1 overflow-y-auto p-4 sm:p-6">
        <div className="mx-auto max-w-[210mm] rounded-xl border border-stone-200 bg-white p-6 shadow-sm sm:p-10">
          <CostStatementDocument
            patient={patient}
            episodes={episodes}
            diagnoses={diagnoses}
            clinic={clinic}
            profile={profile}
            visitNumber={visitNumber}
            examNumber={examNumber}
            areaCode={areaCode}
            dischargeStatus={dischargeStatus}
            managingUnit={managingUnit}
          />
        </div>
      </div>

      {/* Print Portal */}
      {printing &&
        createPortal(
          <div className="print-prescription-portal print-a4-sheet bg-white text-black">
            <CostStatementDocument
              patient={patient}
              episodes={episodes}
              diagnoses={diagnoses}
              clinic={clinic}
              profile={profile}
              visitNumber={visitNumber}
              examNumber={examNumber}
              areaCode={areaCode}
              dischargeStatus={dischargeStatus}
              managingUnit={managingUnit}
            />
          </div>,
          document.body
        )}
    </div>
  )
}
