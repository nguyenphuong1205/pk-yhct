import { useEffect, useState } from 'react'
import { supabase } from './supabase'
import { normalizeVietnameseText } from './format'
import type { DoctorSignature } from '../types/database'

const SIGNATURES_UPDATED_EVENT = 'yhct:doctor-signatures-updated'

interface SignatureCache {
  clinicId: number | null
  items: DoctorSignature[]
  loaded: boolean
}

let cache: SignatureCache = {
  clinicId: null,
  items: [],
  loaded: false,
}

let inFlightPromise: Promise<DoctorSignature[]> | null = null

export function invalidateDoctorSignaturesCache(): void {
  cache = { clinicId: null, items: [], loaded: false }
  inFlightPromise = null
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(SIGNATURES_UPDATED_EVENT))
  }
}

export async function fetchClinicDoctorSignatures(
  clinicId?: number | null,
  force = false
): Promise<DoctorSignature[]> {
  const keyClinicId = clinicId ?? null
  if (!force && cache.loaded && cache.clinicId === keyClinicId) {
    return cache.items
  }

  if (!force && inFlightPromise) {
    return inFlightPromise
  }

  inFlightPromise = (async () => {
    const { data, error } = await supabase
      .from('doctor_signatures')
      .select('*')
      .eq('is_active', true)
      .order('is_default', { ascending: false })
      .order('doctor_name', { ascending: true })

    inFlightPromise = null

    if (error) {
      return cache.items
    }

    const items = (data ?? []) as DoctorSignature[]
    cache = {
      clinicId: keyClinicId,
      items,
      loaded: true,
    }
    return items
  })()

  return inFlightPromise
}

export function useDoctorSignatures(clinicId?: number | null): DoctorSignature[] {
  const [signatures, setSignatures] = useState<DoctorSignature[]>(() =>
    cache.loaded && cache.clinicId === (clinicId ?? null) ? cache.items : []
  )

  useEffect(() => {
    let active = true

    const load = (force = false) => {
      void fetchClinicDoctorSignatures(clinicId, force).then((items) => {
        if (active) setSignatures(items)
      })
    }

    load(false)

    const onUpdated = () => load(true)
    window.addEventListener(SIGNATURES_UPDATED_EVENT, onUpdated)

    return () => {
      active = false
      window.removeEventListener(SIGNATURES_UPDATED_EVENT, onUpdated)
    }
  }, [clinicId])

  return signatures
}

/**
 * Strip common Vietnamese medical titles so "BS. Nguyễn Hoài Đan Phượng"
 * matches "Nguyễn Hoài Đan Phượng" cleanly.
 */
export function normalizeSignerName(name: string | null | undefined): string {
  if (!name) return ''
  let normalized = normalizeVietnameseText(name)
  normalized = normalized.replace(
    /^(pgs\.?\s*ts\.?|gs\.?\s*ts\.?|ts\.?\s*bs\.?|ths\.?\s*bs\.?|bs\.?\s*ckii\.?|bs\.?\s*cki\.?|bs\.?\s*ck2\.?|bs\.?\s*ck1\.?|bs\.?|bac si|ys\.?|y si|luong y|duoc si|ds\.?)\s+/g,
    ''
  )
  return normalized.trim()
}

export interface SignatureMatchOptions {
  /** Printed or recorded signer name */
  name?: string | null
  /** Optional staff profile UUID */
  profileId?: string | null
  /** Optional title keyword to match when no name is provided (e.g. "ke toan") */
  titleKeyword?: string
  /**
   * When true and no specific `name` is provided (blank), falls back to the
   * clinic's default signature (`is_default = true`).
   * Never overrides an explicitly specified non-matching name.
   */
  allowDefaultWhenBlank?: boolean
}

export function findMatchingSignature(
  signatures: DoctorSignature[],
  options: SignatureMatchOptions
): DoctorSignature | null {
  if (!signatures || signatures.length === 0) return null

  const activeList = signatures.filter((s) => s.is_active && s.signature_data_url)
  if (activeList.length === 0) return null

  const normTargetName = normalizeSignerName(options.name)

  // 1. Exact normalized name match (highest priority so custom typed names always win)
  if (normTargetName) {
    const byName = activeList.find(
      (s) => normalizeSignerName(s.doctor_name) === normTargetName
    )
    if (byName) return byName
  }

  // 2. Match by profile_id (only if no conflicting custom name was typed)
  if (options.profileId) {
    const byProfile = activeList.find((s) => s.profile_id === options.profileId)
    if (
      byProfile &&
      (!normTargetName || normalizeSignerName(byProfile.doctor_name) === normTargetName)
    ) {
      return byProfile
    }
  }

  // 3. Optional title keyword match (only when no specific name was provided)
  if (!normTargetName && options.titleKeyword) {
    const normKeyword = normalizeVietnameseText(options.titleKeyword)
    const byTitle = activeList.find((s) =>
      normalizeVietnameseText(s.title || '').includes(normKeyword)
    )
    if (byTitle) return byTitle
  }

  // 4. Default clinic signature fallback only when name is blank
  if (!normTargetName && options.allowDefaultWhenBlank) {
    return activeList.find((s) => s.is_default) ?? null
  }

  return null
}

