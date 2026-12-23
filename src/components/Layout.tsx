import { useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import {
  Activity,
  BookOpen,
  BriefcaseMedical,
  ChevronDown,
  ChevronRight,
  ClipboardList,
  Database,
  FileHeart,
  Leaf,
  LayoutDashboard,
  LogOut,
  Menu,
  PenTool,
  Pill,
  Receipt,
  ScrollText,
  Settings,
  Users,
  X,
} from 'lucide-react'
import { useAuth } from '../contexts/AuthContext'
import { useDoctorSignatures } from '../lib/signatureUtils'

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
  | 'signatures'
  | 'settings'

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

const CLINIC_SUB_ITEMS: NavItem[] = [
  { key: 'records', label: 'Phòng khám YHCT', icon: ClipboardList, parentLabel: 'Phòng khám' },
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
  { key: 'signatures', label: 'Chữ ký', icon: PenTool, parentLabel: 'Dữ liệu' },
]

const SETTINGS_NAV_ITEM: NavItem = {
  key: 'settings',
  label: 'Cài đặt phòng khám',
  icon: Settings,
}

const ALL_NAV_ITEMS: NavItem[] = [
  ...TOP_NAV_ITEMS,
  ...CLINIC_SUB_ITEMS,
  ...MIDDLE_NAV_ITEMS,
  ...DATA_SUB_ITEMS,
  SETTINGS_NAV_ITEM,
]

interface LayoutProps {
  activeNav: NavKey
  onSelectNav: (nav: NavKey) => void
  children: ReactNode
}

export function Layout({ activeNav, onSelectNav, children }: LayoutProps) {
  const { profile, clinic, user, signOut } = useAuth()
  // Warm clinic doctor signatures cache early so print portals render them immediately
  useDoctorSignatures(clinic?.id)
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false)
  const [signingOut, setSigningOut] = useState(false)
  const isClinicSectionActive = CLINIC_SUB_ITEMS.some((item) => item.key === activeNav)
  const [clinicMenuOpen, setClinicMenuOpen] = useState(isClinicSectionActive)
  const isDataSectionActive = DATA_SUB_ITEMS.some((item) => item.key === activeNav)
  const [dataMenuOpen, setDataMenuOpen] = useState(isDataSectionActive)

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

  const currentNav = ALL_NAV_ITEMS.find((n) => n.key === activeNav) ?? TOP_NAV_ITEMS[0]
  const clinicName = clinic?.name || profile?.clinic_name || 'Phòng chẩn trị YHCT Minh Quân'
  const clinicLogo = clinic?.logo_url || '/logo-minh-quan.jpg'
  const doctorName = profile?.full_name || user?.email?.split('@')[0] || 'Bác sĩ YHCT'

  const handleNavClick = (key: NavKey) => {
    onSelectNav(key)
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
        {TOP_NAV_ITEMS.map((item) => {
          const Icon = item.icon
          const active = activeNav === item.key
          return (
            <button
              key={item.key}
              type="button"
              onClick={() => handleNavClick(item.key)}
              className={`flex w-full items-center gap-3 rounded-xl px-3.5 py-2.5 text-left text-sm font-medium transition ${
                active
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
        <div className="space-y-1">
          <button
            type="button"
            onClick={() => setClinicMenuOpen((prev) => !prev)}
            className={`flex w-full items-center justify-between gap-3 rounded-xl px-3.5 py-2.5 text-left text-sm font-medium transition ${
              isClinicSectionActive
                ? 'bg-emerald-50 text-emerald-900'
                : 'text-stone-600 hover:bg-emerald-50/70 hover:text-emerald-900'
            }`}
          >
            <span className="flex min-w-0 items-center gap-3">
              <ClipboardList
                className={`h-4.5 w-4.5 shrink-0 ${
                  isClinicSectionActive ? 'text-emerald-700' : 'text-stone-400'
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
              {CLINIC_SUB_ITEMS.map((sub) => {
                const SubIcon = sub.icon
                const active = activeNav === sub.key
                return (
                  <button
                    key={sub.key}
                    type="button"
                    onClick={() => handleNavClick(sub.key)}
                    className={`flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-sm font-medium transition ${
                      active
                        ? 'bg-emerald-700 text-white shadow-sm'
                        : 'text-stone-600 hover:bg-emerald-50/70 hover:text-emerald-900'
                    }`}
                  >
                    <SubIcon
                      className={`h-4 w-4 shrink-0 ${
                        active ? 'text-emerald-100' : 'text-stone-400'
                      }`}
                    />
                    <span className="truncate">{sub.label}</span>
                  </button>
                )
              })}
            </div>
          )}
        </div>

        {MIDDLE_NAV_ITEMS.map((item) => {
          const Icon = item.icon
          const active = activeNav === item.key
          return (
            <button
              key={item.key}
              type="button"
              onClick={() => handleNavClick(item.key)}
              className={`flex w-full items-center gap-3 rounded-xl px-3.5 py-2.5 text-left text-sm font-medium transition ${
                active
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
        <div className="space-y-1">
          <button
            type="button"
            onClick={() => setDataMenuOpen((prev) => !prev)}
            className={`flex w-full items-center justify-between gap-3 rounded-xl px-3.5 py-2.5 text-left text-sm font-medium transition ${
              isDataSectionActive
                ? 'bg-emerald-50 text-emerald-900'
                : 'text-stone-600 hover:bg-emerald-50/70 hover:text-emerald-900'
            }`}
          >
            <span className="flex min-w-0 items-center gap-3">
              <Database
                className={`h-4.5 w-4.5 shrink-0 ${
                  isDataSectionActive ? 'text-emerald-700' : 'text-stone-400'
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
              {DATA_SUB_ITEMS.map((sub) => {
                const SubIcon = sub.icon
                const active = activeNav === sub.key
                return (
                  <button
                    key={sub.key}
                    type="button"
                    onClick={() => handleNavClick(sub.key)}
                    className={`flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-sm font-medium transition ${
                      active
                        ? 'bg-emerald-700 text-white shadow-sm'
                        : 'text-stone-600 hover:bg-emerald-50/70 hover:text-emerald-900'
                    }`}
                  >
                    <SubIcon
                      className={`h-4 w-4 shrink-0 ${
                        active ? 'text-emerald-100' : 'text-stone-400'
                      }`}
                    />
                    <span className="truncate">{sub.label}</span>
                  </button>
                )
              })}
            </div>
          )}
        </div>

        {/* Settings */}
        {(() => {
          const SettingsIcon = SETTINGS_NAV_ITEM.icon
          const active = activeNav === SETTINGS_NAV_ITEM.key
          return (
            <button
              key={SETTINGS_NAV_ITEM.key}
              type="button"
              onClick={() => handleNavClick(SETTINGS_NAV_ITEM.key)}
              className={`flex w-full items-center gap-3 rounded-xl px-3.5 py-2.5 text-left text-sm font-medium transition ${
                active
                  ? 'bg-emerald-700 text-white shadow-sm'
                  : 'text-stone-600 hover:bg-emerald-50/70 hover:text-emerald-900'
              }`}
            >
              <SettingsIcon
                className={`h-4.5 w-4.5 shrink-0 ${active ? 'text-emerald-100' : 'text-stone-400'}`}
              />
              <span className="truncate">{SETTINGS_NAV_ITEM.label}</span>
            </button>
          )
        })()}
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
            <button
              type="button"
              onClick={() => onSelectNav('settings')}
              className="flex items-center gap-2 rounded-xl border border-stone-200 bg-white px-2.5 py-1.5 text-sm font-medium text-stone-700 transition hover:bg-stone-50"
            >
              <span className="flex h-6 w-6 items-center justify-center rounded-full bg-emerald-100 text-xs font-bold text-emerald-800">
                {doctorName.charAt(0).toUpperCase()}
              </span>
              <span className="hidden max-w-32 truncate sm:inline">{doctorName}</span>
            </button>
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
    </div>
  )
}
