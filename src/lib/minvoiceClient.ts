import { supabase } from './supabase'

export interface MinvoiceSeriesItem {
  id: string | null
  khhdon: string
  value: string
  invoiceForm: string
  invoiceTypeName: string
}

interface BaseProxyResponse {
  ok: boolean
  message?: string
  error?: string
}

async function callMinvoiceProxy<T extends BaseProxyResponse>(
  body: Record<string, unknown>
): Promise<T> {
  const { data, error } = await supabase.functions.invoke<T>('minvoice-proxy', {
    body,
  })

  if (error) {
    // Extract detailed JSON error from FunctionsHttpError response when present
    const ctx = (error as { context?: Response }).context
    if (ctx && typeof ctx.json === 'function') {
      try {
        const errBody = (await ctx.json()) as { error?: string; message?: string }
        if (errBody?.error) throw new Error(errBody.error)
        if (errBody?.message) throw new Error(errBody.message)
      } catch (inner) {
        if (inner instanceof Error && inner.message !== error.message) {
          throw inner
        }
      }
    }
    throw new Error(error.message || 'Không thể kết nối tới dịch vụ M-Invoice.')
  }

  if (!data || !data.ok) {
    throw new Error(data?.error || 'M-Invoice trả về lỗi không xác định.')
  }

  return data
}

export interface MinvoiceEnvMasked {
  apiUrlMasked: string
  usernameMasked: string
  branchCodeMasked: string
  issueMode: string
  invoiceType: string
  invoiceSeriesMasked: string
  hasPassword: boolean
  hasCredentials: boolean
}

export interface MinvoiceEnvUnlocked {
  apiUrl: string
  username: string
  branchCode: string
  issueMode: string
  invoiceType: string
  invoiceSeries: string
  hasPassword: boolean
  hasCredentials: boolean
}

export interface MinvoiceVaultConfigResponse {
  ok: boolean
  unlocked: boolean
  sandbox: MinvoiceEnvMasked | MinvoiceEnvUnlocked
  production: MinvoiceEnvMasked | MinvoiceEnvUnlocked
}

export interface MinvoiceEnvSaveInput {
  apiUrl?: string
  username?: string
  branchCode?: string
  issueMode?: string
  invoiceType?: string
  invoiceSeries?: string
  password?: string
  clearPassword?: boolean
}

export async function getMinvoiceVaultConfig(managerPassword?: string) {
  return callMinvoiceProxy<BaseProxyResponse & MinvoiceVaultConfigResponse>({
    action: 'get_vault_config',
    ...(managerPassword ? { managerPassword } : {}),
  })
}

export async function saveMinvoiceVaultConfig(params: {
  provider?: string
  sandbox?: MinvoiceEnvSaveInput
  production?: MinvoiceEnvSaveInput
}) {
  return callMinvoiceProxy<
    BaseProxyResponse & {
      sandbox: MinvoiceEnvMasked
      production: MinvoiceEnvMasked
      sandboxUnlocked: MinvoiceEnvUnlocked
      productionUnlocked: MinvoiceEnvUnlocked
    }
  >({
    action: 'save_vault_config',
    ...params,
  })
}

export async function getMinvoicePortalUrl() {
  return callMinvoiceProxy<BaseProxyResponse & { portalUrl: string }>({
    action: 'get_portal_url',
  })
}

export async function saveMinvoiceCredentials(password: string, clear = false) {
  return callMinvoiceProxy<BaseProxyResponse & { hasPassword: boolean }>({
    action: 'save_credentials',
    password,
    clear,
  })
}

export async function testMinvoiceConnection(params: {
  isSandbox: boolean
  apiUrl?: string
  taxCode?: string
  username?: string
  password?: string
  branchCode?: string
}) {
  return callMinvoiceProxy<
    BaseProxyResponse & {
      baseUrl: string
      isSandbox: boolean
      series: MinvoiceSeriesItem[]
    }
  >({
    action: 'test_connection',
    ...params,
  })
}

export async function publishInvoiceToMinvoice(
  invoiceId: number,
  mode?: 'save_sign' | 'save_draft'
) {
  return callMinvoiceProxy<BaseProxyResponse & { mode: string }>({
    action: 'publish_invoice',
    invoiceId,
    ...(mode ? { mode } : {}),
  })
}

export async function signInvoiceOnMinvoice(invoiceId: number) {
  return callMinvoiceProxy<BaseProxyResponse>({
    action: 'sign_invoice',
    invoiceId,
  })
}

export async function syncInvoiceWithMinvoice(invoiceId: number) {
  return callMinvoiceProxy<
    BaseProxyResponse & {
      invoice?: { status?: string; [key: string]: unknown } | null
      contentUpdated?: boolean
      itemsUpdated?: boolean
    }
  >({
    action: 'sync_invoice',
    invoiceId,
  })
}

export async function syncPendingMinvoiceBatch(includeAllRecent = false) {
  return callMinvoiceProxy<
    BaseProxyResponse & {
      checkedCount: number
      updatedCount: number
      newlyIssuedCount: number
      newlyCqtCount: number
      contentUpdatedCount?: number
    }
  >({
    action: 'sync_pending_batch',
    includeAllRecent,
  })
}

export async function deleteMinvoiceDraft(invoiceId: number) {
  return callMinvoiceProxy<BaseProxyResponse>({
    action: 'delete_draft',
    invoiceId,
  })
}

function base64ToBlob(base64: string, mimeType: string): Blob {
  const clean = base64.replace(/\s+/g, '')
  const binary = atob(clean)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i)
  }
  return new Blob([bytes], { type: mimeType })
}

export async function downloadMinvoicePdf(invoiceId: number, openInNewTab = true) {
  const res = await callMinvoiceProxy<
    BaseProxyResponse & { filename: string; pdfBase64: string }
  >({
    action: 'get_pdf',
    invoiceId,
  })

  const blob = base64ToBlob(res.pdfBase64, 'application/pdf')
  const url = URL.createObjectURL(blob)

  if (openInNewTab) {
    const win = window.open(url, '_blank', 'noopener,noreferrer')
    if (!win) {
      const link = document.createElement('a')
      link.href = url
      link.download = res.filename
      document.body.appendChild(link)
      link.click()
      document.body.removeChild(link)
    }
    setTimeout(() => URL.revokeObjectURL(url), 60_000)
  } else {
    const link = document.createElement('a')
    link.href = url
    link.download = res.filename
    document.body.appendChild(link)
    link.click()
    document.body.removeChild(link)
    URL.revokeObjectURL(url)
  }

  return res.filename
}

export async function downloadMinvoiceXml(invoiceId: number) {
  const res = await callMinvoiceProxy<
    BaseProxyResponse & { filename: string; xmlBase64: string }
  >({
    action: 'get_xml',
    invoiceId,
  })

  const blob = base64ToBlob(res.xmlBase64, 'application/xml;charset=utf-8')
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = res.filename
  document.body.appendChild(link)
  link.click()
  document.body.removeChild(link)
  URL.revokeObjectURL(url)

  return res.filename
}
