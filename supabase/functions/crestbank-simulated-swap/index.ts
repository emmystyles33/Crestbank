import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import {
  createCorsHeaders,
  createPreflightResponse,
  getAllowedOrigins,
  isOriginAllowed,
} from "./cors.ts";

const allowedOrigins = getAllowedOrigins(
  Deno.env.get("CRESTBANK_ALLOWED_ORIGINS"),
  Deno.env.get("CRESTBANK_ALLOWED_ORIGIN"),
);

function json(req: Request, status: number, body: unknown) {
  const headers = createCorsHeaders(req.headers.get("Origin"), allowedOrigins);
  headers.set("Content-Type", "application/json");
  return new Response(JSON.stringify(body), {
    status,
    headers,
  });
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

function getUsdPerBtc() {
  return { rate: 74000, fetchedAt: new Date().toISOString() };
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return createPreflightResponse(req, allowedOrigins);
  const origin = req.headers.get("Origin");
  if (origin && !isOriginAllowed(origin, allowedOrigins)) {
    return json(req, 403, { error: "Origin is not allowed" });
  }
  if (req.method === "GET") {
    try {
      const quote = await getUsdPerBtc();
      return json(req, 200, {
        usd_per_btc: quote.rate,
        fetched_at: quote.fetchedAt,
      });
    } catch (error) {
      console.error("Could not provide the simulated BTC/USD quote.", error);
      return json(req, 502, {
        error: error instanceof Error ? error.message : "The simulated BTC/USD quote is unavailable",
      });
    }
  }
  if (req.method !== "POST") return json(req, 405, { error: "Method not allowed" });

  try {
    return await handleCustomerRequest(req);
  } catch (error) {
    console.error("The customer swap function failed unexpectedly.", error);
    return json(req, 500, { error: "The customer swap request could not be completed" });
  }
});

async function handleCustomerRequest(req: Request): Promise<Response> {
  const url = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !anonKey || !serviceKey) {
    return json(req, 500, { error: "Server configuration is incomplete" });
  }

  const authHeader = req.headers.get("Authorization") ?? "";
  const tokenMatch = authHeader.match(/^Bearer\s+(.+)$/i);
  if (!tokenMatch) return json(req, 401, { error: "Authentication required" });
  const token = tokenMatch[1];
  const issuedAt = getIssuedAt(token);
  if (issuedAt === null) return json(req, 401, { error: "The customer session token is invalid" });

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
  if (accountError) return json(req, 500, { error: "Could not verify the customer account status" });
  if (!account || !account.is_active || account.deleted_at) {
    return json(req, 403, { error: "The linked customer account is inactive or unavailable" });
  }

  let requestBody: Record<string, unknown>;
  try {
    requestBody = await req.json();
  } catch {
    return json(req, 400, { error: "Invalid JSON request body" });
  }
  if (!requestBody || typeof requestBody !== "object" || Array.isArray(requestBody)) {
    return json(req, 400, { error: "Invalid request body" });
  }

  const operation = requestBody.operation;
  if (operation !== "quote" && operation !== "swap") {
    return json(req, 400, { error: "Unsupported swap operation" });
  }

  if (operation === "swap") {
    const amount = Number(requestBody.usd_amount);
    const requestId = typeof requestBody.request_id === "string"
      ? requestBody.request_id.trim()
      : "";
    if (!Number.isFinite(amount)
      || amount < 10
      || amount > 1000000000000
      || Math.round(amount * 100) / 100 !== amount
      || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(requestId)) {
      return json(req, 400, { error: "Enter a valid USD amount and swap request ID" });
    }
  }

  const quote = getUsdPerBtc();

  if (operation === "quote") {
    return json(req, 200, {
      usd_per_btc: quote.rate,
      fetched_at: quote.fetchedAt,
    });
  }

  const { data: swap, error: swapError } = await serviceClient.rpc(
    "execute_customer_usd_to_btc_swap_v2",
    {
      p_auth_user_id: authData.user.id,
      p_session_issued_at: issuedAt,
      p_usd_amount: Number(requestBody.usd_amount),
      p_usd_per_btc: quote.rate,
      p_request_id: String(requestBody.request_id).trim(),
    },
  );
  if (swapError) {
    console.error("The atomic customer USD-to-BTC swap failed.", {
      code: swapError.code,
      message: swapError.message,
    });
    const status = swapError.code === "P0001" ? 400 : 500;
    return json(req, status, { error: swapError.message || "The swap could not be completed" });
  }
  if (!swap
    || swap.success !== true
    || swap.customer_id !== link.customer_id
    || !Number.isFinite(Number(swap.usd_balance))
    || !Number.isFinite(Number(swap.btc_balance))
    || !Number.isFinite(Number(swap.btc_amount))
    || !Number.isFinite(Number(swap.usd_per_btc))) {
    return json(req, 500, { error: "The swap service returned an invalid transaction result" });
  }

  return json(req, 200, {
    success: true,
    duplicate: swap.duplicate === true,
    status: "completed",
    usd_amount: Number(swap.usd_amount),
    btc_amount: Number(swap.btc_amount),
    usd_per_btc: Number(swap.usd_per_btc),
    usd_balance: Number(swap.usd_balance),
    btc_balance: Number(swap.btc_balance),
    completed_at: swap.completed_at,
    activity_id: swap.activity_id,
  });
}
