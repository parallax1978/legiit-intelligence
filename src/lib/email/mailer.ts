import "server-only";
import { Resend } from "resend";
import { getAdminEmailAllowlist, getAppUrl, getServerEnv } from "@/lib/env";
import { createServiceRoleClient } from "@/lib/supabase/server";
import type { IndexedPostItem } from "@/lib/supabase/types";

function getResendClient(): { client: Resend; from: string } | null {
  const env = getServerEnv();
  if (!env.EMAIL_API_KEY || !env.EMAIL_FROM) return null;
  return { client: new Resend(env.EMAIL_API_KEY), from: env.EMAIL_FROM };
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export async function sendSavedSearchDigestEmail(params: {
  to: string;
  searchName: string;
  posts: IndexedPostItem[];
  idempotencyKey?: string;
}): Promise<{ sent: boolean; error?: string }> {
  const mailer = getResendClient();
  if (!mailer) {
    return { sent: false, error: "EMAIL_API_KEY not configured." };
  }

  const appUrl = getAppUrl();
  const rowsHtml = params.posts
    .slice(0, 5)
    .map(
      (p) => `
      <div style="border:1px solid #e4e7ec;border-radius:10px;padding:12px 14px;margin-bottom:10px;">
        <div style="font-size:13px;color:#475467;margin-bottom:4px;">
          <strong>@${escapeHtml(p.author.username)}</strong> &middot;
          Outlier: ${p.score?.outlier_score ? `${p.score.outlier_score.toFixed(2)}x` : "Unavailable"} &middot;
          Engagement: ${p.latest_engagement ?? "Unavailable"}
        </div>
        <p style="margin:0 0 8px;color:#101828;font-size:14px;line-height:1.5;">${escapeHtml(p.text.slice(0, 240))}</p>
        <a href="${escapeHtml(appUrl)}/posts/${escapeHtml(p.id)}" style="color:#8A12DC;font-size:13px;text-decoration:none;font-weight:600;">Inspect in Legiit Intelligence &rarr;</a>
        &nbsp;&middot;&nbsp;
        <a href="${escapeHtml(p.canonical_url)}" style="color:#475467;font-size:13px;text-decoration:none;">View on X</a>
      </div>`
    )
    .join("");

  try {
    const { error } = await mailer.client.emails.send({
      from: mailer.from,
      to: params.to,
      subject: `Legiit Intelligence Alert: ${params.searchName}`,
      html: `
        <div style="font-family:Inter,Arial,sans-serif;max-width:600px;margin:0 auto;color:#101828;">
          <h2 style="margin:0 0 8px;">Saved Search Alert: ${escapeHtml(params.searchName)}</h2>
          <p style="color:#475467;font-size:14px;margin:0 0 16px;">Top matching English X posts from your opt-in Legiit Intelligence alert.</p>
          ${rowsHtml}
          <p style="color:#667085;font-size:12px;margin-top:16px;">
            Manage or disable alerts anytime at <a href="${escapeHtml(appUrl)}/saved">${escapeHtml(appUrl)}/saved</a>.
          </p>
        </div>`,
    }, params.idempotencyKey ? { idempotencyKey: params.idempotencyKey } : undefined);

    const db = createServiceRoleClient();
    if (db) {
      void db.from("provider_usage").insert({
        provider: "email",
        endpoint: "resend/emails",
        operation: "saved_search_digest",
        request_count: 1,
        records_returned: error ? 0 : 1,
        http_status: error ? 500 : 200,
        estimated_cost_usd: 0,
      });
    }

    if (error) return { sent: false, error: error.message };
    return { sent: true };
  } catch (err) {
    return { sent: false, error: err instanceof Error ? err.message : "Email send failed" };
  }
}

export async function sendOpsAnomalyEmail(params: {
  subject: string;
  summary: string;
}): Promise<{ sent: boolean; error?: string }> {
  const mailer = getResendClient();
  const admins = Array.from(getAdminEmailAllowlist());
  if (!mailer || admins.length === 0) {
    return { sent: false, error: "Mailer or ADMIN_EMAILS not configured." };
  }

  try {
    const { error } = await mailer.client.emails.send({
      from: mailer.from,
      to: admins,
      subject: params.subject,
      text: `${params.summary}\n\nInspect Admin Operations: ${getAppUrl()}/admin`,
    });
    if (error) return { sent: false, error: error.message };
    return { sent: true };
  } catch (err) {
    return { sent: false, error: err instanceof Error ? err.message : "Ops email failed" };
  }
}
