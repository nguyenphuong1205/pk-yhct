import { calculateAge } from '../lib/format'
import { findMatchingSignature, useDoctorSignatures } from '../lib/signatureUtils'
import type { Clinic, Patient, Profile } from '../types/database'
import type { OutpatientChartFormData, TreatmentSheetEntry } from '../types/medicalChart'

interface ChartPrintProps {
  patient: Patient
  clinic: Clinic | null
  profile: Profile | null
  chartNumber: string
  archiveNumber: string
  department: string
  room: string
  formData: OutpatientChartFormData
  treatmentSheets: TreatmentSheetEntry[]
}

function CheckBox({ checked }: { checked: boolean }) {
  return <span className="print-checkbox">{checked ? 'X' : ''}</span>
}

function DigitBoxes({ value, count }: { value: string; count: number }) {
  const chars = (value || '').replace(/\s+/g, '').slice(0, count).padEnd(count, ' ').split('')
  return (
    <span className="inline-flex align-middle">
      {chars.map((ch, idx) => (
        <span key={idx} className="print-digit-box">
          {ch === ' ' ? '' : ch}
        </span>
      ))}
    </span>
  )
}

function CodeBox({ value, width = 'w-[68px]' }: { value: string; width?: string }) {
  return <span className={`print-code-box ${width}`}>{value || ''}</span>
}

function parseDateParts(iso: string | null | undefined) {
  if (!iso) return { hh: '.....', mm: '.....', dd: '.....', mo: '.....', yyyy: '........' }
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) {
    return { hh: '.....', mm: '.....', dd: '.....', mo: '.....', yyyy: '........' }
  }
  const pad = (n: number) => String(n).padStart(2, '0')
  return {
    hh: pad(d.getHours()),
    mm: pad(d.getMinutes()),
    dd: pad(d.getDate()),
    mo: pad(d.getMonth() + 1),
    yyyy: String(d.getFullYear()),
  }
}

