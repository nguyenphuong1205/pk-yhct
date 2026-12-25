import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import {
  CheckCircle2,
  Eye,
  EyeOff,
  Lock,
  PlugZap,
  Receipt,
  RefreshCw,
  Save,
  ShieldCheck,
  Unlock,
} from 'lucide-react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../contexts/AuthContext'
import {
  INVOICE_PROVIDERS,
  INVOICE_TYPES,
  MINVOICE_ISSUE_MODES,
  MINVOICE_SANDBOX_URL,
  VAT_RATES,
} from '../lib/invoiceUtils'
import {
  getMinvoiceVaultConfig,
  saveMinvoiceVaultConfig,
  testMinvoiceConnection,
  type MinvoiceEnvMasked,
  type MinvoiceEnvUnlocked,
  type MinvoiceSeriesItem,
} from '../lib/minvoiceClient'
import { VIETNAM_BANKS, resolveBankBin } from '../lib/vietQr'

interface SettingsPageProps {
  onNotify: (message: string, type?: 'success' | 'error') => void
}

interface EnvFormState {
  api_url: string
  username: string
  password: string
  branch_code: string
  issue_mode: string
  invoice_type: string
  invoice_series: string
  has_password: boolean
  has_credentials: boolean
}

const EMPTY_MASKED_ENV: MinvoiceEnvMasked = {
  apiUrlMasked: '',
  usernameMasked: '',
  branchCodeMasked: '',
  issueMode: 'save_draft',
  invoiceType: '1C',
  invoiceSeriesMasked: '',
  hasPassword: false,
  hasCredentials: false,
}

const EMPTY_SANDBOX_ENV: EnvFormState = {
  api_url: MINVOICE_SANDBOX_URL,
  username: '',
  password: '',
  branch_code: 'VP',
  issue_mode: 'save_draft',
  invoice_type: '1C',
  invoice_series: '1C26MMQ',
  has_password: false,
  has_credentials: false,
}

const EMPTY_PROD_ENV: EnvFormState = {
  api_url: '',
  username: '',
  password: '',
  branch_code: 'VP',
  issue_mode: 'save_draft',
  invoice_type: '1C',
  invoice_series: '',
  has_password: false,
  has_credentials: false,
}

function maskFieldDisplay(raw: string | null | undefined, keepStart = 2, keepEnd = 2): string {
  const s = (raw ?? '').trim()
  if (!s) return ''
  if (s.length <= keepStart + keepEnd) return '••••••••'
  return `${s.slice(0, keepStart)}${'•'.repeat(Math.min(10, Math.max(4, s.length - keepStart - keepEnd)))}${s.slice(-keepEnd)}`
}

