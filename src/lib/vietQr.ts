export interface VietnamBank {
  bin: string
  shortName: string
  name: string
  aliases: string[]
}

export const VIETNAM_BANKS: VietnamBank[] = [
  { bin: '970436', shortName: 'Vietcombank', name: 'Vietcombank - TMCP Ngoại thương Việt Nam', aliases: ['vcb', 'vietcombank', 'ngoai thuong'] },
  { bin: '970415', shortName: 'VietinBank', name: 'VietinBank - TMCP Công thương Việt Nam', aliases: ['ctg', 'vietinbank', 'vietin', 'cong thuong'] },
  { bin: '970418', shortName: 'BIDV', name: 'BIDV - Đầu tư và Phát triển Việt Nam', aliases: ['bidv', 'dau tu va phat trien'] },
  { bin: '970405', shortName: 'Agribank', name: 'Agribank - Nông nghiệp và PTNT Việt Nam', aliases: ['agribank', 'vbard', 'nong nghiep'] },
  { bin: '970407', shortName: 'Techcombank', name: 'Techcombank - TMCP Kỹ thương Việt Nam', aliases: ['tcb', 'techcombank', 'ky thuong'] },
  { bin: '970422', shortName: 'MB Bank', name: 'MB Bank - TMCP Quân đội', aliases: ['mb', 'mbbank', 'mb bank', 'quan doi'] },
  { bin: '970416', shortName: 'ACB', name: 'ACB - TMCP Á Châu', aliases: ['acb', 'a chau'] },
  { bin: '970432', shortName: 'VPBank', name: 'VPBank - TMCP Việt Nam Thịnh Vượng', aliases: ['vpb', 'vpbank', 'thinh vuong'] },
  { bin: '970423', shortName: 'TPBank', name: 'TPBank - TMCP Tiên Phong', aliases: ['tpb', 'tpbank', 'tien phong'] },
  { bin: '970403', shortName: 'Sacombank', name: 'Sacombank - TMCP Sài Gòn Thương Tín', aliases: ['stb', 'sacombank', 'sai gon thuong tin'] },
  { bin: '970437', shortName: 'HDBank', name: 'HDBank - TMCP Phát triển TP.HCM', aliases: ['hdb', 'hdbank'] },
  { bin: '970441', shortName: 'VIB', name: 'VIB - TMCP Quốc tế Việt Nam', aliases: ['vib', 'quoc te'] },
  { bin: '970443', shortName: 'SHB', name: 'SHB - TMCP Sài Gòn - Hà Nội', aliases: ['shb', 'sai gon ha noi'] },
  { bin: '970431', shortName: 'Eximbank', name: 'Eximbank - TMCP Xuất Nhập khẩu Việt Nam', aliases: ['eib', 'eximbank'] },
  { bin: '970426', shortName: 'MSB', name: 'MSB - TMCP Hàng Hải Việt Nam', aliases: ['msb', 'hang hai', 'maritime'] },
  { bin: '970448', shortName: 'OCB', name: 'OCB - TMCP Phương Đông', aliases: ['ocb', 'phuong dong'] },
  { bin: '970440', shortName: 'SeABank', name: 'SeABank - TMCP Đông Nam Á', aliases: ['seabank', 'dong nam a'] },
  { bin: '970449', shortName: 'LPBank', name: 'LPBank - TMCP Lộc Phát Việt Nam (LienViet)', aliases: ['lpbank', 'lienviet', 'lpb'] },
  { bin: '970428', shortName: 'Nam A Bank', name: 'Nam A Bank - TMCP Nam Á', aliases: ['nab', 'nam a', 'namabank'] },
  { bin: '970425', shortName: 'ABBANK', name: 'ABBANK - TMCP An Bình', aliases: ['abbank', 'an binh'] },
  { bin: '970409', shortName: 'Bac A Bank', name: 'Bac A Bank - TMCP Bắc Á', aliases: ['bac a', 'bab', 'bacabank'] },
  { bin: '970438', shortName: 'BaoViet Bank', name: 'BaoViet Bank - TMCP Bảo Việt', aliases: ['baoviet', 'bvb'] },
  { bin: '970452', shortName: 'KienlongBank', name: 'KienlongBank - TMCP Kiên Long', aliases: ['kienlong', 'klb'] },
  { bin: '970412', shortName: 'PVcomBank', name: 'PVcomBank - TMCP Đại Chúng Việt Nam', aliases: ['pvcombank', 'dai chung'] },
  { bin: '970419', shortName: 'NCB', name: 'NCB - TMCP Quốc Dân', aliases: ['ncb', 'quoc dan'] },
  { bin: '970427', shortName: 'VietABank', name: 'VietABank - TMCP Việt Á', aliases: ['vietabank', 'viet a', 'vab'] },
  { bin: '970433', shortName: 'VietBank', name: 'VietBank - TMCP Việt Nam Thương Tín', aliases: ['vietbank'] },
  { bin: '970430', shortName: 'PGBank', name: 'PGBank - TMCP Thịnh vượng và Phát triển', aliases: ['pgbank'] },
  { bin: '970400', shortName: 'Saigonbank', name: 'Saigonbank - TMCP Sài Gòn Công Thương', aliases: ['saigonbank', 'sgb'] },
  { bin: '970454', shortName: 'BVBank', name: 'BVBank - TMCP Bản Việt', aliases: ['bvbank', 'ban viet', 'vietcapital'] },
  { bin: '546034', shortName: 'CAKE', name: 'CAKE by VPBank', aliases: ['cake'] },
  { bin: '546035', shortName: 'Ubank', name: 'Ubank by VPBank', aliases: ['ubank'] },
  { bin: '963388', shortName: 'Timo', name: 'Timo Digital Bank', aliases: ['timo'] },
  { bin: '970424', shortName: 'Shinhan Bank', name: 'Shinhan Bank Việt Nam', aliases: ['shinhan'] },
  { bin: '970457', shortName: 'Woori Bank', name: 'Woori Bank Việt Nam', aliases: ['woori'] },
  { bin: '422589', shortName: 'CIMB', name: 'CIMB Việt Nam', aliases: ['cimb'] },
  { bin: '970439', shortName: 'PublicBank', name: 'Public Bank Việt Nam', aliases: ['publicbank', 'public bank'] },
  { bin: '458761', shortName: 'HSBC', name: 'HSBC Việt Nam', aliases: ['hsbc'] },
  { bin: '970458', shortName: 'UOB', name: 'UOB Việt Nam', aliases: ['uob'] },
]

