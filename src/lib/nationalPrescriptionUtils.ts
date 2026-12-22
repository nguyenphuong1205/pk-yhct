import { supabase } from './supabase'
import type {
  Clinic,
  NationalPrescription,
  NationalPrescriptionItem,
  Patient,
} from '../types/database'

export interface NationalPrescriptionWithItems extends NationalPrescription {
  national_prescription_items: NationalPrescriptionItem[]
}

export const NATIONAL_PRESCRIPTION_TYPES = [
  { value: 'y', label: 'Y — Đơn thuốc Y học cổ truyền (YHCT)' },
  { value: 'c', label: 'C — Đơn thuốc cơ bản' },
  { value: 'h', label: 'H — Đơn thuốc hướng thần' },
  { value: 'n', label: 'N — Đơn thuốc gây nghiện' },
] as const

export function getPrescriptionTypeLabel(type: string): string {
  switch ((type || 'y').toLowerCase()) {
    case 'y':
      return 'Đơn thuốc YHCT (Y)'
    case 'c':
      return 'Đơn cơ bản (C)'
    case 'h':
      return 'Hướng thần (H)'
    case 'n':
      return 'Gây nghiện (N)'
    default:
      return type.toUpperCase()
  }
}

/**
 * Sinh mã Đơn thuốc quốc gia 14 ký tự theo chuẩn QĐ 808/QĐ-BYT (`donthuocquocgia.vn`):
 * [5 ký tự mã cơ sở KCB][7 ký tự ngẫu nhiên]-[loại đơn: y/c/h/n]
 */
export function generateNationalPrescriptionCode(
  facilityCode?: string | null,
  type: 'y' | 'c' | 'h' | 'n' = 'y'
): string {
  const cleanFacility = (facilityCode || '79001')
    .replace(/[^A-Za-z0-9]/g, '')
    .toUpperCase()
    .slice(0, 5)
    .padEnd(5, '0')
  const alphabet = '0123456789abcdefghijklmnopqrstuvwxyz'
  let rand = ''
  for (let i = 0; i < 7; i++) {
    rand += alphabet[Math.floor(Math.random() * alphabet.length)]
  }
  return `${cleanFacility}${rand}-${type}`
}

/**
 * Tạo payload JSON theo chuẩn cổng liên thông Đơn thuốc quốc gia (`api.donthuocquocgia.vn/api/v1/gui-don-thuoc`).
 */
export function buildNationalPrescriptionJson(rx: NationalPrescriptionWithItems) {
  const genderCode = rx.patient_gender === 'Nam' ? 2 : rx.patient_gender === 'Nữ' ? 3 : 1
  const pad = (n: number) => String(n).padStart(2, '0')
  const fmtDob = (iso: string | null) => {
    if (!iso) return ''
    const d = new Date(iso)
    if (Number.isNaN(d.getTime())) return iso
    return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}`
  }
  const fmtDateTime = (iso: string) => {
    const d = new Date(iso)
    if (Number.isNaN(d.getTime())) return iso
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`
  }

  const diagCodes = (rx.diagnosis_code || '')
    .split(/[;,]+/)
    .map((s) => s.trim())
    .filter(Boolean)
  const diagNames = (rx.diagnosis_name || '')
    .split(/[;]+/)
    .map((s) => s.trim())
    .filter(Boolean)

  const chanDoan =
    diagCodes.length > 0
      ? diagCodes.map((code, idx) => ({
          ma_chan_doan: code,
          ten_chan_doan: diagNames[idx] || rx.diagnosis_name || code,
          ket_luan: rx.diagnosis_name || '',
        }))
      : rx.diagnosis_name
        ? [{ ma_chan_doan: '', ten_chan_doan: rx.diagnosis_name, ket_luan: rx.diagnosis_name }]
        : []

  const sortedItems = [...(rx.national_prescription_items ?? [])].sort(
    (a, b) => a.line_no - b.line_no || a.id - b.id
  )

  return {
    loai_don_thuoc: rx.prescription_type,
    ma_don_thuoc: rx.prescription_code,
    ma_lien_thong_co_so_kham_chua_benh: rx.facility_code || '79001',
    ten_co_so_kham_chua_benh: rx.facility_name,
    ma_lien_thong_bac_si: rx.doctor_code || '',
    ho_ten_bac_si: rx.doctor_name || '',
    ho_ten_benh_nhan: rx.patient_name,
    ngay_sinh_benh_nhan: fmtDob(rx.patient_dob),
    ma_dinh_danh_y_te: rx.patient_cccd || '',
    ma_dinh_danh_cong_dan: rx.patient_cccd || '',
    can_nang: rx.patient_weight ?? 0,
    gioi_tinh: genderCode,
    ma_so_bao_hiem_y_te: rx.patient_bhyt || '',
    thong_tin_nguoi_giam_ho: rx.guardian_info || '',
    dia_chi: rx.patient_address || '',
    chan_doan: chanDoan,
    luu_y: rx.formula_name
      ? `Phương thang: ${rx.formula_name}${rx.dosage_days > 0 ? ` (${rx.dosage_days} thang)` : ''}`
      : '',
    hinh_thuc_dieu_tri: 2, // Ngoại trú
    dot_dung_thuoc: [],
    thong_tin_don_thuoc: sortedItems.map((it) => ({
      ma_thuoc: it.medicine_code || '',
      biet_duoc: it.medicine_name,
      ten_thuoc: it.medicine_name,
      so_luong: Number(it.quantity),
      don_vi_tinh: it.unit,
      cach_dung:
        it.usage_instructions ||
        (it.item_type === 'thuoc_thang' && rx.dosage_days > 0
          ? `${it.dosage_per_day ?? it.quantity}g/thang × ${rx.dosage_days} thang. ${rx.advice || ''}`.trim()
          : 'Theo chỉ định của bác sĩ'),
    })),
    loi_dan: rx.advice || '',
    so_dien_thoai_nguoi_kham_benh: rx.patient_phone || '',
    ngay_tai_kham: rx.follow_up_date || '',
    ngay_gio_ke_don: fmtDateTime(rx.prescribed_at),
    signature: '',
  }
}

