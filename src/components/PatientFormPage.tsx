import { useEffect, useMemo, useState } from 'react'
import type { FormEvent } from 'react'
import { ArrowLeft, Building2, FileText, MapPin, Save } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { calculateAge } from '../lib/format'
import {
  SearchableCombo,
  loadVietnamAddresses,
} from './VietnamAddressInput'
import type { ProvinceEntry } from './VietnamAddressInput'
import type { Patient } from '../types/database'

export interface PatientAdminFormState {
  patient_code: string
  full_name: string
  gender: string
  date_of_birth: string
  phone: string
  cccd: string
  occupation: string
  ethnicity: string
  ethnicity_code: string
  nationality: string
  nationality_code: string
  address_house_no: string
  address_street: string
  address_ward: string
  address_district: string
  address_province: string
  workplace: string
  patient_category: '1' | '2' | '3' | '4' | ''
  bhyt_number: string
  bhyt_valid_from: string
  relative_info: string
  relative_phone: string
  tax_code: string
  company_name: string
  company_address: string
  medical_history: string
  notes: string
}

export const PATIENT_CATEGORY_LABELS: Record<string, string> = {
  '1': '1. BHYT',
  '2': '2. Thu phí',
  '3': '3. Miễn',
  '4': '4. Khác',
}

