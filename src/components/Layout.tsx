import { useEffect, useRef, useState } from 'react'
import type { FormEvent, ReactNode } from 'react'
import {
  Activity,
  BookOpen,
  BriefcaseMedical,
  Building2,
  ChevronDown,
  ChevronRight,
  ClipboardList,
  Database,
  DatabaseBackup,
  Eye,
  EyeOff,
  FileHeart,
  FileText,
  KeyRound,
  Leaf,
  LayoutDashboard,
  LogOut,
  Menu,
  PenTool,
  Pill,
  Receipt,
  ScrollText,
  Settings,
  ShieldCheck,
  User,
  Users,
  X,
} from 'lucide-react'
import { useAuth } from '../contexts/AuthContext'
import { canAccessNav } from '../lib/permissions'
import { createEphemeralAuthClient, supabase } from '../lib/supabase'
import {
  checkLeakedPassword,
  translateAuthError,
  validateStrongPassword,
} from '../lib/format'
import { useClinicRooms } from '../lib/clinicRooms'
import { useDoctorSignatures } from '../lib/signatureUtils'
import { Modal } from './Modal'
import { PasswordChecklist } from './PasswordChecklist'

export type NavKey =
  | 'dashboard'
  | 'patients'
  | 'records'
  | 'history'
  | 'invoices'
  | 'national_prescriptions'
  | 'pharmacy'
  | 'herbs'
  | 'treatments'
  | 'diseases'
  | 'formulas'
  | 'chart_templates'
  | 'signatures'
  | 'settings'
  | 'clinic_rooms'
  | 'clinic_users'
  | 'audit_logs'
  | 'backups'
  | 'user_profile'

interface NavItem {
  key: NavKey
  label: string
  icon: typeof LayoutDashboard
  parentLabel?: string
}

const TOP_NAV_ITEMS: NavItem[] = [
  { key: 'dashboard', label: 'Tổng quan', icon: LayoutDashboard },
  { key: 'patients', label: 'Bệnh nhân', icon: Users },
]

const CLINIC_STATIC_SUB_ITEMS: NavItem[] = [
  {
    key: 'national_prescriptions',
    label: 'Đơn thuốc quốc gia',
    icon: Pill,
    parentLabel: 'Phòng khám',
  },
]

const MIDDLE_NAV_ITEMS: NavItem[] = [
  { key: 'history', label: 'Hồ sơ bệnh án', icon: FileHeart },
  { key: 'invoices', label: 'Hóa đơn điện tử', icon: Receipt },
  { key: 'pharmacy', label: 'Nhà thuốc', icon: BriefcaseMedical },
  { key: 'herbs', label: 'Kho thuốc & Vật tư', icon: Leaf },
]

const DATA_SUB_ITEMS: NavItem[] = [
  { key: 'treatments', label: 'Thủ thuật YHCT', icon: Activity, parentLabel: 'Dữ liệu' },
  { key: 'diseases', label: 'Danh mục bệnh tật', icon: BookOpen, parentLabel: 'Dữ liệu' },
  { key: 'formulas', label: 'Bài thuốc thang', icon: ScrollText, parentLabel: 'Dữ liệu' },
  { key: 'chart_templates', label: 'Bệnh án mẫu', icon: FileText, parentLabel: 'Dữ liệu' },
  { key: 'signatures', label: 'Chữ ký', icon: PenTool, parentLabel: 'Dữ liệu' },
]

const SETTINGS_SUB_ITEMS: NavItem[] = [
  {
    key: 'settings',
    label: 'Cấu hình HĐĐT',
    icon: Receipt,
    parentLabel: 'Cài đặt phòng khám',
  },
  {
    key: 'clinic_rooms',
    label: 'Quản lý phòng khám',
    icon: Building2,
    parentLabel: 'Cài đặt phòng khám',
  },
  {
    key: 'clinic_users',
    label: 'Quản lý người dùng',
    icon: Users,
    parentLabel: 'Cài đặt phòng khám',
  },
  {
    key: 'audit_logs',
    label: 'Nhật ký kiểm toán',
    icon: ShieldCheck,
    parentLabel: 'Cài đặt phòng khám',
  },
  {
    key: 'backups',
    label: 'Sao lưu dữ liệu',
    icon: DatabaseBackup,
    parentLabel: 'Cài đặt phòng khám',
  },
]

