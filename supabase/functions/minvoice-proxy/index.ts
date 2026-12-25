import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const CORS_HEADERS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const MINVOICE_SANDBOX_URL = "https://0106026495-999.minvoice.site";
const MINVOICE_SANDBOX_PORTAL_URL = "https://staging.minvoice.com.vn/#/";
const MINVOICE_SANDBOX_TAX_CODE = "0106026495-999";

function maskSecret(raw: string | null | undefined, keepStart = 2, keepEnd = 2): string {
  const s = (raw ?? "").trim();
  if (!s) return "";
  if (s.length <= keepStart + keepEnd) return "••••••";
  return `${s.slice(0, keepStart)}${"•".repeat(Math.min(8, Math.max(4, s.length - keepStart - keepEnd)))}${s.slice(-keepEnd)}`;
}

function maskUrlHost(raw: string | null | undefined): string {
  const s = (raw ?? "").trim();
  if (!s) return "";
  try {
    const u = new URL(/^https?:\/\//i.test(s) ? s : `https://${s}`);
    const parts = u.hostname.split(".");
    if (parts.length >= 2) {
      const sub = parts[0];
      const rest = parts.slice(1).join(".");
      return `${u.protocol}//${maskSecret(sub, 3, 2)}.${rest}`;
    }
    return `${u.protocol}//${maskSecret(u.hostname, 3, 2)}`;
  } catch {
    return maskSecret(s, 4, 4);
  }
}

interface ClinicInvoiceSettingsRow {
  id: number;
  clinic_id: number;
  seller_name: string;
  seller_tax_code: string | null;
  invoice_type: string;
  invoice_series: string;
  default_vat_rate: string;
  provider: string;
  provider_api_url: string | null;
  provider_username: string | null;
  provider_branch_code: string;
  provider_issue_mode: string;
  provider_is_sandbox: boolean;
  provider_has_password: boolean;
}

interface InvoiceItemRow {
  id: number;
  line_no: number;
  item_code: string | null;
  item_name: string;
  unit: string;
  quantity: number;
  unit_price: number;
  vat_rate: string;
  amount_before_tax: number;
  vat_amount: number;
  line_total: number;
}

interface InvoiceRow {
  id: number;
  clinic_id: number;
  user_id: string;
  medical_record_id: number | null;
  invoice_type: string;
  invoice_series: string;
  invoice_number: string;
  issued_at: string;
  status: string;
  lookup_code: string;
  cqt_code: string | null;
  buyer_name: string;
  buyer_company: string | null;
  buyer_tax_code: string | null;
  buyer_cccd: string | null;
  buyer_address: string | null;
  buyer_phone: string | null;
  buyer_email: string | null;
  payment_method: string;
  subtotal: number;
  vat_amount: number;
  total_amount: number;
  notes: string | null;
  provider: string;
  provider_sync_status: string;
  external_invoice_id: string | null;
  external_key_api: string | null;
  external_status_code: number | null;
  external_last_error: string | null;
  invoice_items: InvoiceItemRow[];
}

function jsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      ...CORS_HEADERS,
      "Content-Type": "application/json; charset=utf-8",
    },
  });
}

function uint8ToBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary);
}

const ALLOWED_MINVOICE_SUFFIXES = [
  ".minvoice.app",
  ".minvoice.site",
  ".minvoice.com.vn",
  ".minvoice.vn",
  ".minvoice.net",
];

function isAllowedMinvoiceHost(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  return ALLOWED_MINVOICE_SUFFIXES.some(
    (suffix) => lower.endsWith(suffix) && lower.length > suffix.length,
  );
}

function resolveBaseUrl(
  customApiUrl: string | null | undefined,
  isSandbox: boolean,
  sellerTaxCode: string | null | undefined,
): string {
  const trimmed = (customApiUrl ?? "").trim().replace(/\/+$/, "");
  if (trimmed) {
    let parsed: URL;
    try {
      parsed = new URL(trimmed);
    } catch {
      throw new Error("API Endpoint M-Invoice không đúng định dạng URL.");
    }
    if (parsed.protocol !== "https:") {
      throw new Error("API Endpoint M-Invoice bắt buộc phải sử dụng HTTPS.");
    }
    if (parsed.username || parsed.password) {
      throw new Error("API Endpoint M-Invoice không được chứa thông tin đăng nhập trong URL.");
    }
    if (parsed.port && parsed.port !== "443") {
      throw new Error("API Endpoint M-Invoice chỉ hỗ trợ cổng HTTPS chuẩn (443).");
    }
    if (!isAllowedMinvoiceHost(parsed.hostname)) {
      throw new Error(
        "API Endpoint chỉ cho phép các tên miền chính thức của M-Invoice (*.minvoice.app, *.minvoice.site, *.minvoice.com.vn, *.minvoice.vn, *.minvoice.net).",
      );
    }
    return parsed.origin;
  }

  if (isSandbox) {
    return MINVOICE_SANDBOX_URL;
  }

  const cleanTax = (sellerTaxCode ?? "").replace(/[^0-9-]/g, "");
  if (!cleanTax) {
    throw new Error(
      "Chưa cấu hình Mã số thuế phòng khám để xác định domain Production M-Invoice.",
    );
  }
  return `https://${cleanTax}.minvoice.app`;
}

function formatVietnamDateYmd(isoOrDate?: string | null): string {
  const date = isoOrDate ? new Date(isoOrDate) : new Date();
  if (Number.isNaN(date.getTime())) {
    return new Date().toISOString().slice(0, 10);
  }
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Ho_Chi_Minh",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const y = parts.find((p) => p.type === "year")?.value ?? "2026";
  const m = parts.find((p) => p.type === "month")?.value ?? "01";
  const d = parts.find((p) => p.type === "day")?.value ?? "01";
  return `${y}-${m}-${d}`;
}

function mapVatRateToMinvoice(vatRate: string | null | undefined): string {
  const normalized = (vatRate ?? "KCT").trim().toUpperCase().replace("%", "");
  if (normalized === "KCT" || normalized === "-1") return "-1";
  if (normalized === "KKKNT" || normalized === "-2") return "-2";
  if (normalized === "0" || normalized === "5" || normalized === "8" || normalized === "10") {
    return normalized;
  }
  return "-1";
}

function mapMinvoiceSyncStatus(
  trangThai: number | null | undefined,
  trangThaiHd?: number | null,
  tthaiText?: string | null,
): string {
  if (trangThaiHd === 1) return "Đã hủy (M-Invoice)";
  if (trangThaiHd === 5) return "Bị điều chỉnh (M-Invoice)";
  if (trangThaiHd === 6) return "Bị thay thế (M-Invoice)";

  switch (trangThai) {
    case 0:
      return "Chờ duyệt (M-Invoice)";
    case 1:
      return "Chờ ký trên M-Invoice";
    case 2:
      return "Đã ký số (M-Invoice)";
    case 3:
      return "Đã gửi CQT";
    case 4:
      return "CQT đã cấp mã";
    case 5:
      return "Lỗi gửi CQT";
    case 6:
      return "Đang ký số";
    default:
      return tthaiText?.trim() || "Đã đồng bộ M-Invoice";
  }
}

function padInvoiceNumber(raw: unknown): string | null {
  if (raw === null || raw === undefined || raw === "") return null;
  const str = String(raw).trim();
  if (!str) return null;
  if (/^\d+$/.test(str)) {
    return str.padStart(8, "0");
  }
  return str;
}

function pickTrimmedString(...values: unknown[]): string | null {
  for (const v of values) {
    if (typeof v === "string") {
      const trimmed = v.trim();
      if (trimmed.length > 0) return trimmed;
    }
  }
  return null;
}

function toFiniteNumber(raw: unknown): number | null {
  if (typeof raw === "number" && Number.isFinite(raw)) return raw;
  if (typeof raw === "string" && raw.trim() !== "") {
    const n = Number(raw.trim());
    if (Number.isFinite(n)) return n;
  }
  return null;
}

function mapMinvoiceVatRateToApp(raw: unknown): string {
  const normalized = String(raw ?? "").trim().toUpperCase().replace("%", "");
  if (
    normalized === "0" ||
    normalized === "5" ||
    normalized === "8" ||
    normalized === "10"
  ) {
    return normalized;
  }
  return "KCT";
}

function normalizeMinvoicePaymentMethod(raw: unknown, fallback: string): string {
  const s = typeof raw === "string" ? raw.trim().toLowerCase() : "";
  if (!s) return fallback;
  if (
    s === "tm/ck" ||
    (s.includes("tiền mặt") && s.includes("chuyển khoản")) ||
    (s.includes("tm") && s.includes("ck"))
  ) {
    return "TM/CK";
  }
  if (s.includes("chuyển khoản") || s === "ck") return "Chuyển khoản";
  if (s.includes("tiền mặt") || s === "tm") return "Tiền mặt";
  return fallback;
}

