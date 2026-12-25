import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const CORS_HEADERS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-cron-secret",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...CORS_HEADERS,
      "Content-Type": "application/json; charset=utf-8",
    },
  });
}

function maskUrl(raw: string | null | undefined): string {
  const s = (raw ?? "").trim();
  if (!s) return "";
  try {
    const u = new URL(s);
    const segs = u.pathname.split("/").filter(Boolean);
    if (segs.length >= 3) {
      const id = segs[2];
      const maskedId =
        id.length > 10 ? `${id.slice(0, 6)}••••••${id.slice(-4)}` : "••••••";
      return `${u.origin}/${segs[0]}/${segs[1]}/${maskedId}/${segs.slice(3).join("/")}`;
    }
    return `${u.origin}/••••••`;
  } catch {
    return "••••••";
  }
}

function validateAppsScriptUrl(raw: string): string {
  const trimmed = raw.trim();
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error("URL Google Apps Script không đúng định dạng.");
  }
  if (parsed.protocol !== "https:") {
    throw new Error("URL Google Apps Script bắt buộc phải dùng HTTPS.");
  }
  if (parsed.hostname !== "script.google.com") {
    throw new Error(
      "URL Web App phải thuộc tên miền chính thức https://script.google.com/macros/s/.../exec",
    );
  }
  if (parsed.username || parsed.password || (parsed.port && parsed.port !== "443")) {
    throw new Error("URL Google Apps Script không hợp lệ.");
  }
  if (!/^\/macros\/s\/[A-Za-z0-9_-]+\/exec$/.test(parsed.pathname)) {
    throw new Error(
      "URL Web App phải có dạng https://script.google.com/macros/s/<ID>/exec",
    );
  }
  return `${parsed.origin}${parsed.pathname}`;
}

function extractFolderId(input: string): string {
  const trimmed = input.trim();
  if (!trimmed) return "";
  const match = trimmed.match(/\/folders\/([A-Za-z0-9_-]+)/);
  if (match?.[1]) return match[1];
  const idParam = trimmed.match(/[?&]id=([A-Za-z0-9_-]+)/);
  if (idParam?.[1]) return idParam[1];
  return trimmed.replace(/[^A-Za-z0-9_-]/g, "");
}

function formatVietnamTimestamp(iso: string): string {
  const dt = new Date(iso);
  const valid = Number.isNaN(dt.getTime()) ? new Date() : dt;
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Ho_Chi_Minh",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(valid);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "00";
  return `${get("year")}${get("month")}${get("day")}_${get("hour")}${get("minute")}`;
}

