import { X_API_V2_BASE_URL } from "@/lib/providers/x-official/client";

export const X_OAUTH_AUTHORIZE_URL = "https://x.com/i/oauth2/authorize";
export const X_OAUTH_TOKEN_URL = `${X_API_V2_BASE_URL}/oauth2/token`;
export const X_OAUTH_REVOKE_URL = `${X_API_V2_BASE_URL}/oauth2/revoke`;

/** Least-privilege read-only scopes for connected own-account analytics */
export const X_OAUTH_LEAST_PRIVILEGE_SCOPES = [
  "tweet.read",
  "users.read",
  "offline.access",
] as const;

export interface XOAuthTokenResponse {
  token_type: string;
  expires_in: number;
  access_token: string;
  scope: string;
  refresh_token?: string;
}

export function buildXOAuthAuthorizeUrl(params: {
  clientId: string;
  redirectUri: string;
  state: string;
  codeChallenge: string;
  scopes?: readonly string[];
}): string {
  const url = new URL(X_OAUTH_AUTHORIZE_URL);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("client_id", params.clientId);
  url.searchParams.set("redirect_uri", params.redirectUri);
  url.searchParams.set(
    "scope",
    (params.scopes ?? X_OAUTH_LEAST_PRIVILEGE_SCOPES).join(" ")
  );
  url.searchParams.set("state", params.state);
  url.searchParams.set("code_challenge", params.codeChallenge);
  url.searchParams.set("code_challenge_method", "S256");
  return url.toString();
}

function buildBasicAuthHeader(clientId: string, clientSecret: string): string {
  return `Basic ${Buffer.from(`${clientId}:${clientSecret}`, "utf8").toString("base64")}`;
}

export async function exchangeXOAuthCode(params: {
  code: string;
  codeVerifier: string;
  redirectUri: string;
  clientId: string;
  clientSecret: string;
  fetchFn?: typeof fetch;
}): Promise<XOAuthTokenResponse> {
  const fetchFn = params.fetchFn ?? fetch;
  const body = new URLSearchParams({
    code: params.code,
    grant_type: "authorization_code",
    redirect_uri: params.redirectUri,
    code_verifier: params.codeVerifier,
  });

  const res = await fetchFn(X_OAUTH_TOKEN_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      Authorization: buildBasicAuthHeader(params.clientId, params.clientSecret),
    },
    body: body.toString(),
    cache: "no-store",
  });

  const data = (await res.json()) as XOAuthTokenResponse & {
    error?: string;
    error_description?: string;
  };
  if (!res.ok || !data.access_token) {
    throw new Error(
      data.error_description ?? data.error ?? `X OAuth token exchange failed (${res.status})`
    );
  }
  return data;
}

export async function refreshXOAuthToken(params: {
  refreshToken: string;
  clientId: string;
  clientSecret: string;
  fetchFn?: typeof fetch;
}): Promise<XOAuthTokenResponse> {
  const fetchFn = params.fetchFn ?? fetch;
  const body = new URLSearchParams({
    refresh_token: params.refreshToken,
    grant_type: "refresh_token",
  });

  const res = await fetchFn(X_OAUTH_TOKEN_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      Authorization: buildBasicAuthHeader(params.clientId, params.clientSecret),
    },
    body: body.toString(),
    cache: "no-store",
  });

  const data = (await res.json()) as XOAuthTokenResponse & {
    error?: string;
    error_description?: string;
  };
  if (!res.ok || !data.access_token) {
    throw new Error(
      data.error_description ?? data.error ?? `X OAuth refresh failed (${res.status})`
    );
  }
  return data;
}

export async function revokeXOAuthToken(params: {
  token: string;
  tokenTypeHint?: "access_token" | "refresh_token";
  clientId: string;
  clientSecret: string;
  fetchFn?: typeof fetch;
}): Promise<boolean> {
  const fetchFn = params.fetchFn ?? fetch;
  const body = new URLSearchParams({
    token: params.token,
    ...(params.tokenTypeHint ? { token_type_hint: params.tokenTypeHint } : {}),
  });

  const res = await fetchFn(X_OAUTH_REVOKE_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      Authorization: buildBasicAuthHeader(params.clientId, params.clientSecret),
    },
    body: body.toString(),
    cache: "no-store",
  });
  return res.ok;
}

export async function fetchAuthenticatedXUser(
  accessToken: string,
  fetchFn: typeof fetch = fetch
): Promise<{
  id: string;
  username: string;
  name: string;
}> {
  const res = await fetchFn(`${X_API_V2_BASE_URL}/users/me?user.fields=username,name`, {
    headers: {
      Authorization: `Bearer ${accessToken}`,
      Accept: "application/json",
    },
    cache: "no-store",
  });
  const payload = (await res.json()) as {
    data?: { id: string; username: string; name: string };
    detail?: string;
  };
  if (!res.ok || !payload.data) {
    throw new Error(payload.detail ?? `Failed to fetch X /2/users/me (${res.status})`);
  }
  return payload.data;
}
