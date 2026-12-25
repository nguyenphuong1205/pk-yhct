export type StaffRole =
  | 'Quản lý'
  | 'Bác sĩ'
  | 'Y sĩ'
  | 'Điều dưỡng'
  | 'Lễ tân'
  | 'Nhà thuốc'

export type AppNavKey =
  | 'dashboard'
  | 'patients'
  | 'records'
  | 'national_prescriptions'
  | 'history'
  | 'invoices'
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

export interface RolePermissions {
  role: StaffRole
  defaultNav: AppNavKey
  allowedNavs: readonly AppNavKey[]
  canManageClinic: boolean
  canViewAuditLog: boolean
  canEditClinical: boolean
  canEditVitals: boolean
  canManagePatients: boolean
  canDeleteRecords: boolean
  canManageInvoices: boolean
  canCancelInvoices: boolean
  canDispensePharmacy: boolean
  canManageInventory: boolean
  canManageCatalogs: boolean
}

export const ROLE_META: Record<
  StaffRole,
  { badgeClass: string; summary: string }
> = {
  'Quản lý': {
    badgeClass: 'bg-amber-50 text-amber-800 ring-amber-200',
    summary: 'Toàn quyền hệ thống, cấu hình HĐĐT, quản lý nhân sự, phòng khám, Nhật ký kiểm toán & xóa dữ liệu.',
  },
  'Bác sĩ': {
    badgeClass: 'bg-emerald-50 text-emerald-800 ring-emerald-200',
    summary: 'Khám chữa bệnh, lập/sửa Bệnh án, kê đơn thuốc, chỉ định thủ thuật, quản lý danh mục chuyên môn.',
  },
  'Y sĩ': {
    badgeClass: 'bg-sky-50 text-sky-800 ring-sky-200',
    summary: 'Khám chữa bệnh, lập/sửa Bệnh án, kê đơn, chỉ định thủ thuật, quản lý bệnh nhân & danh mục.',
  },
  'Điều dưỡng': {
    badgeClass: 'bg-teal-50 text-teal-800 ring-teal-200',
    summary: 'Tiếp nhận bệnh nhân, cập nhật sinh hiệu, xem chỉ định/hồ sơ bệnh án (chỉ đọc), xuất vật tư y tế.',
  },
  'Lễ tân': {
    badgeClass: 'bg-violet-50 text-violet-800 ring-violet-200',
    summary: 'Tiếp đón & nhận bệnh, thu phí, xuất & đồng bộ Hóa đơn điện tử (không sửa chẩn đoán, đơn thuốc hay bệnh án).',
  },
  'Nhà thuốc': {
    badgeClass: 'bg-orange-50 text-orange-800 ring-orange-200',
    summary: 'Soạn & phát thuốc theo đơn, quét QR hàng đợi, quản lý Kho thuốc & Vật tư (không truy cập bệnh án & tài chính).',
  },
}

const ALL_CLINICAL_NAVS: AppNavKey[] = [
  'dashboard',
  'patients',
  'records',
  'national_prescriptions',
  'history',
  'invoices',
  'pharmacy',
  'herbs',
  'treatments',
  'diseases',
  'formulas',
  'chart_templates',
  'signatures',
  'user_profile',
]

export function getRolePermissions(rawRole: string | null | undefined): RolePermissions {
  const role = (rawRole || 'Bác sĩ') as StaffRole

  if (role === 'Quản lý') {
    return {
      role: 'Quản lý',
      defaultNav: 'dashboard',
      allowedNavs: [
        ...ALL_CLINICAL_NAVS,
        'settings',
        'clinic_rooms',
        'clinic_users',
        'audit_logs',
        'backups',
      ],
      canManageClinic: true,
      canViewAuditLog: true,
      canEditClinical: true,
      canEditVitals: true,
      canManagePatients: true,
      canDeleteRecords: true,
      canManageInvoices: true,
      canCancelInvoices: true,
      canDispensePharmacy: true,
      canManageInventory: true,
      canManageCatalogs: true,
    }
  }

  if (role === 'Bác sĩ' || role === 'Y sĩ') {
    return {
      role,
      defaultNav: 'dashboard',
      allowedNavs: ALL_CLINICAL_NAVS,
      canManageClinic: false,
      canViewAuditLog: false,
      canEditClinical: true,
      canEditVitals: true,
      canManagePatients: true,
      canDeleteRecords: false,
      canManageInvoices: true,
      canCancelInvoices: false,
      canDispensePharmacy: true,
      canManageInventory: true,
      canManageCatalogs: true,
    }
  }

  if (role === 'Điều dưỡng') {
    return {
      role: 'Điều dưỡng',
      defaultNav: 'dashboard',
      allowedNavs: ['dashboard', 'patients', 'records', 'history', 'herbs', 'user_profile'],
      canManageClinic: false,
      canViewAuditLog: false,
      canEditClinical: false,
      canEditVitals: true,
      canManagePatients: true,
      canDeleteRecords: false,
      canManageInvoices: false,
      canCancelInvoices: false,
      canDispensePharmacy: false,
      canManageInventory: true,
      canManageCatalogs: false,
    }
  }

  if (role === 'Lễ tân') {
    return {
      role: 'Lễ tân',
      defaultNav: 'patients',
      allowedNavs: ['dashboard', 'patients', 'records', 'invoices', 'user_profile'],
      canManageClinic: false,
      canViewAuditLog: false,
      canEditClinical: false,
      canEditVitals: false,
      canManagePatients: true,
      canDeleteRecords: false,
      canManageInvoices: true,
      canCancelInvoices: false,
      canDispensePharmacy: false,
      canManageInventory: false,
      canManageCatalogs: false,
    }
  }

  if (role === 'Nhà thuốc') {
    return {
      role: 'Nhà thuốc',
      defaultNav: 'pharmacy',
      allowedNavs: ['pharmacy', 'herbs', 'user_profile'],
      canManageClinic: false,
      canViewAuditLog: false,
      canEditClinical: false,
      canEditVitals: false,
      canManagePatients: false,
      canDeleteRecords: false,
      canManageInvoices: false,
      canCancelInvoices: false,
      canDispensePharmacy: true,
      canManageInventory: true,
      canManageCatalogs: false,
    }
  }

  // Safe restrictive default for any unknown role
  return {
    role: 'Lễ tân',
    defaultNav: 'dashboard',
    allowedNavs: ['dashboard', 'user_profile'],
    canManageClinic: false,
    canViewAuditLog: false,
    canEditClinical: false,
    canEditVitals: false,
    canManagePatients: false,
    canDeleteRecords: false,
    canManageInvoices: false,
    canCancelInvoices: false,
    canDispensePharmacy: false,
    canManageInventory: false,
    canManageCatalogs: false,
  }
}

export function canAccessNav(perms: RolePermissions, nav: AppNavKey): boolean {
  return perms.allowedNavs.includes(nav)
}