async function callAppsScript(
  webhookUrl: string,
  payload: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  const res = await fetch(webhookUrl, {
    method: "POST",
    redirect: "follow",
    headers: {
      "Content-Type": "application/json; charset=utf-8",
    },
    body: JSON.stringify(payload),
  });

  const text = await res.text();
  const trimmed = text.trim();

  if (trimmed.startsWith("<!DOCTYPE") || trimmed.startsWith("<html") || trimmed.startsWith("<HTML")) {
    throw new Error(
      "Google Apps Script trả về trang HTML thay vì JSON. Hãy kiểm tra khi Deploy Web App đã chọn 'Execute as: Me' và 'Who has access: Anyone' (Bất kỳ ai) chưa.",
    );
  }

  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(trimmed) as Record<string, unknown>;
  } catch {
    throw new Error(
      `Phản hồi từ Google Apps Script không hợp lệ (HTTP ${res.status}): ${trimmed.slice(0, 180)}`,
    );
  }

  if (!res.ok || parsed.ok !== true) {
    throw new Error(
      String(parsed.error || parsed.message || `Google Apps Script trả về lỗi HTTP ${res.status}`),
    );
  }

  return parsed;
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: CORS_HEADERS });
  }

  if (req.method !== "POST") {
    return jsonResponse({ error: "Method not allowed" }, 405);
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !serviceRoleKey) {
    return jsonResponse({ error: "Missing Supabase environment configuration" }, 500);
  }

  const adminClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return jsonResponse({ error: "Invalid JSON payload" }, 400);
  }

  const action = String(body.action ?? "").trim();
  const cronSecret = req.headers.get("x-cron-secret")?.trim() ?? "";

  let isCronCall = false;
  let actorId: string | null = null;
  let clinicId: number | null = null;

  if (cronSecret) {
    const { data: verified, error: cronErr } = await adminClient.rpc(
      "_srv_verify_backup_cron_secret",
      { p_secret: cronSecret },
    );
    if (cronErr || verified !== true) {
      return jsonResponse({ error: "Unauthorized cron request" }, 401);
    }
    if (action !== "upload_backup") {
      return jsonResponse({ error: "Action not allowed for cron" }, 403);
    }
    isCronCall = true;
    const rawClinicId = Number(body.clinic_id);
    if (!Number.isFinite(rawClinicId) || rawClinicId <= 0) {
      return jsonResponse({ error: "Invalid clinic_id" }, 400);
    }
    clinicId = rawClinicId;
  } else {
    const authHeader = req.headers.get("Authorization") ?? "";
    const token = authHeader.replace(/^Bearer\s+/i, "").trim();
    if (!token) {
      return jsonResponse({ error: "Bạn cần đăng nhập để thực hiện thao tác này." }, 401);
    }

    const { data: userData, error: userErr } = await adminClient.auth.getUser(token);
    if (userErr || !userData?.user) {
      return jsonResponse({ error: "Phiên đăng nhập không hợp lệ hoặc đã hết hạn." }, 401);
    }

    actorId = userData.user.id;
    const { data: profile, error: profErr } = await adminClient
      .from("profiles")
      .select("role, clinic_id")
      .eq("id", actorId)
      .maybeSingle();

    if (profErr || !profile) {
      return jsonResponse({ error: "Không tìm thấy hồ sơ người dùng." }, 403);
    }
    if (profile.role !== "Quản lý") {
      return jsonResponse(
        { error: "Chỉ tài khoản Quản lý mới có quyền cấu hình và đồng bộ sao lưu Google Drive." },
        403,
      );
    }
    if (!profile.clinic_id) {
      return jsonResponse({ error: "Tài khoản chưa được gắn với phòng khám." }, 400);
    }
    clinicId = Number(profile.clinic_id);
  }

  try {
    if (action === "get_config") {
      const { data: cfg, error: cfgErr } = await adminClient.rpc(
        "_srv_get_backup_gdrive_config",
        { p_clinic_id: clinicId },
      );
      if (cfgErr || !cfg) {
        throw new Error(cfgErr?.message || "Không thể đọc cấu hình Google Drive.");
      }

      const configObj = cfg as Record<string, unknown>;
      const rawWebhookUrl = (configObj.webhook_url as string | null) ?? null;

      return jsonResponse({
        ok: true,
        config: {
          clinic_id: configObj.clinic_id,
          enabled: Boolean(configObj.enabled),
          google_account: String(configObj.google_account ?? "phongkham.yhct.minhquan@gmail.com"),
          folder_name: String(configObj.folder_name ?? "Sao lưu DL"),
          folder_id: String(configObj.folder_id ?? "1Rd8VuGz2RDQxMQ3glzdVCWeVBZQc5rTK"),
          folder_url: String(
            configObj.folder_url ??
              "https://drive.google.com/drive/u/2/folders/1Rd8VuGz2RDQxMQ3glzdVCWeVBZQc5rTK",
          ),
          retention_days: Number(configObj.retention_days ?? 30),
          has_webhook_url: Boolean(rawWebhookUrl),
          webhook_url_masked: maskUrl(rawWebhookUrl),
          webhook_token: String(configObj.webhook_token ?? ""),
          last_test_at: configObj.last_test_at ?? null,
          last_test_status: configObj.last_test_status ?? null,
          last_test_message: configObj.last_test_message ?? null,
          updated_at: configObj.updated_at ?? null,
        },
      });
    }

    if (action === "save_config") {
      const enabled = Boolean(body.enabled);
      const googleAccount = String(body.google_account ?? "").trim();
      const folderName = String(body.folder_name ?? "").trim();
      const rawFolderUrl = String(body.folder_url ?? "").trim();
      const rawFolderId = String(body.folder_id ?? "").trim();
      const folderId = extractFolderId(rawFolderId || rawFolderUrl);
      const folderUrl =
        rawFolderUrl ||
        (folderId ? `https://drive.google.com/drive/folders/${folderId}` : "");
      const retentionDays = Number(body.retention_days ?? 30);
      const rotateToken = Boolean(body.rotate_token);

      const rawWebhookInput = String(body.webhook_url ?? "").trim();
      let validatedWebhookUrl: string | null = null;
      if (rawWebhookInput) {
        validatedWebhookUrl = validateAppsScriptUrl(rawWebhookInput);
      }

      if (!folderId) {
        return jsonResponse({ error: "Vui lòng nhập Folder ID hoặc đường dẫn thư mục Google Drive." }, 400);
      }

      const { data: saved, error: saveErr } = await adminClient.rpc(
        "_srv_save_backup_gdrive_config",
        {
          p_clinic_id: clinicId,
          p_enabled: enabled,
          p_google_account: googleAccount || "phongkham.yhct.minhquan@gmail.com",
          p_folder_name: folderName || "Sao lưu DL",
          p_folder_id: folderId,
          p_folder_url: folderUrl,
          p_webhook_url: validatedWebhookUrl,
          p_rotate_token: rotateToken,
          p_retention_days: Number.isFinite(retentionDays) ? retentionDays : 30,
          p_actor_id: actorId,
        },
      );
      if (saveErr || !saved) {
        throw new Error(saveErr?.message || "Không thể lưu cấu hình Google Drive.");
      }

      const configObj = saved as Record<string, unknown>;
      const storedUrl = (configObj.webhook_url as string | null) ?? null;

      return jsonResponse({
        ok: true,
        config: {
          clinic_id: configObj.clinic_id,
          enabled: Boolean(configObj.enabled),
          google_account: String(configObj.google_account ?? ""),
          folder_name: String(configObj.folder_name ?? ""),
          folder_id: String(configObj.folder_id ?? ""),
          folder_url: String(configObj.folder_url ?? ""),
          retention_days: Number(configObj.retention_days ?? 30),
          has_webhook_url: Boolean(storedUrl),
          webhook_url_masked: maskUrl(storedUrl),
          webhook_token: String(configObj.webhook_token ?? ""),
          last_test_at: configObj.last_test_at ?? null,
          last_test_status: configObj.last_test_status ?? null,
          last_test_message: configObj.last_test_message ?? null,
          updated_at: configObj.updated_at ?? null,
        },
      });
    }

    if (action === "test_connection") {
      const { data: cfg, error: cfgErr } = await adminClient.rpc(
        "_srv_get_backup_gdrive_config",
        { p_clinic_id: clinicId },
      );
      if (cfgErr || !cfg) {
        throw new Error(cfgErr?.message || "Không thể đọc cấu hình Google Drive.");
      }
      const configObj = cfg as Record<string, unknown>;
      const webhookUrl = String(configObj.webhook_url ?? "").trim();
      const webhookToken = String(configObj.webhook_token ?? "").trim();
      const folderId = String(configObj.folder_id ?? "").trim();

      if (!webhookUrl) {
        return jsonResponse(
          { error: "Chưa nhập URL Google Apps Script Web App. Vui lòng dán URL và bấm Lưu trước." },
          400,
        );
      }

      try {
        const result = await callAppsScript(webhookUrl, {
          action: "ping",
          secret: webhookToken,
          folder_id: folderId,
        });
        const detectedFolder = String(result.folderName ?? configObj.folder_name ?? "Sao lưu DL");
        const detectedAccount = String(result.account ?? configObj.google_account ?? "");
        const okMsg = `Kết nối thành công tới thư mục "${detectedFolder}"${
          detectedAccount ? ` (${detectedAccount})` : ""
        }.`;

        await adminClient.rpc("_srv_update_backup_gdrive_test", {
          p_clinic_id: clinicId,
          p_status: "success",
          p_message: okMsg,
        });

        return jsonResponse({ ok: true, message: okMsg, result });
      } catch (err) {
        const errMsg = err instanceof Error ? err.message : "Kiểm tra kết nối thất bại.";
        await adminClient.rpc("_srv_update_backup_gdrive_test", {
          p_clinic_id: clinicId,
          p_status: "error",
          p_message: errMsg,
        });
        return jsonResponse({ ok: false, error: errMsg }, 400);
      }
    }

    if (action === "upload_backup") {
      const backupId = Number(body.backup_id);
      if (!Number.isFinite(backupId) || backupId <= 0) {
        return jsonResponse({ error: "Thiếu mã bản sao lưu (backup_id)." }, 400);
      }

      const { data: cfg, error: cfgErr } = await adminClient.rpc(
        "_srv_get_backup_gdrive_config",
        { p_clinic_id: clinicId },
      );
      if (cfgErr || !cfg) {
        throw new Error(cfgErr?.message || "Không thể đọc cấu hình Google Drive.");
      }

      const configObj = cfg as Record<string, unknown>;
      const webhookUrl = String(configObj.webhook_url ?? "").trim();
      const webhookToken = String(configObj.webhook_token ?? "").trim();
      const folderId = String(configObj.folder_id ?? "").trim();
      const retentionDays = Number(configObj.retention_days ?? 30);

      if (!webhookUrl) {
        if (isCronCall) {
          await adminClient
            .from("clinic_backups")
            .update({ gdrive_status: "skipped", gdrive_error: "Chưa cấu hình URL Google Drive." })
            .eq("id", backupId)
            .eq("clinic_id", clinicId);
        }
        return jsonResponse(
          {
            ok: false,
            error: "Chưa cấu hình URL Google Apps Script Web App để tải lên Google Drive.",
          },
          400,
        );
      }

      const { data: backupRow, error: bErr } = await adminClient
        .from("clinic_backups")
        .select("id, clinic_id, payload, checksum_sha256, created_at")
        .eq("id", backupId)
        .eq("clinic_id", clinicId)
        .maybeSingle();

      if (bErr || !backupRow) {
        return jsonResponse({ error: `Không tìm thấy bản sao lưu #${backupId}.` }, 404);
      }

      const { data: clinicRow } = await adminClient
        .from("clinics")
        .select("code, name")
        .eq("id", clinicId)
        .maybeSingle();

      const clinicCode = String(clinicRow?.code || "MINHQUAN").replace(/[^A-Za-z0-9_-]/g, "");
      const stamp = formatVietnamTimestamp(String(backupRow.created_at));
      const fileName = `Backup_${clinicCode}_${stamp}_#${backupRow.id}.json`;
      const content = JSON.stringify(backupRow.payload, null, 2);

      try {
        const result = await callAppsScript(webhookUrl, {
          action: "upload",
          secret: webhookToken,
          folder_id: folderId,
          file_name: fileName,
          content,
          checksum_sha256: backupRow.checksum_sha256,
          retention_days: retentionDays,
        });

        const fileId = String(result.fileId ?? "");
        const fileUrl =
          String(result.fileUrl ?? "") ||
          (fileId ? `https://drive.google.com/file/d/${fileId}/view` : null);
        const syncedAt = new Date().toISOString();

        await adminClient
          .from("clinic_backups")
          .update({
            gdrive_status: "synced",
            gdrive_file_id: fileId || null,
            gdrive_file_name: String(result.fileName ?? fileName),
            gdrive_file_url: fileUrl,
            gdrive_synced_at: syncedAt,
            gdrive_error: null,
          })
          .eq("id", backupId)
          .eq("clinic_id", clinicId);

        return jsonResponse({
          ok: true,
          backup_id: backupId,
          file_id: fileId || null,
          file_name: String(result.fileName ?? fileName),
          file_url: fileUrl,
          synced_at: syncedAt,
        });
      } catch (uploadErr) {
        const errMsg =
          uploadErr instanceof Error ? uploadErr.message : "Không thể tải file lên Google Drive.";
        await adminClient
          .from("clinic_backups")
          .update({
            gdrive_status: "failed",
            gdrive_error: errMsg.slice(0, 400),
          })
          .eq("id", backupId)
          .eq("clinic_id", clinicId);

        return jsonResponse({ ok: false, error: errMsg }, 502);
      }
    }

    return jsonResponse({ error: `Unsupported action: ${action}` }, 400);
  } catch (err) {
    return jsonResponse(
      { error: err instanceof Error ? err.message : "Lỗi xử lý đồng bộ Google Drive." },
      500,
    );
  }
});
