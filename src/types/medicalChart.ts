import type { Patient } from './database'

export interface TreatmentSheetEntry {
  id: string
  date_time: string
  progression: string
  orders: string
}

export interface OutpatientChartFormData {
  // Header metadata
  managing_unit: string
  medical_id: string // Mã YT
  bed: string // Giường (cho Phiếu điều trị)
  sheet_number: string // Tờ số (cho Phiếu điều trị)

  // PHẦN I — I. HÀNH CHÍNH
  occupation: string // 4. Nghề nghiệp
  ethnicity: string // 5. Dân tộc
  ethnicity_code: string
  nationality: string // 6. Quốc tịch
  nationality_code: string
  house_number: string // 7. Số nhà
  hamlet_street: string // Thôn, phố
  ward_commune: string // Xã, phường
  district: string // Huyện (Q, Tx, Tp)
  province: string // Tỉnh, thành phố
  workplace: string // 8. Nơi làm việc
  patient_category: '1' | '2' | '3' | '4' | '' // 1. BHYT, 2. Thu phí, 3. Miễn, 4. Khác
  bhyt_number: string // 10. Số thẻ BHYT
  bhyt_valid_from: string // Có giá trị từ ngày
  relative_info: string // 12. Họ tên, địa chỉ thân nhân
  relative_phone: string // Số điện thoại thân nhân

  // PHẦN I — II. QUẢN LÝ NGƯỜI BỆNH
  admission_time: string // 13. Vào viện giờ:phút ngày (datetime-local)
  direct_to_exam: boolean // 14. Trực tiếp vào Khoa Khám bệnh
  referral_source: '1' | '2' | '3' | '' // 15. 1. Cơ quan y tế, 2. Tự đến, 3. Khác
  enter_dept_name: string // 16. Vào khoa
  enter_dept_time: string // giờ:phút ngày
  transfer_type: '1' | '2' | '3' | '' // 17. 1. Chuyển đến, 2. Chuyển đi, 3. CK
  transfer_destination: string // - Chuyển đến
  discharge_time: string // 18. Ra viện giờ ngày
  discharge_type: '1' | '2' | '3' | '4' | '' // 1. Ra viện, 2. Chuyển viện, 3. Trốn viện, 4. Xin ra viện
  total_treatment_days: string // 19. Tổng số ngày điều trị

  // PHẦN I — III. CHẨN ĐOÁN (YHHĐ & YHCT)
  yhhd_referral_diag: string // 20. Nơi chuyển đến
  yhhd_referral_code: string
  yhhd_exam_main: string // 21. Khoa Khám bệnh - Bệnh chính
  yhhd_exam_main_code: string
  yhhd_exam_sub: string // Bệnh kèm theo
  yhhd_exam_sub_code: string
  yhhd_has_procedure: boolean // + Thủ thuật
  yhhd_discharge_main: string // 22. Ra viện - Bệnh chính
  yhhd_discharge_main_code: string
  yhhd_discharge_sub: string // Bệnh kèm theo
  yhhd_discharge_sub_code: string
  yhhd_has_accident: boolean // + Tai biến
  yhhd_has_complication: boolean // + Biến chứng

  yhct_referral_diag: string // 23. Nơi chuyển đến
  yhct_referral_code: string
  yhct_exam_main: string // 24. Khoa Khám bệnh - Bệnh chính
  yhct_exam_main_code: string
  yhct_exam_sub: string // Bệnh kèm theo
  yhct_exam_sub_code: string
  yhct_has_procedure: boolean // + Thủ thuật
  yhct_discharge_main: string // 25. Ra viện - Bệnh chính
  yhct_discharge_main_code: string
  yhct_discharge_sub: string // Bệnh kèm theo
  yhct_discharge_sub_code: string
  yhct_has_accident: boolean // + Tai biến
  yhct_has_complication: boolean // + Biến chứng

  // PHẦN I — IV. KẾT QUẢ ĐIỀU TRỊ
  treatment_outcome: '1' | '2' | '3' | '4' | '5' | '' // 1. Khỏi, 2. Đỡ, 3. Không thay đổi, 4. Nặng hơn, 5. Tử vong
  sign_date: string // Ngày ký Phần I
  director_name: string
  head_of_dept_name: string
  treating_doctor_name: string