function dobToDigits(dob: string | null | undefined): string {
  if (!dob) return ''
  const d = new Date(dob)
  if (Number.isNaN(d.getTime())) return ''
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${pad(d.getDate())}${pad(d.getMonth() + 1)}${d.getFullYear()}`
}

function DottedBlock({
  label,
  value,
  minLines = 2,
}: {
  label?: string
  value: string
  minLines?: number
}) {
  const hasValue = Boolean(value?.trim())
  return (
    <div className="mb-1.5">
      {label && <p className="font-bold">{label}</p>}
      <div
        className="print-dotted-block"
        style={{ minHeight: `${minLines * 19}px` }}
      >
        {hasValue ? value : '\u00A0'}
      </div>
    </div>
  )
}

function InlineDotted({
  label,
  value,
  boldLabel = false,
}: {
  label: string
  value: string
  boldLabel?: boolean
}) {
  return (
    <div className="flex items-baseline gap-1 text-[12px] leading-[1.65]">
      <span className={`shrink-0 ${boldLabel ? 'font-bold' : ''}`}>{label}</span>
      <span className="print-dotted-line">
        {value || '\u00A0'}
      </span>
    </div>
  )
}

/**
 * BỆNH ÁN NGOẠI TRÚ Y HỌC CỔ TRUYỀN — MS: 19/BV-01 (5 trang A4 chuẩn Bộ Y tế)
 */
export function OutpatientChartPrint({
  patient,
  clinic,
  profile,
  chartNumber,
  archiveNumber,
  department,
  room,
  formData: d,
}: ChartPrintProps) {
  const clinicName =
    clinic?.name || profile?.clinic_name || 'Phòng chẩn trị Y học Cổ truyền Minh Quân'
  const ageNumeric = calculateAge(patient.date_of_birth).replace(/\D/g, '')
  const ageDigits = ageNumeric ? ageNumeric.padStart(2, '0') : ''
  const dobDigits = dobToDigits(patient.date_of_birth)
  const patientCode = patient.patient_code?.toUpperCase().startsWith('BN')
    ? patient.patient_code.toUpperCase()
    : `BN${patient.patient_code}`

  const adm = parseDateParts(d.admission_time)
  const ent = parseDateParts(d.enter_dept_time)
  const dis = parseDateParts(d.discharge_time)
  const bhytDate = parseDateParts(d.bhyt_valid_from)
  const sign1 = parseDateParts(d.sign_date)
  const sign2 = parseDateParts(d.part2_sign_datetime)
  const sign3 = parseDateParts(d.summary_sign_date)

  const signatures = useDoctorSignatures(clinic?.id)
  const directorSignature = findMatchingSignature(signatures, {
    name: d.director_name,
    titleKeyword: 'giam doc',
    allowDefaultWhenBlank: false,
  })
  const headOfDeptSignature = findMatchingSignature(signatures, {
    name: d.head_of_dept_name,
    titleKeyword: 'truong khoa',
    allowDefaultWhenBlank: false,
  })
  const treatingDoctorName = d.treating_doctor_name?.trim() || ''
  const treatingDoctorSignature = findMatchingSignature(signatures, {
    name: treatingDoctorName,
    profileId: profile?.id,
    allowDefaultWhenBlank: true,
  })
  const printedDirectorName = d.director_name?.trim() || directorSignature?.doctor_name || ''
  const printedHeadOfDeptName =
    d.head_of_dept_name?.trim() || headOfDeptSignature?.doctor_name || ''
  const printedTreatingDoctorName =
    treatingDoctorName || treatingDoctorSignature?.doctor_name || ''

  return (
    <div className="print-doc">
      {/* ===================== TRANG 1: PHẦN I - PHẦN CHUNG ===================== */}
      <section className="break-after-page">
        {/* Header */}
        <div className="grid grid-cols-12 items-start gap-2 text-[11.5px]">
          <div className="col-span-4 space-y-0.5">
            <p className="font-bold uppercase">{d.managing_unit || 'SỞ Y TẾ TP. HỒ CHÍ MINH'}</p>
            <p>Bệnh viện: {clinicName}</p>
            <p>Khoa: {department || 'Khám bệnh'}</p>
            <p>Buồng: {room || 'PK01'}</p>
          </div>
          <div className="col-span-4 text-center">
            <p className="text-[14.5px] font-bold uppercase leading-snug">BỆNH ÁN NGOẠI TRÚ</p>
            <p className="text-[14.5px] font-bold uppercase leading-snug">Y HỌC CỔ TRUYỀN</p>
          </div>
          <div className="col-span-4 space-y-0.5 pl-2">
            <p className="font-bold">MS: 19/BV-01</p>
            <p>Mã người bệnh: {patientCode}</p>
            <p>Mã YT: {d.medical_id || '........................'}</p>
            <p>Số vào viện: {chartNumber || '....................'}</p>
            <p>Số lưu trữ: {archiveNumber || '......................'}</p>
          </div>
        </div>

        <h2 className="my-2 text-center text-[13.5px] font-bold uppercase">PHẦN I: PHẦN CHUNG</h2>

        {/* I. HÀNH CHÍNH */}
        <div className="space-y-1 text-[11.5px]">
          <p className="font-bold uppercase">I. HÀNH CHÍNH</p>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="flex-1">
              1. Họ và tên (<em>In hoa</em>):{' '}
              <strong className="uppercase">{patient.full_name}</strong>
            </p>
            <div className="flex items-center gap-1.5">
              <span>2. Ngày tháng năm sinh:</span>
              <DigitBoxes value={dobDigits} count={8} />
              <span className="ml-1">Tuổi:</span>
              <DigitBoxes value={ageDigits} count={2} />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-3">
              <span>3. Giới:</span>
              <span>
                1. Nam <CheckBox checked={patient.gender === 'Nam'} />
              </span>
              <span>
                2. Nữ <CheckBox checked={patient.gender === 'Nữ'} />
              </span>
            </div>
            <div className="flex flex-1 items-center gap-1.5 pl-4">
              <span>4. Nghề nghiệp:</span>
              <span className="flex-1 border-b border-dotted border-black px-1">
                {d.occupation || '\u00A0'}
              </span>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div className="flex items-center gap-1.5">
              <span>5. Dân tộc:</span>
              <span className="flex-1 border-b border-dotted border-black px-1">
                {d.ethnicity || '\u00A0'}
              </span>
              <DigitBoxes value={d.ethnicity_code} count={2} />
            </div>
            <div className="flex items-center gap-1.5">
              <span>6. Quốc tịch:</span>
              <span className="flex-1 border-b border-dotted border-black px-1">
                {d.nationality || '\u00A0'}
              </span>
              <DigitBoxes value={d.nationality_code} count={2} />
            </div>
          </div>

          <div className="space-y-0.5">
            <div className="flex flex-wrap items-baseline gap-2">
              <span>7. Địa chỉ hiện tại: Số nhà:</span>
              <span className="min-w-[80px] flex-1 border-b border-dotted border-black px-1">
                {d.house_number || '\u00A0'}
              </span>
              <span>Thôn, phố:</span>
              <span className="min-w-[80px] flex-1 border-b border-dotted border-black px-1">
                {d.hamlet_street || '\u00A0'}
              </span>
              <span>Xã, phường:</span>
              <span className="min-w-[100px] flex-1 border-b border-dotted border-black px-1">
                {d.ward_commune || '\u00A0'}
              </span>
            </div>
            <div className="flex flex-wrap items-baseline gap-2">
              <span>Huyện (Q, Tx, Tp):</span>
              <span className="min-w-[120px] flex-1 border-b border-dotted border-black px-1">
                {d.district || '\u00A0'}
              </span>
              <span>Tỉnh, thành phố:</span>
              <span className="min-w-[140px] flex-1 border-b border-dotted border-black px-1">
                {d.province || '\u00A0'}
              </span>
            </div>
          </div>

          <InlineDotted label="8. Nơi làm việc:" value={d.workplace} />

          <div className="flex flex-wrap items-center gap-4">
            <span>9. Đối tượng:</span>
            <span>
              <em>1. BHYT</em> <CheckBox checked={d.patient_category === '1'} />
            </span>
            <span>
              <em>2. Thu phí</em> <CheckBox checked={d.patient_category === '2'} />
            </span>
            <span>
              <em>3. Miễn</em> <CheckBox checked={d.patient_category === '3'} />
            </span>
            <span>
              <em>4. Khác</em> <CheckBox checked={d.patient_category === '4'} />
            </span>
          </div>

          <div className="flex flex-wrap items-baseline gap-2">
            <span>10. Số thẻ BHYT:</span>
            <span className="min-w-[130px] flex-1 border-b border-dotted border-black px-1 font-mono">
              {d.bhyt_number || '\u00A0'}
            </span>
            <span>
              Có giá trị sử dụng từ ngày {bhytDate.dd} tháng {bhytDate.mo} năm {bhytDate.yyyy}
            </span>
          </div>

          <InlineDotted
            label="11. Số căn cước/Hộ chiếu/Số định danh cá nhân:"
            value={patient.cccd || ''}
          />

          <div className="space-y-0.5">
            <InlineDotted
              label="12. Họ tên, địa chỉ thân nhân của người bệnh khi cần báo tin:"
              value={d.relative_info}
            />
            <div className="flex justify-end gap-2">
              <span>Số điện thoại:</span>
              <span className="min-w-[160px] border-b border-dotted border-black px-1">
                {d.relative_phone || patient.phone || '\u00A0'}
              </span>
            </div>
          </div>
        </div>

        {/* II. QUẢN LÝ NGƯỜI BỆNH */}
        <div className="mt-2 text-[11.5px]">
          <p className="mb-1 font-bold uppercase">II. QUẢN LÝ NGƯỜI BỆNH</p>
          <table className="w-full border-collapse border border-black">
            <tbody>
              <tr>
                <td className="w-1/2 border border-black p-1.5 align-top">
                  <p>
                    13. Vào viện: {adm.hh} giờ {adm.mm} phút, ngày {adm.dd}/{adm.mo}/{adm.yyyy}
                  </p>
                  <p className="mt-1 flex items-center justify-between">
                    <span>14. Trực tiếp vào Khoa Khám bệnh</span>
                    <CheckBox checked={d.direct_to_exam} />
                  </p>
                </td>
                <td className="w-1/2 border border-black p-1.5 align-top">
                  <p className="flex flex-wrap items-center gap-2">
                    <span>15. Nơi giới thiệu:</span>
                    <span>
                      <em>1. Cơ quan y tế</em> <CheckBox checked={d.referral_source === '1'} />
                    </span>
                    <span>
                      <em>2. Tự đến</em> <CheckBox checked={d.referral_source === '2'} />
                    </span>
                    <span>
                      <em>3. Khác</em> <CheckBox checked={d.referral_source === '3'} />
                    </span>
                  </p>
                </td>
              </tr>
              <tr>
                <td className="border border-black p-1.5 align-top">
                  <p>
                    16. Vào khoa: <strong>{d.enter_dept_name || department || 'Khám bệnh'}</strong>
                  </p>
                  <p className="mt-1">
                    Giờ {ent.hh} phút {ent.mm}, ngày {ent.dd}/{ent.mo}/{ent.yyyy}
                  </p>
                </td>
                <td className="border border-black p-1.5 align-top">
                  <p className="flex flex-wrap items-center gap-2">
                    <span>17. Chuyển viện:</span>
                    <span>
                      <em>1. Chuyển đến</em> <CheckBox checked={d.transfer_type === '1'} />
                    </span>
                    <span>
                      <em>2. Chuyển đi</em> <CheckBox checked={d.transfer_type === '2'} />
                    </span>
                    <span>
                      <em>3. CK</em> <CheckBox checked={d.transfer_type === '3'} />
                    </span>
                  </p>
                  <p className="mt-0.5">- Chuyển đến: {d.transfer_destination || '.........................'}</p>
                  <p className="mt-1">
                    18. Ra viện: {dis.hh} giờ, ngày {dis.dd}/{dis.mo}/{dis.yyyy}
                  </p>
                  <p className="mt-0.5 flex flex-wrap items-center gap-2 text-[11px]">
                    <span>
                      <em>1. Ra viện</em> <CheckBox checked={d.discharge_type === '1'} />
                    </span>
                    <span>
                      <em>2. Chuyển viện</em> <CheckBox checked={d.discharge_type === '2'} />
                    </span>
                    <span>
                      <em>3. Trốn viện</em> <CheckBox checked={d.discharge_type === '3'} />
                    </span>
                    <span>
                      <em>4. Xin ra viện</em> <CheckBox checked={d.discharge_type === '4'} />
                    </span>
                  </p>
                  <p className="mt-1">
                    19. Tổng số ngày điều trị:{' '}
                    <DigitBoxes value={d.total_treatment_days} count={2} />
                  </p>
                </td>
              </tr>
            </tbody>
          </table>
        </div>

        {/* III. CHẨN ĐOÁN */}
        <div className="mt-2 text-[11.5px]">
          <p className="mb-1 font-bold uppercase">III. CHẨN ĐOÁN</p>
          <table className="w-full border-collapse border border-black">
            <thead>
              <tr>
                <th className="w-1/2 border border-black px-2 py-1 text-left font-bold uppercase">
                  <div className="flex items-center justify-between">
                    <span>CHẨN ĐOÁN THEO YHHĐ</span>
                    <span>MÃ</span>
                  </div>
                </th>
                <th className="w-1/2 border border-black px-2 py-1 text-left font-bold uppercase">
                  <div className="flex items-center justify-between">
                    <span>CHẨN ĐOÁN THEO YHCT</span>
                    <span>MÃ</span>
                  </div>
                </th>
              </tr>
            </thead>
            <tbody>
              <tr>
                {/* YHHĐ column */}
                <td className="space-y-1.5 border border-black p-1.5 align-top">
                  <div className="flex items-center justify-between gap-1">
                    <span className="flex-1">20. Nơi chuyển đến: {d.yhhd_referral_diag}</span>
                    <CodeBox value={d.yhhd_referral_code} />
                  </div>
                  <p>21. Khoa Khám bệnh:</p>
                  <div className="flex items-center justify-between gap-1">
                    <span className="flex-1">- Bệnh chính: {d.yhhd_exam_main}</span>
                    <CodeBox value={d.yhhd_exam_main_code} />
                  </div>
                  <div className="flex items-center justify-between gap-1">
                    <span className="flex-1">- Bệnh kèm theo: {d.yhhd_exam_sub}</span>
                    <CodeBox value={d.yhhd_exam_sub_code} />
                  </div>
                  <p className="pt-1">
                    <em>+ Thủ thuật</em> <CheckBox checked={d.yhhd_has_procedure} />
                  </p>
                  <p className="pt-1">22. Ra viện:</p>
                  <div className="flex items-center justify-between gap-1">
                    <span className="flex-1">- Bệnh chính: {d.yhhd_discharge_main}</span>
                    <CodeBox value={d.yhhd_discharge_main_code} />
                  </div>
                  <div className="flex items-center justify-between gap-1">
                    <span className="flex-1">- Bệnh kèm theo: {d.yhhd_discharge_sub}</span>
                    <CodeBox value={d.yhhd_discharge_sub_code} />
                  </div>
                  <p className="flex items-center gap-4 pt-1">
                    <span>
                      <em>+ Tai biến</em> <CheckBox checked={d.yhhd_has_accident} />
                    </span>
                    <span>
                      <em>+ Biến chứng</em> <CheckBox checked={d.yhhd_has_complication} />
                    </span>
                  </p>
                </td>

                {/* YHCT column */}
                <td className="space-y-1.5 border border-black p-1.5 align-top">
                  <div className="flex items-center justify-between gap-1">
                    <span className="flex-1">23. Nơi chuyển đến: {d.yhct_referral_diag}</span>
                    <CodeBox value={d.yhct_referral_code} />
                  </div>
                  <p>24. Khoa Khám bệnh:</p>
                  <div className="flex items-center justify-between gap-1">
                    <span className="flex-1">- Bệnh chính: {d.yhct_exam_main}</span>
                    <CodeBox value={d.yhct_exam_main_code} />
                  </div>
                  <div className="flex items-center justify-between gap-1">
                    <span className="flex-1">- Bệnh kèm theo: {d.yhct_exam_sub}</span>
                    <CodeBox value={d.yhct_exam_sub_code} />
                  </div>
                  <p className="pt-1">
                    <em>+ Thủ thuật</em> <CheckBox checked={d.yhct_has_procedure} />
                  </p>
                  <p className="pt-1">25. Ra viện:</p>
                  <div className="flex items-center justify-between gap-1">
                    <span className="flex-1">- Bệnh chính: {d.yhct_discharge_main}</span>
                    <CodeBox value={d.yhct_discharge_main_code} />
                  </div>
                  <div className="flex items-center justify-between gap-1">
                    <span className="flex-1">- Bệnh kèm theo: {d.yhct_discharge_sub}</span>
                    <CodeBox value={d.yhct_discharge_sub_code} />
                  </div>
                  <p className="flex items-center gap-4 pt-1">
                    <span>
                      <em>+ Tai biến</em> <CheckBox checked={d.yhct_has_accident} />
                    </span>
                    <span>
                      <em>+ Biến chứng</em> <CheckBox checked={d.yhct_has_complication} />
                    </span>
                  </p>
                </td>
              </tr>
            </tbody>
          </table>
        </div>

        {/* IV. KẾT QUẢ ĐIỀU TRỊ */}
        <div className="mt-2 text-[11.5px]">
          <p className="font-bold uppercase">IV. KẾT QUẢ ĐIỀU TRỊ</p>
          <div className="mt-1 flex flex-wrap items-center justify-between gap-2">
            <span>
              <em>26. Khỏi</em> <CheckBox checked={d.treatment_outcome === '1'} />
            </span>
            <span>
              <em>27. Đỡ</em> <CheckBox checked={d.treatment_outcome === '2'} />
            </span>
            <span>
              <em>28. Không thay đổi</em> <CheckBox checked={d.treatment_outcome === '3'} />
            </span>
            <span>
              <em>29. Nặng hơn</em> <CheckBox checked={d.treatment_outcome === '4'} />
            </span>
            <span>
              <em>30. Tử vong</em> <CheckBox checked={d.treatment_outcome === '5'} />
            </span>
          </div>
        </div>

        {/* Signatures Page 1 */}
        <div className="mt-5 grid grid-cols-3 text-center text-[11.5px]">
          <div>
            <p className="invisible italic">&nbsp;</p>
            <p className="font-bold">Giám đốc</p>
            <p className="italic">(Ký, ghi rõ họ tên và đóng dấu)</p>
            <div className="print-signature-slot">
              {directorSignature && (
                <img
                  src={directorSignature.signature_data_url}
                  alt={`Chữ ký ${printedDirectorName}`}
                  className="print-signature-img"
                />
              )}
            </div>
            {printedDirectorName && <p className="font-bold">{printedDirectorName}</p>}
          </div>
          <div>
            <p className="invisible italic">&nbsp;</p>
            <p className="font-bold">Trưởng khoa</p>
            <p className="italic">(Ký và ghi rõ họ tên)</p>
            <div className="print-signature-slot">
              {headOfDeptSignature && (
                <img
                  src={headOfDeptSignature.signature_data_url}
                  alt={`Chữ ký ${printedHeadOfDeptName}`}
                  className="print-signature-img"
                />
              )}
            </div>
            {printedHeadOfDeptName && <p className="font-bold">{printedHeadOfDeptName}</p>}
          </div>
          <div>
            <p className="italic">
              Ngày {sign1.dd} tháng {sign1.mo} năm {sign1.yyyy}
            </p>
            <p className="font-bold">Thầy thuốc khám bệnh, chữa bệnh</p>
            <p className="italic">(Ký và ghi rõ họ tên)</p>
            <div className="print-signature-slot">
              {treatingDoctorSignature && (
                <img
                  src={treatingDoctorSignature.signature_data_url}
                  alt={`Chữ ký ${printedTreatingDoctorName}`}
                  className="print-signature-img"
                />
              )}
            </div>
            {printedTreatingDoctorName && <p className="font-bold">{printedTreatingDoctorName}</p>}
          </div>
        </div>
      </section>

      {/* ===================== TRANG 2: PHẦN II - A. Y HỌC HIỆN ĐẠI ===================== */}
      <section className="break-after-page">
        <h2 className="mb-2 text-center text-[13.5px] font-bold uppercase">PHẦN II: BỆNH ÁN</h2>
        <p className="mb-1.5 font-bold uppercase">A. Y HỌC HIỆN ĐẠI</p>

        <DottedBlock label="I. LÝ DO VÀO VIỆN:" value={d.reason_for_visit} minLines={2} />
        <DottedBlock label="II. BỆNH SỬ:" value={d.history_of_present_illness} minLines={4} />

        <div className="mb-2">
          <p className="font-bold">III. TIỀN SỬ:</p>
          <InlineDotted label="1. Bản thân:" value={d.personal_history} />
          <div className="my-1 flex flex-wrap items-center justify-between gap-2 text-[11.5px]">
            <div className="flex flex-wrap items-center gap-3">
              <span>+</span>
              <span>
                1. Dị ứng <CheckBox checked={d.risk_factors.includes('1')} />
              </span>
              <span>
                2. Rượu <CheckBox checked={d.risk_factors.includes('2')} />
              </span>
              <span>
                3. Ma tuý <CheckBox checked={d.risk_factors.includes('3')} />
              </span>
              <span>
                4. Thuốc lá <CheckBox checked={d.risk_factors.includes('4')} />
              </span>
              <span>
                5. Khác <CheckBox checked={d.risk_factors.includes('5')} />
              </span>
            </div>
          </div>
          <InlineDotted label="Mô tả (nếu có):" value={d.risk_description} />
          <InlineDotted label="+ Đặc điểm liên quan đến bệnh tật:" value={d.disease_related_traits} />
          <InlineDotted label="2. Gia đình:" value={d.family_history} />
        </div>

        <div className="mb-2">
          <p className="font-bold">IV. KHÁM BỆNH</p>
          <div className="mt-1 grid grid-cols-12 gap-3">
            <div className="col-span-8">
              <p className="text-[11.5px]">
                4.1 Khám toàn thân: (ý thức, da niêm mạc, hệ thống hạch, tuyến giáp, vị trí, kích
                thước, số lượng, di động...)
              </p>
              <DottedBlock value={d.general_exam} minLines={4} />
            </div>
            <div className="col-span-4 border border-black p-2 text-[11px] italic">
              <p className="flex justify-between">
                <span>Mạch:</span>
                <span>{d.pulse || '.......'} lần/phút</span>
              </p>
              <p className="flex justify-between">
                <span>Nhiệt độ:</span>
                <span>{d.temperature || '.......'} °C</span>
              </p>
              <p className="flex justify-between">
                <span>Huyết áp:</span>
                <span>{d.blood_pressure || '..../....'} mmHg</span>
              </p>
              <p className="flex justify-between">
                <span>Nhịp thở:</span>
                <span>{d.respiratory_rate || '.......'} lần/phút</span>
              </p>
              <p className="flex justify-between">
                <span>Cân nặng:</span>
                <span>{d.weight || '.......'} kg</span>
              </p>
              <p className="flex justify-between">
                <span>Chiều cao:</span>
                <span>{d.height || '.......'} cm</span>
              </p>
              <p className="flex justify-between">
                <span>BMI:</span>
                <span>{d.bmi || '.......'}</span>
              </p>
            </div>
          </div>

          <p className="mt-1.5 text-[12px] font-medium">4.2 Khám bộ phận:</p>
          <div className="space-y-1">
            <InlineDotted label="Tuần hoàn:" value={d.organ_circulatory} />
            <InlineDotted label="Hô hấp:" value={d.organ_respiratory} />
            <InlineDotted label="Tiêu hóa:" value={d.organ_digestive} />
            <InlineDotted label="Tiết niệu - sinh dục:" value={d.organ_urogenital} />
            <InlineDotted label="Thần kinh:" value={d.organ_neurological} />
            <InlineDotted label="Cơ xương khớp:" value={d.organ_musculoskeletal} />
            <InlineDotted label="Tai - Mũi - Họng:" value={d.organ_ent} />
            <InlineDotted label="Răng - Hàm - Mặt:" value={d.organ_dental} />
            <InlineDotted label="Mắt:" value={d.organ_eye} />
            <InlineDotted
              label="Nội tiết, dinh dưỡng và các bệnh lý khác (nếu có):"
              value={d.organ_endocrine_other}
            />
          </div>
        </div>
      </section>

      {/* ===================== TRANG 3: V, VI (YHHĐ) & B. Y HỌC CỔ TRUYỀN ===================== */}
      <section className="break-after-page">
        <DottedBlock
          label="V. TÓM TẮT KẾT QUẢ CẬN LÂM SÀNG:"
          value={d.paraclinical_summary}
          minLines={3}
        />

        <div className="mb-3 space-y-1">
          <p className="font-bold">VI. CHẨN ĐOÁN:</p>
          <div className="flex items-center gap-2">
            <div className="flex-1">
              <InlineDotted
                label="- Bệnh chính:"
                value={d.part2_yhhd_main || d.yhhd_exam_main}
              />
            </div>
            <CodeBox value={d.part2_yhhd_main_code || d.yhhd_exam_main_code} width="w-[82px]" />
          </div>
          <div className="flex items-center gap-2">
            <div className="flex-1">
              <InlineDotted
                label="- Bệnh kèm theo (nếu có):"
                value={d.part2_yhhd_sub || d.yhhd_exam_sub}
              />
            </div>
            <CodeBox value={d.part2_yhhd_sub_code || d.yhhd_exam_sub_code} width="w-[82px]" />
          </div>
          <div className="flex items-center gap-2">
            <div className="flex-1">
              <InlineDotted label="- Phân biệt:" value={d.part2_yhhd_diff} />
            </div>
            <CodeBox value={d.part2_yhhd_diff_code} width="w-[82px]" />
          </div>
        </div>

        <p className="mb-1.5 font-bold uppercase">B. Y HỌC CỔ TRUYỀN</p>
        <DottedBlock label="I. VỌNG CHẨN:" value={d.tcm_vong_chan} minLines={3} />
        <DottedBlock label="II. VĂN CHẨN:" value={d.tcm_van_chan_hear} minLines={3} />
        <DottedBlock label="III. VẤN CHẨN:" value={d.tcm_van_chan_ask} minLines={3} />

        <div className="mb-2">
          <p className="font-bold">IV. THIẾT CHẨN:</p>
          <DottedBlock label="1. Xúc chẩn:" value={d.tcm_xuc_chan} minLines={2} />
          <p className="font-bold">2. Mạch chẩn:</p>
          <InlineDotted label="+ Mạch tay trái:" value={d.tcm_pulse_left} />
          <InlineDotted label="+ Mạch tay phải:" value={d.tcm_pulse_right} />
        </div>

        <DottedBlock label="V. TÓM TẮT TỨ CHẨN:" value={d.tcm_four_exam_summary} minLines={3} />
        <DottedBlock label="VI. BIỆN CHỨNG LUẬN TRỊ:" value={d.tcm_bien_chung} minLines={4} />
      </section>

      {/* ===================== TRANG 4: VII. CHẨN ĐOÁN (YHCT) & C. ĐIỀU TRỊ ===================== */}
      <section className="break-after-page">
        <div className="mb-4 space-y-1">
          <p className="font-bold uppercase">VII. CHẨN ĐOÁN:</p>
          <InlineDotted label="1. Bệnh danh:" value={d.tcm_diag_benh_danh} />
          <InlineDotted label="2. Bát cương:" value={d.tcm_diag_bat_cuong} />
          <InlineDotted label="3. Nguyên nhân:" value={d.tcm_diag_nguyen_nhan} />
          <InlineDotted label="4. Tạng phủ:" value={d.tcm_diag_tang_phu} />
          <InlineDotted label="5. Kinh mạch:" value={d.tcm_diag_kinh_mach} />
          <InlineDotted
            label="6. Định vị bệnh (dinh, vệ, khí, huyết):"
            value={d.tcm_diag_dinh_vi}
          />
        </div>

        <p className="mb-1.5 font-bold uppercase">C. ĐIỀU TRỊ</p>
        <p className="mb-1 font-bold uppercase">I. Y HỌC CỔ TRUYỀN:</p>
        <InlineDotted label="1. Pháp điều trị:" value={d.tcm_treatment_principle} />
        <p className="mt-1.5 font-medium">2. Phương:</p>
        <DottedBlock label="- Phương dược:" value={d.tcm_herbal_method} minLines={4} />
        <DottedBlock
          label="- Phương pháp điều trị không dùng thuốc:"
          value={d.tcm_non_drug_method}
          minLines={3}
        />

        <div className="mt-3">
          <DottedBlock
            label="II. Y HỌC HIỆN ĐẠI: Hướng điều trị (Phương pháp điều trị, chế độ dinh dưỡng, chế độ chăm sóc, ....):"
            value={d.modern_treatment_direction}
            minLines={5}
          />
        </div>

        <div className="mt-3">
          <DottedBlock label="III. DỰ HẬU (TIÊN LƯỢNG):" value={d.prognosis} minLines={3} />
        </div>

        <div className="mt-8 flex justify-end">
          <div className="w-72 text-center text-[12px]">
            <p className="italic">
              {sign2.hh} giờ {sign2.mm}, ngày {sign2.dd} tháng {sign2.mo} năm {sign2.yyyy}
            </p>
            <p className="mt-1 font-bold">Thầy thuốc khám bệnh, chữa bệnh</p>
            <p className="italic">(Ký, ghi rõ họ tên)</p>
            <div className="print-signature-slot">
              {treatingDoctorSignature && (
                <img
                  src={treatingDoctorSignature.signature_data_url}
                  alt={`Chữ ký ${printedTreatingDoctorName}`}
                  className="print-signature-img"
                />
              )}
            </div>
            {printedTreatingDoctorName && <p className="font-bold">{printedTreatingDoctorName}</p>}
          </div>
        </div>
      </section>

      {/* ===================== TRANG 5: PHẦN III - TỔNG KẾT BỆNH ÁN RA VIỆN ===================== */}
      <section>
        <div className="border border-black p-4">
          <h2 className="mb-3 text-center text-[13.5px] font-bold uppercase">
            PHẦN III: TỔNG KẾT BỆNH ÁN RA VIỆN
          </h2>

          <DottedBlock
            label="1. Lý do vào viện:"
            value={d.summary_reason || d.reason_for_visit}
            minLines={1}
          />
          <DottedBlock
            label="2. Quá trình bệnh lý và diễn biến lâm sàng:"
            value={d.summary_clinical_course}
            minLines={3}
          />
          <DottedBlock
            label="3. Kết quả xét nghiệm cận lâm sàng:"
            value={d.summary_paraclinical || d.paraclinical_summary}
            minLines={2}
          />

          <div className="mb-2 space-y-1">
            <p className="font-bold">4. Chẩn đoán vào viện:</p>
            <div className="flex items-center gap-2">
              <div className="flex-1">
                <InlineDotted label="- Y học hiện đại: Bệnh chính:" value={d.yhhd_exam_main} />
              </div>
              <CodeBox value={d.yhhd_exam_main_code} width="w-[80px]" />
            </div>
            <div className="flex items-center gap-2 pl-6">
              <div className="flex-1">
                <InlineDotted label="Bệnh kèm theo:" value={d.yhhd_exam_sub} />
              </div>
              <CodeBox value={d.yhhd_exam_sub_code} width="w-[80px]" />
            </div>
            <div className="flex items-center gap-2">
              <div className="flex-1">
                <InlineDotted label="- Y học cổ truyền: Bệnh chính:" value={d.yhct_exam_main} />
              </div>
              <CodeBox value={d.yhct_exam_main_code} width="w-[80px]" />
            </div>
            <div className="flex items-center gap-2 pl-6">
              <div className="flex-1">
                <InlineDotted label="Bệnh kèm theo:" value={d.yhct_exam_sub} />
              </div>
              <CodeBox value={d.yhct_exam_sub_code} width="w-[80px]" />
            </div>
          </div>

          <div className="mb-2 space-y-1">
            <p className="font-bold">5. Phương pháp điều trị:</p>
            <InlineDotted label="- YHHĐ:" value={d.summary_yhhd_method} />
            <InlineDotted label="- YHCT:" value={d.summary_yhct_method} />
          </div>

          <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-[11.5px]">
            <span className="font-bold">6. Kết quả điều trị:</span>
            <span>1. Khỏi</span>
            <span>2. Đỡ</span>
            <span>3. Không thay đổi</span>
            <span>4. Nặng hơn</span>
            <span>5. Tử vong</span>
            <span className="inline-flex h-[18px] w-[18px] items-center justify-center border border-black font-bold">
              {d.treatment_outcome || ''}
            </span>
          </div>

          <div className="mb-2 space-y-1">
            <p className="font-bold">7. Chẩn đoán ra viện:</p>
            <div className="flex items-center gap-2">
              <div className="flex-1">
                <InlineDotted
                  label="- Y học hiện đại: Bệnh chính:"
                  value={d.yhhd_discharge_main || d.yhhd_exam_main}
                />
              </div>
              <CodeBox value={d.yhhd_discharge_main_code || d.yhhd_exam_main_code} width="w-[80px]" />
            </div>
            <div className="flex items-center gap-2 pl-6">
              <div className="flex-1">
                <InlineDotted
                  label="Bệnh kèm theo:"
                  value={d.yhhd_discharge_sub || d.yhhd_exam_sub}
                />
              </div>
              <CodeBox value={d.yhhd_discharge_sub_code || d.yhhd_exam_sub_code} width="w-[80px]" />
            </div>
            <div className="flex items-center gap-2">
              <div className="flex-1">
                <InlineDotted
                  label="- Y học cổ truyền: Bệnh chính:"
                  value={d.yhct_discharge_main || d.yhct_exam_main}
                />
              </div>
              <CodeBox value={d.yhct_discharge_main_code || d.yhct_exam_main_code} width="w-[80px]" />
            </div>
            <div className="flex items-center gap-2 pl-6">
              <div className="flex-1">
                <InlineDotted
                  label="Bệnh kèm theo:"
                  value={d.yhct_discharge_sub || d.yhct_exam_sub}
                />
              </div>
              <CodeBox value={d.yhct_discharge_sub_code || d.yhct_exam_sub_code} width="w-[80px]" />
            </div>
          </div>

          <DottedBlock
            label="8. Tình trạng người bệnh khi ra viện:"
            value={d.summary_discharge_condition}
            minLines={2}
          />
          <DottedBlock
            label="9. Hướng điều trị và các chế độ tiếp:"
            value={d.summary_next_plan}
            minLines={2}
          />

          <div className="mt-6 flex justify-end">
            <div className="w-72 text-center text-[12px]">
              <p className="italic">
                Ngày {sign3.dd} tháng {sign3.mo} năm {sign3.yyyy}
              </p>
              <p className="mt-1 font-bold">Thầy thuốc khám bệnh, chữa bệnh</p>
              <p className="italic">(Ký, ghi rõ họ tên)</p>
              <div className="print-signature-slot">
                {treatingDoctorSignature && (
                  <img
                    src={treatingDoctorSignature.signature_data_url}
                    alt={`Chữ ký ${printedTreatingDoctorName}`}
                    className="print-signature-img"
                  />
                )}
              </div>
              {printedTreatingDoctorName && (
                <p className="font-bold">{printedTreatingDoctorName}</p>
              )}
            </div>
          </div>
        </div>
      </section>
    </div>
  )
}

/**
 * PHIẾU ĐIỀU TRỊ (Dành cho bệnh án YHCT) — Khổ A4 chuẩn mẫu ảnh 1
 */
export function TreatmentSheetPrint({
  patient,
  clinic,
  profile,
  chartNumber,
  department,
  room,
  formData: d,
  treatmentSheets,
  diagnosisOverride,
}: ChartPrintProps & { diagnosisOverride?: string }) {
  const clinicName =
    clinic?.name || profile?.clinic_name || 'Phòng chẩn trị Y học Cổ truyền Minh Quân'
  const ageVal = calculateAge(patient.date_of_birth).replace(/\D/g, '') || null
  const diagSummary =
    (diagnosisOverride && diagnosisOverride.trim()) ||
    [
      d.yhhd_exam_main
        ? `${d.yhhd_exam_main_code ? `${d.yhhd_exam_main_code} - ` : ''}${d.yhhd_exam_main}`
        : '',
      d.yhct_exam_main
        ? `${d.yhct_exam_main_code ? `${d.yhct_exam_main_code} - ` : ''}${d.yhct_exam_main}`
        : '',
    ]
      .filter(Boolean)
      .join(' / ')

  const MIN_ROWS = 18
  const paddedRows: (TreatmentSheetEntry | null)[] = [
    ...treatmentSheets,
    ...Array.from({ length: Math.max(0, MIN_ROWS - treatmentSheets.length) }, () => null),
  ]

  return (
    <div className="print-doc">
      {/* Header matching PHIẾU ĐIỀU TRỊ (Dành cho bệnh án YHCT) */}
      <div className="grid grid-cols-12 items-start gap-2 text-[11.5px]">
        <div className="col-span-4 space-y-1">
          <div className="flex items-baseline gap-1">
            <span className="shrink-0 font-bold uppercase">BỆNH VIỆN</span>
            <span className="min-w-0 flex-1 border-b border-dotted border-black px-1 font-bold uppercase">
              {clinicName}
            </span>
          </div>
          <div className="flex items-baseline gap-1">
            <span className="shrink-0 uppercase">KHOA:</span>
            <span className="min-w-0 flex-1 border-b border-dotted border-black px-1">
              {department || 'Y học cổ truyền'}
            </span>
          </div>
        </div>
        <div className="col-span-4 text-center">
          <p className="text-[15.5px] font-bold uppercase tracking-wide">PHIẾU ĐIỀU TRỊ</p>
          <p className="text-[12.5px] font-bold">(Dành cho bệnh án YHCT)</p>
          <p className="mt-0.5">
            Tờ số:{' '}
            <span className="inline-block min-w-[48px] border-b border-dotted border-black text-center">
              {d.sheet_number || '1'}
            </span>
          </p>
        </div>
        <div className="col-span-4 space-y-1 pl-4">
          <div className="flex items-baseline gap-1">
            <span className="shrink-0">Số vào viện:</span>
            <span className="min-w-0 flex-1 border-b border-dotted border-black px-1 font-semibold">
              {chartNumber || '\u00A0'}
            </span>
          </div>
          <div className="flex items-baseline gap-1">
            <span className="shrink-0">Buồng:</span>
            <span className="min-w-0 flex-1 border-b border-dotted border-black px-1">
              {room || '\u00A0'}
            </span>
          </div>
          <div className="flex items-baseline gap-1">
            <span className="shrink-0">Giường:</span>
            <span className="min-w-0 flex-1 border-b border-dotted border-black px-1">
              {d.bed || '\u00A0'}
            </span>
          </div>
        </div>
      </div>

      {/* Patient strip */}
      <div className="mt-4 space-y-1.5 text-[12.5px]">
        <div className="flex items-baseline gap-3">
          <div className="flex flex-1 items-baseline gap-1">
            <span className="shrink-0">Họ tên người bệnh:</span>
            <span className="flex-1 border-b border-dotted border-black px-1 font-bold uppercase">
              {patient.full_name}
            </span>
          </div>
          <div className="flex w-[110px] items-baseline gap-1">
            <span className="shrink-0">Tuổi:</span>
            <span className="flex-1 border-b border-dotted border-black px-1 text-center">
              {ageVal ?? '\u00A0'}
            </span>
          </div>
          <div className="flex w-[110px] items-baseline gap-1">
            <span className="shrink-0">Giới:</span>
            <span className="flex-1 border-b border-dotted border-black px-1 text-center">
              {patient.gender || '\u00A0'}
            </span>
          </div>
        </div>
        <div className="flex items-baseline gap-1">
          <span className="shrink-0">Chẩn đoán:</span>
          <span className="flex-1 border-b border-dotted border-black px-1">
            {diagSummary || '\u00A0'}
          </span>
        </div>
        <div className="h-[14px] border-b border-dotted border-black" />
      </div>

      {/* 3-column table */}
      <table className="mt-3 w-full border-collapse border border-black text-[11.5px]">
        <thead>
          <tr>
            <th className="w-[86px] border border-black px-2 py-2 text-center font-bold uppercase">
              NGÀY
              <br />
              GIỜ
            </th>
            <th className="w-[43%] border border-black px-2 py-2 text-center font-bold uppercase">
              DIỄN BIẾN BỆNH
            </th>
            <th className="border border-black px-2 py-2 text-center font-bold uppercase">
              CHỈ ĐỊNH ĐIỀU TRỊ
            </th>
          </tr>
        </thead>
        <tbody>
          {paddedRows.map((row, idx) => (
            <tr key={row ? row.id : `blank-${idx}`} className="align-top">
              <td className="h-9 border border-black px-1.5 py-1.5 text-center whitespace-pre-line">
                {row?.date_time || '\u00A0'}
              </td>
              <td className="h-9 border border-black px-2 py-1.5 whitespace-pre-line">
                {row?.progression || '\u00A0'}
              </td>
              <td className="h-9 border border-black px-2 py-1.5 whitespace-pre-line">
                {row?.orders || '\u00A0'}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