function extractDateYmdFromMinvoice(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const match = raw.trim().match(/^(\d{4}-\d{2}-\d{2})/);
  return match ? match[1] : null;
}

function extractMinvoiceDetails(
  invData: Record<string, unknown>,
): Array<Record<string, unknown>> {
  const details = invData.details;
  if (!details) return [];
  if (Array.isArray(details)) {
    const out: Array<Record<string, unknown>> = [];
    for (const entry of details) {
      if (
        entry &&
        typeof entry === "object" &&
        Array.isArray((entry as Record<string, unknown>).data)
      ) {
        for (const row of (entry as Record<string, unknown>).data as unknown[]) {
          if (row && typeof row === "object") {
            out.push(row as Record<string, unknown>);
          }
        }
      } else if (entry && typeof entry === "object") {
        out.push(entry as Record<string, unknown>);
      }
    }
    return out;
  }
  if (
    typeof details === "object" &&
    Array.isArray((details as Record<string, unknown>).data)
  ) {
    return ((details as Record<string, unknown>).data as unknown[]).filter(
      (row): row is Record<string, unknown> =>
        Boolean(row && typeof row === "object"),
    );
  }
  return [];
}

interface NormalizedInvoiceItemInput {
  line_no: number;
  item_code: string | null;
  item_name: string;
  unit: string;
  quantity: number;
  unit_price: number;
  vat_rate: string;
  amount_before_tax: number;
  vat_amount: number;
  line_total: number;
}

function parseMinvoiceDetailItems(
  invData: Record<string, unknown>,
  isVatInvoice: boolean,
): NormalizedInvoiceItemInput[] {
  const rawRows = extractMinvoiceDetails(invData);
  if (rawRows.length === 0) return [];

  const withOrder = rawRows.map((row, idx) => {
    const parsedOrder = toFiniteNumber(row.stt_rec0);
    return { row, order: parsedOrder !== null ? parsedOrder : idx + 1, idx };
  });
  withOrder.sort((a, b) => a.order - b.order || a.idx - b.idx);

  const items: NormalizedInvoiceItemInput[] = [];
  for (const { row } of withOrder) {
    const itemName = pickTrimmedString(row.inv_itemName, row.ten);
    if (!itemName) continue;

    const rawQty = toFiniteNumber(row.inv_quantity ?? row.sluong);
    const quantity = rawQty !== null && rawQty > 0 ? rawQty : 1;

    const rawPrice = toFiniteNumber(row.inv_unitPrice ?? row.dgia);
    const unitPrice = rawPrice !== null && rawPrice >= 0 ? rawPrice : 0;

    const rawBeforeTax = toFiniteNumber(
      row.inv_TotalAmountWithoutVat ?? row.inv_Amount ?? row.thtien,
    );
    const amountBeforeTax =
      rawBeforeTax !== null
        ? Math.max(0, rawBeforeTax)
        : Math.max(0, Math.round(quantity * unitPrice));

    const vatRate = isVatInvoice
      ? mapMinvoiceVatRateToApp(row.ma_thue ?? row.tsuat)
      : "KCT";

    const rawVat = toFiniteNumber(row.inv_vatAmount ?? row.tthue);
    const vatAmount = isVatInvoice && rawVat !== null ? Math.max(0, rawVat) : 0;

    const rawTotal = toFiniteNumber(row.inv_TotalAmount ?? row.tgia);
    const lineTotal =
      rawTotal !== null
        ? Math.max(0, rawTotal)
        : Math.max(0, amountBeforeTax + vatAmount);

    items.push({
      line_no: items.length + 1,
      item_code: pickTrimmedString(row.inv_itemCode, row.ma),
      item_name: itemName,
      unit: pickTrimmedString(row.inv_unitCode, row.dvtinh) || "Lần",
      quantity,
      unit_price: unitPrice,
      vat_rate: vatRate,
      amount_before_tax: amountBeforeTax,
      vat_amount: vatAmount,
      line_total: lineTotal,
    });
  }

  return items;
}

function areInvoiceItemsEqual(
  existing: InvoiceItemRow[],
  incoming: NormalizedInvoiceItemInput[],
): boolean {
  if (existing.length !== incoming.length) return false;
  const sortedExisting = [...existing].sort((a, b) => a.line_no - b.line_no);
  for (let i = 0; i < sortedExisting.length; i++) {
    const a = sortedExisting[i];
    const b = incoming[i];
    if (
      a.line_no !== b.line_no ||
      (a.item_code ?? null) !== (b.item_code ?? null) ||
      a.item_name !== b.item_name ||
      a.unit !== b.unit ||
      Number(a.quantity) !== Number(b.quantity) ||
      Number(a.unit_price) !== Number(b.unit_price) ||
      a.vat_rate !== b.vat_rate ||
      Number(a.amount_before_tax) !== Number(b.amount_before_tax) ||
      Number(a.vat_amount) !== Number(b.vat_amount) ||
      Number(a.line_total) !== Number(b.line_total)
    ) {
      return false;
    }
  }
  return true;
}