export function SettingsPage({ onNotify }: SettingsPageProps) {
  const { profile, user } = useAuth()
  const isManager = profile?.role === 'Quản lý'

  // Vault / screen-privacy unlock state (Manager must verify login password to view/edit)
  const [isUnlocked, setIsUnlocked] = useState(false)
  const [unlockPassword, setUnlockPassword] = useState('')
  const [showUnlockPassword, setShowUnlockPassword] = useState(false)
  const [unlocking, setUnlocking] = useState(false)

  // Separate masked summaries for Sandbox & Production while locked
  const [maskedSandbox, setMaskedSandbox] = useState<MinvoiceEnvMasked>(EMPTY_MASKED_ENV)
  const [maskedProd, setMaskedProd] = useState<MinvoiceEnvMasked>(EMPTY_MASKED_ENV)

  // Separate unlocked editable states for Sandbox & Production
  const [sandboxEnv, setSandboxEnv] = useState<EnvFormState>(EMPTY_SANDBOX_ENV)
  const [prodEnv, setProdEnv] = useState<EnvFormState>(EMPTY_PROD_ENV)

  // E-Invoice & Provider general settings
  const [invoiceSettingsId, setInvoiceSettingsId] = useState<number | null>(null)
  const [savingInvoiceSettings, setSavingInvoiceSettings] = useState(false)
  const [showMinvoicePassword, setShowMinvoicePassword] = useState(false)
  const [testingMinvoice, setTestingMinvoice] = useState(false)
  const [minvoiceSeriesList, setMinvoiceSeriesList] = useState<MinvoiceSeriesItem[]>([])
  const [minvoiceSeriesFilter, setMinvoiceSeriesFilter] = useState('26')
  const [minvoiceTestResult, setMinvoiceTestResult] = useState<{
    ok: boolean
    env: 'sandbox' | 'production'
    message: string
  } | null>(null)

  const [invoiceSettingsForm, setInvoiceSettingsForm] = useState({
    seller_name: 'Phòng chẩn trị YHCT Minh Quân',
    seller_tax_code: '',
    seller_address: '',
    seller_phone: '',
    seller_email: '',
    bank_account: '',
    bank_name: '',
    invoice_type: '1C',
    invoice_series: '1C26MMQ',
    next_invoice_number: '1',
    default_vat_rate: 'KCT',
    provider: 'internal',
    provider_template_code: '',
    provider_is_sandbox: true,
    provider_last_tested_at: null as string | null,
  })

  useEffect(() => {
    if (!isManager) return
    let active = true

    Promise.all([
      supabase.from('clinic_invoice_settings').select('*').maybeSingle(),
      getMinvoiceVaultConfig().catch(() => null),
    ]).then(([settingsRes, vaultRes]) => {
      if (!active) return
      const data = settingsRes.data
      if (data) {
        setInvoiceSettingsId(data.id)
        setInvoiceSettingsForm((prev) => ({
          ...prev,
          seller_name: data.seller_name || 'Phòng chẩn trị YHCT Minh Quân',
          seller_tax_code: data.seller_tax_code ?? '',
          seller_address: data.seller_address ?? '',
          seller_phone: data.seller_phone ?? '',
          seller_email: data.seller_email ?? '',
          bank_account: data.bank_account ?? '',
          bank_name: data.bank_name ?? '',
          invoice_type: data.invoice_type || '1C',
          invoice_series: data.invoice_series || '1C26MMQ',
          next_invoice_number: String(data.next_invoice_number || 1),
          default_vat_rate: data.default_vat_rate || 'KCT',
          provider: data.provider || 'internal',
          provider_template_code: data.provider_template_code ?? '',
          provider_is_sandbox: data.provider_is_sandbox,
          provider_last_tested_at: data.provider_last_tested_at ?? null,
        }))
      }
      if (vaultRes && !vaultRes.unlocked) {
        setMaskedSandbox(vaultRes.sandbox as MinvoiceEnvMasked)
        setMaskedProd(vaultRes.production as MinvoiceEnvMasked)
      }
    })

    return () => {
      active = false
    }
  }, [isManager])

  const activeEnvKey: 'sandbox' | 'production' = invoiceSettingsForm.provider_is_sandbox
    ? 'sandbox'
    : 'production'
  const currentEnv = activeEnvKey === 'sandbox' ? sandboxEnv : prodEnv
  const currentMasked = activeEnvKey === 'sandbox' ? maskedSandbox : maskedProd

  const updateCurrentEnv = (patch: Partial<EnvFormState>) => {
    if (activeEnvKey === 'sandbox') {
      setSandboxEnv((prev) => ({ ...prev, ...patch }))
    } else {
      setProdEnv((prev) => ({ ...prev, ...patch }))
    }
  }

  const handleUnlock = async (e: FormEvent) => {
    e.preventDefault()
    if (!unlockPassword.trim()) {
      onNotify('Vui lòng nhập mật khẩu đăng nhập tài khoản Quản lý để mở khóa.', 'error')
      return
    }
    setUnlocking(true)
    try {
      const res = await getMinvoiceVaultConfig(unlockPassword)
      if (!res.unlocked) {
        throw new Error('Không thể xác thực mật khẩu Quản lý.')
      }
      const sb = res.sandbox as MinvoiceEnvUnlocked
      const pr = res.production as MinvoiceEnvUnlocked
      setSandboxEnv({
        api_url: sb.apiUrl || MINVOICE_SANDBOX_URL,
        username: sb.username || '',
        password: '',
        branch_code: sb.branchCode || 'VP',
        issue_mode: sb.issueMode || 'save_draft',
        invoice_type: sb.invoiceType || '1C',
        invoice_series: sb.invoiceSeries || '1C26MMQ',
        has_password: Boolean(sb.hasPassword),
        has_credentials: Boolean(sb.hasCredentials),
      })
      setProdEnv({
        api_url: pr.apiUrl || '',
        username: pr.username || '',
        password: '',
        branch_code: pr.branchCode || 'VP',
        issue_mode: pr.issueMode || 'save_draft',
        invoice_type: pr.invoiceType || '1C',
        invoice_series: pr.invoiceSeries || '',
        has_password: Boolean(pr.hasPassword),
        has_credentials: Boolean(pr.hasCredentials),
      })
      setUnlockPassword('')
      setShowUnlockPassword(false)
      setIsUnlocked(true)
      onNotify('Đã xác thực Quản lý và mở khóa cấu hình Test & Production.')
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : 'Mật khẩu đăng nhập Quản lý không chính xác.',
        'error'
      )
    } finally {
      setUnlocking(false)
    }
  }

  const handleLock = () => {
    setIsUnlocked(false)
    setShowMinvoicePassword(false)
    setUnlockPassword('')
    setMinvoiceTestResult(null)
    setMinvoiceSeriesList([])
    setSandboxEnv(EMPTY_SANDBOX_ENV)
    setProdEnv(EMPTY_PROD_ENV)
    onNotify('Đã khóa lại thông tin Cấu hình HĐĐT.')
  }

  const normalizeMinvoiceApiUrl = (raw: string): string => {
    const trimmed = raw.trim().replace(/\/+$/, '')
    if (!trimmed) return ''
    return /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`
  }

  const canEdit = isManager && isUnlocked

  const handleSaveInvoiceSettings = async (e: FormEvent) => {
    e.preventDefault()
    if (!canEdit) {
      onNotify('Vui lòng mở khóa bằng mật khẩu Quản lý trước khi chỉnh sửa.', 'error')
      return
    }
    setSavingInvoiceSettings(true)
    try {
      const activeEnvData = invoiceSettingsForm.provider_is_sandbox ? sandboxEnv : prodEnv
      const resolvedInvoiceType =
        invoiceSettingsForm.provider === 'minvoice'
          ? activeEnvData.invoice_type
          : invoiceSettingsForm.invoice_type
      const resolvedInvoiceSeries =
        invoiceSettingsForm.provider === 'minvoice'
          ? activeEnvData.invoice_series.trim().toUpperCase() ||
            (invoiceSettingsForm.provider_is_sandbox ? '1C26MMQ' : '1C26TYY')
          : invoiceSettingsForm.invoice_series.trim().toUpperCase() || '1C26MMQ'

      // Never persist plaintext API URL / username in public.clinic_invoice_settings
      const payload = {
        seller_name: invoiceSettingsForm.seller_name.trim() || 'Phòng chẩn trị YHCT Minh Quân',
        seller_tax_code: invoiceSettingsForm.seller_tax_code.trim() || null,
        seller_address: invoiceSettingsForm.seller_address.trim() || null,
        seller_phone: invoiceSettingsForm.seller_phone.trim() || null,
        seller_email: invoiceSettingsForm.seller_email.trim() || null,
        bank_account: invoiceSettingsForm.bank_account.trim() || null,
        bank_name: invoiceSettingsForm.bank_name.trim() || null,
        invoice_type: resolvedInvoiceType,
        invoice_series: resolvedInvoiceSeries,
        next_invoice_number: Math.max(1, Number(invoiceSettingsForm.next_invoice_number) || 1),
        default_vat_rate: invoiceSettingsForm.default_vat_rate,
        provider: invoiceSettingsForm.provider,
        provider_api_url: null,
        provider_username: null,
        provider_branch_code: 'VP',
        provider_issue_mode:
          activeEnvData.issue_mode === 'save_sign' ? 'save_sign' : 'save_draft',
        provider_template_code: invoiceSettingsForm.provider_template_code.trim() || null,
        provider_is_sandbox: invoiceSettingsForm.provider_is_sandbox,
      }

      if (invoiceSettingsId) {
        const { error } = await supabase
          .from('clinic_invoice_settings')
          .update(payload)
          .eq('id', invoiceSettingsId)
        if (error) throw error
      } else {
        const { data, error } = await supabase
          .from('clinic_invoice_settings')
          .insert(payload)
          .select()
          .single()
        if (error) throw error
        if (data) setInvoiceSettingsId(data.id)
      }

      if (invoiceSettingsForm.provider !== 'internal') {
        const normalizedSandboxUrl = normalizeMinvoiceApiUrl(sandboxEnv.api_url)
        const normalizedProdUrl = normalizeMinvoiceApiUrl(prodEnv.api_url)

        const vaultRes = await saveMinvoiceVaultConfig({
          provider: invoiceSettingsForm.provider,
          sandbox: {
            apiUrl: normalizedSandboxUrl,
            username: sandboxEnv.username.trim(),
            branchCode: sandboxEnv.branch_code.trim().toUpperCase() || 'VP',
            issueMode: sandboxEnv.issue_mode,
            invoiceType: sandboxEnv.invoice_type,
            invoiceSeries: sandboxEnv.invoice_series.trim().toUpperCase(),
            password: sandboxEnv.password.trim() || undefined,
          },
          production: {
            apiUrl: normalizedProdUrl,
            username: prodEnv.username.trim(),
            branchCode: prodEnv.branch_code.trim().toUpperCase() || 'VP',
            issueMode: prodEnv.issue_mode,
            invoiceType: prodEnv.invoice_type,
            invoiceSeries: prodEnv.invoice_series.trim().toUpperCase(),
            password: prodEnv.password.trim() || undefined,
          },
        })

        setMaskedSandbox(vaultRes.sandbox)
        setMaskedProd(vaultRes.production)
        setSandboxEnv({
          api_url: vaultRes.sandboxUnlocked.apiUrl || MINVOICE_SANDBOX_URL,
          username: vaultRes.sandboxUnlocked.username,
          password: '',
          branch_code: vaultRes.sandboxUnlocked.branchCode || 'VP',
          issue_mode: vaultRes.sandboxUnlocked.issueMode || 'save_draft',
          invoice_type: vaultRes.sandboxUnlocked.invoiceType || '1C',
          invoice_series: vaultRes.sandboxUnlocked.invoiceSeries || '1C26MMQ',
          has_password: vaultRes.sandboxUnlocked.hasPassword,
          has_credentials: vaultRes.sandboxUnlocked.hasCredentials,
        })
        setProdEnv({
          api_url: vaultRes.productionUnlocked.apiUrl,
          username: vaultRes.productionUnlocked.username,
          password: '',
          branch_code: vaultRes.productionUnlocked.branchCode || 'VP',
          issue_mode: vaultRes.productionUnlocked.issueMode || 'save_draft',
          invoice_type: vaultRes.productionUnlocked.invoiceType || '1C',
          invoice_series: vaultRes.productionUnlocked.invoiceSeries,
          has_password: vaultRes.productionUnlocked.hasPassword,
          has_credentials: vaultRes.productionUnlocked.hasCredentials,
        })
      }

      onNotify(
        `Đã lưu & mã hóa riêng cấu hình Test và Production (đang kích hoạt: ${
          invoiceSettingsForm.provider_is_sandbox ? 'Môi trường Test' : 'Môi trường Thật'
        }).`
      )
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : 'Không thể lưu cấu hình hóa đơn điện tử.',
        'error'
      )
    } finally {
      setSavingInvoiceSettings(false)
    }
  }

  const handleTestMinvoiceConnection = async () => {
    if (!canEdit) {
      onNotify('Vui lòng mở khóa bằng mật khẩu Quản lý trước khi kiểm tra kết nối.', 'error')
      return
    }
    if (!currentEnv.username.trim()) {
      onNotify(
        `Vui lòng nhập Tên đăng nhập M-Invoice (${
          activeEnvKey === 'sandbox' ? 'Môi trường Test' : 'Môi trường Thật'
        }) trước khi kiểm tra.`,
        'error'
      )
      return
    }
    if (!currentEnv.password.trim() && !currentEnv.has_password) {
      onNotify(
        `Vui lòng nhập Mật khẩu API M-Invoice (${
          activeEnvKey === 'sandbox' ? 'Môi trường Test' : 'Môi trường Thật'
        }) để kiểm tra kết nối.`,
        'error'
      )
      return
    }

    setTestingMinvoice(true)
    setMinvoiceTestResult(null)
    try {
      const normalizedApiUrl = normalizeMinvoiceApiUrl(currentEnv.api_url)
      const res = await testMinvoiceConnection({
        isSandbox: activeEnvKey === 'sandbox',
        apiUrl: normalizedApiUrl || undefined,
        taxCode: invoiceSettingsForm.seller_tax_code.trim() || undefined,
        username: currentEnv.username.trim(),
        password: currentEnv.password.trim() || undefined,
        branchCode: currentEnv.branch_code.trim() || 'VP',
      })
      setMinvoiceSeriesList(res.series ?? [])
      setMinvoiceTestResult({
        ok: true,
        env: activeEnvKey,
        message: res.message || 'Kết nối M-Invoice thành công!',
      })
      setInvoiceSettingsForm((prev) => ({
        ...prev,
        provider_last_tested_at: new Date().toISOString(),
      }))
      onNotify(res.message || 'Kết nối M-Invoice 2.0 thành công!')
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Không thể kết nối M-Invoice.'
      setMinvoiceTestResult({ ok: false, env: activeEnvKey, message: msg })
      onNotify(msg, 'error')
    } finally {
      setTestingMinvoice(false)
    }
  }

  if (!isManager) {
    return (
      <div className="mx-auto max-w-2xl">
        <section className="rounded-2xl bg-white p-8 text-center shadow-xs ring-1 ring-stone-200/80">
          <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-rose-50 text-rose-600">
            <Lock className="h-6 w-6" />
          </div>
          <h2 className="text-base font-bold text-stone-900">
            Khu vực bảo mật — Chỉ dành cho Quản lý
          </h2>
          <p className="mt-1.5 text-xs leading-relaxed text-stone-500">
            Toàn bộ thông tin Cấu hình Hóa đơn điện tử, tài khoản API và thông tin thanh toán được
            bảo vệ nghiêm ngặt bằng Row Level Security (RLS) và Supabase Vault. Chỉ tài khoản có
            vai trò <strong>Quản lý</strong> mới được phép truy cập.
          </p>
        </section>
      </div>
    )
  }

  const sandboxReady = isUnlocked ? sandboxEnv.has_credentials : maskedSandbox.hasCredentials
  const prodReady = isUnlocked ? prodEnv.has_credentials : maskedProd.hasCredentials

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      {/* Electronic Invoice & Provider Settings */}
      <section className="rounded-2xl bg-white p-6 shadow-xs ring-1 ring-stone-200/80">
        <div className="mb-4 flex flex-col justify-between gap-2 sm:flex-row sm:items-center">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-sky-50 text-sky-700">
              <Receipt className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-stone-900">
                Cấu hình Hóa đơn điện tử &amp; Nhà cung cấp
              </h2>
              <p className="text-xs text-stone-500">
                Tách riêng &amp; mã hóa cấu hình Test / Production trong Supabase Vault
              </p>
            </div>
          </div>
          {isUnlocked ? (
            <button
              type="button"
              onClick={handleLock}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-800 transition hover:bg-emerald-100"
            >
              <Lock className="h-3.5 w-3.5" />
              Khóa lại ngay
            </button>
          ) : (
            <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-amber-50 px-3 py-1 text-xs font-semibold text-amber-800 ring-1 ring-amber-200">
              <ShieldCheck className="h-3.5 w-3.5" />
              Đang khóa bảo mật
            </span>
          )}
        </div>

        {/* Security Unlock Bar */}
        {!isUnlocked ? (
          <form
            onSubmit={handleUnlock}
            className="mb-5 rounded-xl border border-amber-200 bg-amber-50/70 p-4"
          >
            <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
              <div className="space-y-1">
                <p className="flex items-center gap-1.5 text-xs font-bold text-amber-950">
                  <Lock className="h-3.5 w-3.5 text-amber-700" />
                  Xác thực Quản lý để xem &amp; chỉnh sửa thông tin bảo mật
                </p>
                <p className="text-[11px] leading-relaxed text-amber-900/80">
                  Toàn bộ MST, tài khoản ngân hàng, Domain API, tên đăng nhập và mật khẩu của cả{' '}
                  <strong>Môi trường Test</strong> và <strong>Môi trường Thật</strong> đang được
                  che ẩn &amp; mã hóa trong Supabase Vault. Nhập mật khẩu của{' '}
                  <strong>{user?.email || 'tài khoản Quản lý'}</strong> để mở khóa.
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <div className="relative">
                  <input
                    type={showUnlockPassword ? 'text' : 'password'}
                    autoComplete="current-password"
                    value={unlockPassword}
                    onChange={(e) => setUnlockPassword(e.target.value)}
                    placeholder="Mật khẩu Quản lý..."
                    className="w-48 rounded-xl border border-amber-300 bg-white py-2 pl-3 pr-8 text-xs outline-none focus:border-emerald-600"
                  />
                  <button
                    type="button"
                    onClick={() => setShowUnlockPassword((v) => !v)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-stone-400 hover:text-stone-600"
                    aria-label="Hiện/ẩn mật khẩu mở khóa"
                  >
                    {showUnlockPassword ? (
                      <EyeOff className="h-3.5 w-3.5" />
                    ) : (
                      <Eye className="h-3.5 w-3.5" />
                    )}
                  </button>
                </div>
                <button
                  type="submit"
                  disabled={unlocking}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-700 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-emerald-800 disabled:opacity-60"
                >
                  <Unlock className="h-3.5 w-3.5" />
                  {unlocking ? 'Đang xác thực...' : 'Mở khóa'}
                </button>
              </div>
            </div>
          </form>
        ) : (
          <div className="mb-5 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50/70 px-3.5 py-2.5 text-xs text-emerald-900">
            <span className="flex items-center gap-1.5 font-medium">
              <ShieldCheck className="h-4 w-4 text-emerald-700" />
              Đã mở khóa — cấu hình <strong>Test</strong> và <strong>Production</strong> được lưu
              tách biệt hoàn toàn trong Supabase Vault. Chọn môi trường muốn sử dụng rồi bấm{' '}
              <strong>Lưu</strong>.
            </span>
          </div>
        )}

        <form onSubmit={handleSaveInvoiceSettings} className="space-y-4">
          {/* Seller & Bank Info */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-stone-700">
                Tên đơn vị phát hành hóa đơn
              </label>
              <input
                type="text"
                disabled={!canEdit}
                value={invoiceSettingsForm.seller_name}
                onChange={(e) =>
                  setInvoiceSettingsForm({ ...invoiceSettingsForm, seller_name: e.target.value })
                }
                className="w-full rounded-xl border border-stone-200 px-3.5 py-2 text-sm outline-none focus:border-emerald-600 disabled:bg-stone-50 disabled:text-stone-500"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-stone-700">
                Mã số thuế phòng khám
              </label>
              <input
                type="text"
                disabled={!canEdit}
                value={
                  isUnlocked
                    ? invoiceSettingsForm.seller_tax_code
                    : maskFieldDisplay(invoiceSettingsForm.seller_tax_code, 3, 2)
                }
                onChange={(e) =>
                  setInvoiceSettingsForm({
                    ...invoiceSettingsForm,
                    seller_tax_code: e.target.value,
                  })
                }
                placeholder={isUnlocked ? 'VD: 0101234567' : '••••••••••'}
                className="w-full rounded-xl border border-stone-200 px-3.5 py-2 font-mono text-sm outline-none focus:border-emerald-600 disabled:bg-stone-50 disabled:text-stone-500"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-medium text-stone-700">
                Địa chỉ trên hóa đơn
              </label>
              <input
                type="text"
                disabled={!canEdit}
                value={
                  isUnlocked
                    ? invoiceSettingsForm.seller_address
                    : maskFieldDisplay(invoiceSettingsForm.seller_address, 6, 4)
                }
                onChange={(e) =>
                  setInvoiceSettingsForm({ ...invoiceSettingsForm, seller_address: e.target.value })
                }
                placeholder={
                  isUnlocked
                    ? 'Số nhà, đường, phường/xã, quận/huyện, tỉnh/thành phố'
                    : '••••••••••••••••'
                }
                className="w-full rounded-xl border border-stone-200 px-3.5 py-2 text-sm outline-none focus:border-emerald-600 disabled:bg-stone-50 disabled:text-stone-500"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-stone-700">
                Điện thoại đơn vị
              </label>
              <input
                type="tel"
                disabled={!canEdit}
                value={
                  isUnlocked
                    ? invoiceSettingsForm.seller_phone
                    : maskFieldDisplay(invoiceSettingsForm.seller_phone, 3, 2)
                }
                onChange={(e) =>
                  setInvoiceSettingsForm({ ...invoiceSettingsForm, seller_phone: e.target.value })
                }
                placeholder={isUnlocked ? '' : '••••••••••'}
                className="w-full rounded-xl border border-stone-200 px-3.5 py-2 text-sm outline-none focus:border-emerald-600 disabled:bg-stone-50 disabled:text-stone-500"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-stone-700">
                Email trên hóa đơn
              </label>
              <input
                type="email"
                disabled={!canEdit}
                value={
                  isUnlocked
                    ? invoiceSettingsForm.seller_email
                    : maskFieldDisplay(invoiceSettingsForm.seller_email, 3, 6)
                }
                onChange={(e) =>
                  setInvoiceSettingsForm({ ...invoiceSettingsForm, seller_email: e.target.value })
                }
                placeholder={isUnlocked ? 'email@phongkham.vn' : '••••••••••••'}
                className="w-full rounded-xl border border-stone-200 px-3.5 py-2 text-sm outline-none focus:border-emerald-600 disabled:bg-stone-50 disabled:text-stone-500"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-stone-700">
                Số tài khoản ngân hàng
              </label>
              <input
                type="text"
                disabled={!canEdit}
                value={
                  isUnlocked
                    ? invoiceSettingsForm.bank_account
                    : maskFieldDisplay(invoiceSettingsForm.bank_account, 3, 3)
                }
                onChange={(e) =>
                  setInvoiceSettingsForm({ ...invoiceSettingsForm, bank_account: e.target.value })
                }
                placeholder={isUnlocked ? 'VD: 1903xxxxxxxx' : '••••••••••••'}
                className="w-full rounded-xl border border-stone-200 px-3.5 py-2 font-mono text-sm outline-none focus:border-emerald-600 disabled:bg-stone-50 disabled:text-stone-500"
              />
            </div>
            <div>
              <div className="mb-1 flex items-center justify-between gap-2">
                <label className="block text-xs font-medium text-stone-700">
                  Tên ngân hàng (dùng cho mã VietQR)
                </label>
                {isUnlocked && invoiceSettingsForm.bank_name.trim() && (
                  resolveBankBin(invoiceSettingsForm.bank_name) ? (
                    <span className="rounded-full bg-emerald-50 px-2 py-0.5 font-mono text-[10px] font-semibold text-emerald-700 ring-1 ring-emerald-200">
                      VietQR BIN: {resolveBankBin(invoiceSettingsForm.bank_name)}
                    </span>
                  ) : (
                    <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[10px] font-semibold text-amber-700 ring-1 ring-amber-200">
                      Chưa nhận diện mã BIN
                    </span>
                  )
                )}
              </div>
              <input
                type="text"
                list="vietnam-banks-list"
                disabled={!canEdit}
                value={
                  isUnlocked
                    ? invoiceSettingsForm.bank_name
                    : maskFieldDisplay(invoiceSettingsForm.bank_name, 3, 2)
                }
                onChange={(e) =>
                  setInvoiceSettingsForm({ ...invoiceSettingsForm, bank_name: e.target.value })
                }
                placeholder={
                  isUnlocked ? 'Chọn hoặc nhập tên ngân hàng (VD: Vietcombank)' : '••••••••'
                }
                className="w-full rounded-xl border border-stone-200 px-3.5 py-2 text-sm outline-none focus:border-emerald-600 disabled:bg-stone-50 disabled:text-stone-500"
              />
              <datalist id="vietnam-banks-list">
                {VIETNAM_BANKS.map((bank) => (
                  <option key={bank.bin} value={bank.shortName}>
                    {bank.name} ({bank.bin})
                  </option>
                ))}
              </datalist>
            </div>
          </div>

          {invoiceSettingsForm.provider !== 'minvoice' && (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-4">
              <div className="sm:col-span-2">
                <label className="mb-1 block text-xs font-medium text-stone-700">
                  Loại hóa đơn mặc định
                </label>
                <select
                  disabled={!canEdit}
                  value={invoiceSettingsForm.invoice_type}
                  onChange={(e) => {
                    const nextType = e.target.value
                    const curSeries = invoiceSettingsForm.invoice_series
                    const nextSeries =
                      curSeries.startsWith('1C') && nextType === '2C'
                        ? `2C${curSeries.slice(2)}`
                        : curSeries.startsWith('2C') && nextType === '1C'
                          ? `1C${curSeries.slice(2)}`
                          : curSeries
                    setInvoiceSettingsForm({
                      ...invoiceSettingsForm,
                      invoice_type: nextType,
                      invoice_series: nextSeries,
                    })
                  }}
                  className="w-full rounded-xl border border-stone-200 bg-white px-3 py-2 text-sm outline-none focus:border-emerald-600 disabled:bg-stone-50 disabled:text-stone-500"
                >
                  {INVOICE_TYPES.map((t) => (
                    <option key={t.value} value={t.value}>
                      {t.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-stone-700">
                  Ký hiệu hóa đơn
                </label>
                <input
                  type="text"
                  disabled={!canEdit}
                  value={
                    isUnlocked
                      ? invoiceSettingsForm.invoice_series
                      : maskFieldDisplay(invoiceSettingsForm.invoice_series, 2, 1)
                  }
                  onChange={(e) =>
                    setInvoiceSettingsForm({
                      ...invoiceSettingsForm,
                      invoice_series: e.target.value.toUpperCase(),
                    })
                  }
                  placeholder="2C26TMQ"
                  className="w-full rounded-xl border border-stone-200 px-3 py-2 font-mono text-sm uppercase outline-none focus:border-emerald-600 disabled:bg-stone-50 disabled:text-stone-500"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-stone-700">
                  Số HĐ kế tiếp
                </label>
                <input
                  type="number"
                  min="1"
                  disabled={!canEdit}
                  value={invoiceSettingsForm.next_invoice_number}
                  onChange={(e) =>
                    setInvoiceSettingsForm({
                      ...invoiceSettingsForm,
                      next_invoice_number: e.target.value,
                    })
                  }
                  className="w-full rounded-xl border border-stone-200 px-3 py-2 font-mono text-sm outline-none focus:border-emerald-600 disabled:bg-stone-50 disabled:text-stone-500"
                />
              </div>
            </div>
          )}

          {/* Provider Integration Frame */}
          <div className="space-y-4 rounded-xl border border-stone-200/80 bg-stone-50/70 p-4">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <div className="sm:col-span-2">
                <label className="mb-1 block text-xs font-semibold text-stone-700">
                  Nhà cung cấp Hóa đơn điện tử
                </label>
                <select
                  disabled={!canEdit}
                  value={invoiceSettingsForm.provider}
                  onChange={(e) =>
                    setInvoiceSettingsForm({ ...invoiceSettingsForm, provider: e.target.value })
                  }
                  className="w-full rounded-xl border border-stone-200 bg-white px-3 py-2 text-sm outline-none focus:border-emerald-600 disabled:bg-stone-50 disabled:text-stone-500"
                >
                  {INVOICE_PROVIDERS.map((p) => (
                    <option key={p.value} value={p.value}>
                      {p.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-stone-700">
                  Thuế suất mặc định (mẫu 1C)
                </label>
                <select
                  disabled={!canEdit}
                  value={invoiceSettingsForm.default_vat_rate}
                  onChange={(e) =>
                    setInvoiceSettingsForm({
                      ...invoiceSettingsForm,
                      default_vat_rate: e.target.value,
                    })
                  }
                  className="w-full rounded-xl border border-stone-200 bg-white px-3 py-2 text-sm outline-none focus:border-emerald-600 disabled:bg-stone-50 disabled:text-stone-500"
                >
                  {VAT_RATES.map((v) => (
                    <option key={v.value} value={v.value}>
                      {v.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {invoiceSettingsForm.provider === 'minvoice' && (
              <div className="space-y-3.5 border-t border-stone-200/80 pt-3.5">
                {/* Environment Switcher (Test vs Production — Completely Separate Vault Profiles) */}
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  <button
                    type="button"
                    disabled={!canEdit}
                    onClick={() => {
                      setInvoiceSettingsForm((prev) => ({ ...prev, provider_is_sandbox: true }))
                      setMinvoiceTestResult(null)
                      setMinvoiceSeriesList([])
                    }}
                    className={`flex items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5 text-left transition disabled:opacity-75 ${
                      activeEnvKey === 'sandbox'
                        ? 'border-amber-400 bg-amber-50 text-amber-950 shadow-2xs ring-1 ring-amber-300'
                        : 'border-stone-200 bg-white text-stone-600 hover:bg-stone-50'
                    }`}
                  >
                    <div>
                      <p className="text-xs font-bold">Môi trường Test (Sandbox)</p>
                      <p className="mt-0.5 text-[10.5px] opacity-80">
                        {activeEnvKey === 'sandbox'
                          ? 'Đang chọn sử dụng & cấu hình'
                          : 'Bấm để chuyển sang cấu hình Test'}
                      </p>
                    </div>
                    <span
                      className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                        sandboxReady
                          ? 'bg-emerald-100 text-emerald-800'
                          : 'bg-stone-100 text-stone-500'
                      }`}
                    >
                      <span
                        className={`h-1.5 w-1.5 rounded-full ${
                          sandboxReady ? 'bg-emerald-600' : 'bg-stone-400'
                        }`}
                      />
                      {sandboxReady ? 'Đã cấu hình' : 'Chưa cấu hình'}
                    </span>
                  </button>

                  <button
                    type="button"
                    disabled={!canEdit}
                    onClick={() => {
                      setInvoiceSettingsForm((prev) => ({ ...prev, provider_is_sandbox: false }))
                      setMinvoiceTestResult(null)
                      setMinvoiceSeriesList([])
                    }}
                    className={`flex items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5 text-left transition disabled:opacity-75 ${
                      activeEnvKey === 'production'
                        ? 'border-emerald-600 bg-emerald-50 text-emerald-950 shadow-2xs ring-1 ring-emerald-400'
                        : 'border-stone-200 bg-white text-stone-600 hover:bg-stone-50'
                    }`}
                  >
                    <div>
                      <p className="text-xs font-bold">Môi trường Thật (Production)</p>
                      <p className="mt-0.5 text-[10.5px] opacity-80">
                        {activeEnvKey === 'production'
                          ? 'Đang chọn sử dụng & cấu hình'
                          : 'Bấm để chuyển sang cấu hình Thật'}
                      </p>
                    </div>
                    <span
                      className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                        prodReady
                          ? 'bg-emerald-100 text-emerald-800'
                          : 'bg-rose-100 text-rose-700'
                      }`}
                    >
                      <span
                        className={`h-1.5 w-1.5 rounded-full ${
                          prodReady ? 'bg-emerald-600' : 'bg-rose-500'
                        }`}
                      />
                      {prodReady ? 'Đã cấu hình' : 'Chưa cấu hình'}
                    </span>
                  </button>
                </div>

                {/* Isolated Environment Panel */}
                <div
                  className={`space-y-3.5 rounded-xl border p-4 ${
                    activeEnvKey === 'sandbox'
                      ? 'border-amber-200 bg-amber-50/40'
                      : 'border-emerald-200 bg-emerald-50/40'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p
                      className={`text-xs font-bold uppercase tracking-wide ${
                        activeEnvKey === 'sandbox' ? 'text-amber-900' : 'text-emerald-900'
                      }`}
                    >
                      {activeEnvKey === 'sandbox'
                        ? 'Thông tin kết nối — Môi trường Test (Sandbox)'
                        : 'Thông tin kết nối — Môi trường Thật (Production)'}
                    </p>
                    <span className="rounded-full bg-white px-2 py-0.5 text-[10px] font-semibold text-emerald-700 ring-1 ring-emerald-200">
                      Lưu riêng &amp; mã hóa Vault
                    </span>
                  </div>

                  {/* Domain API + Branch Code */}
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                    <div className="sm:col-span-2">
                      <label className="mb-1 block text-xs font-medium text-stone-700">
                        Domain API ({activeEnvKey === 'sandbox' ? 'Test' : 'Production'})
                      </label>
                      <input
                        type="text"
                        disabled={!canEdit}
                        value={
                          isUnlocked
                            ? currentEnv.api_url
                            : currentMasked.apiUrlMasked || '••••••••'
                        }
                        onChange={(e) => updateCurrentEnv({ api_url: e.target.value })}
                        placeholder={
                          activeEnvKey === 'sandbox'
                            ? MINVOICE_SANDBOX_URL
                            : invoiceSettingsForm.seller_tax_code.replace(/[^0-9-]/g, '')
                              ? `https://${invoiceSettingsForm.seller_tax_code.replace(/[^0-9-]/g, '')}.minvoice.app`
                              : 'https://<MST>.minvoice.app'
                        }
                        className="w-full rounded-xl border border-stone-200 bg-white px-3 py-2 font-mono text-xs outline-none focus:border-emerald-600 disabled:bg-stone-50 disabled:text-stone-500"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-medium text-stone-700">
                        Mã đơn vị cơ sở (ma_dvcs)
                      </label>
                      <input
                        type="text"
                        disabled={!canEdit}
                        value={
                          isUnlocked
                            ? currentEnv.branch_code
                            : currentMasked.branchCodeMasked || '••'
                        }
                        onChange={(e) =>
                          updateCurrentEnv({ branch_code: e.target.value.toUpperCase() })
                        }
                        placeholder="VP"
                        className="w-full rounded-xl border border-stone-200 bg-white px-3 py-2 font-mono text-xs uppercase outline-none focus:border-emerald-600 disabled:bg-stone-50 disabled:text-stone-500"
                      />
                    </div>
                  </div>

                  {/* Username + Password */}
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <div className="mb-1 flex items-center justify-between gap-1">
                        <label className="block text-xs font-medium text-stone-700">
                          Tên đăng nhập M-Invoice <span className="text-rose-500">*</span>
                        </label>
                        {(isUnlocked
                          ? currentEnv.has_credentials
                          : currentMasked.hasCredentials) && (
                          <span className="rounded-full bg-emerald-50 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700">
                            Vault
                          </span>
                        )}
                      </div>
                      <input
                        type="text"
                        disabled={!canEdit}
                        autoComplete="off"
                        value={
                          isUnlocked
                            ? currentEnv.username
                            : currentMasked.usernameMasked || '••••••••'
                        }
                        onChange={(e) => updateCurrentEnv({ username: e.target.value })}
                        placeholder={
                          activeEnvKey === 'sandbox'
                            ? 'Tài khoản Test M-Invoice'
                            : 'Tài khoản Production M-Invoice'
                        }
                        className="w-full rounded-xl border border-stone-200 bg-white px-3 py-2 text-xs outline-none focus:border-emerald-600 disabled:bg-stone-50 disabled:text-stone-500"
                      />
                    </div>
                    <div>
                      <div className="mb-1 flex items-center justify-between gap-1">
                        <label className="block text-xs font-medium text-stone-700">
                          Mật khẩu API M-Invoice
                        </label>
                        {(isUnlocked ? currentEnv.has_password : currentMasked.hasPassword) && (
                          <span className="rounded-full bg-emerald-50 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700">
                            Đã mã hóa
                          </span>
                        )}
                      </div>
                      <div className="relative">
                        <input
                          type={showMinvoicePassword && canEdit ? 'text' : 'password'}
                          disabled={!canEdit}
                          autoComplete="new-password"
                          value={isUnlocked ? currentEnv.password : '••••••••••••'}
                          onChange={(e) => updateCurrentEnv({ password: e.target.value })}
                          placeholder={
                            (isUnlocked ? currentEnv.has_password : currentMasked.hasPassword)
                              ? '•••••••• (để trống nếu giữ nguyên)'
                              : 'Nhập mật khẩu API M-Invoice'
                          }
                          className="w-full rounded-xl border border-stone-200 bg-white py-2 pl-3 pr-9 text-xs outline-none focus:border-emerald-600 disabled:bg-stone-50 disabled:text-stone-500"
                        />
                        {canEdit && (
                          <button
                            type="button"
                            onClick={() => setShowMinvoicePassword((v) => !v)}
                            className="absolute right-2.5 top-1/2 -translate-y-1/2 text-stone-400 hover:text-stone-600"
                            aria-label="Hiện/ẩn mật khẩu"
                          >
                            {showMinvoicePassword ? (
                              <EyeOff className="h-3.5 w-3.5" />
                            ) : (
                              <Eye className="h-3.5 w-3.5" />
                            )}
                          </button>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Per-Environment Invoice Type, Series & Issue Mode */}
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                    <div>
                      <label className="mb-1 block text-xs font-medium text-stone-700">
                        Loại hóa đơn ({activeEnvKey === 'sandbox' ? 'Test' : 'Thật'})
                      </label>
                      <select
                        disabled={!canEdit}
                        value={isUnlocked ? currentEnv.invoice_type : currentMasked.invoiceType}
                        onChange={(e) => {
                          const nextType = e.target.value
                          const curSeries = currentEnv.invoice_series
                          const nextSeries =
                            curSeries.startsWith('1C') && nextType === '2C'
                              ? `2C${curSeries.slice(2)}`
                              : curSeries.startsWith('2C') && nextType === '1C'
                                ? `1C${curSeries.slice(2)}`
                                : curSeries
                          updateCurrentEnv({
                            invoice_type: nextType,
                            invoice_series: nextSeries,
                          })
                        }}
                        className="w-full rounded-xl border border-stone-200 bg-white px-3 py-2 text-xs outline-none focus:border-emerald-600 disabled:bg-stone-50 disabled:text-stone-500"
                      >
                        {INVOICE_TYPES.map((t) => (
                          <option key={t.value} value={t.value}>
                            {t.label}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-medium text-stone-700">
                        Ký hiệu hóa đơn ({activeEnvKey === 'sandbox' ? 'Test' : 'Thật'})
                      </label>
                      <input
                        type="text"
                        disabled={!canEdit}
                        value={
                          isUnlocked
                            ? currentEnv.invoice_series
                            : currentMasked.invoiceSeriesMasked || '••••••'
                        }
                        onChange={(e) =>
                          updateCurrentEnv({ invoice_series: e.target.value.toUpperCase() })
                        }
                        placeholder={activeEnvKey === 'sandbox' ? '1C26MMQ' : 'VD: 1C26TYY / 2C26TYY'}
                        className="w-full rounded-xl border border-stone-200 bg-white px-3 py-2 font-mono text-xs uppercase outline-none focus:border-emerald-600 disabled:bg-stone-50 disabled:text-stone-500"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-medium text-stone-700">
                        Số HĐ kế tiếp (nội bộ)
                      </label>
                      <input
                        type="number"
                        min="1"
                        disabled={!canEdit}
                        value={invoiceSettingsForm.next_invoice_number}
                        onChange={(e) =>
                          setInvoiceSettingsForm({
                            ...invoiceSettingsForm,
                            next_invoice_number: e.target.value,
                          })
                        }
                        className="w-full rounded-xl border border-stone-200 bg-white px-3 py-2 font-mono text-xs outline-none focus:border-emerald-600 disabled:bg-stone-50 disabled:text-stone-500"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="mb-1 block text-xs font-medium text-stone-700">
                      Chế độ phát hành mặc định ({activeEnvKey === 'sandbox' ? 'Test' : 'Thật'})
                    </label>
                    <select
                      disabled={!canEdit}
                      value={isUnlocked ? currentEnv.issue_mode : currentMasked.issueMode}
                      onChange={(e) => updateCurrentEnv({ issue_mode: e.target.value })}
                      className="w-full rounded-xl border border-stone-200 bg-white px-3 py-2 text-xs outline-none focus:border-emerald-600 disabled:bg-stone-50 disabled:text-stone-500"
                    >
                      {MINVOICE_ISSUE_MODES.map((m) => (
                        <option key={m.value} value={m.value}>
                          {m.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  {/* Test Connection & Series Loader */}
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={!canEdit || testingMinvoice}
                        onClick={() => void handleTestMinvoiceConnection()}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-sky-200 bg-sky-50 px-3.5 py-2 text-xs font-semibold text-sky-800 transition hover:bg-sky-100 disabled:opacity-50"
                      >
                        {testingMinvoice ? (
                          <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <PlugZap className="h-3.5 w-3.5" />
                        )}
                        {testingMinvoice
                          ? 'Đang kiểm tra kết nối...'
                          : `Kiểm tra kết nối ${activeEnvKey === 'sandbox' ? 'Test' : 'Thật'} & Tải ký hiệu`}
                      </button>
                      {invoiceSettingsForm.provider_last_tested_at && (
                        <span className="inline-flex items-center gap-1 text-[11px] text-emerald-700">
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          Kết nối gần nhất:{' '}
                          {new Date(invoiceSettingsForm.provider_last_tested_at).toLocaleString(
                            'vi-VN'
                          )}
                        </span>
                      )}
                    </div>
                    {activeEnvKey === 'sandbox' && (
                      <a
                        href="https://staging.minvoice.com.vn/#/"
                        target="_blank"
                        rel="noreferrer"
                        className="text-[11px] font-semibold text-sky-700 underline hover:text-sky-900"
                      >
                        Mở Portal Test M-Invoice
                      </a>
                    )}
                  </div>

                  {minvoiceTestResult && minvoiceTestResult.env === activeEnvKey && (
                    <div
                      className={`rounded-xl px-3.5 py-2.5 text-xs ${
                        minvoiceTestResult.ok
                          ? 'border border-emerald-200 bg-emerald-50 text-emerald-900'
                          : 'border border-rose-200 bg-rose-50 text-rose-800'
                      }`}
                    >
                      <p className="font-semibold">{minvoiceTestResult.message}</p>
                      {minvoiceTestResult.ok && minvoiceSeriesList.length > 0 && (() => {
                        const q = minvoiceSeriesFilter.trim().toUpperCase()
                        const filteredSeries = minvoiceSeriesList.filter((s) => {
                          const code = (s.khhdon || s.value || '').toUpperCase()
                          const typeName = (s.invoiceTypeName || '').toUpperCase()
                          if (!q) return true
                          return code.includes(q) || typeName.includes(q)
                        })
                        const visibleSeries = filteredSeries.slice(0, 60)

                        return (
                          <div className="mt-2.5 space-y-2">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <p className="text-[11px] text-emerald-800">
                                Bấm vào ký hiệu để áp dụng cho{' '}
                                <strong>
                                  {activeEnvKey === 'sandbox' ? 'Môi trường Test' : 'Môi trường Thật'}
                                </strong>{' '}
                                ({filteredSeries.length}/{minvoiceSeriesList.length}):
                              </p>
                              <input
                                type="text"
                                value={minvoiceSeriesFilter}
                                onChange={(e) => setMinvoiceSeriesFilter(e.target.value)}
                                placeholder="Lọc ký hiệu (VD: 1C26, 2C26)..."
                                className="w-52 rounded-lg border border-emerald-300 bg-white px-2.5 py-1 font-mono text-[11px] text-stone-800 outline-none focus:border-emerald-600"
                              />
                            </div>
                            <div className="flex max-h-44 flex-wrap gap-1.5 overflow-y-auto rounded-lg border border-emerald-200/70 bg-white/70 p-2">
                              {visibleSeries.length === 0 ? (
                                <span className="text-[11px] italic text-stone-500">
                                  Không tìm thấy ký hiệu khớp &quot;{minvoiceSeriesFilter}&quot;.
                                </span>
                              ) : (
                                visibleSeries.map((s, idx) => {
                                  const code = s.khhdon || s.value
                                  const isSelected =
                                    currentEnv.invoice_series.toUpperCase() === code.toUpperCase()
                                  return (
                                    <button
                                      key={`${code}-${idx}`}
                                      type="button"
                                      onClick={() => {
                                        const nextType = code.startsWith('2') ? '2C' : '1C'
                                        updateCurrentEnv({
                                          invoice_type: nextType,
                                          invoice_series: code.toUpperCase(),
                                        })
                                        onNotify(
                                          `Đã chọn ký hiệu ${code} cho ${
                                            activeEnvKey === 'sandbox'
                                              ? 'Môi trường Test'
                                              : 'Môi trường Thật'
                                          }.`
                                        )
                                      }}
                                      className={`rounded-lg px-2.5 py-1 font-mono text-[11px] font-semibold transition ${
                                        isSelected
                                          ? 'bg-emerald-700 text-white'
                                          : 'border border-emerald-300 bg-white text-emerald-900 hover:bg-emerald-100'
                                      }`}
                                    >
                                      {code}
                                      {s.invoiceTypeName ? ` • ${s.invoiceTypeName}` : ''}
                                    </button>
                                  )
                                })
                              )}
                            </div>
                            {filteredSeries.length > visibleSeries.length && (
                              <p className="text-[10.5px] text-emerald-700">
                                Đang hiển thị {visibleSeries.length}/{filteredSeries.length} ký hiệu
                                — nhập thêm ký tự vào ô lọc để tìm nhanh.
                              </p>
                            )}
                          </div>
                        )
                      })()}
                    </div>
                  )}
                </div>
              </div>
            )}

            {invoiceSettingsForm.provider !== 'internal' &&
              invoiceSettingsForm.provider !== 'minvoice' && (
              <div className="space-y-3 border-t border-stone-200/80 pt-3">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <div className="sm:col-span-2">
                    <label className="mb-1 block text-xs font-medium text-stone-700">
                      API Endpoint nhà cung cấp
                    </label>
                    <input
                      type="url"
                      disabled={!canEdit}
                      value={
                        isUnlocked
                          ? currentEnv.api_url
                          : currentMasked.apiUrlMasked || '••••••••'
                      }
                      onChange={(e) => updateCurrentEnv({ api_url: e.target.value })}
                      placeholder="https://api.meinvoice.vn/..."
                      className="w-full rounded-xl border border-stone-200 bg-white px-3 py-2 font-mono text-xs outline-none focus:border-emerald-600 disabled:bg-stone-50"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-stone-700">
                      Tài khoản / App ID
                    </label>
                    <input
                      type="text"
                      disabled={!canEdit}
                      value={
                        isUnlocked
                          ? currentEnv.username
                          : currentMasked.usernameMasked || '••••••••'
                      }
                      onChange={(e) => updateCurrentEnv({ username: e.target.value })}
                      placeholder="Username / AppID"
                      className="w-full rounded-xl border border-stone-200 bg-white px-3 py-2 text-xs outline-none focus:border-emerald-600 disabled:bg-stone-50"
                    />
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-stone-600">
                  <label className="inline-flex items-center gap-2">
                    <input
                      type="checkbox"
                      disabled={!canEdit}
                      checked={invoiceSettingsForm.provider_is_sandbox}
                      onChange={(e) =>
                        setInvoiceSettingsForm({
                          ...invoiceSettingsForm,
                          provider_is_sandbox: e.target.checked,
                        })
                      }
                      className="h-4 w-4 rounded border-stone-300 text-emerald-700 focus:ring-emerald-600"
                    />
                    <span>Chạy ở chế độ thử nghiệm (Sandbox)</span>
                  </label>
                  <span className="text-[11px] text-stone-500">
                    * Khung kết nối chờ tích hợp nhà cung cấp này.
                  </span>
                </div>
              </div>
            )}
          </div>

          {canEdit && (
            <div>
              <button
                type="submit"
                disabled={savingInvoiceSettings}
                className="inline-flex items-center gap-2 rounded-xl bg-emerald-700 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-emerald-800 disabled:opacity-60"
              >
                <Save className="h-4 w-4" />
                {savingInvoiceSettings ? 'Đang mã hóa & lưu...' : 'Lưu'}
              </button>
            </div>
          )}
        </form>
      </section>
    </div>
  )
}
