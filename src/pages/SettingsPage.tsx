import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import {
  CheckCircle2,
  Eye,
  EyeOff,
  PlugZap,
  Receipt,
  RefreshCw,
  Save,
} from 'lucide-react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../contexts/AuthContext'
import {
  INVOICE_PROVIDERS,
  INVOICE_TYPES,
  MINVOICE_ISSUE_MODES,
  VAT_RATES,
  resolveMinvoiceBaseUrl,
} from '../lib/invoiceUtils'
import {
  saveMinvoiceCredentials,
  testMinvoiceConnection,
  type MinvoiceSeriesItem,
} from '../lib/minvoiceClient'
import { VIETNAM_BANKS, resolveBankBin } from '../lib/vietQr'

interface SettingsPageProps {
  onNotify: (message: string, type?: 'success' | 'error') => void
}

export function SettingsPage({ onNotify }: SettingsPageProps) {
  const { profile } = useAuth()
  const isManager = profile?.role === 'Quản lý'

  // E-Invoice & Provider settings
  const [invoiceSettingsId, setInvoiceSettingsId] = useState<number | null>(null)
  const [savingInvoiceSettings, setSavingInvoiceSettings] = useState(false)
  const [minvoicePassword, setMinvoicePassword] = useState('')
  const [showMinvoicePassword, setShowMinvoicePassword] = useState(false)
  const [testingMinvoice, setTestingMinvoice] = useState(false)
  const [minvoiceSeriesList, setMinvoiceSeriesList] = useState<MinvoiceSeriesItem[]>([])
  const [minvoiceSeriesFilter, setMinvoiceSeriesFilter] = useState('26')
  const [minvoiceTestResult, setMinvoiceTestResult] = useState<{
    ok: boolean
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
    provider_api_url: '',
    provider_username: '',
    provider_branch_code: 'VP',
    provider_issue_mode: 'save_sign',
    provider_template_code: '',
    provider_is_sandbox: true,
    provider_has_password: false,
    provider_last_tested_at: null as string | null,
  })

  useEffect(() => {
    let active = true
    supabase
      .from('clinic_invoice_settings')
      .select('*')
      .maybeSingle()
      .then(({ data }) => {
        if (!active || !data) return
        setInvoiceSettingsId(data.id)
        setInvoiceSettingsForm({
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
          provider_api_url: data.provider_api_url ?? '',
          provider_username: data.provider_username ?? '',
          provider_branch_code: data.provider_branch_code || 'VP',
          provider_issue_mode: data.provider_issue_mode || 'save_sign',
          provider_template_code: data.provider_template_code ?? '',
          provider_is_sandbox: data.provider_is_sandbox,
          provider_has_password: Boolean(data.provider_has_password),
          provider_last_tested_at: data.provider_last_tested_at ?? null,
        })
      })
    return () => {
      active = false
    }
  }, [])

  const handleSaveInvoiceSettings = async (e: FormEvent) => {
    e.preventDefault()
    if (!isManager) {
      onNotify('Chỉ tài khoản Quản lý mới có quyền cập nhật cấu hình hóa đơn điện tử.', 'error')
      return
    }
    setSavingInvoiceSettings(true)
    try {
      const payload = {
        seller_name: invoiceSettingsForm.seller_name.trim() || 'Phòng chẩn trị YHCT Minh Quân',
        seller_tax_code: invoiceSettingsForm.seller_tax_code.trim() || null,
        seller_address: invoiceSettingsForm.seller_address.trim() || null,
        seller_phone: invoiceSettingsForm.seller_phone.trim() || null,
        seller_email: invoiceSettingsForm.seller_email.trim() || null,
        bank_account: invoiceSettingsForm.bank_account.trim() || null,
        bank_name: invoiceSettingsForm.bank_name.trim() || null,
        invoice_type: invoiceSettingsForm.invoice_type,
        invoice_series: invoiceSettingsForm.invoice_series.trim().toUpperCase() || '1C26MMQ',
        next_invoice_number: Math.max(1, Number(invoiceSettingsForm.next_invoice_number) || 1),
        default_vat_rate: invoiceSettingsForm.default_vat_rate,
        provider: invoiceSettingsForm.provider,
        provider_api_url: invoiceSettingsForm.provider_api_url.trim() || null,
        provider_username: invoiceSettingsForm.provider_username.trim() || null,
        provider_branch_code: invoiceSettingsForm.provider_branch_code.trim() || 'VP',
        provider_issue_mode:
          invoiceSettingsForm.provider_issue_mode === 'save_draft' ? 'save_draft' : 'save_sign',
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

      if (invoiceSettingsForm.provider === 'minvoice' && minvoicePassword.trim()) {
        const credRes = await saveMinvoiceCredentials(minvoicePassword.trim(), false)
        setMinvoicePassword('')
        setInvoiceSettingsForm((prev) => ({
          ...prev,
          provider_has_password: credRes.hasPassword,
        }))
      }

      onNotify('Đã lưu cấu hình Hóa đơn điện tử thành công.')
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
    if (!isManager) {
      onNotify('Chỉ tài khoản Quản lý mới có quyền kiểm tra kết nối M-Invoice.', 'error')
      return
    }
    if (!invoiceSettingsForm.provider_username.trim()) {
      onNotify('Vui lòng nhập Tên đăng nhập API M-Invoice trước khi kiểm tra.', 'error')
      return
    }
    if (!minvoicePassword.trim() && !invoiceSettingsForm.provider_has_password) {
      onNotify('Vui lòng nhập Mật khẩu API M-Invoice để kiểm tra kết nối.', 'error')
      return
    }

    setTestingMinvoice(true)
    setMinvoiceTestResult(null)
    try {
      const res = await testMinvoiceConnection({
        isSandbox: invoiceSettingsForm.provider_is_sandbox,
        apiUrl: invoiceSettingsForm.provider_api_url.trim() || undefined,
        taxCode: invoiceSettingsForm.seller_tax_code.trim() || undefined,
        username: invoiceSettingsForm.provider_username.trim(),
        password: minvoicePassword.trim() || undefined,
        branchCode: invoiceSettingsForm.provider_branch_code.trim() || 'VP',
      })
      setMinvoiceSeriesList(res.series ?? [])
      setMinvoiceTestResult({ ok: true, message: res.message || 'Kết nối M-Invoice thành công!' })
      setInvoiceSettingsForm((prev) => ({
        ...prev,
        provider_last_tested_at: new Date().toISOString(),
      }))
      onNotify(res.message || 'Kết nối M-Invoice 2.0 thành công!')
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Không thể kết nối M-Invoice.'
      setMinvoiceTestResult({ ok: false, message: msg })
      onNotify(msg, 'error')
    } finally {
      setTestingMinvoice(false)
    }
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      {/* Electronic Invoice & Provider Settings */}
      <section className="rounded-2xl bg-white p-6 shadow-xs ring-1 ring-stone-200/80">
        <div className="mb-5 flex flex-col justify-between gap-2 sm:flex-row sm:items-center">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-sky-50 text-sky-700">
              <Receipt className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-stone-900">
                Cấu hình Hóa đơn điện tử &amp; Nhà cung cấp
              </h2>
              <p className="text-xs text-stone-500">
                Thông tin đơn vị xuất HĐĐT (NĐ123/TT78/NĐ70) và tích hợp trực tiếp API M-Invoice 2.0
              </p>
            </div>
          </div>
          {!isManager && (
            <span className="inline-flex shrink-0 items-center rounded-full bg-stone-100 px-3 py-1 text-xs font-medium text-stone-600">
              Chỉ Quản lý được chỉnh sửa
            </span>
          )}
        </div>

        <form onSubmit={handleSaveInvoiceSettings} className="space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-stone-700">
                Tên đơn vị phát hành hóa đơn
              </label>
              <input
                type="text"
                disabled={!isManager}
                value={invoiceSettingsForm.seller_name}
                onChange={(e) =>
                  setInvoiceSettingsForm({ ...invoiceSettingsForm, seller_name: e.target.value })
                }
                className="w-full rounded-xl border border-stone-200 px-3.5 py-2 text-sm outline-none focus:border-emerald-600 disabled:bg-stone-50 disabled:text-stone-600"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-stone-700">
                Mã số thuế phòng khám
              </label>
              <input
                type="text"
                disabled={!isManager}
                value={invoiceSettingsForm.seller_tax_code}
                onChange={(e) =>
                  setInvoiceSettingsForm({
                    ...invoiceSettingsForm,
                    seller_tax_code: e.target.value,
                  })
                }
                placeholder="VD: 0101234567"
                className="w-full rounded-xl border border-stone-200 px-3.5 py-2 font-mono text-sm outline-none focus:border-emerald-600 disabled:bg-stone-50 disabled:text-stone-600"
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
                disabled={!isManager}
                value={invoiceSettingsForm.seller_address}
                onChange={(e) =>
                  setInvoiceSettingsForm({ ...invoiceSettingsForm, seller_address: e.target.value })
                }
                placeholder="Số nhà, đường, phường/xã, quận/huyện, tỉnh/thành phố"
                className="w-full rounded-xl border border-stone-200 px-3.5 py-2 text-sm outline-none focus:border-emerald-600 disabled:bg-stone-50 disabled:text-stone-600"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-stone-700">
                Điện thoại đơn vị
              </label>
              <input
                type="tel"
                disabled={!isManager}
                value={invoiceSettingsForm.seller_phone}
                onChange={(e) =>
                  setInvoiceSettingsForm({ ...invoiceSettingsForm, seller_phone: e.target.value })
                }
                className="w-full rounded-xl border border-stone-200 px-3.5 py-2 text-sm outline-none focus:border-emerald-600 disabled:bg-stone-50 disabled:text-stone-600"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-stone-700">
                Email trên hóa đơn
              </label>
              <input
                type="email"
                disabled={!isManager}
                value={invoiceSettingsForm.seller_email}
                onChange={(e) =>
                  setInvoiceSettingsForm({ ...invoiceSettingsForm, seller_email: e.target.value })
                }
                placeholder="email@phongkham.vn"
                className="w-full rounded-xl border border-stone-200 px-3.5 py-2 text-sm outline-none focus:border-emerald-600 disabled:bg-stone-50 disabled:text-stone-600"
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
                disabled={!isManager}
                value={invoiceSettingsForm.bank_account}
                onChange={(e) =>
                  setInvoiceSettingsForm({ ...invoiceSettingsForm, bank_account: e.target.value })
                }
                placeholder="VD: 1903xxxxxxxx"
                className="w-full rounded-xl border border-stone-200 px-3.5 py-2 font-mono text-sm outline-none focus:border-emerald-600 disabled:bg-stone-50 disabled:text-stone-600"
              />
            </div>
            <div>
              <div className="mb-1 flex items-center justify-between gap-2">
                <label className="block text-xs font-medium text-stone-700">
                  Tên ngân hàng (dùng cho mã VietQR)
                </label>
                {invoiceSettingsForm.bank_name.trim() && (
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
                disabled={!isManager}
                value={invoiceSettingsForm.bank_name}
                onChange={(e) =>
                  setInvoiceSettingsForm({ ...invoiceSettingsForm, bank_name: e.target.value })
                }
                placeholder="Chọn hoặc nhập tên ngân hàng (VD: Vietcombank)"
                className="w-full rounded-xl border border-stone-200 px-3.5 py-2 text-sm outline-none focus:border-emerald-600 disabled:bg-stone-50 disabled:text-stone-600"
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

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-4">
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-medium text-stone-700">
                Loại hóa đơn mặc định
              </label>
              <select
                disabled={!isManager}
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
                className="w-full rounded-xl border border-stone-200 bg-white px-3 py-2 text-sm outline-none focus:border-emerald-600 disabled:bg-stone-50 disabled:text-stone-600"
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
                disabled={!isManager}
                value={invoiceSettingsForm.invoice_series}
                onChange={(e) =>
                  setInvoiceSettingsForm({
                    ...invoiceSettingsForm,
                    invoice_series: e.target.value.toUpperCase(),
                  })
                }
                placeholder="2C26TMQ"
                className="w-full rounded-xl border border-stone-200 px-3 py-2 font-mono text-sm uppercase outline-none focus:border-emerald-600 disabled:bg-stone-50 disabled:text-stone-600"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-stone-700">Số HĐ kế tiếp</label>
              <input
                type="number"
                min="1"
                disabled={!isManager}
                value={invoiceSettingsForm.next_invoice_number}
                onChange={(e) =>
                  setInvoiceSettingsForm({
                    ...invoiceSettingsForm,
                    next_invoice_number: e.target.value,
                  })
                }
                className="w-full rounded-xl border border-stone-200 px-3 py-2 font-mono text-sm outline-none focus:border-emerald-600 disabled:bg-stone-50 disabled:text-stone-600"
              />
            </div>
          </div>

          {/* Provider Integration Frame */}
          <div className="space-y-3 rounded-xl border border-stone-200/80 bg-stone-50/70 p-4">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-semibold text-stone-700">
                  Nhà cung cấp Hóa đơn điện tử
                </label>
                <select
                  disabled={!isManager}
                  value={invoiceSettingsForm.provider}
                  onChange={(e) =>
                    setInvoiceSettingsForm({ ...invoiceSettingsForm, provider: e.target.value })
                  }
                  className="w-full rounded-xl border border-stone-200 bg-white px-3 py-2 text-sm outline-none focus:border-emerald-600 disabled:bg-stone-50 disabled:text-stone-600"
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
                  Thuế suất mặc định (cho mẫu 1C)
                </label>
                <select
                  disabled={!isManager}
                  value={invoiceSettingsForm.default_vat_rate}
                  onChange={(e) =>
                    setInvoiceSettingsForm({
                      ...invoiceSettingsForm,
                      default_vat_rate: e.target.value,
                    })
                  }
                  className="w-full rounded-xl border border-stone-200 bg-white px-3 py-2 text-sm outline-none focus:border-emerald-600 disabled:bg-stone-50 disabled:text-stone-600"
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
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="inline-flex rounded-xl border border-stone-200 bg-white p-0.5 text-xs">
                    <button
                      type="button"
                      disabled={!isManager}
                      onClick={() =>
                        setInvoiceSettingsForm({
                          ...invoiceSettingsForm,
                          provider_is_sandbox: true,
                        })
                      }
                      className={`rounded-lg px-3 py-1.5 font-semibold transition ${
                        invoiceSettingsForm.provider_is_sandbox
                          ? 'bg-amber-100 text-amber-900'
                          : 'text-stone-600 hover:bg-stone-50'
                      }`}
                    >
                      Môi trường Test (Sandbox)
                    </button>
                    <button
                      type="button"
                      disabled={!isManager}
                      onClick={() =>
                        setInvoiceSettingsForm({
                          ...invoiceSettingsForm,
                          provider_is_sandbox: false,
                        })
                      }
                      className={`rounded-lg px-3 py-1.5 font-semibold transition ${
                        !invoiceSettingsForm.provider_is_sandbox
                          ? 'bg-emerald-700 text-white'
                          : 'text-stone-600 hover:bg-stone-50'
                      }`}
                    >
                      Môi trường Thật (Production)
                    </button>
                  </div>
                  <span className="font-mono text-[11px] text-stone-500">
                    Domain API:{' '}
                    <strong className="text-stone-800">
                      {resolveMinvoiceBaseUrl(
                        invoiceSettingsForm.provider_api_url,
                        invoiceSettingsForm.provider_is_sandbox,
                        invoiceSettingsForm.seller_tax_code
                      )}
                    </strong>
                  </span>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <div>
                    <label className="mb-1 block text-xs font-medium text-stone-700">
                      Tên đăng nhập M-Invoice <span className="text-rose-500">*</span>
                    </label>
                    <input
                      type="text"
                      disabled={!isManager}
                      autoComplete="off"
                      value={invoiceSettingsForm.provider_username}
                      onChange={(e) =>
                        setInvoiceSettingsForm({
                          ...invoiceSettingsForm,
                          provider_username: e.target.value,
                        })
                      }
                      placeholder="Username do M-Invoice cấp"
                      className="w-full rounded-xl border border-stone-200 bg-white px-3 py-2 text-xs outline-none focus:border-emerald-600 disabled:bg-stone-50"
                    />
                  </div>
                  <div>
                    <div className="mb-1 flex items-center justify-between gap-1">
                      <label className="block text-xs font-medium text-stone-700">
                        Mật khẩu API M-Invoice
                      </label>
                      {invoiceSettingsForm.provider_has_password && (
                        <span className="rounded-full bg-emerald-50 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700">
                          Đã lưu
                        </span>
                      )}
                    </div>
                    <div className="relative">
                      <input
                        type={showMinvoicePassword ? 'text' : 'password'}
                        disabled={!isManager}
                        autoComplete="new-password"
                        value={minvoicePassword}
                        onChange={(e) => setMinvoicePassword(e.target.value)}
                        placeholder={
                          invoiceSettingsForm.provider_has_password
                            ? '•••••••• (để trống nếu giữ nguyên)'
                            : 'Nhập mật khẩu API M-Invoice'
                        }
                        className="w-full rounded-xl border border-stone-200 bg-white py-2 pl-3 pr-9 text-xs outline-none focus:border-emerald-600 disabled:bg-stone-50"
                      />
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
                    </div>
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-stone-700">
                      Mã đơn vị cơ sở (ma_dvcs)
                    </label>
                    <input
                      type="text"
                      disabled={!isManager}
                      value={invoiceSettingsForm.provider_branch_code}
                      onChange={(e) =>
                        setInvoiceSettingsForm({
                          ...invoiceSettingsForm,
                          provider_branch_code: e.target.value,
                        })
                      }
                      placeholder="VP"
                      className="w-full rounded-xl border border-stone-200 bg-white px-3 py-2 font-mono text-xs uppercase outline-none focus:border-emerald-600 disabled:bg-stone-50"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-xs font-medium text-stone-700">
                      Chế độ phát hành mặc định
                    </label>
                    <select
                      disabled={!isManager}
                      value={invoiceSettingsForm.provider_issue_mode}
                      onChange={(e) =>
                        setInvoiceSettingsForm({
                          ...invoiceSettingsForm,
                          provider_issue_mode: e.target.value,
                        })
                      }
                      className="w-full rounded-xl border border-stone-200 bg-white px-3 py-2 text-xs outline-none focus:border-emerald-600 disabled:bg-stone-50"
                    >
                      {MINVOICE_ISSUE_MODES.map((m) => (
                        <option key={m.value} value={m.value}>
                          {m.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-stone-700">
                      Custom API Endpoint (tùy chọn — để trống dùng mặc định)
                    </label>
                    <input
                      type="url"
                      disabled={!isManager}
                      value={invoiceSettingsForm.provider_api_url}
                      onChange={(e) =>
                        setInvoiceSettingsForm({
                          ...invoiceSettingsForm,
                          provider_api_url: e.target.value,
                        })
                      }
                      placeholder={
                        invoiceSettingsForm.provider_is_sandbox
                          ? 'https://0106026495-999.minvoice.site'
                          : 'https://0319341967.minvoice.app'
                      }
                      className="w-full rounded-xl border border-stone-200 bg-white px-3 py-2 font-mono text-xs outline-none focus:border-emerald-600 disabled:bg-stone-50"
                    />
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <div className="flex flex-wrap items-center gap-2">
                    {isManager && (
                      <button
                        type="button"
                        disabled={testingMinvoice}
                        onClick={() => void handleTestMinvoiceConnection()}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-sky-200 bg-sky-50 px-3.5 py-2 text-xs font-semibold text-sky-800 transition hover:bg-sky-100 disabled:opacity-60"
                      >
                        {testingMinvoice ? (
                          <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <PlugZap className="h-3.5 w-3.5" />
                        )}
                        {testingMinvoice
                          ? 'Đang kiểm tra kết nối...'
                          : 'Kiểm tra kết nối & Tải ký hiệu'}
                      </button>
                    )}
                    {invoiceSettingsForm.provider_last_tested_at && (
                      <span className="inline-flex items-center gap-1 text-[11px] text-emerald-700">
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        Đã kết nối thành công gần nhất:{' '}
                        {new Date(invoiceSettingsForm.provider_last_tested_at).toLocaleString('vi-VN')}
                      </span>
                    )}
                  </div>
                  <span className="text-[11px] text-stone-500">
                    Mật khẩu API được mã hóa trong Supabase Vault, không gửi về trình duyệt.
                    {invoiceSettingsForm.provider_is_sandbox && (
                      <>
                        {' '}•{' '}
                        <a
                          href="https://staging.minvoice.com.vn/#/"
                          target="_blank"
                          rel="noreferrer"
                          className="font-semibold text-sky-700 underline hover:text-sky-900"
                        >
                          Mở Portal Test M-Invoice
                        </a>
                      </>
                    )}
                  </span>
                </div>

                {minvoiceTestResult && (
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
                              Bấm vào ký hiệu để áp dụng ({filteredSeries.length}/{minvoiceSeriesList.length} ký hiệu):
                            </p>
                            <input
                              type="text"
                              value={minvoiceSeriesFilter}
                              onChange={(e) => setMinvoiceSeriesFilter(e.target.value)}
                              placeholder="Lọc ký hiệu (VD: 1C26, 2C26, MMQ)..."
                              className="w-56 rounded-lg border border-emerald-300 bg-white px-2.5 py-1 font-mono text-[11px] text-stone-800 outline-none focus:border-emerald-600"
                            />
                          </div>
                          <div className="flex max-h-44 flex-wrap gap-1.5 overflow-y-auto rounded-lg border border-emerald-200/70 bg-white/70 p-2">
                            {visibleSeries.length === 0 ? (
                              <span className="text-[11px] italic text-stone-500">
                                Không tìm thấy ký hiệu khớp "{minvoiceSeriesFilter}".
                              </span>
                            ) : (
                              visibleSeries.map((s, idx) => {
                                const code = s.khhdon || s.value
                                const isSelected =
                                  invoiceSettingsForm.invoice_series.toUpperCase() ===
                                  code.toUpperCase()
                                return (
                                  <button
                                    key={`${code}-${idx}`}
                                    type="button"
                                    onClick={() => {
                                      const nextType = code.startsWith('2') ? '2C' : '1C'
                                      setInvoiceSettingsForm((prev) => ({
                                        ...prev,
                                        invoice_type: nextType,
                                        invoice_series: code.toUpperCase(),
                                      }))
                                      onNotify(
                                        `Đã chọn ký hiệu ${code} (${s.invoiceTypeName || nextType}).`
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
                              Đang hiển thị {visibleSeries.length}/{filteredSeries.length} ký hiệu — nhập thêm ký tự vào ô lọc để tìm nhanh.
                            </p>
                          )}
                        </div>
                      )
                    })()}
                  </div>
                )}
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
                      disabled={!isManager}
                      value={invoiceSettingsForm.provider_api_url}
                      onChange={(e) =>
                        setInvoiceSettingsForm({
                          ...invoiceSettingsForm,
                          provider_api_url: e.target.value,
                        })
                      }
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
                      disabled={!isManager}
                      value={invoiceSettingsForm.provider_username}
                      onChange={(e) =>
                        setInvoiceSettingsForm({
                          ...invoiceSettingsForm,
                          provider_username: e.target.value,
                        })
                      }
                      placeholder="Username / AppID"
                      className="w-full rounded-xl border border-stone-200 bg-white px-3 py-2 text-xs outline-none focus:border-emerald-600 disabled:bg-stone-50"
                    />
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-stone-600">
                  <label className="inline-flex items-center gap-2">
                    <input
                      type="checkbox"
                      disabled={!isManager}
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

          {isManager && (
            <div>
              <button
                type="submit"
                disabled={savingInvoiceSettings}
                className="inline-flex items-center gap-2 rounded-xl bg-emerald-700 px-5 py-2.5 text-sm font-semibold text-white hover:bg-emerald-800 disabled:opacity-60"
              >
                <Save className="h-4 w-4" />
                {savingInvoiceSettings ? 'Đang lưu...' : 'Lưu'}
              </button>
            </div>
          )}
        </form>
      </section>
    </div>
  )
}