/**
 * Trim transparent padding around a canvas and export as a compact PNG data URL.
 */
export function trimCanvasToDataUrl(
  sourceCanvas: HTMLCanvasElement,
  maxWidth = 600,
  maxHeight = 240,
  padding = 10
): string | null {
  const ctx = sourceCanvas.getContext('2d')
  if (!ctx) return null

  const { width, height } = sourceCanvas
  if (width === 0 || height === 0) return null

  const imageData = ctx.getImageData(0, 0, width, height)
  const { data } = imageData

  let minX = width
  let minY = height
  let maxX = -1
  let maxY = -1

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const alpha = data[(y * width + x) * 4 + 3]
      if (alpha > 8) {
        if (x < minX) minX = x
        if (x > maxX) maxX = x
        if (y < minY) minY = y
        if (y > maxY) maxY = y
      }
    }
  }

  if (maxX < minX || maxY < minY) {
    return null // Empty canvas
  }

  const cropX = Math.max(0, minX - padding)
  const cropY = Math.max(0, minY - padding)
  const cropW = Math.min(width - cropX, maxX - minX + 1 + padding * 2)
  const cropH = Math.min(height - cropY, maxY - minY + 1 + padding * 2)

  const scale = Math.min(1, maxWidth / cropW, maxHeight / cropH)
  const outW = Math.max(1, Math.round(cropW * scale))
  const outH = Math.max(1, Math.round(cropH * scale))

  const outCanvas = document.createElement('canvas')
  outCanvas.width = outW
  outCanvas.height = outH
  const outCtx = outCanvas.getContext('2d')
  if (!outCtx) return null

  outCtx.imageSmoothingEnabled = true
  outCtx.imageSmoothingQuality = 'high'
  outCtx.drawImage(sourceCanvas, cropX, cropY, cropW, cropH, 0, 0, outW, outH)

  return outCanvas.toDataURL('image/png')
}

/**
 * Process an uploaded image (PNG/JPG/WebP) into a clean, auto-cropped PNG Data URL.
 * Optionally removes light/white paper background using a soft luminance threshold.
 */
export async function processUploadedSignatureImage(
  fileOrDataUrl: File | string,
  options: { removeWhiteBg?: boolean; whiteThreshold?: number } = {}
): Promise<string> {
  const { removeWhiteBg = true, whiteThreshold = 230 } = options

  const dataUrl =
    typeof fileOrDataUrl === 'string'
      ? fileOrDataUrl
      : await new Promise<string>((resolve, reject) => {
          const reader = new FileReader()
          reader.onload = () => resolve(String(reader.result || ''))
          reader.onerror = () => reject(new Error('Không thể đọc tệp ảnh chữ ký.'))
          reader.readAsDataURL(fileOrDataUrl)
        })

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image()
    el.onload = () => resolve(el)
    el.onerror = () => reject(new Error('Tệp ảnh không hợp lệ hoặc không thể giải mã.'))
    el.src = dataUrl
  })

  // Downscale large photos first to keep pixel processing fast
  const maxRaw = 1200
  const rawScale = Math.min(1, maxRaw / Math.max(img.width, img.height))
  const w = Math.max(1, Math.round(img.width * rawScale))
  const h = Math.max(1, Math.round(img.height * rawScale))

  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Trình duyệt không hỗ trợ xử lý ảnh Canvas.')

  ctx.drawImage(img, 0, 0, w, h)

  if (removeWhiteBg) {
    const imgData = ctx.getImageData(0, 0, w, h)
    const d = imgData.data
    const softBand = 25 // Smooth anti-aliased edge transition

    for (let i = 0; i < d.length; i += 4) {
      const a = d[i + 3]
      if (a === 0) continue
      const r = d[i]
      const g = d[i + 1]
      const b = d[i + 2]
      const lum = 0.299 * r + 0.587 * g + 0.114 * b

      if (lum >= whiteThreshold) {
        d[i + 3] = 0
      } else if (lum >= whiteThreshold - softBand) {
        const ratio = (whiteThreshold - lum) / softBand
        d[i + 3] = Math.round(a * ratio)
      }
    }
    ctx.putImageData(imgData, 0, 0)
  }

  const trimmed = trimCanvasToDataUrl(canvas, 600, 240, 10)
  if (!trimmed) {
    throw new Error('Không tìm thấy nét chữ ký trong ảnh (hãy giảm ngưỡng tách nền trắng).')
  }
  return trimmed
}
