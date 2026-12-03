import { useState } from 'react'
import type { ReactNode } from 'react'
import {
  Activity,
  CalendarDays,
  ClipboardList,
  FileHeart,
  Leaf,
  LayoutDashboard,
  LogOut,
  Menu,
  Receipt,
  Settings,
  Users,
  X,
} from 'lucide-react'
import { useAuth } from '../contexts/AuthContext'

export type NavKey =
  | 'dashboard'
  | 'patients'
  | 'appointments'
  | 'records'
  | 'history'
  | 'invoices'
  | 'herbs'
  | 'treatments'
  | 'settings'

interface NavItem {
  key: NavKey
  label: string
  icon: typeof LayoutDashboard
}

const NAV_ITEMS: NavItem[] = [
  { key: 'dashboard', label: 'Tổng quan', icon: LayoutDashboard },
  { key: 'patients', label: 'Bệnh nhân', icon: Users },
  { key: 'appointments', label: 'Lịch hẹn', icon: CalendarDays },
  { key: 'records', label: 'Khám & Kê đơn', icon: ClipboardList },
  { key: 'history', label: 'Hồ sơ bệnh án', icon: FileHeart },
  { key: 'invoices', label: 'Hóa đơn điện tử', icon: Receipt },
  { key: 'herbs', label: 'Kho thuốc & Vật tư', icon: Leaf },
  { key: 'treatments', label: 'Thủ thuật YHCT', icon: Activity },
  { key: 'settings', label: 'Cài đặt phòng khám', icon: Settings },
]

interface LayoutProps {
  activeNav: NavKey
  onSelectNav: (nav: NavKey) => void
  children: ReactNode
}

export function Layout({ activeNav, onSelectNav, children }: LayoutProps) {
  const { profile, clinic, user, signOut } = useAuth()
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false)
  const [signingOut, setSigningOut] = useState(false)

  const currentNav = NAV_ITEMS.find((n) => n.key === activeNav) ?? NAV_ITEMS[0]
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
          <p className="break-words text-sm font-bold leading-snug text-stone-900">{clinicName}</p>
        </div>
      </div>

      <nav className="flex-1 space-y-1 overflow-y-auto px-3 py-4">
        {NAV_ITEMS.map((item) => {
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

        <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 sm:px-6 lg:px-8">
          {children}
        </main>
      </div>
    </div>
  )
}
