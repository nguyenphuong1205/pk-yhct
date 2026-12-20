import type { Disease } from '../types/database'

export type DiseaseCatalogType = 'ICD10' | 'ICDYHCT'

export interface IcdChapter {
  code: string
  range: string
  name: string
}

export interface CatalogDiseaseItem {
  catalog_type: DiseaseCatalogType
  icd_code: string
  name_vi: string
  name_en: string
  yhct_name: string | null
  disease_group: string
  is_chronic: boolean
  group_code: string
  group_name: string
  description: string
  chapter_code: string
  section_id: string
  type_code: string
  is_disease: boolean
  is_leaf: boolean
  is_active: boolean
  not_primary_diagnosis: boolean
  discouraged_primary: boolean
  superseded: boolean
  mortality_only: boolean
  sex_restriction: 'M' | 'F' | null
  dagger_asterisk: 'D' | 'A' | null
  coding_guidance: string
  replaced_by: string
  is_favorite: boolean
  is_custom: boolean
  source_standard: string
  notes: string | null
  db_id: number | null
  /** Pre-computed accent-free lowercase string for fast searching */
  search_key: string
}

export interface Icd10CatalogBundle {
  version: string
  source: string
  issuedDate: string
  effectiveDate: string
  totalCount: number
  activeCount: number
  inactiveCount: number
  chapters: IcdChapter[]
  sections: Record<string, string>
  items: CatalogDiseaseItem[]
}

export interface IcdYhctCatalogBundle {
  version: string
  source: string
  totalCount: number
  items: CatalogDiseaseItem[]
}

type RawIcdTuple = [
  string, // 0: code
  string, // 1: name_vi
  string, // 2: name_en
  string, // 3: chapter_code
  string, // 4: section_id
  string, // 5: type_code
  number, // 6: flags bitmask
  string?, // 7: dagger_asterisk ('D' | 'A' | '')
  string?, // 8: sex ('M' | 'F' | '')
  string?, // 9: coding_guidance
  string?, // 10: replaced_by
]

interface RawIcdCatalogJson {
  version: string
  source: string
  issuedDate: string
  effectiveDate: string
  totalCount: number
  activeCount: number
  inactiveCount: number
  chapters: IcdChapter[]
  sections?: Record<string, string>
  rows: RawIcdTuple[]
}

type RawYhctTuple = [
  string, // 0: code (U...)
  string, // 1: name_vi
  string, // 2: name_en
  string, // 3: disease_group (yhhd-name)
  string, // 4: group_code (icd10)
  string, // 5: group_name (ma-dung-chung)
  string, // 6: description (source doc)
  string?, // 7: coding_guidance
]

interface RawYhctCatalogJson {
  version: string
  source: string
  totalCount: number
  rows: RawYhctTuple[]
}

export function normalizeVietnameseSearch(text: string): string {
  return (text || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'd')
    .toLowerCase()
    .trim()
}

let cachedIcd10: Icd10CatalogBundle | null = null
let pendingIcd10: Promise<Icd10CatalogBundle> | null = null

