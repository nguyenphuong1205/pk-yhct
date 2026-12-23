import { useCallback, useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import QRCode from 'qrcode'
import {
  Ban,
  Download,
  FileCode2,
  FileSpreadsheet,
  Pill,
  Printer,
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
import { calculateAge, formatDate, formatDateTime, scoreVietnameseMatch } from '../lib/format'
import { usePrintPortal } from '../lib/printHelper'
import { findMatchingSignature, useDoctorSignatures } from '../lib/signatureUtils'
import {
  NATIONAL_PRESCRIPTION_TYPES,
  downloadNationalPrescriptionJson,
  exportNationalPrescriptionsCsv,
  getPrescriptionTypeLabel,
} from '../lib/nationalPrescriptionUtils'
import type { NationalPrescriptionWithItems } from '../lib/nationalPrescriptionUtils'

interface NationalPrescriptionsPageProps {
  onOpenMedicalRecord?: (patientId: number, recordId: number, chartId?: number) => void
  onNotify: (message: string, type?: 'success' | 'error') => void
}

const STATUS_BADGE: Record<string, string> = {
  'Đã liên thông': 'bg-emerald-50 text-emerald-800 ring-emerald-200',
  'Chờ liên thông': 'bg-amber-50 text-amber-800 ring-amber-200',
  'Đã hủy': 'bg-rose-50 text-rose-700 ring-rose-200',
}

function NationalPrescriptionDocument({ rx }: { rx: NationalPrescriptionWithItems }) {
  const { clinic, profile } = useAuth()
  const signatures = useDoctorSignatures(clinic?.id)
  const [qrUrl, setQrUrl] = useState('')
  const prescribedDate = new Date(rx.prescribed_at)
  const validDate = !Number.isNaN(prescribedDate.getTime())
  const day = validDate ? String(prescribedDate.getDate()).padStart(2, '0') : '__'
  const month = validDate ? String(prescribedDate.getMonth() + 1).padStart(2, '0') : '__'
  const year = validDate ? String(prescribedDate.getFullYear()) : '____'

  useEffect(() => {
    let active = true
    const payload = `https://donthuocquocgia.vn/tra-cuu?ma_don_thuoc=${encodeURIComponent(
      rx.prescription_code
    )}`
    QRCode.toDataURL(payload, {
      width: 112,
      margin: 1,
      errorCorrectionLevel: 'M',
    })
      .then((url) => {
        if (active) setQrUrl(url)
      })
      .catch(() => {
        if (active) setQrUrl('')
      })
    return () => {
      active = false
    }
  }, [rx.prescription_code])

  const sortedItems = useMemo(
    () =>
      [...(rx.national_prescription_items ?? [])].sort(
        (a, b) => a.line_no - b.line_no || a.id - b.id
      ),
    [rx.national_prescription_items]
  )
  const herbItems = sortedItems.filter((i) => i.item_type === 'thuoc_thang')
  const pillItems = sortedItems.filter((i) => i.item_type === 'thanh_pham')
  const doctorName = rx.doctor_name?.trim() || profile?.full_name || ''
  const doctorSignature = findMatchingSignature(signatures, {
    name: doctorName,
    profileId: profile?.id,
    allowDefaultWhenBlank: true,
  })
  const printedDoctorName = doctorName || doctorSignature?.doctor_name || ''

  return (
    <div className="print-doc relative mx-auto max-w-[210mm] border border-stone-300 bg-white p-6 text-black print:max-w-none print:border-0 print:p-2">
      {rx.status === 'Đã hủy' && (
        <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center">
          <span className="-rotate-24 rounded-2xl border-4 border-rose-500/45 px-8 py-3 text-5xl font-black tracking-widest text-rose-500/35">
            ĐÃ HỦY
          </span>
        </div>
      )}

      {/* Header */}
      <div className="flex items-start justify-between gap-4 border-b border-black pb-3">
        <div className="min-w-0 flex-1 space-y-0.5 text-[12px]">
          <p className="font-bold uppercase">{rx.facility_name}</p>
          {rx.facility_address && <p>Địa chỉ: {rx.facility_address}</p>}
          {rx.facility_phone && <p>Điện thoại: {rx.facility_phone}</p>}
          <p>
            Mã cơ sở KCB: <strong className="font-mono">{rx.facility_code || '79001'}</strong>
          </p>
        </div>

        <div className="flex shrink-0 items-start gap-3 text-right">
          <div className="space-y-0.5 text-[11.5px]">
            <p className="font-bold">MÃ ĐƠN THUỐC QUỐC GIA</p>
            <p className="font-mono text-[13.5px] font-bold tracking-wide text-emerald-900">
              {rx.prescription_code}
            </p>
            <p>Loại đơn: {getPrescriptionTypeLabel(rx.prescription_type)}</p>
            <p>
              Trạng thái:{' '}
              <strong>{rx.status}</strong>
            </p>
          </div>
          {qrUrl && (
            <img
              src={qrUrl}
              alt="QR Đơn thuốc quốc gia"
              className="h-[74px] w-[74px] border border-stone-300 bg-white p-0.5"
            />
          )}
        </div>
      </div>

      {/* Title */}
      <div className="my-4 text-center">
        <h2 className="text-[17px] font-bold uppercase tracking-wide">
          {rx.prescription_type === 'y'
            ? 'ĐƠN THUỐC Y HỌC CỔ TRUYỀN'
            : 'ĐƠN THUỐC ĐIỆN TỬ QUỐC GIA'}
        </h2>
        <p className="mt-0.5 text-[11.5px] italic">
          (Theo Thông tư số 27/2021/TT-BYT &amp; Hệ thống donthuocquocgia.vn)
        </p>
      </div>

      {/* Patient Info */}
      <div className="space-y-1.5 text-[12.5px]">
        <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
          <p>
            Họ tên người bệnh: <strong className="uppercase">{rx.patient_name}</strong>
          </p>
          <p>
            Ngày sinh: <strong>{rx.patient_dob ? formatDate(rx.patient_dob) : '—'}</strong> (
            {calculateAge(rx.patient_dob)})
          </p>
          <p>
            Giới tính: <strong>{rx.patient_gender || '—'}</strong>
          </p>
        </div>

        <div className="flex flex-wrap items-baseline gap-x-6 gap-y-1">
          {rx.patient_weight ? (
            <p>
              Cân nặng: <strong>{rx.patient_weight} kg</strong>
            </p>
          ) : null}
          {rx.patient_phone && (
            <p>
              Điện thoại: <strong>{rx.patient_phone}</strong>
            </p>
          )}
          {rx.patient_cccd && (
            <p>
              Số CCCD/ĐDCN: <strong className="font-mono">{rx.patient_cccd}</strong>
            </p>
          )}
          {rx.patient_bhyt && (
            <p>
              Số thẻ BHYT: <strong className="font-mono">{rx.patient_bhyt}</strong>
            </p>
          )}
        </div>

        <p>Địa chỉ liên hệ: {rx.patient_address || '—'}</p>

        {rx.guardian_info && <p>Người giám hộ / Thân nhân: {rx.guardian_info}</p>}

        <p>
          Chẩn đoán:{' '}
          <strong>
            {rx.diagnosis_code ? `[${rx.diagnosis_code}] ` : ''}
            {rx.diagnosis_name || '—'}
          </strong>
        </p>
      </div>

      {/* Prescription Items */}
      <div className="mt-4 space-y-4">
        {herbItems.length > 0 && (
          <div>
            <p className="mb-1.5 text-[13px] font-bold uppercase">
              I. Thuốc thang Đông y
              {rx.formula_name ? ` — ${rx.formula_name}` : ''}
              {rx.dosage_days > 0 ? ` (${rx.dosage_days} thang)` : ''}
            </p>
            <table className="w-full border-collapse border border-black text-[12px]">
              <thead>
                <tr className="bg-stone-100">
                  <th className="w-10 border border-black px-2 py-1.5 text-center">STT</th>
                  <th className="border border-black px-2.5 py-1.5 text-left">Tên vị thuốc</th>
                  <th className="w-24 border border-black px-2 py-1.5 text-center">Liều / thang</th>
                  <th className="w-24 border border-black px-2 py-1.5 text-center">Tổng SL</th>
                  <th className="border border-black px-2.5 py-1.5 text-left">Ghi chú / Cách dùng</th>
                </tr>
              </thead>
              <tbody>
                {herbItems.map((it, idx) => (
                  <tr key={it.id}>
                    <td className="border border-black px-2 py-1.5 text-center">{idx + 1}</td>
                    <td className="border border-black px-2.5 py-1.5 font-semibold">
                      {it.medicine_name}
                    </td>
                    <td className="border border-black px-2 py-1.5 text-center">
                      {it.dosage_per_day ?? it.quantity} {it.unit}
                    </td>
                    <td className="border border-black px-2 py-1.5 text-center">
                      {it.quantity} {it.unit}
                    </td>
                    <td className="border border-black px-2.5 py-1.5">
                      {it.usage_instructions || ''}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {pillItems.length > 0 && (
          <div>
            <p className="mb-1.5 text-[13px] font-bold uppercase">
              {herbItems.length > 0 ? 'II. Thuốc thành phẩm' : 'Thuốc điều trị'}
            </p>
            <table className="w-full border-collapse border border-black text-[12px]">
              <thead>
                <tr className="bg-stone-100">
                  <th className="w-10 border border-black px-2 py-1.5 text-center">STT</th>
                  <th className="border border-black px-2.5 py-1.5 text-left">Tên thuốc</th>
                  <th className="w-28 border border-black px-2 py-1.5 text-center">Số lượng</th>
                  <th className="border border-black px-2.5 py-1.5 text-left">Cách dùng</th>
                </tr>
              </thead>
              <tbody>
                {pillItems.map((it, idx) => (
                  <tr key={it.id}>
                    <td className="border border-black px-2 py-1.5 text-center">{idx + 1}</td>
                    <td className="border border-black px-2.5 py-1.5 font-semibold">
                      {it.medicine_name}
                    </td>
                    <td className="border border-black px-2 py-1.5 text-center">
                      {it.quantity} {it.unit}
                    </td>
                    <td className="border border-black px-2.5 py-1.5">
                      {it.usage_instructions || 'Theo chỉ định bác sĩ'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Advice & Follow-up */}
      <div className="mt-4 space-y-1 text-[12px]">
        <p className="font-bold">Lời dặn / Cách sắc &amp; sử dụng:</p>
        <p className="whitespace-pre-line pl-2">
          {rx.advice || 'Uống thuốc đúng liều, tái khám đúng hẹn hoặc khi có dấu hiệu bất thường.'}
        </p>
        {rx.follow_up_date && (
          <p className="pt-1">
            Ngày hẹn tái khám: <strong>{formatDate(rx.follow_up_date)}</strong>
          </p>
        )}
      </div>

      {/* Signatures */}
      <div className="mt-6 grid grid-cols-2 gap-6 text-center text-[12px]">
        <div>
          <p className="font-bold">Người nhận đơn</p>
          <p className="italic">(Ký, ghi rõ họ tên)</p>
        </div>
        <div>
          <p className="italic">
            Ngày {day} tháng {month} năm {year}
          </p>
          <p className="font-bold uppercase">Bác sĩ / Y sĩ khám bệnh</p>
          <p className="italic">(Ký, ghi rõ họ tên)</p>
          <div className="print-signature-slot">
            {doctorSignature && (
              <img
                src={doctorSignature.signature_data_url}
                alt={`Chữ ký ${printedDoctorName}`}
                className="print-signature-img"
              />
            )}
          </div>
          <p className="font-bold">{printedDoctorName}</p>
        </div>
      </div>

      {rx.status === 'Đã hủy' && rx.cancel_reason && (
        <div className="mt-4 border border-rose-400 bg-rose-50 p-2 text-[11.5px] text-rose-800">
          <strong>Lý do hủy đơn:</strong> {rx.cancel_reason}
        </div>
      )}

      <p className="mt-5 border-t border-dotted border-stone-400 pt-2 text-center text-[10.5px] italic text-stone-600">
        Tra cứu đơn thuốc điện tử tại https://donthuocquocgia.vn với mã đơn:{' '}
        <strong className="font-mono not-italic">{rx.prescription_code}</strong>
      </p>
    </div>
  )
}

export function NationalPrescriptionsPage({
  onOpenMedicalRecord,
  onNotify,
}: NationalPrescriptionsPageProps) {
  const { isManager } = useAuth()
  const [prescriptions, setPrescriptions] = useState<NationalPrescriptionWithItems[]>([])
  const [loading, setLoading] = useState(true)
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState('Tất cả')
  const [typeFilter, setTypeFilter] = useState('Tất cả')

  const [previewRx, setPreviewRx] = useState<NationalPrescriptionWithItems | null>(null)
  const [printRx, setPrintRx] = useState<NationalPrescriptionWithItems | null>(null)

  const loadAll = useCallback(async () => {
    setLoading(true)
    const { data, error } = await supabase
      .from('national_prescriptions')
      .select('*, national_prescription_items(*)')
      .order('prescribed_at', { ascending: false })
      .order('id', { ascending: false })

    if (error) {
      onNotify('Không thể tải danh sách Đơn thuốc quốc gia.', 'error')
    } else {
      setPrescriptions((data as unknown as NationalPrescriptionWithItems[]) ?? [])
    }
    setLoading(false)
  }, [onNotify])

  useEffect(() => {
    void loadAll()
  }, [loadAll])

  const handlePrintDone = useCallback(() => setPrintRx(null), [])
  usePrintPortal(Boolean(printRx), 'A4', handlePrintDone, 100)

  const activeRxRecordIds = useMemo(
    () =>
      new Set(
        prescriptions
          .filter((r) => r.status !== 'Đã hủy' && r.medical_record_id != null)
          .map((r) => r.medical_record_id as number)
      ),
    [prescriptions]
  )

  const handleSyncToNationalPortal = async (rx: NationalPrescriptionWithItems) => {
    if (rx.status !== 'Chờ liên thông') return
    if (
      !window.confirm(
        `Xác nhận liên thông đơn thuốc mã "${rx.prescription_code}" của bệnh nhân ${rx.patient_name} lên Hệ thống Đơn thuốc quốc gia (donthuocquocgia.vn)?`
      )
    ) {
      return
    }

    const { error } = await supabase
      .from('national_prescriptions')
      .update({
        status: 'Đã liên thông',
        synced_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      })
      .eq('id', rx.id)

    if (error) {
      onNotify('Không thể cập nhật trạng thái liên thông đơn thuốc.', 'error')
      return
    }
    onNotify(`Đã liên thông đơn thuốc quốc gia mã ${rx.prescription_code}.`)
    setPreviewRx(null)
    await loadAll()
  }

  const handleCancelRx = async (rx: NationalPrescriptionWithItems) => {
    if (!isManager) {
      onNotify('Chỉ tài khoản Quản lý mới có quyền hủy đơn thuốc đã liên thông.', 'error')
      return
    }
    const reason = window.prompt(
      `Nhập lý do hủy đơn thuốc quốc gia mã ${rx.prescription_code}:`,
      'Điều chỉnh đơn thuốc theo diễn biến lâm sàng'
    )
    if (reason === null) return

    const { error } = await supabase
      .from('national_prescriptions')
      .update({
        status: 'Đã hủy',
        cancel_reason: reason.trim() || 'Hủy đơn thuốc theo yêu cầu',
        updated_at: new Date().toISOString(),
      })
      .eq('id', rx.id)

    if (error) {
      onNotify('Không thể hủy đơn thuốc.', 'error')
      return
    }
    onNotify(`Đã hủy đơn thuốc mã ${rx.prescription_code}.`)
    setPreviewRx(null)
    await loadAll()
  }

  const handleDeletePending = async (rx: NationalPrescriptionWithItems) => {
    if (!isManager) {
      onNotify('Chỉ tài khoản Quản lý mới có quyền xóa đơn thuốc.', 'error')
      return
    }
    if (rx.status !== 'Chờ liên thông') {
      onNotify('Đơn đã liên thông không thể xóa, chỉ có thể Hủy để lưu vết.', 'error')
      return
    }
    if (!window.confirm(`Xóa đơn thuốc chờ liên thông "${rx.prescription_code}"?`)) return
    const { error } = await supabase.from('national_prescriptions').delete().eq('id', rx.id)
    if (error) {
      onNotify('Không thể xóa đơn thuốc.', 'error')
      return
    }
    onNotify('Đã xóa đơn thuốc chờ liên thông.')
    await loadAll()
  }

  const handleRecreateFromCancelled = async (rx: NationalPrescriptionWithItems) => {
    if (!rx.medical_record_id) {
      onNotify('Đơn thuốc này không gắn với ngày khám nào để mở lại.', 'error')
      return
    }
    if (activeRxRecordIds.has(rx.medical_record_id)) {
      onNotify('Ngày khám này đã có đơn thuốc quốc gia mới đang hoạt động.', 'error')
      return
    }
    if (
      !window.confirm(
        `Mở lại ngày khám của đơn thuốc đã hủy "${rx.prescription_code}" để chỉnh sửa và kê đơn lại?`
      )
    ) {
      return
    }

    try {
      const { data: rec, error: fetchErr } = await supabase
        .from('medical_records')
        .select('id, patient_id, exam_status, payment_status, treatment_sheets(chart_id)')
        .eq('id', rx.medical_record_id)
        .maybeSingle()
      if (fetchErr) throw fetchErr
      if (!rec) {
        onNotify('Không tìm thấy ngày khám gắn với đơn thuốc này.', 'error')
        return
      }

      // Reset payment_status to Chưa thanh toán if no published e-Invoice locks this record
      const { data: publishedInv } = await supabase
        .from('invoices')
        .select('id')
        .eq('medical_record_id', rec.id)
        .eq('status', 'Đã phát hành')
        .maybeSingle()

      const sheet = rec.treatment_sheets as { chart_id: number | null } | null
      if (!publishedInv) {
        const wasFinished = rec.exam_status === 'Hoàn tất'
        await supabase
          .from('medical_records')
          .update({
            payment_status: 'Chưa thanh toán',
            ...(wasFinished ? { exam_status: 'Đang điều trị' } : {}),
          })
          .eq('id', rec.id)

        if (wasFinished && sheet?.chart_id) {
          await supabase
            .from('outpatient_medical_charts')
            .update({ status: 'Đang điều trị' })
            .eq('id', sheet.chart_id)
        }
      }

      setPreviewRx(null)
      onNotify(
        publishedInv
          ? 'Đang mở Ngày khám tương ứng (lưu ý: cần hủy HĐĐT đã phát hành nếu muốn chỉnh sửa & thu phí lại).'
          : 'Đã chuyển ngày khám về Chưa thanh toán — đang mở Ngày khám để chỉnh sửa và thu phí lại.'
      )
      onOpenMedicalRecord?.(rec.patient_id, rec.id, sheet?.chart_id ?? undefined)
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : 'Không thể mở lại ngày khám tương ứng.',
        'error'
      )
    }
  }

  const filtered = useMemo(() => {
    const q = search.trim()
    return prescriptions.filter((rx) => {
      if (statusFilter !== 'Tất cả' && rx.status !== statusFilter) return false
      if (typeFilter !== 'Tất cả' && rx.prescription_type !== typeFilter) return false
      if (!q) return true
      return (
        scoreVietnameseMatch(
          `${rx.prescription_code} ${rx.patient_name} ${rx.patient_phone ?? ''} ${rx.patient_cccd ?? ''} ${rx.patient_bhyt ?? ''} ${rx.diagnosis_code ?? ''} ${rx.diagnosis_name ?? ''} ${rx.formula_name ?? ''} ${rx.doctor_name ?? ''}`,
          q
        ) > 0
      )
    })
  }, [prescriptions, search, statusFilter, typeFilter])

  const {
    page,
    setPage,
    totalPages,
    pageItems,
  } = usePagination(filtered, DEFAULT_PAGE_SIZE, `${search}|${statusFilter}|${typeFilter}`)

  const syncedCount = prescriptions.filter((r) => r.status === 'Đã liên thông').length
  const pendingCount = prescriptions.filter((r) => r.status === 'Chờ liên thông').length
  const cancelledCount = prescriptions.filter((r) => r.status === 'Đã hủy').length

  return (
    <div className="space-y-5">
      {/* KPI Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className="ui-card p-4">
          <p className="text-xs font-medium text-stone-500">Tổng đơn thuốc quốc gia</p>
          <p className="mt-2 text-2xl font-bold text-stone-900">{prescriptions.length}</p>
          <p className="mt-0.5 text-xs text-stone-500">Tự động tạo từ Kê đơn thuốc</p>
        </div>
        <div className="ui-card p-4">
          <p className="text-xs font-medium text-stone-500">Đã liên thông</p>
          <p className="mt-2 text-2xl font-bold text-emerald-700">{syncedCount}</p>
          <p className="mt-0.5 text-xs text-stone-500">Cổng donthuocquocgia.vn</p>
        </div>
        <div className="ui-card p-4">
          <p className="text-xs font-medium text-stone-500">Chờ liên thông</p>
          <p className="mt-2 text-2xl font-bold text-amber-700">{pendingCount}</p>
          <p className="mt-0.5 text-xs text-stone-500">Sẵn sàng đẩy cổng quốc gia</p>
        </div>
        <div className="ui-card p-4">
          <p className="text-xs font-medium text-stone-500">Đơn đã hủy</p>
          <p className="mt-2 text-2xl font-bold text-rose-600">{cancelledCount}</p>
          <p className="mt-0.5 text-xs text-stone-500">Lưu vết theo TT 27/2021/TT-BYT</p>
        </div>
      </div>

      {/* Info Banner */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-emerald-200/80 bg-emerald-50/70 px-4 py-3 text-xs text-emerald-950">
        <div className="flex items-center gap-2.5">
          <ShieldCheck className="h-4.5 w-4.5 shrink-0 text-emerald-700" />
          <span>
            Đơn thuốc quốc gia được <strong>tự động khởi tạo (Chờ liên thông)</strong> khi nhấn{' '}
            <strong>Thu phí</strong> cho ngày khám có kê đơn thuốc (tiền thuốc &gt; 0 đ), tuân thủ
            cấu trúc JSON <strong>donthuocquocgia.vn (QĐ 808/QĐ-BYT)</strong>.
          </span>
        </div>
      </div>

      {/* Filter Toolbar */}
      <div className="ui-card flex flex-col gap-3 p-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-stone-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Tìm theo mã đơn thuốc, tên bệnh nhân, SĐT, CCCD, chẩn đoán, bài thuốc..."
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
            <option value="Chờ liên thông">Chờ liên thông</option>
            <option value="Đã liên thông">Đã liên thông</option>
            <option value="Đã hủy">Đã hủy</option>
          </select>

          <select
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value)}
            className="rounded-xl border border-stone-200 bg-white px-3 py-2 text-sm text-stone-700 outline-none focus:border-emerald-600"
          >
            <option value="Tất cả">Tất cả loại đơn</option>
            {NATIONAL_PRESCRIPTION_TYPES.map((t) => (
              <option key={t.value} value={t.value}>
                {t.label}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={() => exportNationalPrescriptionsCsv(filtered)}
            disabled={filtered.length === 0}
            className="inline-flex items-center gap-1.5 rounded-xl border border-stone-200 bg-white px-3.5 py-2 text-sm font-medium text-stone-700 hover:bg-stone-50 disabled:opacity-50"
          >
            <FileSpreadsheet className="h-4 w-4 text-emerald-700" />
            Xuất CSV
          </button>
        </div>
      </div>

      {/* Prescriptions Table / Mobile List */}
      <div className="ui-card">
        {loading ? (
          <div className="space-y-3 p-5">
            {[1, 2, 3, 4].map((i) => (
              <div key={i} className="h-14 animate-pulse rounded-xl bg-stone-100" />
            ))}
          </div>
        ) : filtered.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-4 py-14 text-center">
            <Pill className="mb-3 h-10 w-10 text-stone-300" />
            <p className="text-sm font-semibold text-stone-800">
              Chưa có đơn thuốc quốc gia nào
            </p>
            <p className="mt-1 text-xs text-stone-500">
              Khi nhấn Thu phí cho ngày khám có kê đơn thuốc (tiền thuốc &gt; 0 đ) trong trang Phòng
              khám, đơn thuốc quốc gia sẽ tự động xuất hiện tại đây.
            </p>
          </div>
        ) : (
          <>
            {/* Desktop Table */}
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-stone-200 bg-stone-50/70 text-xs font-semibold uppercase tracking-wide text-stone-500">
                    <th className="px-5 py-3.5">Mã đơn / Loại</th>
                    <th className="px-4 py-3.5">Ngày kê đơn</th>
                    <th className="px-4 py-3.5">Bệnh nhân</th>
                    <th className="px-4 py-3.5">Chẩn đoán &amp; Đơn thuốc</th>
                    <th className="px-4 py-3.5 text-center">Số vị / SL</th>
                    <th className="px-4 py-3.5 text-center">Trạng thái</th>
                    <th className="px-5 py-3.5 text-right">Thao tác</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-100">
                  {pageItems.map((rx) => {
                    const itemCount = rx.national_prescription_items?.length ?? 0
                    const canRecreate =
                      rx.status === 'Đã hủy' &&
                      rx.medical_record_id != null &&
                      !activeRxRecordIds.has(rx.medical_record_id)
                    return (
                      <tr
                        key={rx.id}
                        className={`transition hover:bg-emerald-50/25 ${
                          rx.status === 'Đã hủy' ? 'opacity-65' : ''
                        }`}
                      >
                        <td className="whitespace-nowrap px-5 py-3.5">
                          <p className="font-mono text-xs font-bold text-emerald-800">
                            {rx.prescription_code}
                          </p>
                          <p className="mt-0.5 text-[11px] text-stone-500">
                            {getPrescriptionTypeLabel(rx.prescription_type)}
                          </p>
                        </td>
                        <td className="whitespace-nowrap px-4 py-3.5 text-xs text-stone-600">
                          <p>{formatDateTime(rx.prescribed_at)}</p>
                          {rx.doctor_name && (
                            <p className="mt-0.5 text-[11px] text-stone-400">BS: {rx.doctor_name}</p>
                          )}
                        </td>
                        <td className="px-4 py-3.5">
                          <p className="font-semibold uppercase text-stone-900">
                            {rx.patient_name}
                          </p>
                          <p className="mt-0.5 text-xs text-stone-500">
                            {rx.patient_gender || '—'}
                            {rx.patient_dob ? ` • ${calculateAge(rx.patient_dob)}` : ''}
                            {rx.patient_phone ? ` • ${rx.patient_phone}` : ''}
                          </p>
                        </td>
                        <td className="max-w-xs px-4 py-3.5 text-xs text-stone-700">
                          <p className="truncate font-medium text-stone-900">
                            {rx.diagnosis_code ? `[${rx.diagnosis_code}] ` : ''}
                            {rx.diagnosis_name || '—'}
                          </p>
                          {rx.formula_name && (
                            <p className="mt-0.5 truncate text-emerald-800">
                              Phương thang: <strong>{rx.formula_name}</strong>
                              {rx.dosage_days > 0 ? ` (${rx.dosage_days} thang)` : ''}
                            </p>
                          )}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3.5 text-center text-xs font-semibold text-stone-700">
                          {itemCount} mục
                        </td>
                        <td className="whitespace-nowrap px-4 py-3.5 text-center">
                          <span
                            className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ${
                              STATUS_BADGE[rx.status] || STATUS_BADGE['Chờ liên thông']
                            }`}
                          >
                            {rx.status}
                          </span>
                        </td>
                        <td className="whitespace-nowrap px-5 py-3.5">
                          <div className="flex items-center justify-end gap-1">
                            {rx.status === 'Chờ liên thông' && (
                              <button
                                type="button"
                                onClick={() => void handleSyncToNationalPortal(rx)}
                                title="Liên thông lên Đơn thuốc quốc gia"
                                className="inline-flex items-center gap-1 rounded-lg bg-emerald-50 px-2.5 py-1.5 text-xs font-semibold text-emerald-800 hover:bg-emerald-100"
                              >
                                <Send className="h-3.5 w-3.5" />
                                Liên thông
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => setPreviewRx(rx)}
                              title="Xem & In đơn thuốc"
                              className="rounded-lg p-1.5 text-stone-500 hover:bg-stone-100 hover:text-emerald-700"
                            >
                              <Printer className="h-4 w-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => downloadNationalPrescriptionJson(rx)}
                              title="Tải JSON chuẩn donthuocquocgia.vn"
                              className="rounded-lg p-1.5 text-stone-500 hover:bg-stone-100 hover:text-sky-700"
                            >
                              <FileCode2 className="h-4 w-4" />
                            </button>
                            {canRecreate && (
                              <button
                                type="button"
                                onClick={() => void handleRecreateFromCancelled(rx)}
                                title="Tạo lại — Mở Ngày khám tương ứng để chỉnh sửa đơn thuốc"
                                aria-label="Tạo lại"
                                className="rounded-lg p-1.5 text-stone-500 hover:bg-amber-50 hover:text-amber-700"
                              >
                                <RotateCcw className="h-4 w-4" />
                              </button>
                            )}
                            {isManager && rx.status === 'Đã liên thông' && (
                              <button
                                type="button"
                                onClick={() => void handleCancelRx(rx)}
                                title="Hủy đơn thuốc"
                                className="rounded-lg p-1.5 text-stone-500 hover:bg-rose-50 hover:text-rose-600"
                              >
                                <Ban className="h-4 w-4" />
                              </button>
                            )}
                            {isManager && rx.status === 'Chờ liên thông' && (
                              <button
                                type="button"
                                onClick={() => void handleDeletePending(rx)}
                                title="Xóa đơn chờ liên thông"
                                className="rounded-lg p-1.5 text-stone-500 hover:bg-rose-50 hover:text-rose-600"
                              >
                                <Trash2 className="h-4 w-4" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>

            {/* Mobile List */}
            <div className="divide-y divide-stone-100 md:hidden">
              {pageItems.map((rx) => {
                const canRecreate =
                  rx.status === 'Đã hủy' &&
                  rx.medical_record_id != null &&
                  !activeRxRecordIds.has(rx.medical_record_id)
                return (
                  <div
                    key={rx.id}
                    className={`space-y-2 p-4 ${rx.status === 'Đã hủy' ? 'opacity-65' : ''}`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="font-mono text-xs font-bold text-emerald-800">
                          {rx.prescription_code}
                        </p>
                        <p className="text-sm font-semibold uppercase text-stone-900">
                          {rx.patient_name}
                        </p>
                      </div>
                      <span
                        className={`shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ring-1 ${
                          STATUS_BADGE[rx.status] || STATUS_BADGE['Chờ liên thông']
                        }`}
                      >
                        {rx.status}
                      </span>
                    </div>

                    <p className="text-xs text-stone-500">
                      {formatDateTime(rx.prescribed_at)} •{' '}
                      {rx.national_prescription_items?.length ?? 0} vị / dòng thuốc
                    </p>
                    {rx.diagnosis_name && (
                      <p className="text-xs text-stone-700">Chẩn đoán: {rx.diagnosis_name}</p>
                    )}

                    <div className="flex flex-wrap items-center justify-end gap-1.5 pt-1">
                      {rx.status === 'Chờ liên thông' && (
                        <button
                          type="button"
                          onClick={() => void handleSyncToNationalPortal(rx)}
                          className="inline-flex items-center gap-1 rounded-lg bg-emerald-700 px-2.5 py-1.5 text-xs font-semibold text-white"
                        >
                          <Send className="h-3.5 w-3.5" />
                          Liên thông
                        </button>
                      )}
                      {canRecreate && (
                        <button
                          type="button"
                          onClick={() => void handleRecreateFromCancelled(rx)}
                          className="inline-flex items-center gap-1 rounded-lg bg-amber-50 px-2.5 py-1.5 text-xs font-semibold text-amber-800"
                        >
                          <RotateCcw className="h-3.5 w-3.5" />
                          Tạo lại
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setPreviewRx(rx)}
                        className="inline-flex items-center gap-1 rounded-lg bg-emerald-50 px-2.5 py-1.5 text-xs font-semibold text-emerald-800"
                      >
                        <Printer className="h-3.5 w-3.5" />
                        Xem / In
                      </button>
                      <button
                        type="button"
                        onClick={() => downloadNationalPrescriptionJson(rx)}
                        className="rounded-lg border border-stone-200 p-1.5 text-stone-600"
                      >
                        <Download className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                )
              })}
            </div>

            <PaginationBar
              page={page}
              totalPages={totalPages}
              totalItems={filtered.length}
              pageSize={DEFAULT_PAGE_SIZE}
              onPageChange={setPage}
              itemLabel="đơn thuốc"
            />
          </>
        )}
      </div>

      {/* Preview Modal */}
      <Modal
        open={Boolean(previewRx)}
        onClose={() => setPreviewRx(null)}
        title={previewRx ? `Đơn thuốc quốc gia: ${previewRx.prescription_code}` : ''}
        maxWidthClass="max-w-4xl"
      >
        {previewRx && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-200 pb-3">
              <div className="flex flex-wrap gap-2">
                {previewRx.status === 'Chờ liên thông' && (
                  <button
                    type="button"
                    onClick={() => void handleSyncToNationalPortal(previewRx)}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-700 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-800"
                  >
                    <Send className="h-4 w-4" />
                    Liên thông cổng quốc gia
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setPrintRx(previewRx)}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-700 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-800"
                >
                  <Printer className="h-4 w-4" />
                  In / Lưu PDF (A4)
                </button>
                <button
                  type="button"
                  onClick={() => downloadNationalPrescriptionJson(previewRx)}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-sky-200 bg-sky-50 px-3.5 py-2 text-xs font-semibold text-sky-800 hover:bg-sky-100"
                >
                  <FileCode2 className="h-4 w-4" />
                  Tải JSON (donthuocquocgia.vn)
                </button>
              </div>
              <div className="flex gap-2">
                {previewRx.status === 'Đã hủy' &&
                  previewRx.medical_record_id != null &&
                  !activeRxRecordIds.has(previewRx.medical_record_id) && (
                    <button
                      type="button"
                      onClick={() => void handleRecreateFromCancelled(previewRx)}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2 text-xs font-semibold text-amber-800 hover:bg-amber-100"
                    >
                      <RotateCcw className="h-4 w-4" />
                      Tạo lại (Mở Ngày khám)
                    </button>
                  )}
                {isManager && previewRx.status === 'Đã liên thông' && (
                  <button
                    type="button"
                    onClick={() => void handleCancelRx(previewRx)}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-100"
                  >
                    <Ban className="h-4 w-4" />
                    Hủy đơn
                  </button>
                )}
              </div>
            </div>

            <NationalPrescriptionDocument rx={previewRx} />
          </div>
        )}
      </Modal>

      {/* Dedicated A4 Print Portal */}
      {printRx &&
        createPortal(
          <div className="print-prescription-portal print-a4-sheet">
            <NationalPrescriptionDocument rx={printRx} />
          </div>,
          document.body
        )}
    </div>
  )
}