  // PHẦN II — A. Y HỌC HIỆN ĐẠI
  reason_for_visit: string // I. Lý do vào viện
  history_of_present_illness: string // II. Bệnh sử
  personal_history: string // III.1. Bản thân
  risk_factors: ('1' | '2' | '3' | '4' | '5')[] // 1. Dị ứng, 2. Rượu, 3. Ma túy, 4. Thuốc lá, 5. Khác
  risk_description: string // Mô tả (nếu có)
  disease_related_traits: string // Đặc điểm liên quan đến bệnh tật
  family_history: string // III.2. Gia đình

  // IV. Khám bệnh
  general_exam: string // 4.1 Khám toàn thân
  pulse: string // Mạch (lần/phút)
  temperature: string // Nhiệt độ (°C)
  blood_pressure: string // Huyết áp (mmHg)
  respiratory_rate: string // Nhịp thở (lần/phút)
  weight: string // Cân nặng (kg)
  height: string // Chiều cao (cm)
  bmi: string // BMI

  // 4.2 Khám bộ phận
  organ_circulatory: string // Tuần hoàn
  organ_respiratory: string // Hô hấp
  organ_digestive: string // Tiêu hóa
  organ_urogenital: string // Tiết niệu - sinh dục
  organ_neurological: string // Thần kinh
  organ_musculoskeletal: string // Cơ xương khớp
  organ_ent: string // Tai - Mũi - Họng
  organ_dental: string // Răng - Hàm - Mặt
  organ_eye: string // Mắt
  organ_endocrine_other: string // Nội tiết, dinh dưỡng và các bệnh lý khác

  // V. Tóm tắt kết quả cận lâm sàng
  paraclinical_summary: string

  // VI. Chẩn đoán YHHĐ (trong Phần II)
  part2_yhhd_main: string
  part2_yhhd_main_code: string
  part2_yhhd_sub: string
  part2_yhhd_sub_code: string
  part2_yhhd_diff: string // Phân biệt
  part2_yhhd_diff_code: string

  // PHẦN II — B. Y HỌC CỔ TRUYỀN
  tcm_vong_chan: string // I. Vọng chẩn
  tcm_van_chan_hear: string // II. Văn chẩn
  tcm_van_chan_ask: string // III. Vấn chẩn
  tcm_xuc_chan: string // IV.1. Xúc chẩn
  tcm_pulse_left: string // IV.2. Mạch tay trái
  tcm_pulse_right: string // IV.2. Mạch tay phải
  tcm_four_exam_summary: string // V. Tóm tắt Tứ chẩn
  tcm_bien_chung: string // VI. Biện chứng luận trị

  // VII. Chẩn đoán YHCT
  tcm_diag_benh_danh: string // 1. Bệnh danh
  tcm_diag_bat_cuong: string // 2. Bát cương
  tcm_diag_nguyen_nhan: string // 3. Nguyên nhân
  tcm_diag_tang_phu: string // 4. Tạng phủ
  tcm_diag_kinh_mach: string // 5. Kinh mạch
  tcm_diag_dinh_vi: string // 6. Định vị bệnh (dinh, vệ, khí, huyết)

  // PHẦN II — C. ĐIỀU TRỊ
  tcm_treatment_principle: string // I.1. Pháp điều trị
  tcm_herbal_method: string // I.2. Phương dược
  tcm_non_drug_method: string // I.2. Phương pháp điều trị không dùng thuốc
  modern_treatment_direction: string // II. Y học hiện đại: Hướng điều trị
  prognosis: string // Dự hậu (Tiên lượng)
  part2_sign_datetime: string // giờ ngày tháng năm ký Phần II

  // PHẦN III — TỔNG KẾT BỆNH ÁN RA VIỆN
  summary_reason: string // 1. Lý do vào viện
  summary_clinical_course: string // 2. Quá trình bệnh lý và diễn biến lâm sàng
  summary_paraclinical: string // 3. Kết quả xét nghiệm cận lâm sàng
  summary_yhhd_method: string // 5. Phương pháp điều trị - YHHĐ
  summary_yhct_method: string // 5. Phương pháp điều trị - YHCT
  summary_discharge_condition: string // 8. Tình trạng người bệnh khi ra viện
  summary_next_plan: string // 9. Hướng điều trị và các chế độ tiếp
  summary_sign_date: string // Ngày ký Phần III
}