export async function loadIcd10Catalog(options?: {
  forceRefresh?: boolean
}): Promise<Icd10CatalogBundle> {
  const forceRefresh = options?.forceRefresh === true
  if (!forceRefresh && cachedIcd10) return cachedIcd10
  if (!forceRefresh && pendingIcd10) return pendingIcd10

  const request = (async () => {
    const url = forceRefresh ? `/icd10-tt06-2026.json?t=${Date.now()}` : '/icd10-tt06-2026.json'
    const res = await fetch(url, forceRefresh ? { cache: 'no-store' } : undefined)
    if (!res.ok) {
      throw new Error(`Không thể tải tệp danh mục ICD-10 (HTTP ${res.status}).`)
    }
    const raw = (await res.json()) as RawIcdCatalogJson
    const sections = raw.sections ?? {}
    const defaultDesc = raw.source || 'TT 06/2026/TT-BYT ngày 02/04/2026'

    const items: CatalogDiseaseItem[] = raw.rows.map((r) => {
      const code = r[0]
      const nameVi = r[1]
      const nameEn = r[2] || ''
      const chapterCode = r[3] || ''
      const sectionId = r[4] || ''
      const typeCode = r[5] || ''
      const flags = r[6] || 0
      const da = r[7] === 'D' ? 'D' : r[7] === 'A' ? 'A' : null
      const sex = r[8] === 'M' ? 'M' : r[8] === 'F' ? 'F' : null
      const guidance = r[9] || ''
      const replacedBy = r[10] || ''
      const diseaseGroup = (sectionId && sections[sectionId]) || ''

      return {
        catalog_type: 'ICD10',
        icd_code: code,
        name_vi: nameVi,
        name_en: nameEn,
        yhct_name: null,
        disease_group: diseaseGroup,
        is_chronic: false,
        group_code: '',
        group_name: '',
        description: defaultDesc,
        chapter_code: chapterCode,
        section_id: sectionId,
        type_code: typeCode,
        is_disease: (flags & 1) !== 0,
        is_leaf: (flags & 2) !== 0,
        is_active: (flags & 4) === 0,
        not_primary_diagnosis: (flags & 8) !== 0,
        discouraged_primary: (flags & 16) !== 0,
        superseded: (flags & 32) !== 0,
        mortality_only: (flags & 64) !== 0,
        sex_restriction: sex,
        dagger_asterisk: da,
        coding_guidance: guidance,
        replaced_by: replacedBy,
        is_favorite: false,
        is_custom: false,
        source_standard: 'TT 06/2026/TT-BYT',
        notes: null,
        db_id: null,
        search_key: normalizeVietnameseSearch(`${code} ${nameVi} ${nameEn} ${diseaseGroup}`),
      }
    })

    const bundle: Icd10CatalogBundle = {
      version: raw.version,
      source: defaultDesc,
      issuedDate: raw.issuedDate,
      effectiveDate: raw.effectiveDate,
      totalCount: raw.totalCount,
      activeCount: raw.activeCount,
      inactiveCount: raw.inactiveCount,
      chapters: raw.chapters,
      sections,
      items,
    }

    cachedIcd10 = bundle
    return bundle
  })()

  pendingIcd10 = request
  try {
    return await request
  } catch (err) {
    if (pendingIcd10 === request) pendingIcd10 = null
    throw err
  }
}

let cachedYhct: IcdYhctCatalogBundle | null = null
let pendingYhct: Promise<IcdYhctCatalogBundle> | null = null

export async function loadIcdYhctCatalog(options?: {
  forceRefresh?: boolean
}): Promise<IcdYhctCatalogBundle> {
  const forceRefresh = options?.forceRefresh === true
  if (!forceRefresh && cachedYhct) return cachedYhct
  if (!forceRefresh && pendingYhct) return pendingYhct

  const request = (async () => {
    const url = forceRefresh ? `/icdyhct-byt.json?t=${Date.now()}` : '/icdyhct-byt.json'
    const res = await fetch(url, forceRefresh ? { cache: 'no-store' } : undefined)
    if (!res.ok) {
      throw new Error(`Không thể tải tệp danh mục ICDYHCT (HTTP ${res.status}).`)
    }
    const raw = (await res.json()) as RawYhctCatalogJson

    const items: CatalogDiseaseItem[] = raw.rows.map((r) => {
      const code = r[0]
      const nameVi = r[1]
      const nameEn = r[2] || ''
      const diseaseGroup = r[3] || ''
      const groupCode = r[4] || ''
      const groupName = r[5] || ''
      const description = r[6] || 'QĐ 7603/QĐ-BYT & QĐ 1978/QĐ-BYT'
      const guidance = r[7] || ''
      const chapterMatch = diseaseGroup.match(/^([IVX]+)\.\s/)

      return {
        catalog_type: 'ICDYHCT',
        icd_code: code,
        name_vi: nameVi,
        name_en: nameEn,
        yhct_name: nameVi,
        disease_group: diseaseGroup,
        is_chronic: false,
        group_code: groupCode,
        group_name: groupName,
        description,
        chapter_code: chapterMatch ? chapterMatch[1] : '',
        section_id: groupCode,
        type_code: '',
        is_disease: true,
        is_leaf: true,
        is_active: true,
        not_primary_diagnosis: false,
        discouraged_primary: false,
        superseded: false,
        mortality_only: false,
        sex_restriction: null,
        dagger_asterisk: null,
        coding_guidance: guidance,
        replaced_by: '',
        is_favorite: false,
        is_custom: false,
        source_standard: description,
        notes: null,
        db_id: null,
        search_key: normalizeVietnameseSearch(
          `${code} ${nameVi} ${nameEn} ${diseaseGroup} ${groupCode} ${groupName}`
        ),
      }
    })

    const bundle: IcdYhctCatalogBundle = {
      version: raw.version,
      source: raw.source,
      totalCount: raw.totalCount,
      items,
    }

    cachedYhct = bundle
    return bundle
  })()

  pendingYhct = request
  try {
    return await request
  } catch (err) {
    if (pendingYhct === request) pendingYhct = null
    throw err
  }
}

