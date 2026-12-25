import type { ClinicalTemplate } from '../types/database'
import type { OutpatientChartFormData } from '../types/medicalChart'

/**
 * Subset of OutpatientChartFormData fields that belong to a reusable Bệnh án mẫu
 * (clinical examination, diagnoses, TCM four examinations, treatment plan, and discharge summary).
 * Patient demographics, visit dates, vital signs, and doctor signatures are intentionally excluded.
 */
export type ChartTemplateData = Pick<
  OutpatientChartFormData,
  | 'yhhd_exam_main'
  | 'yhhd_exam_main_code'
  | 'yhhd_exam_sub'
  | 'yhhd_exam_sub_code'
  | 'yhhd_discharge_main'
  | 'yhhd_discharge_main_code'
  | 'yhhd_discharge_sub'
  | 'yhhd_discharge_sub_code'
  | 'yhct_exam_main'
  | 'yhct_exam_main_code'
  | 'yhct_exam_sub'
  | 'yhct_exam_sub_code'
  | 'yhct_discharge_main'
  | 'yhct_discharge_main_code'
  | 'yhct_discharge_sub'
  | 'yhct_discharge_sub_code'
  | 'reason_for_visit'
  | 'history_of_present_illness'
  | 'personal_history'
  | 'family_history'
  | 'general_exam'
  | 'organ_circulatory'
  | 'organ_respiratory'
  | 'organ_digestive'
  | 'organ_urogenital'
  | 'organ_neurological'
  | 'organ_musculoskeletal'
  | 'organ_ent'
  | 'organ_dental'
  | 'organ_eye'
  | 'organ_endocrine_other'
  | 'paraclinical_summary'
  | 'part2_yhhd_main'
  | 'part2_yhhd_main_code'
  | 'part2_yhhd_sub'
  | 'part2_yhhd_sub_code'
  | 'part2_yhhd_diff'
  | 'part2_yhhd_diff_code'
  | 'tcm_vong_chan'
  | 'tcm_van_chan_hear'
  | 'tcm_van_chan_ask'
  | 'tcm_xuc_chan'
  | 'tcm_pulse_left'
  | 'tcm_pulse_right'
  | 'tcm_four_exam_summary'
  | 'tcm_bien_chung'
  | 'tcm_diag_benh_danh'
  | 'tcm_diag_bat_cuong'
  | 'tcm_diag_nguyen_nhan'
  | 'tcm_diag_tang_phu'
  | 'tcm_diag_kinh_mach'
  | 'tcm_diag_dinh_vi'
  | 'tcm_treatment_principle'
  | 'tcm_herbal_method'
  | 'tcm_non_drug_method'
  | 'modern_treatment_direction'
  | 'prognosis'
  | 'summary_reason'
  | 'summary_clinical_course'
  | 'summary_paraclinical'
  | 'summary_yhhd_method'
  | 'summary_yhct_method'
  | 'summary_discharge_condition'
  | 'summary_next_plan'
>

export const EMPTY_CHART_TEMPLATE_DATA: ChartTemplateData = {
  yhhd_exam_main: '',
  yhhd_exam_main_code: '',
  yhhd_exam_sub: '',
  yhhd_exam_sub_code: '',
  yhhd_discharge_main: '',
  yhhd_discharge_main_code: '',
  yhhd_discharge_sub: '',
  yhhd_discharge_sub_code: '',
  yhct_exam_main: '',
  yhct_exam_main_code: '',
  yhct_exam_sub: '',
  yhct_exam_sub_code: '',
  yhct_discharge_main: '',
  yhct_discharge_main_code: '',
  yhct_discharge_sub: '',
  yhct_discharge_sub_code: '',
  reason_for_visit: '',
  history_of_present_illness: '',
  personal_history: '',
  family_history: '',
  general_exam: '',
  organ_circulatory: '',
  organ_respiratory: '',
  organ_digestive: '',
  organ_urogenital: '',
  organ_neurological: '',
  organ_musculoskeletal: '',
  organ_ent: '',
  organ_dental: '',
  organ_eye: '',
  organ_endocrine_other: '',
  paraclinical_summary: '',
  part2_yhhd_main: '',
  part2_yhhd_main_code: '',
  part2_yhhd_sub: '',
  part2_yhhd_sub_code: '',
  part2_yhhd_diff: '',
  part2_yhhd_diff_code: '',
  tcm_vong_chan: '',
  tcm_van_chan_hear: '',
  tcm_van_chan_ask: '',
  tcm_xuc_chan: '',
  tcm_pulse_left: '',
  tcm_pulse_right: '',
  tcm_four_exam_summary: '',
  tcm_bien_chung: '',
  tcm_diag_benh_danh: '',
  tcm_diag_bat_cuong: '',
  tcm_diag_nguyen_nhan: '',
  tcm_diag_tang_phu: '',
  tcm_diag_kinh_mach: '',
  tcm_diag_dinh_vi: '',
  tcm_treatment_principle: '',
  tcm_herbal_method: '',
  tcm_non_drug_method: '',
  modern_treatment_direction: '',
  prognosis: '',
  summary_reason: '',
  summary_clinical_course: '',
  summary_paraclinical: '',
  summary_yhhd_method: '',
  summary_yhct_method: '',
  summary_discharge_condition: '',
  summary_next_plan: '',
}

