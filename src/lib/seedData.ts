import { supabase } from './supabase'
import { STANDARD_YHCT_TREATMENTS } from './yhctTreatments'

export async function seedSampleClinicData(userId: string) {
  const herbsPayload = [
    {
      user_id: userId,
      name: 'Đương quy',
      category: 'Bổ huyết',
      taste_nature: 'Ngọt, cay - Ôn',
      unit: 'g',
      stock_quantity: 1850,
      min_stock: 300,
      unit_price: 900,
      notes: 'Bổ huyết hoạt huyết, điều kinh chỉ thống',
    },
    {
      user_id: userId,
      name: 'Hoàng kỳ',
      category: 'Bổ khí',
      taste_nature: 'Ngọt - Hơi ôn',
      unit: 'g',
      stock_quantity: 2200,
      min_stock: 400,
      unit_price: 850,
      notes: 'Ích khí cố biểu, lợi thủy tiêu thũng',
    },
    {
      user_id: userId,
      name: 'Bạch truật',
      category: 'Bổ khí',
      taste_nature: 'Đắng, ngọt - Ôn',
      unit: 'g',
      stock_quantity: 1400,
      min_stock: 300,
      unit_price: 700,
      notes: 'Kiện tỳ ích khí, táo thấp lợi thủy (sao cám)',
    },
    {
      user_id: userId,
      name: 'Phục linh',
      category: 'An thần',
      taste_nature: 'Ngọt, nhạt - Bình',
      unit: 'g',
      stock_quantity: 1600,
      min_stock: 300,
      unit_price: 650,
      notes: 'Lợi thủy thẩm thấp, kiện tỳ ninh tâm',
    },
    {
      user_id: userId,
      name: 'Cam thảo bắc',
      category: 'Bổ khí',
      taste_nature: 'Ngọt - Bình',
      unit: 'g',
      stock_quantity: 180,
      min_stock: 250,
      unit_price: 550,
      notes: 'Điều hòa chư dược, ích khí bổ trung',
    },
    {
      user_id: userId,
      name: 'Xuyên khung',
      category: 'Hoạt huyết hóa ứ',
      taste_nature: 'Cay - Ôn',
      unit: 'g',
      stock_quantity: 920,
      min_stock: 250,
      unit_price: 800,
      notes: 'Hoạt huyết hành khí, khu phong chỉ thống',
    },
    {
      user_id: userId,
      name: 'Bạch thược',
      category: 'Bổ huyết',
      taste_nature: 'Đắng, chua - Hơi hàn',
      unit: 'g',
      stock_quantity: 1150,
      min_stock: 300,
      unit_price: 750,
      notes: 'Dưỡng huyết liễm âm, nhu can chỉ thống',
    },
    {
      user_id: userId,
      name: 'Đỗ trọng',
      category: 'Bổ dương',
      taste_nature: 'Ngọt - Ôn',
      unit: 'g',
      stock_quantity: 140,
      min_stock: 250,
      unit_price: 950,
      notes: 'Bổ can thận, cường cân cốt (sao muối)',
    },
    {
      user_id: userId,
      name: 'Toan táo nhân',
      category: 'An thần',
      taste_nature: 'Ngọt, chua - Bình',
      unit: 'g',
      stock_quantity: 640,
      min_stock: 200,
      unit_price: 1200,
      notes: 'Dưỡng tâm ích can, an thần liễm hãn (sao đen)',
    },
    {
      user_id: userId,
      inventory_type: 'thuoc_thang',
      name: 'Độc hoạt',
      category: 'Khu phong trừ thấp',
      taste_nature: 'Cay, đắng - Hơi ôn',
      unit: 'g',
      stock_quantity: 780,
      min_stock: 200,
      unit_price: 720,
      notes: 'Khu phong thắng thấp, thông tý chỉ thống vùng hạ tiêu',
    },
    {
      user_id: userId,
      inventory_type: 'thanh_pham',
      name: 'Hoàn Lục Vị Địa Hoàng',
      category: 'Viên hoàn',
      dosage_form: 'Lọ 200 viên hoàn',
      manufacturer: 'Dược phẩm YHCT',
      unit: 'lọ',
      stock_quantity: 25,
      min_stock: 5,
      unit_price: 95000,
      notes: 'Uống 10 viên/lần, ngày 2 lần sau ăn với nước ấm',
    },
    {
      user_id: userId,
      inventory_type: 'thanh_pham',
      name: 'Viên Dưỡng Tâm An Thần',
      category: 'Viên nang / Viên nén',
      dosage_form: 'Hộp 30 viên nang',
      manufacturer: 'Dược phẩm YHCT',
      unit: 'hộp',
      stock_quantity: 18,
      min_stock: 5,
      unit_price: 120000,
      notes: 'Uống 2 viên trước khi đi ngủ 30 phút',
    },
    {
      user_id: userId,
      inventory_type: 'thanh_pham',
      name: 'Hoàn Độc Hoạt Tang Ký Sinh',
      category: 'Viên hoàn',
      dosage_form: 'Hộp 10 gói hoàn',
      manufacturer: 'Dược phẩm YHCT',
      unit: 'hộp',
      stock_quantity: 4,
      min_stock: 5,
      unit_price: 145000,
      notes: 'Uống 1 gói/lần, ngày 2 lần sau ăn sáng và tối',
    },
    {
      user_id: userId,
      inventory_type: 'thanh_pham',
      name: 'Cồn xoa bóp thảo dược Minh Quân',
      category: 'Thuốc xoa bóp / Dán ngoài',
      dosage_form: 'Chai 100ml',
      manufacturer: 'Phòng chẩn trị YHCT Minh Quân',
      unit: 'chai',
      stock_quantity: 30,
      min_stock: 8,
      unit_price: 85000,
      notes: 'Xoa bóp ngoài da vùng đau nhức 2-3 lần/ngày, không dùng lên vết thương hở',
    },
  ]

  const treatmentsPayload = STANDARD_YHCT_TREATMENTS.map((item) => ({
    user_id: userId,
    service_code: item.service_code,
    name: item.name,
    service_type: item.service_type,
    category: item.category,
    duration_minutes: item.duration_minutes,
    price: item.price,
    description: item.description,
    is_active: true,
  }))

  const patientsPayload = [
    {
      user_id: userId,
      patient_code: 'BN-001',
      full_name: 'Nguyễn Thị Minh Hương',
      gender: 'Nữ',
      date_of_birth: '1978-05-14',
      phone: '0912 345 678',
      address: 'Quận Đống Đa, Hà Nội',
      medical_history: 'Mất ngủ kéo dài 6 tháng, hay hoa mắt chóng mặt',
      constitution: 'Âm hư',
      notes: 'Thích uống thuốc sắc sẵn đóng túi',
    },
    {
      user_id: userId,
      patient_code: 'BN-002',
      full_name: 'Trần Văn Hùng',
      gender: 'Nam',
      date_of_birth: '1965-11-02',
      phone: '0987 654 321',
      address: 'Quận Cầu Giấy, Hà Nội',
      medical_history: 'Thoái hóa cột sống thắt lưng L4-L5, đau tăng khi trời lạnh',
      constitution: 'Dương hư',
      notes: 'Đang theo liệu trình điện châm 10 buổi',
    },
    {
      user_id: userId,
      patient_code: 'BN-003',
      full_name: 'Lê Hoàng Nam',
      gender: 'Nam',
      date_of_birth: '1990-08-22',
      phone: '0904 221 889',
      address: 'Quận Hai Bà Trưng, Hà Nội',
      medical_history: 'Đau mỏi cổ vai gáy do làm việc văn phòng',
      constitution: 'Khí uất',
      notes: 'Không dị ứng thảo dược',
    },
    {
      user_id: userId,
      patient_code: 'BN-004',
      full_name: 'Phạm Thị Lan Anh',
      gender: 'Nữ',
      date_of_birth: '1984-02-19',
      phone: '0936 778 123',
      address: 'Quận Thanh Xuân, Hà Nội',
      medical_history: 'Rối loạn tiêu hóa, ăn kém, tay chân hay lạnh',
      constitution: 'Khí hư',
      notes: 'Tái khám định kỳ mỗi 2 tuần',
    },
  ]

  const [{ data: insertedHerbs, error: herbsErr }, { data: insertedTreatments, error: treatErr }, { data: insertedPatients, error: patErr }] =
    await Promise.all([
      supabase.from('herbs').insert(herbsPayload).select(),
      supabase.from('treatments').insert(treatmentsPayload).select(),
      supabase.from('patients').insert(patientsPayload).select(),
    ])

  if (herbsErr) throw herbsErr
  if (treatErr) throw treatErr
  if (patErr) throw patErr

  const patients = insertedPatients ?? []
  const herbs = insertedHerbs ?? []
  const treatments = insertedTreatments ?? []

  if (patients.length >= 3) {
    const now = new Date()
    const mkTime = (hoursOffset: number) =>
      new Date(now.getTime() + hoursOffset * 60 * 60 * 1000).toISOString()

    const { data: insertedAppts, error: apptErr } = await supabase
      .from('appointments')
      .insert([
        {
          user_id: userId,
          patient_id: patients[0].id,
          appointment_at: mkTime(1),
          visit_type: 'Tái khám',
          status: 'Chờ khám',
          reason: 'Kiểm tra giấc ngủ sau 7 thang Quy tỳ thang',
        },
        {
          user_id: userId,
          patient_id: patients[1].id,
          appointment_at: mkTime(2.5),
          visit_type: 'Châm cứu - Trị liệu',
          status: 'Đang điều trị',
          reason: 'Điện châm & cứu ngải vùng thắt lưng buổi thứ 4',
        },
        {
          user_id: userId,
          patient_id: patients[2].id,
          appointment_at: mkTime(5),
          visit_type: 'Khám mới',
          status: 'Chờ khám',
          reason: 'Đau cứng cổ vai gáy lan xuống cánh tay phải',
        },
        {
          user_id: userId,
          patient_id: patients[3].id,
          appointment_at: mkTime(-24),
          visit_type: 'Bốc thuốc',
          status: 'Hoàn thành',
          reason: 'Bốc thêm 5 thang kiện tỳ ích khí',
        },
      ])
      .select()

    if (apptErr) throw apptErr

    const duongQuy = herbs.find((h) => h.name === 'Đương quy')
    const hoangKy = herbs.find((h) => h.name === 'Hoàng kỳ')
    const bachTruat = herbs.find((h) => h.name === 'Bạch truật')
    const taoNhan = herbs.find((h) => h.name === 'Toan táo nhân')
    const camThao = herbs.find((h) => h.name === 'Cam thảo bắc')
    const dienCham = treatments.find((t) => t.service_code === 'TT0003') ?? treatments[0]
    const cuuNgai = treatments.find((t) => t.service_code === 'TT0107') ?? treatments[1]

    const days = 7
    const herbItems = [
      { herb: duongQuy, grams: 12, notes: 'Rửa sạch' },
      { herb: hoangKy, grams: 16, notes: 'Tẩm mật sao' },
      { herb: bachTruat, grams: 12, notes: 'Sao vàng' },
      { herb: taoNhan, grams: 12, notes: 'Sao đen, giã dập' },
      { herb: camThao, grams: 6, notes: 'Chích mật' },
    ].filter((i) => i.herb)

    const herbSubtotal = herbItems.reduce(
      (sum, item) => sum + item.grams * (item.herb!.unit_price || 0) * days,
      0
    )
    const treatmentSubtotal = (dienCham?.price || 0) * 3 + (cuuNgai?.price || 0) * 2
    const consultationFee = 150000
    const totalAmount = consultationFee + herbSubtotal + treatmentSubtotal

    const { data: rec, error: recErr } = await supabase
      .from('medical_records')
      .insert({
        user_id: userId,
        patient_id: patients[0].id,
        appointment_id: insertedAppts?.[3]?.id ?? null,
        visit_date: mkTime(-48),
        symptoms: 'Khó vào giấc ngủ, hay tỉnh giấc lúc 2-3 giờ sáng, mệt mỏi ban ngày, ăn kém ngon miệng.',
        tongue_pulse: 'Chất lưỡi nhợt, rêu trắng mỏng; Mạch tế nhược.',
        tcm_diagnosis: 'Thất miên — Thể Tâm tỳ lưỡng hư',
        treatment_principle: 'Kiện tỳ dưỡng tâm, ích khí bổ huyết, an thần',
        formula_name: 'Quy tỳ thang gia giảm',
        dosage_days: days,
        usage_instructions: 'Sắc mỗi ngày 1 thang với 4 bát nước còn 1,5 bát, chia 2 lần uống ấm sau ăn 30 phút.',
        consultation_fee: consultationFee,
        total_amount: totalAmount,
        payment_status: 'Đã thanh toán',
        notes: 'Khuyên bệnh nhân ngâm chân nước gừng ấm trước khi ngủ 20 phút, hạn chế dùng trà đặc buổi chiều.',
      })
      .select()
      .single()

    if (recErr) throw recErr

    if (rec) {
      if (herbItems.length > 0) {
        const { error: piErr } = await supabase.from('prescription_items').insert(
          herbItems.map((item) => ({
            user_id: userId,
            medical_record_id: rec.id,
            herb_id: item.herb!.id,
            herb_name: item.herb!.name,
            dosage_grams: item.grams,
            unit_price: item.herb!.unit_price,
            notes: item.notes,
          }))
        )
        if (piErr) throw piErr
      }

      const rtPayload = []
      if (dienCham) {
        rtPayload.push({
          user_id: userId,
          medical_record_id: rec.id,
          treatment_id: dienCham.id,
          treatment_name: dienCham.name,
          sessions: 3,
          unit_price: dienCham.price,
          notes: 'Huyệt Thần môn, Tam âm giao, Nội quan',
        })
      }
      if (cuuNgai) {
        rtPayload.push({
          user_id: userId,
          medical_record_id: rec.id,
          treatment_id: cuuNgai.id,
          treatment_name: cuuNgai.name,
          sessions: 2,
          unit_price: cuuNgai.price,
          notes: 'Cứu huyệt Túc tam lý, Quan nguyên',
        })
      }
      if (rtPayload.length > 0) {
        const { error: rtErr } = await supabase.from('record_treatments').insert(rtPayload)
        if (rtErr) throw rtErr
      }
    }
  }
}