interface FhirProperty {
  code: string
  valueString?: string
  valueBoolean?: boolean
  valueCode?: string
}

interface FhirConcept {
  code: string
  display?: string
  definition?: string
  designation?: Array<{ language?: string; value?: string }>
  property?: FhirProperty[]
}

interface FhirCodeSystem {
  version?: string
  date?: string
  count?: number
  concept?: FhirConcept[]
}

interface FhirConceptMap {
  version?: string
  group?: Array<{
    element?: Array<{
      code: string
      target?: Array<{ code?: string; display?: string }>
    }>
  }>
}

const HL7_VN_BASE = 'https://fhir.hl7.org.vn/core'

function getFhirProp(concept: FhirConcept, code: string): string | boolean | undefined {
  const p = concept.property?.find((x) => x.code === code)
  if (!p) return undefined
  return p.valueString ?? p.valueBoolean ?? p.valueCode
}

function buildYhctCatalogItem(tuple: RawYhctTuple): CatalogDiseaseItem {
  const code = tuple[0]
  const nameVi = tuple[1]
  const nameEn = tuple[2] || ''
  const diseaseGroup = tuple[3] || ''
  const groupCode = tuple[4] || ''
  const groupName = tuple[5] || ''
  const description = tuple[6] || 'QĐ 7603/QĐ-BYT & QĐ 1978/QĐ-BYT'
  const guidance = tuple[7] || ''
  const chapterMatch = diseaseGroup.match(/^([IVX]+)\.\s/)

  return {
    catalog_type: 'ICDYHCT',
    icd_code: code,
    name_vi: nameVi,
    name_en: nameEn,
    yhct_name: nameVi,
    disease_group: diseaseGroup,
    is_chronic: false,
    group_code: groupCode,
    group_name: groupName,
    description,
    chapter_code: chapterMatch ? chapterMatch[1] : '',
    section_id: groupCode,
    type_code: '',
    is_disease: true,
    is_leaf: true,
    is_active: true,
    not_primary_diagnosis: false,
    discouraged_primary: false,
    superseded: false,
    mortality_only: false,
    sex_restriction: null,
    dagger_asterisk: null,
    coding_guidance: guidance,
    replaced_by: '',
    is_favorite: false,
    is_custom: false,
    source_standard: description,
    notes: null,
    db_id: null,
    search_key: normalizeVietnameseSearch(
      `${code} ${nameVi} ${nameEn} ${diseaseGroup} ${groupCode} ${groupName}`
    ),
  }
}

/**
 * Tải trực tiếp danh mục ICDYHCT mới nhất từ cổng chuẩn HL7 FHIR Việt Nam
 * (QĐ 7603/QĐ-BYT, QĐ 1978/QĐ-BYT, QĐ 2552/QĐ-BYT, QĐ 2738/QĐ-BYT).
 * Tự động dự phòng sang tệp cục bộ (cache-busting) nếu mất kết nối nguồn ngoài.
 */