function parseFallbackAddress(rawAddress: string | null | undefined) {
  const parts = (rawAddress ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
  if (parts.length >= 4) {
    return {
      house_no: parts[0],
      street: parts.slice(1, parts.length - 2).join(', '),
      ward: parts[parts.length - 2],
      province: parts[parts.length - 1],
    }
  }
  if (parts.length === 3) {
    return {
      house_no: parts[0],
      street: '',
      ward: parts[1],
      province: parts[2],
    }
  }
  if (parts.length === 2) {
    return {
      house_no: parts[0],
      street: '',
      ward: '',
      province: parts[1],
    }
  }
  return {
    house_no: parts[0] ?? '',
    street: '',
    ward: '',
    province: '',
  }
}

function buildInitialForm(
  patient: Patient | null,
  nextCode: string
): PatientAdminFormState {
  if (!patient) {
    return {
      patient_code: nextCode,
      full_name: '',
      gender: 'Nữ',
      date_of_birth: '',
      phone: '',
      cccd: '',
      occupation: '',
      ethnicity: 'Kinh',
      ethnicity_code: '01',
      nationality: 'Việt Nam',
      nationality_code: 'VN',
      address_house_no: '',
      address_street: '',
      address_ward: '',
      address_district: '',
      address_province: '',
      workplace: '',
      patient_category: '2',
      bhyt_number: '',
      bhyt_valid_from: '',
      relative_info: '',
      relative_phone: '',
      tax_code: '',
      company_name: '',
      company_address: '',
      medical_history: '',
      notes: '',
    }
  }

  const fb = parseFallbackAddress(patient.address)
  const ethnicity = (patient.ethnicity ?? '').trim() || 'Kinh'
  const nationality = (patient.nationality ?? '').trim() || 'Việt Nam'
  const rawCat = (patient.patient_category ?? '').trim()
  const patientCategory: PatientAdminFormState['patient_category'] =
    rawCat === '1' || rawCat === '2' || rawCat === '3' || rawCat === '4' ? rawCat : '2'

  return {
    patient_code: patient.patient_code,
    full_name: patient.full_name,
    gender: patient.gender || 'Nữ',
    date_of_birth: patient.date_of_birth ?? '',
    phone: patient.phone ?? '',
    cccd: patient.cccd ?? '',
    occupation: patient.occupation ?? '',
    ethnicity,
    ethnicity_code:
      (patient.ethnicity_code ?? '').trim() || (ethnicity.toLowerCase() === 'kinh' ? '01' : ''),
    nationality,
    nationality_code:
      (patient.nationality_code ?? '').trim() ||
      (nationality.toLowerCase() === 'việt nam' || nationality.toLowerCase() === 'viet nam'
        ? 'VN'
        : ''),
    address_house_no: (patient.address_house_no ?? '').trim() || fb.house_no,
    address_street: (patient.address_street ?? '').trim() || fb.street,
    address_ward: (patient.address_ward ?? '').trim() || fb.ward,
    address_district: (patient.address_district ?? '').trim(),
    address_province: (patient.address_province ?? '').trim() || fb.province,
    workplace: (patient.workplace ?? '').trim(),
    patient_category: patientCategory,
    bhyt_number: (patient.bhyt_number ?? '').trim(),
    bhyt_valid_from: patient.bhyt_valid_from ?? '',
    relative_info: (patient.relative_info ?? '').trim(),
    relative_phone: (patient.relative_phone ?? '').trim(),
    tax_code: patient.tax_code ?? '',
    company_name: patient.company_name ?? '',
    company_address: patient.company_address ?? '',
    medical_history: patient.medical_history ?? '',
    notes: patient.notes ?? '',
  }
}

function composeFullAddress(f: PatientAdminFormState): string {
  const streetLine = [f.address_house_no.trim(), f.address_street.trim()]
    .filter(Boolean)
    .join(' ')
  return [
    streetLine,
    f.address_ward.trim(),
    f.address_district.trim(),
    f.address_province.trim(),
  ]
    .filter(Boolean)
    .join(', ')
}

interface PatientFormPageProps {
  editing: Patient | null
  nextCode: string
  userId: string
  onCancel: () => void
  onSaved: (patient: Patient, isNew: boolean) => void
  onNotify: (message: string, type?: 'success' | 'error') => void
}

export function PatientFormPage({
  editing,
  nextCode,
  userId,
  onCancel,
  onSaved,
  onNotify,
}: PatientFormPageProps) {
  const [form, setForm] = useState<PatientAdminFormState>(() =>
    buildInitialForm(editing, nextCode)
  )
  const [saving, setSaving] = useState(false)
  const [provinces, setProvinces] = useState<ProvinceEntry[]>([])
  const [loadingAddr, setLoadingAddr] = useState(true)

  useEffect(() => {
    setForm(buildInitialForm(editing, nextCode))
  }, [editing, nextCode])

  useEffect(() => {
    let active = true
    void loadVietnamAddresses().then((list) => {
      if (!active) return
      setProvinces(list)
      setLoadingAddr(false)
    })
    return () => {
      active = false
    }
  }, [])

  const provinceNames = useMemo(() => provinces.map((p) => p.name), [provinces])
  const wardOptions = useMemo(() => {
    if (!form.address_province) return []
    return provinces.find((p) => p.name === form.address_province)?.wards ?? []
  }, [provinces, form.address_province])

  const fullAddressPreview = useMemo(() => composeFullAddress(form), [form])
  const computedAge = useMemo(
    () => (form.date_of_birth ? calculateAge(form.date_of_birth) : '—'),
    [form.date_of_birth]
  )

  const patch = <K extends keyof PatientAdminFormState>(
    key: K,
    val: PatientAdminFormState[K]
  ) => {
    setForm((prev) => ({ ...prev, [key]: val }))
  }

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    const cleanName = form.full_name.trim().toLocaleUpperCase('vi-VN')
    if (!cleanName) {
      onNotify('Vui lòng nhập Họ và tên bệnh nhân.', 'error')
      return
    }

    setSaving(true)
    const composedAddress = composeFullAddress(form)

    const payload = {
      full_name: cleanName,
      gender: form.gender,
      date_of_birth: form.date_of_birth || null,
      phone: form.phone.trim() || null,
      cccd: form.cccd.trim() || null,
      occupation: form.occupation.trim() || null,
      ethnicity: form.ethnicity.trim() || 'Kinh',
      ethnicity_code: form.ethnicity_code.trim() || null,
      nationality: form.nationality.trim() || 'Việt Nam',
      nationality_code: form.nationality_code.trim() || null,
      address: composedAddress || null,
      address_house_no: form.address_house_no.trim() || null,
      address_street: form.address_street.trim() || null,
      address_ward: form.address_ward.trim() || null,
      address_district: form.address_district.trim() || null,
      address_province: form.address_province.trim() || null,
      workplace: form.workplace.trim() || null,
      patient_category: form.patient_category || '2',
      bhyt_number: form.bhyt_number.trim().toUpperCase() || null,
      bhyt_valid_from: form.bhyt_valid_from || null,
      relative_info: form.relative_info.trim() || null,
      relative_phone: form.relative_phone.trim() || null,
      tax_code: form.tax_code.trim() || null,
      company_name: form.company_name.trim() || null,
      company_address: form.company_address.trim() || null,
      constitution: editing?.constitution || 'Chưa phân loại',
      medical_history: form.medical_history.trim() || null,
      notes: form.notes.trim() || null,
    }

    try {
      if (editing) {
        const { data, error } = await supabase
          .from('patients')
          .update(payload)
          .eq('id', editing.id)
          .select('*')
          .single()
        if (error) throw error
        onNotify('Đã cập nhật hồ sơ bệnh nhân.')
        onSaved(data, false)
      } else {
        const { data, error } = await supabase
          .from('patients')
          .insert({
            ...payload,
            patient_code: nextCode,
            user_id: userId,
          })
          .select('*')
          .single()
        if (error) throw error
        onNotify(`Đã thêm bệnh nhân mới (Mã BN: ${data.patient_code}).`)
        onSaved(data, true)
      }
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : typeof err === 'object' &&
            err !== null &&
            'message' in err &&
            typeof err.message === 'string'
            ? err.message
            : 'Không thể lưu hồ sơ bệnh nhân.'
      onNotify(
        msg.includes('unique') ? 'Mã bệnh nhân này đã tồn tại. Vui lòng thử lại.' : msg,
        'error'
      )
    } finally {
      setSaving(false)
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-5">
      {/* Top Bar */}
      <div className="ui-card flex flex-wrap items-center justify-between gap-3 px-5 py-4">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onCancel}
            className="ui-btn-secondary px-3 text-xs font-semibold"
          >
            <ArrowLeft className="h-4 w-4" />
            Quay lại danh sách
          </button>
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-base font-bold text-stone-900">
              {editing ? 'Cập nhật hồ sơ bệnh nhân' : 'Thêm bệnh nhân mới'}
            </h2>
            <span className="rounded-lg bg-emerald-50 px-2.5 py-0.5 font-mono text-xs font-bold text-emerald-800 ring-1 ring-emerald-200">
              Mã BN: {form.patient_code}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button type="button" onClick={onCancel} className="ui-btn-secondary">
            Hủy
          </button>
          <button type="submit" disabled={saving} className="ui-btn-primary">
            <Save className="h-4 w-4" />
            {saving ? 'Đang lưu...' : editing ? 'Lưu thay đổi' : 'Thêm bệnh nhân'}
          </button>
        </div>
      </div>

      {/* Section I. HÀNH CHÍNH (MS: 19/BV-01) */}
      <section className="ui-section">
        <div className="space-y-4 p-5">
          {/* Row 1: Mã BN | 1. Họ và tên | 2. Ngày sinh + Tuổi | 3. Giới tính */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-12">
            <div className="sm:col-span-2">
              <label className="ui-label">Mã bệnh nhân</label>
              <input
                type="text"
                readOnly
                disabled
                value={form.patient_code}
                className="ui-input-readonly font-mono font-semibold"
              />
            </div>

            <div className="sm:col-span-4">
              <label className="ui-label">
                1. Họ và tên (In hoa) <span className="text-rose-500">*</span>
              </label>
              <input
                type="text"
                required
                autoFocus={!editing}
                value={form.full_name}
                onChange={(e) => patch('full_name', e.target.value)}
                onBlur={(e) => patch('full_name', e.target.value.trim().toLocaleUpperCase('vi-VN'))}
                placeholder="NGUYỄN VĂN A"
                className="ui-input font-semibold uppercase"
              />
            </div>

            <div className="sm:col-span-3">
              <label className="ui-label">2. Ngày tháng năm sinh</label>
              <input
                type="date"
                value={form.date_of_birth}
                onChange={(e) => patch('date_of_birth', e.target.value)}
                className="ui-input px-3"
              />
            </div>

            <div className="sm:col-span-1">
              <label className="ui-label">Tuổi</label>
              <input
                type="text"
                readOnly
                value={computedAge}
                className="ui-input-readonly bg-stone-50 px-2.5 text-center text-stone-700"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="ui-label">3. Giới tính</label>
              <select
                value={form.gender}
                onChange={(e) => patch('gender', e.target.value)}
                className="ui-select"
              >
                <option value="Nam">Nam</option>
                <option value="Nữ">Nữ</option>
                <option value="Khác">Khác</option>
              </select>
            </div>
          </div>

          {/* Row 2: Số điện thoại | Số CCCD | 4. Nghề nghiệp */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-12">
            <div className="sm:col-span-4">
              <label className="ui-label">Số điện thoại</label>
              <input
                type="tel"
                value={form.phone}
                onChange={(e) => patch('phone', e.target.value)}
                placeholder="09xx xxx xxx"
                className="ui-input"
              />
            </div>
            <div className="sm:col-span-4">
              <label className="ui-label">Số CCCD</label>
              <input
                type="text"
                value={form.cccd}
                onChange={(e) => patch('cccd', e.target.value)}
                placeholder="12 chữ số CCCD"
                className="ui-input font-mono"
              />
            </div>
            <div className="sm:col-span-4">
              <label className="ui-label">4. Nghề nghiệp</label>
              <input
                type="text"
                value={form.occupation}
                onChange={(e) => patch('occupation', e.target.value)}
                placeholder="VD: Nhân viên văn phòng, Hưu trí..."
                className="ui-input"
              />
            </div>
          </div>

          {/* Row 3: 5. Dân tộc + Mã | 6. Quốc tịch + Mã | 8. Nơi làm việc */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-12">
            <div className="flex gap-2 sm:col-span-4">
              <div className="flex-1">
                <label className="ui-label">5. Dân tộc</label>
                <input
                  type="text"
                  value={form.ethnicity}
                  onChange={(e) => patch('ethnicity', e.target.value)}
                  placeholder="Kinh"
                  className="ui-input"
                />
              </div>
              <div className="w-20">
                <label className="ui-label">Mã</label>
                <input
                  type="text"
                  maxLength={2}
                  value={form.ethnicity_code}
                  onChange={(e) => patch('ethnicity_code', e.target.value)}
                  placeholder="01"
                  className="ui-input px-2.5 text-center font-mono"
                />
              </div>
            </div>

            <div className="flex gap-2 sm:col-span-4">
              <div className="flex-1">
                <label className="ui-label">6. Quốc tịch</label>
                <input
                  type="text"
                  value={form.nationality}
                  onChange={(e) => patch('nationality', e.target.value)}
                  placeholder="Việt Nam"
                  className="ui-input"
                />
              </div>
              <div className="w-20">
                <label className="ui-label">Mã</label>
                <input
                  type="text"
                  maxLength={3}
                  value={form.nationality_code}
                  onChange={(e) => patch('nationality_code', e.target.value.toUpperCase())}
                  placeholder="VN"
                  className="ui-input px-2.5 text-center font-mono uppercase"
                />
              </div>
            </div>

            <div className="sm:col-span-4">
              <label className="ui-label">8. Nơi làm việc</label>
              <input
                type="text"
                value={form.workplace}
                onChange={(e) => patch('workplace', e.target.value)}
                placeholder="Cơ quan / Công ty / Trường học..."
                className="ui-input"
              />
            </div>
          </div>

          {/* Row 4: Địa chỉ liên hệ */}
          <div className="space-y-3 rounded-xl border border-stone-200/80 bg-stone-50/60 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-stone-700">
                <MapPin className="h-4 w-4 text-emerald-700" />
                Địa chỉ liên hệ
              </span>
              {fullAddressPreview && (
                <span className="text-xs text-stone-500">
                  Hiển thị: <strong className="text-stone-700">{fullAddressPreview}</strong>
                </span>
              )}
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <SearchableCombo
                label="Tỉnh, thành phố"
                options={provinceNames}
                value={form.address_province}
                onChange={(nextProvince) =>
                  setForm((prev) => ({
                    ...prev,
                    address_province: nextProvince,
                    address_ward: '',
                  }))
                }
                placeholder="Chọn Tỉnh / Thành phố..."
                loading={loadingAddr}
              />
              <SearchableCombo
                label="Xã, phường"
                options={wardOptions}
                value={form.address_ward}
                onChange={(nextWard) => patch('address_ward', nextWard)}
                placeholder={form.address_province ? 'Chọn Xã / Phường...' : 'Chọn Tỉnh/TP trước'}
                disabled={!form.address_province}
              />
              <div>
                <label className="ui-label">Huyện (Q, Tx, Tp)</label>
                <input
                  type="text"
                  value={form.address_district}
                  onChange={(e) => patch('address_district', e.target.value)}
                  placeholder="Quận / Huyện (nếu ghi theo mẫu cũ)"
                  className="ui-input"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="ui-label">Số nhà</label>
                <input
                  type="text"
                  value={form.address_house_no}
                  onChange={(e) => patch('address_house_no', e.target.value)}
                  placeholder="VD: 123/4A"
                  className="ui-input"
                />
              </div>
              <div>
                <label className="ui-label">Thôn, phố</label>
                <input
                  type="text"
                  value={form.address_street}
                  onChange={(e) => patch('address_street', e.target.value)}
                  placeholder="VD: Đường Nguyễn Trãi / Ấp 2"
                  className="ui-input"
                />
              </div>
            </div>
          </div>

          {/* Row 5: 9. Đối tượng | 10. Số thẻ BHYT | Giá trị từ ngày */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-12">
            <div className="sm:col-span-3">
              <label className="ui-label">9. Đối tượng</label>
              <select
                value={form.patient_category}
                onChange={(e) =>
                  patch(
                    'patient_category',
                    e.target.value as PatientAdminFormState['patient_category']
                  )
                }
                className="ui-select"
              >
                <option value="">-- Chọn đối tượng --</option>
                <option value="1">1. BHYT</option>
                <option value="2">2. Thu phí</option>
                <option value="3">3. Miễn</option>
                <option value="4">4. Khác</option>
              </select>
            </div>
            <div className="sm:col-span-5">
              <label className="ui-label">10. Số thẻ BHYT</label>
              <input
                type="text"
                value={form.bhyt_number}
                onChange={(e) => patch('bhyt_number', e.target.value.toUpperCase())}
                placeholder="VD: DN479..."
                className="ui-input font-mono uppercase"
              />
            </div>
            <div className="sm:col-span-4">
              <label className="ui-label">BHYT có giá trị từ ngày</label>
              <input
                type="date"
                value={form.bhyt_valid_from}
                onChange={(e) => patch('bhyt_valid_from', e.target.value)}
                className="ui-input px-3"
              />
            </div>
          </div>

          {/* Row 6: 12. Thân nhân */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-12">
            <div className="sm:col-span-8">
              <label className="ui-label">12. Họ tên, địa chỉ thân nhân khi cần báo tin</label>
              <input
                type="text"
                value={form.relative_info}
                onChange={(e) => patch('relative_info', e.target.value)}
                placeholder="Họ và tên, quan hệ, địa chỉ thân nhân..."
                className="ui-input"
              />
            </div>
            <div className="sm:col-span-4">
              <label className="ui-label">Số điện thoại thân nhân</label>
              <input
                type="tel"
                value={form.relative_phone}
                onChange={(e) => patch('relative_phone', e.target.value)}
                placeholder="09xx xxx xxx"
                className="ui-input"
              />
            </div>
          </div>
        </div>
      </section>

      {/* Section II: Thông tin xuất hóa đơn công ty & Tiền sử */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <section className="ui-section">
          <div className="ui-section-header">
            <Building2 className="h-4 w-4 text-emerald-700" />
            <h3 className="text-xs font-bold uppercase tracking-wide text-stone-700">
              Thông tin xuất hóa đơn công ty (nếu có)
            </h3>
          </div>
          <div className="space-y-3.5 p-5">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div>
                <label className="ui-label">Mã số thuế</label>
                <input
                  type="text"
                  value={form.tax_code}
                  onChange={(e) => patch('tax_code', e.target.value)}
                  placeholder="VD: 010xxxxxxx"
                  className="ui-input font-mono"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="ui-label">Tên công ty</label>
                <input
                  type="text"
                  value={form.company_name}
                  onChange={(e) => patch('company_name', e.target.value)}
                  placeholder="VD: Công ty TNHH..."
                  className="ui-input"
                />
              </div>
            </div>
            <div>
              <label className="ui-label">Địa chỉ công ty</label>
              <input
                type="text"
                value={form.company_address}
                onChange={(e) => patch('company_address', e.target.value)}
                placeholder="Địa chỉ trụ sở công ty trên hóa đơn điện tử"
                className="ui-input"
              />
            </div>
          </div>
        </section>

        <section className="ui-section">
          <div className="ui-section-header">
            <FileText className="h-4 w-4 text-emerald-700" />
            <h3 className="text-xs font-bold uppercase tracking-wide text-stone-700">
              Tiền sử bệnh / Dị ứng & Ghi chú
            </h3>
          </div>
          <div className="space-y-3.5 p-5">
            <div>
              <label className="ui-label">Tiền sử bệnh / Dị ứng thuốc</label>
              <textarea
                rows={2}
                value={form.medical_history}
                onChange={(e) => patch('medical_history', e.target.value)}
                placeholder="VD: Tăng huyết áp, đái tháo đường, dị ứng hải sản..."
                className="ui-input"
              />
            </div>
            <div>
              <label className="ui-label">Ghi chú thêm</label>
              <input
                type="text"
                value={form.notes}
                onChange={(e) => patch('notes', e.target.value)}
                placeholder="Ghi chú nội bộ phòng khám..."
                className="ui-input"
              />
            </div>
          </div>
        </section>
      </div>
    </form>
  )
}
