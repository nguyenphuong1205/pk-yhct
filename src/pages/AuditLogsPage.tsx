import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  Eye,
  FileClock,
  Lock,
  RefreshCw,
  Search,
  ShieldCheck,
} from 'lucide-react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../contexts/AuthContext'
import { Modal } from '../components/Modal'
import { DEFAULT_PAGE_SIZE, PaginationBar, usePagination } from '../components/PaginationBar'
import { formatDateTime, scoreVietnameseMatch } from '../lib/format'
import { ROLE_META, type StaffRole } from '../lib/permissions'
import type { MedicalAuditLog } from '../types/database'

interface AuditLogsPageProps {
  onNotify: (message: string, type?: 'success' | 'error') => void
}

const TABLE_LABELS: Record<string, string> = {
  patients: 'Hồ sơ bệnh nhân',
  outpatient_medical_charts: 'Bệnh án ngoại trú',
  treatment_sheets: 'Phiếu điều trị',
  medical_records: 'Ngày khám & Phiếu chỉ định',
  prescription_items: 'Thuốc thang Đông y',
  pill_prescription_items: 'Vị thuốc / Thuốc thành phẩm',
  record_treatments: 'Chỉ định thủ thuật',
  invoices: 'Hóa đơn điện tử',
}

const ACTION_META: Record<string, { label: string; badgeClass: string }> = {
  INSERT: { label: 'Thêm mới', badgeClass: 'bg-emerald-50 text-emerald-800 ring-emerald-200' },
  UPDATE: { label: 'Chỉnh sửa', badgeClass: 'bg-sky-50 text-sky-800 ring-sky-200' },
  DELETE: { label: 'Xóa', badgeClass: 'bg-rose-50 text-rose-700 ring-rose-200' },
}

const FIELD_LABELS: Record<string, string> = {
  full_name: 'Họ và tên',
  patient_code: 'Mã bệnh nhân',
  gender: 'Giới tính',
  date_of_birth: 'Ngày sinh',
  phone: 'Số điện thoại',
  cccd: 'CCCD/CMND',
  bhyt_number: 'Số BHYT',
  address: 'Địa chỉ',
  constitution: 'Thể chất YHCT',
  medical_history: 'Tiền sử bệnh',
  allergies: 'Dị ứng',
  chart_number: 'Số bệnh án',
  archive_number: 'Số lưu trữ',
  admission_date: 'Ngày vào viện',
  discharge_date: 'Ngày ra viện',
  department: 'Khoa',
  room: 'Phòng khám',
  main_diagnosis_yhhd: 'Chẩn đoán chính YHHĐ',
  main_diagnosis_yhhd_code: 'Mã ICD-10',
  main_diagnosis_yhct: 'Chẩn đoán chính YHCT',
  main_diagnosis_yhct_code: 'Mã ICD-YHCT',
  treatment_result: 'Kết quả điều trị',
  status: 'Trạng thái',
  form_data: 'Nội dung bệnh án chi tiết',
  doctor_name: 'Y/Bác sĩ điều trị',
  visit_date: 'Ngày khám',
  symptoms: 'Diễn tiến bệnh / Triệu chứng',
  tongue_pulse: 'Thiệt chẩn & Mạch chẩn',
  tcm_diagnosis: 'Chẩn đoán',
  icd_diagnoses: 'Danh sách mã ICD',
  treatment_principle: 'Pháp trị',
  formula_name: 'Tên bài thuốc',
  dosage_days: 'Số thang',
  usage_instructions: 'Cách sắc & dùng',
  vital_signs: 'Chỉ số sinh hiệu',
  consultation_fee: 'Phí khám',
  total_amount: 'Tổng tiền',
  payment_status: 'Trạng thái thanh toán',
  payment_method: 'Phương thức thanh toán',
  exam_status: 'Trạng thái khám',
  dispense_status: 'Trạng thái phát thuốc',
  dispensed_by: 'Người phát thuốc',
  dispensed_at: 'Thời gian phát thuốc',
  pharmacy_queue_number: 'STT phát thuốc',
  notes: 'Y lệnh khác / Lời dặn',
  herb_name: 'Vị thuốc',
  dosage_grams: 'Liều lượng (g)',
  medicine_name: 'Tên thuốc',
  quantity: 'Số lượng',
  unit_price: 'Đơn giá',
  treatment_name: 'Thủ thuật',
  sessions: 'Số lần',
  invoice_number: 'Số hóa đơn',
  invoice_series: 'Ký hiệu hóa đơn',
  cqt_code: 'Mã CQT',
  buyer_name: 'Người mua',
  subtotal: 'Tiền trước thuế',
  vat_amount: 'Tiền thuế VAT',
  provider_sync_status: 'Trạng thái đồng bộ HĐĐT',
  cancel_reason: 'Lý do hủy',
}