export async function fetchLatestIcdYhctCatalog(
  icd10Bundle?: Icd10CatalogBundle | null
): Promise<{
  bundle: IcdYhctCatalogBundle
  fromUpstream: boolean
  upstreamVersion: string
}> {
  try {
    const bust = `t=${Date.now()}`
    const [catRes, cmapRes, synRes] = await Promise.all([
      fetch(`${HL7_VN_BASE}/CodeSystem-vn-yhct-disease-catalog-cs.json?${bust}`, {
        cache: 'no-store',
      }),
      fetch(`${HL7_VN_BASE}/ConceptMap-vn-cm-yhct-disease-catalog-to-icd10.json?${bust}`, {
        cache: 'no-store',
      }),
      fetch(`${HL7_VN_BASE}/CodeSystem-vn-yhct-disease-cs.json?${bust}`, {
        cache: 'no-store',
      }),
    ])

    if (!catRes.ok || !cmapRes.ok || !synRes.ok) {
      throw new Error('Không thể truy cập nguồn chuẩn HL7 FHIR Việt Nam.')
    }

    const [catalog, cmap, syndromes] = (await Promise.all([
      catRes.json(),
      cmapRes.json(),
      synRes.json(),
    ])) as [FhirCodeSystem, FhirConceptMap, FhirCodeSystem]

    const catalogConcepts = catalog.concept ?? []
    const syndromeConcepts = syndromes.concept ?? []
    if (catalogConcepts.length === 0) {
      throw new Error('Dữ liệu danh mục từ nguồn chuẩn rỗng.')
    }

    const icd10Map = new Map<string, string>()
    if (icd10Bundle) {
      for (const item of icd10Bundle.items) {
        icd10Map.set(item.icd_code, item.name_vi)
      }
    }

    const cmByCode = new Map<string, Array<{ code?: string; display?: string }>>()
    for (const el of cmap.group?.[0]?.element ?? []) {
      cmByCode.set(el.code, el.target ?? [])
    }

    const catCodeSet = new Set(catalogConcepts.map((c) => c.code))
    const synByCode = new Map<string, FhirConcept>()
    const childrenByParent = new Map<string, FhirConcept[]>()
    const orphanSyndromes: FhirConcept[] = []

    for (const s of syndromeConcepts) {
      synByCode.set(s.code, s)
      if (catCodeSet.has(s.code)) continue
      const parts = s.code.split('.')
      let parentCode: string | null = null
      for (let len = parts.length - 1; len >= 2; len--) {
        const cand = parts.slice(0, len).join('.')
        if (catCodeSet.has(cand)) {
          parentCode = cand
          break
        }
      }
      if (parentCode) {
        const list = childrenByParent.get(parentCode) ?? []
        list.push(s)
        childrenByParent.set(parentCode, list)
      } else {
        orphanSyndromes.push(s)
      }
    }

    const formatChapter = (ch: string, chName: string) => {
      if (!ch && !chName) return ''
      const cleanName = chName.replace(/^Dị tật bẩm,/, 'Dị tật bẩm sinh,')
      return ch ? `${ch}. ${cleanName}` : cleanName
    }

    const formatSynSource = (srcDoc: string) => {
      if (srcDoc === 'QD-2738-2026') return 'QĐ 2738/QĐ-BYT (Phụ lục I — Thể lâm sàng)'
      if (srcDoc === 'QD-2552-2025') return 'QĐ 2552/QĐ-BYT (Phụ lục I — Thể lâm sàng)'
      return 'QĐ 2552/QĐ-BYT & QĐ 2738/QĐ-BYT (Phụ lục I)'
    }

    const items: CatalogDiseaseItem[] = []
    let insertedOrphans = false

    for (let i = 0; i < catalogConcepts.length; i++) {
      const c = catalogConcepts[i]
      const code = c.code
      const yhctName = (c.display || '').trim()
      const ch = String(getFhirProp(c, 'chapter') || '')
      const chName = String(getFhirProp(c, 'chapter-name') || '')
      const diseaseGroup = formatChapter(ch, chName)
      const srcApp = String(getFhirProp(c, 'source-appendix') || '07.1')
      const amendedDoc = String(getFhirProp(c, 'amended-by-document') || '')
      const amendedApp = String(getFhirProp(c, 'amended-by-appendix') || '')
      const noIcd = Boolean(getFhirProp(c, 'no-icd10-mapping'))
      const billingName = String(getFhirProp(c, 'billing-name') || '')
      const targets = cmByCode.get(code) ?? []

      const synMatch = synByCode.get(code)
      const synSrcDoc = synMatch ? String(getFhirProp(synMatch, 'source-document') || '') : ''
      const synCommonCode = synMatch ? String(getFhirProp(synMatch, 'ma-dung-chung') || '') : ''
      const synEn = synMatch?.designation?.find((d) => d.language === 'en')?.value || ''

      const icdCodes = targets.map((t) => t.code || '').filter(Boolean)
      const groupCode = icdCodes.join(', ')

      const cleanWestern = Array.from(
        new Set(
          icdCodes
            .map((ic) => icd10Map.get(ic) || targets.find((t) => t.code === ic)?.display || '')
            .filter(Boolean)
        )
      ).join('; ')

      let nameVi = yhctName
      if (cleanWestern && groupCode) {
        nameVi =
          yhctName.toLowerCase() === cleanWestern.toLowerCase()
            ? `${yhctName} [${groupCode}]`
            : `${yhctName} — ${cleanWestern} [${groupCode}]`
      } else if (groupCode) {
        nameVi = `${yhctName} [${groupCode}]`
      }

      const extraSearch: string[] = []
      if (synCommonCode) extraSearch.push(synCommonCode)
      if (billingName && billingName !== nameVi) extraSearch.push(billingName)
      const groupName = extraSearch.join(' • ')

      const descParts: string[] = []
      if (srcApp === 'QD-1978-2026') {
        descParts.push('QĐ 1978/QĐ-BYT (Bổ sung 01/07/2026)')
      } else if (amendedDoc === 'QD-1978-2026' && noIcd) {
        descParts.push('QĐ 7603/QĐ-BYT • QĐ 1978/QĐ-BYT (PL 02 - Không ánh xạ ICD-10)')
      } else if (amendedDoc === 'QD-1978-2026') {
        descParts.push('QĐ 7603/QĐ-BYT • Sửa đổi QĐ 1978/QĐ-BYT (01/07/2026)')
      } else if (amendedApp) {
        descParts.push(`QĐ 7603/QĐ-BYT (PL 07.1, sửa đổi PL ${amendedApp})`)
      } else {
        descParts.push('QĐ 7603/QĐ-BYT (Phụ lục 07.1)')
      }
      if (synSrcDoc === 'QD-2552-2025') descParts.push('QĐ 2552/QĐ-BYT')
      else if (synSrcDoc === 'QD-2738-2026') descParts.push('QĐ 2738/QĐ-BYT')
      const description = descParts.join(' & ')

      const guidanceParts: string[] = []
      if (c.definition) guidanceParts.push(c.definition)
      if (billingName) guidanceParts.push(`Tên trên bảng kê BHYT: ${billingName}.`)
      if (noIcd) {
        guidanceParts.push(
          'Theo Phụ lục 02 QĐ 1978/QĐ-BYT (01/07/2026): mã này không sử dụng ánh xạ mã ICD-10.'
        )
      } else if (amendedDoc === 'QD-1978-2026' && groupCode) {
        guidanceParts.push(`Ánh xạ ICD-10 đã cập nhật theo QĐ 1978/QĐ-BYT (01/07/2026): ${groupCode}.`)
      }
      if (synMatch?.definition) guidanceParts.push(synMatch.definition)

      items.push(
        buildYhctCatalogItem([
          code,
          nameVi,
          synEn,
          diseaseGroup,
          groupCode,
          groupName,
          description,
          guidanceParts.join('\n'),
        ])
      )

      const children = childrenByParent.get(code) ?? []
      for (const child of children) {
        const cSrcDoc = String(getFhirProp(child, 'source-document') || '')
        const cCommonCode = String(getFhirProp(child, 'ma-dung-chung') || '')
        const cEn = child.designation?.find((d) => d.language === 'en')?.value || ''
        const cRawIcd = String(getFhirProp(child, 'icd10') || '')
        const cYhhd = String(getFhirProp(child, 'yhhd-name') || '')

        let cIcd = cRawIcd
        let cDisplay = (child.display || '').trim()
        let cGuidance = child.definition || ''
        if (cRawIcd === 'I84' && groupCode === 'K64') {
          cIcd = 'K64'
          cDisplay = cDisplay.replace('[I84]', '[K64]')
          cGuidance +=
            '\nCập nhật ánh xạ ICD-10 theo QĐ 1978/QĐ-BYT & TT 06/2026/TT-BYT: K64 (thay mã cũ I84).'
        } else if (cRawIcd === 'A97' && groupCode === 'A97.9') {
          cIcd = 'A97.9'
          cDisplay = cDisplay.replace('[A97]', '[A97.9]')
          cGuidance +=
            '\nCập nhật ánh xạ ICD-10 theo QĐ 1978/QĐ-BYT & TT 06/2026/TT-BYT: A97.9 (thay mã cũ A97).'
        }

        items.push(
          buildYhctCatalogItem([
            child.code,
            cDisplay,
            cEn,
            diseaseGroup,
            cIcd,
            [cCommonCode, cYhhd].filter(Boolean).join(' • '),
            formatSynSource(cSrcDoc),
            cGuidance,
          ])
        )
      }

      const nextCh = catalogConcepts[i + 1]
        ? String(getFhirProp(catalogConcepts[i + 1], 'chapter') || '')
        : ''
      if (!insertedOrphans && ch === 'V' && nextCh !== 'V') {
        insertedOrphans = true
        for (const o of orphanSyndromes) {
          const oSrcDoc = String(getFhirProp(o, 'source-document') || '')
          const oCommonCode = String(getFhirProp(o, 'ma-dung-chung') || '')
          const oIcd = String(getFhirProp(o, 'icd10') || '')
          items.push(
            buildYhctCatalogItem([
              o.code,
              (o.display || '').trim(),
              '',
              'V. Bệnh rối loạn tâm thần và hành vi',
              oIcd,
              [oCommonCode, 'Rối loạn tiểu tiện không thực tổn'].filter(Boolean).join(' • '),
              formatSynSource(oSrcDoc),
              o.definition || '',
            ])
          )
        }
      }
    }

    const upstreamVersion = catalog.version || syndromes.version || '0.10.0'
    const bundle: IcdYhctCatalogBundle = {
      version: `VN-Core ${upstreamVersion}`,
      source:
        'QĐ 7603/QĐ-BYT (PL 07.1), sửa đổi QĐ 1978/QĐ-BYT (01/07/2026) & Thể lâm sàng QĐ 2552/QĐ-BYT, QĐ 2738/QĐ-BYT',
      totalCount: items.length,
      items,
    }
    cachedYhct = bundle
    return { bundle, fromUpstream: true, upstreamVersion }
  } catch {
    const bundle = await loadIcdYhctCatalog({ forceRefresh: true })
    return { bundle, fromUpstream: false, upstreamVersion: bundle.version }
  }
}

