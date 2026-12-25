import { useCallback, useEffect, useState } from 'react'
import {
  AlertCircle,
  CalendarClock,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Cloud,
  CloudOff,
  CloudUpload,
  Copy,
  DatabaseBackup,
  Download,
  ExternalLink,
  FolderOpen,
  Lock,
  Plus,
  RefreshCw,
  Save,
  ShieldCheck,
  Trash2,
  Wifi,
} from 'lucide-react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../contexts/AuthContext'
import { DEFAULT_PAGE_SIZE, PaginationBar, usePagination } from '../components/PaginationBar'
import { formatDateTime } from '../lib/format'

interface BackupsPageProps {
  onNotify: (message: string, type?: 'success' | 'error') => void
}

interface BackupSummaryRow {
  id: number
  clinic_id: number
  backup_type: string
  status: string
  created_by: string | null
  created_by_name: string | null
  record_counts: Record<string, number> | null
  size_bytes: number
  checksum_sha256: string
  notes: string | null
  created_at: string
  gdrive_status: string
  gdrive_file_id: string | null
  gdrive_file_name: string | null
  gdrive_file_url: string | null
  gdrive_synced_at: string | null
  gdrive_error: string | null
}

interface GDriveBackupConfig {
  clinic_id: number
  enabled: boolean
  google_account: string
  folder_name: string
  folder_id: string
  folder_url: string
  retention_days: number
  has_webhook_url: boolean
  webhook_url_masked: string
  webhook_token: string
  last_test_at: string | null
  last_test_status: string | null
  last_test_message: string | null
  updated_at: string | null
}

const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL as string
const SUPABASE_KEY = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string

