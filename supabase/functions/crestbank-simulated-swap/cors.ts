const LOCAL_DEVELOPMENT_ORIGINS = [
  "http://127.0.0.1:3000",
  "http://localhost:3000",
];
const PRODUCTION_ORIGINS = [
  "https://crestbank.site",
];

function normalizeOrigin(value: string): string | null {
  try {
    const url = new URL(value.trim());
    if ((url.protocol !== "http:" && url.protocol !== "https:")
      || url.username
      || url.password
      || url.pathname !== "/"
      || url.search
      || url.hash) {
      return null;
    }
    return url.origin;
  } catch {
    return null;
  }
}

export function getAllowedOrigins(...configuredValues: Array<string | undefined>): Set<string> {
  const configuredOrigins = configuredValues
    .flatMap((value) => value?.split(",") ?? [])
    .map(normalizeOrigin)
    .filter((origin): origin is string => origin !== null);
  return new Set([...LOCAL_DEVELOPMENT_ORIGINS, ...PRODUCTION_ORIGINS, ...configuredOrigins]);
}

export function isOriginAllowed(origin: string | null, allowedOrigins: Set<string>): boolean {
  const normalizedOrigin = origin ? normalizeOrigin(origin) : null;
  return normalizedOrigin !== null && allowedOrigins.has(normalizedOrigin);
}

export function createCorsHeaders(origin: string | null, allowedOrigins: Set<string>): Headers {
  const headers = new Headers({
    "Access-Control-Allow-Headers": "authorization, apikey, x-client-info, content-type",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Vary": "Origin",
  });
  if (isOriginAllowed(origin, allowedOrigins)) {
    headers.set("Access-Control-Allow-Origin", origin!);
  }
  return headers;
}

export function createPreflightResponse(req: Request, allowedOrigins: Set<string>): Response {
  const origin = req.headers.get("Origin");
  const headers = createCorsHeaders(origin, allowedOrigins);
  if (!isOriginAllowed(origin, allowedOrigins)) {
    headers.set("Content-Type", "application/json");
    return new Response(JSON.stringify({ error: "Origin is not allowed" }), {
      status: 403,
      headers,
    });
  }

  const requestedMethod = req.headers.get("Access-Control-Request-Method");
  if (requestedMethod && !["GET", "POST", "OPTIONS"].includes(requestedMethod.toUpperCase())) {
    headers.set("Content-Type", "application/json");
    return new Response(JSON.stringify({ error: "CORS method is not allowed" }), {
      status: 405,
      headers,
    });
  }

  return new Response(null, { status: 204, headers });
}