/**
 * Kiểm tra phiên bản ICD-10 mới nhất trên cổng chuẩn HL7 FHIR Việt Nam và tải lại tệp danh mục ICD-10 cục bộ.
 */
export async function fetchLatestIcd10Catalog(): Promise<{
  bundle: Icd10CatalogBundle
  fromUpstream: boolean
  upstreamVersion: string
  upstreamCount: number | null
}> {
  const bundle = await loadIcd10Catalog({ forceRefresh: true })
  try {
    const res = await fetch(`${HL7_VN_BASE}/CodeSystem-vn-icd10-cs.json?t=${Date.now()}`, {
      cache: 'no-store',
    })
    if (!res.ok) throw new Error('Không thể kiểm tra metadata ICD-10.')
    const meta = (await res.json()) as FhirCodeSystem
    return {
      bundle,
      fromUpstream: true,
      upstreamVersion: meta.version || bundle.version,
      upstreamCount: typeof meta.count === 'number' ? meta.count : null,
    }
  } catch {
    return {
      bundle,
      fromUpstream: false,
      upstreamVersion: bundle.version,
      upstreamCount: null,
    }
  }
}

export function mergeCatalogItemsWithDb(
  baseItems: CatalogDiseaseItem[],
  dbRows: Disease[],
  catalogType: DiseaseCatalogType
): CatalogDiseaseItem[] {
  const scopedRows = dbRows.filter(
    (r) => (r.catalog_type || 'ICD10').toUpperCase() === catalogType
  )
  if (scopedRows.length === 0) return baseItems

  const dbByCode = new Map<string, Disease>()
  for (const row of scopedRows) {
    dbByCode.set(row.icd_code.trim().toUpperCase(), row)
  }

  const matchedCodes = new Set<string>()
  const merged: CatalogDiseaseItem[] = baseItems.map((item) => {
    const key = item.icd_code.toUpperCase()
    const override = dbByCode.get(key)
    if (!override) return item

    matchedCodes.add(key)
    const nameVi = override.name_vi || item.name_vi
    const nameEn = override.name_en ?? item.name_en
    const yhctName = override.yhct_name ?? item.yhct_name
    const diseaseGroup = override.disease_group ?? item.disease_group
    const groupCode = override.group_code ?? item.group_code
    const groupName = override.group_name ?? item.group_name
    const description = override.description || item.description

    return {
      ...item,
      name_vi: nameVi,
      name_en: nameEn,
      yhct_name: yhctName,
      disease_group: diseaseGroup,
      is_chronic: override.is_chronic,
      group_code: groupCode,
      group_name: groupName,
      description,
      is_active: override.is_active,
      not_primary_diagnosis: override.not_primary_diagnosis,
      is_favorite: override.is_favorite,
      is_custom: override.is_custom,
      notes: override.notes,
      db_id: override.id,
      search_key: normalizeVietnameseSearch(
        `${item.icd_code} ${nameVi} ${nameEn} ${yhctName ?? ''} ${diseaseGroup} ${groupCode} ${groupName}`
      ),
    }
  })

  const customOnly: CatalogDiseaseItem[] = []
  for (const row of scopedRows) {
    const key = row.icd_code.trim().toUpperCase()
    if (matchedCodes.has(key)) continue
    customOnly.push({
      catalog_type: catalogType,
      icd_code: row.icd_code,
      name_vi: row.name_vi,
      name_en: row.name_en || '',
      yhct_name: row.yhct_name,
      disease_group: row.disease_group || '',
      is_chronic: row.is_chronic,
      group_code: row.group_code || '',
      group_name: row.group_name || '',
      description:
        row.description ||
        (catalogType === 'ICD10' ? 'TT 06/2026/TT-BYT ngày 02/04/2026' : 'Tùy chỉnh phòng khám'),
      chapter_code: row.chapter_code || '',
      section_id: row.section_id || '',
      type_code: row.type_code || '',
      is_disease: true,
      is_leaf: row.is_leaf,
      is_active: row.is_active,
      not_primary_diagnosis: row.not_primary_diagnosis,
      discouraged_primary: false,
      superseded: row.superseded,
      mortality_only: row.mortality_only,
      sex_restriction:
        row.sex_restriction === 'M' ? 'M' : row.sex_restriction === 'F' ? 'F' : null,
      dagger_asterisk:
        row.dagger_asterisk === 'D' ? 'D' : row.dagger_asterisk === 'A' ? 'A' : null,
      coding_guidance: row.coding_guidance || '',
      replaced_by: row.replaced_by || '',
      is_favorite: row.is_favorite,
      is_custom: true,
      source_standard: row.source_standard || 'Tùy chỉnh phòng khám',
      notes: row.notes,
      db_id: row.id,
      search_key: normalizeVietnameseSearch(
        `${row.icd_code} ${row.name_vi} ${row.name_en ?? ''} ${row.yhct_name ?? ''} ${row.disease_group ?? ''} ${row.group_code ?? ''} ${row.group_name ?? ''}`
      ),
    })
  }

  return customOnly.length > 0 ? [...customOnly, ...merged] : merged
}