async function loginMinvoice(
  baseUrl: string,
  username: string,
  password: string,
  branchCode: string,
): Promise<string> {
  const res = await fetch(`${baseUrl}/api/Account/Login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      username,
      password,
      ma_dvcs: branchCode || "VP",
    }),
  });

  const text = await res.text();
  let parsed: Record<string, unknown> = {};
  try {
    parsed = text ? JSON.parse(text) : {};
  } catch {
    throw new Error(
      `M-Invoice trả về phản hồi không hợp lệ (HTTP ${res.status}): ${text.slice(0, 200)}`,
    );
  }

  const token = typeof parsed.token === "string" ? parsed.token.trim() : "";
  if (!res.ok || !token) {
    const errMsg =
      (typeof parsed.message === "string" && parsed.message) ||
      (typeof parsed.error === "string" && parsed.error) ||
      `Đăng nhập M-Invoice thất bại (HTTP ${res.status}).`;
    throw new Error(errMsg);
  }

  return token;
}

async function fetchMinvoiceSeries(
  baseUrl: string,
  token: string,
): Promise<Array<Record<string, unknown>>> {
  const urls = [
    `${baseUrl}/api/Invoice68/GetTypeInvoiceSeries`,
    `${baseUrl}/api/Invoice68/GetTypeInvoiceSeries?Type=1`,
  ];

  for (const url of urls) {
    const res = await fetch(url, {
      method: "GET",
      headers: {
        Authorization: `Bear ${token}`,
      },
    });
    const text = await res.text();
    let parsed: Record<string, unknown> = {};
    try {
      parsed = text ? JSON.parse(text) : {};
    } catch {
      continue;
    }
    if (res.ok && Array.isArray(parsed.data) && parsed.data.length > 0) {
      return parsed.data as Array<Record<string, unknown>>;
    }
  }
  return [];
}

function buildMinvoiceInvoicePayload(
  invoice: InvoiceRow,
  series: string,
  keyApi: string,
) {
  const sortedItems = [...(invoice.invoice_items ?? [])].sort(
    (a, b) => a.line_no - b.line_no,
  );
  const isVatInvoice = invoice.invoice_type === "1C" || series.startsWith("1");

  const detailRows = sortedItems.map((item, idx) => {
    const qty = Number(item.quantity) || 1;
    const unitPrice = Number(item.unit_price) || 0;
    const amtBeforeTax = Number(item.amount_before_tax) || Math.round(qty * unitPrice);
    const vatAmt = isVatInvoice ? Number(item.vat_amount) || 0 : 0;
    const totalAmt = isVatInvoice ? Number(item.line_total) || amtBeforeTax + vatAmt : amtBeforeTax;

    const row: Record<string, unknown> = {
      tchat: 1,
      stt_rec0: idx + 1,
      inv_itemCode: item.item_code || `DV${String(idx + 1).padStart(3, "0")}`,
      inv_itemName: item.item_name,
      inv_unitCode: item.unit || "Lần",
      inv_quantity: qty,
      inv_unitPrice: unitPrice,
      inv_discountPercentage: 0,
      inv_discountAmount: 0,
      inv_TotalAmountWithoutVat: amtBeforeTax,
      inv_vatAmount: vatAmt,
      inv_TotalAmount: totalAmt,
    };

    if (isVatInvoice) {
      row.ma_thue = mapVatRateToMinvoice(item.vat_rate);
    }

    return row;
  });

  const subtotal = Number(invoice.subtotal) || 0;
  const vatAmount = isVatInvoice ? Number(invoice.vat_amount) || 0 : 0;
  const totalAmount = isVatInvoice
    ? Number(invoice.total_amount) || subtotal + vatAmount
    : subtotal;

  const header: Record<string, unknown> = {
    inv_invoiceSeries: series,
    inv_invoiceIssuedDate: formatVietnamDateYmd(),
    inv_currencyCode: "VND",
    inv_exchangeRate: 1,
    so_benh_an: invoice.medical_record_id
      ? `HS-${invoice.medical_record_id}`
      : `HD-${invoice.id}`,
    inv_buyerDisplayName: invoice.buyer_name || "KHÁCH LẺ",
    inv_buyerLegalName: invoice.buyer_company || "",
    inv_buyerTaxCode: invoice.buyer_tax_code || "",
    inv_buyerAddressLine: invoice.buyer_address || "",
    inv_buyerEmail: invoice.buyer_email || "",
    inv_paymentMethodName: invoice.payment_method || "Tiền mặt",
    inv_discountAmount: 0,
    inv_TotalAmountWithoutVat: subtotal,
    inv_vatAmount: vatAmount,
    inv_TotalAmount: totalAmount,
    key_api: keyApi,
    details: [{ data: detailRows }],
  };

  if (invoice.buyer_cccd?.trim()) {
    header.cccdan = invoice.buyer_cccd.trim();
    header.buyerIdentityCard = invoice.buyer_cccd.trim();
  }
  if (invoice.buyer_phone?.trim()) {
    header.buyerTel = invoice.buyer_phone.trim();
  }

  return {
    editmode: 1,
    data: [header],
  };
}

function extractInvoiceDataFromResponse(
  parsed: Record<string, unknown>,
): Record<string, unknown> | null {
  const data = parsed.data;
  if (!data) return null;
  if (Array.isArray(data)) {
    const first = data[0];
    return first && typeof first === "object"
      ? (first as Record<string, unknown>)
      : null;
  }
  if (typeof data === "object") {
    return data as Record<string, unknown>;
  }
  return null;
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: CORS_HEADERS });
  }

  if (req.method !== "POST") {
    return jsonResponse({ ok: false, error: "Chỉ hỗ trợ phương thức POST." }, 405);
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !serviceRoleKey) {
    return jsonResponse(
      { ok: false, error: "Thiếu cấu hình môi trường Supabase trên server." },
      500,
    );
  }

  const authHeader = req.headers.get("Authorization") ?? "";
  const jwt = authHeader.replace(/^Bearer\s+/i, "").trim();
  if (!jwt) {
    return jsonResponse(
      { ok: false, error: "Thiếu mã xác thực người dùng (Authorization)." },
      401,
    );
  }

  const adminClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  try {
    const {
      data: { user },
      error: authErr,
    } = await adminClient.auth.getUser(jwt);

    if (authErr || !user) {
      return jsonResponse(
        { ok: false, error: "Phiên đăng nhập không hợp lệ hoặc đã hết hạn." },
        401,
      );
    }

    const { data: profile, error: profErr } = await adminClient
      .from("profiles")
      .select("clinic_id, role")
      .eq("id", user.id)
      .maybeSingle();

    if (profErr || !profile?.clinic_id) {
      return jsonResponse(
        { ok: false, error: "Không xác định được phòng khám của tài khoản hiện tại." },
        403,
      );
    }

    const clinicId = profile.clinic_id as number;
    const isManager = profile.role === "Quản lý";

    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const action = typeof body.action === "string" ? body.action : "";

    const loadClinicSettings = async (): Promise<ClinicInvoiceSettingsRow> => {
      const { data, error } = await adminClient
        .from("clinic_invoice_settings")
        .select("*")
        .eq("clinic_id", clinicId)
        .maybeSingle();
      if (error || !data) {
        throw new Error(
          "Chưa có cấu hình Hóa đơn điện tử. Vui lòng vào Cài đặt phòng khám để thiết lập.",
        );
      }
      return data as unknown as ClinicInvoiceSettingsRow;
    };

    interface VaultEnvConfig {
      env: "sandbox" | "production";
      api_url: string;
      username: string;
      branch_code: string;
      issue_mode: string;
      invoice_type: string;
      invoice_series: string;
      has_password: boolean;
      has_credentials: boolean;
    }

    const loadEnvConfig = async (
      env: "sandbox" | "production" | null = null,
    ): Promise<VaultEnvConfig> => {
      const { data, error } = await adminClient.rpc("_srv_get_einvoice_env_config", {
        p_clinic_id: clinicId,
        p_env: env,
      });
      if (error) {
        throw new Error("Không thể đọc cấu hình API đã mã hóa trên server.");
      }
      const cfg = (data ?? {}) as Record<string, unknown>;
      return {
        env: cfg.env === "sandbox" ? "sandbox" : "production",
        api_url: typeof cfg.api_url === "string" ? cfg.api_url.trim() : "",
        username: typeof cfg.username === "string" ? cfg.username.trim() : "",
        branch_code:
          typeof cfg.branch_code === "string" && cfg.branch_code.trim()
            ? cfg.branch_code.trim()
            : "VP",
        issue_mode: cfg.issue_mode === "save_sign" ? "save_sign" : "save_draft",
        invoice_type: cfg.invoice_type === "2C" ? "2C" : "1C",
        invoice_series:
          typeof cfg.invoice_series === "string" ? cfg.invoice_series.trim().toUpperCase() : "",
        has_password: cfg.has_password === true,
        has_credentials: cfg.has_credentials === true,
      };
    };

    const loadEnvPassword = async (
      env: "sandbox" | "production" | null = null,
    ): Promise<string> => {
      const { data, error } = await adminClient.rpc("_srv_get_einvoice_env_password", {
        p_clinic_id: clinicId,
        p_env: env,
      });
      if (error) {
        throw new Error("Không thể đọc mật khẩu API đã lưu trên server.");
      }
      return typeof data === "string" ? data : "";
    };

    const toMaskedEnvSummary = (cfg: VaultEnvConfig) => ({
      apiUrlMasked: maskUrlHost(cfg.api_url),
      usernameMasked: maskSecret(cfg.username, 3, 2),
      branchCodeMasked: cfg.branch_code ? maskSecret(cfg.branch_code, 1, 0) : "",
      issueMode: cfg.issue_mode,
      invoiceType: cfg.invoice_type,
      invoiceSeriesMasked: maskSecret(cfg.invoice_series, 2, 1),
      hasPassword: cfg.has_password,
      hasCredentials: cfg.has_credentials,
    });

    const toUnlockedEnvPayload = (cfg: VaultEnvConfig) => ({
      apiUrl: cfg.api_url,
      username: cfg.username,
      branchCode: cfg.branch_code,
      issueMode: cfg.issue_mode,
      invoiceType: cfg.invoice_type,
      invoiceSeries: cfg.invoice_series,
      hasPassword: cfg.has_password,
      hasCredentials: cfg.has_credentials,
    });

    const verifyManagerPassword = async (managerPassword: string): Promise<boolean> => {
      const email = (user.email ?? "").trim();
      if (!email || !managerPassword) return false;
      const apiKey = Deno.env.get("SUPABASE_ANON_KEY") || serviceRoleKey;
      const res = await fetch(
        `${supabaseUrl}/auth/v1/token?grant_type=password`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            apikey: apiKey,
          },
          body: JSON.stringify({ email, password: managerPassword }),
        },
      );
      return res.ok;
    };

    const loadClinicInvoice = async (invoiceId: number): Promise<InvoiceRow> => {
      const { data, error } = await adminClient
        .from("invoices")
        .select("*, invoice_items(*)")
        .eq("id", invoiceId)
        .eq("clinic_id", clinicId)
        .maybeSingle();
      if (error || !data) {
        throw new Error("Không tìm thấy hóa đơn thuộc phòng khám hiện tại.");
      }
      return data as unknown as InvoiceRow;
    };

    // ---------------------------------------------------------
    // 0. GET / SAVE ENCRYPTED VAULT CONFIG (SEPARATE SANDBOX & PROD)
    // ---------------------------------------------------------
    if (action === "get_vault_config") {
      if (!isManager) {
        return jsonResponse(
          { ok: false, error: "Chỉ tài khoản Quản lý mới có quyền xem cấu hình HĐĐT." },
          403,
        );
      }
      const [sandboxCfg, prodCfg] = await Promise.all([
        loadEnvConfig("sandbox"),
        loadEnvConfig("production"),
      ]);
      const managerPassword =
        typeof body.managerPassword === "string" ? body.managerPassword : "";

      if (managerPassword) {
        const verified = await verifyManagerPassword(managerPassword);
        if (!verified) {
          return jsonResponse(
            { ok: false, error: "Mật khẩu đăng nhập Quản lý không chính xác." },
            403,
          );
        }
        return jsonResponse({
          ok: true,
          unlocked: true,
          sandbox: toUnlockedEnvPayload(sandboxCfg),
          production: toUnlockedEnvPayload(prodCfg),
        });
      }

      return jsonResponse({
        ok: true,
        unlocked: false,
        sandbox: toMaskedEnvSummary(sandboxCfg),
        production: toMaskedEnvSummary(prodCfg),
      });
    }

    if (action === "save_vault_config") {
      if (!isManager) {
        return jsonResponse(
          { ok: false, error: "Chỉ tài khoản Quản lý mới có quyền lưu cấu hình bảo mật HĐĐT." },
          403,
        );
      }
      const provider =
        typeof body.provider === "string" && body.provider.trim()
          ? body.provider.trim()
          : "minvoice";

      const saveOneEnv = async (
        envName: "sandbox" | "production",
        rawEnvObj: unknown,
      ) => {
        if (!rawEnvObj || typeof rawEnvObj !== "object") return;
        const envObj = rawEnvObj as Record<string, unknown>;
        const rawApiUrl = typeof envObj.apiUrl === "string" ? envObj.apiUrl.trim() : "";
        const normalizedApiUrl = rawApiUrl
          ? /^https?:\/\//i.test(rawApiUrl)
            ? rawApiUrl.replace(/\/+$/, "")
            : `https://${rawApiUrl.replace(/\/+$/, "")}`
          : "";
        if (normalizedApiUrl) {
          resolveBaseUrl(normalizedApiUrl, envName === "sandbox", null);
        }

        const username = typeof envObj.username === "string" ? envObj.username.trim() : "";
        const branchCode =
          typeof envObj.branchCode === "string" && envObj.branchCode.trim()
            ? envObj.branchCode.trim().toUpperCase()
            : "VP";
        const issueMode =
          envObj.issueMode === "save_sign" ? "save_sign" : "save_draft";
        const invoiceType = envObj.invoiceType === "2C" ? "2C" : "1C";
        const invoiceSeries =
          typeof envObj.invoiceSeries === "string"
            ? envObj.invoiceSeries.trim().toUpperCase()
            : "";
        const password = typeof envObj.password === "string" ? envObj.password.trim() : "";
        const clearPassword = envObj.clearPassword === true;

        const { error: envErr } = await adminClient.rpc("_srv_set_einvoice_env_config", {
          p_clinic_id: clinicId,
          p_env: envName,
          p_provider: provider,
          p_api_url: normalizedApiUrl,
          p_username: username,
          p_branch_code: branchCode,
          p_issue_mode: issueMode,
          p_invoice_type: invoiceType,
          p_invoice_series: invoiceSeries,
          p_password: password || null,
          p_clear_password: clearPassword,
          p_updated_by: user.id,
        });
        if (envErr) {
          throw new Error(
            envErr.message ||
              `Không thể mã hóa và lưu cấu hình môi trường ${envName === "sandbox" ? "Test" : "Thật"}.`,
          );
        }
      };

      await saveOneEnv("sandbox", body.sandbox);
      await saveOneEnv("production", body.production);

      const { error: syncErr } = await adminClient.rpc("_srv_sync_active_einvoice_flags", {
        p_clinic_id: clinicId,
      });
      if (syncErr) {
        throw new Error(syncErr.message || "Không thể đồng bộ trạng thái môi trường đang hoạt động.");
      }

      const [sandboxCfg, prodCfg] = await Promise.all([
        loadEnvConfig("sandbox"),
        loadEnvConfig("production"),
      ]);

      return jsonResponse({
        ok: true,
        sandbox: toMaskedEnvSummary(sandboxCfg),
        production: toMaskedEnvSummary(prodCfg),
        sandboxUnlocked: toUnlockedEnvPayload(sandboxCfg),
        productionUnlocked: toUnlockedEnvPayload(prodCfg),
        message:
          "Đã mã hóa riêng biệt cấu hình Môi trường Test và Môi trường Thật vào Supabase Vault.",
      });
    }

    if (action === "get_portal_url") {
      const settings = await loadClinicSettings();
      if (settings.provider_is_sandbox) {
        return jsonResponse({ ok: true, portalUrl: MINVOICE_SANDBOX_PORTAL_URL });
      }
      const cfg = await loadEnvConfig("production");
      const cleanTax = (settings.seller_tax_code ?? "").replace(/[^0-9-]/g, "");
      const portalUrl = cfg.api_url
        ? (/^https?:\/\//i.test(cfg.api_url) ? cfg.api_url : `https://${cfg.api_url}`)
        : cleanTax
          ? `https://${cleanTax}.minvoice.app`
          : "https://minvoice.vn";
      return jsonResponse({ ok: true, portalUrl });
    }

    // ---------------------------------------------------------
    // 1. SAVE CREDENTIALS (Legacy single-password endpoint, Manager only)
    // ---------------------------------------------------------
    if (action === "save_credentials") {
      if (!isManager) {
        return jsonResponse(
          { ok: false, error: "Chỉ tài khoản Quản lý mới có quyền lưu mật khẩu M-Invoice." },
          403,
        );
      }
      const settings = await loadClinicSettings();
      const targetEnv: "sandbox" | "production" =
        body.env === "sandbox"
          ? "sandbox"
          : body.env === "production"
            ? "production"
            : settings.provider_is_sandbox
              ? "sandbox"
              : "production";
      const curCfg = await loadEnvConfig(targetEnv);
      const password = typeof body.password === "string" ? body.password : "";
      const clear = body.clear === true;

      const { error } = await adminClient.rpc("_srv_set_einvoice_env_config", {
        p_clinic_id: clinicId,
        p_env: targetEnv,
        p_provider: "minvoice",
        p_api_url: curCfg.api_url,
        p_username: curCfg.username,
        p_branch_code: curCfg.branch_code,
        p_issue_mode: curCfg.issue_mode,
        p_invoice_type: curCfg.invoice_type,
        p_invoice_series: curCfg.invoice_series,
        p_password: clear ? null : password,
        p_clear_password: clear,
        p_updated_by: user.id,
      });
      if (error) {
        throw new Error(error.message || "Không thể lưu mật khẩu API.");
      }

      return jsonResponse({
        ok: true,
        hasPassword: !clear && password.trim().length > 0,
        message: clear
          ? "Đã xóa mật khẩu API M-Invoice đã lưu."
          : "Đã lưu mật khẩu API M-Invoice bảo mật trên máy chủ.",
      });
    }

    // ---------------------------------------------------------
    // 2. TEST CONNECTION & LOAD SERIES (Manager only, per-env)
    // ---------------------------------------------------------
    if (action === "test_connection") {
      if (!isManager) {
        return jsonResponse(
          { ok: false, error: "Chỉ tài khoản Quản lý mới có quyền kiểm tra kết nối M-Invoice." },
          403,
        );
      }

      const settings = await loadClinicSettings();
      const isSandbox =
        typeof body.isSandbox === "boolean"
          ? body.isSandbox
          : settings.provider_is_sandbox;
      const targetEnv: "sandbox" | "production" = isSandbox ? "sandbox" : "production";
      const savedCfg = await loadEnvConfig(targetEnv);

      const customApiUrl =
        typeof body.apiUrl === "string" && body.apiUrl.trim()
          ? body.apiUrl.trim()
          : savedCfg.api_url;
      const taxCode =
        typeof body.taxCode === "string" && body.taxCode.trim()
          ? body.taxCode.trim()
          : settings.seller_tax_code;
      const username =
        typeof body.username === "string" && body.username.trim()
          ? body.username.trim()
          : savedCfg.username;
      const branchCode =
        typeof body.branchCode === "string" && body.branchCode.trim()
          ? body.branchCode.trim()
          : savedCfg.branch_code || "VP";

      let password = typeof body.password === "string" ? body.password : "";
      if (!password) {
        password = await loadEnvPassword(targetEnv);
      }

      if (!username || !password) {
        return jsonResponse(
          {
            ok: false,
            error: `Vui lòng nhập đầy đủ Tên đăng nhập và Mật khẩu API M-Invoice (${isSandbox ? "Môi trường Test" : "Môi trường Thật"}).`,
          },
          400,
        );
      }

      const baseUrl = resolveBaseUrl(customApiUrl, isSandbox, taxCode);
      const token = await loginMinvoice(baseUrl, username, password, branchCode);
      const series = await fetchMinvoiceSeries(baseUrl, token);

      await adminClient
        .from("clinic_invoice_settings")
        .update({ provider_last_tested_at: new Date().toISOString() })
        .eq("clinic_id", clinicId);

      return jsonResponse({
        ok: true,
        baseUrl,
        isSandbox,
        series: series.map((s) => ({
          id: s.id ?? null,
          khhdon: s.khhdon ?? s.value ?? "",
          value: s.value ?? s.khhdon ?? "",
          invoiceForm: s.invoiceForm ?? "",
          invoiceTypeName: s.invoiceTypeName ?? "",
        })),
        message: `Kết nối M-Invoice ${isSandbox ? "Test (Sandbox)" : "Thật (Production)"} thành công (${maskUrlHost(baseUrl)}) — tìm thấy ${series.length} ký hiệu hóa đơn.`,
      });
    }

    // ---------------------------------------------------------
    // Shared M-Invoice context loader for invoice operations (uses active env)
    // ---------------------------------------------------------
    const getMinvoiceSession = async () => {
      const settings = await loadClinicSettings();
      if (settings.provider !== "minvoice") {
        throw new Error(
          "Phòng khám hiện chưa chọn nhà cung cấp M-Invoice 2.0 trong Cấu hình HĐĐT.",
        );
      }
      const activeEnv: "sandbox" | "production" = settings.provider_is_sandbox
        ? "sandbox"
        : "production";
      const savedCfg = await loadEnvConfig(activeEnv);
      const username = savedCfg.username;
      const password = await loadEnvPassword(activeEnv);
      if (!username || !password) {
        throw new Error(
          `Chưa cấu hình đầy đủ tài khoản & mật khẩu API M-Invoice cho ${settings.provider_is_sandbox ? "Môi trường Test (Sandbox)" : "Môi trường Thật (Production)"} trong Cấu hình HĐĐT.`,
        );
      }
      const branchCode = savedCfg.branch_code || "VP";
      const baseUrl = resolveBaseUrl(
        savedCfg.api_url,
        settings.provider_is_sandbox,
        settings.seller_tax_code,
      );
      const taxCode = settings.provider_is_sandbox
        ? MINVOICE_SANDBOX_TAX_CODE
        : (settings.seller_tax_code ?? "").trim();
      const token = await loginMinvoice(baseUrl, username, password, branchCode);
      return { settings, baseUrl, token, branchCode, taxCode };
    };

    const applyMinvoiceInfoToDb = async (
      invoice: InvoiceRow,
      invData: Record<string, unknown>,
      forceUpdateTimestamp: boolean,
    ) => {
      const externalId =
        pickTrimmedString(
          invData.hoadon68_id,
          invData.inv_invoiceAuth_id,
          invData.id,
        ) ?? invoice.external_invoice_id;
      const officialSeries =
        pickTrimmedString(invData.inv_invoiceSeries, invData.khieu) ??
        invoice.invoice_series;
      const officialNo =
        padInvoiceNumber(invData.shdon ?? invData.inv_invoiceNumber) ??
        invoice.invoice_number;
      const nextInvoiceType = officialSeries.startsWith("1")
        ? "1C"
        : officialSeries.startsWith("2")
          ? "2C"
          : invoice.invoice_type;
      const lookupCode =
        pickTrimmedString(invData.sobaomat) ?? invoice.lookup_code;
      const cqtCode = pickTrimmedString(invData.macqt) ?? invoice.cqt_code;
      const rawTrangThai =
        typeof invData.trang_thai === "number"
          ? invData.trang_thai
          : invoice.external_status_code;
      const trangThaiHd =
        typeof invData.trang_thai_hd === "number" ? invData.trang_thai_hd : 0;
      const noteError = pickTrimmedString(invData.note_error);

      let nextStatus = invoice.status;
      if (trangThaiHd === 1) {
        nextStatus = "Đã hủy";
      } else if (typeof rawTrangThai === "number" && rawTrangThai >= 2) {
        nextStatus = "Đã phát hành";
      } else if (typeof rawTrangThai === "number" && rawTrangThai <= 1) {
        nextStatus = "Chờ xuất";
      }

      const syncStatus = mapMinvoiceSyncStatus(
        rawTrangThai,
        trangThaiHd,
        typeof invData.tthai === "string" ? invData.tthai : null,
      );

      // Sync editable buyer, payment, date, notes, totals, and line items from M-Invoice
      const nextBuyerName =
        pickTrimmedString(
          invData.inv_buyerDisplayName,
          invData.tnmua,
          invData.inv_buyerLegalName,
          invData.ten,
        ) ?? invoice.buyer_name;
      const nextBuyerCompany = pickTrimmedString(
        invData.inv_buyerLegalName,
        invData.ten,
      );
      const nextBuyerTaxCode = pickTrimmedString(
        invData.inv_buyerTaxCode,
        invData.mst,
      );
      const nextBuyerAddress = pickTrimmedString(
        invData.inv_buyerAddressLine,
        invData.dchi,
      );
      const nextBuyerEmail = pickTrimmedString(
        invData.inv_buyerEmail,
        invData.email,
      );
      const nextBuyerPhone = pickTrimmedString(
        invData.buyerTel,
        invData.sdtnmua,
      );
      const nextBuyerCccd = pickTrimmedString(
        invData.buyerIdentityCard,
        invData.cccdan,
        invData.cccd,
      );
      const nextPaymentMethod = normalizeMinvoicePaymentMethod(
        invData.inv_paymentMethodName,
        invoice.payment_method,
      );
      const remoteNotes = pickTrimmedString(invData.ghi_chu);
      const nextNotes = remoteNotes ?? invoice.notes;

      const remoteIssuedYmd = extractDateYmdFromMinvoice(
        invData.inv_invoiceIssuedDate,
      );
      const localIssuedYmd = formatVietnamDateYmd(invoice.issued_at);
      const nextIssuedAt =
        remoteIssuedYmd && remoteIssuedYmd !== localIssuedYmd
          ? `${remoteIssuedYmd}T00:00:00+07:00`
          : invoice.issued_at;

      const isVatInvoice =
        nextInvoiceType === "1C" || officialSeries.startsWith("1");
      const parsedItems = parseMinvoiceDetailItems(invData, isVatInvoice);
      const itemsChanged =
        parsedItems.length > 0 &&
        !areInvoiceItemsEqual(invoice.invoice_items ?? [], parsedItems);

      const subtotalRaw = toFiniteNumber(
        invData.inv_TotalAmountWithoutVat ?? invData.tgtcthue,
      );
      const vatRaw = toFiniteNumber(invData.inv_vatAmount ?? invData.tgtthue);
      const totalRaw = toFiniteNumber(
        invData.inv_TotalAmount ?? invData.tgtttbso,
      );

      const nextSubtotal =
        subtotalRaw !== null
          ? Math.max(0, subtotalRaw)
          : itemsChanged
            ? parsedItems.reduce((s, x) => s + x.amount_before_tax, 0)
            : Number(invoice.subtotal);
      const nextVatAmount =
        vatRaw !== null
          ? Math.max(0, vatRaw)
          : itemsChanged
            ? parsedItems.reduce((s, x) => s + x.vat_amount, 0)
            : Number(invoice.vat_amount);
      const nextTotalAmount =
        totalRaw !== null
          ? Math.max(0, totalRaw)
          : itemsChanged
            ? parsedItems.reduce((s, x) => s + x.line_total, 0)
            : Number(invoice.total_amount);

      const statusChanged =
        nextStatus !== invoice.status ||
        officialNo !== invoice.invoice_number ||
        lookupCode !== invoice.lookup_code ||
        cqtCode !== invoice.cqt_code ||
        syncStatus !== invoice.provider_sync_status ||
        rawTrangThai !== invoice.external_status_code ||
        noteError !== (invoice.external_last_error ?? null) ||
        externalId !== invoice.external_invoice_id;

      const headerContentChanged =
        officialSeries !== invoice.invoice_series ||
        nextInvoiceType !== invoice.invoice_type ||
        nextIssuedAt !== invoice.issued_at ||
        nextBuyerName !== invoice.buyer_name ||
        (nextBuyerCompany ?? null) !== (invoice.buyer_company ?? null) ||
        (nextBuyerTaxCode ?? null) !== (invoice.buyer_tax_code ?? null) ||
        (nextBuyerAddress ?? null) !== (invoice.buyer_address ?? null) ||
        (nextBuyerEmail ?? null) !== (invoice.buyer_email ?? null) ||
        (nextBuyerPhone ?? null) !== (invoice.buyer_phone ?? null) ||
        (nextBuyerCccd ?? null) !== (invoice.buyer_cccd ?? null) ||
        nextPaymentMethod !== invoice.payment_method ||
        (nextNotes ?? null) !== (invoice.notes ?? null) ||
        Number(nextSubtotal) !== Number(invoice.subtotal) ||
        Number(nextVatAmount) !== Number(invoice.vat_amount) ||
        Number(nextTotalAmount) !== Number(invoice.total_amount);

      const contentChanged = headerContentChanged || itemsChanged;
      const hasAnyChange = statusChanged || contentChanged;

      let updatedInvoice: Record<string, unknown> | null = null;

      if (hasAnyChange || forceUpdateTimestamp) {
        const { data: updData, error: updErr } = await adminClient
          .from("invoices")
          .update({
            invoice_type: nextInvoiceType,
            invoice_series: officialSeries,
            invoice_number: officialNo,
            issued_at: nextIssuedAt,
            lookup_code: lookupCode,
            cqt_code: cqtCode,
            status: nextStatus,
            buyer_name: nextBuyerName,
            buyer_company: nextBuyerCompany,
            buyer_tax_code: nextBuyerTaxCode,
            buyer_address: nextBuyerAddress,
            buyer_email: nextBuyerEmail,
            buyer_phone: nextBuyerPhone,
            buyer_cccd: nextBuyerCccd,
            payment_method: nextPaymentMethod,
            notes: nextNotes,
            subtotal: nextSubtotal,
            vat_amount: nextVatAmount,
            total_amount: nextTotalAmount,
            provider_sync_status: syncStatus,
            external_invoice_id: externalId,
            external_status_code: rawTrangThai,
            external_synced_at: new Date().toISOString(),
            external_last_error: noteError,
          })
          .eq("id", invoice.id)
          .eq("clinic_id", clinicId)
          .select("*")
          .single();

        if (updErr) {
          throw new Error(
            `Không thể cập nhật hóa đơn #${invoice.id} từ M-Invoice: ${updErr.message}`,
          );
        }
        updatedInvoice = updData as Record<string, unknown>;

        if (itemsChanged) {
          const { error: delErr } = await adminClient
            .from("invoice_items")
            .delete()
            .eq("invoice_id", invoice.id)
            .eq("clinic_id", clinicId);
          if (delErr) {
            throw new Error(
              `Không thể làm mới chi tiết dòng hóa đơn #${invoice.id}: ${delErr.message}`,
            );
          }

          const itemOwnerId = invoice.user_id || user.id;
          const { error: insErr } = await adminClient
            .from("invoice_items")
            .insert(
              parsedItems.map((item) => ({
                clinic_id: invoice.clinic_id,
                user_id: itemOwnerId,
                invoice_id: invoice.id,
                line_no: item.line_no,
                item_code: item.item_code,
                item_name: item.item_name,
                unit: item.unit,
                quantity: item.quantity,
                unit_price: item.unit_price,
                vat_rate: item.vat_rate,
                amount_before_tax: item.amount_before_tax,
                vat_amount: item.vat_amount,
                line_total: item.line_total,
              })),
            );
          if (insErr) {
            throw new Error(
              `Không thể lưu chi tiết dòng hóa đơn đồng bộ từ M-Invoice: ${insErr.message}`,
            );
          }
        }

        if (forceUpdateTimestamp) {
          const { data: fullUpdated } = await adminClient
            .from("invoices")
            .select("*, invoice_items(*)")
            .eq("id", invoice.id)
            .eq("clinic_id", clinicId)
            .single();
          if (fullUpdated) {
            updatedInvoice = fullUpdated as Record<string, unknown>;
          }
        }
      }

      return {
        updatedInvoice,
        hasAnyChange,
        statusChanged,
        contentChanged,
        itemsChanged,
        syncStatus,
        cqtCode,
        newlyIssued:
          invoice.status !== "Đã phát hành" && nextStatus === "Đã phát hành",
        newlyCqt: !invoice.cqt_code && Boolean(cqtCode),
      };
    };

    // ---------------------------------------------------------
    // 2B. BATCH AUTO-SYNC PENDING M-INVOICE INVOICES
    // ---------------------------------------------------------
    if (action === "sync_pending_batch") {
      const includeAllRecent = body.includeAllRecent === true;
      const { data: rawRows, error: listErr } = await adminClient
        .from("invoices")
        .select("*, invoice_items(*)")
        .eq("clinic_id", clinicId)
        .eq("provider", "minvoice")
        .not("external_invoice_id", "is", null)
        .order("id", { ascending: false })
        .limit(40);

      if (listErr) {
        throw new Error(listErr.message || "Không thể tải danh sách hóa đơn chờ đồng bộ.");
      }

      const typedRows = (rawRows ?? []) as unknown as InvoiceRow[];
      const candidates = (
        includeAllRecent
          ? typedRows
          : typedRows.filter((row) => {
              if (row.status === "Đã hủy") return false;
              if (row.status === "Chờ xuất") return true;
              if (!row.cqt_code) return true;
              if (
                row.external_status_code !== null &&
                row.external_status_code !== 4
              ) {
                return true;
              }
              return false;
            })
      ).slice(0, 25);

      if (candidates.length === 0) {
        return jsonResponse({
          ok: true,
          checkedCount: 0,
          updatedCount: 0,
          newlyIssuedCount: 0,
          newlyCqtCount: 0,
          contentUpdatedCount: 0,
          message: "Tất cả hóa đơn M-Invoice đều đã đồng bộ đầy đủ.",
        });
      }

      const { baseUrl, token } = await getMinvoiceSession();
      let checkedCount = 0;
      let updatedCount = 0;
      let newlyIssuedCount = 0;
      let newlyCqtCount = 0;
      let contentUpdatedCount = 0;

      const syncOne = async (row: InvoiceRow) => {
        try {
          const query = row.external_invoice_id
            ? `id=${encodeURIComponent(row.external_invoice_id)}`
            : `keyApi=${encodeURIComponent(row.external_key_api!)}`;
          const res = await fetch(
            `${baseUrl}/api/InvoiceApi78/GetInfoInvoice?${query}`,
            {
              method: "GET",
              headers: { Authorization: `Bear ${token}` },
            },
          );
          const parsed = (await res.json().catch(() => ({}))) as Record<
            string,
            unknown
          >;
          const code = String(parsed.code ?? "");
          if (!res.ok || (code && code !== "00") || parsed.ok === false) {
            return;
          }

          checkedCount += 1;
          const invData = extractInvoiceDataFromResponse(parsed) ?? {};
          const syncRes = await applyMinvoiceInfoToDb(row, invData, false);
          if (syncRes.hasAnyChange) {
            updatedCount += 1;
            if (syncRes.newlyIssued) newlyIssuedCount += 1;
            if (syncRes.newlyCqt) newlyCqtCount += 1;
            if (syncRes.contentChanged) contentUpdatedCount += 1;
          }
        } catch {
          // Skip individual invoice error so batch continues
        }
      };

      // Process in chunks of 5 to avoid overwhelming M-Invoice API
      for (let i = 0; i < candidates.length; i += 5) {
        await Promise.all(candidates.slice(i, i + 5).map(syncOne));
      }

      const msg =
        newlyIssuedCount > 0
          ? `Đã đồng bộ ${checkedCount} hóa đơn — ${newlyIssuedCount} hóa đơn đã ký số & phát hành${contentUpdatedCount > 0 ? ` (${contentUpdatedCount} hóa đơn cập nhật nội dung)` : ""}!`
          : contentUpdatedCount > 0
            ? `Đã đồng bộ ${checkedCount} hóa đơn — cập nhật nội dung & chi tiết cho ${contentUpdatedCount} hóa đơn từ M-Invoice.`
            : newlyCqtCount > 0
              ? `Đã đồng bộ ${checkedCount} hóa đơn — cập nhật mã CQT cho ${newlyCqtCount} hóa đơn.`
              : updatedCount > 0
                ? `Đã cập nhật trạng thái cho ${updatedCount}/${checkedCount} hóa đơn từ M-Invoice.`
                : `Đã kiểm tra ${checkedCount} hóa đơn — chưa có thay đổi mới từ M-Invoice.`;

      return jsonResponse({
        ok: true,
        checkedCount,
        updatedCount,
        newlyIssuedCount,
        newlyCqtCount,
        contentUpdatedCount,
        message: msg,
      });
    }

    const invoiceId = Number(body.invoiceId);
    if (!Number.isFinite(invoiceId) || invoiceId <= 0) {
      return jsonResponse(
        { ok: false, error: "Thiếu mã hóa đơn (invoiceId) hợp lệ." },
        400,
      );
    }

    // ---------------------------------------------------------
    // 3. PUBLISH INVOICE (/SaveSign or /Save)
    // ---------------------------------------------------------
    if (action === "publish_invoice") {
      const invoice = await loadClinicInvoice(invoiceId);
      if (invoice.status === "Đã hủy") {
        return jsonResponse(
          { ok: false, error: "Hóa đơn đã hủy không thể phát hành lên M-Invoice." },
          400,
        );
      }
      if (invoice.external_invoice_id && invoice.status === "Đã phát hành") {
        return jsonResponse(
          {
            ok: false,
            error: "Hóa đơn này đã được phát hành trên M-Invoice. Hãy dùng nút Đồng bộ CQT.",
          },
          400,
        );
      }
      if (!invoice.invoice_items || invoice.invoice_items.length === 0) {
        return jsonResponse(
          {
            ok: false,
            error: "Hóa đơn chưa có dòng dịch vụ / hàng hóa nào để gửi M-Invoice.",
          },
          400,
        );
      }

      const { settings, baseUrl, token, taxCode } = await getMinvoiceSession();
      const requestedMode =
        body.mode === "save_draft" || body.mode === "save_sign"
          ? body.mode
          : settings.provider_issue_mode === "save_draft"
            ? "save_draft"
            : "save_sign";

      const series = (
        settings.invoice_series ||
        invoice.invoice_series ||
        "1C26MMQ"
      )
        .trim()
        .toUpperCase();
      const keyApi =
        invoice.external_key_api || `MQCARE-${clinicId}-${invoice.id}`;

      const payload = buildMinvoiceInvoicePayload(invoice, series, keyApi);
      const endpoint =
        requestedMode === "save_sign"
          ? `${baseUrl}/api/InvoiceApi78/SaveSign`
          : `${baseUrl}/api/InvoiceApi78/Save`;

      const headers: Record<string, string> = {
        "Content-Type": "application/json",
        Authorization: `Bear ${token}`,
      };
      if (requestedMode === "save_sign" && taxCode) {
        headers.TaxCode = taxCode;
      }

      const res = await fetch(endpoint, {
        method: "POST",
        headers,
        body: JSON.stringify(payload),
      });

      const rawText = await res.text();
      let parsed: Record<string, unknown> = {};
      try {
        parsed = rawText ? JSON.parse(rawText) : {};
      } catch {
        const msg = `M-Invoice phản hồi không hợp lệ (HTTP ${res.status}): ${rawText.slice(0, 200)}`;
        await adminClient
          .from("invoices")
          .update({ external_last_error: msg })
          .eq("id", invoice.id)
          .eq("clinic_id", clinicId);
        return jsonResponse({ ok: false, error: msg }, 502);
      }

      const code = String(parsed.code ?? "");
      if (!res.ok || (code && code !== "00") || parsed.ok === false) {
        const errMsg =
          (typeof parsed.message === "string" && parsed.message) ||
          (typeof parsed.error === "string" && parsed.error) ||
          `M-Invoice từ chối yêu cầu (code: ${code || res.status}).`;
        await adminClient
          .from("invoices")
          .update({ external_last_error: errMsg })
          .eq("id", invoice.id)
          .eq("clinic_id", clinicId);
        return jsonResponse({ ok: false, error: errMsg }, 400);
      }

      const invData = extractInvoiceDataFromResponse(parsed) ?? {};
      const externalId =
        (typeof invData.hoadon68_id === "string" && invData.hoadon68_id) ||
        (typeof invData.inv_invoiceAuth_id === "string" &&
          invData.inv_invoiceAuth_id) ||
        (typeof invData.id === "string" && invData.id) ||
        null;
      const officialNo =
        padInvoiceNumber(invData.shdon ?? invData.inv_invoiceNumber) ??
        invoice.invoice_number;
      const officialSeries =
        (typeof invData.khieu === "string" && invData.khieu) ||
        (typeof invData.inv_invoiceSeries === "string" &&
          invData.inv_invoiceSeries) ||
        series;
      const lookupCode =
        (typeof invData.sobaomat === "string" && invData.sobaomat.trim()) ||
        invoice.lookup_code;
      const cqtCode =
        (typeof invData.macqt === "string" && invData.macqt.trim()) ||
        invoice.cqt_code;
      const trangThai =
        typeof invData.trang_thai === "number"
          ? invData.trang_thai
          : requestedMode === "save_sign"
            ? 3
            : 1;
      const trangThaiHd =
        typeof invData.trang_thai_hd === "number" ? invData.trang_thai_hd : 0;
      const tthaiText =
        typeof invData.tthai === "string" ? invData.tthai : null;

      const nextStatus =
        requestedMode === "save_sign" || trangThai >= 2
          ? "Đã phát hành"
          : "Chờ xuất";
      const syncStatus = mapMinvoiceSyncStatus(
        trangThai,
        trangThaiHd,
        tthaiText,
      );

      const { data: updated, error: updErr } = await adminClient
        .from("invoices")
        .update({
          invoice_number: officialNo,
          invoice_series: officialSeries,
          lookup_code: lookupCode,
          cqt_code: cqtCode,
          status: nextStatus,
          issued_at: new Date().toISOString(),
          provider: "minvoice",
          provider_sync_status: syncStatus,
          external_invoice_id: externalId,
          external_key_api: keyApi,
          external_status_code: trangThai,
          external_synced_at: new Date().toISOString(),
          external_last_error: null,
        })
        .eq("id", invoice.id)
        .eq("clinic_id", clinicId)
        .select("*")
        .single();

      if (updErr) {
        throw new Error(
          `Đã gửi lên M-Invoice (ID: ${externalId}) nhưng không cập nhật được DB: ${updErr.message}`,
        );
      }

      return jsonResponse({
        ok: true,
        mode: requestedMode,
        invoice: updated,
        message:
          requestedMode === "save_sign"
            ? `Đã phát hành & gửi CQT qua M-Invoice thành công (Số HĐ: ${officialNo}, Ký hiệu: ${officialSeries}).`
            : `Đã đẩy hóa đơn lên M-Invoice ở trạng thái Chờ ký (Số HĐ: ${officialNo}).`,
      });
    }

    // ---------------------------------------------------------
    // 4. SIGN EXISTING DRAFT (/Sign)
    // ---------------------------------------------------------
    if (action === "sign_invoice") {
      const invoice = await loadClinicInvoice(invoiceId);
      if (!invoice.external_invoice_id) {
        return jsonResponse(
          {
            ok: false,
            error: "Hóa đơn chưa có ID trên M-Invoice. Hãy bấm Phát hành trước.",
          },
          400,
        );
      }

      const { baseUrl, token, taxCode } = await getMinvoiceSession();
      const headers: Record<string, string> = {
        "Content-Type": "application/json",
        Authorization: `Bear ${token}`,
      };
      if (taxCode) headers.TaxCode = taxCode;

      const res = await fetch(`${baseUrl}/api/InvoiceApi78/Sign`, {
        method: "POST",
        headers,
        body: JSON.stringify({ hoadon68_id: invoice.external_invoice_id }),
      });

      const rawText = await res.text();
      let parsed: Record<string, unknown> = {};
      try {
        parsed = rawText ? JSON.parse(rawText) : {};
      } catch {
        throw new Error(`M-Invoice /Sign phản hồi không hợp lệ (HTTP ${res.status}).`);
      }

      const code = String(parsed.code ?? "");
      if (!res.ok || (code && code !== "00") || parsed.ok === false) {
        const errMsg =
          (typeof parsed.message === "string" && parsed.message) ||
          `Ký số hóa đơn trên M-Invoice thất bại (code: ${code || res.status}).`;
        await adminClient
          .from("invoices")
          .update({ external_last_error: errMsg })
          .eq("id", invoice.id)
          .eq("clinic_id", clinicId);
        return jsonResponse({ ok: false, error: errMsg }, 400);
      }

      // Immediately refresh latest CQT status
      const infoRes = await fetch(
        `${baseUrl}/api/InvoiceApi78/GetInfoInvoice?id=${encodeURIComponent(invoice.external_invoice_id)}`,
        {
          method: "GET",
          headers: { Authorization: `Bear ${token}` },
        },
      );
      const infoJson = (await infoRes.json().catch(() => ({}))) as Record<
        string,
        unknown
      >;
      const invData = extractInvoiceDataFromResponse(infoJson) ?? {};
      const trangThai =
        typeof invData.trang_thai === "number" ? invData.trang_thai : 3;
      const cqtCode =
        (typeof invData.macqt === "string" && invData.macqt.trim()) ||
        invoice.cqt_code;
      const lookupCode =
        (typeof invData.sobaomat === "string" && invData.sobaomat.trim()) ||
        invoice.lookup_code;
      const officialNo =
        padInvoiceNumber(invData.shdon ?? invData.inv_invoiceNumber) ??
        invoice.invoice_number;

      const { data: updated } = await adminClient
        .from("invoices")
        .update({
          invoice_number: officialNo,
          lookup_code: lookupCode,
          cqt_code: cqtCode,
          status: "Đã phát hành",
          provider_sync_status: mapMinvoiceSyncStatus(trangThai, 0),
          external_status_code: trangThai,
          external_synced_at: new Date().toISOString(),
          external_last_error: null,
        })
        .eq("id", invoice.id)
        .eq("clinic_id", clinicId)
        .select("*")
        .single();

      return jsonResponse({
        ok: true,
        invoice: updated,
        message: `Đã ký số & gửi CQT hóa đơn số ${officialNo} thành công!`,
      });
    }

    // ---------------------------------------------------------
    // 5. SYNC STATUS (/GetInfoInvoice)
    // ---------------------------------------------------------
    if (action === "sync_invoice") {
      const invoice = await loadClinicInvoice(invoiceId);
      if (!invoice.external_invoice_id && !invoice.external_key_api) {
        return jsonResponse(
          {
            ok: false,
            error: "Hóa đơn này chưa được đẩy lên M-Invoice.",
          },
          400,
        );
      }

      const { baseUrl, token } = await getMinvoiceSession();
      const query = invoice.external_invoice_id
        ? `id=${encodeURIComponent(invoice.external_invoice_id)}`
        : `keyApi=${encodeURIComponent(invoice.external_key_api!)}`;

      const res = await fetch(
        `${baseUrl}/api/InvoiceApi78/GetInfoInvoice?${query}`,
        {
          method: "GET",
          headers: { Authorization: `Bear ${token}` },
        },
      );
      const parsed = (await res.json().catch(() => ({}))) as Record<
        string,
        unknown
      >;
      const code = String(parsed.code ?? "");
      if (!res.ok || (code && code !== "00") || parsed.ok === false) {
        const errMsg =
          (typeof parsed.message === "string" && parsed.message) ||
          `Không thể tra cứu trạng thái hóa đơn trên M-Invoice (HTTP ${res.status}).`;
        return jsonResponse({ ok: false, error: errMsg }, 400);
      }

      const invData = extractInvoiceDataFromResponse(parsed) ?? {};
      const syncRes = await applyMinvoiceInfoToDb(invoice, invData, true);

      const detailParts: string[] = [syncRes.syncStatus];
      if (syncRes.contentChanged) {
        detailParts.push("đã cập nhật nội dung & chi tiết hóa đơn");
      }
      if (syncRes.cqtCode) {
        detailParts.push(`Mã CQT: ${syncRes.cqtCode}`);
      }

      return jsonResponse({
        ok: true,
        invoice: syncRes.updatedInvoice,
        contentUpdated: syncRes.contentChanged,
        itemsUpdated: syncRes.itemsChanged,
        message: `Đã đồng bộ từ M-Invoice: ${detailParts.join(" • ")}.`,
      });
    }

    // ---------------------------------------------------------
    // 6. GET OFFICIAL PDF (/PrintInvoice)
    // ---------------------------------------------------------
    if (action === "get_pdf") {
      const invoice = await loadClinicInvoice(invoiceId);
      if (!invoice.external_invoice_id && !invoice.external_key_api) {
        return jsonResponse(
          { ok: false, error: "Hóa đơn này chưa được đồng bộ với M-Invoice." },
          400,
        );
      }

      const { baseUrl, token, branchCode } = await getMinvoiceSession();
      const query = invoice.external_invoice_id
        ? `id=${encodeURIComponent(invoice.external_invoice_id)}`
        : `keyApi=${encodeURIComponent(invoice.external_key_api!)}`;

      const res = await fetch(
        `${baseUrl}/api/InvoiceApi78/PrintInvoice?${query}`,
        {
          method: "GET",
          headers: {
            Authorization: `Bear ${token};${branchCode}`,
          },
        },
      );

      const contentType = (res.headers.get("content-type") ?? "").toLowerCase();
      if (contentType.includes("application/json")) {
        const errJson = (await res.json().catch(() => ({}))) as Record<
          string,
          unknown
        >;
        return jsonResponse(
          {
            ok: false,
            error:
              (typeof errJson.message === "string" && errJson.message) ||
              "M-Invoice không trả về file PDF cho hóa đơn này.",
          },
          400,
        );
      }

      if (!res.ok) {
        return jsonResponse(
          { ok: false, error: `Không thể tải PDF từ M-Invoice (HTTP ${res.status}).` },
          502,
        );
      }

      const bytes = new Uint8Array(await res.arrayBuffer());
      if (bytes.length === 0) {
        return jsonResponse(
          { ok: false, error: "File PDF từ M-Invoice bị rỗng." },
          502,
        );
      }

      return jsonResponse({
        ok: true,
        filename: `HDDT_MInvoice_${invoice.invoice_series}_${invoice.invoice_number}.pdf`,
        pdfBase64: uint8ToBase64(bytes),
      });
    }

    // ---------------------------------------------------------
    // 7. GET OFFICIAL XML (/ExportXml)
    // ---------------------------------------------------------
    if (action === "get_xml") {
      const invoice = await loadClinicInvoice(invoiceId);
      if (!invoice.external_invoice_id) {
        return jsonResponse(
          { ok: false, error: "Hóa đơn chưa có ID trên M-Invoice để tải XML gốc." },
          400,
        );
      }

      const { baseUrl, token } = await getMinvoiceSession();
      const res = await fetch(
        `${baseUrl}/api/InvoiceApi78/ExportXml?id=${encodeURIComponent(invoice.external_invoice_id)}`,
        {
          method: "GET",
          headers: { Authorization: `Bear ${token}` },
        },
      );

      const parsed = (await res.json().catch(() => ({}))) as Record<
        string,
        unknown
      >;
      const code = String(parsed.code ?? "");
      if (!res.ok || (code && code !== "00") || parsed.ok === false) {
        return jsonResponse(
          {
            ok: false,
            error:
              (typeof parsed.message === "string" && parsed.message) ||
              "Không thể xuất file XML từ M-Invoice (hóa đơn có thể chưa được ký số).",
          },
          400,
        );
      }

      let xmlBase64 = "";
      if (typeof parsed.data === "string") {
        xmlBase64 = parsed.data;
      } else if (parsed.data && typeof parsed.data === "object") {
        const firstVal = Object.values(parsed.data as Record<string, unknown>).find(
          (v) => typeof v === "string" && v.length > 0,
        );
        if (typeof firstVal === "string") xmlBase64 = firstVal;
      }

      if (!xmlBase64) {
        return jsonResponse(
          { ok: false, error: "M-Invoice không trả về nội dung XML." },
          502,
        );
      }

      return jsonResponse({
        ok: true,
        filename: `HDDT_MInvoice_${invoice.invoice_series}_${invoice.invoice_number}.xml`,
        xmlBase64,
      });
    }

    // ---------------------------------------------------------
    // 8. DELETE DRAFT ON M-INVOICE (Manager only, editmode: 3)
    // ---------------------------------------------------------
    if (action === "delete_draft") {
      if (!isManager) {
        return jsonResponse(
          { ok: false, error: "Chỉ tài khoản Quản lý mới có quyền xóa hóa đơn Chờ ký." },
          403,
        );
      }
      const invoice = await loadClinicInvoice(invoiceId);
      if (!invoice.external_invoice_id) {
        return jsonResponse({ ok: true, message: "Hóa đơn chưa tồn tại trên M-Invoice." });
      }

      const { baseUrl, token } = await getMinvoiceSession();
      const res = await fetch(`${baseUrl}/api/InvoiceApi78/Save`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bear ${token}`,
        },
        body: JSON.stringify({
          editmode: 3,
          data: [
            {
              inv_invoiceSeries: invoice.invoice_series,
              inv_invoiceAuth_Id: invoice.external_invoice_id,
            },
          ],
        }),
      });
      const parsed = (await res.json().catch(() => ({}))) as Record<
        string,
        unknown
      >;
      const code = String(parsed.code ?? "");
      if (!res.ok || (code && code !== "00") || parsed.ok === false) {
        return jsonResponse(
          {
            ok: false,
            error:
              (typeof parsed.message === "string" && parsed.message) ||
              "Không thể xóa hóa đơn Chờ ký trên M-Invoice.",
          },
          400,
        );
      }

      return jsonResponse({
        ok: true,
        message: "Đã xóa hóa đơn Chờ ký trên M-Invoice.",
      });
    }

    return jsonResponse(
      { ok: false, error: `Hành động không được hỗ trợ: ${action}` },
      400,
    );
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Lỗi xử lý kết nối M-Invoice.";
    return jsonResponse({ ok: false, error: message }, 500);
  }
});