const TEMPLATE_KEYS = Object.keys(EMPTY_CHART_TEMPLATE_DATA) as (keyof ChartTemplateData)[]

export function normalizeChartTemplateData(raw: unknown): ChartTemplateData {
  const result: ChartTemplateData = { ...EMPTY_CHART_TEMPLATE_DATA }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return result
  const rec = raw as Record<string, unknown>
  for (const key of TEMPLATE_KEYS) {
    if (typeof rec[key] === 'string') {
      result[key] = rec[key] as string
    }
  }
  return result
}

export function extractChartTemplateData(formData: OutpatientChartFormData): ChartTemplateData {
  const result: ChartTemplateData = { ...EMPTY_CHART_TEMPLATE_DATA }
  for (const key of TEMPLATE_KEYS) {
    result[key] = formData[key] ?? ''
  }
  return result
}

export function applyChartTemplateToFormData(
  current: OutpatientChartFormData,
  template: Pick<ClinicalTemplate, 'chart_data' | 'treatment_principle'>
): OutpatientChartFormData {
  const tpl = normalizeChartTemplateData(template.chart_data)
  const next: OutpatientChartFormData = { ...current }

  for (const key of TEMPLATE_KEYS) {
    const val = tpl[key]?.trim()
    if (val) {
      next[key] = tpl[key]
    }
  }

  // Fallback for legacy templates that only stored treatment_principle column
  if (!next.tcm_treatment_principle.trim() && template.treatment_principle?.trim()) {
    next.tcm_treatment_principle = template.treatment_principle.trim()
  }

  // Keep Part I & Part II main diagnoses synchronized if only one side was filled in template
  if (tpl.yhhd_exam_main.trim() && !tpl.part2_yhhd_main.trim()) {
    next.part2_yhhd_main = tpl.yhhd_exam_main
    next.part2_yhhd_main_code = tpl.yhhd_exam_main_code
  } else if (tpl.part2_yhhd_main.trim() && !tpl.yhhd_exam_main.trim()) {
    next.yhhd_exam_main = tpl.part2_yhhd_main
    next.yhhd_exam_main_code = tpl.part2_yhhd_main_code
  }

  if (tpl.yhhd_exam_main.trim() && !tpl.yhhd_discharge_main.trim()) {
    next.yhhd_discharge_main = tpl.yhhd_exam_main
    next.yhhd_discharge_main_code = tpl.yhhd_exam_main_code
  }
  if (tpl.yhct_exam_main.trim() && !tpl.yhct_discharge_main.trim()) {
    next.yhct_discharge_main = tpl.yhct_exam_main
    next.yhct_discharge_main_code = tpl.yhct_exam_main_code
  }

  return next
}

export function countTemplateFilledSections(raw: unknown): number {
  const d = normalizeChartTemplateData(raw)
  let count = 0
  if (d.yhhd_exam_main || d.yhct_exam_main || d.part2_yhhd_main) count++
  if (d.reason_for_visit || d.history_of_present_illness || d.general_exam || d.organ_musculoskeletal || d.organ_neurological) count++
  if (d.tcm_vong_chan || d.tcm_van_chan_hear || d.tcm_van_chan_ask || d.tcm_xuc_chan || d.tcm_bien_chung || d.tcm_diag_benh_danh) count++
  if (d.tcm_treatment_principle || d.tcm_herbal_method || d.tcm_non_drug_method || d.modern_treatment_direction) count++
  if (d.summary_clinical_course || d.summary_yhct_method || d.summary_discharge_condition || d.summary_next_plan) count++
  return count
}