async function callBackupGDriveApi<T = Record<string, unknown>>(
  payload: Record<string, unknown>
): Promise<T> {
  const {
    data: { session },
  } = await supabase.auth.getSession()
  if (!session?.access_token) {
    throw new Error('Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.')
  }

  const res = await fetch(`${SUPABASE_URL}/functions/v1/backup-to-gdrive`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${session.access_token}`,
      apikey: SUPABASE_KEY,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(payload),
  })

  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>
  if (!res.ok || data.error) {
    throw new Error(String(data.error || `Lỗi kết nối máy chủ (HTTP ${res.status}).`))
  }
  return data as T
}

function buildAppsScriptSnippet(folderId: string, secretToken: string): string {
  const safeFolder = folderId || '1Rd8VuGz2RDQxMQ3glzdVCWeVBZQc5rTK'
  const safeSecret = secretToken || 'THAY_BANG_MA_BI_MAT'
  return `const BACKUP_SECRET = '${safeSecret}';
const DEFAULT_FOLDER_ID = '${safeFolder}';

function doPost(e) {
  try {
    const body = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    if (!body.secret || body.secret !== BACKUP_SECRET) {
      return jsonOut({ ok: false, error: 'Unauthorized: Sai mã bảo mật' });
    }

    const folderId = body.folder_id || DEFAULT_FOLDER_ID;
    const folder = DriveApp.getFolderById(folderId);

    if (body.action === 'ping') {
      return jsonOut({
        ok: true,
        folderId: folder.getId(),
        folderName: folder.getName(),
        account: Session.getActiveUser().getEmail() || ''
      });
    }

    if (body.action === 'upload') {
      const fileName = body.file_name || ('Backup_' + Date.now() + '.json');
      const content = typeof body.content === 'string'
        ? body.content
        : JSON.stringify(body.content || {}, null, 2);

      const file = folder.createFile(fileName, content, 'application/json');

      const retentionDays = Number(body.retention_days || 30);
      if (retentionDays >= 7) {
        const cutoff = Date.now() - retentionDays * 24 * 60 * 60 * 1000;
        const files = folder.getFiles();
        while (files.hasNext()) {
          const f = files.next();
          if (f.getName().indexOf('Backup_') === 0 && f.getDateCreated().getTime() < cutoff) {
            f.setTrashed(true);
          }
        }
      }

      return jsonOut({
        ok: true,
        fileId: file.getId(),
        fileName: file.getName(),
        fileUrl: file.getUrl()
      });
    }

    return jsonOut({ ok: false, error: 'Action không hợp lệ' });
  } catch (err) {
    return jsonOut({ ok: false, error: String(err && err.message ? err.message : err) });
  }
}

function jsonOut(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}`
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B'
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`
}

export function BackupsPage({ onNotify }: BackupsPageProps) {
  const { isManager, clinic } = useAuth()
  const [backups, setBackups] = useState<BackupSummaryRow[]>([])
  const [loading, setLoading] = useState(true)
  const [creating, setCreating] = useState(false)
  const [downloadingId, setDownloadingId] = useState<number | null>(null)
  const [uploadingId, setUploadingId] = useState<number | null>(null)
  const [deletingId, setDeletingId] = useState<number | null>(null)
  const [manualNote, setManualNote] = useState('')

  // Google Drive sync state
  const [gdriveConfig, setGdriveConfig] = useState<GDriveBackupConfig | null>(null)
  const [loadingGdrive, setLoadingGdrive] = useState(true)
  const [gdrivePanelOpen, setGdrivePanelOpen] = useState(false)
  const [gdriveEnabled, setGdriveEnabled] = useState(false)
  const [gdriveAccount, setGdriveAccount] = useState('phongkham.yhct.minhquan@gmail.com')
  const [gdriveFolderName, setGdriveFolderName] = useState('Sao lưu DL')
  const [gdriveFolderUrl, setGdriveFolderUrl] = useState(
    'https://drive.google.com/drive/u/2/folders/1Rd8VuGz2RDQxMQ3glzdVCWeVBZQc5rTK'
  )
  const [gdriveWebhookInput, setGdriveWebhookInput] = useState('')
  const [gdriveRetentionDays, setGdriveRetentionDays] = useState(30)
  const [savingGdrive, setSavingGdrive] = useState(false)
  const [testingGdrive, setTestingGdrive] = useState(false)

  const loadBackups = useCallback(async () => {
    if (!isManager) {
      setLoading(false)
      return
    }
    setLoading(true)
    const { data, error } = await supabase
      .from('clinic_backups')
      .select(
        'id, clinic_id, backup_type, status, created_by, created_by_name, record_counts, size_bytes, checksum_sha256, notes, created_at, gdrive_status, gdrive_file_id, gdrive_file_name, gdrive_file_url, gdrive_synced_at, gdrive_error'
      )
      .order('created_at', { ascending: false })
      .limit(100)

    if (error) {
      onNotify(`Không thể tải danh sách bản sao lưu: ${error.message}`, 'error')
    } else {
      setBackups((data as unknown as BackupSummaryRow[]) ?? [])
    }
    setLoading(false)
  }, [isManager, onNotify])

  const loadGDriveConfig = useCallback(async () => {
    if (!isManager) {
      setLoadingGdrive(false)
      return
    }
    setLoadingGdrive(true)
    try {
      const res = await callBackupGDriveApi<{ ok: boolean; config: GDriveBackupConfig }>({
        action: 'get_config',
      })
      if (res.config) {
        setGdriveConfig(res.config)
        setGdriveEnabled(res.config.enabled)
        setGdriveAccount(res.config.google_account)
        setGdriveFolderName(res.config.folder_name)
        setGdriveFolderUrl(res.config.folder_url)
        setGdriveRetentionDays(res.config.retention_days || 30)
        // Auto-expand setup panel when webhook URL is not yet configured
        if (!res.config.has_webhook_url) {
          setGdrivePanelOpen(true)
        }
      }
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : 'Không thể tải cấu hình Google Drive.',
        'error'
      )
    } finally {
      setLoadingGdrive(false)
    }
  }, [isManager, onNotify])

  useEffect(() => {
    void loadBackups()
    void loadGDriveConfig()
  }, [loadBackups, loadGDriveConfig])

  const handleSaveGDriveConfig = async () => {
    setSavingGdrive(true)
    try {
      const willEnable =
        gdriveWebhookInput.trim() !== '' && !gdriveConfig?.has_webhook_url
          ? true
          : gdriveEnabled
      const res = await callBackupGDriveApi<{ ok: boolean; config: GDriveBackupConfig }>({
        action: 'save_config',
        enabled: willEnable,
        google_account: gdriveAccount.trim(),
        folder_name: gdriveFolderName.trim(),
        folder_url: gdriveFolderUrl.trim(),
        webhook_url: gdriveWebhookInput.trim(),
        retention_days: gdriveRetentionDays,
      })
      setGdriveConfig(res.config)
      setGdriveEnabled(res.config.enabled)
      setGdriveWebhookInput('')
      onNotify('Đã lưu cấu hình đồng bộ Google Drive (mã hóa trong Supabase Vault).')
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : 'Không thể lưu cấu hình Google Drive.',
        'error'
      )
    } finally {
      setSavingGdrive(false)
    }
  }

  const handleTestGDriveConnection = async () => {
    setTestingGdrive(true)
    try {
      // If user just pasted a new URL without clicking Save first, save it automatically
      if (gdriveWebhookInput.trim()) {
        const saved = await callBackupGDriveApi<{ ok: boolean; config: GDriveBackupConfig }>({
          action: 'save_config',
          enabled: true,
          google_account: gdriveAccount.trim(),
          folder_name: gdriveFolderName.trim(),
          folder_url: gdriveFolderUrl.trim(),
          webhook_url: gdriveWebhookInput.trim(),
          retention_days: gdriveRetentionDays,
        })
        setGdriveConfig(saved.config)
        setGdriveEnabled(saved.config.enabled)
        setGdriveWebhookInput('')
      }

      const res = await callBackupGDriveApi<{ ok: boolean; message: string }>({
        action: 'test_connection',
      })
      onNotify(res.message || 'Kết nối Google Drive thành công!')
      await loadGDriveConfig()
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : 'Kiểm tra kết nối Google Drive thất bại.',
        'error'
      )
      await loadGDriveConfig()
    } finally {
      setTestingGdrive(false)
    }
  }

  const handleCopyAppsScript = async () => {
    if (!gdriveConfig) return
    const code = buildAppsScriptSnippet(gdriveConfig.folder_id, gdriveConfig.webhook_token)
    try {
      await navigator.clipboard.writeText(code)
      onNotify('Đã sao chép mã Google Apps Script (đã gắn sẵn Folder ID & mã bảo mật).')
    } catch {
      onNotify('Không thể tự sao chép, vui lòng bôi đen đoạn mã và copy thủ công.', 'error')
    }
  }

  const handleUploadBackupToDrive = async (backupId: number, silentSuccess = false) => {
    setUploadingId(backupId)
    try {
      const res = await callBackupGDriveApi<{
        ok: boolean
        file_name: string
        file_url: string | null
      }>({
        action: 'upload_backup',
        backup_id: backupId,
      })
      if (!silentSuccess) {
        onNotify(`Đã lưu file ${res.file_name} lên Google Drive thành công!`)
      }
      await loadBackups()
      return true
    } catch (err) {
      onNotify(
        err instanceof Error
          ? `Tải lên Google Drive thất bại: ${err.message}`
          : 'Không thể tải bản sao lưu lên Google Drive.',
        'error'
      )
      await loadBackups()
      return false
    } finally {
      setUploadingId(null)
    }
  }

  const handleCreateManualBackup = async () => {
    setCreating(true)
    try {
      const { data, error } = await supabase.rpc('create_clinic_backup', {
        p_notes: manualNote.trim() || 'Sao lưu thủ công bởi Quản lý',
      })
      if (error) throw error
      setManualNote('')
      const createdId = Number((data as { id?: number } | null)?.id ?? 0)

      if (createdId > 0 && gdriveConfig?.enabled && gdriveConfig?.has_webhook_url) {
        const uploaded = await handleUploadBackupToDrive(createdId, true)
        if (uploaded) {
          onNotify(
            `Đã tạo bản sao lưu #${createdId} và tự động lưu file JSON lên Google Drive (${gdriveConfig.folder_name})!`
          )
        }
      } else {
        onNotify('Đã tạo bản sao lưu toàn bộ dữ liệu phòng khám thành công!')
        await loadBackups()
      }
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : 'Không thể tạo bản sao lưu dữ liệu.',
        'error'
      )
    } finally {
      setCreating(false)
    }
  }

  const handleDownloadBackup = async (row: BackupSummaryRow) => {
    setDownloadingId(row.id)
    try {
      const { data, error } = await supabase
        .from('clinic_backups')
        .select('payload, checksum_sha256, created_at')
        .eq('id', row.id)
        .single()
      if (error || !data) throw error ?? new Error('Không tìm thấy dữ liệu bản sao lưu.')

      const blob = new Blob([JSON.stringify(data.payload, null, 2)], {
        type: 'application/json;charset=utf-8',
      })
      const url = URL.createObjectURL(blob)
      const dt = new Date(row.created_at)
      const ymd = `${dt.getFullYear()}${String(dt.getMonth() + 1).padStart(2, '0')}${String(
        dt.getDate()
      ).padStart(2, '0')}_${String(dt.getHours()).padStart(2, '0')}${String(
        dt.getMinutes()
      ).padStart(2, '0')}`
      const code = (clinic?.code || 'MINHQUAN').replace(/[^A-Za-z0-9_-]/g, '')
      const link = document.createElement('a')
      link.href = url
      link.download = `Backup_${code}_${ymd}_#${row.id}.json`
      document.body.appendChild(link)
      link.click()
      document.body.removeChild(link)
      URL.revokeObjectURL(url)
      onNotify(`Đã tải xuống bản sao lưu #${row.id} (SHA-256: ${row.checksum_sha256.slice(0, 12)}...).`)
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : 'Không thể tải xuống file sao lưu.',
        'error'
      )
    } finally {
      setDownloadingId(null)
    }
  }

  const handleDeleteBackup = async (row: BackupSummaryRow) => {
    if (
      !window.confirm(
        `Xác nhận xóa bản sao lưu #${row.id} (${formatDateTime(row.created_at)})? Thao tác này không ảnh hưởng đến dữ liệu khám chữa bệnh hiện tại.`
      )
    ) {
      return
    }
    setDeletingId(row.id)
    try {
      const { error } = await supabase.from('clinic_backups').delete().eq('id', row.id)
      if (error) throw error
      onNotify(`Đã xóa bản sao lưu #${row.id}.`)
      await loadBackups()
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Không thể xóa bản sao lưu.', 'error')
    } finally {
      setDeletingId(null)
    }
  }

  const { page, setPage, totalPages, pageItems } = usePagination(backups, DEFAULT_PAGE_SIZE, '')

  if (!isManager) {
    return (
      <div className="mx-auto max-w-2xl">
        <section className="rounded-2xl bg-white p-8 text-center shadow-xs ring-1 ring-stone-200/80">
          <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-rose-50 text-rose-600">
            <Lock className="h-6 w-6" />
          </div>
          <h2 className="text-base font-bold text-stone-900">
            Chỉ tài khoản Quản lý mới có quyền quản lý Sao lưu dữ liệu
          </h2>
          <p className="mt-1.5 text-xs text-stone-500">
            Bản sao lưu chứa dữ liệu bệnh nhân và bệnh án nên được bảo vệ nghiêm ngặt bởi RLS dành
            riêng cho Quản lý.
          </p>
        </section>
      </div>
    )
  }

  const latestScheduled = backups.find((b) => b.backup_type === 'scheduled')
  const isDriveReady = Boolean(gdriveConfig?.enabled && gdriveConfig?.has_webhook_url)

  return (
    <div className="space-y-5">
      {/* Automated Schedule Status Banner */}
      <div className="rounded-2xl border border-emerald-200 bg-emerald-50/60 p-5 shadow-xs">
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-700 text-white">
              <CalendarClock className="h-5 w-5" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-base font-bold text-emerald-950">
                  Sao lưu định kỳ tự động (pg_cron)
                </h2>
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-0.5 text-[11px] font-bold text-emerald-800 ring-1 ring-emerald-300">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  Đang hoạt động
                </span>
              </div>
              <p className="mt-1 text-xs leading-relaxed text-emerald-900/85">
                Hệ thống tự động sao lưu toàn bộ hồ sơ bệnh nhân, bệnh án ngoại trú, lượt khám, đơn
                thuốc, hóa đơn và kho thuốc vào lúc <strong>02:00 sáng hằng ngày (giờ VN)</strong>,
                tự động lưu giữ <strong>30 ngày gần nhất</strong> và gắn mã kiểm toàn vẹn{' '}
                <strong>SHA-256</strong>. (Không sao lưu mật khẩu &amp; khóa bí mật Vault).
              </p>
              {latestScheduled && (
                <p className="mt-1 text-[11px] font-medium text-emerald-800">
                  Lần sao lưu tự động gần nhất:{' '}
                  <strong>{formatDateTime(latestScheduled.created_at)}</strong> (
                  {formatBytes(latestScheduled.size_bytes)})
                </p>
              )}
            </div>
          </div>

          <button
            type="button"
            disabled={loading}
            onClick={() => void loadBackups()}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-emerald-300 bg-white px-3.5 py-2 text-xs font-semibold text-emerald-800 hover:bg-emerald-50 disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Làm mới
          </button>
        </div>
      </div>

      {/* Google Drive Auto-Sync Configuration Card */}
      <div className="rounded-2xl bg-white p-5 shadow-xs ring-1 ring-stone-200/80">
        <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
          <div className="flex items-start gap-3">
            <div
              className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${
                isDriveReady ? 'bg-sky-50 text-sky-700' : 'bg-amber-50 text-amber-700'
              }`}
            >
              {isDriveReady ? <Cloud className="h-5 w-5" /> : <CloudOff className="h-5 w-5" />}
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-sm font-bold text-stone-900">
                  Tự động lưu file JSON lên Google Drive
                </h3>
                {!loadingGdrive && (
                  <span
                    className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ring-1 ${
                      isDriveReady
                        ? 'bg-emerald-50 text-emerald-800 ring-emerald-200'
                        : gdriveConfig?.has_webhook_url
                          ? 'bg-stone-100 text-stone-700 ring-stone-200'
                          : 'bg-amber-50 text-amber-800 ring-amber-200'
                    }`}
                  >
                    {isDriveReady ? (
                      <>
                        <CheckCircle2 className="h-3 w-3" />
                        Đang bật đồng bộ tự động
                      </>
                    ) : gdriveConfig?.has_webhook_url ? (
                      'Đã kết nối (đang tắt tự động)'
                    ) : (
                      'Chờ gắn URL Apps Script (1 phút)'
                    )}
                  </span>
                )}
              </div>
              <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-stone-600">
                <span>
                  Tài khoản: <strong className="text-stone-800">{gdriveAccount}</strong>
                </span>
                <span>•</span>
                <a
                  href={gdriveFolderUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 font-semibold text-emerald-700 hover:underline"
                >
                  <FolderOpen className="h-3.5 w-3.5" />
                  Thư mục: {gdriveFolderName}
                  <ExternalLink className="h-3 w-3" />
                </a>
              </div>
              {gdriveConfig?.last_test_message && (
                <p
                  className={`mt-1 text-[11px] font-medium ${
                    gdriveConfig.last_test_status === 'success'
                      ? 'text-emerald-700'
                      : 'text-rose-700'
                  }`}
                >
                  {gdriveConfig.last_test_message}
                  {gdriveConfig.last_test_at
                    ? ` (${formatDateTime(gdriveConfig.last_test_at)})`
                    : ''}
                </p>
              )}
            </div>
          </div>

          <button
            type="button"
            onClick={() => setGdrivePanelOpen((prev) => !prev)}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-stone-200 bg-stone-50 px-3.5 py-2 text-xs font-semibold text-stone-700 hover:bg-stone-100"
          >
            {gdrivePanelOpen ? (
              <>
                <ChevronUp className="h-3.5 w-3.5" />
                Thu gọn cấu hình
              </>
            ) : (
              <>
                <ChevronDown className="h-3.5 w-3.5" />
                Cấu hình Google Drive
              </>
            )}
          </button>
        </div>

        {gdrivePanelOpen && gdriveConfig && (
          <div className="mt-4 space-y-4 border-t border-stone-100 pt-4">
            {/* Step-by-step Apps Script Guide */}
            <div className="rounded-xl border border-sky-200 bg-sky-50/50 p-4 text-xs text-stone-700">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-bold text-sky-950">
                  Hướng dẫn kết nối nhanh Google Drive (chỉ làm 1 lần, miễn phí vĩnh viễn)
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void handleCopyAppsScript()}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-sky-700 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-sky-800"
                  >
                    <Copy className="h-3.5 w-3.5" />
                    Sao chép mã Apps Script
                  </button>
                  <a
                    href="https://script.google.com/home/start"
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 rounded-lg border border-sky-300 bg-white px-3 py-1.5 text-[11px] font-semibold text-sky-800 hover:bg-sky-50"
                  >
                    Mở Google Apps Script
                    <ExternalLink className="h-3 w-3" />
                  </a>
                </div>
              </div>
              <ol className="mt-2.5 list-decimal space-y-1 pl-5 text-[11.5px] leading-relaxed text-stone-700">
                <li>
                  Đăng nhập Gmail <strong>{gdriveAccount}</strong>, mở{' '}
                  <strong>Google Apps Script</strong> → bấm <strong>Dự án mới (New project)</strong>.
                </li>
                <li>
                  Xóa hết mã mẫu, bấm nút <strong>Sao chép mã Apps Script</strong> ở trên rồi dán
                  vào và bấm <strong>Lưu (Ctrl+S)</strong>.
                </li>
                <li>
                  Bấm <strong>Triển khai (Deploy) → Tùy chọn triển khai mới (New deployment)</strong>{' '}
                  → Chọn loại <strong>Ứng dụng web (Web app)</strong> → <em>Thực thi dưới dạng</em>:{' '}
                  <strong>Tôi ({gdriveAccount})</strong> → <em>Ai có quyền truy cập</em>:{' '}
                  <strong>Bất kỳ ai (Anyone)</strong> → <strong>Triển khai</strong> và cấp quyền
                  Google Drive.
                </li>
                <li>
                  Sao chép <strong>URL ứng dụng web</strong> (dạng{' '}
                  <code className="rounded bg-white px-1 py-0.5 font-mono text-[10.5px]">
                    https://script.google.com/macros/s/.../exec
                  </code>
                  ), dán vào ô bên dưới rồi bấm <strong>Lưu</strong> &amp;{' '}
                  <strong>Kiểm tra kết nối</strong>.
                </li>
              </ol>
            </div>

            {/* Config Form */}
            <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-semibold text-stone-700">
                  Tài khoản Google Drive
                </label>
                <input
                  type="email"
                  value={gdriveAccount}
                  onChange={(e) => setGdriveAccount(e.target.value)}
                  className="w-full rounded-xl border border-stone-200 px-3 py-2 text-xs outline-none focus:border-emerald-600"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-stone-700">
                  Tên thư mục đích
                </label>
                <input
                  type="text"
                  value={gdriveFolderName}
                  onChange={(e) => setGdriveFolderName(e.target.value)}
                  className="w-full rounded-xl border border-stone-200 px-3 py-2 text-xs outline-none focus:border-emerald-600"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="mb-1 block text-xs font-semibold text-stone-700">
                  Đường dẫn hoặc Folder ID Google Drive
                </label>
                <input
                  type="text"
                  value={gdriveFolderUrl}
                  onChange={(e) => setGdriveFolderUrl(e.target.value)}
                  className="w-full rounded-xl border border-stone-200 px-3 py-2 font-mono text-xs outline-none focus:border-emerald-600"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="mb-1 flex items-center justify-between text-xs font-semibold text-stone-700">
                  <span>URL Google Apps Script Web App (mã hóa trong Vault)</span>
                  {gdriveConfig.has_webhook_url && (
                    <span className="font-mono text-[10.5px] font-normal text-emerald-700">
                      Đang lưu: {gdriveConfig.webhook_url_masked}
                    </span>
                  )}
                </label>
                <input
                  type="url"
                  value={gdriveWebhookInput}
                  onChange={(e) => setGdriveWebhookInput(e.target.value)}
                  placeholder={
                    gdriveConfig.has_webhook_url
                      ? 'Để trống nếu giữ nguyên URL đang lưu, hoặc dán URL mới để cập nhật...'
                      : 'https://script.google.com/macros/s/AKfycb.../exec'
                  }
                  className="w-full rounded-xl border border-stone-200 px-3 py-2 font-mono text-xs outline-none focus:border-emerald-600"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <div className="flex flex-wrap items-center gap-4">
                <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-semibold text-stone-700 select-none">
                  <input
                    type="checkbox"
                    checked={gdriveEnabled}
                    onChange={(e) => setGdriveEnabled(e.target.checked)}
                    className="h-4 w-4 rounded border-stone-300 text-emerald-700 focus:ring-emerald-600"
                  />
                  <span>Tự động lưu JSON lên Google Drive (02:00 hằng ngày &amp; khi sao lưu ngay)</span>
                </label>
                <div className="flex items-center gap-1.5 text-xs text-stone-600">
                  <span>Lưu trên Drive:</span>
                  <input
                    type="number"
                    min={7}
                    max={365}
                    value={gdriveRetentionDays}
                    onChange={(e) => setGdriveRetentionDays(Number(e.target.value) || 30)}
                    className="w-16 rounded-lg border border-stone-200 px-2 py-1 text-center text-xs font-semibold outline-none focus:border-emerald-600"
                  />
                  <span>ngày</span>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={testingGdrive || (!gdriveConfig.has_webhook_url && !gdriveWebhookInput.trim())}
                  onClick={() => void handleTestGDriveConnection()}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-sky-200 bg-sky-50 px-3.5 py-2 text-xs font-semibold text-sky-800 hover:bg-sky-100 disabled:opacity-50"
                >
                  <Wifi className="h-3.5 w-3.5" />
                  {testingGdrive ? 'Đang kiểm tra...' : 'Kiểm tra kết nối'}
                </button>
                <button
                  type="button"
                  disabled={savingGdrive}
                  onClick={() => void handleSaveGDriveConfig()}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-700 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-60"
                >
                  <Save className="h-3.5 w-3.5" />
                  {savingGdrive ? 'Đang lưu...' : 'Lưu'}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* On-demand Manual Backup Bar */}
      <div className="flex flex-col gap-3 rounded-2xl bg-white p-4 shadow-xs ring-1 ring-stone-200/80 sm:flex-row sm:items-center">
        <div className="flex items-center gap-2.5 text-stone-700">
          <DatabaseBackup className="h-5 w-5 shrink-0 text-emerald-700" />
          <span className="text-xs font-bold">Tạo bản sao lưu tức thì:</span>
        </div>
        <input
          type="text"
          value={manualNote}
          onChange={(e) => setManualNote(e.target.value)}
          placeholder="Ghi chú bản sao lưu (VD: Trước khi cập nhật dữ liệu cuối tháng)..."
          className="flex-1 rounded-xl border border-stone-200 px-3.5 py-2 text-xs outline-none focus:border-emerald-600"
        />
        <button
          type="button"
          disabled={creating}
          onClick={() => void handleCreateManualBackup()}
          className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-xl bg-emerald-700 px-4 py-2 text-xs font-semibold text-white transition hover:bg-emerald-800 disabled:opacity-60"
        >
          {creating ? (
            <RefreshCw className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <Plus className="h-3.5 w-3.5" />
          )}
          {creating ? 'Đang sao lưu...' : isDriveReady ? 'Sao lưu & Lưu Drive' : 'Sao lưu ngay'}
        </button>
      </div>

      {/* Backups List */}
      <div className="overflow-hidden rounded-2xl bg-white shadow-xs ring-1 ring-stone-200/80">
        {loading ? (
          <div className="space-y-3 p-5">
            {[1, 2, 3].map((i) => (
              <div key={i} className="h-14 animate-pulse rounded-xl bg-stone-100" />
            ))}
          </div>
        ) : backups.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-4 py-14 text-center">
            <DatabaseBackup className="mb-3 h-10 w-10 text-stone-300" />
            <p className="text-sm font-semibold text-stone-800">Chưa có bản sao lưu nào</p>
            <p className="mt-1 text-xs text-stone-500">
              Bấm <strong>Sao lưu ngay</strong> để tạo bản sao lưu đầu tiên hoặc chờ lịch tự động
              lúc 02:00 sáng.
            </p>
          </div>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-stone-200 bg-stone-50/80 text-[11px] font-semibold uppercase tracking-wide text-stone-500">
                    <th className="whitespace-nowrap px-4 py-3">Thời gian</th>
                    <th className="whitespace-nowrap px-4 py-3 text-center">Loại</th>
                    <th className="px-4 py-3">Người thực hiện / Ghi chú</th>
                    <th className="px-4 py-3">Dữ liệu đã sao lưu</th>
                    <th className="whitespace-nowrap px-4 py-3 text-right">Dung lượng</th>
                    <th className="whitespace-nowrap px-4 py-3">Google Drive</th>
                    <th className="whitespace-nowrap px-4 py-3">SHA-256</th>
                    <th className="whitespace-nowrap px-4 py-3 text-right">Thao tác</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-100">
                  {pageItems.map((row) => {
                    const counts = row.record_counts ?? {}
                    return (
                      <tr key={row.id} className="transition hover:bg-emerald-50/20">
                        <td className="whitespace-nowrap px-4 py-3 font-mono text-[11px] text-stone-700">
                          <p className="font-semibold">{formatDateTime(row.created_at)}</p>
                          <p className="text-[10px] text-stone-400">#{row.id}</p>
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 text-center">
                          <span
                            className={`inline-flex rounded-full px-2.5 py-0.5 text-[11px] font-semibold ring-1 ${
                              row.backup_type === 'scheduled'
                                ? 'bg-emerald-50 text-emerald-800 ring-emerald-200'
                                : 'bg-sky-50 text-sky-800 ring-sky-200'
                            }`}
                          >
                            {row.backup_type === 'scheduled' ? 'Tự động' : 'Thủ công'}
                          </span>
                        </td>
                        <td className="max-w-xs px-4 py-3">
                          <p className="font-semibold text-stone-900">
                            {row.created_by_name || 'Hệ thống'}
                          </p>
                          {row.notes && (
                            <p className="mt-0.5 truncate text-[11px] text-stone-500">{row.notes}</p>
                          )}
                        </td>
                        <td className="px-4 py-3">
                          <div className="flex flex-wrap gap-1.5 text-[10.5px]">
                            <span className="rounded-md bg-stone-100 px-1.5 py-0.5 font-medium text-stone-700">
                              BN: <strong>{counts.patients ?? 0}</strong>
                            </span>
                            <span className="rounded-md bg-stone-100 px-1.5 py-0.5 font-medium text-stone-700">
                              Bệnh án: <strong>{counts.outpatient_medical_charts ?? 0}</strong>
                            </span>
                            <span className="rounded-md bg-stone-100 px-1.5 py-0.5 font-medium text-stone-700">
                              Lượt khám: <strong>{counts.medical_records ?? 0}</strong>
                            </span>
                            <span className="rounded-md bg-stone-100 px-1.5 py-0.5 font-medium text-stone-700">
                              Đơn thuốc: <strong>{counts.prescriptions ?? 0}</strong>
                            </span>
                            <span className="rounded-md bg-stone-100 px-1.5 py-0.5 font-medium text-stone-700">
                              HĐĐT: <strong>{counts.invoices ?? 0}</strong>
                            </span>
                          </div>
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 text-right font-mono font-semibold text-stone-700">
                          {formatBytes(row.size_bytes)}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3">
                          {row.gdrive_status === 'synced' ? (
                            row.gdrive_file_url ? (
                              <a
                                href={row.gdrive_file_url}
                                target="_blank"
                                rel="noreferrer"
                                title={row.gdrive_file_name || 'Mở file trên Google Drive'}
                                className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-800 ring-1 ring-emerald-200 hover:bg-emerald-100"
                              >
                                <Cloud className="h-3 w-3" />
                                Đã lưu Drive
                                <ExternalLink className="h-2.5 w-2.5" />
                              </a>
                            ) : (
                              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-800 ring-1 ring-emerald-200">
                                <Cloud className="h-3 w-3" />
                                Đã lưu Drive
                              </span>
                            )
                          ) : row.gdrive_status === 'failed' ? (
                            <span
                              title={row.gdrive_error || 'Lỗi đồng bộ Google Drive'}
                              className="inline-flex items-center gap-1 rounded-full bg-rose-50 px-2.5 py-0.5 text-[11px] font-semibold text-rose-700 ring-1 ring-rose-200"
                            >
                              <AlertCircle className="h-3 w-3" />
                              Lỗi đồng bộ
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 rounded-full bg-stone-100 px-2.5 py-0.5 text-[11px] font-medium text-stone-600 ring-1 ring-stone-200">
                              Chưa đẩy
                            </span>
                          )}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3">
                          <span
                            title={row.checksum_sha256}
                            className="inline-flex items-center gap-1 rounded-md bg-emerald-50 px-2 py-0.5 font-mono text-[10.5px] text-emerald-800"
                          >
                            <ShieldCheck className="h-3 w-3 shrink-0" />
                            {row.checksum_sha256.slice(0, 10)}…
                          </span>
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 text-right">
                          <div className="inline-flex items-center gap-1.5">
                            {row.gdrive_status !== 'synced' && gdriveConfig?.has_webhook_url && (
                              <button
                                type="button"
                                disabled={uploadingId === row.id}
                                onClick={() => void handleUploadBackupToDrive(row.id)}
                                title="Đẩy bản sao lưu JSON này lên Google Drive"
                                className="inline-flex items-center gap-1 rounded-lg border border-sky-200 bg-sky-50 px-2.5 py-1.5 text-[11px] font-semibold text-sky-800 hover:bg-sky-100 disabled:opacity-50"
                              >
                                <CloudUpload className="h-3.5 w-3.5" />
                                {uploadingId === row.id ? 'Đang đẩy...' : 'Đẩy Drive'}
                              </button>
                            )}
                            <button
                              type="button"
                              disabled={downloadingId === row.id}
                              onClick={() => void handleDownloadBackup(row)}
                              className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 text-[11px] font-semibold text-emerald-800 hover:bg-emerald-100 disabled:opacity-50"
                            >
                              <Download className="h-3.5 w-3.5" />
                              {downloadingId === row.id ? 'Đang tải...' : 'Tải JSON'}
                            </button>
                            <button
                              type="button"
                              disabled={deletingId === row.id}
                              onClick={() => void handleDeleteBackup(row)}
                              title="Xóa bản sao lưu"
                              className="rounded-lg p-1.5 text-stone-400 hover:bg-rose-50 hover:text-rose-700 disabled:opacity-50"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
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
              totalItems={backups.length}
              pageSize={DEFAULT_PAGE_SIZE}
              onPageChange={setPage}
            />
          </>
        )}
      </div>
    </div>
  )
}