export function downloadNationalPrescriptionJson(rx: NationalPrescriptionWithItems) {
  const payload = buildNationalPrescriptionJson(rx)
  const blob = new Blob([JSON.stringify(payload, null, 2)], {
    type: 'application/json;charset=utf-8',
  })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = `don-thuoc-quoc-gia-${rx.prescription_code}.json`
  a.click()
  URL.revokeObjectURL(url)
}

export function exportNationalPrescriptionsCsv(list: NationalPrescriptionWithItems[]) {
  const headers = [
    'Mã đơn thuốc',
    'Loại đơn',
    'Ngày kê đơn',
    'Họ tên bệnh nhân',
    'SĐT',
    'CCCD',
    'Chẩn đoán',
    'Bài thuốc',
    'Số thang',
    'Số vị / dòng thuốc',
    'Bác sĩ kê đơn',
    'Trạng thái',
  ]
  const esc = (v: string | number | null | undefined) =>
    `"${String(v ?? '').replace(/"/g, '""')}"`
  const lines = [headers.map(esc).join(',')]
  for (const rx of list) {
    lines.push(
      [
        rx.prescription_code,
        getPrescriptionTypeLabel(rx.prescription_type),
        rx.prescribed_at,
        rx.patient_name,
        rx.patient_phone,
        rx.patient_cccd,
        rx.diagnosis_name,
        rx.formula_name,
        rx.dosage_days,
        rx.national_prescription_items?.length ?? 0,
        rx.doctor_name,
        rx.status,
      ]
        .map(esc)
        .join(',')
    )
  }
  const blob = new Blob(['\uFEFF' + lines.join('\r\n')], {
    type: 'text/csv;charset=utf-8;',
  })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = `don-thuoc-quoc-gia-${new Date().toISOString().slice(0, 10)}.csv`
  a.click()
  URL.revokeObjectURL(url)
}

export interface SyncNationalPrescriptionParams {
  userId: string
  medicalRecordId: number
  patient: Pick<
    Patient,
    | 'id'
    | 'full_name'
    | 'date_of_birth'
    | 'gender'
    | 'cccd'
    | 'phone'
    | 'address'
    | 'bhyt_number'
    | 'relative_info'
  >
  clinic: Clinic | null
  doctorName?: string | null
  weight?: number | null
  diagnosisCode?: string | null
  diagnosisName?: string | null
  formulaName?: string | null
  dosageDays: number
  usageInstructions?: string | null
  otherNotes?: string | null
  prescribedAt?: string
  herbItems: Array<{
    herb_name: string
    dosage_grams: number
    notes?: string | null
  }>
  pillItems: Array<{
    medicine_name: string
    quantity: string
    usage_instructions?: string | null
  }>
}

/**
 * Tự động tạo hoặc cập nhật Đơn thuốc quốc gia (trạng thái 'Chờ liên thông')
 * mỗi khi Phiếu chỉ định có Kê đơn thuốc (thuốc thang hoặc thuốc thành phẩm).
 * Nếu đơn đã xóa hết thuốc và vẫn ở trạng thái 'Chờ liên thông', sẽ tự dọn bản chờ đó.
 */
