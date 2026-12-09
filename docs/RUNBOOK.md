# Legiit Intelligence — Operations Runbook

## 1. Emergency Stop & Collection Controls

- **Immediate Halt (UI):** Sign in as an admin at `/admin` and click **Activate Emergency Stop**. This sets `system_settings.emergency_stop = true` and `collection_enabled = false`, logs an immutable audit event, and causes all running/scheduled cron workers to abort immediately before issuing any external provider request.
- **Immediate Halt (API):**
  ```bash
  curl -X POST "$NEXT_PUBLIC_APP_URL/api/admin/emergency-stop" \
    -H "Cookie: <admin-session>" \
    -H "Content-Type: application/json" \
    -d '{"enabled": true, "reason": "Incident response halt"}'
  ```
- **Immediate Halt (Database / Env Fallback):** Set `COLLECTION_ENABLED=false` in Vercel Environment Variables and redeploy, or run:
  ```sql
  UPDATE public.system_settings
  SET value = '{"enabled": true}'::jsonb, updated_at = now()
  WHERE key = 'emergency_stop';
  ```

## 2. Health & Diagnostics

- **Health Endpoint:** `GET /api/health`
  - Returns HTTP `200` (healthy) or `503` (degraded) with database connectivity, collection gate state, emergency stop state, and boolean configuration status for X API, X OAuth, OpenAI, and Email (never exposing secrets).
- **Provider Usage Reconciliation:**
  - Open `/admin` → **Spend & Usage** and trigger **Reconcile X Usage**.
  - Pulls `GET /2/usage/tweets` and `GET /2/usage/credits` (when entitled) and compares against `provider_usage` logged estimates across X API and OpenAI calls.

## 3. Deletion Propagation & 24-Hour Compliance SLA

1. **Automated Compliance Sweep:** `/api/cron/compliance` runs every 6 hours, sampling active posts via `GET /2/tweets` (batch up to 100) and checking batch compliance jobs. Any post returning X `errors[]` (`Not Found Error`, `Authorization Error`, `Forbidden`) is tombstoned via `propagate_post_tombstone`.
2. **Manual / Takedown Request:** Admin submits external post ID or creator ID in `/admin` → **Deletion & Compliance**.
   - Calls `propagate_post_tombstone` or `propagate_profile_tombstone`.
   - Redacts stored text, nulls search vector and embedding, removes topic links and bookmarks, sets `deletion_state = 'tombstoned'`, and logs `deletion_requests` completion timestamp + `audit_events` evidence.
3. **User Account Deletion:** Users can delete their own account from `/account`. The server revokes any connected X OAuth tokens via `POST https://api.x.com/2/oauth2/revoke`, deletes `private_account_metrics`, `connected_accounts`, `saved_searches`, `bookmarks`, `watchlists`, `api_tokens`, and removes the Supabase Auth user via service-role admin API.

## 4. Database Backups, Restore & Migration Rollback

### Backups
- **Supabase Automated Backups:** Enable Daily Backups + Point-in-Time Recovery (PITR) on the production Supabase project.
- **On-Demand Logical Snapshot:**
  ```bash
  pg_dump "$SUPABASE_DB_URL" --format=custom --no-owner --no-privileges \
    --file="legiit_intelligence_$(date -u +%Y%m%dT%H%M%SZ).dump"
  ```

### Restore Procedure
1. Activate Emergency Stop to prevent writes during restore.
2. Restore into a staging database first to verify integrity:
   ```bash
   pg_restore --clean --if-exists --no-owner --dbname="$STAGING_DB_URL" backup.dump
   ```
3. Verify row counts on `posts`, `profiles`, `post_metrics`, `user_profiles`, and RLS policies (`SELECT tablename, rowsecurity FROM pg_tables WHERE schemaname = 'public';`).
4. For production recovery, use Supabase PITR restore to the last clean timestamp prior to the incident.

### Migration Rollback Strategy
- All schema changes live in versioned SQL files under `supabase/migrations/`.
- Prefer **forward-fix migrations** in production to avoid destructive data loss.
- For reversible rollbacks of an unpopulated or newly deployed migration:
  1. Halt workers via Emergency Stop.
  2. Apply a targeted down-migration script dropping newly introduced objects in reverse dependency order (`DROP FUNCTION`, `DROP POLICY`, `DROP TABLE`), never truncating historical snapshots without a verified backup.
  3. Roll back the Vercel deployment to the previous immutable release.

## 5. Secret Rotation

Rotate any secret without downtime by updating Vercel Environment Variables and redeploying:
- `X_BEARER_TOKEN`: Regenerate in X Developer Console → update Vercel → verify `/api/admin/smoke-test`.
- `X_CLIENT_SECRET`: Regenerate in X Developer Console → update Vercel → test OAuth flow on `/account`.
- `OPENAI_API_KEY`: Create new key in OpenAI Platform → update Vercel → revoke old key.
- `SUPABASE_SERVICE_ROLE_KEY`: Rotate in Supabase Project Settings → API → update Vercel immediately.
- `TOKEN_ENCRYPTION_KEY`: Requires re-encrypting existing rows in `connected_accounts` (or prompting connected users to re-authorize X OAuth after rotation).
- `CRON_SECRET`: Update Vercel env var (`CRON_SECRET` is automatically injected by Vercel Cron in `Authorization: Bearer $CRON_SECRET`).
- `EMAIL_API_KEY`: Rotate in Resend dashboard → update Vercel → send test alert.

## 6. Incident Response Checklist

1. **Triage:** Check `/api/health`, Vercel Function logs, and `/admin` dead-letter job errors.
2. **Contain:** Activate Emergency Stop if provider 402/429 spikes, data compliance issue, or anomalous spend occurs.
3. **Remediate:** Inspect `audit_events` and `provider_usage`, replay or cancel dead-lettered jobs, run compliance deletion if required.
4. **Verify:** Run bounded smoke test (`pnpm smoke:x` or `/admin` smoke test button) before re-enabling collection.
5. **Postmortem:** Document root cause, actual spend impact, and prevention steps.
