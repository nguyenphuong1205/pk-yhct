import { useCallback, useEffect, useState } from 'react'
import {
  AlertCircle,
  BriefcaseMedical,
  CheckCircle2,
  Clock,
  LogIn,
  PackageCheck,
  RefreshCw,
} from 'lucide-react'
import { supabase } from '../lib/supabase'
import { formatDateTime } from '../lib/format'

export interface PharmacyCheckinResult {
  record_id: number
  clinic_name: string
  patient_name: string
  patient_code: string
  doctor_name: string
  formula_name: string | null
  dosage_days: number
  prescription_type: string | null
  payment_status: string
  dispense_status: 'Chờ soạn' | 'Đang soạn' | 'Đã soạn xong' | 'Đã phát' | 'Đã hủy' | string
  queue_number: number
  queue_date: string | null
  queued_at: string | null
  already_queued: boolean
}

interface PharmacyCheckinPageProps {
  initialCode: string
  onExit: () => void
}

function getPrescriptionTypeText(suffix: string | null | undefined): string {
  if (suffix === 'T') return 'Bài thuốc thang Đông y'
  if (suffix === 'V') return 'Vị thuốc riêng lẻ'
  if (suffix === 'Y') return 'Thuốc thành phẩm'
  return 'Đơn thuốc YHCT'
}