function formatFieldLabel(key: string): string {
  return FIELD_LABELS[key] || key
}

function formatAuditValue(val: unknown): string {
  if (val === null || val === undefined || val === '') return '—'
  if (typeof val === 'boolean') return val ? 'Có' : 'Không'
  if (typeof val === 'number') return new Intl.NumberFormat('vi-VN').format(val)
  if (typeof val === 'string') return val
  try {
    const json = JSON.stringify(val, null, 2)
    return json.length > 600 ? `${json.slice(0, 600)}\n...` : json
  } catch {
    return String(val)
  }
}

export function AuditLogsPage({ onNotify }: AuditLogsPageProps) {
  const { isManager } = useAuth()
  const [logs, setLogs] = useState<MedicalAuditLog[]>([])
  const [loading, setLoading] = useState(true)
  const [search, setSearch] = useState('')
  const [tableFilter, setTableFilter] = useState('Tất cả')
  const [actionFilter, setActionFilter] = useState('Tất cả')
  const [detailLog, setDetailLog] = useState<MedicalAuditLog | null>(null)

  const loadLogs = useCallback(async () => {
    if (!isManager) {
      setLoading(false)
      return
    }
    setLoading(true)
    const { data, error } = await supabase
      .from('medical_audit_logs')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(400)

    if (error) {
      onNotify(`Không thể tải Nhật ký kiểm toán: ${error.message}`, 'error')
    } else {
      setLogs((data as unknown as MedicalAuditLog[]) ?? [])
    }
    setLoading(false)
  }, [isManager, onNotify])

  useEffect(() => {
    void loadLogs()
  }, [loadLogs])

  const filtered = useMemo(() => {
    const q = search.trim()
    return logs.filter((log) => {
      if (tableFilter !== 'Tất cả' && log.table_name !== tableFilter) return false
      if (actionFilter !== 'Tất cả' && log.action !== actionFilter) return false
      if (!q) return true
      const haystack = [
        log.patient_name ?? '',
        log.actor_name ?? '',
        log.actor_role ?? '',
        log.summary ?? '',
        TABLE_LABELS[log.table_name] ?? log.table_name,
        log.record_id,
        ...(log.changed_fields ?? []).map(formatFieldLabel),
      ].join(' ')
      return scoreVietnameseMatch(haystack, q) > 0
    })
  }, [logs, search, tableFilter, actionFilter])

  const counts = useMemo(() => {
    let ins = 0
    let upd = 0
    let del = 0
    for (const l of logs) {
      if (l.action === 'INSERT') ins += 1
      else if (l.action === 'UPDATE') upd += 1
      else if (l.action === 'DELETE') del += 1
    }
    return { total: logs.length, ins, upd, del }
  }, [logs])

  const { page, setPage, totalPages, pageItems } = usePagination(
    filtered,
    DEFAULT_PAGE_SIZE,
    `${search}|${tableFilter}|${actionFilter}`
  )

  if (!isManager) {
    return (
      <div className="mx-auto max-w-2xl">
        <section className="rounded-2xl bg-white p-8 text-center shadow-xs ring-1 ring-stone-200/80">
          <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-rose-50 text-rose-600">
            <Lock className="h-6 w-6" />
          </div>
          <h2 className="text-base font-bold text-stone-900">
            Chỉ tài khoản Quản lý mới có quyền xem Nhật ký kiểm toán
          </h2>
          <p className="mt-1.5 text-xs text-stone-500">
            Nhật ký kiểm toán hồ sơ bệnh án được bảo vệ bằng Row Level Security (RLS) ở tầng cơ sở
            dữ liệu.
          </p>
        </section>
      </div>
    )
  }

  return (
    <div className="space-y-5">
      {/* Header & Security Notice */}
      <div className="flex flex-col justify-between gap-3 rounded-2xl bg-white p-5 shadow-xs ring-1 ring-stone-200/80 sm:flex-row sm:items-center">
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700">
            <FileClock className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-base font-bold text-stone-900">
              Nhật ký kiểm toán Bệnh án &amp; Dữ liệu lâm sàng (Audit Log)
            </h2>
            <p className="mt-0.5 text-xs text-stone-500">
              Tự động ghi nhận mọi thay đổi trên Hồ sơ bệnh nhân, Bệnh án ngoại trú, Phiếu khám,
              Đơn thuốc, Thủ thuật và Hóa đơn điện tử bằng Trigger PostgreSQL (chỉ đọc, không thể
              chỉnh sửa hoặc xóa).
            </p>
          </div>
        </div>
        <button
          type="button"
          disabled={loading}
          onClick={() => void loadLogs()}
          className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-stone-200 bg-white px-3.5 py-2 text-xs font-semibold text-stone-700 hover:bg-stone-50 disabled:opacity-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          Làm mới
        </button>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="rounded-2xl bg-white p-4 shadow-xs ring-1 ring-stone-200/80">
          <p className="text-[11px] font-semibold uppercase text-stone-500">Tổng sự kiện gần nhất</p>
          <p className="mt-1 text-2xl font-extrabold text-stone-900">{counts.total}</p>
        </div>
        <div className="rounded-2xl bg-white p-4 shadow-xs ring-1 ring-stone-200/80">
          <p className="text-[11px] font-semibold uppercase text-emerald-700">Thêm mới</p>
          <p className="mt-1 text-2xl font-extrabold text-emerald-700">{counts.ins}</p>
        </div>
        <div className="rounded-2xl bg-white p-4 shadow-xs ring-1 ring-stone-200/80">
          <p className="text-[11px] font-semibold uppercase text-sky-700">Chỉnh sửa</p>
          <p className="mt-1 text-2xl font-extrabold text-sky-700">{counts.upd}</p>
        </div>
        <div className="rounded-2xl bg-white p-4 shadow-xs ring-1 ring-stone-200/80">
          <p className="text-[11px] font-semibold uppercase text-rose-700">Xóa bản ghi</p>
          <p className="mt-1 text-2xl font-extrabold text-rose-700">{counts.del}</p>
        </div>
      </div>

      {/* Filter Bar */}
      <div className="flex flex-col gap-3 rounded-2xl bg-white p-4 shadow-xs ring-1 ring-stone-200/80 md:flex-row md:items-center md:justify-between">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-stone-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Tìm theo tên bệnh nhân, người thao tác, nội dung, trường dữ liệu..."
            className="w-full rounded-xl border border-stone-200 py-2 pl-9 pr-3.5 text-xs outline-none focus:border-emerald-600"
          />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={tableFilter}
            onChange={(e) => setTableFilter(e.target.value)}
            className="rounded-xl border border-stone-200 bg-white px-3 py-2 text-xs font-medium text-stone-700 outline-none focus:border-emerald-600"
          >
            <option value="Tất cả">Tất cả phân hệ</option>
            {Object.entries(TABLE_LABELS).map(([k, label]) => (
              <option key={k} value={k}>
                {label}
              </option>
            ))}
          </select>

          <div className="inline-flex rounded-xl border border-stone-200 bg-stone-50 p-0.5 text-xs">
            {(['Tất cả', 'INSERT', 'UPDATE', 'DELETE'] as const).map((act) => (
              <button
                key={act}
                type="button"
                onClick={() => setActionFilter(act)}
                className={`rounded-lg px-2.5 py-1.5 font-semibold transition ${
                  actionFilter === act
                    ? 'bg-emerald-700 text-white shadow-2xs'
                    : 'text-stone-600 hover:bg-white'
                }`}
              >
                {act === 'Tất cả' ? 'Tất cả' : ACTION_META[act].label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Audit Log List */}
      <div className="overflow-hidden rounded-2xl bg-white shadow-xs ring-1 ring-stone-200/80">
        {loading ? (
          <div className="space-y-3 p-5">
            {[1, 2, 3, 4, 5].map((i) => (
              <div key={i} className="h-14 animate-pulse rounded-xl bg-stone-100" />
            ))}
          </div>
        ) : filtered.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-4 py-16 text-center">
            <ShieldCheck className="mb-3 h-10 w-10 text-emerald-300" />
            <p className="text-sm font-semibold text-stone-800">
              Chưa có bản ghi nhật ký nào phù hợp bộ lọc
            </p>
            <p className="mt-1 text-xs text-stone-500">
              Mọi thao tác thêm, chỉnh sửa hoặc xóa hồ sơ bệnh án từ bây giờ sẽ tự động xuất hiện tại
              đây.
            </p>
          </div>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-stone-200 bg-stone-50/80 text-[11px] font-semibold uppercase tracking-wide text-stone-500">
                    <th className="whitespace-nowrap px-4 py-3">Thời gian</th>
                    <th className="px-4 py-3">Người thao tác</th>
                    <th className="whitespace-nowrap px-4 py-3 text-center">Hành động</th>
                    <th className="px-4 py-3">Bệnh nhân / Nội dung thay đổi</th>
                    <th className="px-4 py-3">Trường đã sửa</th>
                    <th className="px-4 py-3 text-right">Chi tiết</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-100">
                  {pageItems.map((log) => {
                    const actMeta = ACTION_META[log.action] ?? {
                      label: log.action,
                      badgeClass: 'bg-stone-100 text-stone-700 ring-stone-200',
                    }
                    const roleBadge =
                      ROLE_META[log.actor_role as StaffRole]?.badgeClass ??
                      'bg-stone-100 text-stone-700 ring-stone-200'

                    return (
                      <tr key={log.id} className="transition hover:bg-emerald-50/25">
                        <td className="whitespace-nowrap px-4 py-3 font-mono text-[11px] text-stone-600">
                          {formatDateTime(log.created_at)}
                        </td>
                        <td className="px-4 py-3">
                          <p className="font-semibold text-stone-900">
                            {log.actor_name || 'Hệ thống'}
                          </p>
                          <span
                            className={`mt-0.5 inline-flex rounded-full px-2 py-0.5 text-[10px] font-semibold ring-1 ${roleBadge}`}
                          >
                            {log.actor_role || 'Hệ thống'}
                          </span>
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 text-center">
                          <span
                            className={`inline-flex rounded-full px-2.5 py-0.5 text-[11px] font-semibold ring-1 ${actMeta.badgeClass}`}
                          >
                            {actMeta.label}
                          </span>
                        </td>
                        <td className="max-w-sm px-4 py-3">
                          <p className="font-semibold text-stone-900">{log.summary}</p>
                          <p className="mt-0.5 text-[11px] text-stone-500">
                            {log.patient_name ? (
                              <>
                                BN:{' '}
                                <strong className="uppercase text-emerald-800">
                                  {log.patient_name}
                                </strong>{' '}
                                •{' '}
                              </>
                            ) : null}
                            {TABLE_LABELS[log.table_name] || log.table_name} #{log.record_id}
                          </p>
                        </td>
                        <td className="max-w-xs px-4 py-3">
                          {log.changed_fields && log.changed_fields.length > 0 ? (
                            <div className="flex flex-wrap gap-1">
                              {log.changed_fields.slice(0, 4).map((f) => (
                                <span
                                  key={f}
                                  className="rounded-md bg-stone-100 px-1.5 py-0.5 text-[10.5px] font-medium text-stone-700"
                                >
                                  {formatFieldLabel(f)}
                                </span>
                              ))}
                              {log.changed_fields.length > 4 && (
                                <span className="rounded-md bg-stone-100 px-1.5 py-0.5 text-[10.5px] font-semibold text-stone-500">
                                  +{log.changed_fields.length - 4}
                                </span>
                              )}
                            </div>
                          ) : (
                            <span className="text-stone-400">—</span>
                          )}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 text-right">
                          <button
                            type="button"
                            onClick={() => setDetailLog(log)}
                            className="inline-flex items-center gap-1 rounded-lg border border-stone-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-stone-700 hover:bg-stone-50"
                          >
                            <Eye className="h-3.5 w-3.5 text-emerald-700" />
                            Xem
                          </button>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>

            <PaginationBar
              page={page}
              totalPages={totalPages}
              totalItems={filtered.length}
              pageSize={DEFAULT_PAGE_SIZE}
              onPageChange={setPage}
            />
          </>
        )}
      </div>

      {/* Audit Detail Diff Modal */}
      <Modal
        open={Boolean(detailLog)}
        onClose={() => setDetailLog(null)}
        title={detailLog ? `Chi tiết nhật ký #${detailLog.id} — ${detailLog.summary}` : ''}
        subtitle={
          detailLog
            ? `${formatDateTime(detailLog.created_at)} • ${detailLog.actor_name || 'Hệ thống'} (${detailLog.actor_role || 'Hệ thống'})${detailLog.patient_name ? ` • BN: ${detailLog.patient_name}` : ''}`
            : undefined
        }
        maxWidthClass="max-w-3xl"
      >
        {detailLog && (() => {
          const oldObj =
            detailLog.old_data && typeof detailLog.old_data === 'object' && !Array.isArray(detailLog.old_data)
              ? (detailLog.old_data as Record<string, unknown>)
              : {}
          const newObj =
            detailLog.new_data && typeof detailLog.new_data === 'object' && !Array.isArray(detailLog.new_data)
              ? (detailLog.new_data as Record<string, unknown>)
              : {}

          const keys =
            detailLog.action === 'UPDATE' && detailLog.changed_fields.length > 0
              ? detailLog.changed_fields
              : Array.from(new Set([...Object.keys(oldObj), ...Object.keys(newObj)])).filter(
                  (k) => !['clinic_id', 'user_id', 'created_at', 'updated_at'].includes(k)
                )

          return (
            <div className="space-y-4">
              <div className="overflow-hidden rounded-xl border border-stone-200">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-stone-200 bg-stone-50 text-[11px] font-semibold uppercase text-stone-500">
                      <th className="w-44 px-3.5 py-2.5">Trường dữ liệu</th>
                      {detailLog.action !== 'INSERT' && (
                        <th className="px-3.5 py-2.5 text-rose-700">Giá trị trước</th>
                      )}
                      {detailLog.action !== 'DELETE' && (
                        <th className="px-3.5 py-2.5 text-emerald-800">Giá trị mới</th>
                      )}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-stone-100">
                    {keys.map((k) => (
                      <tr key={k} className="align-top">
                        <td className="px-3.5 py-2.5 font-semibold text-stone-800">
                          {formatFieldLabel(k)}
                          <p className="font-mono text-[10px] font-normal text-stone-400">{k}</p>
                        </td>
                        {detailLog.action !== 'INSERT' && (
                          <td className="px-3.5 py-2.5">
                            <pre className="whitespace-pre-wrap break-words rounded-lg bg-rose-50/70 px-2.5 py-1.5 font-mono text-[11px] text-rose-900">
                              {formatAuditValue(oldObj[k])}
                            </pre>
                          </td>
                        )}
                        {detailLog.action !== 'DELETE' && (
                          <td className="px-3.5 py-2.5">
                            <pre className="whitespace-pre-wrap break-words rounded-lg bg-emerald-50/70 px-2.5 py-1.5 font-mono text-[11px] text-emerald-900">
                              {formatAuditValue(newObj[k])}
                            </pre>
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => setDetailLog(null)}
                  className="rounded-xl border border-stone-200 px-4 py-2 text-xs font-semibold text-stone-700 hover:bg-stone-50"
                >
                  Đóng
                </button>
              </div>
            </div>
          )
        })()}
      </Modal>
    </div>
  )
}
