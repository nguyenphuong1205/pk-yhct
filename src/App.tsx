import { useCallback, useState } from 'react'
import { CheckCircle2, AlertCircle, Clock } from 'lucide-react'
import { useAuth } from './contexts/AuthContext'
import { AuthPage } from './pages/AuthPage'
import { Layout } from './components/Layout'
import type { NavKey } from './components/Layout'
import { DashboardPage } from './pages/DashboardPage'
import { PatientsPage } from './pages/PatientsPage'
import { AppointmentsPage } from './pages/AppointmentsPage'
import { MedicalRecordsPage } from './pages/MedicalRecordsPage'
import { PatientHistoryPage } from './pages/PatientHistoryPage'
import { InvoicesPage } from './pages/InvoicesPage'
import { HerbsPage } from './pages/HerbsPage'
import { TreatmentsPage } from './pages/TreatmentsPage'
import { DiseasesPage } from './pages/DiseasesPage'
import { SettingsPage } from './pages/SettingsPage'
import { PublicInvoiceLookupPage } from './pages/PublicInvoiceLookupPage'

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
  const { session, loading, isPasswordRecovery, idleWarningSeconds, resetIdleTimer } = useAuth()
  const [activeNav, setActiveNav] = useState<NavKey>('dashboard')
  const [prefillExam, setPrefillExam] = useState<{
    patientId: number
    appointmentId?: number
  } | null>(null)
  const [prefillInvoiceRecordId, setPrefillInvoiceRecordId] = useState<number | null>(null)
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

  const handleIssueInvoice = useCallback((medicalRecordId: number) => {
    setPrefillInvoiceRecordId(medicalRecordId)
    setActiveNav('invoices')
  }, [])

  const clearInvoicePrefill = useCallback(() => {
    setPrefillInvoiceRecordId(null)
  }, [])

  const handleExitPublicLookup = useCallback(() => {
    window.history.replaceState({}, '', window.location.pathname)
    setPublicLookupCode(null)
  }, [])

  if (publicLookupCode !== null) {
    return (
      <PublicInvoiceLookupPage
        initialCode={publicLookupCode}
        onExit={handleExitPublicLookup}
      />
    )
  }

  if (loading) {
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
      <AuthPage
        onPasswordResetSuccess={() => notify('Đã cập nhật mật khẩu mới thành công!')}
      />
    )
  }

  return (
    <>
      <Layout activeNav={activeNav} onSelectNav={setActiveNav}>
        {activeNav === 'dashboard' && (
          <DashboardPage
            onNavigate={setActiveNav}
            onStartExamFromAppointment={handleStartExam}
            onNotify={notify}
          />
        )}
        {activeNav === 'patients' && <PatientsPage onNotify={notify} />}
        {activeNav === 'appointments' && (
          <AppointmentsPage onStartExam={handleStartExam} onNotify={notify} />
        )}
        {activeNav === 'records' && (
          <MedicalRecordsPage
            prefillExam={prefillExam}
            onClearPrefill={clearPrefill}
            onIssueInvoice={handleIssueInvoice}
            onNotify={notify}
          />
        )}
        {activeNav === 'history' && (
          <PatientHistoryPage
            onStartExamForPatient={(patientId) => handleStartExam(patientId)}
            onNotify={notify}
          />
        )}
        {activeNav === 'invoices' && (
          <InvoicesPage
            prefillMedicalRecordId={prefillInvoiceRecordId}
            onClearPrefill={clearInvoicePrefill}
            onNavigateSettings={() => setActiveNav('settings')}
            onNotify={notify}
          />
        )}
        {activeNav === 'herbs' && <HerbsPage onNotify={notify} />}
        {activeNav === 'treatments' && <TreatmentsPage onNotify={notify} />}
        {activeNav === 'diseases' && <DiseasesPage onNotify={notify} />}
        {activeNav === 'settings' && <SettingsPage onNotify={notify} />}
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
