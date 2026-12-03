import { useCallback, useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import type { FormEvent } from 'react'
import {
  CheckCircle2,
  ClipboardList,
  Eye,
  Lock,
  Plus,
  Printer,
  Receipt,
  Search,
  Trash2,
  X,
} from 'lucide-react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../contexts/AuthContext'
import { Modal } from '../components/Modal'
import { PatientSearchSelect } from '../components/PatientSearchSelect'
import { MedicineSearchSelect } from '../components/MedicineSearchSelect'
import { TreatmentSearchSelect } from '../components/TreatmentSearchSelect'
import { PAYMENT_METHODS, compareVi, formatCurrency, formatDateTime } from '../lib/format'
import type {
  Herb,
  MedicalRecord,
  Patient,
  PillPrescriptionItem,
  PrescriptionItem,
  RecordMedicalSupply,
  RecordTreatment,
  Treatment,
} from '../types/database'

interface RecordWithRelations extends MedicalRecord {
  patients: { full_name: string; patient_code: string; phone: string | null; constitution: string } | null
  prescription_items: PrescriptionItem[]
  pill_prescription_items: PillPrescriptionItem[]
  record_treatments: RecordTreatment[]
  record_medical_supplies: RecordMedicalSupply[]
}

interface HerbDraftRow {
  herb_id: string
  herb_name: string
  dosage_grams: string
  unit_price: string
  notes: string
}

interface PillDraftRow {
  herb_id: string
  medicine_name: string
  quantity: string
  unit: string
  unit_price: string
  usage_instructions: string
}

interface TreatmentDraftRow {
  treatment_id: string
  treatment_name: string
  unit_price: string
}

interface SupplyDraftRow {
  herb_id: string
  supply_name: string
  quantity: string
  unit: string
  unit_price: string
  notes: string
}

interface MedicalRecordsPageProps {
  prefillExam: { patientId: number; appointmentId?: number } | null
  onClearPrefill: () => void
  onIssueInvoice?: (medicalRecordId: number) => void
  onNotify: (message: string, type?: 'success' | 'error') => void
}

export function MedicalRecordsPage({
  prefillExam,
  onClearPrefill,
  onIssueInvoice,
  onNotify,
}: MedicalRecordsPageProps) {
  const { user, profile, clinic, isManager } = useAuth()
  const [records, setRecords] = useState<RecordWithRelations[]>([])
  const [patients, setPatients] = useState<Patient[]>([])
  const [herbs, setHerbs] = useState<Herb[]>([])
  const [finishedMedicines, setFinishedMedicines] = useState<Herb[]>([])
  const [medicalSupplies, setMedicalSupplies] = useState<Herb[]>([])
  const [treatments, setTreatments] = useState<Treatment[]>([])
  const [invoicedRecordMap, setInvoicedRecordMap] = useState<Record<number, string>>({})
  const [loading, setLoading] = useState(true)

  const [search, setSearch] = useState('')
  const [paymentFilter, setPaymentFilter] = useState('Tất cả')

  const [createOpen, setCreateOpen] = useState(false)
  const [editingRecord, setEditingRecord] = useState<RecordWithRelations | null>(null)
  const [saving, setSaving] = useState(false)
  const [printRecord, setPrintRecord] = useState<RecordWithRelations | null>(null)

  useEffect(() => {
    if (!printRecord) return
    document.body.classList.add('printing-prescription')

    const pageStyle = document.createElement('style')
    pageStyle.id = 'dynamic-print-page-size'
    pageStyle.textContent = '@page { size: A5 portrait; margin: 8mm; }'
    document.head.appendChild(pageStyle)

    const cleanup = () => {
      document.body.classList.remove('printing-prescription')
      pageStyle.remove()
    }

    const handleAfterPrint = () => {
      cleanup()
      setPrintRecord(null)
    }

    window.addEventListener('afterprint', handleAfterPrint)
    const timer = window.setTimeout(() => {
      window.print()
    }, 100)

    return () => {
      window.clearTimeout(timer)
      window.removeEventListener('afterprint', handleAfterPrint)
      cleanup()
    }
  }, [printRecord])

  const handlePrintRecord = useCallback((rec: RecordWithRelations) => {
    setPrintRecord(rec)
  }, [])

  const [form, setForm] = useState({
    patient_id: '',
    appointment_id: '' as string,
    symptoms: '',
    tongue_pulse: '',
    tcm_diagnosis: '',
    treatment_principle: '',
    formula_name: '',
    dosage_days: '0',
    usage_instructions:
      '',
    consultation_fee: '',
    payment_method: 'Tiền mặt',
    payment_status: 'Chưa thanh toán',
    notes: '',
    deduct_stock: true,
  })

  const [hasDecoction, setHasDecoction] = useState(false)
  const [herbRows, setHerbRows] = useState<HerbDraftRow[]>([])
  const [pillRows, setPillRows] = useState<PillDraftRow[]>([])
  const [treatmentRows, setTreatmentRows] = useState<TreatmentDraftRow[]>([])
  const [supplyRows, setSupplyRows] = useState<SupplyDraftRow[]>([])

  const loadData = useCallback(async () => {
    setLoading(true)
    const [recRes, patRes, herbRes, treatRes, invRes] = await Promise.all([
      supabase
        .from('medical_records')
        .select(
          '*, patients(full_name, patient_code, phone, constitution), prescription_items(*), pill_prescription_items(*), record_treatments(*), record_medical_supplies(*)'
        )
        .order('visit_date', { ascending: false }),
      supabase.from('patients').select('*').order('full_name', { ascending: true }),
      supabase.from('herbs').select('*').order('name', { ascending: true }),
      supabase.from('treatments').select('*').eq('is_active', true).order('name', { ascending: true }),
      supabase
        .from('invoices')
        .select('medical_record_id, invoice_number, status')
        .not('medical_record_id', 'is', null)
        .neq('status', 'Đã hủy'),
    ])

    if (recRes.error) {
      onNotify('Không thể tải danh sách phiếu chỉ định.', 'error')
    } else {
      setRecords((recRes.data as RecordWithRelations[]) ?? [])
    }
    setPatients([...(patRes.data ?? [])].sort((a, b) => compareVi(b.patient_code, a.patient_code)))
    const allInventory = [...(herbRes.data ?? [])].sort((a, b) => compareVi(a.name, b.name))
    setHerbs(allInventory.filter((h) => h.inventory_type === 'thuoc_thang'))
    setFinishedMedicines(allInventory.filter((h) => h.inventory_type === 'thanh_pham'))
    setMedicalSupplies(allInventory.filter((h) => h.inventory_type === 'vat_tu'))
    setTreatments([...(treatRes.data ?? [])].sort((a, b) => compareVi(a.name, b.name)))
    const nextInvoicedMap: Record<number, string> = {}
    for (const inv of invRes.data ?? []) {
      if (inv.medical_record_id) {
        nextInvoicedMap[inv.medical_record_id] = inv.invoice_number
      }
    }
    setInvoicedRecordMap(nextInvoicedMap)
    setLoading(false)
  }, [onNotify])

  useEffect(() => {
    void loadData()
  }, [loadData])

  const resetCreateForm = useCallback((patientId?: number, appointmentId?: number) => {
    setForm({
      patient_id: patientId ? String(patientId) : '',
      appointment_id: appointmentId ? String(appointmentId) : '',
      symptoms: '',
      tongue_pulse: '',
      tcm_diagnosis: '',
      treatment_principle: '',
      formula_name: '',
      dosage_days: '0',
      usage_instructions:
        '',
      consultation_fee: '50000',
      payment_method: 'Tiền mặt',
      payment_status: 'Chưa thanh toán',
      notes: '',
      deduct_stock: true,
    })
    setHasDecoction(false)
    setHerbRows([])
    setPillRows([])
    setTreatmentRows([])
    setSupplyRows([])
  }, [])

  useEffect(() => {
    if (prefillExam) {
      resetCreateForm(prefillExam.patientId, prefillExam.appointmentId)
      setCreateOpen(true)
      onClearPrefill()
    }
  }, [prefillExam, onClearPrefill, resetCreateForm])

  const openCreateModal = () => {
    setEditingRecord(null)
    resetCreateForm()
    setCreateOpen(true)
  }

  const openEditModal = (rec: RecordWithRelations) => {
    setEditingRecord(rec)
    const recordHasDecoction =
      rec.prescription_items.length > 0 || Boolean(rec.formula_name) || (rec.dosage_days ?? 0) > 0

    setForm({
      patient_id: String(rec.patient_id),
      appointment_id: rec.appointment_id ? String(rec.appointment_id) : '',
      symptoms: rec.symptoms ?? '',
      tongue_pulse: rec.tongue_pulse ?? '',
      tcm_diagnosis: rec.tcm_diagnosis ?? '',
      treatment_principle: rec.treatment_principle ?? '',
      formula_name: rec.formula_name ?? '',
      dosage_days: String(recordHasDecoction ? Math.max(1, rec.dosage_days || 1) : 0),
      usage_instructions: rec.usage_instructions ?? '',
      consultation_fee: String(rec.consultation_fee ?? 0),
      payment_method: rec.payment_method || 'Tiền mặt',
      payment_status: rec.payment_status,
      notes: rec.notes ?? '',
      deduct_stock: false,
    })

    setHasDecoction(recordHasDecoction)

    setTreatmentRows(
      rec.record_treatments.map((rt) => {
        const matched =
          (rt.treatment_id ? treatments.find((t) => t.id === rt.treatment_id) : null) ??
          treatments.find((t) => t.name.toLowerCase() === rt.treatment_name.toLowerCase())
        return {
          treatment_id: matched ? String(matched.id) : rt.treatment_id ? String(rt.treatment_id) : '',
          treatment_name: rt.treatment_name,
          unit_price: String(rt.unit_price ?? 0),
        }
      })
    )

    setHerbRows(
      rec.prescription_items.map((pi) => {
        const matched =
          (pi.herb_id ? herbs.find((h) => h.id === pi.herb_id) : null) ??
          herbs.find((h) => h.name.toLowerCase() === pi.herb_name.toLowerCase())
        return {
          herb_id: matched ? String(matched.id) : pi.herb_id ? String(pi.herb_id) : '',
          herb_name: pi.herb_name,
          dosage_grams: String(pi.dosage_grams),
          unit_price: String(pi.unit_price ?? 0),
          notes: pi.notes ?? '',
        }
      })
    )

    setPillRows(
      rec.pill_prescription_items.map((item) => {
        const matched =
          (item.herb_id ? finishedMedicines.find((m) => m.id === item.herb_id) : null) ??
          finishedMedicines.find((m) => m.name.toLowerCase() === item.medicine_name.toLowerCase())
        const qtyMatch = item.quantity.trim().match(/^(\d+(?:\.\d+)?)\s*(.*)$/)
        const parsedQty = qtyMatch ? qtyMatch[1] : String(parseFloat(item.quantity) || 1)
        const parsedUnit = (qtyMatch && qtyMatch[2]) || matched?.unit || ''
        return {
          herb_id: matched ? String(matched.id) : item.herb_id ? String(item.herb_id) : '',
          medicine_name: item.medicine_name,
          quantity: parsedQty,
          unit: parsedUnit,
          unit_price: String(item.unit_price ?? matched?.unit_price ?? 0),
          usage_instructions: item.usage_instructions ?? '',
        }
      })
    )

    setSupplyRows(
      (rec.record_medical_supplies ?? []).map((item) => {
        const matched =
          (item.herb_id ? medicalSupplies.find((s) => s.id === item.herb_id) : null) ??
          medicalSupplies.find((s) => s.name.toLowerCase() === item.supply_name.toLowerCase())
        return {
          herb_id: matched ? String(matched.id) : item.herb_id ? String(item.herb_id) : '',
          supply_name: item.supply_name,
          quantity: String(item.quantity),
          unit: item.unit || matched?.unit || 'cái',
          unit_price: String(item.unit_price ?? matched?.unit_price ?? 0),
          notes: item.notes ?? '',
        }
      })
    )

    setCreateOpen(true)
  }

  // Treatments handlers
  const addTreatmentRow = () => {
    setTreatmentRows((prev) => [
      ...prev,
      {
        treatment_id: '',
        treatment_name: '',
        unit_price: '0',
      },
    ])
  }

  const selectTreatmentForRow = (index: number, treatment: Treatment | null) => {
    setTreatmentRows((prev) =>
      prev.map((row, idx) =>
        idx === index
          ? {
            ...row,
            treatment_id: treatment ? String(treatment.id) : '',
            treatment_name: treatment ? treatment.name : '',
            unit_price: treatment ? String(treatment.price) : '0',
          }
          : row
      )
    )
  }

  const updateTreatmentRow = (index: number, patch: Partial<TreatmentDraftRow>) => {
    setTreatmentRows((prev) => prev.map((row, idx) => (idx === index ? { ...row, ...patch } : row)))
  }

  const removeTreatmentRow = (index: number) => {
    setTreatmentRows((prev) => prev.filter((_, idx) => idx !== index))
  }

  // Decoction herbs handlers (strictly selected from Kho các vị thuốc thang)
  const enableDecoction = () => {
    setHasDecoction(true)
    setForm((prev) => ({
      ...prev,
      dosage_days: Number(prev.dosage_days) > 0 ? prev.dosage_days : '5',
    }))
    if (herbRows.length === 0) {
      setHerbRows([
        {
          herb_id: '',
          herb_name: '',
          dosage_grams: '12',
          unit_price: '0',
          notes: '',
        },
      ])
    }
  }

  const clearDecoction = () => {
    setHasDecoction(false)
    setHerbRows([])
    setForm((prev) => ({
      ...prev,
      formula_name: '',
      dosage_days: '0',
      usage_instructions: '',
    }))
  }

  const addHerbRow = () => {
    if (!hasDecoction) {
      enableDecoction()
      return
    }
    setHerbRows((prev) => [
      ...prev,
      {
        herb_id: '',
        herb_name: '',
        dosage_grams: '12',
        unit_price: '0',
        notes: '',
      },
    ])
  }

  const selectHerbForRow = (index: number, herb: Herb | null) => {
    setHerbRows((prev) =>
      prev.map((row, idx) =>
        idx === index
          ? {
            ...row,
            herb_id: herb ? String(herb.id) : '',
            herb_name: herb ? herb.name : '',
            unit_price: herb ? String(herb.unit_price) : '0',
          }
          : row
      )
    )
  }

  const updateHerbRow = (index: number, patch: Partial<HerbDraftRow>) => {
    setHerbRows((prev) => prev.map((row, idx) => (idx === index ? { ...row, ...patch } : row)))
  }

  const removeHerbRow = (index: number) => {
    setHerbRows((prev) => prev.filter((_, idx) => idx !== index))
  }

  // Finished medicines handlers (strictly selected from Kho thuốc thành phẩm)
  const addPillRow = () => {
    setPillRows((prev) => [
      ...prev,
      {
        herb_id: '',
        medicine_name: '',
        quantity: '1',
        unit: '',
        unit_price: '0',
        usage_instructions: '',
      },
    ])
  }

  const selectPillForRow = (index: number, medicine: Herb | null) => {
    setPillRows((prev) =>
      prev.map((row, idx) =>
        idx === index
          ? {
            ...row,
            herb_id: medicine ? String(medicine.id) : '',
            medicine_name: medicine ? medicine.name : '',
            unit: medicine ? medicine.unit : '',
            unit_price: medicine ? String(medicine.unit_price) : '0',
            usage_instructions:
              row.usage_instructions.trim() || !medicine?.notes
                ? row.usage_instructions
                : medicine.notes,
          }
          : row
      )
    )
  }

  const updatePillRow = (index: number, patch: Partial<PillDraftRow>) => {
    setPillRows((prev) => prev.map((row, idx) => (idx === index ? { ...row, ...patch } : row)))
  }

  const removePillRow = (index: number) => {
    setPillRows((prev) => prev.filter((_, idx) => idx !== index))
  }

  // Medical supplies handlers (internal tracking, not shown on printout)
  const addSupplyRow = () => {
    setSupplyRows((prev) => [
      ...prev,
      {
        herb_id: '',
        supply_name: '',
        quantity: '1',
        unit: '',
        unit_price: '0',
        notes: '',
      },
    ])
  }

  const selectSupplyForRow = (index: number, supply: Herb | null) => {
    setSupplyRows((prev) =>
      prev.map((row, idx) =>
        idx === index
          ? {
              ...row,
              herb_id: supply ? String(supply.id) : '',
              supply_name: supply ? supply.name : '',
              unit: supply ? supply.unit : '',
              unit_price: supply ? String(supply.unit_price) : '0',
            }
          : row
      )
    )
  }

  const updateSupplyRow = (index: number, patch: Partial<SupplyDraftRow>) => {
    setSupplyRows((prev) => prev.map((row, idx) => (idx === index ? { ...row, ...patch } : row)))
  }

  const removeSupplyRow = (index: number) => {
    setSupplyRows((prev) => prev.filter((_, idx) => idx !== index))
  }

  const dosageDaysNum = hasDecoction ? Math.max(1, Number(form.dosage_days) || 1) : 0
  const consultationFeeNum = Math.max(0, Number(form.consultation_fee) || 0)
  const herbsSubtotal = hasDecoction
    ? herbRows.reduce(
      (sum, r) => sum + (Number(r.dosage_grams) || 0) * (Number(r.unit_price) || 0) * dosageDaysNum,
      0
    )
    : 0
  const pillsSubtotal = pillRows.reduce(
    (sum, r) => sum + Math.max(0, parseFloat(r.quantity) || 0) * Math.max(0, Number(r.unit_price) || 0),
    0
  )
  const treatmentsSubtotal = treatmentRows.reduce(
    (sum, r) => sum + (Number(r.unit_price) || 0),
    0
  )
  const grandTotal = consultationFeeNum + herbsSubtotal + pillsSubtotal + treatmentsSubtotal
  const editingInvoiceNo = editingRecord ? invoicedRecordMap[editingRecord.id] : undefined
  const isLockedByInvoice = Boolean(editingInvoiceNo)

  const handleSaveRecord = async (e: FormEvent) => {
    e.preventDefault()
    if (!user) return
    if (isLockedByInvoice) {
      onNotify(
        `Phiếu chỉ định đã xuất hóa đơn điện tử số ${editingInvoiceNo} nên không thể chỉnh sửa.`,
        'error'
      )
      return
    }
    if (!form.patient_id) {
      onNotify('Vui lòng chọn bệnh nhân.', 'error')
      return
    }
    if (treatmentRows.some((r) => !r.treatment_id && !r.treatment_name.trim())) {
      onNotify('Vui lòng chọn thủ thuật từ danh sách Thủ thuật YHCT cho tất cả các dòng.', 'error')
      return
    }
    if (hasDecoction && herbRows.some((r) => !r.herb_id && !r.herb_name.trim())) {
      onNotify('Vui lòng chọn vị thuốc thang từ kho thuốc cho tất cả các dòng.', 'error')
      return
    }
    if (pillRows.some((r) => !r.herb_id && !r.medicine_name.trim())) {
      onNotify('Vui lòng chọn thuốc thành phẩm từ kho thuốc cho tất cả các dòng.', 'error')
      return
    }
    if (supplyRows.some((r) => !r.herb_id && !r.supply_name.trim())) {
      onNotify('Vui lòng chọn vật tư y tế từ kho vật tư cho tất cả các dòng.', 'error')
      return
    }

    setSaving(true)

    try {
      const recordPayload = {
        patient_id: Number(form.patient_id),
        appointment_id: form.appointment_id ? Number(form.appointment_id) : null,
        symptoms: form.symptoms.trim() || null,
        tongue_pulse: form.tongue_pulse.trim() || null,
        tcm_diagnosis: form.tcm_diagnosis.trim() || null,
        treatment_principle: form.treatment_principle.trim() || null,
        formula_name: hasDecoction ? form.formula_name.trim() || null : null,
        dosage_days: dosageDaysNum,
        usage_instructions: hasDecoction ? form.usage_instructions.trim() || null : null,
        consultation_fee: consultationFeeNum,
        total_amount: Math.round(grandTotal),
        payment_method: form.payment_method,
        payment_status: form.payment_status,
        notes: form.notes.trim() || null,
      }

      let recordId: number

      if (editingRecord) {
        const { error: updateErr } = await supabase
          .from('medical_records')
          .update(recordPayload)
          .eq('id', editingRecord.id)
        if (updateErr) throw updateErr
        recordId = editingRecord.id

        const [delRt, delPi, delPill, delSup] = await Promise.all([
          supabase.from('record_treatments').delete().eq('medical_record_id', recordId),
          supabase.from('prescription_items').delete().eq('medical_record_id', recordId),
          supabase.from('pill_prescription_items').delete().eq('medical_record_id', recordId),
          supabase.from('record_medical_supplies').delete().eq('medical_record_id', recordId),
        ])
        if (delRt.error) throw delRt.error
        if (delPi.error) throw delPi.error
        if (delPill.error) throw delPill.error
        if (delSup.error) throw delSup.error
      } else {
        const { data: createdRecord, error: recErr } = await supabase
          .from('medical_records')
          .insert({
            user_id: user.id,
            ...recordPayload,
          })
          .select()
          .single()

        if (recErr || !createdRecord) throw recErr ?? new Error('Không thể tạo phiếu chỉ định.')
        recordId = createdRecord.id
      }

      const validTreatments = treatmentRows.filter((r) => r.treatment_name.trim())
      if (validTreatments.length > 0) {
        const { error: rtErr } = await supabase.from('record_treatments').insert(
          validTreatments.map((r) => ({
            user_id: user.id,
            medical_record_id: recordId,
            treatment_id: r.treatment_id ? Number(r.treatment_id) : null,
            treatment_name: r.treatment_name.trim(),
            sessions: 1,
            unit_price: Math.max(0, Number(r.unit_price) || 0),
            notes: null,
          }))
        )
        if (rtErr) throw rtErr
      }

      const validHerbs = hasDecoction
        ? herbRows.filter((r) => r.herb_name.trim() && Number(r.dosage_grams) > 0)
        : []
      if (validHerbs.length > 0) {
        const { error: piErr } = await supabase.from('prescription_items').insert(
          validHerbs.map((r) => ({
            user_id: user.id,
            medical_record_id: recordId,
            herb_id: r.herb_id ? Number(r.herb_id) : null,
            herb_name: r.herb_name.trim(),
            dosage_grams: Number(r.dosage_grams),
            unit_price: Number(r.unit_price) || 0,
            notes: r.notes.trim() || null,
          }))
        )
        if (piErr) throw piErr

        if (!editingRecord && form.deduct_stock) {
          for (const row of validHerbs) {
            if (!row.herb_id) continue
            const usedQty = Number(row.dosage_grams) * dosageDaysNum
            if (usedQty > 0) {
              await supabase.rpc('deduct_herb_stock', {
                p_herb_id: Number(row.herb_id),
                p_used_qty: usedQty,
              })
            }
          }
        }
      }

      const validPills = pillRows.filter(
        (r) => r.medicine_name.trim() && (parseFloat(r.quantity) || 0) > 0
      )
      if (validPills.length > 0) {
        const { error: pillErr } = await supabase.from('pill_prescription_items').insert(
          validPills.map((r) => ({
            user_id: user.id,
            medical_record_id: recordId,
            herb_id: r.herb_id ? Number(r.herb_id) : null,
            medicine_name: r.medicine_name.trim(),
            quantity: r.unit ? `${r.quantity.trim()} ${r.unit}` : r.quantity.trim(),
            unit_price: Math.max(0, Number(r.unit_price) || 0),
            usage_instructions: r.usage_instructions.trim() || null,
          }))
        )
        if (pillErr) throw pillErr

        if (!editingRecord && form.deduct_stock) {
          for (const row of validPills) {
            if (!row.herb_id) continue
            const usedQty = Math.max(0, parseFloat(row.quantity) || 0)
            if (usedQty > 0) {
              await supabase.rpc('deduct_herb_stock', {
                p_herb_id: Number(row.herb_id),
                p_used_qty: usedQty,
              })
            }
          }
        }
      }

      const validSupplies = supplyRows.filter(
        (r) => r.supply_name.trim() && (Number(r.quantity) || 0) > 0
      )
      if (validSupplies.length > 0) {
        const { error: supErr } = await supabase.from('record_medical_supplies').insert(
          validSupplies.map((r) => ({
            user_id: user.id,
            medical_record_id: recordId,
            herb_id: r.herb_id ? Number(r.herb_id) : null,
            supply_name: r.supply_name.trim(),
            quantity: Math.max(0.01, Number(r.quantity) || 1),
            unit: r.unit.trim() || 'cái',
            unit_price: Math.max(0, Number(r.unit_price) || 0),
            notes: r.notes.trim() || null,
          }))
        )
        if (supErr) throw supErr

        if (!editingRecord && form.deduct_stock) {
          for (const row of validSupplies) {
            if (!row.herb_id) continue
            const usedQty = Math.max(0, Number(row.quantity) || 0)
            if (usedQty > 0) {
              await supabase.rpc('deduct_herb_stock', {
                p_herb_id: Number(row.herb_id),
                p_used_qty: usedQty,
              })
            }
          }
        }
      }

      if (!editingRecord && form.appointment_id) {
        await supabase
          .from('appointments')
          .update({ status: 'Hoàn thành' })
          .eq('id', Number(form.appointment_id))
      }

      onNotify(
        editingRecord
          ? 'Đã cập nhật phiếu chỉ định & đơn thuốc thành công!'
          : 'Đã lưu phiếu chỉ định & đơn thuốc YHCT thành công!'
      )
      setCreateOpen(false)
      setEditingRecord(null)
      void loadData()
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Lỗi khi lưu phiếu chỉ định.', 'error')
    } finally {
      setSaving(false)
    }
  }

  const togglePaymentStatus = async (rec: RecordWithRelations) => {
    if (invoicedRecordMap[rec.id]) {
      onNotify(
        `Phiếu chỉ định đã xuất HĐĐT số ${invoicedRecordMap[rec.id]} nên không thể thay đổi trạng thái thanh toán.`,
        'error'
      )
      return
    }
    const nextStatus =
      rec.payment_status === 'Đã thanh toán' ? 'Chưa thanh toán' : 'Đã thanh toán'
    const { error } = await supabase
      .from('medical_records')
      .update({ payment_status: nextStatus })
      .eq('id', rec.id)
    if (error) {
      onNotify(error.message || 'Không thể cập nhật trạng thái thanh toán.', 'error')
      return
    }
    onNotify(`Đã chuyển phiếu chỉ định sang "${nextStatus}".`)
    void loadData()
  }

  const handleDelete = async (rec: RecordWithRelations) => {
    if (!isManager) {
      onNotify('Chỉ tài khoản Quản lý mới có quyền xóa dữ liệu.', 'error')
      return
    }
    if (invoicedRecordMap[rec.id]) {
      onNotify(
        `Phiếu chỉ định đã xuất HĐĐT số ${invoicedRecordMap[rec.id]} nên không thể xóa. Vui lòng hủy hóa đơn trước.`,
        'error'
      )
      return
    }
    if (!window.confirm('Bạn có chắc muốn xóa phiếu chỉ định & đơn thuốc này?')) return
    const { error } = await supabase.from('medical_records').delete().eq('id', rec.id)
    if (error) {
      onNotify(error.message || 'Không thể xóa phiếu chỉ định.', 'error')
      return
    }
    onNotify('Đã xóa phiếu chỉ định.')
    void loadData()
  }

  const filtered = records.filter((r) => {
    const q = search.trim().toLowerCase()
    const matchQ =
      !q ||
      (r.patients?.full_name ?? '').toLowerCase().includes(q) ||
      (r.tcm_diagnosis ?? '').toLowerCase().includes(q) ||
      (r.formula_name ?? '').toLowerCase().includes(q) ||
      r.pill_prescription_items.some((p) => p.medicine_name.toLowerCase().includes(q))
    const matchPay = paymentFilter === 'Tất cả' || r.payment_status === paymentFilter
    return matchQ && matchPay
  })

  return (
    <div className="space-y-5">
      {/* Toolbar */}
      <div className="flex flex-col gap-3 rounded-2xl bg-white p-4 shadow-xs ring-1 ring-stone-200/80 sm:flex-row sm:items-center">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-stone-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Tìm theo tên bệnh nhân, chẩn đoán YHCT, tên bài thuốc, thuốc thành phẩm..."
            className="w-full rounded-xl border border-stone-200 py-2 pl-10 pr-3.5 text-sm outline-none focus:border-emerald-600"
          />
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <select
            value={paymentFilter}
            onChange={(e) => setPaymentFilter(e.target.value)}
            className="rounded-xl border border-stone-200 bg-white px-3 py-2 text-sm text-stone-700 outline-none focus:border-emerald-600"
          >
            <option value="Tất cả">Tất cả thanh toán</option>
            <option value="Chưa thanh toán">Chưa thanh toán</option>
            <option value="Đã thanh toán">Đã thanh toán</option>
          </select>
          <button
            type="button"
            onClick={openCreateModal}
            className="inline-flex items-center gap-2 rounded-xl bg-emerald-700 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-800"
          >
            <Plus className="h-4 w-4" />
            Lập phiếu chỉ định mới
          </button>
        </div>
      </div>

      {/* Records List */}
      <div className="space-y-3">
        {loading ? (
          [1, 2, 3].map((i) => (
            <div key={i} className="h-28 animate-pulse rounded-2xl bg-white ring-1 ring-stone-200/80" />
          ))
        ) : filtered.length === 0 ? (
          <div className="flex flex-col items-center justify-center rounded-2xl bg-white px-4 py-14 text-center ring-1 ring-stone-200/80">
            <ClipboardList className="mb-3 h-10 w-10 text-stone-300" />
            <p className="text-sm font-semibold text-stone-800">Chưa có phiếu chỉ định nào</p>
            <p className="mt-1 text-xs text-stone-500">
              Nhấn &quot;Lập phiếu chỉ định mới&quot; để chỉ định thủ thuật, kê đơn thuốc thang hoặc thuốc thành phẩm.
            </p>
          </div>
        ) : (
          filtered.map((rec) => (
            <div
              key={rec.id}
              className="rounded-2xl bg-white p-4 shadow-xs ring-1 ring-stone-200/80 transition hover:ring-emerald-200 sm:p-5"
            >
              <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-start">
                <div className="min-w-0 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-xs font-semibold text-emerald-800">
                      {rec.patients?.patient_code || '—'}
                    </span>
                    <h3 className="text-base font-bold text-stone-900">
                      {rec.patients?.full_name || 'Bệnh nhân'}
                    </h3>
                    <span className="text-xs text-stone-400">•</span>
                    <span className="text-xs text-stone-500">{formatDateTime(rec.visit_date)}</span>
                  </div>

                  {rec.tcm_diagnosis && (
                    <p className="text-sm font-semibold text-emerald-900">
                      Chẩn đoán YHCT: {rec.tcm_diagnosis}
                    </p>
                  )}

                  <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-stone-600">
                    <span>Thủ thuật: {rec.record_treatments.length} mục</span>
                    {rec.formula_name && (
                      <span>
                        Phương thang: <strong>{rec.formula_name}</strong> ({rec.dosage_days} thang)
                      </span>
                    )}
                    <span>Vị thuốc thang: {rec.prescription_items.length} vị</span>
                    <span>Thuốc thành phẩm: {rec.pill_prescription_items.length} loại</span>
                    {(rec.record_medical_supplies?.length ?? 0) > 0 && (
                      <span>Vật tư y tế: {rec.record_medical_supplies.length} loại</span>
                    )}
                  </div>
                </div>

                <div className="flex flex-col items-start gap-2.5 sm:items-end">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-base font-bold text-stone-900">
                      {formatCurrency(rec.total_amount)}
                    </span>
                    <span className="rounded-full bg-stone-100 px-2.5 py-0.5 text-xs font-medium text-stone-700">
                      {rec.payment_method || 'Tiền mặt'}
                    </span>
                    <button
                      type="button"
                      disabled={Boolean(invoicedRecordMap[rec.id])}
                      onClick={() => togglePaymentStatus(rec)}
                      title={
                        invoicedRecordMap[rec.id]
                          ? `Đã khóa do đã xuất HĐĐT số ${invoicedRecordMap[rec.id]}`
                          : 'Nhấn để đổi trạng thái thanh toán'
                      }
                      className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 transition ${
                        invoicedRecordMap[rec.id]
                          ? 'cursor-not-allowed bg-stone-100 text-stone-500 ring-stone-200'
                          : rec.payment_status === 'Đã thanh toán'
                            ? 'bg-emerald-50 text-emerald-800 ring-emerald-200 hover:bg-emerald-100'
                            : 'bg-amber-50 text-amber-800 ring-amber-200 hover:bg-amber-100'
                      }`}
                    >
                      {invoicedRecordMap[rec.id] ? (
                        <Lock className="h-3 w-3" />
                      ) : (
                        <CheckCircle2 className="h-3.5 w-3.5" />
                      )}
                      {rec.payment_status}
                    </button>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => openEditModal(rec)}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-stone-200 bg-white px-3 py-1.5 text-xs font-semibold text-stone-700 transition hover:bg-stone-50"
                    >
                      <Eye className="h-3.5 w-3.5" />
                      Xem
                    </button>
                    <button
                      type="button"
                      onClick={() => handlePrintRecord(rec)}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-800 transition hover:bg-emerald-100"
                    >
                      <Printer className="h-3.5 w-3.5" />
                      In đơn
                    </button>
                    {onIssueInvoice && (() => {
                      const issuedInvoiceNo = invoicedRecordMap[rec.id]
                      const alreadyInvoiced = Boolean(issuedInvoiceNo)
                      return (
                        <button
                          type="button"
                          disabled={alreadyInvoiced}
                          onClick={() => onIssueInvoice(rec.id)}
                          title={
                            alreadyInvoiced
                              ? `Đã xuất HĐĐT số ${issuedInvoiceNo}`
                              : 'Xuất hóa đơn điện tử từ phiếu chỉ định này'
                          }
                          className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition ${
                            alreadyInvoiced
                              ? 'cursor-not-allowed border-stone-200 bg-stone-100 text-stone-400'
                              : 'border-sky-200 bg-sky-50 text-sky-800 hover:bg-sky-100'
                          }`}
                        >
                          <Receipt className="h-3.5 w-3.5" />
                          {alreadyInvoiced ? 'Đã xuất HĐĐT' : 'Xuất HĐĐT'}
                        </button>
                      )
                    })()}
                    {isManager && (
                      <button
                        type="button"
                        disabled={Boolean(invoicedRecordMap[rec.id])}
                        onClick={() => handleDelete(rec)}
                        aria-label="Xóa phiếu chỉ định"
                        title={
                          invoicedRecordMap[rec.id]
                            ? `Phiếu chỉ định đã xuất HĐĐT số ${invoicedRecordMap[rec.id]} nên không thể xóa`
                            : 'Xóa phiếu chỉ định'
                        }
                        className={`rounded-xl border p-1.5 transition ${
                          invoicedRecordMap[rec.id]
                            ? 'cursor-not-allowed border-stone-200 bg-stone-100 text-stone-300'
                            : 'border-stone-200 text-stone-500 hover:border-rose-200 hover:bg-rose-50 hover:text-rose-600'
                        }`}
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                </div>
              </div>
            </div>
          ))
        )}
      </div>

      {/* Create / Edit Medical Record Modal */}
      <Modal
        open={createOpen}
        onClose={() => {
          setCreateOpen(false)
          setEditingRecord(null)
        }}
        title={
          editingRecord
            ? isLockedByInvoice
              ? 'Chi tiết phiếu chỉ định (Đã xuất HĐĐT)'
              : 'Xem & Chỉnh sửa phiếu chỉ định'
            : 'Lập phiếu chỉ định & Kê đơn YHCT'
        }
        subtitle={
          editingRecord
            ? isLockedByInvoice
              ? `Ngày khám: ${formatDateTime(editingRecord.visit_date)} • Chế độ chỉ xem (HĐĐT số ${editingInvoiceNo})`
              : `Ngày khám: ${formatDateTime(editingRecord.visit_date)} • Chỉnh sửa thông tin và nhấn Lưu thay đổi`
            : 'Chọn bệnh nhân, chỉ định thủ thuật và kê đơn từ kho thuốc'
        }
        maxWidthClass="max-w-4xl"
      >
        <form onSubmit={handleSaveRecord} className="space-y-6">
          {isLockedByInvoice && (
            <div className="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900">
              <Lock className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
              <span>
                Phiếu chỉ định này đã xuất <strong>Hóa đơn điện tử số {editingInvoiceNo}</strong> nên ở
                chế độ chỉ xem và không thể chỉnh sửa hoặc xóa. Nếu cần điều chỉnh, Quản lý vui lòng
                hủy hóa đơn trước.
              </span>
            </div>
          )}

          <fieldset
            disabled={isLockedByInvoice}
            className={isLockedByInvoice ? 'pointer-events-none space-y-6 opacity-85' : 'space-y-6'}
          >
          {/* Section 1: Thông tin khám & Tứ chẩn */}
          <div className="space-y-4">
            <h3 className="text-sm font-bold uppercase tracking-wide text-emerald-800">
              1. Thông tin khám &amp; Tứ chẩn
            </h3>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-sm font-medium text-stone-700">
                  Bệnh nhân <span className="text-rose-500">*</span>
                </label>
                <PatientSearchSelect
                  patients={patients}
                  value={form.patient_id}
                  onChange={(patientId) => setForm({ ...form, patient_id: patientId })}
                  required
                />
              </div>
              <div>
                <label className="mb-1 block text-sm font-medium text-stone-700">
                  Chất lưỡi &amp; Mạch tượng (Thiết chẩn)
                </label>
                <input
                  type="text"
                  value={form.tongue_pulse}
                  onChange={(e) => setForm({ ...form, tongue_pulse: e.target.value })}
                  placeholder="VD: Chất lưỡi nhợt, rêu trắng mỏng; Mạch trầm tế"
                  className="w-full rounded-xl border border-stone-200 px-3.5 py-2 text-sm outline-none focus:border-emerald-600"
                />
              </div>
            </div>

            <div>
              <label className="mb-1 block text-sm font-medium text-stone-700">
                Triệu chứng (Vọng - Văn - Vấn)
              </label>
              <textarea
                rows={2}
                value={form.symptoms}
                onChange={(e) => setForm({ ...form, symptoms: e.target.value })}
                placeholder="Mô tả triệu chứng cơ năng, ăn ngủ, đại tiểu tiện (không bắt buộc)..."
                className="w-full rounded-xl border border-stone-200 px-3.5 py-2 text-sm outline-none focus:border-emerald-600"
              />
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-sm font-medium text-stone-700">
                  Chẩn đoán YHCT (Biện chứng)
                </label>
                <input
                  type="text"
                  value={form.tcm_diagnosis}
                  onChange={(e) => setForm({ ...form, tcm_diagnosis: e.target.value })}
                  placeholder="VD: Yêu thống — Thể Thận dương hư (không bắt buộc)"
                  className="w-full rounded-xl border border-stone-200 px-3.5 py-2 text-sm outline-none focus:border-emerald-600"
                />
              </div>
              <div>
                <label className="mb-1 block text-sm font-medium text-stone-700">Pháp trị</label>
                <input
                  type="text"
                  value={form.treatment_principle}
                  onChange={(e) => setForm({ ...form, treatment_principle: e.target.value })}
                  placeholder="VD: Ôn bổ thận dương, mạnh gân cốt, thông lạc"
                  className="w-full rounded-xl border border-stone-200 px-3.5 py-2 text-sm outline-none focus:border-emerald-600"
                />
              </div>
            </div>
          </div>

          {/* Section 2: Thủ thuật */}
          <div className="space-y-4 border-t border-stone-200 pt-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-bold uppercase tracking-wide text-emerald-800">
                2. Thủ thuật
              </h3>
              <button
                type="button"
                onClick={addTreatmentRow}
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-800 hover:bg-emerald-100"
              >
                <Plus className="h-3.5 w-3.5" />
                Thêm thủ thuật
              </button>
            </div>

            {treatmentRows.length === 0 ? (
              <p className="rounded-xl border border-dashed border-stone-200 px-4 py-3 text-xs text-stone-500">
                Chưa có thủ thuật. Nhấn &quot;Thêm thủ thuật&quot; để tìm và chọn từ danh sách Thủ
                thuật YHCT.
              </p>
            ) : (
              <div className="space-y-2.5">
                {treatmentRows.map((row, idx) => (
                  <div
                    key={idx}
                    className="grid grid-cols-1 gap-2 rounded-xl border border-stone-200 bg-stone-50/70 p-3 sm:grid-cols-12 sm:items-start"
                  >
                    <div className="sm:col-span-7">
                      <label className="mb-1 block text-xs font-medium text-stone-500">
                        Tên thủ thuật <span className="text-rose-500">*</span>
                      </label>
                      <TreatmentSearchSelect
                        treatments={treatments}
                        value={row.treatment_id}
                        onChange={(treatment) => selectTreatmentForRow(idx, treatment)}
                        required
                      />
                    </div>
                    <div className="sm:col-span-4">
                      <label className="mb-1 block text-xs font-medium text-stone-500">
                        Đơn giá (VNĐ) <span className="text-rose-500">*</span>
                      </label>
                      <input
                        type="number"
                        min="0"
                        required
                        value={row.unit_price}
                        onChange={(e) => updateTreatmentRow(idx, { unit_price: e.target.value })}
                        placeholder="0"
                        className="w-full rounded-lg border border-stone-200 bg-white px-2.5 py-1.5 text-sm outline-none focus:border-emerald-600"
                      />
                    </div>
                    <div className="flex justify-end sm:col-span-1 sm:pt-5">
                      <button
                        type="button"
                        onClick={() => removeTreatmentRow(idx)}
                        aria-label="Xóa thủ thuật"
                        className="rounded-lg p-1.5 text-stone-400 hover:bg-rose-50 hover:text-rose-600"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Section 3: Đơn thuốc thang */}
          <div className="space-y-4 border-t border-stone-200 pt-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-bold uppercase tracking-wide text-emerald-800">
                3. Đơn thuốc thang (Phương dược)
              </h3>
              <div className="flex items-center gap-2">
                {hasDecoction ? (
                  <>
                    <button
                      type="button"
                      onClick={addHerbRow}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-800 hover:bg-emerald-100"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      Thêm vị thuốc
                    </button>
                    <button
                      type="button"
                      onClick={clearDecoction}
                      className="inline-flex items-center gap-1 rounded-xl border border-stone-200 bg-white px-2.5 py-1.5 text-xs font-medium text-stone-600 hover:border-rose-200 hover:bg-rose-50 hover:text-rose-700"
                    >
                      <X className="h-3.5 w-3.5" />
                      Bỏ đơn thuốc thang
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    onClick={enableDecoction}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-800 hover:bg-emerald-100"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Thêm đơn thuốc thang
                  </button>
                )}
              </div>
            </div>

            {!hasDecoction ? (
              <p className="rounded-xl border border-dashed border-stone-200 px-4 py-3 text-xs text-stone-500">
                Chưa kê đơn thuốc thang. Nhấn &quot;Thêm đơn thuốc thang&quot; nếu cần kê bài thuốc
                và vị thuốc từ Kho các vị thuốc thang.
              </p>
            ) : (
              <>
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                  <div className="sm:col-span-2">
                    <label className="mb-1 block text-sm font-medium text-stone-700">
                      Tên bài thuốc / Phương thang
                    </label>
                    <input
                      type="text"
                      value={form.formula_name}
                      onChange={(e) => setForm({ ...form, formula_name: e.target.value })}
                      placeholder="VD: Độc hoạt tang ký sinh thang gia giảm"
                      className="w-full rounded-xl border border-stone-200 px-3.5 py-2 text-sm outline-none focus:border-emerald-600"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-sm font-medium text-stone-700">Số thang</label>
                    <input
                      type="number"
                      min="1"
                      value={form.dosage_days}
                      onChange={(e) => setForm({ ...form, dosage_days: e.target.value })}
                      className="w-full rounded-xl border border-stone-200 px-3.5 py-2 text-sm outline-none focus:border-emerald-600"
                    />
                  </div>
                </div>

                {herbRows.length === 0 ? (
                  <p className="rounded-xl border border-dashed border-stone-200 px-4 py-3 text-xs text-stone-500">
                    Chưa có vị thuốc thang. Nhấn &quot;Thêm vị thuốc&quot; để tìm và chọn từ Kho các
                    vị thuốc thang.
                  </p>
                ) : (
                  <div className="space-y-2.5">
                    {herbRows.map((row, idx) => (
                      <div
                        key={idx}
                        className="grid grid-cols-1 gap-2 rounded-xl border border-stone-200 bg-stone-50/70 p-3 sm:grid-cols-12 sm:items-start"
                      >
                        <div className="sm:col-span-4">
                          <label className="mb-1 block text-xs font-medium text-stone-500">
                            Vị thuốc (chọn từ kho) <span className="text-rose-500">*</span>
                          </label>
                          <MedicineSearchSelect
                            items={herbs}
                            value={row.herb_id}
                            onChange={(herb) => selectHerbForRow(idx, herb)}
                            placeholder="Tìm vị thuốc thang trong kho..."
                            emptyMessage="Kho các vị thuốc thang đang trống. Vui lòng thêm trong mục Kho thuốc."
                            required
                          />
                        </div>
                        <div className="sm:col-span-2">
                          <label className="mb-1 block text-xs font-medium text-stone-500">
                            Liều (g/thang)
                          </label>
                          <input
                            type="number"
                            min="1"
                            step="0.5"
                            value={row.dosage_grams}
                            onChange={(e) => updateHerbRow(idx, { dosage_grams: e.target.value })}
                            placeholder="g/thang"
                            className="w-full rounded-lg border border-stone-200 bg-white px-2.5 py-1.5 text-sm outline-none focus:border-emerald-600"
                          />
                        </div>
                        <div className="sm:col-span-2">
                          <label className="mb-1 block text-xs font-medium text-stone-500">
                            Đơn giá (VNĐ/g)
                          </label>
                          <input
                            type="number"
                            min="0"
                            value={row.unit_price}
                            onChange={(e) => updateHerbRow(idx, { unit_price: e.target.value })}
                            placeholder="Giá/g"
                            className="w-full rounded-lg border border-stone-200 bg-white px-2.5 py-1.5 text-sm outline-none focus:border-emerald-600"
                          />
                        </div>
                        <div className="sm:col-span-3">
                          <label className="mb-1 block text-xs font-medium text-stone-500">
                            Bào chế / Ghi chú
                          </label>
                          <input
                            type="text"
                            value={row.notes}
                            onChange={(e) => updateHerbRow(idx, { notes: e.target.value })}
                            placeholder="Sao vàng, sắc trước..."
                            className="w-full rounded-lg border border-stone-200 bg-white px-2.5 py-1.5 text-sm outline-none focus:border-emerald-600"
                          />
                        </div>
                        <div className="flex justify-end sm:col-span-1 sm:pt-5">
                          <button
                            type="button"
                            onClick={() => removeHerbRow(idx)}
                            aria-label="Xóa vị thuốc"
                            className="rounded-lg p-1.5 text-stone-400 hover:bg-rose-50 hover:text-rose-600"
                          >
                            <X className="h-4 w-4" />
                          </button>
                        </div>
                      </div>
                    ))}

                    {!editingRecord && (
                      <label className="flex items-center gap-2 text-xs text-stone-600">
                        <input
                          type="checkbox"
                          checked={form.deduct_stock}
                          onChange={(e) => setForm({ ...form, deduct_stock: e.target.checked })}
                          className="h-4 w-4 rounded border-stone-300 text-emerald-700"
                        />
                        Tự động trừ tồn kho vị thuốc tương ứng với {dosageDaysNum} thang
                      </label>
                    )}
                  </div>
                )}

                <div>
                  <label className="mb-1 block text-sm font-medium text-stone-700">
                    Cách sắc &amp; hướng dẫn uống thuốc thang
                  </label>
                  <textarea
                    rows={2}
                    value={form.usage_instructions}
                    onChange={(e) => setForm({ ...form, usage_instructions: e.target.value })}
                    placeholder="VD: Sắc mỗi ngày 1 thang với 4 bát nước còn 1,5 bát, chia 2 lần uống ấm sau ăn..."
                    className="w-full rounded-xl border border-stone-200 px-3.5 py-2 text-sm outline-none focus:border-emerald-600"
                  />
                </div>
              </>
            )}
          </div>

          {/* Section 4: Đơn thuốc thành phẩm (Thuốc viên) */}
          <div className="space-y-4 border-t border-stone-200 pt-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-bold uppercase tracking-wide text-emerald-800">
                4. Đơn thuốc thành phẩm (Thuốc viên)
              </h3>
              <button
                type="button"
                onClick={addPillRow}
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-800 hover:bg-emerald-100"
              >
                <Plus className="h-3.5 w-3.5" />
                Thêm thuốc thành phẩm
              </button>
            </div>

            {pillRows.length === 0 ? (
              <p className="rounded-xl border border-dashed border-stone-200 px-4 py-3 text-xs text-stone-500">
                Chưa có thuốc thành phẩm. Nhấn &quot;Thêm thuốc thành phẩm&quot; để tìm và chọn từ
                Kho thuốc thành phẩm.
              </p>
            ) : (
              <div className="space-y-2.5">
                {pillRows.map((row, idx) => (
                  <div
                    key={idx}
                    className="grid grid-cols-1 gap-2 rounded-xl border border-stone-200 bg-stone-50/70 p-3 sm:grid-cols-12 sm:items-start"
                  >
                    <div className="sm:col-span-4">
                      <label className="mb-1 block text-xs font-medium text-stone-500">
                        Tên thuốc (chọn từ kho) <span className="text-rose-500">*</span>
                      </label>
                      <MedicineSearchSelect
                        items={finishedMedicines}
                        value={row.herb_id}
                        onChange={(med) => selectPillForRow(idx, med)}
                        placeholder="Tìm thuốc thành phẩm trong kho..."
                        emptyMessage="Kho thuốc thành phẩm đang trống. Vui lòng thêm trong mục Kho thuốc."
                        required
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label className="mb-1 block text-xs font-medium text-stone-500">
                        Số lượng{row.unit ? ` (${row.unit})` : ''} <span className="text-rose-500">*</span>
                      </label>
                      <input
                        type="number"
                        min="1"
                        step="1"
                        required
                        value={row.quantity}
                        onChange={(e) => updatePillRow(idx, { quantity: e.target.value })}
                        placeholder="1"
                        className="w-full rounded-lg border border-stone-200 bg-white px-2.5 py-1.5 text-sm outline-none focus:border-emerald-600"
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label className="mb-1 block text-xs font-medium text-stone-500">
                        Đơn giá (VNĐ)
                      </label>
                      <input
                        type="number"
                        min="0"
                        value={row.unit_price}
                        onChange={(e) => updatePillRow(idx, { unit_price: e.target.value })}
                        placeholder="0"
                        className="w-full rounded-lg border border-stone-200 bg-white px-2.5 py-1.5 text-sm outline-none focus:border-emerald-600"
                      />
                    </div>
                    <div className="sm:col-span-3">
                      <label className="mb-1 block text-xs font-medium text-stone-500">
                        Hướng dẫn dùng thuốc
                      </label>
                      <input
                        type="text"
                        value={row.usage_instructions}
                        onChange={(e) =>
                          updatePillRow(idx, { usage_instructions: e.target.value })
                        }
                        placeholder="VD: Uống 2 viên/lần, ngày 2 lần sau ăn"
                        className="w-full rounded-lg border border-stone-200 bg-white px-2.5 py-1.5 text-sm outline-none focus:border-emerald-600"
                      />
                    </div>
                    <div className="flex justify-end sm:col-span-1 sm:pt-5">
                      <button
                        type="button"
                        onClick={() => removePillRow(idx)}
                        aria-label="Xóa thuốc thành phẩm"
                        className="rounded-lg p-1.5 text-stone-400 hover:bg-rose-50 hover:text-rose-600"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Section 5: Vật tư y tế (nội bộ, không hiện khi in đơn) */}
          <div className="space-y-4 border-t border-stone-200 pt-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold uppercase tracking-wide text-emerald-800">
                  5. Vật tư y tế tiêu hao
                </h3>
                <p className="text-xs text-stone-500">
                  Ghi nhận nội bộ và tự động trừ Kho vật tư y tế (không hiển thị trên bản in đơn).
                </p>
              </div>
              <button
                type="button"
                onClick={addSupplyRow}
                className="inline-flex items-center gap-1.5 rounded-xl bg-sky-50 px-3 py-1.5 text-xs font-semibold text-sky-800 hover:bg-sky-100"
              >
                <Plus className="h-3.5 w-3.5" />
                Thêm vật tư y tế
              </button>
            </div>

            {supplyRows.length === 0 ? (
              <p className="rounded-xl border border-dashed border-stone-200 px-4 py-3 text-xs text-stone-500">
                Chưa ghi nhận vật tư y tế. Nhấn &quot;Thêm vật tư y tế&quot; để chọn từ Kho vật tư
                y tế.
              </p>
            ) : (
              <div className="space-y-2.5">
                {supplyRows.map((row, idx) => (
                  <div
                    key={idx}
                    className="grid grid-cols-1 gap-2 rounded-xl border border-stone-200 bg-stone-50/70 p-3 sm:grid-cols-12 sm:items-start"
                  >
                    <div className="sm:col-span-5">
                      <label className="mb-1 block text-xs font-medium text-stone-500">
                        Vật tư y tế (chọn từ kho) <span className="text-rose-500">*</span>
                      </label>
                      <MedicineSearchSelect
                        items={medicalSupplies}
                        value={row.herb_id}
                        onChange={(sup) => selectSupplyForRow(idx, sup)}
                        placeholder="Tìm kim châm, điếu ngải, bông cồn..."
                        emptyMessage="Kho vật tư y tế đang trống. Vui lòng thêm trong mục Kho thuốc & Vật tư."
                        required
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label className="mb-1 block text-xs font-medium text-stone-500">
                        Số lượng{row.unit ? ` (${row.unit})` : ''} <span className="text-rose-500">*</span>
                      </label>
                      <input
                        type="number"
                        min="0.1"
                        step="0.1"
                        required
                        value={row.quantity}
                        onChange={(e) => updateSupplyRow(idx, { quantity: e.target.value })}
                        placeholder="1"
                        className="w-full rounded-lg border border-stone-200 bg-white px-2.5 py-1.5 text-sm outline-none focus:border-emerald-600"
                      />
                    </div>
                    <div className="sm:col-span-4">
                      <label className="mb-1 block text-xs font-medium text-stone-500">
                        Ghi chú
                      </label>
                      <input
                        type="text"
                        value={row.notes}
                        onChange={(e) => updateSupplyRow(idx, { notes: e.target.value })}
                        placeholder="VD: Dùng cho điện châm, cứu ngải..."
                        className="w-full rounded-lg border border-stone-200 bg-white px-2.5 py-1.5 text-sm outline-none focus:border-emerald-600"
                      />
                    </div>
                    <div className="flex justify-end sm:col-span-1 sm:pt-5">
                      <button
                        type="button"
                        onClick={() => removeSupplyRow(idx)}
                        aria-label="Xóa vật tư y tế"
                        className="rounded-lg p-1.5 text-stone-400 hover:bg-rose-50 hover:text-rose-600"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Thanh toán & Tổng kết */}
          <div className="space-y-4 border-t border-stone-200 pt-5">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <div>
                <label className="mb-1 block text-sm font-medium text-stone-700">
                  Phí khám bệnh (VNĐ)
                </label>
                <input
                  type="number"
                  min="0"
                  value={form.consultation_fee}
                  onChange={(e) => setForm({ ...form, consultation_fee: e.target.value })}
                  className="w-full rounded-xl border border-stone-200 px-3.5 py-2 text-sm outline-none focus:border-emerald-600"
                />
              </div>
              <div>
                <label className="mb-1 block text-sm font-medium text-stone-700">
                  Phương thức thanh toán
                </label>
                <select
                  value={form.payment_method}
                  onChange={(e) => setForm({ ...form, payment_method: e.target.value })}
                  className="w-full rounded-xl border border-stone-200 bg-white px-3.5 py-2 text-sm outline-none focus:border-emerald-600"
                >
                  {PAYMENT_METHODS.map((method) => (
                    <option key={method} value={method}>
                      {method}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-sm font-medium text-stone-700">
                  Trạng thái thanh toán
                </label>
                <select
                  value={form.payment_status}
                  onChange={(e) => setForm({ ...form, payment_status: e.target.value })}
                  className="w-full rounded-xl border border-stone-200 bg-white px-3.5 py-2 text-sm outline-none focus:border-emerald-600"
                >
                  <option value="Chưa thanh toán">Chưa thanh toán</option>
                  <option value="Đã thanh toán">Đã thanh toán</option>
                </select>
              </div>
            </div>

            <div>
              <label className="mb-1 block text-sm font-medium text-stone-700">Lời dặn của bác sĩ</label>
              <textarea
                rows={2}
                value={form.notes}
                onChange={(e) => setForm({ ...form, notes: e.target.value })}
                placeholder="Kiêng kỵ ăn uống, sinh hoạt, ngày tái khám..."
                className="w-full rounded-xl border border-stone-200 px-3.5 py-2 text-sm outline-none focus:border-emerald-600"
              />
            </div>

            <div className="rounded-xl bg-emerald-50/80 p-4 text-sm ring-1 ring-emerald-200/70">
              <div className="flex flex-wrap justify-between gap-2 text-stone-600">
                <span>Phí khám: {formatCurrency(consultationFeeNum)}</span>
                <span>Thủ thuật: {formatCurrency(treatmentsSubtotal)}</span>
                {hasDecoction && (
                  <span>
                    Tiền thuốc thang ({dosageDaysNum} thang): {formatCurrency(herbsSubtotal)}
                  </span>
                )}
                {pillRows.length > 0 && (
                  <span>Thuốc thành phẩm: {formatCurrency(pillsSubtotal)}</span>
                )}
              </div>
              <div className="mt-2 flex items-center justify-between border-t border-emerald-200/70 pt-2">
                <span className="font-semibold text-emerald-950">Tổng chi phí dự kiến</span>
                <span className="text-lg font-bold text-emerald-800">
                  {formatCurrency(grandTotal)}
                </span>
              </div>
            </div>
          </div>
          </fieldset>

          <div className="flex flex-wrap items-center justify-between gap-2.5 border-t border-stone-200 pt-4">
            <div>
              {editingRecord && (
                <button
                  type="button"
                  onClick={() => handlePrintRecord(editingRecord)}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-sm font-semibold text-emerald-800 hover:bg-emerald-100"
                >
                  <Printer className="h-4 w-4" />
                  In đơn
                </button>
              )}
            </div>
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={() => {
                  setCreateOpen(false)
                  setEditingRecord(null)
                }}
                className="rounded-xl border border-stone-200 px-4 py-2 text-sm font-medium text-stone-700 hover:bg-stone-50"
              >
                Đóng
              </button>
              {!isLockedByInvoice && (
                <button
                  type="submit"
                  disabled={saving}
                  className="rounded-xl bg-emerald-700 px-5 py-2 text-sm font-semibold text-white hover:bg-emerald-800 disabled:opacity-60"
                >
                  {saving
                    ? 'Đang lưu phiếu chỉ định...'
                    : editingRecord
                      ? 'Lưu thay đổi'
                      : 'Lưu phiếu chỉ định & Đơn thuốc'}
                </button>
              )}
            </div>
          </div>
        </form>
      </Modal>

      {/* Dedicated clean A5 print portal */}
      {printRecord &&
        createPortal(
          <div className="print-prescription-portal print-a5-sheet bg-white text-stone-900">
            <div className="space-y-3 text-[11px] leading-snug">
              <div className="border-b border-stone-300 pb-2.5 text-center">
                <img
                  src={clinic?.logo_url || '/logo-minh-quan.jpg'}
                  alt="Logo phòng khám"
                  className="mx-auto mb-1.5 h-11 w-11 rounded-full bg-white object-cover p-0.5 ring-1 ring-stone-200"
                />
                <h1 className="text-sm font-bold uppercase text-emerald-950">
                  {clinic?.name || profile?.clinic_name || 'Phòng chẩn trị YHCT Minh Quân'}
                </h1>
                <p className="text-[10px] text-stone-600">
                  {profile?.role || 'Bác sĩ'} phụ trách: {profile?.full_name || 'Bác sĩ YHCT'}
                  {profile?.phone ? ` • ĐT: ${profile.phone}` : ''}
                </p>
                <p className="mt-1.5 text-xs font-bold uppercase text-stone-900">
                  PHIẾU CHỈ ĐỊNH &amp; ĐƠN THUỐC ĐÔNG Y
                </p>
                <p className="text-[10px] text-stone-600">
                  Ngày khám: {formatDateTime(printRecord.visit_date)}
                </p>
              </div>

              <div className="grid grid-cols-2 gap-2 rounded-lg border border-stone-200 p-2.5 text-[11px]">
                <div>
                  <p className="text-[10px] text-stone-500">Bệnh nhân</p>
                  <p className="font-semibold text-stone-900">
                    {printRecord.patients?.full_name} ({printRecord.patients?.patient_code})
                  </p>
                </div>
                <div>
                  <p className="text-[10px] text-stone-500">Thể chất YHCT</p>
                  <p className="font-semibold text-stone-900">
                    {printRecord.patients?.constitution || '—'}
                  </p>
                </div>
                {printRecord.symptoms && (
                  <div className="col-span-2">
                    <p className="text-[10px] text-stone-500">Triệu chứng (Vọng - Văn - Vấn)</p>
                    <p className="text-stone-900">{printRecord.symptoms}</p>
                  </div>
                )}
                {printRecord.tongue_pulse && (
                  <div className="col-span-2">
                    <p className="text-[10px] text-stone-500">Chất lưỡi &amp; Mạch tượng</p>
                    <p className="text-stone-900">{printRecord.tongue_pulse}</p>
                  </div>
                )}
                {printRecord.tcm_diagnosis && (
                  <div>
                    <p className="text-[10px] text-stone-500">Chẩn đoán YHCT</p>
                    <p className="font-semibold text-stone-900">{printRecord.tcm_diagnosis}</p>
                  </div>
                )}
                {printRecord.treatment_principle && (
                  <div>
                    <p className="text-[10px] text-stone-500">Pháp trị</p>
                    <p className="text-stone-900">{printRecord.treatment_principle}</p>
                  </div>
                )}
              </div>

              {printRecord.record_treatments.length > 0 && (
                <div>
                  <h2 className="mb-1 text-[11px] font-bold uppercase text-stone-900">Thủ thuật</h2>
                  <table className="w-full border-collapse border border-stone-300 text-left text-[11px]">
                    <thead>
                      <tr className="bg-stone-100 text-[10px] text-stone-700">
                        <th className="border border-stone-300 px-2 py-1">Tên thủ thuật</th>
                        <th className="border border-stone-300 px-2 py-1 text-right">Đơn giá</th>
                      </tr>
                    </thead>
                    <tbody>
                      {printRecord.record_treatments.map((rt) => (
                        <tr key={rt.id}>
                          <td className="border border-stone-300 px-2 py-1 font-medium">
                            {rt.treatment_name}
                          </td>
                          <td className="border border-stone-300 px-2 py-1 text-right font-semibold">
                            {formatCurrency(rt.unit_price)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              {printRecord.prescription_items.length > 0 && (
                <div>
                  <div className="mb-1 flex items-center justify-between">
                    <h2 className="text-[11px] font-bold uppercase text-stone-900">
                      Đơn thuốc thang: {printRecord.formula_name || 'Phương thang gia giảm'}
                    </h2>
                    <span className="text-[10px] font-semibold text-stone-700">
                      Số lượng: {printRecord.dosage_days} thang
                    </span>
                  </div>
                  <table className="w-full border-collapse border border-stone-300 text-left text-[11px]">
                    <thead>
                      <tr className="bg-stone-100 text-[10px] text-stone-700">
                        <th className="border border-stone-300 px-2 py-1">Vị thuốc</th>
                        <th className="border border-stone-300 px-2 py-1 text-right">
                          Liều / thang
                        </th>
                        <th className="border border-stone-300 px-2 py-1">Ghi chú bào chế</th>
                      </tr>
                    </thead>
                    <tbody>
                      {printRecord.prescription_items.map((item) => (
                        <tr key={item.id}>
                          <td className="border border-stone-300 px-2 py-1 font-medium">
                            {item.herb_name}
                          </td>
                          <td className="border border-stone-300 px-2 py-1 text-right font-semibold">
                            {item.dosage_grams} g
                          </td>
                          <td className="border border-stone-300 px-2 py-1 text-[10px]">
                            {item.notes || '—'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  {printRecord.usage_instructions && (
                    <p className="mt-1.5 text-[10px] text-stone-700">
                      <strong>Cách sắc &amp; uống:</strong> {printRecord.usage_instructions}
                    </p>
                  )}
                </div>
              )}

              {printRecord.pill_prescription_items.length > 0 && (
                <div>
                  <h2 className="mb-1 text-[11px] font-bold uppercase text-stone-900">
                    Đơn thuốc thành phẩm (Thuốc viên)
                  </h2>
                  <table className="w-full border-collapse border border-stone-300 text-left text-[11px]">
                    <thead>
                      <tr className="bg-stone-100 text-[10px] text-stone-700">
                        <th className="border border-stone-300 px-2 py-1">Tên thuốc</th>
                        <th className="border border-stone-300 px-2 py-1">SL</th>
                        <th className="border border-stone-300 px-2 py-1 text-right">Đơn giá</th>
                        <th className="border border-stone-300 px-2 py-1">Hướng dẫn dùng</th>
                      </tr>
                    </thead>
                    <tbody>
                      {printRecord.pill_prescription_items.map((item) => (
                        <tr key={item.id}>
                          <td className="border border-stone-300 px-2 py-1 font-medium">
                            {item.medicine_name}
                          </td>
                          <td className="border border-stone-300 px-2 py-1 font-semibold">
                            {item.quantity}
                          </td>
                          <td className="border border-stone-300 px-2 py-1 text-right font-semibold">
                            {formatCurrency(item.unit_price)}
                          </td>
                          <td className="border border-stone-300 px-2 py-1 text-[10px]">
                            {item.usage_instructions || '—'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              {printRecord.notes && (
                <div className="rounded-lg border border-stone-300 p-2 text-[11px]">
                  <strong>Lời dặn bác sĩ:</strong> {printRecord.notes}
                </div>
              )}

              <div className="flex items-start justify-between border-t border-stone-300 pt-3">
                <div>
                  <p className="text-[10px] text-stone-500">Tổng thanh toán</p>
                  <p className="text-sm font-bold text-stone-900">
                    {formatCurrency(printRecord.total_amount)}
                  </p>
                  <p className="mt-0.5 text-[10px] text-stone-600">
                    Phương thức: {printRecord.payment_method || 'Tiền mặt'} •{' '}
                    {printRecord.payment_status}
                  </p>
                </div>
                <div className="text-center text-[11px]">
                  <p className="font-semibold text-stone-900">
                    {profile?.role || 'Bác sĩ'} khám bệnh
                  </p>
                  <p className="mt-8 font-semibold text-stone-900">
                    {profile?.full_name || 'Bác sĩ YHCT'}
                  </p>
                </div>
              </div>
            </div>
          </div>,
          document.body
        )}
    </div>
  )
}
