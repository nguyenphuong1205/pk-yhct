import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { ChangeEvent, FormEvent } from 'react'
import { createPortal } from 'react-dom'
import jsQR from 'jsqr'
import {
  Ban,
  BriefcaseMedical,
  Camera,
  Check,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  ExternalLink,
  Eye,
  ImageUp,
  Leaf,
  ListOrdered,
  PackageCheck,
  Printer,
  QrCode,
  RefreshCw,
  RotateCcw,
  ScanLine,
  Search,
  X,
} from 'lucide-react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../contexts/AuthContext'
import { Modal } from '../components/Modal'
import { DEFAULT_PAGE_SIZE, PaginationBar, usePagination } from '../components/PaginationBar'
import { PrescriptionSlipPrint } from '../components/ClinicPrintForms'
import type {
  PrescriptionPrintCategory,
  PrintableMedicalRecord,
} from '../components/ClinicPrintForms'
import type { PharmacyCheckinResult } from './PharmacyCheckinPage'
import { usePrintPortal } from '../lib/printHelper'
import {
  calculateAge,
  formatDateTime,
  scoreVietnameseMatch,
} from '../lib/format'

interface PharmacyRecord extends PrintableMedicalRecord {
  treatment_sheets?: {
    id: number
    chart_id: number
    outpatient_medical_charts?: { chart_number: string } | null
  } | null
}

interface PharmacyPageProps {
  onOpenMedicalRecord?: (patientId: number, recordId: number, chartId?: number) => void
  onNotify: (message: string, type?: 'success' | 'error') => void
}

type DispenseStatus = 'Chờ soạn' | 'Đang soạn' | 'Đã soạn xong' | 'Đã phát' | 'Đã hủy'
type StatusFilter =
  | 'Chưa phát'
  | 'Hàng đợi hôm nay'
  | DispenseStatus
  | 'Tất cả'
type CategoryFilter = 'Tất cả' | 'decoction' | 'single_herbs' | 'pills'

const DISPENSE_BADGE: Record<string, string> = {
  'Chờ soạn': 'bg-amber-50 text-amber-800 ring-amber-200',
  'Đang soạn': 'bg-sky-50 text-sky-800 ring-sky-200',
  'Đã soạn xong': 'bg-violet-50 text-violet-800 ring-violet-200',
  'Đã phát': 'bg-emerald-50 text-emerald-800 ring-emerald-200',
  'Đã hủy': 'bg-rose-50 text-rose-700 ring-rose-200',
}

function getTodayVietnamDate(): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Ho_Chi_Minh',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date())
  const year = parts.find((p) => p.type === 'year')?.value ?? '2026'
  const month = parts.find((p) => p.type === 'month')?.value ?? '01'
  const day = parts.find((p) => p.type === 'day')?.value ?? '01'
  return `${year}-${month}-${day}`
}

function formatQueueBadge(num: number | null | undefined): string {
  if (!num || num <= 0) return '—'
  return `#${String(num).padStart(2, '0')}`
}