const ALL_NAV_ITEMS: NavItem[] = [
  ...TOP_NAV_ITEMS,
  ...CLINIC_STATIC_SUB_ITEMS,
  ...MIDDLE_NAV_ITEMS,
  ...DATA_SUB_ITEMS,
  ...SETTINGS_SUB_ITEMS,
]

interface LayoutProps {
  activeNav: NavKey
  activeClinicRoom: string
  onSelectNav: (nav: NavKey) => void
  onSelectClinicRoom: (roomName: string) => void
  onNotify?: (message: string, type?: 'success' | 'error') => void
  children: ReactNode
}

export function Layout({
  activeNav,
  activeClinicRoom,
  onSelectNav,
  onSelectClinicRoom,
  onNotify,
  children,
}: LayoutProps) {
  const { profile, clinic, user, isManager, permissions, signOut } = useAuth()
  // Warm clinic doctor signatures & active clinic rooms cache early
  useDoctorSignatures(clinic?.id)
  const { activeRooms } = useClinicRooms(clinic?.id)
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false)
  const [signingOut, setSigningOut] = useState(false)
  const [accountMenuOpen, setAccountMenuOpen] = useState(false)
  const accountMenuRef = useRef<HTMLDivElement | null>(null)
  const [changePasswordOpen, setChangePasswordOpen] = useState(false)
  const [changingPassword, setChangingPassword] = useState(false)
  const [showChangePassword, setShowChangePassword] = useState(false)
  const [passwordForm, setPasswordForm] = useState({
    currentPassword: '',
    newPassword: '',
    confirmNewPassword: '',
  })
  const isClinicSectionActive =
    activeNav === 'records' || CLINIC_STATIC_SUB_ITEMS.some((item) => item.key === activeNav)
  const [clinicMenuOpen, setClinicMenuOpen] = useState(isClinicSectionActive)
  const isDataSectionActive = DATA_SUB_ITEMS.some((item) => item.key === activeNav)
  const [dataMenuOpen, setDataMenuOpen] = useState(isDataSectionActive)
  const isSettingsSectionActive = SETTINGS_SUB_ITEMS.some((item) => item.key === activeNav)
  const [settingsMenuOpen, setSettingsMenuOpen] = useState(isSettingsSectionActive)

  useEffect(() => {
    if (isClinicSectionActive) {
      setClinicMenuOpen(true)
    }
  }, [isClinicSectionActive])

  useEffect(() => {
    if (isDataSectionActive) {
      setDataMenuOpen(true)
    }
  }, [isDataSectionActive])

  useEffect(() => {
    if (isSettingsSectionActive) {
      setSettingsMenuOpen(true)
    }
  }, [isSettingsSectionActive])

  useEffect(() => {
    if (!accountMenuOpen) return
    const handlePointerDown = (e: MouseEvent) => {
      if (accountMenuRef.current && !accountMenuRef.current.contains(e.target as Node)) {
        setAccountMenuOpen(false)
      }
    }
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setAccountMenuOpen(false)
    }
    document.addEventListener('mousedown', handlePointerDown)
    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('mousedown', handlePointerDown)
      document.removeEventListener('keydown', handleKeyDown)
    }
  }, [accountMenuOpen])

  const openChangePasswordModal = () => {
    setAccountMenuOpen(false)
    setPasswordForm({
      currentPassword: '',
      newPassword: '',
      confirmNewPassword: '',
    })
    setShowChangePassword(false)
    setChangePasswordOpen(true)
  }

  const handleChangeOwnPassword = async (e: FormEvent) => {
    e.preventDefault()
    if (!user?.email) return

    if (!passwordForm.currentPassword) {
      onNotify?.('Vui lòng nhập mật khẩu hiện tại.', 'error')
      return
    }
    const pwdError = validateStrongPassword(passwordForm.newPassword)
    if (pwdError) {
      onNotify?.(pwdError, 'error')
      return
    }
    if (passwordForm.newPassword !== passwordForm.confirmNewPassword) {
      onNotify?.('Mật khẩu xác nhận không khớp.', 'error')
      return
    }

    setChangingPassword(true)
    try {
      const leakedErr = await checkLeakedPassword(passwordForm.newPassword)
      if (leakedErr) {
        onNotify?.(leakedErr, 'error')
        return
      }

      const verifyClient = createEphemeralAuthClient()
      const { error: verifyErr } = await verifyClient.auth.signInWithPassword({
        email: user.email,
        password: passwordForm.currentPassword,
      })
      if (verifyErr) {
        onNotify?.('Mật khẩu hiện tại không chính xác.', 'error')
        return
      }
      await verifyClient.auth.signOut()

      const { error: updateErr } = await supabase.auth.updateUser({
        password: passwordForm.newPassword,
      })
      if (updateErr) throw updateErr

      setChangePasswordOpen(false)
      onNotify?.('Đã đổi mật khẩu thành công!')
    } catch (err) {
      onNotify?.(
        translateAuthError(err instanceof Error ? err.message : 'Không thể đổi mật khẩu.'),
        'error'
      )
    } finally {
      setChangingPassword(false)
    }
  }

  const currentNav: { label: string; parentLabel?: string } =
    activeNav === 'records'
      ? { label: activeClinicRoom || activeRooms[0]?.name || 'Phòng khám YHCT 01', parentLabel: 'Phòng khám' }
      : activeNav === 'user_profile'
        ? { label: 'Thông tin người dùng' }
        : activeNav === 'settings' && !isManager
          ? { label: 'Cài đặt phòng khám' }
          : ALL_NAV_ITEMS.find((n) => n.key === activeNav) ?? TOP_NAV_ITEMS[0]
  const clinicName = clinic?.name || profile?.clinic_name || 'Phòng chẩn trị YHCT Minh Quân'
  const clinicLogo = clinic?.logo_url || '/logo-minh-quan.jpg'
  const doctorName = profile?.full_name || user?.email?.split('@')[0] || 'Bác sĩ YHCT'

  const handleNavClick = (key: NavKey) => {
    onSelectNav(key)
    setMobileMenuOpen(false)
  }

  const handleRoomClick = (roomName: string) => {
    onSelectClinicRoom(roomName)
    setMobileMenuOpen(false)
  }

  const handleSignOut = async () => {
    setSigningOut(true)
    try {
      await signOut()
    } finally {
      setSigningOut(false)
    }
  }

  const renderSidebarContent = () => (
    <div className="flex h-full flex-col">
      <div className="flex items-center gap-3 border-b border-stone-200/80 px-5 py-4 pr-11 lg:pr-5">
        <img
          src={clinicLogo}
          alt={`Logo ${clinicName}`}
          className="h-11 w-11 shrink-0 rounded-full bg-white object-cover p-0.5 shadow-xs ring-1 ring-stone-200"
        />
        <div className="min-w-0">
          <p className="text-sm font-extrabold tracking-tight text-emerald-800">Minh Quân Care</p>
          <p className="mt-0.5 break-words text-[11px] font-medium leading-snug text-stone-500">
            {clinicName}
          </p>
        </div>
      </div>

      <nav className="flex-1 space-y-1 overflow-y-auto px-3 py-4">
        {TOP_NAV_ITEMS.filter((item) => canAccessNav(permissions, item.key)).map((item) => {
          const Icon = item.icon
          const active = activeNav === item.key
          return (
            <button
              key={item.key}
              type="button"
              onClick={() => handleNavClick(item.key)}
              className={`flex w-full items-center gap-3 rounded-xl px-3.5 py-2.5 text-left text-sm font-medium transition ${active
                ? 'bg-emerald-700 text-white shadow-sm'
                : 'text-stone-600 hover:bg-emerald-50/70 hover:text-emerald-900'
                }`}
            >
              <Icon className={`h-4.5 w-4.5 shrink-0 ${active ? 'text-emerald-100' : 'text-stone-400'}`} />
              <span className="truncate">{item.label}</span>
            </button>
          )
        })}

        {/* Collapsible "Phòng khám" Menu Group */}
        {(canAccessNav(permissions, 'records') ||
          CLINIC_STATIC_SUB_ITEMS.some((s) => canAccessNav(permissions, s.key))) && (
            <div className="space-y-1">
              <button
                type="button"
                onClick={() => setClinicMenuOpen((prev) => !prev)}
                className={`flex w-full items-center justify-between gap-3 rounded-xl px-3.5 py-2.5 text-left text-sm font-medium transition ${isClinicSectionActive
                  ? 'bg-emerald-50 text-emerald-900'
                  : 'text-stone-600 hover:bg-emerald-50/70 hover:text-emerald-900'
                  }`}
              >
                <span className="flex min-w-0 items-center gap-3">
                  <ClipboardList
                    className={`h-4.5 w-4.5 shrink-0 ${isClinicSectionActive ? 'text-emerald-700' : 'text-stone-400'
                      }`}
                  />
                  <span className="truncate">Phòng khám</span>
                </span>
                {clinicMenuOpen ? (
                  <ChevronDown className="h-4 w-4 shrink-0 text-stone-400" />
                ) : (
                  <ChevronRight className="h-4 w-4 shrink-0 text-stone-400" />
                )}
              </button>

              {clinicMenuOpen && (
                <div className="ml-4 space-y-1 border-l border-stone-200/80 pl-2.5">
                  {canAccessNav(permissions, 'records') &&
                    activeRooms.map((room) => {
                      const active = activeNav === 'records' && activeClinicRoom === room.name
                      return (
                        <button
                          key={room.id}
                          type="button"
                          onClick={() => handleRoomClick(room.name)}
                          className={`flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-sm font-medium transition ${active
                            ? 'bg-emerald-700 text-white shadow-sm'
                            : 'text-stone-600 hover:bg-emerald-50/70 hover:text-emerald-900'
                            }`}
                        >
                          <ClipboardList
                            className={`h-4 w-4 shrink-0 ${active ? 'text-emerald-100' : 'text-stone-400'
                              }`}
                          />
                          <span className="truncate">{room.name}</span>
                        </button>
                      )
                    })}
                  {CLINIC_STATIC_SUB_ITEMS.filter((sub) => canAccessNav(permissions, sub.key)).map(
                    (sub) => {
                      const SubIcon = sub.icon
                      const active = activeNav === sub.key
                      return (
                        <button
                          key={sub.key}
                          type="button"
                          onClick={() => handleNavClick(sub.key)}
                          className={`flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-sm font-medium transition ${active
                            ? 'bg-emerald-700 text-white shadow-sm'
                            : 'text-stone-600 hover:bg-emerald-50/70 hover:text-emerald-900'
                            }`}
                        >
                          <SubIcon
                            className={`h-4 w-4 shrink-0 ${active ? 'text-emerald-100' : 'text-stone-400'
                              }`}
                          />
                          <span className="truncate">{sub.label}</span>
                        </button>
                      )
                    }
                  )}
                </div>
              )}
            </div>
          )}

        {MIDDLE_NAV_ITEMS.filter((item) => canAccessNav(permissions, item.key)).map((item) => {
          const Icon = item.icon
          const active = activeNav === item.key
          return (
            <button
              key={item.key}
              type="button"
              onClick={() => handleNavClick(item.key)}
              className={`flex w-full items-center gap-3 rounded-xl px-3.5 py-2.5 text-left text-sm font-medium transition ${active
                ? 'bg-emerald-700 text-white shadow-sm'
                : 'text-stone-600 hover:bg-emerald-50/70 hover:text-emerald-900'
                }`}
            >
              <Icon className={`h-4.5 w-4.5 shrink-0 ${active ? 'text-emerald-100' : 'text-stone-400'}`} />
              <span className="truncate">{item.label}</span>
            </button>
          )
        })}

        {/* Collapsible "Dữ liệu" Menu Group */}
        {DATA_SUB_ITEMS.some((sub) => canAccessNav(permissions, sub.key)) && (
          <div className="space-y-1">
            <button
              type="button"
              onClick={() => setDataMenuOpen((prev) => !prev)}
              className={`flex w-full items-center justify-between gap-3 rounded-xl px-3.5 py-2.5 text-left text-sm font-medium transition ${isDataSectionActive
                ? 'bg-emerald-50 text-emerald-900'
                : 'text-stone-600 hover:bg-emerald-50/70 hover:text-emerald-900'
                }`}
            >
              <span className="flex min-w-0 items-center gap-3">
                <Database
                  className={`h-4.5 w-4.5 shrink-0 ${isDataSectionActive ? 'text-emerald-700' : 'text-stone-400'
                    }`}
                />
                <span className="truncate">Dữ liệu</span>
              </span>
              {dataMenuOpen ? (
                <ChevronDown className="h-4 w-4 shrink-0 text-stone-400" />
              ) : (
                <ChevronRight className="h-4 w-4 shrink-0 text-stone-400" />
              )}
            </button>

            {dataMenuOpen && (
              <div className="ml-4 space-y-1 border-l border-stone-200/80 pl-2.5">
                {DATA_SUB_ITEMS.filter((sub) => canAccessNav(permissions, sub.key)).map((sub) => {
                  const SubIcon = sub.icon
                  const active = activeNav === sub.key
                  return (
                    <button
                      key={sub.key}
                      type="button"
                      onClick={() => handleNavClick(sub.key)}
                      className={`flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-sm font-medium transition ${active
                        ? 'bg-emerald-700 text-white shadow-sm'
                        : 'text-stone-600 hover:bg-emerald-50/70 hover:text-emerald-900'
                        }`}
                    >
                      <SubIcon
                        className={`h-4 w-4 shrink-0 ${active ? 'text-emerald-100' : 'text-stone-400'
                          }`}
                      />
                      <span className="truncate">{sub.label}</span>
                    </button>
                  )
                })}
              </div>
            )}
          </div>
        )}

        {/* Settings (Manager only — protects Cấu hình HĐĐT, Quản lý phòng khám & Quản lý người dùng) */}
        {isManager && (
          <div className="space-y-1">
            <button
              type="button"
              onClick={() => setSettingsMenuOpen((prev) => !prev)}
              className={`flex w-full items-center justify-between gap-3 rounded-xl px-3.5 py-2.5 text-left text-sm font-medium transition ${isSettingsSectionActive
                ? 'bg-emerald-50 text-emerald-900'
                : 'text-stone-600 hover:bg-emerald-50/70 hover:text-emerald-900'
                }`}
            >
              <span className="flex min-w-0 items-center gap-3">
                <Settings
                  className={`h-4.5 w-4.5 shrink-0 ${isSettingsSectionActive ? 'text-emerald-700' : 'text-stone-400'
                    }`}
                />
                <span className="truncate">Quản lý</span>
              </span>
              {settingsMenuOpen ? (
                <ChevronDown className="h-4 w-4 shrink-0 text-stone-400" />
              ) : (
                <ChevronRight className="h-4 w-4 shrink-0 text-stone-400" />
              )}
            </button>

            {settingsMenuOpen && (
              <div className="ml-4 space-y-1 border-l border-stone-200/80 pl-2.5">
                {SETTINGS_SUB_ITEMS.map((sub) => {
                  const SubIcon = sub.icon
                  const active = activeNav === sub.key
                  return (
                    <button
                      key={sub.key}
                      type="button"
                      onClick={() => handleNavClick(sub.key)}
                      className={`flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-sm font-medium transition ${active
                        ? 'bg-emerald-700 text-white shadow-sm'
                        : 'text-stone-600 hover:bg-emerald-50/70 hover:text-emerald-900'
                        }`}
                    >
                      <SubIcon
                        className={`h-4 w-4 shrink-0 ${active ? 'text-emerald-100' : 'text-stone-400'
                          }`}
                      />
                      <span className="truncate">{sub.label}</span>
                    </button>
                  )
                })}
              </div>
            )}
          </div>
        )}
      </nav>

      <div className="border-t border-stone-200/80 p-3">
        <div className="mb-2 flex items-center gap-3 rounded-xl bg-stone-50 px-3 py-2.5">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-emerald-100 text-sm font-bold text-emerald-800">
            {doctorName.charAt(0).toUpperCase()}
          </div>
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-semibold text-stone-900">{doctorName}</p>
            <p className="truncate text-xs text-stone-500">{user?.email}</p>
          </div>
        </div>
        <button
          type="button"
          onClick={handleSignOut}
          disabled={signingOut}
          className="flex w-full items-center justify-center gap-2 rounded-xl border border-stone-200 bg-white px-3 py-2 text-sm font-medium text-stone-700 transition hover:border-rose-200 hover:bg-rose-50 hover:text-rose-700 disabled:opacity-60"
        >
          <LogOut className="h-4 w-4" />
          {signingOut ? 'Đang đăng xuất...' : 'Đăng xuất'}
        </button>
      </div>
    </div>
  )

  return (
    <div className="min-h-screen bg-[#F6F8F5] text-stone-900">
      {/* Desktop Sidebar */}
      <aside className="no-print fixed inset-y-0 left-0 z-30 hidden w-68 border-r border-stone-200/80 bg-white lg:block">
        {renderSidebarContent()}
      </aside>

      {/* Mobile Slide-Over Drawer */}
      {mobileMenuOpen && (
        <div className="no-print fixed inset-0 z-50 lg:hidden">
          <div
            className="fixed inset-0 bg-stone-950/45 backdrop-blur-[1px]"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="fixed inset-y-0 left-0 flex w-72 max-w-[85vw] flex-col bg-white shadow-2xl">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(false)}
              aria-label="Đóng menu"
              className="absolute right-3 top-4 rounded-lg p-1.5 text-stone-500 hover:bg-stone-100"
            >
              <X className="h-5 w-5" />
            </button>
            {renderSidebarContent()}
          </aside>
        </div>
      )}

      {/* Main Content */}
      <div className="flex min-h-screen flex-col lg:pl-68">
        <header className="no-print sticky top-0 z-20 flex items-center justify-between gap-4 border-b border-stone-200/80 bg-white/90 px-4 py-3.5 backdrop-blur-md sm:px-6 lg:px-8">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Mở menu điều hướng"
              className="rounded-xl border border-stone-200 p-2 text-stone-700 hover:bg-stone-50 lg:hidden"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="min-w-0">
              <h1 className="truncate text-base font-bold text-stone-900 sm:text-lg">
                {currentNav.label}
              </h1>
              <p className="hidden text-xs text-stone-500 sm:block">
                {currentNav.parentLabel && currentNav.parentLabel !== currentNav.label
                  ? `${currentNav.parentLabel} • `
                  : ''}
                {clinicName} • {profile?.role || 'Bác sĩ'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            <span className="hidden items-center gap-1.5 rounded-full bg-emerald-50 px-3 py-1 text-xs font-medium text-emerald-800 ring-1 ring-emerald-200/70 md:inline-flex">
              <span className="h-2 w-2 rounded-full bg-emerald-500" />
              Kết nối Supabase
            </span>
            <div ref={accountMenuRef} className="relative">
              <button
                type="button"
                onClick={() => setAccountMenuOpen((prev) => !prev)}
                aria-expanded={accountMenuOpen}
                aria-haspopup="menu"
                className={`flex items-center gap-2 rounded-xl border bg-white px-2.5 py-1.5 text-sm font-medium text-stone-700 transition hover:bg-stone-50 ${accountMenuOpen ? 'border-emerald-500 ring-2 ring-emerald-500/15' : 'border-stone-200'
                  }`}
              >
                <span className="flex h-6 w-6 items-center justify-center rounded-full bg-emerald-100 text-xs font-bold text-emerald-800">
                  {doctorName.charAt(0).toUpperCase()}
                </span>
                <span className="hidden max-w-36 truncate sm:inline">{doctorName}</span>
                <ChevronDown
                  className={`hidden h-3.5 w-3.5 text-stone-400 transition sm:block ${accountMenuOpen ? 'rotate-180' : ''
                    }`}
                />
              </button>

              {accountMenuOpen && (
                <div className="absolute right-0 mt-2 w-72 max-w-[calc(100vw-2rem)] overflow-hidden rounded-2xl border border-stone-200/90 bg-white shadow-xl">
                  <div className="border-b border-stone-100 bg-stone-50/70 px-4 py-3.5">
                    <div className="flex items-center gap-3">
                      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-emerald-100 text-sm font-bold text-emerald-800">
                        {doctorName.charAt(0).toUpperCase()}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <p className="truncate text-sm font-bold text-stone-900">{doctorName}</p>
                          <span className="shrink-0 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-800 ring-1 ring-emerald-200/80">
                            {profile?.role || 'Bác sĩ'}
                          </span>
                        </div>
                        <p className="mt-0.5 truncate text-xs text-stone-500">{user?.email}</p>
                      </div>
                    </div>
                  </div>

                  <div className="space-y-1 p-2">
                    <button
                      type="button"
                      onClick={() => {
                        setAccountMenuOpen(false)
                        onSelectNav('user_profile')
                      }}
                      className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs font-semibold text-stone-700 transition hover:bg-stone-100"
                    >
                      <User className="h-4 w-4 text-stone-500" />
                      Thông tin người dùng
                    </button>
                    <button
                      type="button"
                      onClick={openChangePasswordModal}
                      className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs font-semibold text-stone-700 transition hover:bg-emerald-50 hover:text-emerald-800"
                    >
                      <KeyRound className="h-4 w-4 text-emerald-700" />
                      Đổi mật khẩu
                    </button>
                    <button
                      type="button"
                      disabled={signingOut}
                      onClick={() => {
                        setAccountMenuOpen(false)
                        void handleSignOut()
                      }}
                      className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs font-semibold text-rose-700 transition hover:bg-rose-50 disabled:opacity-60"
                    >
                      <LogOut className="h-4 w-4" />
                      {signingOut ? 'Đang đăng xuất...' : 'Đăng xuất khỏi hệ thống'}
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </header>

        <main
          className={
            activeNav === 'records'
              ? 'w-full flex-1 px-2.5 py-2.5 sm:px-3'
              : 'mx-auto w-full max-w-7xl flex-1 px-4 py-6 sm:px-6 lg:px-8'
          }
        >
          {children}
        </main>
      </div>

      {/* Change Own Password Modal */}
      <Modal
        open={changePasswordOpen}
        onClose={() => setChangePasswordOpen(false)}
        title="Đổi mật khẩu đăng nhập"
        subtitle={`Cập nhật mật khẩu mới cho tài khoản ${user?.email ?? ''}`}
        maxWidthClass="max-w-md"
      >
        <form onSubmit={handleChangeOwnPassword} className="space-y-4">
          <div>
            <label className="mb-1 block text-sm font-medium text-stone-700">
              Mật khẩu hiện tại <span className="text-rose-500">*</span>
            </label>
            <div className="relative">
              <input
                type={showChangePassword ? 'text' : 'password'}
                required
                autoComplete="current-password"
                value={passwordForm.currentPassword}
                onChange={(e) =>
                  setPasswordForm({ ...passwordForm, currentPassword: e.target.value })
                }
                placeholder="Nhập mật khẩu hiện tại"
                className="w-full rounded-xl border border-stone-200 py-2 pl-3.5 pr-10 text-sm outline-none focus:border-emerald-600"
              />
              <button
                type="button"
                onClick={() => setShowChangePassword((prev) => !prev)}
                aria-label={showChangePassword ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-stone-400 hover:text-stone-600"
              >
                {showChangePassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>

          <div>
            <label className="mb-1 block text-sm font-medium text-stone-700">
              Mật khẩu mới <span className="text-rose-500">*</span>
            </label>
            <input
              type={showChangePassword ? 'text' : 'password'}
              required
              minLength={8}
              autoComplete="new-password"
              value={passwordForm.newPassword}
              onChange={(e) => setPasswordForm({ ...passwordForm, newPassword: e.target.value })}
              placeholder="Tối thiểu 8 ký tự"
              className="w-full rounded-xl border border-stone-200 px-3.5 py-2 text-sm outline-none focus:border-emerald-600"
            />
            <PasswordChecklist password={passwordForm.newPassword} />
          </div>

          <div>
            <label className="mb-1 block text-sm font-medium text-stone-700">
              Xác nhận mật khẩu mới <span className="text-rose-500">*</span>
            </label>
            <input
              type={showChangePassword ? 'text' : 'password'}
              required
              minLength={8}
              autoComplete="new-password"
              value={passwordForm.confirmNewPassword}
              onChange={(e) =>
                setPasswordForm({ ...passwordForm, confirmNewPassword: e.target.value })
              }
              placeholder="Nhập lại mật khẩu mới"
              className="w-full rounded-xl border border-stone-200 px-3.5 py-2 text-sm outline-none focus:border-emerald-600"
            />
          </div>

          <div className="flex justify-end gap-2.5 border-t border-stone-200 pt-4">
            <button
              type="button"
              onClick={() => setChangePasswordOpen(false)}
              className="rounded-xl border border-stone-200 px-4 py-2 text-sm font-medium text-stone-700 hover:bg-stone-50"
            >
              Hủy
            </button>
            <button
              type="submit"
              disabled={changingPassword}
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-700 px-5 py-2 text-sm font-semibold text-white hover:bg-emerald-800 disabled:opacity-60"
            >
              <KeyRound className="h-4 w-4" />
              {changingPassword ? 'Đang lưu...' : 'Lưu'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  )
}
