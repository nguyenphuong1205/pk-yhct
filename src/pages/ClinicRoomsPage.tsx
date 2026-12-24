import { useCallback, useEffect, useMemo, useState } from 'react'
import type { FormEvent } from 'react'
import {
  Building2,
  CheckCircle2,
  Edit3,
  PauseCircle,
  Plus,
  RotateCcw,
  Search,
  ShieldAlert,
  Trash2,
} from 'lucide-react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../contexts/AuthContext'
import { Modal } from '../components/Modal'
import { DEFAULT_PAGE_SIZE, PaginationBar, usePagination } from '../components/PaginationBar'
import { notifyClinicRoomsChanged } from '../lib/clinicRooms'
import type { ClinicRoom } from '../types/database'

interface ClinicRoomsPageProps {
  onNotify: (message: string, type?: 'success' | 'error') => void
}

export function ClinicRoomsPage({ onNotify }: ClinicRoomsPageProps) {
  const { user, isManager } = useAuth()
  const [rooms, setRooms] = useState<ClinicRoom[]>([])
  const [roomUsageCounts, setRoomUsageCounts] = useState<Record<string, number>>({})
  const [loading, setLoading] = useState(true)
  const [search, setSearch] = useState('')

  // Add / Edit modal state
  const [modalOpen, setModalOpen] = useState(false)
  const [editingRoom, setEditingRoom] = useState<ClinicRoom | null>(null)
  const [saving, setSaving] = useState(false)
  const [form, setForm] = useState({
    room_code: '',
    name: '',
    description: '',
    sort_order: '1',
    is_active: true,
  })

  const loadData = useCallback(async () => {
    setLoading(true)
    const [roomsRes, recordsRes] = await Promise.all([
      supabase
        .from('clinic_rooms')
        .select('*')
        .order('sort_order', { ascending: true })
        .order('id', { ascending: true }),
      supabase.from('medical_records').select('room'),
    ])

    if (roomsRes.error) {
      onNotify('Không thể tải danh sách phòng khám.', 'error')
    } else {
      setRooms(roomsRes.data ?? [])
    }

    if (!recordsRes.error && recordsRes.data) {
      const counts: Record<string, number> = {}
      for (const row of recordsRes.data) {
        const key = (row.room || '').trim()
        if (key) {
          counts[key] = (counts[key] ?? 0) + 1
        }
      }
      setRoomUsageCounts(counts)
    }

    setLoading(false)
  }, [onNotify])

  useEffect(() => {
    if (isManager) {
      void loadData()
    } else {
      setLoading(false)
    }
  }, [isManager, loadData])

  const filteredRooms = useMemo(() => {
    const q = search.trim().toLowerCase()
    if (!q) return rooms
    return rooms.filter(
      (r) =>
        r.name.toLowerCase().includes(q) ||
        r.room_code.toLowerCase().includes(q) ||
        (r.description ?? '').toLowerCase().includes(q)
    )
  }, [rooms, search])

  const { page, setPage, totalPages, pageItems } = usePagination(
    filteredRooms,
    DEFAULT_PAGE_SIZE,
    search
  )

  if (!isManager) {
    return (
      <div className="mx-auto max-w-xl rounded-2xl border border-amber-200 bg-amber-50/70 p-8 text-center">
        <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-amber-100 text-amber-700">
          <ShieldAlert className="h-6 w-6" />
        </div>
        <h2 className="text-base font-bold text-stone-900">Không có quyền truy cập</h2>
        <p className="mt-1.5 text-sm text-stone-600">
          Chức năng <strong>Quản lý phòng khám</strong> chỉ được cấp quyền cho tài khoản{' '}
          <strong>Quản lý</strong>.
        </p>
      </div>
    )
  }

  const openAddModal = () => {
    const nextOrder =
      rooms.length > 0 ? Math.max(...rooms.map((r) => Number(r.sort_order) || 0)) + 1 : 1
    const suggestedCode = `PK${String(nextOrder).padStart(2, '0')}`
    setEditingRoom(null)
    setForm({
      room_code: suggestedCode,
      name: '',
      description: '',
      sort_order: String(nextOrder),
      is_active: true,
    })
    setModalOpen(true)
  }

  const openEditModal = (room: ClinicRoom) => {
    setEditingRoom(room)
    setForm({
      room_code: room.room_code,
      name: room.name,
      description: room.description ?? '',
      sort_order: String(room.sort_order ?? 1),
      is_active: room.is_active,
    })
    setModalOpen(true)
  }

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    if (!user || !isManager) return

    const cleanCode = form.room_code.trim().toUpperCase()
    const cleanName = form.name.trim()
    if (!cleanCode) {
      onNotify('Vui lòng nhập mã phòng khám (VD: PK01).', 'error')
      return
    }
    if (!cleanName) {
      onNotify('Vui lòng nhập tên phòng khám.', 'error')
      return
    }

    const dupName = rooms.find(
      (r) => r.name.trim().toLowerCase() === cleanName.toLowerCase() && r.id !== editingRoom?.id
    )
    if (dupName) {
      onNotify(`Tên phòng khám "${cleanName}" đã tồn tại.`, 'error')
      return
    }
    const dupCode = rooms.find(
      (r) =>
        r.room_code.trim().toUpperCase() === cleanCode && r.id !== editingRoom?.id
    )
    if (dupCode) {
      onNotify(`Mã phòng "${cleanCode}" đã tồn tại.`, 'error')
      return
    }

    const parsedOrder = Math.max(1, Number(form.sort_order) || 1)
    setSaving(true)
    try {
      if (editingRoom) {
        const oldName = editingRoom.name
        const { error } = await supabase
          .from('clinic_rooms')
          .update({
            room_code: cleanCode,
            name: cleanName,
            description: form.description.trim() || null,
            sort_order: parsedOrder,
            is_active: form.is_active,
          })
          .eq('id', editingRoom.id)
        if (error) throw error

        // Sync open/uninvoiced medical records if room was renamed so patients stay in the renamed room
        if (oldName !== cleanName) {
          await supabase
            .from('medical_records')
            .update({ room: cleanName })
            .eq('room', oldName)
            .neq('exam_status', 'Hoàn tất')
        }

        onNotify(`Đã cập nhật phòng khám "${cleanName}".`)
      } else {
        const { error } = await supabase.from('clinic_rooms').insert({
          user_id: user.id,
          room_code: cleanCode,
          name: cleanName,
          description: form.description.trim() || null,
          sort_order: parsedOrder,
          is_active: form.is_active,
        })
        if (error) throw error
        onNotify(`Đã thêm phòng khám "${cleanName}" thành công.`)
      }

      setModalOpen(false)
      notifyClinicRoomsChanged()
      await loadData()
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : 'Không thể lưu thông tin phòng khám.',
        'error'
      )
    } finally {
      setSaving(false)
    }
  }

  const handleToggleActive = async (room: ClinicRoom) => {
    if (!isManager) return
    const activeCount = rooms.filter((r) => r.is_active).length
    if (room.is_active && activeCount <= 1) {
      onNotify('Cần giữ lại ít nhất 1 phòng khám đang hoạt động.', 'error')
      return
    }

    const { error } = await supabase
      .from('clinic_rooms')
      .update({ is_active: !room.is_active })
      .eq('id', room.id)

    if (error) {
      onNotify('Không thể cập nhật trạng thái phòng khám.', 'error')
      return
    }
    notifyClinicRoomsChanged()
    onNotify(
      !room.is_active
        ? `Đã kích hoạt lại "${room.name}".`
        : `Đã tạm ngưng "${room.name}" (ẩn khỏi menu Phòng khám).`
    )
    await loadData()
  }

  const handleDeactivate = async (room: ClinicRoom) => {
    if (!isManager) return
    if (!room.is_active) {
      onNotify(`Phòng khám "${room.name}" hiện đã ở trạng thái Tạm ngưng (Inactive).`)
      return
    }
    const activeCount = rooms.filter((r) => r.is_active).length
    if (activeCount <= 1) {
      onNotify('Cần giữ lại ít nhất 1 phòng khám đang hoạt động.', 'error')
      return
    }

    const confirmMsg = `Chuyển phòng khám "${room.name}" (${room.room_code}) sang trạng thái Tạm ngưng (Inactive)? Phòng sẽ ẩn khỏi menu Phòng khám và mục Nhận bệnh, nhưng vẫn giữ nguyên dữ liệu lịch sử.`
    if (!window.confirm(confirmMsg)) return

    const { error } = await supabase
      .from('clinic_rooms')
      .update({ is_active: false })
      .eq('id', room.id)
    if (error) {
      onNotify(error.message || 'Không thể tạm ngưng phòng khám.', 'error')
      return
    }

    notifyClinicRoomsChanged()
    onNotify(`Đã chuyển phòng khám "${room.name}" sang trạng thái Tạm ngưng (Inactive).`)
    await loadData()
  }

  const activeRoomsCount = rooms.filter((r) => r.is_active).length
  const inactiveRoomsCount = rooms.length - activeRoomsCount

  return (
    <div className="space-y-5">
      {/* KPI Summary */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className="rounded-2xl bg-white p-4 shadow-xs ring-1 ring-stone-200/80">
          <p className="text-xs font-medium text-stone-500">Tổng số phòng khám</p>
          <p className="mt-1 text-2xl font-bold text-stone-900">{rooms.length}</p>
        </div>
        <div className="rounded-2xl bg-white p-4 shadow-xs ring-1 ring-stone-200/80">
          <p className="text-xs font-medium text-stone-500">Đang hoạt động</p>
          <p className="mt-1 text-2xl font-bold text-emerald-700">{activeRoomsCount}</p>
        </div>
        <div className="rounded-2xl bg-white p-4 shadow-xs ring-1 ring-stone-200/80">
          <p className="text-xs font-medium text-stone-500">Tạm ngưng</p>
          <p className="mt-1 text-2xl font-bold text-stone-500">{inactiveRoomsCount}</p>
        </div>
      </div>

      {/* Toolbar */}
      <div className="flex flex-col gap-3 rounded-2xl bg-white p-4 shadow-xs ring-1 ring-stone-200/80 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative flex-1 sm:max-w-sm">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-stone-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Tìm theo mã phòng, tên phòng khám..."
            className="w-full rounded-xl border border-stone-200 py-2 pl-10 pr-3.5 text-sm outline-none focus:border-emerald-600"
          />
        </div>

        <button
          type="button"
          onClick={openAddModal}
          className="inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-700 px-4 py-2 text-sm font-semibold text-white shadow-xs transition hover:bg-emerald-800"
        >
          <Plus className="h-4 w-4" />
          Thêm phòng khám
        </button>
      </div>

      {/* Rooms List */}
      <div className="rounded-2xl bg-white shadow-xs ring-1 ring-stone-200/80">
        {loading ? (
          <div className="space-y-3 p-5">
            {[1, 2, 3].map((i) => (
              <div key={i} className="h-14 animate-pulse rounded-xl bg-stone-100" />
            ))}
          </div>
        ) : filteredRooms.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-4 py-14 text-center">
            <Building2 className="mb-3 h-10 w-10 text-stone-300" />
            <p className="text-sm font-semibold text-stone-800">Không tìm thấy phòng khám nào</p>
            <p className="mt-1 text-xs text-stone-500">
              Bấm &quot;Thêm phòng khám&quot; để tạo phòng mới — phòng đang hoạt động sẽ tự động
              hiển thị dưới menu Phòng khám.
            </p>
          </div>
        ) : (
          <>
            {/* Desktop Table */}
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-stone-200 bg-stone-50/70 text-xs font-semibold uppercase tracking-wide text-stone-500">
                    <th className="w-16 px-4 py-3.5 text-center">Thứ tự</th>
                    <th className="w-28 px-4 py-3.5">Mã phòng</th>
                    <th className="px-4 py-3.5">Tên phòng khám</th>
                    <th className="px-4 py-3.5">Mô tả</th>
                    <th className="w-28 px-4 py-3.5 text-center">Lượt khám</th>
                    <th className="w-32 px-4 py-3.5 text-center">Trạng thái</th>
                    <th className="w-32 px-5 py-3.5 text-right">Thao tác</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-100">
                  {pageItems.map((room) => {
                    const usage = roomUsageCounts[room.name] ?? 0
                    return (
                      <tr
                        key={room.id}
                        className={`transition hover:bg-emerald-50/25 ${
                          !room.is_active ? 'opacity-65' : ''
                        }`}
                      >
                        <td className="px-4 py-3.5 text-center font-mono text-xs font-semibold text-stone-500">
                          {room.sort_order}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3.5">
                          <span className="inline-flex rounded-lg bg-emerald-50 px-2.5 py-1 font-mono text-xs font-bold text-emerald-800 ring-1 ring-emerald-200/70">
                            {room.room_code}
                          </span>
                        </td>
                        <td className="px-4 py-3.5 font-semibold text-stone-900">{room.name}</td>
                        <td className="px-4 py-3.5 text-xs text-stone-500">
                          {room.description || '—'}
                        </td>
                        <td className="px-4 py-3.5 text-center font-mono text-xs font-semibold text-stone-700">
                          {usage}
                        </td>
                        <td className="px-4 py-3.5 text-center">
                          <button
                            type="button"
                            onClick={() => void handleToggleActive(room)}
                            title={
                              room.is_active
                                ? 'Bấm để tạm ngưng phòng khám'
                                : 'Bấm để kích hoạt lại'
                            }
                            className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 transition ${
                              room.is_active
                                ? 'bg-emerald-50 text-emerald-800 ring-emerald-200 hover:bg-emerald-100'
                                : 'bg-stone-100 text-stone-600 ring-stone-200 hover:bg-stone-200'
                            }`}
                          >
                            {room.is_active ? (
                              <CheckCircle2 className="h-3 w-3" />
                            ) : (
                              <PauseCircle className="h-3 w-3" />
                            )}
                            {room.is_active ? 'Hoạt động' : 'Tạm ngưng'}
                          </button>
                        </td>
                        <td className="whitespace-nowrap px-5 py-3.5">
                          <div className="flex items-center justify-end gap-1">
                            <button
                              type="button"
                              onClick={() => openEditModal(room)}
                              title="Chỉnh sửa phòng khám"
                              className="rounded-lg p-1.5 text-stone-500 hover:bg-stone-100 hover:text-emerald-700"
                            >
                              <Edit3 className="h-4 w-4" />
                            </button>
                            {room.is_active ? (
                              <button
                                type="button"
                                onClick={() => void handleDeactivate(room)}
                                title="Xóa (Chuyển sang Tạm ngưng / Inactive)"
                                className="rounded-lg p-1.5 text-stone-500 hover:bg-rose-50 hover:text-rose-600"
                              >
                                <Trash2 className="h-4 w-4" />
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={() => void handleToggleActive(room)}
                                title="Kích hoạt lại phòng khám"
                                className="rounded-lg p-1.5 text-stone-500 hover:bg-emerald-50 hover:text-emerald-700"
                              >
                                <RotateCcw className="h-4 w-4" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>

            {/* Mobile List */}
            <div className="divide-y divide-stone-100 md:hidden">
              {pageItems.map((room) => {
                const usage = roomUsageCounts[room.name] ?? 0
                return (
                  <div
                    key={room.id}
                    className={`space-y-2 p-4 ${!room.is_active ? 'opacity-65' : ''}`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <span className="inline-flex rounded bg-emerald-50 px-2 py-0.5 font-mono text-[11px] font-bold text-emerald-800">
                          {room.room_code}
                        </span>
                        <p className="mt-1 text-sm font-semibold text-stone-900">{room.name}</p>
                        {room.description && (
                          <p className="text-xs text-stone-500">{room.description}</p>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => void handleToggleActive(room)}
                        className={`shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ring-1 ${
                          room.is_active
                            ? 'bg-emerald-50 text-emerald-800 ring-emerald-200'
                            : 'bg-stone-100 text-stone-600 ring-stone-200'
                        }`}
                      >
                        {room.is_active ? 'Hoạt động' : 'Tạm ngưng'}
                      </button>
                    </div>
                    <div className="flex items-center justify-between pt-1 text-xs text-stone-500">
                      <span>
                        Thứ tự: {room.sort_order} • {usage} lượt khám
                      </span>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => openEditModal(room)}
                          className="inline-flex items-center gap-1 rounded-lg border border-stone-200 px-2.5 py-1 text-xs font-medium text-stone-700"
                        >
                          <Edit3 className="h-3.5 w-3.5" />
                          Sửa
                        </button>
                        {room.is_active ? (
                          <button
                            type="button"
                            onClick={() => void handleDeactivate(room)}
                            className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1 text-xs font-medium text-rose-700"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            Ngưng
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => void handleToggleActive(room)}
                            className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-xs font-medium text-emerald-700"
                          >
                            <RotateCcw className="h-3.5 w-3.5" />
                            Kích hoạt
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                )
              })}
            </div>

            <PaginationBar
              page={page}
              totalPages={totalPages}
              totalItems={filteredRooms.length}
              pageSize={DEFAULT_PAGE_SIZE}
              onPageChange={setPage}
              itemLabel="phòng khám"
            />
          </>
        )}
      </div>

      {/* Add / Edit Room Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editingRoom ? 'Chỉnh sửa phòng khám' : 'Thêm phòng khám mới'}
        subtitle="Phòng đang hoạt động sẽ tự động xuất hiện trong menu Phòng khám và mục Nhận bệnh"
        maxWidthClass="max-w-lg"
      >
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-sm font-medium text-stone-700">
                Mã phòng <span className="text-rose-500">*</span>
              </label>
              <input
                type="text"
                required
                value={form.room_code}
                onChange={(e) => setForm({ ...form, room_code: e.target.value.toUpperCase() })}
                placeholder="PK01"
                className="w-full rounded-xl border border-stone-200 px-3.5 py-2 font-mono text-sm uppercase outline-none focus:border-emerald-600"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="mb-1 block text-sm font-medium text-stone-700">
                Tên phòng khám <span className="text-rose-500">*</span>
              </label>
              <input
                type="text"
                required
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                placeholder="VD: Phòng khám YHCT 03"
                className="w-full rounded-xl border border-stone-200 px-3.5 py-2 text-sm outline-none focus:border-emerald-600"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-sm font-medium text-stone-700">
                Thứ tự hiển thị
              </label>
              <input
                type="number"
                min="1"
                value={form.sort_order}
                onChange={(e) => setForm({ ...form, sort_order: e.target.value })}
                className="w-full rounded-xl border border-stone-200 px-3.5 py-2 text-sm outline-none focus:border-emerald-600"
              />
            </div>
            <div className="flex items-end pb-2 sm:col-span-2">
              <label className="inline-flex cursor-pointer items-center gap-2 text-sm font-medium text-stone-700">
                <input
                  type="checkbox"
                  checked={form.is_active}
                  onChange={(e) => setForm({ ...form, is_active: e.target.checked })}
                  className="h-4 w-4 rounded border-stone-300 text-emerald-700 focus:ring-emerald-600"
                />
                <span>Đang hoạt động (hiển thị trên menu Phòng khám)</span>
              </label>
            </div>
          </div>

          <div>
            <label className="mb-1 block text-sm font-medium text-stone-700">Mô tả</label>
            <textarea
              rows={2}
              value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
              placeholder="Ghi chú chức năng phòng khám (tùy chọn)..."
              className="w-full rounded-xl border border-stone-200 px-3.5 py-2 text-sm outline-none focus:border-emerald-600"
            />
          </div>

          <div className="flex justify-end gap-2.5 border-t border-stone-200 pt-4">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="rounded-xl border border-stone-200 px-4 py-2 text-sm font-medium text-stone-700 hover:bg-stone-50"
            >
              Hủy
            </button>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-700 px-5 py-2 text-sm font-semibold text-white hover:bg-emerald-800 disabled:opacity-60"
            >
              {saving ? 'Đang lưu...' : 'Lưu'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  )
}
