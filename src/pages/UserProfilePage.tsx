import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { MapPin, Save, User } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../contexts/AuthContext'
import { STAFF_ROLES } from '../lib/format'
import type { Clinic } from '../types/database'

interface UserProfilePageProps {
  onNotify: (message: string, type?: 'success' | 'error') => void
}

export function UserProfilePage({ onNotify }: UserProfilePageProps) {
  const { user, profile, refreshProfile } = useAuth()
  const [clinics, setClinics] = useState<Clinic[]>([])
  const [loadingClinics, setLoadingClinics] = useState(true)
  const [fullName, setFullName] = useState('')
  const [role, setRole] = useState<string>('Bác sĩ')
  const [specialty, setSpecialty] = useState('')
  const [selectedClinicId, setSelectedClinicId] = useState('')
  const [phone, setPhone] = useState('')
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    let active = true
    supabase
      .from('clinics')
      .select('*')
      .eq('is_active', true)
      .order('name', { ascending: true })
      .then(({ data }) => {
        if (!active) return
        setClinics(data ?? [])
        setLoadingClinics(false)
      })
    return () => {
      active = false
    }
  }, [])

  useEffect(() => {
    if (!profile) return
    setFullName(profile.full_name || '')
    setRole(profile.role || 'Bác sĩ')
    setSpecialty(profile.specialty ?? '')
    setPhone(profile.phone || '')

    if (profile.clinic_id) {
      setSelectedClinicId(String(profile.clinic_id))
    } else if (clinics.length > 0) {
      const matched = clinics.find((c) => c.name === profile.clinic_name)
      setSelectedClinicId(matched ? String(matched.id) : String(clinics[0].id))
    }
  }, [profile, clinics])

  const isManager = profile?.role === 'Quản lý'
  const isClinicLocked = Boolean(profile?.clinic_id)
  const selectedClinic = clinics.find((c) => String(c.id) === selectedClinicId) ?? null

  const handleClinicChange = (nextId: string) => {
    setSelectedClinicId(nextId)
    const found = clinics.find((c) => String(c.id) === nextId)
    if (found?.phone && !phone) {
      setPhone(found.phone)
    }
  }

  const handleSave = async (e: FormEvent) => {
    e.preventDefault()
    if (!user) return
    if (!selectedClinic) {
      onNotify('Vui lòng chọn phòng khám trong danh sách.', 'error')
      return
    }
    setSaving(true)
    try {
      const updatePayload = isManager
        ? {
            full_name: fullName.trim() || 'Bác sĩ YHCT',
            role: role || profile?.role || 'Bác sĩ',
            specialty: specialty.trim(),
            phone: phone.trim() || null,
          }
        : {
            phone: phone.trim() || null,
          }

      const { error } = await supabase
        .from('profiles')
        .update(updatePayload)
        .eq('id', user.id)
      if (error) throw error
      await refreshProfile()
      onNotify('Đã lưu thông tin người dùng thành công.')
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Không thể lưu thông tin người dùng.', 'error')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <section className="rounded-2xl bg-white p-6 shadow-xs ring-1 ring-stone-200/80">
        <div className="mb-5 flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700">
            <User className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-base font-bold text-stone-900">Thông tin người dùng</h2>
            <p className="text-xs text-stone-500">
              Cập nhật hồ sơ cá nhân và cơ sở phòng khám đang công tác
            </p>
          </div>
        </div>

        <form onSubmit={handleSave} className="space-y-4">
          <div>
            <label className="mb-1 block text-sm font-medium text-stone-700">
              Cơ sở phòng khám <span className="text-rose-500">*</span>
            </label>
            <select
              required
              disabled={loadingClinics || isClinicLocked}
              value={selectedClinicId}
              onChange={(e) => handleClinicChange(e.target.value)}
              className="w-full rounded-xl border border-stone-200 bg-white px-3.5 py-2 text-sm text-stone-900 outline-none focus:border-emerald-600 disabled:cursor-not-allowed disabled:bg-stone-50 disabled:text-stone-600"
            >
              {loadingClinics ? (
                <option value="">Đang tải danh sách phòng khám...</option>
              ) : (
                <>
                  <option value="">-- Chọn phòng khám YHCT --</option>
                  {clinics.map((clinic) => (
                    <option key={clinic.id} value={clinic.id}>
                      {clinic.name}
                    </option>
                  ))}
                </>
              )}
            </select>
            {selectedClinic && (
              <div className="mt-2 flex items-center gap-3 rounded-xl bg-stone-50 px-3.5 py-2.5 text-xs text-stone-600">
                <img
                  src={selectedClinic.logo_url || '/logo-minh-quan.jpg'}
                  alt={`Logo ${selectedClinic.name}`}
                  className="h-11 w-11 shrink-0 rounded-full bg-white object-cover p-0.5 ring-1 ring-stone-200"
                />
                <div className="min-w-0">
                  <p className="font-semibold text-stone-900">{selectedClinic.name}</p>
                  <p className="mt-0.5 flex items-center gap-1 text-stone-600">
                    <MapPin className="h-3.5 w-3.5 shrink-0 text-emerald-700" />
                    <span>
                      Mã cơ sở: {selectedClinic.code}
                      {selectedClinic.phone ? ` • ĐT: ${selectedClinic.phone}` : ''}
                      {selectedClinic.address ? ` • ${selectedClinic.address}` : ''}
                    </span>
                  </p>
                </div>
              </div>
            )}
          </div>

          {!isManager && (
            <div className="rounded-xl border border-amber-200/80 bg-amber-50/70 px-3.5 py-2.5 text-xs text-amber-900">
              Chỉ <strong>Quản lý</strong> mới có quyền chỉnh sửa <strong>Họ và tên</strong>,{' '}
              <strong>Chức vụ</strong> và <strong>Chuyên khoa</strong>. Bạn có thể cập nhật{' '}
              <strong>Số điện thoại liên hệ</strong>.
            </div>
          )}

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-sm font-medium text-stone-700">Họ và tên</label>
              <input
                type="text"
                required
                disabled={!isManager}
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                className="w-full rounded-xl border border-stone-200 px-3.5 py-2 text-sm outline-none focus:border-emerald-600 disabled:cursor-not-allowed disabled:bg-stone-50 disabled:text-stone-600"
              />
            </div>
            <div>
              <label className="mb-1 block text-sm font-medium text-stone-700">Chức vụ</label>
              <select
                value={role}
                disabled={!isManager}
                onChange={(e) => setRole(e.target.value)}
                className="w-full rounded-xl border border-stone-200 bg-white px-3.5 py-2 text-sm outline-none focus:border-emerald-600 disabled:cursor-not-allowed disabled:bg-stone-50 disabled:text-stone-600"
              >
                {STAFF_ROLES.map((item) => (
                  <option key={item} value={item}>
                    {item}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-sm font-medium text-stone-700">Chuyên khoa</label>
              <input
                type="text"
                disabled={!isManager}
                value={specialty}
                onChange={(e) => setSpecialty(e.target.value)}
                className="w-full rounded-xl border border-stone-200 px-3.5 py-2 text-sm outline-none focus:border-emerald-600 disabled:cursor-not-allowed disabled:bg-stone-50 disabled:text-stone-600"
              />
            </div>
            <div>
              <label className="mb-1 block text-sm font-medium text-stone-700">
                Số điện thoại liên hệ
              </label>
              <input
                type="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="024 xxxx xxxx / 09xx xxx xxx"
                className="w-full rounded-xl border border-stone-200 px-3.5 py-2 text-sm outline-none focus:border-emerald-600"
              />
            </div>
          </div>

          <div className="pt-2">
            <button
              type="submit"
              disabled={saving || loadingClinics}
              className="inline-flex items-center gap-2 rounded-xl bg-emerald-700 px-5 py-2.5 text-sm font-semibold text-white hover:bg-emerald-800 disabled:opacity-60"
            >
              <Save className="h-4 w-4" />
              {saving ? 'Đang lưu...' : 'Lưu'}
            </button>
          </div>
        </form>
      </section>
    </div>
  )
}
