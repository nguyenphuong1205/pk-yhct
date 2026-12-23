import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { ChangeEvent, FormEvent, PointerEvent as ReactPointerEvent } from 'react'
import {
  Check,
  Edit2,
  Eraser,
  Eye,
  EyeOff,
  ImagePlus,
  PenTool,
  Plus,
  Search,
  Sparkles,
  Star,
  Trash2,
  Undo2,
  Upload,
  UserCheck,
} from 'lucide-react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../contexts/AuthContext'
import { Modal } from '../components/Modal'
import { DEFAULT_PAGE_SIZE, PaginationBar, usePagination } from '../components/PaginationBar'
import { compareVi, scoreVietnameseMatch } from '../lib/format'
import {
  invalidateDoctorSignaturesCache,
  processUploadedSignatureImage,
  trimCanvasToDataUrl,
} from '../lib/signatureUtils'
import type { DoctorSignature, Profile } from '../types/database'

interface SignaturesPageProps {
  onNotify: (message: string, type?: 'success' | 'error') => void
}

interface StrokePoint {
  x: number
  y: number
}

interface CanvasStroke {
  color: string
  width: number
  points: StrokePoint[]
}

const INK_COLORS = [
  { label: 'Xanh bút bi', value: '#1d4ed8' },
  { label: 'Xanh đậm', value: '#0f3d7a' },
  { label: 'Đen', value: '#111827' },
] as const

const PEN_WIDTHS = [
  { label: 'Mảnh', value: 2 },
  { label: 'Vừa', value: 2.8 },
  { label: 'Đậm', value: 3.8 },
] as const

const TITLE_PRESETS = [
  'Bác sĩ Y học cổ truyền',
  'Y sĩ',
  'Giám đốc',
  'Trưởng khoa',
  'Kế toán viện phí',
] as const

const CANVAS_WIDTH = 560
const CANVAS_HEIGHT = 200