export function PharmacyPage({ onOpenMedicalRecord, onNotify }: PharmacyPageProps) {
  const { clinic, profile } = useAuth()
  const [records, setRecords] = useState<PharmacyRecord[]>([])
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [updatingId, setUpdatingId] = useState<number | null>(null)

  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('Chưa phát')
  const [categoryFilter, setCategoryFilter] = useState<CategoryFilter>('Tất cả')
  const [paymentFilter, setPaymentFilter] = useState<'Tất cả' | 'Đã thanh toán' | 'Chưa thanh toán'>(
    'Tất cả'
  )

  // QR Scanner state (USB/keyboard input + optional Camera modal)
  const [qrInput, setQrInput] = useState('')
  const [scanningQr, setScanningQr] = useState(false)
  const [lastCheckin, setLastCheckin] = useState<PharmacyCheckinResult | null>(null)
  const [cameraOpen, setCameraOpen] = useState(false)
  const [cameraError, setCameraError] = useState<string | null>(null)
  const [cameraRetryKey, setCameraRetryKey] = useState(0)
  const [decodingImage, setDecodingImage] = useState(false)
  const qrInputRef = useRef<HTMLInputElement | null>(null)
  const videoRef = useRef<HTMLVideoElement | null>(null)
  const qrImageInputRef = useRef<HTMLInputElement | null>(null)
  const cameraHandledRef = useRef(false)

  // Preparation modal & local weighing checklist
  const [activeOrder, setActiveOrder] = useState<PharmacyRecord | null>(null)
  const [checkedKeys, setCheckedKeys] = useState<Record<string, boolean>>({})

  // Print portal (A5 PrescriptionSlipPrint)
  const [printJob, setPrintJob] = useState<{
    record: PharmacyRecord
    category: PrescriptionPrintCategory
  } | null>(null)

  const handlePrintDone = useCallback(() => setPrintJob(null), [])
  usePrintPortal(Boolean(printJob), 'A5', handlePrintDone, 100)

  const todayVn = getTodayVietnamDate()

  const loadQueue = useCallback(
    async (silent = false) => {
      if (silent) setRefreshing(true)
      else setLoading(true)

      const { data, error } = await supabase
        .from('medical_records')
        .select(
          '*, treatment_sheets(id, chart_id, outpatient_medical_charts(chart_number)), patients(full_name, patient_code, phone, constitution, date_of_birth, gender, address, cccd, bhyt_number, tax_code, company_name, company_address), prescription_items(*), pill_prescription_items(*), record_treatments(*)'
        )
        .order('visit_date', { ascending: false })

      if (error) {
        if (!silent) onNotify('Không thể tải danh sách đơn thuốc nhà thuốc.', 'error')
      } else {
        const list = ((data as unknown as PharmacyRecord[]) ?? []).filter(
          (r) =>
            (r.prescription_items?.length ?? 0) > 0 ||
            (r.pill_prescription_items?.length ?? 0) > 0
        )
        setRecords(list)
        setActiveOrder((prev) => (prev ? list.find((r) => r.id === prev.id) ?? null : null))
      }

      setLoading(false)
      setRefreshing(false)
    },
    [onNotify]
  )

  useEffect(() => {
    void loadQueue(false)
  }, [loadQueue])

  // Gentle 15s auto-refresh when tab is visible so mobile QR check-ins appear automatically
  useEffect(() => {
    const interval = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void loadQueue(true)
      }
    }, 15000)
    return () => window.clearInterval(interval)
  }, [loadQueue])

  const submitQrCheckin = useCallback(
    async (rawCode: string) => {
      const clean = rawCode.trim()
      if (!clean) return
      setScanningQr(true)
      try {
        const { data, error } = await supabase.rpc('checkin_pharmacy_queue', {
          p_code: clean,
        })
        if (error) throw error
        const ticket = data as unknown as PharmacyCheckinResult
        setLastCheckin(ticket)
        setQrInput('')
        const numLabel = formatQueueBadge(ticket.queue_number)
        onNotify(
          ticket.already_queued
            ? `Đơn của ${ticket.patient_name} đã có trong hàng đợi (${numLabel}).`
            : `Đã xếp ${ticket.patient_name} vào hàng đợi phát thuốc — STT ${numLabel}!`
        )
        await loadQueue(true)
        qrInputRef.current?.focus()
      } catch (err) {
        onNotify(
          err instanceof Error ? err.message : 'Mã QR không hợp lệ hoặc không tìm thấy đơn thuốc.',
          'error'
        )
      } finally {
        setScanningQr(false)
      }
    },
    [loadQueue, onNotify]
  )

  const handleQrFormSubmit = (e: FormEvent) => {
    e.preventDefault()
    void submitQrCheckin(qrInput)
  }

  // Live Camera QR scanner (supports both native BarcodeDetector and cross-browser jsQR fallback)
  useEffect(() => {
    if (!cameraOpen) return
    let active = true
    let stream: MediaStream | null = null
    let timerId: number | null = null
    cameraHandledRef.current = false
    setCameraError(null)

    const formatCameraError = (err: unknown): string => {
      const name =
        err && typeof err === 'object' && 'name' in err
          ? String((err as { name?: unknown }).name ?? '')
          : ''
      const message = err instanceof Error ? err.message : ''
      const lower = `${name} ${message}`.toLowerCase()

      if (lower.includes('notallowed') || lower.includes('permission denied')) {
        return 'Trình duyệt hoặc Windows đang chặn quyền truy cập Camera (Permission denied). Hãy bấm biểu tượng ổ khóa / cài đặt bên trái thanh địa chỉ trình duyệt → Camera → Cho phép (Allow), đồng thời kiểm tra Windows Settings → Privacy & security → Camera đã bật cho ứng dụng máy tính, rồi bấm "Thử lại mở Camera".'
      }
      if (lower.includes('notfound') || lower.includes('devicesnotfound')) {
        return 'Không tìm thấy Camera / Webcam nào trên thiết bị này. Bạn có thể chọn ảnh mã QR, dùng máy quét QR cầm tay hoặc quét bằng điện thoại.'
      }
      if (lower.includes('notreadable') || lower.includes('trackstarterror')) {
        return 'Camera đang được sử dụng bởi ứng dụng khác (Zalo, Zoom, Teams...). Vui lòng đóng ứng dụng đó rồi bấm "Thử lại mở Camera".'
      }
      if (lower.includes('securityerror') || lower.includes('insecure')) {
        return 'Trình duyệt chỉ cho phép mở Camera trên HTTPS hoặc http://localhost. Nếu đang mở bằng địa chỉ IP mạng LAN (http://192.168.x.x), hãy chuyển sang http://localhost:5173 hoặc domain HTTPS.'
      }
      return message
        ? `Không thể mở Camera: ${message}`
        : 'Không thể mở Camera để quét mã QR.'
    }

    const startCamera = async () => {
      try {
        if (!window.isSecureContext) {
          setCameraError(
            'Trình duyệt chặn Camera vì trang đang mở qua kết nối HTTP không bảo mật (ví dụ IP mạng LAN). Hãy mở bằng http://localhost:5173 hoặc địa chỉ HTTPS.'
          )
          return
        }
        if (!navigator.mediaDevices?.getUserMedia) {
          setCameraError(
            'Trình duyệt không hỗ trợ truy cập Camera. Hãy chọn ảnh mã QR, dùng máy quét QR cầm tay hoặc quét bằng điện thoại.'
          )
          return
        }

        try {
          stream = await navigator.mediaDevices.getUserMedia({
            video: { facingMode: { ideal: 'environment' } },
            audio: false,
          })
        } catch (firstErr) {
          const errName =
            firstErr && typeof firstErr === 'object' && 'name' in firstErr
              ? String((firstErr as { name?: unknown }).name ?? '')
              : ''
          // Fallback to default camera if environment constraint fails on desktop webcams
          if (errName === 'OverconstrainedError' || errName === 'NotFoundError') {
            stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false })
          } else {
            throw firstErr
          }
        }

        if (!active) {
          stream.getTracks().forEach((t) => t.stop())
          return
        }
        if (videoRef.current) {
          videoRef.current.srcObject = stream
          await videoRef.current.play()
        }

        const BarcodeDetectorCtor = (
          window as unknown as {
            BarcodeDetector?: new (opts?: { formats?: string[] }) => {
              detect: (src: HTMLVideoElement) => Promise<Array<{ rawValue?: string }>>
            }
          }
        ).BarcodeDetector

        const detector = BarcodeDetectorCtor
          ? new BarcodeDetectorCtor({ formats: ['qr_code'] })
          : null

        const canvas = document.createElement('canvas')
        const ctx = canvas.getContext('2d', { willReadFrequently: true })

        const scanTick = async () => {
          if (!active || cameraHandledRef.current || !videoRef.current) return
          const video = videoRef.current
          try {
            if (video.readyState >= 2 && video.videoWidth > 0 && video.videoHeight > 0) {
              let decodedValue = ''

              if (detector) {
                const results = await detector.detect(video)
                decodedValue = results[0]?.rawValue?.trim() ?? ''
              }

              if (!decodedValue && ctx) {
                canvas.width = video.videoWidth
                canvas.height = video.videoHeight
                ctx.drawImage(video, 0, 0, canvas.width, canvas.height)
                const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height)
                const code = jsQR(imageData.data, imageData.width, imageData.height, {
                  inversionAttempts: 'dontInvert',
                })
                decodedValue = code?.data?.trim() ?? ''
              }

              if (decodedValue) {
                cameraHandledRef.current = true
                setCameraOpen(false)
                void submitQrCheckin(decodedValue)
                return
              }
            }
          } catch {
            // ignore transient frame read errors
          }
          if (active) {
            timerId = window.setTimeout(() => void scanTick(), 250)
          }
        }
        void scanTick()
      } catch (err) {
        if (active) {
          setCameraError(formatCameraError(err))
        }
      }
    }

    void startCamera()

    return () => {
      active = false
      if (timerId !== null) window.clearTimeout(timerId)
      if (stream) stream.getTracks().forEach((t) => t.stop())
    }
  }, [cameraOpen, cameraRetryKey, submitQrCheckin])

  const handleDecodeQrImage = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return

    setDecodingImage(true)
    setCameraError(null)
    try {
      const objectUrl = URL.createObjectURL(file)
      try {
        const img = await new Promise<HTMLImageElement>((resolve, reject) => {
          const el = new Image()
          el.onload = () => resolve(el)
          el.onerror = () => reject(new Error('Không thể đọc file ảnh đã chọn.'))
          el.src = objectUrl
        })

        const maxDim = 1280
        const scale = Math.min(1, maxDim / Math.max(img.width, img.height))
        const w = Math.max(1, Math.round(img.width * scale))
        const h = Math.max(1, Math.round(img.height * scale))
        const canvas = document.createElement('canvas')
        canvas.width = w
        canvas.height = h
        const ctx = canvas.getContext('2d')
        if (!ctx) throw new Error('Trình duyệt không hỗ trợ xử lý ảnh.')
        ctx.drawImage(img, 0, 0, w, h)
        const imageData = ctx.getImageData(0, 0, w, h)
        const decoded = jsQR(imageData.data, w, h, { inversionAttempts: 'attemptBoth' })
        const val = decoded?.data?.trim()
        if (!val) {
          setCameraError('Không nhận diện được mã QR trong ảnh đã chọn. Hãy chụp rõ hơn và thử lại.')
          return
        }
        setCameraOpen(false)
        void submitQrCheckin(val)
      } finally {
        URL.revokeObjectURL(objectUrl)
      }
    } catch (err) {
      setCameraError(err instanceof Error ? err.message : 'Không thể giải mã QR từ ảnh.')
    } finally {
      setDecodingImage(false)
    }
  }

  const updateDispenseStatus = async (rec: PharmacyRecord, nextStatus: DispenseStatus) => {
    const patName = rec.patients?.full_name || 'bệnh nhân'
    const wasDispensed = rec.dispense_status === 'Đã phát'
    if (nextStatus === 'Đã hủy') {
      const confirmMsg = wasDispensed
        ? `Xác nhận hủy đơn thuốc của ${patName}? Số lượng thuốc đã phát sẽ được tự động hoàn lại vào kho.`
        : `Xác nhận hủy đơn thuốc của ${patName} trong Nhà thuốc?`
      if (!window.confirm(confirmMsg)) return
    }

    setUpdatingId(rec.id)
    try {
      const payload =
        nextStatus === 'Đã phát'
          ? {
              dispense_status: 'Đã phát',
              dispensed_at: new Date().toISOString(),
              dispensed_by: profile?.full_name || 'Nhà thuốc',
            }
          : {
              dispense_status: nextStatus,
              dispensed_at: null,
              dispensed_by: null,
            }

      const { error } = await supabase
        .from('medical_records')
        .update(payload)
        .eq('id', rec.id)
      if (error) throw error

      const { error: stockErr } = await supabase.rpc('sync_prescription_stock', {
        p_medical_record_id: rec.id,
      })

      if (stockErr) {
        onNotify(
          `Đã cập nhật trạng thái phát thuốc nhưng chưa cập nhật tồn kho: ${stockErr.message}`,
          'error'
        )
      } else {
        onNotify(
          nextStatus === 'Đã phát'
            ? `Đã xác nhận phát thuốc cho ${patName} và tự động trừ tồn kho.`
            : nextStatus === 'Đã soạn xong'
              ? `Đã chuyển đơn của ${patName} sang Đã soạn xong (chờ phát).`
              : nextStatus === 'Đã hủy'
                ? wasDispensed
                  ? `Đã hủy đơn thuốc của ${patName} và tự động hoàn lại tồn kho.`
                  : `Đã hủy đơn thuốc của ${patName}.`
                : nextStatus === 'Đang soạn'
                  ? wasDispensed
                    ? `Đã chuyển đơn của ${patName} sang Đang soạn và hoàn lại tồn kho.`
                    : `Đã chuyển đơn của ${patName} sang Đang soạn.`
                  : wasDispensed
                    ? `Đã chuyển đơn của ${patName} về Chờ soạn và hoàn lại tồn kho.`
                    : `Đã chuyển đơn của ${patName} về Chờ soạn.`
        )
      }
      if (nextStatus === 'Đã hủy' && activeOrder?.id === rec.id) {
        setActiveOrder(null)
      } else if (activeOrder?.id === rec.id) {
        setActiveOrder((prev) => (prev ? { ...prev, dispense_status: nextStatus } : null))
        if (nextStatus === 'Đã soạn xong') {
          setCheckedKeys(buildAllCheckedKeys(rec))
        }
      }
      await loadQueue(true)
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : 'Không thể cập nhật trạng thái soạn thuốc.',
        'error'
      )
    } finally {
      setUpdatingId(null)
    }
  }

  const buildAllCheckedKeys = (rec: PharmacyRecord): Record<string, boolean> => {
    const keys: Record<string, boolean> = {}
    for (const h of rec.prescription_items ?? []) {
      keys[`dec-${h.id}`] = true
    }
    for (const p of rec.pill_prescription_items ?? []) {
      keys[p.item_type === 'vi_thuoc' ? `single-${p.id}` : `pill-${p.id}`] = true
    }
    return keys
  }

  const openOrderDetail = (rec: PharmacyRecord) => {
    setActiveOrder(rec)
    setCheckedKeys(rec.dispense_status === 'Đã soạn xong' ? buildAllCheckedKeys(rec) : {})
  }

  const toggleCheck = (key: string) => {
    setCheckedKeys((prev) => ({ ...prev, [key]: !prev[key] }))
  }

  const isQueuedToday = useCallback(
    (rec: PharmacyRecord) =>
      rec.dispense_status !== 'Đã hủy' &&
      rec.pharmacy_queue_number != null &&
      rec.pharmacy_queue_date === todayVn,
    [todayVn]
  )

  const filtered = useMemo(() => {
    const q = search.trim()
    const matched = records.filter((rec) => {
      const st = (rec.dispense_status || 'Chờ soạn') as DispenseStatus
      if (statusFilter === 'Hàng đợi hôm nay') {
        if (!isQueuedToday(rec)) return false
      } else if (statusFilter === 'Chưa phát') {
        if (st !== 'Chờ soạn' && st !== 'Đang soạn' && st !== 'Đã soạn xong') return false
      } else if (statusFilter !== 'Tất cả' && st !== statusFilter) {
        return false
      }

      if (paymentFilter !== 'Tất cả' && rec.payment_status !== paymentFilter) {
        return false
      }

      const hasDecoction = (rec.prescription_items?.length ?? 0) > 0
      const hasSingleHerbs = (rec.pill_prescription_items ?? []).some(
        (p) => p.item_type === 'vi_thuoc'
      )
      const hasPills = (rec.pill_prescription_items ?? []).some((p) => p.item_type !== 'vi_thuoc')

      if (categoryFilter === 'decoction' && !hasDecoction) return false
      if (categoryFilter === 'single_herbs' && !hasSingleHerbs) return false
      if (categoryFilter === 'pills' && !hasPills) return false

      if (!q) return true
      const medNames = [
        rec.formula_name ?? '',
        ...(rec.prescription_items ?? []).map((h) => h.herb_name),
        ...(rec.pill_prescription_items ?? []).map((p) => p.medicine_name),
      ].join(' ')
      const queueLabel = rec.pharmacy_queue_number
        ? `#${String(rec.pharmacy_queue_number).padStart(2, '0')} ${rec.pharmacy_queue_number}`
        : ''
      return (
        scoreVietnameseMatch(
          `${queueLabel} ${rec.pharmacy_qr_token ?? ''} ${rec.patients?.patient_code ?? ''} ${rec.patients?.full_name ?? ''} ${rec.patients?.phone ?? ''} ${rec.doctor_name ?? ''} ${rec.tcm_diagnosis ?? ''} ${medNames}`,
          q
        ) > 0
      )
    })

    // Sort: today's checked-in queue FIRST by STT ascending (#01 -> #02 -> #03...), then unqueued by newest visit_date
    return [...matched].sort((a, b) => {
      const aToday = isQueuedToday(a)
      const bToday = isQueuedToday(b)
      if (aToday && bToday) {
        return (a.pharmacy_queue_number ?? 9999) - (b.pharmacy_queue_number ?? 9999)
      }
      if (aToday !== bToday) return aToday ? -1 : 1
      return new Date(b.visit_date).getTime() - new Date(a.visit_date).getTime()
    })
  }, [records, search, statusFilter, categoryFilter, paymentFilter, isQueuedToday])

  const {
    page,
    setPage,
    totalPages,
    pageItems,
  } = usePagination(
    filtered,
    DEFAULT_PAGE_SIZE,
    `${search}|${statusFilter}|${categoryFilter}|${paymentFilter}`
  )

  const todayQueueCount = records.filter((r) => isQueuedToday(r)).length
  const waitingCount = records.filter((r) => (r.dispense_status || 'Chờ soạn') === 'Chờ soạn').length
  const preparingCount = records.filter((r) => r.dispense_status === 'Đang soạn').length
  const preparedCount = records.filter((r) => r.dispense_status === 'Đã soạn xong').length
  const dispensedTodayCount = records.filter(
    (r) => r.dispense_status === 'Đã phát' && (r.dispensed_at ?? '').slice(0, 10) === todayVn
  ).length

  return (
    <div className="space-y-5">
      {/* QR Check-in Bar (USB/Handheld Scanner + Camera) */}
      <div className="rounded-2xl border border-emerald-200/90 bg-gradient-to-r from-emerald-50/90 via-white to-teal-50/60 p-4 shadow-xs">
        <form
          onSubmit={handleQrFormSubmit}
          className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between"
        >
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-700 text-white shadow-xs">
              <QrCode className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-emerald-950">
                Quét mã QR đơn thuốc vào hàng đợi phát thuốc
              </h2>
              <p className="text-xs text-stone-600">
                Quét bằng máy đọc QR cầm tay, camera hoặc điện thoại — hệ thống tự động xếp hàng và
                cấp <strong>STT phát thuốc</strong> trong ngày.
              </p>
            </div>
          </div>

          <div className="flex flex-1 flex-wrap items-center gap-2 lg:max-w-lg lg:justify-end">
            <div className="relative min-w-[200px] flex-1">
              <ScanLine className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-emerald-600" />
              <input
                ref={qrInputRef}
                type="text"
                value={qrInput}
                onChange={(e) => setQrInput(e.target.value)}
                placeholder="Quét mã QR hoặc nhập mã đơn..."
                className="w-full rounded-xl border border-emerald-300 bg-white py-2 pr-3 pl-9 font-mono text-xs outline-none focus:border-emerald-700 focus:ring-2 focus:ring-emerald-600/20"
              />
            </div>
            <button
              type="submit"
              disabled={scanningQr || !qrInput.trim()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-700 px-3.5 py-2 text-xs font-semibold text-white shadow-2xs hover:bg-emerald-800 disabled:opacity-50"
            >
              <ListOrdered className="h-3.5 w-3.5" />
              {scanningQr ? 'Đang xếp...' : 'Lấy STT'}
            </button>
            <button
              type="button"
              onClick={() => setCameraOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-200 bg-white px-3 py-2 text-xs font-semibold text-emerald-800 hover:bg-emerald-50"
            >
              <Camera className="h-3.5 w-3.5" />
              Camera
            </button>
          </div>
        </form>

        {lastCheckin && (
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-700 px-4 py-2.5 text-white">
            <div className="flex flex-wrap items-center gap-3">
              <span className="rounded-lg bg-white px-2.5 py-1 font-mono text-base font-black text-emerald-800">
                STT {formatQueueBadge(lastCheckin.queue_number)}
              </span>
              <div className="text-xs">
                <p className="font-bold uppercase">
                  {lastCheckin.patient_name}{' '}
                  {lastCheckin.patient_code ? `(${lastCheckin.patient_code})` : ''}
                </p>
                <p className="text-emerald-100">
                  {lastCheckin.already_queued
                    ? 'Đơn đã có trong hàng đợi hôm nay'
                    : 'Vừa đưa vào hàng đợi phát thuốc'}{' '}
                  • Trạng thái: <strong>{lastCheckin.dispense_status}</strong> •{' '}
                  {lastCheckin.payment_status}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setLastCheckin(null)}
              className="rounded-lg p-1 text-emerald-100 hover:bg-white/15 hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        )}
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <div className="rounded-2xl bg-white p-4 shadow-xs ring-1 ring-stone-200/80">
          <div className="flex items-center justify-between">
            <p className="text-xs font-medium text-stone-500">Hàng đợi hôm nay</p>
            <ListOrdered className="h-4 w-4 text-emerald-600" />
          </div>
          <p className="mt-1.5 text-2xl font-bold text-emerald-800">{todayQueueCount}</p>
          <p className="mt-0.5 text-[11px] text-stone-400">Đã quét QR / cấp STT</p>
        </div>

        <div className="rounded-2xl bg-white p-4 shadow-xs ring-1 ring-stone-200/80">
          <div className="flex items-center justify-between">
            <p className="text-xs font-medium text-stone-500">Đơn chờ soạn</p>
            <Clock className="h-4 w-4 text-amber-500" />
          </div>
          <p className="mt-1.5 text-2xl font-bold text-amber-700">{waitingCount}</p>
          <p className="mt-0.5 text-[11px] text-stone-400">Cần bốc / chuẩn bị thuốc</p>
        </div>

        <div className="rounded-2xl bg-white p-4 shadow-xs ring-1 ring-stone-200/80">
          <div className="flex items-center justify-between">
            <p className="text-xs font-medium text-stone-500">Đang soạn thuốc</p>
            <BriefcaseMedical className="h-4 w-4 text-sky-600" />
          </div>
          <p className="mt-1.5 text-2xl font-bold text-sky-700">{preparingCount}</p>
          <p className="mt-0.5 text-[11px] text-stone-400">Đang cân thang / đóng gói</p>
        </div>

        <div className="rounded-2xl bg-white p-4 shadow-xs ring-1 ring-stone-200/80">
          <div className="flex items-center justify-between">
            <p className="text-xs font-medium text-stone-500">Đã soạn xong</p>
            <ClipboardCheck className="h-4 w-4 text-violet-600" />
          </div>
          <p className="mt-1.5 text-2xl font-bold text-violet-700">{preparedCount}</p>
          <p className="mt-0.5 text-[11px] text-stone-400">Sẵn sàng giao bệnh nhân</p>
        </div>

        <div className="rounded-2xl bg-white p-4 shadow-xs ring-1 ring-stone-200/80">
          <div className="flex items-center justify-between">
            <p className="text-xs font-medium text-stone-500">Đã phát hôm nay</p>
            <PackageCheck className="h-4 w-4 text-emerald-600" />
          </div>
          <p className="mt-1.5 text-2xl font-bold text-emerald-700">{dispensedTodayCount}</p>
          <p className="mt-0.5 text-[11px] text-stone-400">Đã giao thuốc cho bệnh nhân</p>
        </div>
      </div>

      {/* Filter Toolbar */}
      <div className="space-y-3 rounded-2xl bg-white p-4 shadow-xs ring-1 ring-stone-200/80">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-stone-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Tìm theo STT (#01...), mã BN, tên bệnh nhân, SĐT, bài thuốc, vị thuốc..."
              className="w-full rounded-xl border border-stone-200 py-2 pr-3.5 pl-10 text-sm outline-none focus:border-emerald-600"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value as CategoryFilter)}
              className="rounded-xl border border-stone-200 bg-white px-3 py-2 text-xs font-medium text-stone-700 outline-none focus:border-emerald-600"
            >
              <option value="Tất cả">Tất cả loại thuốc</option>
              <option value="decoction">Bài thuốc thang</option>
              <option value="single_herbs">Vị thuốc riêng lẻ</option>
              <option value="pills">Thuốc thành phẩm</option>
            </select>

            <select
              value={paymentFilter}
              onChange={(e) =>
                setPaymentFilter(e.target.value as 'Tất cả' | 'Đã thanh toán' | 'Chưa thanh toán')
              }
              className="rounded-xl border border-stone-200 bg-white px-3 py-2 text-xs font-medium text-stone-700 outline-none focus:border-emerald-600"
            >
              <option value="Tất cả">Tất cả thanh toán</option>
              <option value="Đã thanh toán">Đã thanh toán</option>
              <option value="Chưa thanh toán">Chưa thanh toán</option>
            </select>

            <button
              type="button"
              onClick={() => void loadQueue(true)}
              disabled={refreshing}
              className="inline-flex items-center gap-1.5 rounded-xl border border-stone-200 bg-white px-3 py-2 text-xs font-semibold text-stone-700 hover:bg-stone-50 disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
              Tải lại
            </button>
          </div>
        </div>

        {/* Status Filter Pills */}
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              'Chưa phát',
              'Hàng đợi hôm nay',
              'Chờ soạn',
              'Đang soạn',
              'Đã soạn xong',
              'Đã phát',
              'Đã hủy',
              'Tất cả',
            ] as const
          ).map((st) => {
            const active = statusFilter === st
            const label =
              st === 'Hàng đợi hôm nay' ? `Hàng đợi hôm nay (${todayQueueCount})` : st
            return (
              <button
                key={st}
                type="button"
                onClick={() => setStatusFilter(st)}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                  active
                    ? 'bg-emerald-700 text-white shadow-2xs'
                    : 'border border-stone-200 bg-white text-stone-600 hover:bg-stone-50'
                }`}
              >
                {st === 'Chưa phát' && (
                  <span className="inline-flex items-center gap-0.5">
                    <span className="h-2 w-2 rounded-full bg-amber-400" />
                    <span className="h-2 w-2 rounded-full bg-sky-400" />
                    <span className="h-2 w-2 rounded-full bg-violet-400" />
                  </span>
                )}
                {st === 'Hàng đợi hôm nay' && <ListOrdered className="h-3.5 w-3.5" />}
                {st === 'Chờ soạn' && <span className="h-2 w-2 rounded-full bg-amber-400" />}
                {st === 'Đang soạn' && <span className="h-2 w-2 rounded-full bg-sky-400" />}
                {st === 'Đã soạn xong' && <span className="h-2 w-2 rounded-full bg-violet-400" />}
                {st === 'Đã phát' && <span className="h-2 w-2 rounded-full bg-emerald-400" />}
                {st === 'Đã hủy' && <span className="h-2 w-2 rounded-full bg-rose-400" />}
                {label}
              </button>
            )
          })}
        </div>
      </div>

      {/* Prescriptions Queue List */}
      <div className="overflow-hidden rounded-2xl bg-white shadow-xs ring-1 ring-stone-200/80">
        {loading ? (
          <div className="space-y-3 p-5">
            {[1, 2, 3, 4].map((i) => (
              <div key={i} className="h-20 animate-pulse rounded-xl bg-stone-100" />
            ))}
          </div>
        ) : filtered.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-4 py-16 text-center">
            <BriefcaseMedical className="mb-3 h-10 w-10 text-stone-300" />
            <p className="text-sm font-semibold text-stone-800">
              Không có đơn thuốc nào trong mục này
            </p>
            <p className="mt-1 text-xs text-stone-500">
              Quét mã QR trên đơn thuốc hoặc kê đơn trong Phòng khám YHCT để đơn xuất hiện tại đây.
            </p>
          </div>
        ) : (
          <>
            {/* Desktop Table */}
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-stone-200 bg-stone-50/70 text-xs font-semibold uppercase tracking-wide text-stone-500">
                    <th className="w-24 px-4 py-3.5 text-center">STT phát</th>
                    <th className="px-4 py-3.5">Bệnh nhân</th>
                    <th className="px-4 py-3.5">Ngày kê / Bác sĩ</th>
                    <th className="px-4 py-3.5">Nội dung đơn thuốc</th>
                    <th className="px-4 py-3.5 text-center">Thanh toán</th>
                    <th className="px-4 py-3.5 text-center">Trạng thái soạn</th>
                    <th className="px-5 py-3.5 text-right">Thao tác</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-100">
                  {pageItems.map((rec) => {
                    const pat = rec.patients
                    const st = (rec.dispense_status || 'Chờ soạn') as DispenseStatus
                    const queuedNow = isQueuedToday(rec)
                    const decoctionItems = rec.prescription_items ?? []
                    const singleHerbItems = (rec.pill_prescription_items ?? []).filter(
                      (p) => p.item_type === 'vi_thuoc'
                    )
                    const finishedPillItems = (rec.pill_prescription_items ?? []).filter(
                      (p) => p.item_type !== 'vi_thuoc'
                    )
                    const busy = updatingId === rec.id

                    return (
                      <tr
                        key={rec.id}
                        className={`transition hover:bg-emerald-50/25 ${
                          st === 'Đã hủy'
                            ? 'opacity-65'
                            : queuedNow && st !== 'Đã phát'
                              ? 'bg-emerald-50/20'
                              : ''
                        }`}
                      >
                        <td className="px-4 py-3.5 text-center align-top">
                          {queuedNow ? (
                            <div className="inline-flex flex-col items-center">
                              <span
                                className={`inline-flex min-w-12 items-center justify-center rounded-xl px-2.5 py-1 font-mono text-sm font-black ring-1 ${
                                  st === 'Đã phát'
                                    ? 'bg-stone-100 text-stone-500 ring-stone-200'
                                    : st === 'Đã soạn xong'
                                      ? 'bg-violet-600 text-white ring-violet-700'
                                      : st === 'Đang soạn'
                                        ? 'bg-sky-600 text-white ring-sky-700'
                                        : 'bg-emerald-700 text-white ring-emerald-800'
                                }`}
                              >
                                {formatQueueBadge(rec.pharmacy_queue_number)}
                              </span>
                              {rec.pharmacy_queued_at && (
                                <span className="mt-1 text-[10px] text-stone-400">
                                  {new Date(rec.pharmacy_queued_at).toLocaleTimeString('vi-VN', {
                                    hour: '2-digit',
                                    minute: '2-digit',
                                  })}
                                </span>
                              )}
                            </div>
                          ) : st !== 'Đã phát' && st !== 'Đã hủy' ? (
                            <button
                              type="button"
                              disabled={scanningQr}
                              onClick={() =>
                                void submitQrCheckin(rec.pharmacy_qr_token || String(rec.id))
                              }
                              title="Cấp STT đưa vào hàng đợi phát thuốc hôm nay"
                              className="inline-flex items-center gap-1 rounded-lg border border-dashed border-emerald-300 bg-emerald-50/60 px-2 py-1 text-[11px] font-semibold text-emerald-800 hover:bg-emerald-100"
                            >
                              <QrCode className="h-3 w-3" />
                              Cấp STT
                            </button>
                          ) : (
                            <span className="font-mono text-xs text-stone-400">
                              {formatQueueBadge(rec.pharmacy_queue_number)}
                            </span>
                          )}
                        </td>

                        <td className="px-4 py-3.5 align-top">
                          <p className="font-mono text-[11px] font-semibold text-emerald-800">
                            {pat?.patient_code || '—'}
                          </p>
                          <p className="font-bold uppercase text-stone-900">
                            {pat?.full_name || 'Bệnh nhân'}
                          </p>
                          <p className="mt-0.5 text-xs text-stone-500">
                            {pat?.gender || '—'}
                            {pat?.date_of_birth ? ` • ${calculateAge(pat.date_of_birth)}` : ''}
                            {pat?.phone ? ` • ${pat.phone}` : ''}
                          </p>
                        </td>

                        <td className="whitespace-nowrap px-4 py-3.5 align-top text-xs text-stone-600">
                          <p className="font-medium text-stone-800">
                            {formatDateTime(rec.visit_date)}
                          </p>
                          {rec.doctor_name && (
                            <p className="mt-0.5 text-[11px] text-blue-700">BS: {rec.doctor_name}</p>
                          )}
                          {rec.dispensed_at && st === 'Đã phát' && (
                            <p className="mt-1 text-[11px] text-emerald-700">
                              Phát lúc: {formatDateTime(rec.dispensed_at)}
                            </p>
                          )}
                        </td>

                        <td className="max-w-md px-4 py-3.5 align-top text-xs">
                          <div className="space-y-1.5">
                            {decoctionItems.length > 0 && (
                              <div>
                                <span className="inline-flex items-center gap-1 rounded-md bg-blue-50 px-1.5 py-0.5 text-[11px] font-bold text-blue-800 ring-1 ring-blue-200/70">
                                  <Leaf className="h-3 w-3" />
                                  Thuốc thang: {rec.formula_name || 'Theo đơn'} ({rec.dosage_days}{' '}
                                  thang • {decoctionItems.length} vị)
                                </span>
                              </div>
                            )}
                            {singleHerbItems.length > 0 && (
                              <p className="text-stone-700">
                                <strong className="text-emerald-800">Vị thuốc:</strong>{' '}
                                {singleHerbItems
                                  .map((h) => `${h.medicine_name} (${h.quantity})`)
                                  .join(', ')}
                              </p>
                            )}
                            {finishedPillItems.length > 0 && (
                              <p className="text-stone-700">
                                <strong className="text-indigo-800">Thành phẩm:</strong>{' '}
                                {finishedPillItems
                                  .map((p) => `${p.medicine_name} (${p.quantity})`)
                                  .join(', ')}
                              </p>
                            )}
                          </div>
                        </td>

                        <td className="whitespace-nowrap px-4 py-3.5 text-center align-top">
                          <span
                            className={`inline-flex rounded-full px-2.5 py-0.5 text-[11px] font-semibold ring-1 ${
                              rec.payment_status === 'Đã thanh toán'
                                ? 'bg-emerald-50 text-emerald-800 ring-emerald-200'
                                : 'bg-amber-50 text-amber-800 ring-amber-200'
                            }`}
                          >
                            {rec.payment_status}
                          </span>
                        </td>

                        <td className="whitespace-nowrap px-4 py-3.5 text-center align-top">
                          <span
                            className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ${
                              DISPENSE_BADGE[st] || DISPENSE_BADGE['Chờ soạn']
                            }`}
                          >
                            {st}
                          </span>
                        </td>

                        <td className="whitespace-nowrap px-5 py-3.5 align-top">
                          <div className="flex items-center justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => openOrderDetail(rec)}
                              className="inline-flex items-center gap-1 rounded-lg border border-stone-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-stone-700 hover:bg-stone-50"
                            >
                              {st === 'Đã phát' || st === 'Đã hủy' ? (
                                <>
                                  <Eye className="h-3.5 w-3.5 text-emerald-700" />
                                  Xem
                                </>
                              ) : (
                                <>
                                  <ClipboardCheck className="h-3.5 w-3.5 text-emerald-700" />
                                  Xem / Soạn
                                </>
                              )}
                            </button>

                            {st !== 'Đã phát' && st !== 'Đã hủy' && (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => void updateDispenseStatus(rec, 'Đã phát')}
                                className="inline-flex items-center gap-1 rounded-lg bg-emerald-700 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
                              >
                                <CheckCircle2 className="h-3.5 w-3.5" />
                                Đã phát
                              </button>
                            )}

                            {st === 'Đã hủy' && (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => void updateDispenseStatus(rec, 'Chờ soạn')}
                                title="Chuyển lại Chờ soạn"
                                className="rounded-lg p-1.5 text-stone-500 hover:bg-amber-50 hover:text-amber-700 disabled:opacity-50"
                              >
                                <RotateCcw className="h-4 w-4" />
                              </button>
                            )}

                            {st !== 'Đã phát' && st !== 'Đã hủy' && (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => void updateDispenseStatus(rec, 'Đã hủy')}
                                title="Hủy đơn phát thuốc"
                                className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-100 disabled:opacity-50"
                              >
                                <Ban className="h-3.5 w-3.5" />
                                Hủy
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

            {/* Mobile Cards */}
            <div className="divide-y divide-stone-100 md:hidden">
              {pageItems.map((rec) => {
                const pat = rec.patients
                const st = (rec.dispense_status || 'Chờ soạn') as DispenseStatus
                const queuedNow = isQueuedToday(rec)
                const decoctionItems = rec.prescription_items ?? []
                const singleHerbItems = (rec.pill_prescription_items ?? []).filter(
                  (p) => p.item_type === 'vi_thuoc'
                )
                const finishedPillItems = (rec.pill_prescription_items ?? []).filter(
                  (p) => p.item_type !== 'vi_thuoc'
                )
                const busy = updatingId === rec.id

                return (
                  <div key={rec.id} className="space-y-2.5 p-4">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2.5">
                        {queuedNow && (
                          <span className="inline-flex shrink-0 items-center justify-center rounded-xl bg-emerald-700 px-2.5 py-1 font-mono text-sm font-black text-white">
                            {formatQueueBadge(rec.pharmacy_queue_number)}
                          </span>
                        )}
                        <div>
                          <p className="font-mono text-[11px] font-semibold text-emerald-800">
                            {pat?.patient_code || '—'} • {formatDateTime(rec.visit_date)}
                          </p>
                          <p className="text-sm font-bold uppercase text-stone-900">
                            {pat?.full_name || 'Bệnh nhân'}
                          </p>
                        </div>
                      </div>
                      <span
                        className={`shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ring-1 ${
                          DISPENSE_BADGE[st] || DISPENSE_BADGE['Chờ soạn']
                        }`}
                      >
                        {st}
                      </span>
                    </div>

                    <div className="space-y-1 text-xs text-stone-700">
                      {decoctionItems.length > 0 && (
                        <p className="font-medium text-blue-800">
                          • Thuốc thang: {rec.formula_name || 'Theo đơn'} ({rec.dosage_days} thang •{' '}
                          {decoctionItems.length} vị)
                        </p>
                      )}
                      {singleHerbItems.length > 0 && (
                        <p>
                          • <strong className="text-emerald-800">Vị thuốc:</strong>{' '}
                          {singleHerbItems
                            .map((h) => `${h.medicine_name} (${h.quantity})`)
                            .join(', ')}
                        </p>
                      )}
                      {finishedPillItems.length > 0 && (
                        <p>
                          • <strong className="text-indigo-800">Thành phẩm:</strong>{' '}
                          {finishedPillItems
                            .map((p) => `${p.medicine_name} (${p.quantity})`)
                            .join(', ')}
                        </p>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                      <span
                        className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ring-1 ${
                          rec.payment_status === 'Đã thanh toán'
                            ? 'bg-emerald-50 text-emerald-800 ring-emerald-200'
                            : 'bg-amber-50 text-amber-800 ring-amber-200'
                        }`}
                      >
                        {rec.payment_status}
                      </span>
                      <div className="flex flex-wrap items-center gap-1.5">
                        {!queuedNow && st !== 'Đã phát' && st !== 'Đã hủy' && (
                          <button
                            type="button"
                            disabled={scanningQr}
                            onClick={() =>
                              void submitQrCheckin(rec.pharmacy_qr_token || String(rec.id))
                            }
                            className="inline-flex items-center gap-1 rounded-lg bg-emerald-50 px-2.5 py-1.5 text-xs font-semibold text-emerald-800 ring-1 ring-emerald-200"
                          >
                            <QrCode className="h-3.5 w-3.5" />
                            Cấp STT
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => openOrderDetail(rec)}
                          className="inline-flex items-center gap-1 rounded-lg border border-stone-200 px-2.5 py-1.5 text-xs font-semibold text-stone-700"
                        >
                          {st === 'Đã phát' || st === 'Đã hủy' ? (
                            <>
                              <Eye className="h-3.5 w-3.5 text-emerald-700" />
                              Xem
                            </>
                          ) : (
                            <>
                              <ClipboardCheck className="h-3.5 w-3.5 text-emerald-700" />
                              Xem / Soạn
                            </>
                          )}
                        </button>
                        {st !== 'Đã phát' && st !== 'Đã hủy' && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void updateDispenseStatus(rec, 'Đã phát')}
                            className="inline-flex items-center gap-1 rounded-lg bg-emerald-700 px-2.5 py-1.5 text-xs font-semibold text-white"
                          >
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            Đã phát
                          </button>
                        )}
                        {st === 'Đã hủy' && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void updateDispenseStatus(rec, 'Chờ soạn')}
                            className="inline-flex items-center gap-1 rounded-lg bg-amber-50 px-2.5 py-1.5 text-xs font-semibold text-amber-800"
                          >
                            <RotateCcw className="h-3.5 w-3.5" />
                            Chờ soạn
                          </button>
                        )}
                        {st !== 'Đã phát' && st !== 'Đã hủy' && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void updateDispenseStatus(rec, 'Đã hủy')}
                            className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-xs font-semibold text-rose-700"
                          >
                            <Ban className="h-3.5 w-3.5" />
                            Hủy
                          </button>
                        )}
                      </div>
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
            />
          </>
        )}
      </div>

      {/* Live Camera QR Scanner Modal */}
      <Modal
        open={cameraOpen}
        onClose={() => setCameraOpen(false)}
        title="Quét mã QR đơn thuốc bằng Camera"
        subtitle="Đưa mã QR trên đơn thuốc vào khung hình để tự động xếp hàng đợi và cấp STT"
        maxWidthClass="max-w-md"
      >
        <div className="space-y-3">
          {cameraError ? (
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs leading-relaxed text-amber-900">
              {cameraError}
            </div>
          ) : (
            <div className="relative overflow-hidden rounded-2xl bg-black">
              <video
                ref={videoRef}
                muted
                playsInline
                className="aspect-square w-full object-cover"
              />
              <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                <div className="h-48 w-48 rounded-2xl border-2 border-emerald-400 shadow-[0_0_0_9999px_rgba(0,0,0,0.4)]" />
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              {cameraError && (
                <button
                  type="button"
                  onClick={() => setCameraRetryKey((k) => k + 1)}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-800"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  Thử lại mở Camera
                </button>
              )}
              <input
                ref={qrImageInputRef}
                type="file"
                accept="image/*"
                capture="environment"
                onChange={(e) => void handleDecodeQrImage(e)}
                className="hidden"
              />
              <button
                type="button"
                disabled={decodingImage}
                onClick={() => qrImageInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 disabled:opacity-60"
              >
                <ImageUp className="h-3.5 w-3.5" />
                {decodingImage ? 'Đang đọc QR...' : 'Chọn ảnh mã QR'}
              </button>
            </div>
            <button
              type="button"
              onClick={() => setCameraOpen(false)}
              className="rounded-xl border border-stone-200 px-4 py-2 text-xs font-semibold text-stone-700 hover:bg-stone-50"
            >
              Đóng
            </button>
          </div>
        </div>
      </Modal>

      {/* Preparation & Weighing Checklist Modal */}
      <Modal
        open={Boolean(activeOrder)}
        onClose={() => setActiveOrder(null)}
        title={
          activeOrder
            ? `${
                activeOrder.dispense_status === 'Đã phát' ||
                activeOrder.dispense_status === 'Đã hủy'
                  ? 'Chi tiết đơn thuốc'
                  : 'Soạn đơn thuốc'
              } — ${activeOrder.patients?.full_name || 'Bệnh nhân'}`
            : 'Soạn đơn thuốc'
        }
        subtitle={
          activeOrder
            ? `${
                isQueuedToday(activeOrder)
                  ? `STT phát: ${formatQueueBadge(activeOrder.pharmacy_queue_number)} • `
                  : ''
              }Mã BN: ${activeOrder.patients?.patient_code || '—'} • Ngày kê: ${formatDateTime(
                activeOrder.visit_date
              )} • BS: ${activeOrder.doctor_name || '—'}`
            : undefined
        }
        maxWidthClass="max-w-3xl"
      >
        {activeOrder && (() => {
          const st = (activeOrder.dispense_status || 'Chờ soạn') as DispenseStatus
          const isReadOnly = st === 'Đã phát' || st === 'Đã hủy'
          const queuedNow = isQueuedToday(activeOrder)
          const decoctionItems = activeOrder.prescription_items ?? []
          const singleHerbItems = (activeOrder.pill_prescription_items ?? []).filter(
            (p) => p.item_type === 'vi_thuoc'
          )
          const finishedPillItems = (activeOrder.pill_prescription_items ?? []).filter(
            (p) => p.item_type !== 'vi_thuoc'
          )
          const dosageDays = Math.max(1, Number(activeOrder.dosage_days) || 1)
          const busy = updatingId === activeOrder.id

          return (
            <div className="space-y-4">
              {/* Patient & Status Bar */}
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-stone-50 p-3 text-xs ring-1 ring-stone-200/80">
                <div className="space-y-0.5">
                  <p className="text-stone-700">
                    Chẩn đoán:{' '}
                    <strong className="text-stone-900">
                      {activeOrder.tcm_diagnosis || '—'}
                    </strong>
                  </p>
                  {activeOrder.notes && (
                    <p className="text-stone-600">
                      Lời dặn: <em>{activeOrder.notes}</em>
                    </p>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  {queuedNow && (
                    <span className="rounded-lg bg-emerald-700 px-2.5 py-0.5 font-mono text-xs font-black text-white">
                      STT {formatQueueBadge(activeOrder.pharmacy_queue_number)}
                    </span>
                  )}
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ring-1 ${
                      activeOrder.payment_status === 'Đã thanh toán'
                        ? 'bg-emerald-50 text-emerald-800 ring-emerald-200'
                        : 'bg-amber-50 text-amber-800 ring-amber-200'
                    }`}
                  >
                    {activeOrder.payment_status}
                  </span>
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ring-1 ${
                      DISPENSE_BADGE[st] || DISPENSE_BADGE['Chờ soạn']
                    }`}
                  >
                    {st}
                  </span>
                  {onOpenMedicalRecord && (
                    <button
                      type="button"
                      onClick={() => {
                        const patId = activeOrder.patient_id
                        const recId = activeOrder.id
                        const chartId = activeOrder.treatment_sheets?.chart_id
                        setActiveOrder(null)
                        onOpenMedicalRecord(patId, recId, chartId)
                      }}
                      className="inline-flex items-center gap-1 rounded-lg border border-stone-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-stone-700 hover:bg-stone-100"
                    >
                      <ExternalLink className="h-3 w-3" />
                      Mở Phiếu khám
                    </button>
                  )}
                </div>
              </div>

              {/* 1. Bài thuốc thang */}
              {decoctionItems.length > 0 && (
                <div className="rounded-xl border border-blue-200/80 bg-blue-50/30 p-3.5">
                  <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="text-xs font-bold uppercase text-blue-900">
                        Bài thuốc thang: {activeOrder.formula_name || 'Theo đơn'} — {dosageDays}{' '}
                        thang ({decoctionItems.length} vị)
                      </p>
                      {activeOrder.usage_instructions && (
                        <p className="mt-0.5 text-[11px] italic text-blue-800/80">
                          Cách sắc &amp; dùng: {activeOrder.usage_instructions}
                        </p>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        setPrintJob({ record: activeOrder, category: 'decoction' })
                      }
                      className="inline-flex items-center gap-1 rounded-lg border border-blue-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-blue-800 hover:bg-blue-50"
                    >
                      <Printer className="h-3.5 w-3.5" />
                      In đơn thuốc thang
                    </button>
                  </div>

                  <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                    {decoctionItems.map((h) => {
                      const k = `dec-${h.id}`
                      const done = !isReadOnly && Boolean(checkedKeys[k])
                      const totalG = Number(h.dosage_grams || 0) * dosageDays
                      if (isReadOnly) {
                        return (
                          <div
                            key={h.id}
                            className="flex items-center justify-between gap-2 rounded-lg border border-stone-200 bg-white px-2.5 py-1.5 text-left text-xs text-stone-800"
                          >
                            <span className="truncate font-semibold">
                              {h.herb_name}
                              {h.notes ? (
                                <span className="ml-1 font-normal italic text-stone-500">
                                  ({h.notes})
                                </span>
                              ) : null}
                            </span>
                            <span className="shrink-0 font-mono text-[11px] font-bold text-blue-900">
                              {h.dosage_grams}g/thang{' '}
                              <span className="text-stone-400">({totalG}g)</span>
                            </span>
                          </div>
                        )
                      }
                      return (
                        <button
                          key={h.id}
                          type="button"
                          onClick={() => toggleCheck(k)}
                          className={`flex items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-left text-xs transition ${
                            done
                              ? 'border-emerald-300 bg-emerald-50/80 text-emerald-900 line-through'
                              : 'border-stone-200 bg-white text-stone-800 hover:border-blue-300'
                          }`}
                        >
                          <span className="flex min-w-0 items-center gap-2">
                            <span
                              className={`flex h-4 w-4 shrink-0 items-center justify-center rounded border ${
                                done
                                  ? 'border-emerald-600 bg-emerald-600 text-white'
                                  : 'border-stone-300 bg-white'
                              }`}
                            >
                              {done && <Check className="h-3 w-3" />}
                            </span>
                            <span className="truncate font-semibold">
                              {h.herb_name}
                              {h.notes ? (
                                <span className="ml-1 font-normal italic text-stone-500">
                                  ({h.notes})
                                </span>
                              ) : null}
                            </span>
                          </span>
                          <span className="shrink-0 font-mono text-[11px] font-bold text-blue-900">
                            {h.dosage_grams}g/thang{' '}
                            <span className="text-stone-400">({totalG}g)</span>
                          </span>
                        </button>
                      )
                    })}
                  </div>
                </div>
              )}

              {/* 2. Vị thuốc riêng lẻ */}
              {singleHerbItems.length > 0 && (
                <div className="rounded-xl border border-emerald-200/80 bg-emerald-50/30 p-3.5">
                  <div className="mb-2 flex items-center justify-between gap-2">
                    <p className="text-xs font-bold uppercase text-emerald-900">
                      Vị thuốc riêng lẻ ({singleHerbItems.length} vị)
                    </p>
                    <button
                      type="button"
                      onClick={() =>
                        setPrintJob({ record: activeOrder, category: 'single_herbs' })
                      }
                      className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-emerald-800 hover:bg-emerald-50"
                    >
                      <Printer className="h-3.5 w-3.5" />
                      In đơn vị thuốc
                    </button>
                  </div>

                  <div className="space-y-1.5">
                    {singleHerbItems.map((p) => {
                      const k = `single-${p.id}`
                      const done = !isReadOnly && Boolean(checkedKeys[k])
                      if (isReadOnly) {
                        return (
                          <div
                            key={p.id}
                            className="flex w-full items-center justify-between gap-2 rounded-lg border border-stone-200 bg-white px-3 py-2 text-left text-xs text-stone-800"
                          >
                            <div className="min-w-0">
                              <p className="font-semibold">{p.medicine_name}</p>
                              {p.usage_instructions && (
                                <p className="text-[11px] text-stone-500">
                                  Cách dùng: {p.usage_instructions}
                                </p>
                              )}
                            </div>
                            <span className="shrink-0 font-mono text-xs font-bold text-emerald-800">
                              {p.quantity}
                            </span>
                          </div>
                        )
                      }
                      return (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => toggleCheck(k)}
                          className={`flex w-full items-center justify-between gap-2 rounded-lg border px-3 py-2 text-left text-xs transition ${
                            done
                              ? 'border-emerald-300 bg-emerald-100/70 text-emerald-900 line-through'
                              : 'border-stone-200 bg-white text-stone-800 hover:border-emerald-300'
                          }`}
                        >
                          <div className="flex min-w-0 items-start gap-2">
                            <span
                              className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded border ${
                                done
                                  ? 'border-emerald-600 bg-emerald-600 text-white'
                                  : 'border-stone-300 bg-white'
                              }`}
                            >
                              {done && <Check className="h-3 w-3" />}
                            </span>
                            <div className="min-w-0">
                              <p className="font-semibold">{p.medicine_name}</p>
                              {p.usage_instructions && (
                                <p className="text-[11px] text-stone-500">
                                  Cách dùng: {p.usage_instructions}
                                </p>
                              )}
                            </div>
                          </div>
                          <span className="shrink-0 font-mono text-xs font-bold text-emerald-800">
                            {p.quantity}
                          </span>
                        </button>
                      )
                    })}
                  </div>
                </div>
              )}

              {/* 3. Thuốc thành phẩm */}
              {finishedPillItems.length > 0 && (
                <div className="rounded-xl border border-indigo-200/80 bg-indigo-50/30 p-3.5">
                  <div className="mb-2 flex items-center justify-between gap-2">
                    <p className="text-xs font-bold uppercase text-indigo-900">
                      Thuốc thành phẩm ({finishedPillItems.length} mục)
                    </p>
                    <button
                      type="button"
                      onClick={() =>
                        setPrintJob({ record: activeOrder, category: 'pills' })
                      }
                      className="inline-flex items-center gap-1 rounded-lg border border-indigo-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-indigo-800 hover:bg-indigo-50"
                    >
                      <Printer className="h-3.5 w-3.5" />
                      In đơn thuốc thành phẩm
                    </button>
                  </div>

                  <div className="space-y-1.5">
                    {finishedPillItems.map((p) => {
                      const k = `pill-${p.id}`
                      const done = !isReadOnly && Boolean(checkedKeys[k])
                      if (isReadOnly) {
                        return (
                          <div
                            key={p.id}
                            className="flex w-full items-center justify-between gap-2 rounded-lg border border-stone-200 bg-white px-3 py-2 text-left text-xs text-stone-800"
                          >
                            <div className="min-w-0">
                              <p className="font-semibold">{p.medicine_name}</p>
                              {p.usage_instructions && (
                                <p className="text-[11px] text-stone-500">
                                  Cách dùng: {p.usage_instructions}
                                </p>
                              )}
                            </div>
                            <span className="shrink-0 font-mono text-xs font-bold text-indigo-800">
                              {p.quantity}
                            </span>
                          </div>
                        )
                      }
                      return (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => toggleCheck(k)}
                          className={`flex w-full items-center justify-between gap-2 rounded-lg border px-3 py-2 text-left text-xs transition ${
                            done
                              ? 'border-emerald-300 bg-emerald-100/70 text-emerald-900 line-through'
                              : 'border-stone-200 bg-white text-stone-800 hover:border-indigo-300'
                          }`}
                        >
                          <div className="flex min-w-0 items-start gap-2">
                            <span
                              className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded border ${
                                done
                                  ? 'border-emerald-600 bg-emerald-600 text-white'
                                  : 'border-stone-300 bg-white'
                              }`}
                            >
                              {done && <Check className="h-3 w-3" />}
                            </span>
                            <div className="min-w-0">
                              <p className="font-semibold">{p.medicine_name}</p>
                              {p.usage_instructions && (
                                <p className="text-[11px] text-stone-500">
                                  Cách dùng: {p.usage_instructions}
                                </p>
                              )}
                            </div>
                          </div>
                          <span className="shrink-0 font-mono text-xs font-bold text-indigo-800">
                            {p.quantity}
                          </span>
                        </button>
                      )
                    })}
                  </div>
                </div>
              )}

              {/* Modal Footer Actions */}
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-stone-200 pt-3">
                {!isReadOnly ? (
                  <p className="text-[11px] text-stone-500">
                    Nhấn vào từng dòng vị thuốc / thuốc để đánh dấu đã cân &amp; đóng gói xong.
                  </p>
                ) : (
                  <span />
                )}
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setActiveOrder(null)}
                    className="rounded-xl border border-stone-200 px-4 py-2 text-xs font-medium text-stone-700 hover:bg-stone-50"
                  >
                    Đóng
                  </button>
                  {!queuedNow && st !== 'Đã phát' && st !== 'Đã hủy' && (
                    <button
                      type="button"
                      disabled={scanningQr}
                      onClick={() =>
                        void submitQrCheckin(
                          activeOrder.pharmacy_qr_token || String(activeOrder.id)
                        )
                      }
                      className="inline-flex items-center gap-1 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-xs font-semibold text-emerald-800 hover:bg-emerald-100"
                    >
                      <QrCode className="h-3.5 w-3.5" />
                      Cấp STT hàng đợi
                    </button>
                  )}
                  {st === 'Chờ soạn' && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void updateDispenseStatus(activeOrder, 'Đang soạn')}
                      className="rounded-xl bg-sky-600 px-4 py-2 text-xs font-semibold text-white hover:bg-sky-700 disabled:opacity-50"
                    >
                      Bắt đầu soạn
                    </button>
                  )}
                  {(st === 'Chờ soạn' || st === 'Đang soạn') && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void updateDispenseStatus(activeOrder, 'Đã soạn xong')}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-violet-600 px-4 py-2 text-xs font-semibold text-white hover:bg-violet-700 disabled:opacity-50"
                    >
                      <Check className="h-3.5 w-3.5" />
                      Đã soạn xong
                    </button>
                  )}
                  {st === 'Đã hủy' && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void updateDispenseStatus(activeOrder, 'Chờ soạn')}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-amber-600 px-4 py-2 text-xs font-semibold text-white hover:bg-amber-700 disabled:opacity-50"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      Chuyển lại Chờ soạn
                    </button>
                  )}
                </div>
              </div>
            </div>
          )
        })()}
      </Modal>

      {/* Dedicated A5 Print Portal */}
      {printJob &&
        createPortal(
          <div className="print-prescription-portal print-a5-sheet bg-white text-black">
            <PrescriptionSlipPrint
              record={printJob.record}
              clinic={clinic}
              profile={profile}
              category={printJob.category}
              chartNumber={
                printJob.record.treatment_sheets?.outpatient_medical_charts?.chart_number || ''
              }
            />
          </div>,
          document.body
        )}
    </div>
  )
}
