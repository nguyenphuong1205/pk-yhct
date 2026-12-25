export function compareVi(a: string | null | undefined, b: string | null | undefined): number {
  return (a ?? '').localeCompare(b ?? '', 'vi', { sensitivity: 'base', numeric: true })
}

export function normalizeVietnameseText(str: string | null | undefined): string {
  return (str ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'd')
    .toLowerCase()
    .trim()
}

export function scoreVietnameseMatch(haystack: string, query: string): number {
  const normQuery = normalizeVietnameseText(query)
  if (!normQuery) return 1
  const normHaystack = normalizeVietnameseText(haystack)
  if (normHaystack.includes(normQuery)) return 2
  const tokens = normQuery.split(/\s+/).filter(Boolean)
  if (tokens.length === 0) return 1
  for (let i = 0; i < tokens.length; i++) {
    if (!normHaystack.includes(tokens[i])) return 0
  }
  return 1
}

export function formatCurrency(amount: number): string {
  return new Intl.NumberFormat('vi-VN', {
    style: 'currency',
    currency: 'VND',
    maximumFractionDigits: 0,
  }).format(amount || 0)
}

export function formatDate(dateString: string | null | undefined): string {
  if (!dateString) return '—'
  const date = new Date(dateString)
  if (Number.isNaN(date.getTime())) return '—'
  return new Intl.DateTimeFormat('vi-VN', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(date)
}

export function formatDateTime(dateString: string | null | undefined): string {
  if (!dateString) return '—'
  const date = new Date(dateString)
  if (Number.isNaN(date.getTime())) return '—'
  return new Intl.DateTimeFormat('vi-VN', {
    hour: '2-digit',
    minute: '2-digit',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(date)
}

export function toDateTimeLocalValue(dateString?: string | null): string {
  const date = dateString ? new Date(dateString) : new Date()
  if (Number.isNaN(date.getTime())) return ''
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(
    date.getHours()
  )}:${pad(date.getMinutes())}`
}

export function calculateAge(dob: string | null | undefined): string {
  if (!dob) return '—'
  const birth = new Date(dob)
  if (Number.isNaN(birth.getTime())) return '—'
  const today = new Date()
  let age = today.getFullYear() - birth.getFullYear()
  const monthDiff = today.getMonth() - birth.getMonth()
  if (monthDiff < 0 || (monthDiff === 0 && today.getDate() < birth.getDate())) {
    age--
  }
  return `${age} tuổi`
}

export function translateAuthError(message: string): string {
  const lower = message.toLowerCase()
  if (lower.includes('invalid login credentials')) {
    return 'Email hoặc mật khẩu không chính xác. Vui lòng kiểm tra lại.'
  }
  if (lower.includes('email not confirmed')) {
    return 'Tài khoản chưa được xác thực email. Vui lòng kiểm tra hộp thư của bạn.'
  }
  if (lower.includes('user already registered') || lower.includes('already been registered')) {
    return 'Email này đã được đăng ký. Hãy chuyển sang tab Đăng nhập.'
  }
  if (lower.includes('password should be at least')) {
    return 'Mật khẩu phải có ít nhất 8 ký tự.'
  }
  if (lower.includes('password is known to be weak') || lower.includes('easy to guess')) {
    return 'Mật khẩu quá yếu hoặc dễ đoán. Vui lòng chọn mật khẩu mạnh hơn.'
  }
  if (lower.includes('invalid email') || lower.includes('unable to validate email')) {
    return 'Địa chỉ email không hợp lệ.'
  }
  if (lower.includes('new password should be different')) {
    return 'Mật khẩu mới phải khác với mật khẩu hiện tại.'
  }
  if (lower.includes('auth session missing')) {
    return 'Phiên đặt lại mật khẩu đã hết hạn. Vui lòng yêu cầu gửi lại email khôi phục.'
  }
  if (lower.includes('otp_expired') || lower.includes('expired') || lower.includes('invalid token')) {
    return 'Liên kết đặt lại mật khẩu đã hết hạn hoặc không hợp lệ. Vui lòng yêu cầu gửi lại email mới.'
  }
  if (lower.includes('for security purposes') || lower.includes('only request this after')) {
    return 'Vì lý do bảo mật, vui lòng đợi 60 giây trước khi gửi lại yêu cầu.'
  }
  if (lower.includes('rate limit') || lower.includes('too many requests')) {
    return 'Bạn thao tác quá nhanh. Vui lòng thử lại sau ít phút.'
  }
  return message
}

export const CONSTITUTIONS = [
  'Chưa phân loại',
  'Âm hư',
  'Bình hòa',
  'Đặc bẩm',
  'Đàm thấp',
  'Dương hư',
  'Huyết ứ',
  'Khí hư',
  'Khí uất',
  'Thấp nhiệt',
] as const

export const HERB_CATEGORIES = [
  'An thần',
  'Bình can tức phong',
  'Bổ âm',
  'Bổ dương',
  'Bổ huyết',
  'Bổ khí',
  'Cố sáp',
  'Giải biểu',
  'Hóa đàm chỉ khái',
  'Hoạt huyết hóa ứ',
  'Khu phong trừ thấp',
  'Lợi thủy thẩm thấp',
  'Lý khí',
  'Thanh nhiệt',
  'Khác',
] as const

export const FINISHED_MEDICINE_CATEGORIES = [
  'Cao lỏng / Siro',
  'Thực phẩm chức năng',
  'Thuốc bột / Cốm tán',
  'Thuốc xoa bóp / Dán ngoài',
  'Trà thảo dược túi lọc',
  'Viên hoàn',
  'Viên nang / Viên nén',
  'Khác',
] as const

export const MEDICAL_SUPPLY_CATEGORIES = [
  'Bao bì & Túi sắc thuốc',
  'Bơm kim tiêm & Thủy châm',
  'Bông, gạc & Cồn sát khuẩn',
  'Điếu ngải & Dụng cụ cứu',
  'Dụng cụ giác hơi & Xoa bóp',
  'Găng tay, khẩu trang & Bảo hộ',
  'Kim châm cứu & Cấy chỉ',
  'Vật tư tiêu hao khác',
] as const

export type InventoryType = 'thuoc_thang' | 'thanh_pham' | 'vat_tu'

export const VISIT_TYPES = [
  'Khám mới',
  'Tái khám',
  'Châm cứu - Trị liệu',
  'Bốc thuốc',
] as const

export const APPOINTMENT_STATUSES = [
  'Chờ khám',
  'Đang điều trị',
  'Hoàn thành',
  'Đã hủy',
] as const

export const STAFF_ROLES = [
  'Quản lý',
  'Bác sĩ',
  'Y sĩ',
  'Điều dưỡng',
  'Lễ tân',
  'Nhà thuốc',
] as const

export const PAYMENT_METHODS = ['Tiền mặt', 'Chuyển khoản'] as const

export interface PasswordRequirement {
  key: string
  label: string
  passed: boolean
}

export function getPasswordRequirements(password: string): PasswordRequirement[] {
  return [
    { key: 'length', label: 'Ít nhất 8 ký tự', passed: password.length >= 8 },
    { key: 'upper', label: 'Ít nhất 1 chữ hoa (A-Z)', passed: /[A-Z]/.test(password) },
    { key: 'lower', label: 'Ít nhất 1 chữ thường (a-z)', passed: /[a-z]/.test(password) },
    { key: 'digit', label: 'Ít nhất 1 chữ số (0-9)', passed: /[0-9]/.test(password) },
    {
      key: 'special',
      label: 'Ít nhất 1 ký tự đặc biệt (!@#$%^&*...)',
      passed: /[^A-Za-z0-9\s]/.test(password),
    },
  ]
}

export function validateStrongPassword(password: string): string | null {
  if (password.length < 8) {
    return 'Mật khẩu phải có ít nhất 8 ký tự.'
  }
  if (!/[A-Z]/.test(password)) {
    return 'Mật khẩu phải chứa ít nhất 1 chữ cái viết hoa (A-Z).'
  }
  if (!/[a-z]/.test(password)) {
    return 'Mật khẩu phải chứa ít nhất 1 chữ cái viết thường (a-z).'
  }
  if (!/[0-9]/.test(password)) {
    return 'Mật khẩu phải chứa ít nhất 1 chữ số (0-9).'
  }
  if (!/[^A-Za-z0-9\s]/.test(password)) {
    return 'Mật khẩu phải chứa ít nhất 1 ký tự đặc biệt (VD: !@#$%^&*).'
  }
  return null
}

/**
 * Checks if a password appears in known public data breaches using the free
 * HaveIBeenPwned k-Anonymity API (sends only the first 5 SHA-1 hex chars;
 * the actual password never leaves the browser).
 * Returns a Vietnamese error message if compromised, or null if safe / offline.
 */
export async function checkLeakedPassword(password: string): Promise<string | null> {
  if (!password || typeof crypto === 'undefined' || !crypto.subtle) {
    return null
  }

  try {
    const encoded = new TextEncoder().encode(password)
    const digest = await crypto.subtle.digest('SHA-1', encoded)
    const hashHex = Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('')
      .toUpperCase()

    const prefix = hashHex.slice(0, 5)
    const suffix = hashHex.slice(5)

    const controller = new AbortController()
    const timeoutId = window.setTimeout(() => controller.abort(), 4000)

    try {
      const res = await fetch(`https://api.pwnedpasswords.com/range/${prefix}`, {
        method: 'GET',
        headers: { 'Add-Padding': 'true' },
        signal: controller.signal,
      })
      if (!res.ok) return null

      const body = await res.text()
      for (const line of body.split('\n')) {
        const [lineSuffix, countStr] = line.trim().split(':')
        if (lineSuffix?.toUpperCase() === suffix) {
          const count = Number(countStr) || 0
          if (count > 0) {
            return `Mật khẩu này đã xuất hiện ${count.toLocaleString('vi-VN')} lần trong các vụ rò rỉ dữ liệu công khai (HaveIBeenPwned). Vui lòng chọn mật khẩu khác an toàn hơn.`
          }
          return null
        }
      }
      return null
    } finally {
      window.clearTimeout(timeoutId)
    }
  } catch {
    // Graceful fallback if offline or API unreachable
    return null
  }
}