export async function syncNationalPrescriptionForRecord(
  params: SyncNationalPrescriptionParams
): Promise<'created' | 'updated' | 'deleted' | 'skipped'> {
  const { data: existing } = await supabase
    .from('national_prescriptions')
    .select('id, status')
    .eq('medical_record_id', params.medicalRecordId)
    .neq('status', 'Đã hủy')
    .order('id', { ascending: false })
    .limit(1)
    .maybeSingle()

  const hasMedicines = params.herbItems.length > 0 || params.pillItems.length > 0

  if (!hasMedicines) {
    if (existing && existing.status === 'Chờ liên thông') {
      await supabase.from('national_prescriptions').delete().eq('id', existing.id)
      return 'deleted'
    }
    return 'skipped'
  }

  // Do not overwrite an already synced ('Đã liên thông') prescription
  if (existing && existing.status === 'Đã liên thông') {
    return 'skipped'
  }

  const dosageDays = params.herbItems.length > 0 ? Math.max(1, params.dosageDays || 1) : 0
  const adviceParts = [params.usageInstructions?.trim(), params.otherNotes?.trim()].filter(Boolean)
  const advice = adviceParts.join('\n') || null

  const itemsPayload: Array<{
    line_no: number
    item_type: 'thuoc_thang' | 'thanh_pham'
    medicine_code: string | null
    medicine_name: string
    unit: string
    quantity: number
    dosage_per_day: number | null
    usage_instructions: string | null
  }> = []

  let lineNo = 1
  for (const h of params.herbItems) {
    const perDay = Math.max(1, Number(h.dosage_grams) || 1)
    itemsPayload.push({
      line_no: lineNo++,
      item_type: 'thuoc_thang',
      medicine_code: null,
      medicine_name: h.herb_name,
      unit: 'g',
      quantity: perDay * Math.max(1, dosageDays),
      dosage_per_day: perDay,
      usage_instructions:
        h.notes?.trim() ||
        (dosageDays > 0 ? `${perDay}g/thang × ${dosageDays} thang` : `${perDay}g`),
    })
  }

  for (const p of params.pillItems) {
    const parsedQty = parseFloat(p.quantity)
    const qty = Number.isFinite(parsedQty) && parsedQty > 0 ? parsedQty : 1
    const unitMatch = p.quantity.replace(/^[0-9.,\s]+/, '').trim()
    itemsPayload.push({
      line_no: lineNo++,
      item_type: 'thanh_pham',
      medicine_code: null,
      medicine_name: p.medicine_name,
      unit: unitMatch || 'Hộp',
      quantity: qty,
      dosage_per_day: null,
      usage_instructions: p.usage_instructions?.trim() || null,
    })
  }

  const headerFields = {
    facility_code: params.clinic?.code || '79001',
    facility_name: params.clinic?.name || 'Phòng chẩn trị YHCT Minh Quân',
    facility_address: params.clinic?.address || null,
    facility_phone: params.clinic?.phone || null,
    doctor_name: params.doctorName || null,
    patient_name: params.patient.full_name.trim().toUpperCase(),
    patient_dob: params.patient.date_of_birth || null,
    patient_gender: params.patient.gender || null,
    patient_weight: params.weight ?? null,
    patient_bhyt: params.patient.bhyt_number || null,
    patient_cccd: params.patient.cccd || null,
    patient_phone: params.patient.phone || null,
    patient_address: params.patient.address || null,
    guardian_info: params.patient.relative_info || null,
    diagnosis_code: params.diagnosisCode || null,
    diagnosis_name: params.diagnosisName || null,
    formula_name: params.formulaName?.trim() || null,
    dosage_days: dosageDays,
    advice,
    prescribed_at: params.prescribedAt || new Date().toISOString(),
  }

  if (existing && existing.status === 'Chờ liên thông') {
    const { error: updErr } = await supabase
      .from('national_prescriptions')
      .update({
        ...headerFields,
        updated_at: new Date().toISOString(),
      })
      .eq('id', existing.id)
    if (updErr) throw updErr

    await supabase
      .from('national_prescription_items')
      .delete()
      .eq('prescription_id', existing.id)

    const { error: insItemsErr } = await supabase.from('national_prescription_items').insert(
      itemsPayload.map((it) => ({
        ...it,
        user_id: params.userId,
        prescription_id: existing.id,
      }))
    )
    if (insItemsErr) throw insItemsErr
    return 'updated'
  }

  const prescriptionCode = generateNationalPrescriptionCode(params.clinic?.code, 'y')
  const { data: created, error: insErr } = await supabase
    .from('national_prescriptions')
    .insert({
      ...headerFields,
      user_id: params.userId,
      patient_id: params.patient.id,
      medical_record_id: params.medicalRecordId,
      prescription_code: prescriptionCode,
      prescription_type: 'y',
      status: 'Chờ liên thông',
    })
    .select('id')
    .single()
  if (insErr || !created) throw insErr ?? new Error('Không thể tạo Đơn thuốc quốc gia.')

  const { error: insItemsErr } = await supabase.from('national_prescription_items').insert(
    itemsPayload.map((it) => ({
      ...it,
      user_id: params.userId,
      prescription_id: created.id,
    }))
  )
  if (insItemsErr) throw insItemsErr
  return 'created'
}
