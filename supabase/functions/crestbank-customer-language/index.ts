import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const localOrigins = ["http://127.0.0.1:3000", "http://localhost:3000"];
const allowedOrigins = new Set([
  ...localOrigins,
  ...(Deno.env.get("CRESTBANK_ALLOWED_ORIGINS") ?? "").split(","),
  Deno.env.get("CRESTBANK_ALLOWED_ORIGIN") ?? "",
].map(normalizeOrigin).filter((origin): origin is string => origin !== null));
const supportedLanguages = new Set(["en", "fr", "es", "ar", "pt", "de", "ja", "it", "ru", "tr"]);

function normalizeOrigin(value: string): string | null {
  try {
    const url = new URL(value.trim());
    if ((url.protocol !== "http:" && url.protocol !== "https:")
      || url.username
      || url.password
      || url.pathname !== "/"
      || url.search
      || url.hash) return null;
    return url.origin;
  } catch {
    return null;
  }
}

function corsHeaders(origin: string | null): Headers {
  const headers = new Headers({
    "Access-Control-Allow-Headers": "authorization, apikey, x-client-info, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
  });
  const normalizedOrigin = origin ? normalizeOrigin(origin) : null;
  if (normalizedOrigin && allowedOrigins.has(normalizedOrigin)) {
    headers.set("Access-Control-Allow-Origin", normalizedOrigin);
  }
  return headers;
}

function json(req: Request, status: number, body: unknown): Response {
  const headers = corsHeaders(req.headers.get("Origin"));
  headers.set("Content-Type", "application/json");
  return new Response(JSON.stringify(body), { status, headers });
}

function getIssuedAt(token: string): number | null {
  try {
    const part = token.split(".")[1];
    if (!part) return null;
    const normalized = part.replace(/-/g, "+").replace(/_/g, "/");
    const payload = JSON.parse(atob(normalized.padEnd(Math.ceil(normalized.length / 4) * 4, "=")));
    return Number.isSafeInteger(payload.iat) ? payload.iat : null;
  } catch {
    return null;
  }
}

Deno.serve(async (req: Request) => {
  const origin = req.headers.get("Origin");
  if (req.method === "OPTIONS") {
    const headers = corsHeaders(origin);
    const normalizedOrigin = origin ? normalizeOrigin(origin) : null;
    if (!normalizedOrigin || !allowedOrigins.has(normalizedOrigin)) {
      return json(req, 403, { error: "Origin is not allowed" });
    }
    const requestedMethod = req.headers.get("Access-Control-Request-Method");
    if (requestedMethod && requestedMethod.toUpperCase() !== "POST") {
      return json(req, 405, { error: "CORS method is not allowed" });
    }
    return new Response(null, { status: 200, headers });
  }
  if (origin && !allowedOrigins.has(normalizeOrigin(origin) ?? "")) {
    return json(req, 403, { error: "Origin is not allowed" });
  }
  if (req.method !== "POST") return json(req, 405, { error: "Method not allowed" });

  try {
    return await updateCustomerLanguage(req);
  } catch (error) {
    console.error("Could not save the authenticated customer's language preference.", error);
    return json(req, 500, { error: "The language preference could not be saved" });
  }
});

async function updateCustomerLanguage(req: Request): Promise<Response> {
  const url = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !anonKey || !serviceKey) {
    return json(req, 500, { error: "Server configuration is incomplete" });
  }

  const authorization = req.headers.get("Authorization") ?? "";
  const tokenMatch = authorization.match(/^Bearer\s+(.+)$/i);
  if (!tokenMatch) return json(req, 401, { error: "Authentication required" });
  const token = tokenMatch[1];
  const issuedAt = getIssuedAt(token);
  if (issuedAt === null) return json(req, 401, { error: "The customer session is invalid" });

  const callerClient = createClient(url, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: `Bearer ${token}` } },
  });
  const serviceClient = createClient(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: authData, error: authError } = await callerClient.auth.getUser(token);
  if (authError || !authData.user) return json(req, 401, { error: "Invalid customer session" });

  const { data: link, error: linkError } = await serviceClient
    .from("customer_auth_links")
    .select("customer_id,session_valid_after")
    .eq("user_id", authData.user.id)
    .is("deleted_at", null)
    .maybeSingle();
  if (linkError) return json(req, 500, { error: "Could not verify the customer account link" });
  if (!link) return json(req, 403, { error: "No active linked customer account was found" });
  const validAfter = Date.parse(link.session_valid_after);
  if (!Number.isFinite(validAfter) || Math.floor(validAfter / 1000) > issuedAt) {
    return json(req, 401, { error: "The customer session is no longer valid; sign in again" });
  }

  const { data: account, error: accountError } = await serviceClient
    .from("customer_accounts")
    .select("id,is_active,deleted_at")
    .eq("id", link.customer_id)
    .maybeSingle();
  if (accountError) return json(req, 500, { error: "Could not verify the customer account" });
  if (!account || !account.is_active || account.deleted_at) {
    return json(req, 403, { error: "The customer account is inactive or unavailable" });
  }

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return json(req, 400, { error: "Invalid JSON request body" });
  }
  if (!body || typeof body !== "object" || Array.isArray(body)
    || typeof body.preferred_language !== "string"
    || !supportedLanguages.has(body.preferred_language)) {
    return json(req, 400, { error: "Choose a supported dashboard language" });
  }

  const { data: profile, error: updateError } = await serviceClient
    .from("customer_profiles")
    .update({ preferred_language: body.preferred_language })
    .eq("customer_id", link.customer_id)
    .is("deleted_at", null)
    .select("preferred_language")
    .maybeSingle();
  if (updateError) {
    console.error("Customer language preference update failed.", updateError);
    return json(req, 500, { error: "The language preference could not be saved" });
  }
  if (!profile || profile.preferred_language !== body.preferred_language) {
    return json(req, 404, { error: "The active customer profile could not be found" });
  }
  return json(req, 200, { preferred_language: profile.preferred_language });
}
