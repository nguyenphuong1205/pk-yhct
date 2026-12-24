import { useCallback, useEffect, useState } from 'react'
import { supabase } from './supabase'
import type { ClinicRoom } from '../types/database'

const CLINIC_ROOMS_EVENT = 'yhct:clinic-rooms-changed'

export const FALLBACK_CLINIC_ROOM_NAMES = ['Phòng khám YHCT 01', 'Phòng khám YHCT 02'] as const

const fallbackRooms: ClinicRoom[] = FALLBACK_CLINIC_ROOM_NAMES.map((name, idx) => ({
  id: -(idx + 1),
  clinic_id: 0,
  user_id: '',
  room_code: `PK0${idx + 1}`,
  name,
  description: null,
  sort_order: idx + 1,
  is_active: true,
  created_at: '',
  updated_at: '',
}))

let cachedClinicId: number | null = null
let cachedRooms: ClinicRoom[] | null = null

export function notifyClinicRoomsChanged(): void {
  cachedRooms = null
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(CLINIC_ROOMS_EVENT))
  }
}

export function resolveRoomName(
  rawRoom: string | null | undefined,
  rooms: ClinicRoom[]
): string {
  const trimmed = (rawRoom || '').trim()
  if (!trimmed) {
    return rooms[0]?.name || FALLBACK_CLINIC_ROOM_NAMES[0]
  }
  const byName = rooms.find((r) => r.name.toLowerCase() === trimmed.toLowerCase())
  if (byName) return byName.name
  const byCode = rooms.find((r) => r.room_code.toLowerCase() === trimmed.toLowerCase())
  if (byCode) return byCode.name
  return trimmed
}

export function useClinicRooms(clinicId?: number | null) {
  const [rooms, setRooms] = useState<ClinicRoom[]>(() =>
    cachedClinicId === (clinicId ?? null) && cachedRooms ? cachedRooms : fallbackRooms
  )
  const [loading, setLoading] = useState<boolean>(
    !(cachedClinicId === (clinicId ?? null) && cachedRooms)
  )

  const refresh = useCallback(async () => {
    setLoading(true)
    const { data, error } = await supabase
      .from('clinic_rooms')
      .select('*')
      .order('sort_order', { ascending: true })
      .order('id', { ascending: true })

    if (!error && data) {
      cachedClinicId = clinicId ?? null
      cachedRooms = data
      setRooms(data)
    }
    setLoading(false)
  }, [clinicId])

  useEffect(() => {
    let active = true
    const load = async () => {
      if (cachedClinicId === (clinicId ?? null) && cachedRooms) {
        setRooms(cachedRooms)
        setLoading(false)
        return
      }
      setLoading(true)
      const { data, error } = await supabase
        .from('clinic_rooms')
        .select('*')
        .order('sort_order', { ascending: true })
        .order('id', { ascending: true })
      if (!active) return
      if (!error && data) {
        cachedClinicId = clinicId ?? null
        cachedRooms = data
        setRooms(data)
      }
      setLoading(false)
    }

    void load()

    const handleChanged = () => {
      void refresh()
    }
    window.addEventListener(CLINIC_ROOMS_EVENT, handleChanged)
    return () => {
      active = false
      window.removeEventListener(CLINIC_ROOMS_EVENT, handleChanged)
    }
  }, [clinicId, refresh])

  const activeRooms = rooms.filter((r) => r.is_active)

  return {
    rooms,
    activeRooms: activeRooms.length > 0 ? activeRooms : fallbackRooms,
    loading,
    refresh,
  }
}
