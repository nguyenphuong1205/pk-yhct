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

export async function loadIcd10Catalog(): Promise<Icd10CatalogBundle> {
  if (cachedIcd10) return cachedIcd10
  if (pendingIcd10) return pendingIcd10

  pendingIcd10 = (async () => {
    const res = await fetch('/icd10-tt06-2026.json')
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

  try {
    return await pendingIcd10
  } catch (err) {
    pendingIcd10 = null
    throw err
  }
}

let cachedYhct: IcdYhctCatalogBundle | null = null
let pendingYhct: Promise<IcdYhctCatalogBundle> | null = null

export async function loadIcdYhctCatalog(): Promise<IcdYhctCatalogBundle> {
  if (cachedYhct) return cachedYhct
  if (pendingYhct) return pendingYhct

  pendingYhct = (async () => {
    const res = await fetch('/icdyhct-byt.json')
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
      const description = r[6] || 'QĐ 2552/QĐ-BYT'
      const guidance = r[7] || ''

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
        chapter_code: '',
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

  try {
    return await pendingYhct
  } catch (err) {
    pendingYhct = null
    throw err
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
  const favMatches: CatalogDiseaseItem[] = []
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
    if (codeLower === rawNorm) {
      exactCode.push(item)
    } else if (codeLower.startsWith(rawNorm)) {
      prefixCode.push(item)
    } else if (item.is_favorite) {
      favMatches.push(item)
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
    otherMatches.sort(sortLeafFirst)
  }

  return [...exactCode, ...prefixCode, ...favMatches, ...otherMatches].slice(0, limit)
}