export function SignaturesPage({ onNotify }: SignaturesPageProps) {
  const { user, profile, isManager } = useAuth()
  const [signatures, setSignatures] = useState<DoctorSignature[]>([])
  const [staffList, setStaffList] = useState<Profile[]>([])
  const [loading, setLoading] = useState(true)
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'inactive'>('all')

  // Modal state
  const [modalOpen, setModalOpen] = useState(false)
  const [editing, setEditing] = useState<DoctorSignature | null>(null)
  const [saving, setSaving] = useState(false)
  const [inputMode, setInputMode] = useState<'draw' | 'upload'>('draw')

  // Form fields
  const [selectedProfileId, setSelectedProfileId] = useState('')
  const [doctorName, setDoctorName] = useState('')
  const [title, setTitle] = useState('Bác sĩ Y học cổ truyền')
  const [notes, setNotes] = useState('')
  const [isDefault, setIsDefault] = useState(false)
  const [isActive, setIsActive] = useState(true)

  // Signature image state
  const [existingDataUrl, setExistingDataUrl] = useState<string>('')
  const [uploadedRawDataUrl, setUploadedRawDataUrl] = useState<string>('')
  const [uploadedProcessedUrl, setUploadedProcessedUrl] = useState<string>('')
  const [removeWhiteBg, setRemoveWhiteBg] = useState(true)
  const [whiteThreshold, setWhiteThreshold] = useState(225)
  const [processingUpload, setProcessingUpload] = useState(false)
  const [drawnPreviewUrl, setDrawnPreviewUrl] = useState<string>('')

  // Canvas drawing state
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const fileInputRef = useRef<HTMLInputElement | null>(null)
  const strokesRef = useRef<CanvasStroke[]>([])
  const currentStrokeRef = useRef<CanvasStroke | null>(null)
  const isDrawingRef = useRef(false)
  const [strokeCount, setStrokeCount] = useState(0)
  const [inkColor, setInkColor] = useState<string>(INK_COLORS[0].value)
  const [penWidth, setPenWidth] = useState<number>(PEN_WIDTHS[1].value)

  const loadData = useCallback(async () => {
    setLoading(true)
    const [sigRes, staffRes] = await Promise.all([
      supabase
        .from('doctor_signatures')
        .select('*')
        .order('is_default', { ascending: false })
        .order('doctor_name', { ascending: true }),
      supabase.from('profiles').select('*'),
    ])

    if (sigRes.error) {
      onNotify('Không thể tải danh sách chữ ký mẫu.', 'error')
    } else {
      const list = [...(sigRes.data ?? [])].sort((a, b) => {
        if (a.is_default !== b.is_default) return a.is_default ? -1 : 1
        return compareVi(a.doctor_name, b.doctor_name)
      })
      setSignatures(list)
    }

    if (!staffRes.error && staffRes.data) {
      setStaffList([...staffRes.data].sort((a, b) => compareVi(a.full_name, b.full_name)))
    }
    setLoading(false)
  }, [onNotify])

  useEffect(() => {
    void loadData()
  }, [loadData])

  const staffById = useMemo(() => {
    const map = new Map<string, Profile>()
    for (const s of staffList) map.set(s.id, s)
    return map
  }, [staffList])

  const canModifySignature = useCallback(
    (sig: DoctorSignature) => isManager || (Boolean(user) && sig.profile_id === user?.id),
    [isManager, user]
  )

  const filtered = useMemo(() => {
    const q = search.trim()
    return signatures.filter((sig) => {
      if (statusFilter === 'active' && !sig.is_active) return false
      if (statusFilter === 'inactive' && sig.is_active) return false
      if (!q) return true
      return (
        scoreVietnameseMatch(
          `${sig.doctor_name} ${sig.title ?? ''} ${sig.notes ?? ''}`,
          q
        ) > 0
      )
    })
  }, [signatures, search, statusFilter])

  const {
    page,
    setPage,
    totalPages,
    pageItems,
  } = usePagination(filtered, DEFAULT_PAGE_SIZE, `${search}|${statusFilter}`)

  const redrawCanvas = useCallback(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return

    ctx.clearRect(0, 0, canvas.width, canvas.height)
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'

    const allStrokes = currentStrokeRef.current
      ? [...strokesRef.current, currentStrokeRef.current]
      : strokesRef.current

    for (const stroke of allStrokes) {
      if (stroke.points.length === 0) continue
      ctx.strokeStyle = stroke.color
      ctx.fillStyle = stroke.color
      ctx.lineWidth = stroke.width

      if (stroke.points.length === 1) {
        ctx.beginPath()
        ctx.arc(stroke.points[0].x, stroke.points[0].y, stroke.width / 2, 0, Math.PI * 2)
        ctx.fill()
        continue
      }

      ctx.beginPath()
      ctx.moveTo(stroke.points[0].x, stroke.points[0].y)
      for (let i = 1; i < stroke.points.length - 1; i++) {
        const midX = (stroke.points[i].x + stroke.points[i + 1].x) / 2
        const midY = (stroke.points[i].y + stroke.points[i + 1].y) / 2
        ctx.quadraticCurveTo(stroke.points[i].x, stroke.points[i].y, midX, midY)
      }
      const last = stroke.points[stroke.points.length - 1]
      ctx.lineTo(last.x, last.y)
      ctx.stroke()
    }
  }, [])

  const updateDrawnPreview = useCallback(() => {
    const canvas = canvasRef.current
    if (!canvas || strokesRef.current.length === 0) {
      setDrawnPreviewUrl('')
      return
    }
    const url = trimCanvasToDataUrl(canvas, 600, 240, 10)
    setDrawnPreviewUrl(url ?? '')
  }, [])

  useEffect(() => {
    if (modalOpen && inputMode === 'draw') {
      // Wait for canvas mount then redraw existing strokes
      const id = window.requestAnimationFrame(() => redrawCanvas())
      return () => window.cancelAnimationFrame(id)
    }
  }, [modalOpen, inputMode, redrawCanvas])

  // Re-process uploaded image whenever threshold or white-bg toggle changes
  useEffect(() => {
    if (!uploadedRawDataUrl) return
    let active = true
    setProcessingUpload(true)
    void processUploadedSignatureImage(uploadedRawDataUrl, {
      removeWhiteBg,
      whiteThreshold,
    })
      .then((processed) => {
        if (active) setUploadedProcessedUrl(processed)
      })
      .catch(() => {
        if (active) setUploadedProcessedUrl('')
      })
      .finally(() => {
        if (active) setProcessingUpload(false)
      })
    return () => {
      active = false
    }
  }, [uploadedRawDataUrl, removeWhiteBg, whiteThreshold])

  const getCanvasPoint = (e: ReactPointerEvent<HTMLCanvasElement>): StrokePoint => {
    const canvas = canvasRef.current!
    const rect = canvas.getBoundingClientRect()
    const scaleX = canvas.width / rect.width
    const scaleY = canvas.height / rect.height
    return {
      x: (e.clientX - rect.left) * scaleX,
      y: (e.clientY - rect.top) * scaleY,
    }
  }

  const handlePointerDown = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    e.preventDefault()
    const canvas = canvasRef.current
    if (!canvas) return
    canvas.setPointerCapture(e.pointerId)
    isDrawingRef.current = true
    const pt = getCanvasPoint(e)
    currentStrokeRef.current = {
      color: inkColor,
      width: penWidth,
      points: [pt],
    }
    redrawCanvas()
  }

  const handlePointerMove = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    if (!isDrawingRef.current || !currentStrokeRef.current) return
    e.preventDefault()
    const pt = getCanvasPoint(e)
    const pts = currentStrokeRef.current.points
    const prev = pts[pts.length - 1]
    if (!prev || Math.hypot(pt.x - prev.x, pt.y - prev.y) >= 1.2) {
      pts.push(pt)
      redrawCanvas()
    }
  }

  const finishStroke = () => {
    if (!isDrawingRef.current) return
    isDrawingRef.current = false
    if (currentStrokeRef.current && currentStrokeRef.current.points.length > 0) {
      strokesRef.current = [...strokesRef.current, currentStrokeRef.current]
      setStrokeCount(strokesRef.current.length)
    }
    currentStrokeRef.current = null
    redrawCanvas()
    updateDrawnPreview()
  }

  const handleUndoStroke = () => {
    if (strokesRef.current.length === 0) return
    strokesRef.current = strokesRef.current.slice(0, -1)
    setStrokeCount(strokesRef.current.length)
    redrawCanvas()
    updateDrawnPreview()
  }

  const handleClearCanvas = () => {
    strokesRef.current = []
    currentStrokeRef.current = null
    setStrokeCount(0)
    redrawCanvas()
    setDrawnPreviewUrl('')
  }

  const handleFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    if (!file.type.startsWith('image/')) {
      onNotify('Vui lòng chọn tệp ảnh hợp lệ (PNG, JPG, WebP).', 'error')
      return
    }
    if (file.size > 5 * 1024 * 1024) {
      onNotify('Ảnh chữ ký vượt quá 5MB. Vui lòng chọn ảnh nhỏ hơn.', 'error')
      return
    }
    const reader = new FileReader()
    reader.onload = () => {
      setUploadedRawDataUrl(String(reader.result || ''))
    }
    reader.onerror = () => {
      onNotify('Không thể đọc tệp ảnh vừa chọn.', 'error')
    }
    reader.readAsDataURL(file)
  }

  const resetModalDrawingState = () => {
    strokesRef.current = []
    currentStrokeRef.current = null
    setStrokeCount(0)
    setDrawnPreviewUrl('')
    setUploadedRawDataUrl('')
    setUploadedProcessedUrl('')
    setRemoveWhiteBg(true)
    setWhiteThreshold(225)
  }

  const openCreate = () => {
    resetModalDrawingState()
    setEditing(null)
    setExistingDataUrl('')
    setInputMode('draw')

    if (!isManager && profile) {
      setSelectedProfileId(profile.id)
      setDoctorName(profile.full_name || '')
      setTitle(profile.specialty || profile.role || 'Bác sĩ Y học cổ truyền')
    } else {
      // Pick first staff who doesn't have a signature yet if available
      const usedProfileIds = new Set(
        signatures.map((s) => s.profile_id).filter(Boolean) as string[]
      )
      const nextStaff = staffList.find((st) => !usedProfileIds.has(st.id))
      if (nextStaff) {
        setSelectedProfileId(nextStaff.id)
        setDoctorName(nextStaff.full_name)
        setTitle(nextStaff.specialty || nextStaff.role || 'Bác sĩ Y học cổ truyền')
      } else {
        setSelectedProfileId('')
        setDoctorName('')
        setTitle('Bác sĩ Y học cổ truyền')
      }
    }

    setNotes('')
    setIsDefault(signatures.length === 0 && isManager)
    setIsActive(true)
    setModalOpen(true)
  }

  const openEdit = (sig: DoctorSignature) => {
    if (!canModifySignature(sig)) {
      onNotify('Bạn chỉ có quyền chỉnh sửa chữ ký của chính mình.', 'error')
      return
    }
    resetModalDrawingState()
    setEditing(sig)
    setExistingDataUrl(sig.signature_data_url)
    setInputMode('draw')
    setSelectedProfileId(sig.profile_id ?? '')
    setDoctorName(sig.doctor_name)
    setTitle(sig.title ?? '')
    setNotes(sig.notes ?? '')
    setIsDefault(sig.is_default)
    setIsActive(sig.is_active)
    setModalOpen(true)
  }

  const handleSelectProfile = (profileId: string) => {
    setSelectedProfileId(profileId)
    if (!profileId) return
    const found = staffById.get(profileId)
    if (found) {
      setDoctorName(found.full_name)
      setTitle(found.specialty || found.role || 'Bác sĩ Y học cổ truyền')
    }
  }

  const effectivePreviewDataUrl = useMemo(() => {
    if (inputMode === 'draw') {
      return drawnPreviewUrl || existingDataUrl
    }
    return uploadedProcessedUrl || existingDataUrl
  }, [inputMode, drawnPreviewUrl, uploadedProcessedUrl, existingDataUrl])

  const handleSave = async (e: FormEvent) => {
    e.preventDefault()
    if (!user) return

    const cleanName = doctorName.trim()
    if (!cleanName) {
      onNotify('Vui lòng nhập họ và tên bác sĩ / người ký.', 'error')
      return
    }

    let finalSignatureUrl = ''
    if (inputMode === 'draw') {
      if (strokesRef.current.length > 0 && canvasRef.current) {
        finalSignatureUrl = trimCanvasToDataUrl(canvasRef.current, 600, 240, 10) || ''
      } else if (existingDataUrl) {
        finalSignatureUrl = existingDataUrl
      }
    } else {
      if (uploadedProcessedUrl) {
        finalSignatureUrl = uploadedProcessedUrl
      } else if (existingDataUrl && !uploadedRawDataUrl) {
        finalSignatureUrl = existingDataUrl
      }
    }

    if (!finalSignatureUrl) {
      onNotify(
        inputMode === 'draw'
          ? 'Vui lòng ký vào khung chữ ký trước khi lưu.'
          : 'Vui lòng tải ảnh chữ ký lên (hoặc giảm ngưỡng tách nền trắng nếu ảnh bị trắng hết).',
        'error'
      )
      return
    }

    setSaving(true)
    try {
      const effectiveProfileId = isManager
        ? selectedProfileId || null
        : user.id
      const effectiveIsDefault = isManager ? isDefault : editing?.is_default ?? false

      if (effectiveIsDefault) {
        // Clear previous default in this clinic before setting new one
        const clearQuery = supabase
          .from('doctor_signatures')
          .update({ is_default: false })
          .eq('is_default', true)
        if (editing) {
          await clearQuery.neq('id', editing.id)
        } else {
          await clearQuery
        }
      }

      const payload = {
        profile_id: effectiveProfileId,
        doctor_name: cleanName,
        title: title.trim() || null,
        signature_data_url: finalSignatureUrl,
        is_default: effectiveIsDefault,
        is_active: isActive,
        notes: notes.trim() || null,
      }

      if (editing) {
        const { error } = await supabase
          .from('doctor_signatures')
          .update(payload)
          .eq('id', editing.id)
        if (error) throw error
        onNotify(`Đã cập nhật chữ ký mẫu của ${cleanName}.`)
      } else {
        const { error } = await supabase
          .from('doctor_signatures')
          .insert({ ...payload, user_id: user.id })
        if (error) throw error
        onNotify(`Đã lưu chữ ký mẫu của ${cleanName}.`)
      }

      invalidateDoctorSignaturesCache()
      setModalOpen(false)
      await loadData()
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : 'Không thể lưu chữ ký mẫu.',
        'error'
      )
    } finally {
      setSaving(false)
    }
  }

  const handleSetDefault = async (sig: DoctorSignature) => {
    if (!isManager) {
      onNotify('Chỉ Quản lý mới có quyền đặt chữ ký mặc định.', 'error')
      return
    }
    try {
      const nextDefault = !sig.is_default
      if (nextDefault) {
        await supabase
          .from('doctor_signatures')
          .update({ is_default: false })
          .eq('is_default', true)
      }
      const { error } = await supabase
        .from('doctor_signatures')
        .update({ is_default: nextDefault, ...(nextDefault ? { is_active: true } : {}) })
        .eq('id', sig.id)
      if (error) throw error

      invalidateDoctorSignaturesCache()
      onNotify(
        nextDefault
          ? `Đã đặt chữ ký của ${sig.doctor_name} làm mặc định.`
          : `Đã bỏ trạng thái mặc định của ${sig.doctor_name}.`
      )
      await loadData()
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : 'Không thể cập nhật chữ ký mặc định.',
        'error'
      )
    }
  }

  const handleToggleActive = async (sig: DoctorSignature) => {
    if (!canModifySignature(sig)) {
      onNotify('Bạn không có quyền thay đổi chữ ký này.', 'error')
      return
    }
    try {
      const nextActive = !sig.is_active
      const { error } = await supabase
        .from('doctor_signatures')
        .update({
          is_active: nextActive,
          ...(!nextActive ? { is_default: false } : {}),
        })
        .eq('id', sig.id)
      if (error) throw error

      invalidateDoctorSignaturesCache()
      onNotify(
        nextActive
          ? `Đã bật hiển thị chữ ký ${sig.doctor_name} trên các bản in.`
          : `Đã tạm ẩn chữ ký ${sig.doctor_name} trên các bản in.`
      )
      await loadData()
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : 'Không thể cập nhật trạng thái chữ ký.',
        'error'
      )
    }
  }

  const handleDelete = async (sig: DoctorSignature) => {
    if (!canModifySignature(sig)) {
      onNotify('Bạn không có quyền xóa chữ ký này.', 'error')
      return
    }
    if (!window.confirm(`Xóa chữ ký mẫu của "${sig.doctor_name}"?`)) return
    try {
      const { error } = await supabase
        .from('doctor_signatures')
        .delete()
        .eq('id', sig.id)
      if (error) throw error

      invalidateDoctorSignaturesCache()
      onNotify(`Đã xóa chữ ký mẫu của ${sig.doctor_name}.`)
      await loadData()
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Không thể xóa chữ ký mẫu.', 'error')
    }
  }

  const activeCount = signatures.filter((s) => s.is_active).length

  return (
    <div className="space-y-5">
      {/* Intro Banner */}
      <div className="flex flex-col justify-between gap-4 rounded-2xl border border-emerald-200/80 bg-emerald-50/70 p-4 sm:flex-row sm:items-center">
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-700 text-white shadow-xs">
            <PenTool className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-sm font-bold text-emerald-950">
              Quản lý Chữ ký mẫu bác sĩ &amp; nhân sự
            </h2>
            <p className="mt-0.5 text-xs leading-relaxed text-emerald-900/80">
              Lưu chữ ký trực tiếp bằng chuột/bút cảm ứng hoặc tải ảnh chữ ký (tự động tách nền
              trắng). Hệ thống sẽ tự động chèn chữ ký tương ứng theo tên bác sĩ/người ký trên{' '}
              <strong>
                Phiếu chỉ định, Phiếu thanh toán, Bệnh án YHCT (MS: 19/BV-01), Bảng kê chi phí và
                Đơn thuốc quốc gia
              </strong>
              .
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={openCreate}
          className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl bg-emerald-700 px-4 py-2.5 text-sm font-semibold text-white shadow-xs transition hover:bg-emerald-800"
        >
          <Plus className="h-4 w-4" />
          Thêm chữ ký mẫu
        </button>
      </div>

      {/* Filters & Search */}
      <div className="flex flex-col gap-3 rounded-2xl bg-white p-4 shadow-xs ring-1 ring-stone-200/80 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative flex-1 sm:max-w-md">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-stone-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Tìm theo tên bác sĩ, chức danh, ghi chú..."
            className="w-full rounded-xl border border-stone-200 py-2 pl-9 pr-3 text-sm outline-none focus:border-emerald-600"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-xl bg-stone-100 p-1 text-xs font-medium">
            {(
              [
                { key: 'all', label: `Tất cả (${signatures.length})` },
                { key: 'active', label: `Đang dùng (${activeCount})` },
                { key: 'inactive', label: `Tạm ẩn (${signatures.length - activeCount})` },
              ] as const
            ).map((tab) => (
              <button
                key={tab.key}
                type="button"
                onClick={() => setStatusFilter(tab.key)}
                className={`rounded-lg px-3 py-1.5 transition ${
                  statusFilter === tab.key
                    ? 'bg-white font-semibold text-emerald-800 shadow-2xs'
                    : 'text-stone-600 hover:text-stone-900'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Signature Cards Grid */}
      {loading ? (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {[1, 2, 3].map((n) => (
            <div
              key={n}
              className="h-60 animate-pulse rounded-2xl bg-white p-5 ring-1 ring-stone-200/80"
            />
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-2xl bg-white px-6 py-14 text-center shadow-xs ring-1 ring-stone-200/80">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-700">
            <PenTool className="h-6 w-6" />
          </div>
          <p className="mt-3 text-sm font-semibold text-stone-900">
            {signatures.length === 0
              ? 'Chưa có chữ ký mẫu nào được lưu'
              : 'Không tìm thấy chữ ký phù hợp'}
          </p>
          <p className="mt-1 max-w-md text-xs text-stone-500">
            {signatures.length === 0
              ? 'Hãy thêm chữ ký của bác sĩ khám, giám đốc hoặc trưởng khoa để hệ thống tự động chèn vào các mẫu in.'
              : 'Thử thay đổi từ khóa tìm kiếm hoặc bộ lọc trạng thái.'}
          </p>
          {signatures.length === 0 && (
            <button
              type="button"
              onClick={openCreate}
              className="mt-4 inline-flex items-center gap-1.5 rounded-xl bg-emerald-700 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-800"
            >
              <Plus className="h-4 w-4" />
              Tạo chữ ký đầu tiên
            </button>
          )}
        </div>
      ) : (
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
            {pageItems.map((sig) => {
            const linkedProfile = sig.profile_id ? staffById.get(sig.profile_id) : null
            const editable = canModifySignature(sig)

            return (
              <div
                key={sig.id}
                className={`flex flex-col justify-between rounded-2xl bg-white p-4 shadow-xs ring-1 transition ${
                  sig.is_active
                    ? 'ring-stone-200/80 hover:ring-emerald-300'
                    : 'opacity-70 ring-stone-200/60'
                }`}
              >
                <div>
                  {/* Card Header */}
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <h3 className="truncate text-sm font-bold text-stone-900">
                          {sig.doctor_name}
                        </h3>
                        {sig.is_default && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-[10px] font-semibold text-amber-800 ring-1 ring-amber-200">
                            <Star className="h-2.5 w-2.5 fill-amber-500 text-amber-500" />
                            Mặc định
                          </span>
                        )}
                        {!sig.is_active && (
                          <span className="rounded-full bg-stone-100 px-2 py-0.5 text-[10px] font-semibold text-stone-500">
                            Tạm ẩn
                          </span>
                        )}
                      </div>
                      <p className="mt-0.5 text-xs text-stone-500">
                        {sig.title || 'Bác sĩ Y học cổ truyền'}
                      </p>
                      {linkedProfile && (
                        <p className="mt-1 inline-flex items-center gap-1 text-[11px] font-medium text-emerald-700">
                          <UserCheck className="h-3 w-3" />
                          Liên kết tài khoản: {linkedProfile.email || linkedProfile.full_name}
                        </p>
                      )}
                    </div>
                  </div>

                  {/* Realistic Paper Preview */}
                  <div
                    className="mt-3 flex flex-col items-center justify-center rounded-xl border border-dashed border-stone-300 bg-[#FFFEFA] px-4 py-3 text-center"
                    style={{ fontFamily: "'Times New Roman', Times, serif" }}
                  >
                    <p className="text-[11px] font-bold text-stone-700">
                      {sig.title || 'Bác sĩ điều trị'}
                    </p>
                    <p className="text-[10px] italic text-stone-500">(Ký, ghi rõ họ tên)</p>
                    <div className="my-1.5 flex h-16 w-full items-center justify-center">
                      <img
                        src={sig.signature_data_url}
                        alt={`Chữ ký ${sig.doctor_name}`}
                        className="max-h-15 max-w-[180px] object-contain mix-blend-multiply"
                      />
                    </div>
                    <p className="text-xs font-bold text-stone-900">{sig.doctor_name}</p>
                  </div>

                  {sig.notes && (
                    <p className="mt-2 line-clamp-2 text-xs text-stone-500">
                      Ghi chú: {sig.notes}
                    </p>
                  )}
                </div>

                {/* Card Actions */}
                <div className="mt-3 flex items-center justify-between gap-2 border-t border-stone-100 pt-3">
                  <div className="flex items-center gap-1">
                    {isManager && (
                      <button
                        type="button"
                        onClick={() => void handleSetDefault(sig)}
                        title={sig.is_default ? 'Bỏ mặc định' : 'Đặt làm chữ ký mặc định'}
                        className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-medium transition ${
                          sig.is_default
                            ? 'bg-amber-50 text-amber-800 hover:bg-amber-100'
                            : 'text-stone-600 hover:bg-stone-100'
                        }`}
                      >
                        <Star
                          className={`h-3.5 w-3.5 ${
                            sig.is_default ? 'fill-amber-500 text-amber-500' : ''
                          }`}
                        />
                        {sig.is_default ? 'Mặc định' : 'Đặt mặc định'}
                      </button>
                    )}
                  </div>

                  {editable && (
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => void handleToggleActive(sig)}
                        title={sig.is_active ? 'Tạm ẩn trên bản in' : 'Bật lại trên bản in'}
                        className="rounded-lg p-1.5 text-stone-500 hover:bg-stone-100 hover:text-stone-800"
                      >
                        {sig.is_active ? (
                          <Eye className="h-4 w-4 text-emerald-700" />
                        ) : (
                          <EyeOff className="h-4 w-4 text-stone-400" />
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => openEdit(sig)}
                        title="Chỉnh sửa chữ ký"
                        className="rounded-lg p-1.5 text-stone-500 hover:bg-emerald-50 hover:text-emerald-700"
                      >
                        <Edit2 className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDelete(sig)}
                        title="Xóa chữ ký"
                        className="rounded-lg p-1.5 text-stone-500 hover:bg-rose-50 hover:text-rose-600"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  )}
                </div>
              </div>
            )
          })}
          </div>
          <div className="overflow-hidden rounded-2xl bg-white shadow-xs ring-1 ring-stone-200/80">
            <PaginationBar
              page={page}
              totalPages={totalPages}
              totalItems={filtered.length}
              pageSize={DEFAULT_PAGE_SIZE}
              onPageChange={setPage}
              itemLabel="chữ ký"
              className="border-t-0"
            />
          </div>
        </div>
      )}

      {/* Add / Edit Signature Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? `Chỉnh sửa chữ ký: ${editing.doctor_name}` : 'Thêm chữ ký mẫu mới'}
        maxWidthClass="max-w-2xl"
      >
        <form onSubmit={handleSave} className="space-y-4">
          {/* Staff Selector */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-stone-700">
                Liên kết tài khoản nhân sự
              </label>
              <select
                disabled={!isManager}
                value={selectedProfileId}
                onChange={(e) => handleSelectProfile(e.target.value)}
                className="w-full rounded-xl border border-stone-200 bg-white px-3 py-2 text-sm outline-none focus:border-emerald-600 disabled:bg-stone-50 disabled:text-stone-600"
              >
                <option value="">-- Nhập tên khác (Giám đốc / Trưởng khoa...) --</option>
                {staffList.map((st) => (
                  <option key={st.id} value={st.id}>
                    {st.full_name} ({st.role})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-stone-700">
                Họ và tên bác sĩ / người ký <span className="text-rose-500">*</span>
              </label>
              <input
                type="text"
                required
                value={doctorName}
                onChange={(e) => setDoctorName(e.target.value)}
                placeholder="VD: Nguyễn Hoài Đan Phượng"
                className="w-full rounded-xl border border-stone-200 px-3 py-2 text-sm outline-none focus:border-emerald-600"
              />
            </div>
          </div>

          {/* Title + Presets */}
          <div>
            <label className="mb-1 block text-xs font-semibold text-stone-700">
              Chức danh
            </label>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="VD: Bác sĩ Y học cổ truyền, Giám đốc, Trưởng khoa..."
              className="w-full rounded-xl border border-stone-200 px-3 py-2 text-sm outline-none focus:border-emerald-600"
            />
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {TITLE_PRESETS.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setTitle(preset)}
                  className={`rounded-full px-2.5 py-0.5 text-[11px] font-medium transition ${
                    title === preset
                      ? 'bg-emerald-700 text-white'
                      : 'bg-stone-100 text-stone-600 hover:bg-emerald-50 hover:text-emerald-800'
                  }`}
                >
                  {preset}
                </button>
              ))}
            </div>
          </div>

          {/* Signature Capture Tabs */}
          <div className="rounded-2xl border border-stone-200 bg-stone-50/70 p-3.5">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div className="inline-flex rounded-xl bg-stone-200/70 p-1 text-xs font-semibold">
                <button
                  type="button"
                  onClick={() => setInputMode('draw')}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 transition ${
                    inputMode === 'draw'
                      ? 'bg-white text-emerald-800 shadow-2xs'
                      : 'text-stone-600 hover:text-stone-900'
                  }`}
                >
                  <PenTool className="h-3.5 w-3.5" />
                  Ký trực tiếp
                </button>
                <button
                  type="button"
                  onClick={() => setInputMode('upload')}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 transition ${
                    inputMode === 'upload'
                      ? 'bg-white text-emerald-800 shadow-2xs'
                      : 'text-stone-600 hover:text-stone-900'
                  }`}
                >
                  <Upload className="h-3.5 w-3.5" />
                  Tải ảnh chữ ký
                </button>
              </div>

              {inputMode === 'draw' && (
                <div className="flex flex-wrap items-center gap-2">
                  {/* Ink color dots */}
                  <div className="flex items-center gap-1 rounded-lg bg-white px-2 py-1 ring-1 ring-stone-200">
                    {INK_COLORS.map((c) => (
                      <button
                        key={c.value}
                        type="button"
                        onClick={() => setInkColor(c.value)}
                        title={c.label}
                        className={`flex h-5 w-5 items-center justify-center rounded-full transition ${
                          inkColor === c.value ? 'ring-2 ring-emerald-600 ring-offset-1' : ''
                        }`}
                        style={{ backgroundColor: c.value }}
                      >
                        {inkColor === c.value && <Check className="h-3 w-3 text-white" />}
                      </button>
                    ))}
                  </div>

                  {/* Stroke thickness */}
                  <div className="flex items-center gap-1 rounded-lg bg-white px-1.5 py-1 ring-1 ring-stone-200">
                    {PEN_WIDTHS.map((pw) => (
                      <button
                        key={pw.value}
                        type="button"
                        onClick={() => setPenWidth(pw.value)}
                        className={`rounded-md px-2 py-0.5 text-[11px] font-medium ${
                          penWidth === pw.value
                            ? 'bg-emerald-700 text-white'
                            : 'text-stone-600 hover:bg-stone-100'
                        }`}
                      >
                        {pw.label}
                      </button>
                    ))}
                  </div>

                  <button
                    type="button"
                    onClick={handleUndoStroke}
                    disabled={strokeCount === 0}
                    title="Hoàn tác nét vừa vẽ"
                    className="inline-flex items-center gap-1 rounded-lg border border-stone-200 bg-white px-2 py-1 text-xs font-medium text-stone-700 hover:bg-stone-50 disabled:opacity-40"
                  >
                    <Undo2 className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={handleClearCanvas}
                    disabled={strokeCount === 0}
                    title="Xóa vẽ lại"
                    className="inline-flex items-center gap-1 rounded-lg border border-stone-200 bg-white px-2 py-1 text-xs font-medium text-rose-700 hover:bg-rose-50 disabled:opacity-40"
                  >
                    <Eraser className="h-3.5 w-3.5" />
                    Xóa
                  </button>
                </div>
              )}
            </div>

            {inputMode === 'draw' ? (
              <div>
                <div className="relative overflow-hidden rounded-xl border-2 border-dashed border-stone-300 bg-white">
                  <canvas
                    ref={canvasRef}
                    width={CANVAS_WIDTH}
                    height={CANVAS_HEIGHT}
                    onPointerDown={handlePointerDown}
                    onPointerMove={handlePointerMove}
                    onPointerUp={finishStroke}
                    onPointerCancel={finishStroke}
                    className="h-44 w-full cursor-crosshair touch-none"
                  />
                  {strokeCount === 0 && (
                    <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-stone-400">
                      <PenTool className="h-5 w-5 opacity-50" />
                      <p className="mt-1 text-xs">
                        {editing
                          ? 'Ký mới tại đây để thay chữ ký cũ (để trống nếu giữ nguyên chữ ký hiện tại)'
                          : 'Kéo chuột hoặc dùng bút cảm ứng để ký tại đây'}
                      </p>
                    </div>
                  )}
                </div>
              </div>
            ) : (
              <div className="space-y-3">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  onChange={handleFileChange}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="flex w-full flex-col items-center justify-center rounded-xl border-2 border-dashed border-stone-300 bg-white px-4 py-6 text-center transition hover:border-emerald-500 hover:bg-emerald-50/30"
                >
                  <ImagePlus className="h-6 w-6 text-emerald-700" />
                  <p className="mt-1.5 text-xs font-semibold text-stone-800">
                    Nhấn để chọn ảnh chữ ký (PNG, JPG, WebP)
                  </p>
                  <p className="mt-0.5 text-[11px] text-stone-500">
                    Có thể chụp chữ ký trên giấy trắng — hệ thống sẽ tự động tách nền và cắt gọn
                  </p>
                </button>

                {uploadedRawDataUrl && (
                  <div className="rounded-xl border border-stone-200 bg-white p-3 space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-stone-700">
                        <input
                          type="checkbox"
                          checked={removeWhiteBg}
                          onChange={(e) => setRemoveWhiteBg(e.target.checked)}
                          className="h-4 w-4 rounded border-stone-300 text-emerald-700 focus:ring-emerald-600"
                        />
                        <Sparkles className="h-3.5 w-3.5 text-emerald-600" />
                        Tự động tách nền giấy trắng (trong suốt)
                      </label>
                      {processingUpload && (
                        <span className="text-[11px] text-stone-400">Đang xử lý ảnh...</span>
                      )}
                    </div>

                    {removeWhiteBg && (
                      <div className="flex items-center gap-3">
                        <span className="shrink-0 text-[11px] text-stone-500">
                          Độ nhạy tách nền ({whiteThreshold}):
                        </span>
                        <input
                          type="range"
                          min={160}
                          max={250}
                          value={whiteThreshold}
                          onChange={(e) => setWhiteThreshold(Number(e.target.value))}
                          className="flex-1 accent-emerald-700"
                        />
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* Live Print Form Preview */}
            {effectivePreviewDataUrl && (
              <div className="mt-3 rounded-xl border border-stone-200 bg-white p-3">
                <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-stone-400">
                  Xem trước khi hiển thị trên bản in
                </p>
                <div
                  className="mx-auto flex max-w-xs flex-col items-center rounded-lg border border-stone-100 bg-[#FFFEFA] px-4 py-2.5 text-center"
                  style={{ fontFamily: "'Times New Roman', Times, serif" }}
                >
                  <p className="text-[11.5px] font-bold text-black">
                    {title.trim() || 'Bác sĩ điều trị'}
                  </p>
                  <p className="text-[10.5px] italic text-black">(Ký, ghi rõ họ tên)</p>
                  <div className="my-1 flex h-15 items-center justify-center">
                    <img
                      src={effectivePreviewDataUrl}
                      alt="Xem trước chữ ký"
                      className="max-h-14 max-w-[170px] object-contain mix-blend-multiply"
                    />
                  </div>
                  <p className="text-[12px] font-bold text-black">
                    {doctorName.trim() || 'Họ và tên bác sĩ'}
                  </p>
                </div>
              </div>
            )}
          </div>

          {/* Options & Notes */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-stone-700">
                Ghi chú (tùy chọn)
              </label>
              <input
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="VD: Chữ ký hành chính, chữ ký phiếu khám..."
                className="w-full rounded-xl border border-stone-200 px-3 py-2 text-sm outline-none focus:border-emerald-600"
              />
            </div>

            <div className="flex flex-col justify-center gap-2 pt-1">
              <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-stone-700">
                <input
                  type="checkbox"
                  checked={isActive}
                  onChange={(e) => setIsActive(e.target.checked)}
                  className="h-4 w-4 rounded border-stone-300 text-emerald-700 focus:ring-emerald-600"
                />
                Sử dụng chữ ký này trên các bản in
              </label>
              {isManager && (
                <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-stone-700">
                  <input
                    type="checkbox"
                    checked={isDefault}
                    onChange={(e) => setIsDefault(e.target.checked)}
                    className="h-4 w-4 rounded border-stone-300 text-amber-600 focus:ring-amber-500"
                  />
                  Đặt làm chữ ký mặc định (khi phiếu trống tên BS)
                </label>
              )}
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 border-t border-stone-100 pt-3">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="rounded-xl border border-stone-200 px-4 py-2 text-sm font-medium text-stone-700 hover:bg-stone-50"
            >
              Hủy
            </button>
            <button
              type="submit"
              disabled={saving || processingUpload}
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-700 px-5 py-2 text-sm font-semibold text-white hover:bg-emerald-800 disabled:opacity-60"
            >
              <PenTool className="h-4 w-4" />
              {saving ? 'Đang lưu...' : editing ? 'Lưu thay đổi' : 'Lưu chữ ký'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  )
}
