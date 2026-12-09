import { z } from "zod";

const serverEnvSchema = z.object({
  NEXT_PUBLIC_APP_URL: z.string().url().optional().or(z.literal("")),
  NEXT_PUBLIC_SUPABASE_URL: z.string().url().optional().or(z.literal("")),
  NEXT_PUBLIC_SUPABASE_ANON_KEY: z.string().optional().default(""),
  SUPABASE_SERVICE_ROLE_KEY: z.string().optional().default(""),
  XAI_API_KEY: z.string().optional().default(""),
  XAI_MODEL: z.string().default("grok-4.20-0309-non-reasoning"),
  TOKEN_ENCRYPTION_KEY: z.string().optional().default(""),
  CRON_SECRET: z.string().optional().default(""),
  EMAIL_API_KEY: z.string().optional().default(""),
  EMAIL_FROM: z.string().optional().default("alerts@legiitintelligence.com"),
  COLLECTION_ENABLED: z
    .string()
    .optional()
    .default("false")
    .transform((val) => val.toLowerCase() === "true"),
  ADMIN_EMAILS: z.string().optional().default(""),
});

export type ServerEnv = z.infer<typeof serverEnvSchema>;

let cachedEnv: ServerEnv | null = null;

export function getServerEnv(): ServerEnv {
  if (cachedEnv) return cachedEnv;
  const parsed = serverEnvSchema.safeParse(process.env);
  if (!parsed.success) {
    cachedEnv = {
      NEXT_PUBLIC_APP_URL: "",
      NEXT_PUBLIC_SUPABASE_URL: "",
      NEXT_PUBLIC_SUPABASE_ANON_KEY: "",
      SUPABASE_SERVICE_ROLE_KEY: "",
      XAI_API_KEY: "",
      XAI_MODEL: "grok-4.20-0309-non-reasoning",
      TOKEN_ENCRYPTION_KEY: "",
      CRON_SECRET: "",
      EMAIL_API_KEY: "",
      EMAIL_FROM: "alerts@legiitintelligence.com",
      COLLECTION_ENABLED: false,
      ADMIN_EMAILS: "",
    };
    return cachedEnv;
  }
  cachedEnv = parsed.data;
  return cachedEnv;
}

export function resetEnvCacheForTests(): void {
  cachedEnv = null;
}

export function getResolvedXaiApiKey(): string {
  const env = getServerEnv();
  if (env.XAI_API_KEY && env.XAI_API_KEY.trim().length > 0) {
    return env.XAI_API_KEY.trim();
  }
  // Compatibility fallback if local shell mounted key under legacy name with xai- prefix
  const fallback = process.env.X_BEARER_TOKEN?.trim() ?? "";
  if (fallback.startsWith("xai-")) {
    return fallback;
  }
  return "";
}

export function getAppUrl(): string {
  const env = getServerEnv();
  if (env.NEXT_PUBLIC_APP_URL && env.NEXT_PUBLIC_APP_URL.length > 0) {
    return env.NEXT_PUBLIC_APP_URL.replace(/\/$/, "");
  }
  if (process.env.VERCEL_URL) {
    return `https://${process.env.VERCEL_URL.replace(/\/$/, "")}`;
  }
  return "http://localhost:3000";
}

export interface RuntimeCapabilities {
  supabaseConfigured: boolean;
  supabaseServiceConfigured: boolean;
  xaiConfigured: boolean;
  dataProviderConfigured: boolean;
  aiConfigured: boolean;
  emailConfigured: boolean;
  tokenEncryptionConfigured: boolean;
  cronSecretConfigured: boolean;
  collectionEnvEnabled: boolean;
  provider: "xai_grok";
  xaiModel: string;
}

export function getRuntimeCapabilities(): RuntimeCapabilities {
  const env = getServerEnv();
  const xaiKey = getResolvedXaiApiKey();
  const xaiValid = Boolean(xaiKey && xaiKey.length >= 15);

  return {
    supabaseConfigured: Boolean(
      env.NEXT_PUBLIC_SUPABASE_URL && env.NEXT_PUBLIC_SUPABASE_ANON_KEY
    ),
    supabaseServiceConfigured: Boolean(
      env.NEXT_PUBLIC_SUPABASE_URL && env.SUPABASE_SERVICE_ROLE_KEY
    ),
    xaiConfigured: xaiValid,
    dataProviderConfigured: xaiValid,
    aiConfigured: xaiValid,
    emailConfigured: Boolean(env.EMAIL_API_KEY && env.EMAIL_FROM),
    tokenEncryptionConfigured: Boolean(env.TOKEN_ENCRYPTION_KEY.length >= 32),
    cronSecretConfigured: Boolean(env.CRON_SECRET && env.CRON_SECRET.length >= 16),
    collectionEnvEnabled: env.COLLECTION_ENABLED,
    provider: "xai_grok",
    xaiModel: env.XAI_MODEL || "grok-4.20-0309-non-reasoning",
  };
}

export function getAdminEmailAllowlist(): Set<string> {
  const env = getServerEnv();
  return new Set(
    env.ADMIN_EMAILS.split(",")
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean)
  );
}