function normalizeAscii(str: string): string {
  return str
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .trim()
}

export function resolveBankBin(bankNameOrBin: string | null | undefined): string | null {
  const raw = (bankNameOrBin ?? '').trim()
  if (!raw) return null

  const exactBin = raw.match(/\b(\d{6})\b/)
  if (exactBin) return exactBin[1]

  const norm = normalizeAscii(raw).toLowerCase()
  for (const bank of VIETNAM_BANKS) {
    if (
      norm === bank.shortName.toLowerCase() ||
      norm.includes(bank.shortName.toLowerCase()) ||
      bank.aliases.some((alias) => norm.includes(alias))
    ) {
      return bank.bin
    }
  }
  return null
}

export function sanitizeTransferDescription(input: string, maxLength = 50): string {
  const cleaned = normalizeAscii(input)
    .toUpperCase()
    .replace(/[^A-Z0-9\s-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  return cleaned.slice(0, maxLength).trim()
}

function tlv(id: string, value: string): string {
  const len = String(value.length).padStart(2, '0')
  return `${id}${len}${value}`
}

function crc16Ccitt(input: string): string {
  let crc = 0xffff
  for (let i = 0; i < input.length; i++) {
    crc ^= input.charCodeAt(i) << 8
    for (let j = 0; j < 8; j++) {
      if ((crc & 0x8000) !== 0) {
        crc = ((crc << 1) ^ 0x1021) & 0xffff
      } else {
        crc = (crc << 1) & 0xffff
      }
    }
  }
  return crc.toString(16).toUpperCase().padStart(4, '0')
}

export interface VietQrParams {
  bankBin: string
  accountNumber: string
  amount: number
  description: string
}

/**
 * Generates an official EMVCo / NAPAS 247 VietQR payload string.
 * Scannable directly by all Vietnamese banking apps (VCB, TCB, MB, BIDV, ACB, MoMo, etc.).
 */
export function buildVietQrPayload({
  bankBin,
  accountNumber,
  amount,
  description,
}: VietQrParams): string | null {
  const cleanBin = bankBin.replace(/\D/g, '')
  const cleanAccount = accountNumber.replace(/[^A-Za-z0-9]/g, '')
  if (cleanBin.length !== 6 || !cleanAccount) return null

  const roundedAmount = Math.max(0, Math.round(amount || 0))
  const cleanDesc = sanitizeTransferDescription(description, 60)

  // Field 38: Merchant Account Information (NAPAS 247 Quick Transfer to Account)
  const beneficiary = tlv('00', cleanBin) + tlv('01', cleanAccount)
  const merchantInfo = tlv('00', 'A000000727') + tlv('01', beneficiary) + tlv('02', 'QRIBFTTA')

  let payload =
    tlv('00', '01') +
    tlv('01', roundedAmount > 0 ? '12' : '11') +
    tlv('38', merchantInfo) +
    tlv('53', '704')

  if (roundedAmount > 0) {
    payload += tlv('54', String(roundedAmount))
  }

  payload += tlv('58', 'VN')

  if (cleanDesc) {
    payload += tlv('62', tlv('08', cleanDesc))
  }

  const payloadWithCrcHeader = `${payload}6304`
  return `${payloadWithCrcHeader}${crc16Ccitt(payloadWithCrcHeader)}`
}