export function mergeCatalogWithDbDiseases(
  bundle: Icd10CatalogBundle,
  dbRows: Disease[]
): CatalogDiseaseItem[] {
  return mergeCatalogItemsWithDb(bundle.items, dbRows, 'ICD10')
}

export function searchCatalogDiseases(
  items: CatalogDiseaseItem[],
  query: string,
  options?: {
    limit?: number
    activeOnly?: boolean
    preferLeaf?: boolean
  }
): CatalogDiseaseItem[] {
  const limit = options?.limit ?? 30
  const activeOnly = options?.activeOnly ?? true
  const tokens = normalizeVietnameseSearch(query).split(/\s+/).filter(Boolean)

  if (tokens.length === 0) {
    const base = activeOnly ? items.filter((i) => i.is_active) : items
    const favorites = base.filter((i) => i.is_favorite)
    if (favorites.length >= limit) return favorites.slice(0, limit)
    const favCodes = new Set(favorites.map((f) => f.icd_code))
    const rest = base.filter((i) => !favCodes.has(i.icd_code) && i.is_leaf && !i.superseded)
    return [...favorites, ...rest].slice(0, limit)
  }

  const rawNorm = tokens.join(' ')
  const exactCode: CatalogDiseaseItem[] = []
  const prefixCode: CatalogDiseaseItem[] = []
  const exactGroupCode: CatalogDiseaseItem[] = []
  const favMatches: CatalogDiseaseItem[] = []
  const phraseMatches: CatalogDiseaseItem[] = []
  const otherMatches: CatalogDiseaseItem[] = []

  for (const item of items) {
    if (activeOnly && !item.is_active) continue
    let ok = true
    for (let i = 0; i < tokens.length; i++) {
      if (!item.search_key.includes(tokens[i])) {
        ok = false
        break
      }
    }
    if (!ok) continue

    const codeLower = item.icd_code.toLowerCase()
    const groupCodeLower = item.group_code.toLowerCase()
    if (codeLower === rawNorm) {
      exactCode.push(item)
    } else if (codeLower.startsWith(rawNorm)) {
      prefixCode.push(item)
    } else if (
      groupCodeLower &&
      (groupCodeLower === rawNorm ||
        groupCodeLower
          .split(/,\s*/)
          .some((g) => g === rawNorm))
    ) {
      exactGroupCode.push(item)
    } else if (item.is_favorite) {
      favMatches.push(item)
    } else if (tokens.length > 1 && item.search_key.includes(rawNorm)) {
      phraseMatches.push(item)
    } else {
      otherMatches.push(item)
    }
  }

  if (options?.preferLeaf) {
    const sortLeafFirst = (a: CatalogDiseaseItem, b: CatalogDiseaseItem) => {
      const aScore = (a.is_favorite ? 4 : 0) + (a.is_leaf && !a.superseded ? 2 : 0)
      const bScore = (b.is_favorite ? 4 : 0) + (b.is_leaf && !b.superseded ? 2 : 0)
      return bScore - aScore
    }
    prefixCode.sort(sortLeafFirst)
    phraseMatches.sort(sortLeafFirst)
    otherMatches.sort(sortLeafFirst)
  }

  return [
    ...exactCode,
    ...prefixCode,
    ...exactGroupCode,
    ...favMatches,
    ...phraseMatches,
    ...otherMatches,
  ].slice(0, limit)
}