export const OUTCOME_LABELS: Record<string, string> = {
  '1': 'Khỏi',
  '2': 'Đỡ',
  '3': 'Không thay đổi',
  '4': 'Nặng hơn',
  '5': 'Tử vong',
}

export function createDefaultChartFormData(
  patient?: Patient | null,
  doctorName?: string | null
): OutpatientChartFormData {
  const now = new Date()
  const pad = (n: number) => String(n).padStart(2, '0')
  const localDatetime = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}T${pad(now.getHours())}:${pad(now.getMinutes())}`
  const localDate = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`

  // Parse patient address parts best-effort ("Số nhà, Xã/Phường, Tỉnh/TP") as fallback
  const addrParts = (patient?.address ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
  let fallbackHouseNumber = ''
  let fallbackWardCommune = ''
  let fallbackProvince = ''
  if (addrParts.length >= 3) {
    fallbackProvince = addrParts[addrParts.length - 1]
    fallbackWardCommune = addrParts[addrParts.length - 2]
    fallbackHouseNumber = addrParts.slice(0, addrParts.length - 2).join(', ')
  } else if (addrParts.length === 2) {
    fallbackHouseNumber = addrParts[0]
    fallbackProvince = addrParts[1]
  } else if (addrParts.length === 1) {
    fallbackHouseNumber = addrParts[0]
  }

  const houseNumber = (patient?.address_house_no ?? '').trim() || fallbackHouseNumber
  const hamletStreet = (patient?.address_street ?? '').trim()
  const wardCommune = (patient?.address_ward ?? '').trim() || fallbackWardCommune
  const district = (patient?.address_district ?? '').trim()
  const province = (patient?.address_province ?? '').trim() || fallbackProvince
  const ethnicity = (patient?.ethnicity ?? '').trim() || 'Kinh'
  const ethnicityCode =
    (patient?.ethnicity_code ?? '').trim() || (ethnicity.toLowerCase() === 'kinh' ? '01' : '')
  const nationality = (patient?.nationality ?? '').trim() || 'Việt Nam'
  const nationalityCode =
    (patient?.nationality_code ?? '').trim() ||
    (nationality.toLowerCase() === 'việt nam' || nationality.toLowerCase() === 'viet nam'
      ? 'VN'
      : '')
  const rawCategory = (patient?.patient_category ?? '').trim()
  const patientCategory: OutpatientChartFormData['patient_category'] =
    rawCategory === '1' || rawCategory === '2' || rawCategory === '3' || rawCategory === '4'
      ? rawCategory
      : '2'

  return {
    managing_unit: 'SỞ Y TẾ TP. HỒ CHÍ MINH',
    medical_id: '',
    bed: '',
    sheet_number: '1',

    occupation: (patient?.occupation ?? '').trim(),
    ethnicity,
    ethnicity_code: ethnicityCode,
    nationality,
    nationality_code: nationalityCode,
    house_number: houseNumber,
    hamlet_street: hamletStreet,
    ward_commune: wardCommune,
    district,
    province,
    workplace:
      (patient?.workplace ?? '').trim() ||
      (patient?.company_name ?? '').trim() ||
      (patient?.company_address ?? '').trim(),
    patient_category: patientCategory,
    bhyt_number: (patient?.bhyt_number ?? '').trim(),
    bhyt_valid_from: (patient?.bhyt_valid_from ?? '').trim(),
    relative_info: (patient?.relative_info ?? '').trim(),
    relative_phone: (patient?.relative_phone ?? '').trim(),

    admission_time: localDatetime,
    direct_to_exam: true,
    referral_source: '2', // Tự đến
    enter_dept_name: 'Khám bệnh',
    enter_dept_time: localDatetime,
    transfer_type: '',
    transfer_destination: '',
    discharge_time: '',
    discharge_type: '',
    total_treatment_days: '1',

    yhhd_referral_diag: '',
    yhhd_referral_code: '',
    yhhd_exam_main: '',
    yhhd_exam_main_code: '',
    yhhd_exam_sub: '',
    yhhd_exam_sub_code: '',
    yhhd_has_procedure: false,
    yhhd_discharge_main: '',
    yhhd_discharge_main_code: '',
    yhhd_discharge_sub: '',
    yhhd_discharge_sub_code: '',
    yhhd_has_accident: false,
    yhhd_has_complication: false,

    yhct_referral_diag: '',
    yhct_referral_code: '',
    yhct_exam_main: '',
    yhct_exam_main_code: '',
    yhct_exam_sub: '',
    yhct_exam_sub_code: '',
    yhct_has_procedure: false,
    yhct_discharge_main: '',
    yhct_discharge_main_code: '',
    yhct_discharge_sub: '',
    yhct_discharge_sub_code: '',
    yhct_has_accident: false,
    yhct_has_complication: false,

    treatment_outcome: '',
    sign_date: localDate,
    director_name: '',
    head_of_dept_name: '',
    treating_doctor_name: doctorName || '',

    reason_for_visit: '',
    history_of_present_illness: '',
    personal_history: patient?.medical_history || '',
    risk_factors: [],
    risk_description: '',
    disease_related_traits: '',
    family_history: '',

    general_exam: '',
    pulse: '',
    temperature: '',
    blood_pressure: '',
    respiratory_rate: '',
    weight: '',
    height: '',
    bmi: '',

    organ_circulatory: '',
    organ_respiratory: '',
    organ_digestive: '',
    organ_urogenital: '',
    organ_neurological: '',
    organ_musculoskeletal: '',
    organ_ent: '',
    organ_dental: '',
    organ_eye: '',
    organ_endocrine_other: '',

    paraclinical_summary: '',

    part2_yhhd_main: '',
    part2_yhhd_main_code: '',
    part2_yhhd_sub: '',
    part2_yhhd_sub_code: '',
    part2_yhhd_diff: '',
    part2_yhhd_diff_code: '',

    tcm_vong_chan: '',
    tcm_van_chan_hear: '',
    tcm_van_chan_ask: '',
    tcm_xuc_chan: '',
    tcm_pulse_left: '',
    tcm_pulse_right: '',
    tcm_four_exam_summary: '',
    tcm_bien_chung: '',

    tcm_diag_benh_danh: '',
    tcm_diag_bat_cuong: '',
    tcm_diag_nguyen_nhan: '',
    tcm_diag_tang_phu: '',
    tcm_diag_kinh_mach: '',
    tcm_diag_dinh_vi: '',

    tcm_treatment_principle: '',
    tcm_herbal_method: '',
    tcm_non_drug_method: '',
    modern_treatment_direction: '',
    prognosis: '',
    part2_sign_datetime: localDatetime,

    summary_reason: '',
    summary_clinical_course: '',
    summary_paraclinical: '',
    summary_yhhd_method: '',
    summary_yhct_method: '',
    summary_discharge_condition: '',
    summary_next_plan: '',
    summary_sign_date: localDate,
  }
}

export function normalizeChartFormData(
  raw: unknown,
  patient?: Patient | null,
  doctorName?: string | null
): OutpatientChartFormData {
  const defaults = createDefaultChartFormData(patient, doctorName)
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return defaults
  }
  const obj = raw as Partial<OutpatientChartFormData>
  const merged = { ...defaults } as Record<string, unknown>
  for (const [k, v] of Object.entries(obj)) {
    if (v === undefined || v === null) continue
    if (typeof v === 'string') {
      if (v.trim() !== '') {
        merged[k] = v
      }
    } else {
      merged[k] = v
    }
  }
  merged.risk_factors = Array.isArray(obj.risk_factors)
    ? obj.risk_factors
    : defaults.risk_factors
  return merged as unknown as OutpatientChartFormData
}

export function normalizeTreatmentSheets(raw: unknown): TreatmentSheetEntry[] {
  if (!Array.isArray(raw)) return []
  return raw
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
    .map((item, idx) => ({
      id: typeof item.id === 'string' ? item.id : `row-${idx + 1}`,
      date_time: typeof item.date_time === 'string' ? item.date_time : '',
      progression: typeof item.progression === 'string' ? item.progression : '',
      orders: typeof item.orders === 'string' ? item.orders : '',
    }))
}