export function PharmacyCheckinPage({ initialCode, onExit }: PharmacyCheckinPageProps) {
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const [ticket, setTicket] = useState<PharmacyCheckinResult | null>(null)

  const performCheckin = useCallback(
    async (silent = false) => {
      const clean = initialCode.trim()
      if (!clean) {
        setErrorMsg('Không tìm thấy mã QR đơn thuốc.')
        setLoading(false)
        return
      }
      if (silent) setRefreshing(true)
      else setLoading(true)
      setErrorMsg(null)

      try {
        const { data, error } = await supabase.rpc('checkin_pharmacy_queue', {
          p_code: clean,
        })
        if (error) throw error
        if (data && typeof data === 'object' && !Array.isArray(data)) {
          setTicket(data as unknown as PharmacyCheckinResult)
        } else {
          setErrorMsg('Không thể xử lý mã QR đơn thuốc.')
        }
      } catch (err) {
        setErrorMsg(
          err instanceof Error
            ? err.message
            : 'Không tìm thấy đơn thuốc tương ứng với mã QR này.'
        )
      } finally {
        setLoading(false)
        setRefreshing(false)
      }
    },
    [initialCode]
  )

  useEffect(() => {
    void performCheckin(false)
  }, [performCheckin])

  const statusConfig =
    ticket?.dispense_status === 'Đã phát'
      ? {
          badge: 'bg-emerald-100 text-emerald-900 ring-emerald-300',
          icon: PackageCheck,
          label: 'Đã phát thuốc',
          desc: 'Đơn thuốc này đã hoàn tất phát thuốc.',
        }
      : ticket?.dispense_status === 'Đã soạn xong'
        ? {
            badge: 'bg-violet-100 text-violet-900 ring-violet-300',
            icon: PackageCheck,
            label: 'Đã soạn xong — Mời nhận thuốc',
            desc: 'Đơn thuốc của bạn đã được soạn xong. Vui lòng đến quầy Nhà thuốc để nhận thuốc.',
          }
        : ticket?.dispense_status === 'Đang soạn'
          ? {
              badge: 'bg-sky-100 text-sky-900 ring-sky-300',
              icon: BriefcaseMedical,
              label: 'Nhà thuốc đang soạn',
              desc: 'Dược sĩ đang chuẩn bị đơn thuốc của bạn. Vui lòng chờ gọi số.',
            }
          : {
              badge: 'bg-amber-100 text-amber-900 ring-amber-300',
              icon: Clock,
              label: 'Đang trong hàng đợi (Chờ soạn)',
              desc: 'Đơn thuốc đã được đưa vào hàng đợi Nhà thuốc. Vui lòng giữ số thứ tự này.',
            }

  const StatusIcon = statusConfig.icon

  return (
    <div className="flex min-h-screen flex-col bg-[#F6F8F5] text-stone-800">
      <header className="border-b border-stone-200/80 bg-white">
        <div className="mx-auto flex max-w-xl items-center justify-between gap-3 px-4 py-3.5">
          <div className="flex items-center gap-2.5">
            <img
              src="/logo-minh-quan.jpg"
              alt="Logo Minh Quân Care"
              className="h-9 w-9 rounded-full bg-white object-cover p-0.5 ring-1 ring-stone-200"
            />
            <div className="min-w-0">
              <p className="text-sm font-extrabold text-emerald-800">Minh Quân Care</p>
              <p className="truncate text-[11px] text-stone-500">
                Hàng đợi phát thuốc Nhà thuốc
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onExit}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-stone-200 bg-white px-3 py-1.5 text-xs font-semibold text-stone-700 hover:bg-stone-50"
          >
            <LogIn className="h-3.5 w-3.5" />
            Hệ thống
          </button>
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-xl flex-1 items-center justify-center px-4 py-8">
        {loading ? (
          <div className="flex flex-col items-center gap-3 rounded-3xl bg-white p-10 text-center shadow-sm ring-1 ring-stone-200/80">
            <div className="h-9 w-9 animate-spin rounded-full border-3 border-emerald-700 border-t-transparent" />
            <p className="text-sm font-semibold text-stone-700">
              Đang tiếp nhận đơn thuốc vào hàng đợi...
            </p>
          </div>
        ) : errorMsg || !ticket ? (
          <div className="w-full rounded-3xl bg-white p-7 text-center shadow-sm ring-1 ring-rose-200">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-rose-50 text-rose-600">
              <AlertCircle className="h-6 w-6" />
            </div>
            <h1 className="mt-3 text-base font-bold text-stone-900">
              Không thể lấy số thứ tự phát thuốc
            </h1>
            <p className="mt-1.5 text-sm text-rose-700">
              {errorMsg || 'Mã QR không hợp lệ hoặc đơn thuốc không tồn tại.'}
            </p>
            <button
              type="button"
              onClick={onExit}
              className="mt-5 inline-flex items-center gap-1.5 rounded-xl bg-emerald-700 px-5 py-2.5 text-xs font-semibold text-white hover:bg-emerald-800"
            >
              Quay lại trang chính
            </button>
          </div>
        ) : (
          <div className="w-full overflow-hidden rounded-3xl bg-white shadow-md ring-1 ring-stone-200/90">
            {/* Top Banner */}
            <div className="bg-gradient-to-br from-emerald-800 to-teal-700 px-6 py-6 text-center text-white">
              <p className="text-xs font-semibold uppercase tracking-widest text-emerald-100">
                Số thứ tự phát thuốc
              </p>
              <p className="mt-2 font-mono text-6xl font-black tracking-tight">
                {ticket.queue_number > 0
                  ? String(ticket.queue_number).padStart(2, '0')
                  : '—'}
              </p>
              <div className="mt-3 inline-flex items-center gap-1.5 rounded-full bg-white/15 px-3.5 py-1 text-xs font-semibold text-white ring-1 ring-white/25">
                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-200" />
                {ticket.already_queued
                  ? 'Đã có trong hàng đợi hôm nay'
                  : 'Đã xếp vào hàng đợi thành công'}
              </div>
            </div>

            {/* Ticket Details */}
            <div className="space-y-4 p-6">
              <div
                className={`flex items-start gap-2.5 rounded-2xl px-4 py-3 ring-1 ${statusConfig.badge}`}
              >
                <StatusIcon className="mt-0.5 h-4.5 w-4.5 shrink-0" />
                <div>
                  <p className="text-xs font-bold uppercase">{statusConfig.label}</p>
                  <p className="mt-0.5 text-xs opacity-90">{statusConfig.desc}</p>
                </div>
              </div>

              <div className="divide-y divide-stone-100 rounded-2xl border border-stone-200/80 bg-stone-50/50 text-sm">
                <div className="flex items-center justify-between gap-3 px-4 py-2.5">
                  <span className="text-xs text-stone-500">Bệnh nhân</span>
                  <span className="text-right font-bold uppercase text-stone-900">
                    {ticket.patient_name}
                  </span>
                </div>
                {ticket.patient_code && (
                  <div className="flex items-center justify-between gap-3 px-4 py-2.5">
                    <span className="text-xs text-stone-500">Mã bệnh nhân</span>
                    <span className="font-mono text-xs font-bold text-emerald-800">
                      {ticket.patient_code}
                    </span>
                  </div>
                )}
                <div className="flex items-center justify-between gap-3 px-4 py-2.5">
                  <span className="text-xs text-stone-500">Loại đơn</span>
                  <span className="text-right text-xs font-semibold text-stone-800">
                    {getPrescriptionTypeText(ticket.prescription_type)}
                    {ticket.formula_name ? ` — ${ticket.formula_name}` : ''}
                    {ticket.dosage_days > 0 ? ` (${ticket.dosage_days} thang)` : ''}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-3 px-4 py-2.5">
                  <span className="text-xs text-stone-500">Thanh toán</span>
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ${
                      ticket.payment_status === 'Đã thanh toán'
                        ? 'bg-emerald-50 text-emerald-800 ring-emerald-200'
                        : 'bg-amber-50 text-amber-800 ring-amber-200'
                    }`}
                  >
                    {ticket.payment_status}
                  </span>
                </div>
                {ticket.queued_at && (
                  <div className="flex items-center justify-between gap-3 px-4 py-2.5">
                    <span className="text-xs text-stone-500">Giờ lấy số</span>
                    <span className="text-xs font-medium text-stone-700">
                      {formatDateTime(ticket.queued_at)}
                    </span>
                  </div>
                )}
                <div className="flex items-center justify-between gap-3 px-4 py-2.5">
                  <span className="text-xs text-stone-500">Cơ sở</span>
                  <span className="text-right text-xs font-medium text-stone-700">
                    {ticket.clinic_name}
                  </span>
                </div>
              </div>

              <button
                type="button"
                disabled={refreshing}
                onClick={() => void performCheckin(true)}
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-700 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-emerald-800 disabled:opacity-60"
              >
                <RefreshCw className={`h-4 w-4 ${refreshing ? 'animate-spin' : ''}`} />
                {refreshing ? 'Đang cập nhật...' : 'Cập nhật trạng thái phát thuốc'}
              </button>
            </div>
          </div>
        )}
      </main>
    </div>
  )
}
