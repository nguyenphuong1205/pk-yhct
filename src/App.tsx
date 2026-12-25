import { Suspense, lazy, useCallback, useEffect, useState } from 'react'
import { CheckCircle2, AlertCircle, Clock } from 'lucide-react'
import { useAuth } from './contexts/AuthContext'
import { Layout } from './components/Layout'
import type { NavKey } from './components/Layout'
import { MfaVerifyScreen } from './components/MfaVerifyScreen'
import { resolveRoomName, useClinicRooms } from './lib/clinicRooms'
import { canAccessNav } from './lib/permissions'

const AuthPage = lazy(() =>
  import('./pages/AuthPage').then((m) => ({ default: m.AuthPage }))
)
const DashboardPage = lazy(() =>
  import('./pages/DashboardPage').then((m) => ({ default: m.DashboardPage }))
)
const PatientsPage = lazy(() =>
  import('./pages/PatientsPage').then((m) => ({ default: m.PatientsPage }))
)
const MedicalRecordsPage = lazy(() =>
  import('./pages/MedicalRecordsPage').then((m) => ({ default: m.MedicalRecordsPage }))
)
const PatientHistoryPage = lazy(() =>
  import('./pages/PatientHistoryPage').then((m) => ({ default: m.PatientHistoryPage }))
)
const InvoicesPage = lazy(() =>
  import('./pages/InvoicesPage').then((m) => ({ default: m.InvoicesPage }))
)
const NationalPrescriptionsPage = lazy(() =>
  import('./pages/NationalPrescriptionsPage').then((m) => ({
    default: m.NationalPrescriptionsPage,
  }))
)
const PharmacyPage = lazy(() =>
  import('./pages/PharmacyPage').then((m) => ({ default: m.PharmacyPage }))
)
const HerbsPage = lazy(() =>
  import('./pages/HerbsPage').then((m) => ({ default: m.HerbsPage }))
)
const TreatmentsPage = lazy(() =>
  import('./pages/TreatmentsPage').then((m) => ({ default: m.TreatmentsPage }))
)
const DiseasesPage = lazy(() =>
  import('./pages/DiseasesPage').then((m) => ({ default: m.DiseasesPage }))
)
const HerbalFormulasPage = lazy(() =>
  import('./pages/HerbalFormulasPage').then((m) => ({ default: m.HerbalFormulasPage }))
)
const ChartTemplatesPage = lazy(() =>
  import('./pages/ChartTemplatesPage').then((m) => ({ default: m.ChartTemplatesPage }))
)
const SignaturesPage = lazy(() =>
  import('./pages/SignaturesPage').then((m) => ({ default: m.SignaturesPage }))
)
const SettingsPage = lazy(() =>
  import('./pages/SettingsPage').then((m) => ({ default: m.SettingsPage }))
)
const ClinicRoomsPage = lazy(() =>
  import('./pages/ClinicRoomsPage').then((m) => ({ default: m.ClinicRoomsPage }))
)
const ClinicUsersPage = lazy(() =>
  import('./pages/ClinicUsersPage').then((m) => ({ default: m.ClinicUsersPage }))
)
const AuditLogsPage = lazy(() =>
  import('./pages/AuditLogsPage').then((m) => ({ default: m.AuditLogsPage }))
)
const BackupsPage = lazy(() =>
  import('./pages/BackupsPage').then((m) => ({ default: m.BackupsPage }))
)
const UserProfilePage = lazy(() =>
  import('./pages/UserProfilePage').then((m) => ({ default: m.UserProfilePage }))
)
const PublicInvoiceLookupPage = lazy(() =>
  import('./pages/PublicInvoiceLookupPage').then((m) => ({ default: m.PublicInvoiceLookupPage }))
)
const PharmacyCheckinPage = lazy(() =>
  import('./pages/PharmacyCheckinPage').then((m) => ({ default: m.PharmacyCheckinPage }))
)

function PageFallback() {
  return (
    <div className="flex min-h-[40vh] flex-col items-center justify-center gap-3 py-16 text-stone-500">
      <div className="h-7 w-7 animate-spin rounded-full border-2 border-emerald-600 border-t-transparent" />
      <p className="text-xs font-medium">Đang tải trang...</p>
    </div>
  )
}

interface ToastState {
  id: number
  message: string
  type: 'success' | 'error'
}

export default function App() {
  const [publicLookupCode, setPublicLookupCode] = useState<string | null>(() => {
    const params = new URLSearchParams(window.location.search)
    return params.has('tra-cuu') ? params.get('tra-cuu') ?? '' : null
  })
  const [pharmacyCheckinCode, setPharmacyCheckinCode] = useState<string | null>(() => {
    const params = new URLSearchParams(window.location.search)
    return params.has('phat-thuoc') ? params.get('phat-thuoc') ?? '' : null
  })
  const {
    session,
    clinic,
    isManager,
    permissions,
    twoFactorRequired,
    mfaChecking,
    loading,
    isPasswordRecovery,
    idleWarningSeconds,
    resetIdleTimer,
  } = useAuth()
  const { activeRooms } = useClinicRooms(session ? clinic?.id : null)
  const [activeNav, setActiveNav] = useState<NavKey>('dashboard')
  const [activeClinicRoom, setActiveClinicRoom] = useState<string>('Phòng khám YHCT 01')

  useEffect(() => {
    if (activeRooms.length > 0 && !activeRooms.some((r) => r.name === activeClinicRoom)) {
      setActiveClinicRoom(activeRooms[0].name)
    }
  }, [activeRooms, activeClinicRoom])

  useEffect(() => {
    if (loading) return
    if (!canAccessNav(permissions, activeNav)) {
      setActiveNav(permissions.defaultNav)
    }
  }, [activeNav, permissions, loading])
  const [prefillExam, setPrefillExam] = useState<{
    patientId: number
    appointmentId?: number
  } | null>(null)
  const [openClinicPatientId, setOpenClinicPatientId] = useState<number | null>(null)
  const [openClinicChartId, setOpenClinicChartId] = useState<number | null>(null)
  const [openClinicRecordId, setOpenClinicRecordId] = useState<number | null>(null)
  const [prefillInvoiceRecordId, setPrefillInvoiceRecordId] = useState<number | null>(null)
  const [herbsInitialIntent, setHerbsInitialIntent] = useState<{
    tab: 'thuoc_thang' | 'thanh_pham' | 'vat_tu'
    openExport?: boolean
  } | null>(null)
  const [toast, setToast] = useState<ToastState | null>(null)

  const notify = useCallback((message: string, type: 'success' | 'error' = 'success') => {
    const id = Date.now()
    setToast({ id, message, type })
    window.setTimeout(() => {
      setToast((prev) => (prev?.id === id ? null : prev))
    }, 4000)
  }, [])

  const handleStartExam = useCallback((patientId: number, appointmentId?: number) => {
    setPrefillExam({ patientId, appointmentId })
    setActiveNav('records')
  }, [])

  const clearPrefill = useCallback(() => {
    setPrefillExam(null)
  }, [])

  const handleSelectClinicRoom = useCallback((roomName: string) => {
    setActiveClinicRoom(roomName)
    setActiveNav('records')
  }, [])

  const handleOpenPatientInClinic = useCallback(
    (patientId: number, chartId?: number, recordId?: number, room?: string | null) => {
      setOpenClinicPatientId(patientId)
      setOpenClinicChartId(chartId ?? null)
      setOpenClinicRecordId(recordId ?? null)
      if (room) {
        setActiveClinicRoom(resolveRoomName(room, activeRooms))
      }
      setActiveNav('records')
    },
    [activeRooms]
  )

  const handleSyncClinicRoomNav = useCallback(
    (room?: string | null) => {
      if (room) {
        setActiveClinicRoom(resolveRoomName(room, activeRooms))
      }
      setActiveNav('records')
    },
    [activeRooms]
  )

  const clearOpenClinicPatient = useCallback(() => {
    setOpenClinicPatientId(null)
    setOpenClinicChartId(null)
    setOpenClinicRecordId(null)
  }, [])

  const handleIssueInvoice = useCallback((medicalRecordId: number) => {
    setPrefillInvoiceRecordId(medicalRecordId)
    setActiveNav('invoices')
  }, [])

  const clearInvoicePrefill = useCallback(() => {
    setPrefillInvoiceRecordId(null)
  }, [])

  const handleOpenSupplyExport = useCallback(() => {
    setHerbsInitialIntent({ tab: 'vat_tu', openExport: true })
    setActiveNav('herbs')
  }, [])

  const clearHerbsIntent = useCallback(() => {
    setHerbsInitialIntent(null)
  }, [])

  const handleExitPublicLookup = useCallback(() => {
    window.history.replaceState({}, '', window.location.pathname)
    setPublicLookupCode(null)
  }, [])

  const handleExitPharmacyCheckin = useCallback(() => {
    window.history.replaceState({}, '', window.location.pathname)
    setPharmacyCheckinCode(null)
  }, [])

  if (pharmacyCheckinCode !== null) {
    return (
      <Suspense fallback={<PageFallback />}>
        <PharmacyCheckinPage
          initialCode={pharmacyCheckinCode}
          onExit={handleExitPharmacyCheckin}
        />
      </Suspense>
    )
  }

  if (publicLookupCode !== null) {
    return (
      <Suspense fallback={<PageFallback />}>
        <PublicInvoiceLookupPage
          initialCode={publicLookupCode}
          onExit={handleExitPublicLookup}
        />
      </Suspense>
    )
  }

  if (loading || mfaChecking) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-[#F6F8F5] px-4">
        <img
          src="/logo-minh-quan.jpg"
          alt="Logo Phòng chẩn trị YHCT Minh Quân"
          className="h-18 w-18 animate-pulse rounded-full bg-white object-cover p-0.5 shadow-md ring-1 ring-stone-200"
        />
        <p className="mt-4 text-sm font-medium text-stone-600">
          Đang kiểm tra phiên đăng nhập...
        </p>
      </div>
    )
  }

  // Mandatory authentication gate (also keeps user on AuthPage during password recovery)
  if (!session || isPasswordRecovery) {
    return (
      <Suspense fallback={<PageFallback />}>
        <AuthPage
          onPasswordResetSuccess={() => notify('Đã cập nhật mật khẩu mới thành công!')}
        />
      </Suspense>
    )
  }

  // Mandatory 2FA (TOTP / Email OTP) verification gate
  if (twoFactorRequired) {
    return <MfaVerifyScreen />
  }

  return (
    <>
      <Layout
        activeNav={activeNav}
        activeClinicRoom={activeClinicRoom}
        onSelectNav={setActiveNav}
        onSelectClinicRoom={handleSelectClinicRoom}
        onNotify={notify}
      >
        <Suspense fallback={<PageFallback />}>
          {activeNav === 'dashboard' && (
            <DashboardPage
              onNavigate={setActiveNav}
              onOpenPatientInClinic={handleOpenPatientInClinic}
              onOpenSupplyExport={handleOpenSupplyExport}
              onNotify={notify}
            />
          )}
          {activeNav === 'patients' && (
            <PatientsPage
              onOpenPatientInClinic={(patientId, room) =>
                handleOpenPatientInClinic(patientId, undefined, undefined, room)
              }
              onNotify={notify}
            />
          )}
          {activeNav === 'records' && (
            <MedicalRecordsPage
              roomName={activeClinicRoom}
              onSyncRoomNav={handleSyncClinicRoomNav}
              prefillExam={prefillExam}
              onClearPrefill={clearPrefill}
              initialPatientId={openClinicPatientId}
              initialChartId={openClinicChartId}
              initialRecordId={openClinicRecordId}
              onClearInitialPatient={clearOpenClinicPatient}
              onIssueInvoice={handleIssueInvoice}
              onNotify={notify}
            />
          )}
          {activeNav === 'history' && (
            <PatientHistoryPage
              onStartExamForPatient={(patientId) => handleStartExam(patientId)}
              onOpenTreatmentSheet={(patientId, chartId) =>
                handleOpenPatientInClinic(patientId, chartId)
              }
              onNotify={notify}
            />
          )}
          {activeNav === 'invoices' && (
            <InvoicesPage
              prefillMedicalRecordId={prefillInvoiceRecordId}
              onClearPrefill={clearInvoicePrefill}
              onNavigateSettings={isManager ? () => setActiveNav('settings') : undefined}
              onOpenMedicalRecord={(patientId, recordId, chartId) =>
                handleOpenPatientInClinic(patientId, chartId, recordId)
              }
              onNotify={notify}
            />
          )}
          {activeNav === 'national_prescriptions' && (
            <NationalPrescriptionsPage
              onOpenMedicalRecord={(patientId, recordId, chartId) =>
                handleOpenPatientInClinic(patientId, chartId, recordId)
              }
              onNotify={notify}
            />
          )}
          {activeNav === 'pharmacy' && (
            <PharmacyPage
              onOpenMedicalRecord={
                canAccessNav(permissions, 'records')
                  ? (patientId, recordId, chartId) =>
                      handleOpenPatientInClinic(patientId, chartId, recordId)
                  : undefined
              }
              onNotify={notify}
            />
          )}
          {activeNav === 'herbs' && (
            <HerbsPage
              initialTab={herbsInitialIntent?.tab}
              openExportOnMount={herbsInitialIntent?.openExport}
              onClearInitialIntent={clearHerbsIntent}
              onNotify={notify}
            />
          )}
          {activeNav === 'treatments' && <TreatmentsPage onNotify={notify} />}
          {activeNav === 'diseases' && <DiseasesPage onNotify={notify} />}
          {activeNav === 'formulas' && <HerbalFormulasPage onNotify={notify} />}
          {activeNav === 'chart_templates' && <ChartTemplatesPage onNotify={notify} />}
          {activeNav === 'signatures' && <SignaturesPage onNotify={notify} />}
          {activeNav === 'settings' && <SettingsPage onNotify={notify} />}
          {activeNav === 'clinic_rooms' && <ClinicRoomsPage onNotify={notify} />}
          {activeNav === 'clinic_users' && <ClinicUsersPage onNotify={notify} />}
          {activeNav === 'audit_logs' && <AuditLogsPage onNotify={notify} />}
          {activeNav === 'backups' && <BackupsPage onNotify={notify} />}
          {activeNav === 'user_profile' && <UserProfilePage onNotify={notify} />}
        </Suspense>
      </Layout>

      {idleWarningSeconds !== null && (
        <div className="no-print fixed bottom-4 left-4 right-4 z-50 mx-auto max-w-md sm:left-auto sm:right-4 sm:mx-0">
          <div className="flex items-center justify-between gap-3 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-950 shadow-lg">
            <div className="flex items-start gap-2.5">
              <Clock className="mt-0.5 h-4.5 w-4.5 shrink-0 text-amber-600" />
              <p className="text-xs leading-relaxed">
                Phiên làm việc sẽ tự động đăng xuất sau{' '}
                <strong className="font-bold">{idleWarningSeconds} giây</strong> do không có thao
                tác.
              </p>
            </div>
            <button
              type="button"
              onClick={resetIdleTimer}
              className="shrink-0 rounded-lg bg-amber-700 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-amber-800"
            >
              Tiếp tục
            </button>
          </div>
        </div>
      )}

      {toast && (
        <div className="no-print fixed bottom-4 right-4 z-50 max-w-sm">
          <div
            className={`flex items-center gap-2.5 rounded-xl px-4 py-3 text-sm font-medium shadow-lg ring-1 ${
              toast.type === 'error'
                ? 'bg-rose-50 text-rose-800 ring-rose-200'
                : 'bg-emerald-900 text-white ring-emerald-800'
            }`}
          >
            {toast.type === 'error' ? (
              <AlertCircle className="h-4.5 w-4.5 shrink-0 text-rose-600" />
            ) : (
              <CheckCircle2 className="h-4.5 w-4.5 shrink-0 text-emerald-300" />
            )}
            <span>{toast.message}</span>
          </div>
        </div>
      )}
    </>
  )
}
