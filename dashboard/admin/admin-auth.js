(function () {
  const config = window.CrestBankAdminConfig;
  const rateLimitCooldownMs = 60 * 1000;
  const sharedAuthLifecycle = window.__crestbankSupabaseLifecycle
    || (window.__crestbankSupabaseLifecycle = {
      client: null,
      clientPromise: null,
      cooldownUntil: 0,
      refreshRequestPromise: null,
      resumeTimer: null
    });
  sharedAuthLifecycle.refreshRequestPromise = sharedAuthLifecycle.refreshRequestPromise || null;
  sharedAuthLifecycle.resumeTimer = sharedAuthLifecycle.resumeTimer || null;
  const rateLimitStorageKey = "crestbank-supabase-refresh-cooldown";
  try {
    sharedAuthLifecycle.cooldownUntil = Math.max(
      sharedAuthLifecycle.cooldownUntil,
      Number(window.localStorage.getItem(rateLimitStorageKey)) || 0
    );
  } catch (error) {
    console.warn("Could not restore the Supabase refresh cooldown from browser storage.");
  }
  if (new URLSearchParams(window.location.search).get("reason") === "rate_limit") {
    sharedAuthLifecycle.cooldownUntil = Math.max(
      sharedAuthLifecycle.cooldownUntil,
      Date.now() + rateLimitCooldownMs
    );
  }

  function applyRateLimitCooldown(cooldownUntil) {
    sharedAuthLifecycle.cooldownUntil = Math.max(sharedAuthLifecycle.cooldownUntil, cooldownUntil);
    if (sharedAuthLifecycle.client) sharedAuthLifecycle.client.auth.stopAutoRefresh();
    if (sharedAuthLifecycle.resumeTimer) window.clearTimeout(sharedAuthLifecycle.resumeTimer);
    sharedAuthLifecycle.resumeTimer = window.setTimeout(() => {
      sharedAuthLifecycle.resumeTimer = null;
      if (Date.now() >= sharedAuthLifecycle.cooldownUntil && sharedAuthLifecycle.client) {
        sharedAuthLifecycle.client.auth.startAutoRefresh();
      }
    }, Math.max(0, sharedAuthLifecycle.cooldownUntil - Date.now()));
  }

  function pauseAutoRefreshForRateLimit() {
    const cooldownUntil = Date.now() + rateLimitCooldownMs;
    try {
      window.localStorage.setItem(rateLimitStorageKey, String(cooldownUntil));
    } catch (error) {
      console.warn("Could not share the Supabase refresh cooldown across browser tabs.");
    }
    applyRateLimitCooldown(cooldownUntil);
  }

  if (!sharedAuthLifecycle.cooldownStorageListenerInstalled) {
    sharedAuthLifecycle.cooldownStorageListenerInstalled = true;
    window.addEventListener("storage", (event) => {
      if (event.key !== rateLimitStorageKey) return;
      const cooldownUntil = Number(event.newValue) || 0;
      if (cooldownUntil > Date.now()) applyRateLimitCooldown(cooldownUntil);
    });
  }

  function createSuppressedRefreshResponse() {
    return new Response(JSON.stringify({
      code: "over_request_rate_limit",
      message: "Refresh-token requests are paused during the Supabase rate-limit cooldown."
    }), {
      status: 429,
      headers: { "Content-Type": "application/json", "Retry-After": "60" }
    });
  }

  function safeDiagnosticUrl(input) {
    const url = new URL(typeof input === "string" ? input : input.url);
    const queryKeys = Array.from(url.searchParams.keys());
    const query = queryKeys.length ? `?${queryKeys.join("&")}` : "";
    return `${url.origin}${url.pathname}${query}`;
  }

  function safeDiagnosticText(value) {
    return String(value || "")
      .replace(/Bearer\s+\S+/gi, "Bearer [redacted]")
      .replace(/sb_(?:publishable|secret)_[A-Za-z0-9_-]+/gi, "[redacted key]")
      .replace(/eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g, "[redacted token]");
  }

  async function diagnosticFetch(input, init) {
    const url = safeDiagnosticUrl(input);
    const method = (init && init.method)
      || (typeof input !== "string" && input.method)
      || "GET";
    const requestHeaders = new Headers(
      (init && init.headers) || (typeof input !== "string" && input.headers) || undefined
    );
    const hasApiKeyHeader = requestHeaders.has("apikey");
    const hasAuthorizationHeader = requestHeaders.has("authorization");
    const isRefreshRequest = url.pathname === "/auth/v1/token"
      && url.searchParams.get("grant_type") === "refresh_token";
    try {
      let response;
      if (isRefreshRequest && Date.now() < sharedAuthLifecycle.cooldownUntil) {
        response = createSuppressedRefreshResponse();
      } else if (isRefreshRequest && sharedAuthLifecycle.refreshRequestPromise) {
        response = (await sharedAuthLifecycle.refreshRequestPromise).clone();
      } else if (isRefreshRequest) {
        const refreshRequestPromise = fetch(input, init).then((refreshResponse) => refreshResponse.clone());
        sharedAuthLifecycle.refreshRequestPromise = refreshRequestPromise;
        try {
          response = (await refreshRequestPromise).clone();
        } finally {
          if (sharedAuthLifecycle.refreshRequestPromise === refreshRequestPromise) {
            sharedAuthLifecycle.refreshRequestPromise = null;
          }
        }
      } else {
        response = await fetch(input, init);
      }
      if (response.status === 429 && url.pathname === "/auth/v1/token") {
        pauseAutoRefreshForRateLimit();
      }
      if (!response.ok) {
        let details = {};
        try {
          const body = await response.clone().json();
          details = {
            code: safeDiagnosticText(body.code || body.error_code || body.error),
            message: safeDiagnosticText(body.message || body.msg || body.error_description)
          };
        } catch (error) {
          details = { message: "The error response was not JSON." };
        }
        console.error("[CrestBank Supabase] HTTP request failed.", {
          method,
          url,
          status: response.status,
          hasApiKeyHeader,
          hasAuthorizationHeader,
          supabaseErrorCode: details.code || "not provided",
          supabaseErrorMessage: details.message || "not provided"
        });
      }
      return response;
    } catch (error) {
      console.error("[CrestBank Supabase] Network request failed.", {
        method,
        url,
        status: "no HTTP response",
        hasApiKeyHeader,
        hasAuthorizationHeader,
        supabaseErrorCode: "network_error",
        supabaseErrorMessage: safeDiagnosticText(error && error.message)
      });
      throw error;
    }
  }

  const supabaseClientPromise = sharedAuthLifecycle.clientPromise
    || (sharedAuthLifecycle.clientPromise = import("https://esm.sh/@supabase/supabase-js@2")
      .then(({ createClient }) => {
        const client = createClient(
          "https://sporydimnwnjsocctwjj.supabase.co",
          "sb_publishable_841rlNlcjVWz5ZwEm_HXaw_rq9w5N-A",
          {
            global: { fetch: diagnosticFetch },
            auth: {
              persistSession: true,
              autoRefreshToken: true,
              detectSessionInUrl: false,
              flowType: "pkce",
              storageKey: "sb-sporydimnwnjsocctwjj-auth-token"
            }
          }
        );
        sharedAuthLifecycle.client = client;
        if (!sharedAuthLifecycle.adminAuthSubscription) {
          sharedAuthLifecycle.adminAuthSubscription = client.auth.onAuthStateChange((event, session) => {
            if (event === "INITIAL_SESSION") {
              authStateUserId = session?.user?.id || null;
              if (verifiedAccessToken && session?.access_token !== verifiedAccessToken) clearVerifiedSession();
              return;
            }
            const nextUserId = session?.user?.id || null;
            if (event === "SIGNED_OUT" || (authStateUserId && nextUserId !== authStateUserId)) {
              authStateUserId = nextUserId;
              invalidateVerifiedSession();
              return;
            }
            authStateUserId = nextUserId;
            clearVerifiedSession();
          });
        }
        if (Date.now() < sharedAuthLifecycle.cooldownUntil) applyRateLimitCooldown(sharedAuthLifecycle.cooldownUntil);
        return client;
      })
      .catch((error) => {
        sharedAuthLifecycle.clientPromise = null;
        console.error("Could not load CrestBank authentication.");
        throw new AdminAuthError("network", "CrestBank authentication could not be loaded.");
      }));
  let verifiedSession = null;
  let verifiedAccessToken = null;
  let verifiedAt = 0;
  let validationPromise = null;
  let authStateRevision = 0;
  let authStateUserId = null;
  const membershipCacheMaxAgeMs = 15 * 1000;
  const iterations = 120000;

  class AdminAuthError extends Error {
    constructor(code, message) {
      super(message);
      this.name = "AdminAuthError";
      this.code = code;
    }
  }

  function getErrorMessage(code) {
    const messages = {
      invalid_credentials: "Email or password is incorrect.",
      customer: "Customer accounts cannot access the administrator dashboard.",
      stale_session: "Your session predates the administrator membership validity time. Sign in again.",
      membership: "No active admin membership could be verified. It may be inactive or deleted, or this session may predate the membership validity time. Sign in again or contact the account owner.",
      rate_limit: "Supabase authentication is temporarily rate-limited. Automatic token refresh is paused for one minute; wait for the cooldown before signing in again.",
      verification: "We could not verify administrator access. Try again or contact the account owner.",
      network: "Unable to reach CrestBank authentication. Check your connection and try again.",
      sign_in: "Sign in with an administrator account to continue."
    };
    return messages[code] || messages.verification;
  }

  function routeForRole(role) {
    const route = config.routes[role];
    if (!route) throw new AdminAuthError("membership", "This administrator role is not permitted.");
    return route;
  }

  function bytesToBase64(bytes) {
    let binary = "";
    bytes.forEach((value) => { binary += String.fromCharCode(value); });
    return btoa(binary);
  }

  async function createPasswordVerifier(password) {
    if (!window.crypto || !window.crypto.subtle) {
      throw new Error("Password updates require browser cryptography support.");
    }
    const salt = window.crypto.getRandomValues(new Uint8Array(16));
    const key = await window.crypto.subtle.importKey(
      "raw",
      new TextEncoder().encode(password),
      "PBKDF2",
      false,
      ["deriveBits"]
    );
    const bits = await window.crypto.subtle.deriveBits({
      name: "PBKDF2",
      salt,
      iterations,
      hash: "SHA-256"
    }, key, 256);
    return {
      algorithm: "PBKDF2-SHA-256",
      iterations,
      salt: bytesToBase64(salt),
      hash: bytesToBase64(new Uint8Array(bits))
    };
  }

  function getJwtIssuedAt(accessToken) {
    try {
      const payload = accessToken.split(".")[1]
        .replace(/-/g, "+")
        .replace(/_/g, "/");
      const claims = JSON.parse(atob(payload.padEnd(Math.ceil(payload.length / 4) * 4, "=")));
      const issuedAt = Number(claims.iat);
      if (!Number.isFinite(issuedAt) || issuedAt <= 0) {
        throw new Error("Missing token issue time.");
      }
      return issuedAt * 1000;
    } catch (error) {
      throw new AdminAuthError("verification", "The administrator session could not be verified.");
    }
  }

  function classifyNetworkError(error) {
    return error && (error.name === "TypeError"
      || error.name === "AuthRetryableFetchError"
      || error.code === "network_error");
  }

  function isRateLimitCooldownActive() {
    return Date.now() < sharedAuthLifecycle.cooldownUntil;
  }

  function isRateLimitError(error) {
    if (isRateLimitCooldownActive()) return true;
    if (error && (error.status === 429
      || error.code === 429
      || String(error.message || "").toLowerCase().includes("rate limit reached"))) {
      pauseAutoRefreshForRateLimit();
      return true;
    }
    return false;
  }

  function getAuthErrorCode(error) {
    if (isRateLimitError(error)) return "rate_limit";
    return classifyNetworkError(error) ? "network" : "verification";
  }

  function isRejectedAuthSessionError(error) {
    const code = String(error?.code || "").toLowerCase();
    return error?.status === 401
      || code === "invalid_token"
      || code === "refresh_token_not_found"
      || code === "session_not_found"
      || code === "invalid_grant";
  }

  function logAuthValidationFailure(stage, error) {
    console.error(`[CrestBank Admin Auth] ${stage} failed.`, {
      status: Number.isInteger(error?.status) ? error.status : null,
      code: safeDiagnosticText(error?.code || "not provided"),
      message: safeDiagnosticText(error?.message || "No error message provided.")
    });
  }

  function clearVerifiedSession() {
    verifiedSession = null;
    verifiedAccessToken = null;
    verifiedAt = 0;
  }

  function invalidateVerifiedSession() {
    clearVerifiedSession();
    authStateRevision += 1;
  }

  async function signOutLocal(client) {
    invalidateVerifiedSession();
    const { error } = await client.auth.signOut({ scope: "local" });
    if (error) throw new AdminAuthError("verification", "The administrator session could not be cleared.");
  }

  function rejectAccess(code) {
    throw new AdminAuthError(code, getErrorMessage(code));
  }

  async function identifyCustomer(client, userId) {
    const { data, error } = await client
      .from("customer_auth_links")
      .select("customer_id")
      .eq("user_id", userId)
      .maybeSingle();
    if (error) throw new AdminAuthError("verification", getErrorMessage("verification"));
    return Boolean(data);
  }

  function validateCurrentSession() {
    if (validationPromise) return validationPromise;

    validationPromise = (async () => {
      const client = await supabaseClientPromise;
      if (isRateLimitCooldownActive()) {
        throw new AdminAuthError("rate_limit", getErrorMessage("rate_limit"));
      }

      const revisionAtStart = authStateRevision;
      const { data: sessionData, error: sessionError } = await client.auth.getSession();
      if (sessionError) {
        logAuthValidationFailure("getSession", sessionError);
        if (isRejectedAuthSessionError(sessionError)) {
          try {
            await signOutLocal(client);
          } catch (clearError) {
            console.error("[CrestBank Admin Auth] Could not clear the rejected local session.");
          }
          throw new AdminAuthError("sign_in", "Your saved administrator session was rejected or expired. Sign in again.");
        }
        const code = getAuthErrorCode(sessionError);
        throw new AdminAuthError(code, getErrorMessage(code));
      }
      if (isRateLimitCooldownActive()) {
        throw new AdminAuthError("rate_limit", getErrorMessage("rate_limit"));
      }
      const authSession = sessionData.session;
      if (!authSession) {
        invalidateVerifiedSession();
        return null;
      }

      const expiresAt = Number(authSession.expires_at) * 1000;
      if (verifiedSession
        && verifiedAccessToken === authSession.access_token
        && Date.now() - verifiedAt < membershipCacheMaxAgeMs
        && Number.isFinite(expiresAt)
        && expiresAt > Date.now() + 30 * 1000) {
        return verifiedSession;
      }
      if (verifiedAccessToken !== authSession.access_token) clearVerifiedSession();

      const { data: userData, error: userError } = await client.auth.getUser();
      if (userError || !userData || !userData.user) {
        logAuthValidationFailure("getUser", userError || {
          code: "missing_user",
          message: "Supabase returned no authenticated user."
        });
        invalidateVerifiedSession();
        if (isRejectedAuthSessionError(userError)) {
          try {
            await signOutLocal(client);
          } catch (clearError) {
            console.error("[CrestBank Admin Auth] Could not clear the rejected local session.");
          }
          throw new AdminAuthError("sign_in", "Your saved administrator session was rejected or expired. Sign in again.");
        }
        const code = getAuthErrorCode(userError);
        throw new AdminAuthError(code, getErrorMessage(code));
      }
      if (isRateLimitCooldownActive()) {
        throw new AdminAuthError("rate_limit", getErrorMessage("rate_limit"));
      }

      const { data: membership, error: membershipError } = await client
        .from("admin_memberships")
        .select("user_id, role, customer_id, is_active, deleted_at, session_valid_after")
        .eq("user_id", userData.user.id)
        .maybeSingle();

      if (membershipError) {
        invalidateVerifiedSession();
        console.error("Could not read the administrator membership.", {
          code: membershipError.code || "not provided",
          message: safeDiagnosticText(membershipError.message)
        });
        throw new AdminAuthError(
          getAuthErrorCode(membershipError),
          isRateLimitError(membershipError)
            ? getErrorMessage("rate_limit")
            : classifyNetworkError(membershipError)
              ? getErrorMessage("network")
              : `Administrator access verification failed: ${safeDiagnosticText(membershipError.message) || getErrorMessage("verification")}`
        );
      }

      if (!membership) {
        const isCustomer = await identifyCustomer(client, userData.user.id);
        rejectAccess(isCustomer ? "customer" : "membership");
      }

      if (membership.user_id !== userData.user.id
        || !["mother_admin", "child_admin"].includes(membership.role)
        || membership.is_active !== true
        || membership.deleted_at !== null
        || (membership.role === "mother_admin" && membership.customer_id !== null)
        || (membership.role === "child_admin"
          && (typeof membership.customer_id !== "string" || !membership.customer_id))) {
        rejectAccess("membership");
      }

      const { data: currentSessionData, error: currentSessionError } = await client.auth.getSession();
      if (currentSessionError) {
        invalidateVerifiedSession();
        const code = getAuthErrorCode(currentSessionError);
        throw new AdminAuthError(code, getErrorMessage(code));
      }
      const currentAuthSession = currentSessionData.session;
      if (!currentAuthSession || currentAuthSession.user?.id !== userData.user.id) {
        invalidateVerifiedSession();
        throw new AdminAuthError("verification", "The administrator session changed during verification. Please sign in again.");
      }
      const issuedAt = getJwtIssuedAt(currentAuthSession.access_token);
      const validAfter = Date.parse(membership.session_valid_after);
      if (!Number.isFinite(validAfter)) {
        throw new AdminAuthError(
          "verification",
          "The administrator membership has an invalid session validity timestamp. Contact the account owner."
        );
      }
      if (issuedAt < validAfter) {
        rejectAccess("stale_session");
      }
      if (authStateRevision !== revisionAtStart) {
        invalidateVerifiedSession();
        throw new AdminAuthError("verification", "The administrator session changed during verification. Please try again.");
      }

      verifiedSession = Object.freeze({
        adminId: userData.user.id,
        email: userData.user.email || "",
        role: membership.role,
        customerId: membership.customer_id,
        issuedAt,
        sessionValidAfter: validAfter
      });
      verifiedAccessToken = currentAuthSession.access_token;
      verifiedAt = Date.now();
      return verifiedSession;
    })()
      .catch((error) => {
        invalidateVerifiedSession();
        throw error;
      })
      .finally(() => {
        validationPromise = null;
      });
    return validationPromise;
  }

  async function authenticate(email, password) {
    const client = await supabaseClientPromise;
    invalidateVerifiedSession();
    if (isRateLimitCooldownActive()) {
      throw new AdminAuthError("rate_limit", getErrorMessage("rate_limit"));
    }
    const { error } = await client.auth.signInWithPassword({
      email: email.trim(),
      password
    });
    if (error) {
      logAuthValidationFailure("signInWithPassword", error);
      if (error.code === "invalid_credentials"
        || String(error.message || "").toLowerCase().includes("invalid login credentials")) {
        throw new AdminAuthError("invalid_credentials", getErrorMessage("invalid_credentials"));
      }
      throw new AdminAuthError(
        getAuthErrorCode(error),
        getErrorMessage(getAuthErrorCode(error))
      );
    }
    client.auth.startAutoRefresh();
    return validateCurrentSession();
  }

  async function restoreSession() {
    return validateCurrentSession();
  }

  async function invokeProvisioningFunction(payload) {
    const client = await supabaseClientPromise;
    const session = await validateCurrentSession();
    if (!session) {
      throw new AdminAuthError("sign_in", getErrorMessage("sign_in"));
    }
    if (session.role !== "mother_admin") {
      throw new AdminAuthError("membership", "Only the Mother Admin can provision users.");
    }

    const { data, error } = await client.functions.invoke("crestbank-provision-user", {
      body: payload
    });
    return { data, error };
  }

  async function changeCustomerLoginEmail(customerId, email) {
    await requireCustomerProfileManager(customerId);
    const client = await supabaseClientPromise;
    const { data, error } = await client.functions.invoke("crestbank-provision-user", {
      body: {
        operation: "change-customer-email",
        customer_id: customerId,
        email
      }
    });
    if (error) {
      let message = error.message || "The customer login email could not be updated.";
      if (error.context instanceof Response) {
        try {
          const responseBody = await error.context.clone().json();
          if (typeof responseBody?.error === "string" && responseBody.error.trim()) {
            message = responseBody.error.trim();
          }
        } catch {
          message = `${message} (HTTP ${error.context.status})`;
        }
      }
      throw new AdminAuthError(
        "verification",
        message
      );
    }
    if (data?.success !== true
      || data.operation !== "change-customer-email"
      || data.customer_id !== customerId
      || data.email !== email) {
      throw new AdminAuthError(
        "verification",
        "The customer login email update could not be confirmed. Retry saving the profile to verify the result."
      );
    }
    return data;
  }

  async function createCustomerAccount(customerId, profile, password) {
    const id = validateCustomerId(customerId);
    await requireMotherAdmin();

    if (!profile || typeof profile !== "object") {
      throw new AdminAuthError("verification", "Customer profile information is required.");
    }
    const fullName = typeof profile.full_name === "string" ? profile.full_name.trim() : "";
    const email = typeof profile.email === "string" ? profile.email.trim().toLowerCase() : "";
    if (!fullName || fullName.length > 100) {
      throw new AdminAuthError("verification", "Enter a full name of no more than 100 characters.");
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) {
      throw new AdminAuthError("verification", "Enter a valid customer email address.");
    }
    const profileFields = {
      phone: String(profile.phone || "").trim(),
      country: String(profile.country || "").trim(),
      state: String(profile.state || "").trim(),
      city: String(profile.city || "").trim(),
      postal_code: String(profile.postal_code || "").trim(),
      residential_address: String(profile.residential_address || "").trim()
    };
    for (const [field, value] of Object.entries(profileFields)) {
      if (value.length > (field === "residential_address" ? 160 : 200)) {
        throw new AdminAuthError("verification", `The ${field.replaceAll("_", " ")} is too long.`);
      }
    }

    if (typeof password !== "string" || password.length < 8 || password.length > 72) {
      throw new AdminAuthError("verification", "Temporary password must be between 8 and 72 characters.");
    }

    const { data, error } = await invokeProvisioningFunction({
      operation: "create-customer",
      customer_id: id,
      email,
      password,
      full_name: fullName,
      ...profileFields
    });
    if (error) {
      let message = error.message || "Customer account creation failed.";
      const response = error.context;
      const status = error.status || (response && response.status);
      if (response && typeof response.clone === "function") {
        try {
          const body = await response.clone().json();
          message = body.error || body.message || message;
        } catch (parseError) {
          message = error.message || "Customer account creation failed.";
        }
      }
      throw new AdminAuthError(
        status === 409 ? "duplicate_customer" : "verification",
        message
      );
    }
    if (!data || data.success !== true || data.operation !== "create-customer" || data.customer_id !== id) {
      throw new AdminAuthError("verification", "The customer account creation could not be confirmed.");
    }
    return data;
  }

  async function inviteCustomer(customerId, email) {
    const id = validateCustomerId(customerId);
    await requireMotherAdmin();
    const normalizedEmail = typeof email === "string" ? email.trim().toLowerCase() : "";
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
      throw new AdminAuthError("verification", "Enter a valid customer email address.");
    }

    const { data, error } = await invokeProvisioningFunction({
      operation: "invite-customer",
      email: normalizedEmail,
      customer_id: id
    });
    if (error) {
      let message = error.message || "The invitation request failed.";
      const response = error.context;
      if (response && typeof response.clone === "function") {
        try {
          const body = await response.clone().json();
          message = body.error || body.message || message;
        } catch (parseError) {
          message = error.message || "The invitation request failed.";
        }
      }
      throw new AdminAuthError("invitation", message);
    }
    if (!data || data.success !== true || data.operation !== "invite-customer") {
      throw new AdminAuthError("invitation", "The customer record exists, but the invitation was not confirmed.");
    }
    return data;
  }

  async function requireMotherAdmin() {
    const session = await validateCurrentSession();
    if (!session || session.role !== "mother_admin") {
      throw new AdminAuthError("membership", "Only the Mother Admin can manage customer accounts.");
    }
    return session;
  }

  async function requireCustomerProfileManager(customerId) {
    const session = await validateCurrentSession();
    if (!session || !["mother_admin", "child_admin"].includes(session.role)) {
      throw new AdminAuthError("membership", "An authenticated administrator session is required to manage customer profiles.");
    }
    if (session.role === "child_admin" && session.customerId !== customerId) {
      throw new AdminAuthError("membership", "Child Admins may manage only their assigned customer profile.");
    }
    return session;
  }

  function validateCustomerId(customerId) {
    if (typeof customerId !== "string" || !customerId.trim() || customerId.length > 128) {
      throw new AdminAuthError("verification", "A valid customer ID is required.");
    }
    return customerId.trim();
  }

  const profileImageBucket = "crestbank-profile-pictures";
  const profileImageMaxSize = 5 * 1024 * 1024;
  const profileImageTypes = {
    "image/jpeg": { extension: "jpg", signature: (bytes) => bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff },
    "image/png": { extension: "png", signature: (bytes) => [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].every((byte, index) => bytes[index] === byte) },
    "image/webp": { extension: "webp", signature: (bytes) => String.fromCharCode(...bytes.slice(0, 4)) === "RIFF" && String.fromCharCode(...bytes.slice(8, 12)) === "WEBP" }
  };
  const profileImagePathPattern = /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}\/[0-9a-f]{32}\.(jpg|jpeg|png|webp)$/;

  async function validateCustomerProfileImage(customerId, file) {
    const id = validateCustomerId(customerId);
    await requireCustomerProfileManager(id);
    if (!/^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/.test(id)) {
      throw new AdminAuthError("verification", "This customer ID cannot be used as a secure profile-image folder.");
    }
    if (!file || !profileImageTypes[file.type] || file.size <= 0 || file.size > profileImageMaxSize) {
      throw new AdminAuthError("verification", "Choose a PNG, JPEG, or WebP image no larger than 5 MB.");
    }

    let header;
    try {
      header = new Uint8Array(await file.slice(0, 12).arrayBuffer());
    } catch (error) {
      throw new AdminAuthError("verification", "The selected image could not be read.");
    }
    if (!profileImageTypes[file.type].signature(header)) {
      throw new AdminAuthError("verification", "The selected file contents do not match its image type.");
    }

    if (typeof window.createImageBitmap !== "function") {
      throw new AdminAuthError("verification", "This browser cannot validate image files. Try a current browser.");
    }
    let bitmap;
    try {
      bitmap = await window.createImageBitmap(file);
      if (!bitmap.width || !bitmap.height || bitmap.width > 8192 || bitmap.height > 8192) {
        throw new Error("Unsupported image dimensions.");
      }
    } catch (error) {
      throw new AdminAuthError("verification", "The selected image is invalid or has unsupported dimensions.");
    } finally {
      if (bitmap) bitmap.close();
    }
    return profileImageTypes[file.type].extension;
  }

  async function getCustomerProfilePictureUrl(customerId, path) {
    const id = validateCustomerId(customerId);
    await requireCustomerProfileManager(id);
    if (!path) return null;
    if (typeof path !== "string" || !profileImagePathPattern.test(path) || path.split("/")[0] !== id) {
      throw new AdminAuthError("verification", "The saved profile image path is invalid.");
    }
    const client = await supabaseClientPromise;
    const { data, error } = await client.storage
      .from(profileImageBucket)
      .createSignedUrl(path, 86400);
    if (error || !data?.signedUrl) {
      throw new AdminAuthError(
        "verification",
        `Customer profile picture could not be loaded: ${error?.message || "Supabase Storage request failed."}`
      );
    }
    return data.signedUrl;
  }

  function createProfileImageName() {
    if (window.crypto && typeof window.crypto.randomUUID === "function") {
      return window.crypto.randomUUID().replaceAll("-", "");
    }
    if (window.crypto && typeof window.crypto.getRandomValues === "function") {
      return Array.from(window.crypto.getRandomValues(new Uint8Array(16)))
        .map((byte) => byte.toString(16).padStart(2, "0"))
        .join("");
    }
    throw new AdminAuthError("verification", "Secure profile-image naming is unavailable in this browser.");
  }

  async function saveCustomerProfile(customerId, changes, imageFile = null) {
    const id = validateCustomerId(customerId);
    await requireCustomerProfileManager(id);
    if (!imageFile) return updateCustomerProfile(id, changes);

    const extension = await validateCustomerProfileImage(id, imageFile);
    const client = await supabaseClientPromise;
    const filePath = `${id}/${createProfileImageName()}.${extension}`;
    const { error: uploadError } = await client.storage
      .from(profileImageBucket)
      .upload(filePath, imageFile, {
        cacheControl: "3600",
        contentType: imageFile.type,
        upsert: false
      });
    if (uploadError) {
      throw new AdminAuthError(
        "verification",
        `Customer profile picture could not be uploaded: ${uploadError.message || "Supabase Storage request failed."}`
      );
    }

    let profile;
    try {
      profile = await updateCustomerProfile(id, {
        ...changes,
        profile_picture_path: filePath
      });
    } catch (error) {
      const { error: cleanupError } = await client.storage
        .from(profileImageBucket)
        .remove([filePath]);
      if (cleanupError) {
        throw new AdminAuthError(
          "verification",
          `${error.message || "Profile changes could not be saved."} The unused uploaded image could not be removed; contact the account owner for cleanup.`
        );
      }
      throw error;
    }

    const previousPath = profile.previous_profile_picture_path;
    if (previousPath && previousPath !== filePath
      && profileImagePathPattern.test(previousPath)
      && previousPath.split("/")[0] === id) {
      const { error: cleanupError } = await client.storage
        .from(profileImageBucket)
        .remove([previousPath]);
      if (cleanupError) {
        profile.pictureCleanupWarning =
          "Profile changes were saved, but the previous image could not be removed.";
      }
    }
    delete profile.previous_profile_picture_path;
    return profile;
  }

  async function getAssignedCustomerProfile(customerId) {
    const id = validateCustomerId(customerId);
    await requireCustomerProfileManager(id);
    const client = await supabaseClientPromise;
    const [accountResult, profileResult] = await Promise.all([
      client
        .from("customer_accounts")
        .select("id, is_active, deleted_at")
        .eq("id", id)
        .maybeSingle(),
      client
        .from("customer_profiles")
        .select("customer_id, full_name, email, phone, country, state, city, postal_code, residential_address, profile_picture_path, created_at, updated_at, deleted_at")
        .eq("customer_id", id)
        .maybeSingle()
    ]);
    const failedResult = [accountResult, profileResult].find(({ error }) => error);
    if (failedResult) {
      throw new AdminAuthError(
        "verification",
        `Assigned customer data could not be loaded: ${failedResult.error.message || "Supabase request failed."}`
      );
    }
    if (!accountResult.data || !accountResult.data.is_active || accountResult.data.deleted_at
      || !profileResult.data || profileResult.data.deleted_at) {
      throw new AdminAuthError("membership", "The assigned customer account or profile is inactive, deleted, or unavailable.");
    }
    return { account: accountResult.data, profile: profileResult.data };
  }

  async function getChildAdminAssignment() {
    await requireMotherAdmin();
    const client = await supabaseClientPromise;
    const { data, error } = await client
      .from("admin_memberships")
      .select("user_id, role, customer_id, is_active, session_valid_after")
      .eq("role", "child_admin")
      .is("deleted_at", null)
      .maybeSingle();
    if (error) {
      throw new AdminAuthError(
        "verification",
        `Child Admin assignment could not be loaded: ${error.message || "Supabase request failed."}`
      );
    }
    return data;
  }

  async function setChildAdminAssignment(customerId) {
    const id = validateCustomerId(customerId);
    await requireMotherAdmin();
    const client = await supabaseClientPromise;
    const { error } = await client.rpc("set_child_admin", {
      p_customer_id: id,
      p_is_active: true
    });
    if (error) {
      throw new AdminAuthError(
        "verification",
        `Child Admin assignment could not be saved: ${error.message || "Supabase request failed."}`
      );
    }
  }

  async function requireNotificationManager(customerId) {
    const session = await validateCurrentSession();
    if (!session || !["mother_admin", "child_admin"].includes(session.role)) {
      throw new AdminAuthError("membership", "An authenticated administrator session is required to manage notifications.");
    }
    if (session.role === "child_admin" && session.customerId !== customerId) {
      throw new AdminAuthError("membership", "Child Admins may manage notifications only for their assigned customer.");
    }
    return session;
  }

  function isMissingNotificationReadsTable(error) {
    const message = String(error?.message || "").toLowerCase();
    return error?.code === "42P01"
      || error?.code === "PGRST205"
      || (/notification_reads/.test(message)
        && (/could not find|does not exist|not found/.test(message)));
  }

  async function listManagedCustomerNotifications(customerId) {
    const id = validateCustomerId(customerId);
    await requireNotificationManager(id);
    const client = await supabaseClientPromise;
    const [notificationsResult, readsResult, eventsResult] = await Promise.all([
      client
        .from("notifications")
        .select("id, customer_id, title, message, created_at, updated_at")
        .eq("customer_id", id)
        .is("deleted_at", null)
        .order("created_at", { ascending: false }),
      client
        .from("notification_reads")
        .select("notification_id, read_at")
        .eq("customer_id", id),
      client
        .from("notification_events")
        .select("notification_id, customer_id, action, title_snapshot, message_snapshot, actor_user_id, occurred_at")
        .eq("customer_id", id)
        .order("occurred_at", { ascending: false })
    ]);
    const readStateAvailable = !readsResult.error;
    const failedResult = [notificationsResult, eventsResult].find(({ error }) => error);
    if (readsResult.error && !isMissingNotificationReadsTable(readsResult.error)) {
      throw new AdminAuthError(
        "verification",
        `Customer notification read status could not be loaded: ${readsResult.error.message || "Supabase request failed."}`
      );
    }
    if (failedResult) {
      throw new AdminAuthError(
        "verification",
        `Customer notifications could not be loaded: ${failedResult.error.message || "Supabase request failed."}`
      );
    }
    const readsByNotification = new Map(
      (readStateAvailable ? readsResult.data || [] : [])
        .map((record) => [record.notification_id, record.read_at])
    );
    return {
      notifications: (notificationsResult.data || []).map((notification) => ({
        ...notification,
        read_at: readsByNotification.get(notification.id) || null,
        read_state_available: readStateAvailable
      })),
      readStateAvailable,
      history: eventsResult.data || []
    };
  }

  async function saveManagedCustomerNotification(customerId, notificationId, content) {
    const id = validateCustomerId(customerId);
    await requireNotificationManager(id);
    const title = typeof content?.title === "string" ? content.title.trim() : "";
    const message = typeof content?.message === "string" ? content.message.trim() : "";
    if (!title || title.length > 80 || !message || message.length > 500) {
      throw new AdminAuthError("verification", "Enter a notification title (up to 80 characters) and message (up to 500 characters).");
    }
    const client = await supabaseClientPromise;
    const result = notificationId
      ? await client
        .from("notifications")
        .update({ title, message })
        .eq("id", notificationId)
        .eq("customer_id", id)
        .is("deleted_at", null)
        .select("id, customer_id, title, message, created_at, updated_at")
        .maybeSingle()
      : await client
        .from("notifications")
        .insert({ customer_id: id, title, message })
        .select("id, customer_id, title, message, created_at, updated_at")
        .maybeSingle();
    if (result.error) {
      throw new AdminAuthError(
        "verification",
        `Notification could not be saved: ${result.error.message || "Supabase request failed."}`
      );
    }
    if (!result.data) {
      throw new AdminAuthError("verification", "The notification could not be saved because it is no longer available.");
    }
    return result.data;
  }

  async function deleteManagedCustomerNotification(customerId, notificationId) {
    const id = validateCustomerId(customerId);
    await requireNotificationManager(id);
    if (typeof notificationId !== "string" || !notificationId.trim()) {
      throw new AdminAuthError("verification", "A valid notification ID is required.");
    }
    const client = await supabaseClientPromise;
    const { data, error } = await client
      .from("notifications")
      .update({ deleted_at: new Date().toISOString() })
      .eq("id", notificationId.trim())
      .eq("customer_id", id)
      .is("deleted_at", null)
      .select("id")
      .maybeSingle();
    if (error) {
      throw new AdminAuthError(
        "verification",
        `Notification could not be deleted: ${error.message || "Supabase request failed."}`
      );
    }
    if (!data) {
      throw new AdminAuthError("verification", "The notification is no longer available.");
    }
  }

  async function requireCardRequestManager(customerId = null) {
    const session = await validateCurrentSession();
    if (!session || !["mother_admin", "child_admin"].includes(session.role)) {
      throw new AdminAuthError("membership", "An authenticated administrator session is required to manage card requests.");
    }
    if (session.role === "child_admin"
      && (!session.customerId || (customerId !== null && session.customerId !== customerId))) {
      throw new AdminAuthError("membership", "Child Admins may manage card requests only for their assigned customer.");
    }
    return session;
  }

  async function listManagedCardRequests() {
    const session = await requireCardRequestManager();
    const client = await supabaseClientPromise;
    let requestQuery = client
      .from("card_requests")
      .select("id, customer_id, card_type, credit_limit, employment_status, monthly_income, country, residential_address, customer_email, status, created_at, updated_at")
      .is("deleted_at", null)
      .order("created_at", { ascending: false });
    if (session.role === "child_admin") requestQuery = requestQuery.eq("customer_id", session.customerId);
    const { data: requests, error: requestError } = await requestQuery;
    if (requestError) {
      throw new AdminAuthError("verification", `Card requests could not be loaded: ${requestError.message || "Supabase request failed."}`);
    }
    if (!requests?.length) return [];
    const requestIds = requests.map((request) => request.id);
    const customerIds = Array.from(new Set(requests.map((request) => request.customer_id)));
    const [eventsResult, profilesResult] = await Promise.all([
      client
        .from("card_request_events")
        .select("card_request_id, customer_id, status, description, occurred_at")
        .in("card_request_id", requestIds)
        .order("occurred_at", { ascending: false }),
      client
        .from("customer_profiles")
        .select("customer_id, full_name")
        .in("customer_id", customerIds)
        .is("deleted_at", null)
    ]);
    if (eventsResult.error || profilesResult.error) {
      const error = eventsResult.error || profilesResult.error;
      throw new AdminAuthError("verification", `Card request details could not be loaded: ${error.message || "Supabase request failed."}`);
    }
    const historyByRequest = new Map();
    (eventsResult.data || []).forEach((entry) => {
      const history = historyByRequest.get(entry.card_request_id) || [];
      history.push(entry);
      historyByRequest.set(entry.card_request_id, history);
    });
    const namesByCustomer = new Map(
      (profilesResult.data || []).map((profile) => [profile.customer_id, profile.full_name])
    );
    return requests.map((request) => ({
      ...request,
      customer_name: namesByCustomer.get(request.customer_id) || "",
      history: historyByRequest.get(request.id) || []
    }));
  }

  async function updateManagedCardRequest(customerId, requestId, status) {
    const id = validateCustomerId(customerId);
    await requireCardRequestManager(id);
    if (typeof requestId !== "string" || !requestId.trim()
      || !["reviewing", "approved", "rejected"].includes(status)) {
      throw new AdminAuthError("verification", "Choose a valid card request and review status.");
    }
    const client = await supabaseClientPromise;
    const { data: current, error: currentError } = await client
      .from("card_requests")
      .select("id, card_type, status")
      .eq("id", requestId.trim())
      .eq("customer_id", id)
      .is("deleted_at", null)
      .maybeSingle();
    if (currentError) {
      throw new AdminAuthError("verification", `Card request could not be verified: ${currentError.message || "Supabase request failed."}`);
    }
    if (!current) throw new AdminAuthError("verification", "The card request is no longer available.");
    const allowedTransitions = current.status === "pending"
      ? ["reviewing", "approved", "rejected"]
      : current.status === "reviewing"
        ? ["approved", "rejected"]
        : [];
    if (!allowedTransitions.includes(status)) {
      throw new AdminAuthError("verification", `A request in ${current.status} status cannot be changed to ${status}.`);
    }
    const { data, error } = await client
      .from("card_requests")
      .update({ status })
      .eq("id", requestId.trim())
      .eq("customer_id", id)
      .is("deleted_at", null)
      .select("id, status, updated_at")
      .maybeSingle();
    if (error) {
      throw new AdminAuthError("verification", `Card request decision could not be saved: ${error.message || "Supabase request failed."}`);
    }
    if (!data) throw new AdminAuthError("verification", "The card request decision was not saved.");
    if (status === "approved" || status === "rejected") {
      const decision = status === "approved" ? "approved" : "declined";
      const { error: notificationError } = await client
        .from("notifications")
        .insert({
          customer_id: id,
          title: `Card request ${decision}`,
          message: `Your ${current.card_type} card request has been ${decision}.`
        });
      if (notificationError) {
        throw new AdminAuthError(
          "verification",
          `The request was updated, but its customer notification could not be created: ${notificationError.message || "Supabase request failed."}`
        );
      }
    }
    return data;
  }

  async function listCustomerAccounts() {
    const client = await supabaseClientPromise;
    await requireMotherAdmin();

    const [accountsResult, profilesResult, linksResult] = await Promise.all([
      client
        .from("customer_accounts")
        .select("id, is_active, deleted_at, created_at, updated_at")
        .is("deleted_at", null)
        .order("created_at", { ascending: false }),
      client
        .from("customer_profiles")
        .select("customer_id, full_name, email, phone, country, state, city, postal_code, residential_address, profile_picture_path, created_at, updated_at, deleted_at")
        .is("deleted_at", null),
      client
        .from("customer_auth_links")
        .select("customer_id, deleted_at")
        .is("deleted_at", null)
    ]);

    const failedResult = [accountsResult, profilesResult, linksResult].find(({ error }) => error);
    if (failedResult) {
      throw new AdminAuthError(
        "verification",
        failedResult.error.message || "Customer records could not be loaded."
      );
    }

    const profilesByCustomer = new Map(
      (profilesResult.data || []).map((profile) => [profile.customer_id, profile])
    );
    const linkedCustomers = new Set((linksResult.data || []).map((link) => link.customer_id));

    return (accountsResult.data || []).map((account) => ({
      ...account,
      profile: profilesByCustomer.get(account.id) || null,
      hasLinkedAuth: linkedCustomers.has(account.id)
    }));
  }

  async function getManagedCustomerSupport(customerId) {
    const id = validateCustomerId(customerId);
    await requireCustomerProfileManager(id);
    const client = await supabaseClientPromise;
    const { data, error } = await client
      .from("customer_support")
      .select("customer_id, email, phone, updated_at")
      .eq("customer_id", id)
      .is("deleted_at", null)
      .maybeSingle();
    if (error) {
      throw new AdminAuthError(
        "verification",
        `Customer support contacts could not be loaded: ${error.message || "Supabase request failed."}`
      );
    }
    return data || { customer_id: id, email: "", phone: "" };
  }

  async function saveManagedCustomerSupport(customerId, contacts) {
    const id = validateCustomerId(customerId);
    await requireCustomerProfileManager(id);
    if (!contacts || typeof contacts !== "object") {
      throw new AdminAuthError("verification", "Valid customer support contacts are required.");
    }
    const email = typeof contacts.email === "string" ? contacts.email.trim().toLowerCase() : "";
    const phone = typeof contacts.phone === "string" ? contacts.phone.trim() : "";
    if (email && (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254)) {
      throw new AdminAuthError("verification", "Enter a valid support email address.");
    }
    if (phone.length > 40) {
      throw new AdminAuthError("verification", "Support phone number must be no more than 40 characters.");
    }
    if (!email && !phone) {
      throw new AdminAuthError("verification", "Enter at least a support email or phone number.");
    }

    const client = await supabaseClientPromise;
    const { data: existing, error: existingError } = await client
      .from("customer_support")
      .select("customer_id, deleted_at")
      .eq("customer_id", id)
      .maybeSingle();
    if (existingError) {
      throw new AdminAuthError(
        "verification",
        `Customer support contacts could not be checked before saving: ${existingError.message || "Supabase request failed."}`
      );
    }

    let result;
    if (existing) {
      if (existing.deleted_at !== null) {
        throw new AdminAuthError(
          "verification",
          "This customer's support record is deleted and cannot be edited directly."
        );
      }
      result = await client
        .from("customer_support")
        .update({ email, phone })
        .eq("customer_id", id)
        .is("deleted_at", null)
        .select("customer_id, email, phone, updated_at")
        .maybeSingle();
    } else {
      result = await client
        .from("customer_support")
        .insert({ customer_id: id, email, phone })
        .select("customer_id, email, phone, updated_at")
        .maybeSingle();
    }
    if (result.error) {
      throw new AdminAuthError(
        "verification",
        `Customer support contacts could not be saved: ${result.error.message || "Supabase request failed."}`
      );
    }
    if (!result.data) {
      throw new AdminAuthError(
        "verification",
        "Customer support contacts were not saved because the record is no longer available."
      );
    }
    const data = result.data;
    return data;
  }

  async function updateCustomerProfile(customerId, changes) {
    const id = validateCustomerId(customerId);
    await requireCustomerProfileManager(id);
    if (!changes || typeof changes !== "object") {
      throw new AdminAuthError("verification", "Valid profile changes are required.");
    }

    const fullName = typeof changes.full_name === "string" ? changes.full_name.trim() : "";
    if (!fullName || fullName.length > 100) {
      throw new AdminAuthError("verification", "Enter a full name of no more than 100 characters.");
    }
    if (typeof changes.email !== "string" || !changes.email.trim()) {
      throw new AdminAuthError("verification", "A valid profile email is required.");
    }
    const email = changes.email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) {
      throw new AdminAuthError("verification", "Enter a valid email address.");
    }

    const client = await supabaseClientPromise;
    const { data: currentProfile, error: currentProfileError } = await client
      .from("customer_profiles")
      .select("email, profile_picture_path")
      .eq("customer_id", id)
      .is("deleted_at", null)
      .maybeSingle();
    if (currentProfileError) {
      throw new AdminAuthError("verification", currentProfileError.message);
    }
    if (!currentProfile) {
      throw new AdminAuthError("verification", "The active customer profile could not be found.");
    }
    if (email !== currentProfile.email.trim().toLowerCase()) {
      await changeCustomerLoginEmail(id, email);
    }

    const profileChanges = {
      email,
      full_name: fullName,
      phone: String(changes.phone || "").trim(),
      country: String(changes.country || "").trim(),
      state: String(changes.state || "").trim(),
      city: String(changes.city || "").trim(),
      postal_code: String(changes.postal_code || "").trim(),
      residential_address: String(changes.residential_address || "").trim()
    };
    if (Object.prototype.hasOwnProperty.call(changes, "profile_picture_path")) {
      const picturePath = changes.profile_picture_path;
      if (picturePath !== null
        && (typeof picturePath !== "string"
          || !profileImagePathPattern.test(picturePath)
          || picturePath.split("/")[0] !== id)) {
        throw new AdminAuthError("verification", "The profile picture path is invalid for this customer.");
      }
      profileChanges.profile_picture_path = picturePath;
    }
    for (const [field, value] of Object.entries(profileChanges)) {
      if (value.length > (field === "residential_address" ? 160 : 200)) {
        throw new AdminAuthError("verification", `The ${field.replaceAll("_", " ")} is too long.`);
      }
    }

    await requireCustomerProfileManager(id);
    const { data, error } = await client
      .from("customer_profiles")
      .update(profileChanges)
      .eq("customer_id", id)
      .is("deleted_at", null)
      .select("customer_id, full_name, email, phone, country, state, city, postal_code, residential_address, profile_picture_path, created_at, updated_at, deleted_at")
      .maybeSingle();
    if (error) {
      throw new AdminAuthError("verification", error.message || "The profile could not be saved.");
    }
    if (!data) {
      throw new AdminAuthError("verification", "The profile could not be saved because it is no longer available.");
    }
    data.previous_profile_picture_path = currentProfile.profile_picture_path;
    return data;
  }

  async function setCustomerActive(customerId, isActive) {
    const id = validateCustomerId(customerId);
    if (typeof isActive !== "boolean") {
      throw new AdminAuthError("verification", "A valid account status is required.");
    }

    const client = await supabaseClientPromise;
    const session = await requireMotherAdmin();
    if (session.customerId && session.customerId === id) {
      throw new AdminAuthError("membership", "You cannot change the status of your own administrator account.");
    }

    const { error } = await client.rpc("set_customer_active", {
      p_customer_id: id,
      p_is_active: isActive
    });
    if (error) {
      throw new AdminAuthError("verification", error.message || "The customer account status could not be changed.");
    }
  }

  async function listCustomerBalances(customerId) {
    const id = validateCustomerId(customerId);
    await requireFinancialReadAccess(id);

    const client = await supabaseClientPromise;
    const { data, error } = await client
      .from("account_balances")
      .select("customer_id, currency, balance, updated_at")
      .eq("customer_id", id);
    if (error) {
      throw new AdminAuthError(
        "verification",
        `Customer balances could not be loaded from account_balances: ${error.message || "Supabase request failed."}`
      );
    }
    return (data || []).filter((row) => row.customer_id === id);
  }

  function logBalanceDiagnostic(stage, details, level = "info") {
    const logger = console[level] || console.info;
    logger.call(console, `[CrestBank Add Balance] ${stage}`, details);
  }

  function balanceErrorDiagnostic(error) {
    return {
      code: safeDiagnosticText(error?.code || ""),
      message: safeDiagnosticText(error?.message || "Supabase request failed.")
    };
  }

  function makeUnconfirmedBalanceResult(customerId, amount, description, effectiveDate, requestId, adjustmentId, confirmationError) {
    const adjustmentReference = typeof adjustmentId === "string" && adjustmentId.trim()
      ? adjustmentId.trim()
      : null;
    const reference = adjustmentReference || requestId;
    const errorMessage = confirmationError?.message
      || String(confirmationError || "The confirmation query returned no matching record.");
    logBalanceDiagnostic("confirmation-failed-after-successful-rpc", {
      customerId,
      reference,
      error: balanceErrorDiagnostic(confirmationError)
    }, "error");
    return {
      submitted: true,
      confirmed: false,
      customer_id: customerId,
      adjustment_id: adjustmentReference,
      confirmation_reference: reference,
      confirmation_error: safeDiagnosticText(errorMessage),
      amount,
      effectiveDate,
      description
    };
  }

  async function confirmBalanceAdditionFromActivity(
    client,
    customerId,
    amount,
    description,
    effectiveDate,
    requestId
  ) {
    const reference = `balance-add:${requestId}`;
    logBalanceDiagnostic("activity-verification-started", {
      table: "account_activity",
      customerId,
      reference,
      filters: "customer_id, reference, deleted_at IS NULL"
    });
    const { data: activity, error: activityError } = await client
      .from("account_activity")
      .select("id, customer_id, activity_type, direction, amount, currency, description, reference, status, occurred_at")
      .eq("customer_id", customerId)
      .eq("reference", reference)
      .is("deleted_at", null)
      .maybeSingle();
    if (activityError) {
      logBalanceDiagnostic("activity-verification-error", {
        customerId,
        reference,
        error: balanceErrorDiagnostic(activityError)
      }, "error");
      throw new AdminAuthError(
        "verification",
        `The balance request response was uncertain, and its activity could not be verified: ${activityError.message || "Supabase request failed."}`
      );
    }
    if (!activity) {
      logBalanceDiagnostic("activity-verification-result", { customerId, reference, found: false });
      return null;
    }

    const occurredAt = new Date(activity.occurred_at);
    const activityMatchesRequest = activity.customer_id === customerId
      && activity.activity_type === "other"
      && activity.direction === "incoming"
      && Number.isFinite(Number(activity.amount))
      && Math.round(Number(activity.amount) * 100) === Math.round(amount * 100)
      && activity.description === description
      && activity.reference === reference
      && activity.status === "completed"
      && Number.isFinite(occurredAt.getTime())
      && occurredAt.toISOString().slice(0, 10) === effectiveDate;
    logBalanceDiagnostic("activity-verification-result", {
      customerId,
      reference,
      found: true,
      matchesRequest: activityMatchesRequest,
      activityId: activity.id
    });
    if (!activityMatchesRequest) {
      throw new AdminAuthError(
        "verification",
        "The balance request ID is associated with a different activity record. The balance was not resubmitted."
      );
    }

    logBalanceDiagnostic("balance-verification-started", {
      table: "account_balances",
      customerId,
      filters: "customer_id",
      columns: "customer_id, currency, balance"
    });
    const { data: balanceRecord, error: balanceError } = await client
      .from("account_balances")
      .select("customer_id, currency, balance")
      .eq("customer_id", customerId)
      .maybeSingle();
    logBalanceDiagnostic(balanceError ? "balance-verification-error" : "balance-verification-result", {
      customerId,
      found: Boolean(balanceRecord),
      valid: Boolean(balanceRecord
        && balanceRecord.customer_id === customerId
        && Number.isFinite(Number(balanceRecord.balance))
        && typeof balanceRecord.currency === "string"),
      error: balanceError ? balanceErrorDiagnostic(balanceError) : null
    }, balanceError ? "error" : "info");
    if (balanceError || !balanceRecord || balanceRecord.customer_id !== customerId
      || !Number.isFinite(Number(balanceRecord.balance))
      || typeof balanceRecord.currency !== "string") {
      throw new AdminAuthError(
        "verification",
        `The matching activity exists, but the updated balance could not be verified: ${balanceError?.message || "No valid balance record was returned."}`
      );
    }
    return {
      success: true,
      duplicate: true,
      customer_id: customerId,
      balance: Number(balanceRecord.balance),
      currency: balanceRecord.currency,
      activity_id: activity.id,
      confirmed_from_activity: true
    };
  }

  async function confirmBalanceAdditionFromAdjustmentId(
    client,
    customerId,
    adjustmentId,
    amount,
    description,
    effectiveDate
  ) {
    const id = typeof adjustmentId === "string" ? adjustmentId.trim() : "";
    if (!id) {
      throw new AdminAuthError(
        "verification",
        "The balance RPC returned an empty adjustment ID; its result could not be verified."
      );
    }

    logBalanceDiagnostic("adjustment-verification-started", {
      table: "balance_adjustments",
      customerId,
      adjustmentId: id,
      filters: "id, customer_id",
      columns: "id, customer_id, adjustment_type, amount, effective_date, description"
    });
    const { data: adjustment, error: adjustmentError } = await client
      .from("balance_adjustments")
      .select("id, customer_id, adjustment_type, amount, effective_date, description")
      .eq("id", id)
      .eq("customer_id", customerId)
      .maybeSingle();
    logBalanceDiagnostic(adjustmentError ? "adjustment-verification-error" : "adjustment-verification-result", {
      customerId,
      adjustmentId: id,
      found: Boolean(adjustment),
      error: adjustmentError ? balanceErrorDiagnostic(adjustmentError) : null
    }, adjustmentError ? "error" : "info");
    if (adjustmentError || !adjustment) {
      throw new AdminAuthError(
        "verification",
        `The balance RPC returned an adjustment ID, but its saved audit record could not be verified: ${adjustmentError?.message || "No matching adjustment was found."}`
      );
    }

    if (adjustment.customer_id !== customerId
      || adjustment.adjustment_type !== "addition"
      || !Number.isFinite(Number(adjustment.amount))
      || Math.round(Number(adjustment.amount) * 100) !== Math.round(amount * 100)
      || adjustment.description !== description
      || adjustment.effective_date !== effectiveDate) {
      throw new AdminAuthError(
        "verification",
        "The balance RPC returned an adjustment for different request details. The balance was not resubmitted."
      );
    }

    logBalanceDiagnostic("balance-verification-started", {
      table: "account_balances",
      customerId,
      filters: "customer_id",
      columns: "customer_id, currency, balance"
    });
    const { data: balanceRecord, error: balanceError } = await client
      .from("account_balances")
      .select("customer_id, currency, balance")
      .eq("customer_id", customerId)
      .maybeSingle();
    logBalanceDiagnostic(balanceError ? "balance-verification-error" : "balance-verification-result", {
      customerId,
      found: Boolean(balanceRecord),
      valid: Boolean(balanceRecord
        && balanceRecord.customer_id === customerId
        && Number.isFinite(Number(balanceRecord.balance))
        && typeof balanceRecord.currency === "string"),
      error: balanceError ? balanceErrorDiagnostic(balanceError) : null
    }, balanceError ? "error" : "info");
    if (balanceError || !balanceRecord || balanceRecord.customer_id !== customerId
      || !Number.isFinite(Number(balanceRecord.balance))
      || typeof balanceRecord.currency !== "string") {
      throw new AdminAuthError(
        "verification",
        `The adjustment is saved, but the updated balance could not be verified: ${balanceError?.message || "No valid balance record was returned."}`
      );
    }

    return {
      success: true,
      adjustment_id: adjustment.id,
      customer_id: customerId,
      balance: Number(balanceRecord.balance),
      currency: balanceRecord.currency,
      confirmed_from_adjustment: true
    };
  }

  async function addCustomerBalance(customerId, amount, description, effectiveDate, requestId) {
    const id = validateCustomerId(customerId);
    await requireCustomerProfileManager(id);

    const numericAmount = Number(amount);
    if (!Number.isFinite(numericAmount)
      || numericAmount <= 0
      || numericAmount > 1000000000000
      || Math.round(numericAmount * 100) / 100 !== numericAmount) {
      throw new AdminAuthError("verification", "Enter an amount greater than zero with no more than two decimal places.");
    }

    const normalizedDescription = typeof description === "string" && description.trim()
      ? description.trim()
      : "Simulated balance addition";
    if (normalizedDescription.length > 200) {
      throw new AdminAuthError("verification", "Description must be no more than 200 characters.");
    }

    const effectiveDateObject = typeof effectiveDate === "string"
      ? new Date(`${effectiveDate}T00:00:00.000Z`)
      : null;
    if (typeof effectiveDate !== "string"
      || !/^\d{4}-\d{2}-\d{2}$/.test(effectiveDate)
      || !effectiveDateObject
      || !Number.isFinite(effectiveDateObject.getTime())
      || effectiveDateObject.toISOString().slice(0, 10) !== effectiveDate) {
      throw new AdminAuthError("verification", "Choose a valid transaction date.");
    }
    if (typeof requestId !== "string"
      || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(requestId)) {
      throw new AdminAuthError("verification", "A valid submission identifier is required. Please retry.");
    }

    const client = await supabaseClientPromise;
    const { data, error } = await client.rpc("add_simulated_balance_with_notification", {
      p_customer_id: id,
      p_amount: numericAmount,
      p_description: normalizedDescription,
      p_effective_date: effectiveDate,
      p_request_id: requestId
    });

    const responseLogValue = typeof data === "string"
      ? data
      : data == null
        ? null
        : JSON.stringify(data);
    logBalanceDiagnostic(error ? "rpc-error" : "rpc-response", {
      customerId: id,
      requestId,
      responseType: typeof data,
      responseValue: responseLogValue,
      error: error ? balanceErrorDiagnostic(error) : null
    }, error ? "error" : "info");

    if (error) {
      try {
        const confirmedResult = await confirmBalanceAdditionFromActivity(
          client,
          id,
          numericAmount,
          normalizedDescription,
          effectiveDate,
          requestId
        );
        if (confirmedResult) {
          return {
            ...confirmedResult,
            submitted: true,
            confirmed: true,
            amount: numericAmount,
            effectiveDate,
            description: normalizedDescription
          };
        }
      } catch (confirmationError) {
        logBalanceDiagnostic("rpc-error-confirmation-failed", {
          customerId: id,
          requestId,
          rpcError: balanceErrorDiagnostic(error),
          confirmationError: balanceErrorDiagnostic(confirmationError)
        }, "error");
        throw new AdminAuthError(
          "verification",
          `The balance addition was submitted to Supabase, but confirmation could not be completed. Request reference: ${requestId}. Check the adjustment/activity data in Supabase before retrying. RPC error: ${safeDiagnosticText(error.message || "Supabase request failed.")}`
        );
      }
      throw new AdminAuthError(
        "verification",
        `The balance addition was submitted to Supabase, but confirmation could not be completed. Request reference: ${requestId}. Check the adjustment/activity data in Supabase before retrying. RPC error: ${safeDiagnosticText(error.message || "Supabase request failed.")}`
      );
    }

    if (typeof data === "string") {
      try {
        const confirmedResult = await confirmBalanceAdditionFromAdjustmentId(
          client,
          id,
          data,
          numericAmount,
          normalizedDescription,
          effectiveDate
        );
        return {
          ...confirmedResult,
          submitted: true,
          confirmed: true,
          amount: numericAmount,
          effectiveDate,
          description: normalizedDescription
        };
      } catch (confirmationError) {
        logBalanceDiagnostic("adjustment-id-confirmation-failed", {
          customerId: id,
          adjustmentId: data,
          requestId,
          error: balanceErrorDiagnostic(confirmationError)
        }, "error");
        return {
          submitted: true,
          confirmed: false,
          customer_id: id,
          adjustment_id: data,
          confirmation_reference: data,
          confirmation_error: safeDiagnosticText(confirmationError.message || "The balance addition was submitted but could not be confirmed."),
          amount: numericAmount,
          effectiveDate,
          description: normalizedDescription
        };
      }
    }

    if (!data || data.success !== true || data.customer_id !== id
      || !Number.isFinite(Number(data.balance)) || typeof data.currency !== "string") {
      try {
        const confirmedResult = await confirmBalanceAdditionFromActivity(
          client,
          id,
          numericAmount,
          normalizedDescription,
          effectiveDate,
          requestId
        );
        if (confirmedResult) {
          return {
            ...confirmedResult,
            submitted: true,
            confirmed: true,
            amount: numericAmount,
            effectiveDate,
            description: normalizedDescription
          };
        }
      } catch (confirmationError) {
        logBalanceDiagnostic("json-response-confirmation-failed", {
          customerId: id,
          requestId,
          response: data,
          error: balanceErrorDiagnostic(confirmationError)
        }, "error");
      }
      return {
        submitted: true,
        confirmed: false,
        customer_id: id,
        adjustment_id: data && typeof data.adjustment_id === "string" ? data.adjustment_id : null,
        confirmation_reference: requestId,
        confirmation_error: "The balance addition was submitted, but confirmation could not be completed. The database result is uncertain.",
        amount: numericAmount,
        effectiveDate,
        description: normalizedDescription
      };
    }

    return {
      ...data,
      submitted: true,
      confirmed: true,
      balance: Number(data.balance),
      amount: numericAmount,
      effectiveDate,
      description: normalizedDescription
    };
  }

  async function confirmBalanceSubtractionFromActivity(
    client,
    customerId,
    amount,
    description,
    effectiveDate,
    requestId
  ) {
    const reference = `balance-debit:${requestId}`;
    const { data: activity, error: activityError } = await client
      .from("account_activity")
      .select("id, customer_id, activity_type, direction, amount, currency, description, reference, status, occurred_at")
      .eq("customer_id", customerId)
      .eq("reference", reference)
      .is("deleted_at", null)
      .maybeSingle();
    if (activityError) {
      throw new AdminAuthError(
        "verification",
        `The debit request response was uncertain, and its activity could not be verified: ${activityError.message || "Supabase request failed."}`
      );
    }
    if (!activity) return null;

    const occurredAt = new Date(activity.occurred_at);
    const activityMatchesRequest = activity.customer_id === customerId
      && activity.activity_type === "withdrawal"
      && activity.direction === "outgoing"
      && Number.isFinite(Number(activity.amount))
      && Math.round(Number(activity.amount) * 100) === Math.round(amount * 100)
      && activity.description === description
      && activity.reference === reference
      && activity.status === "completed"
      && Number.isFinite(occurredAt.getTime())
      && occurredAt.toISOString().slice(0, 10) === effectiveDate;
    if (!activityMatchesRequest) {
      throw new AdminAuthError(
        "verification",
        "The request ID is associated with a different debit activity. The balance was not resubmitted."
      );
    }

    const { data: balanceRecord, error: balanceError } = await client
      .from("account_balances")
      .select("customer_id, currency, balance")
      .eq("customer_id", customerId)
      .maybeSingle();
    if (balanceError || !balanceRecord
      || balanceRecord.customer_id !== customerId
      || !Number.isFinite(Number(balanceRecord.balance))
      || typeof balanceRecord.currency !== "string") {
      throw new AdminAuthError(
        "verification",
        `The debit activity exists, but the updated balance could not be verified: ${balanceError?.message || "No valid balance record was returned."}`
      );
    }

    return {
      success: true,
      duplicate: true,
      customer_id: customerId,
      activity_id: activity.id,
      balance: Number(balanceRecord.balance),
      currency: balanceRecord.currency,
      confirmed_from_activity: true
    };
  }

  async function subtractCustomerBalance(customerId, amount, description, effectiveDate, requestId) {
    const id = validateCustomerId(customerId);
    await requireCustomerProfileManager(id);

    const numericAmount = Number(amount);
    if (!Number.isFinite(numericAmount)
      || numericAmount <= 0
      || numericAmount > 1000000000000
      || Math.round(numericAmount * 100) / 100 !== numericAmount) {
      throw new AdminAuthError("verification", "Enter an amount greater than zero with no more than two decimal places.");
    }

    const normalizedDescription = typeof description === "string" && description.trim()
      ? description.trim()
      : "Simulated balance subtraction";
    if (normalizedDescription.length > 200) {
      throw new AdminAuthError("verification", "Description must be no more than 200 characters.");
    }

    const effectiveDateObject = typeof effectiveDate === "string"
      ? new Date(`${effectiveDate}T00:00:00.000Z`)
      : null;
    if (typeof effectiveDate !== "string"
      || !/^\d{4}-\d{2}-\d{2}$/.test(effectiveDate)
      || !effectiveDateObject
      || !Number.isFinite(effectiveDateObject.getTime())
      || effectiveDateObject.toISOString().slice(0, 10) !== effectiveDate) {
      throw new AdminAuthError("verification", "Choose a valid transaction date.");
    }
    if (typeof requestId !== "string"
      || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(requestId)) {
      throw new AdminAuthError("verification", "A valid submission identifier is required. Please retry.");
    }

    const client = await supabaseClientPromise;
    let data;
    let error;
    let thrownError;
    try {
      ({ data, error } = await client.rpc("subtract_simulated_balance_with_notification", {
        p_customer_id: id,
        p_amount: numericAmount,
        p_description: normalizedDescription,
        p_effective_date: effectiveDate,
        p_request_id: requestId
      }));
    } catch (requestError) {
      thrownError = requestError;
    }

    if (thrownError || error) {
      try {
        const confirmedResult = await confirmBalanceSubtractionFromActivity(
          client,
          id,
          numericAmount,
          normalizedDescription,
          effectiveDate,
          requestId
        );
        if (confirmedResult) {
          return {
            ...confirmedResult,
            submitted: true,
            confirmed: true,
            amount: numericAmount,
            effectiveDate,
            description: normalizedDescription
          };
        }
      } catch (confirmationError) {
        logBalanceDiagnostic("debit-rpc-confirmation-failed", {
          customerId: id,
          requestId,
          rpcError: balanceErrorDiagnostic(thrownError || error),
          confirmationError: balanceErrorDiagnostic(confirmationError)
        }, "error");
        if (!thrownError && Number.isInteger(error?.status) && error.status < 500) {
          throw new AdminAuthError(
            "verification",
            `${safeDiagnosticText(error.message || "The subtraction request failed.")} Confirmation query failed: ${safeDiagnosticText(confirmationError.message || "Supabase request failed.")}`
          );
        }
        return {
          submitted: true,
          confirmed: false,
          customer_id: id,
          adjustment_id: requestId,
          confirmation_reference: requestId,
          confirmation_error: safeDiagnosticText(confirmationError.message),
          amount: numericAmount,
          effectiveDate,
          description: normalizedDescription
        };
      }

      if (thrownError || !Number.isInteger(error?.status) || error.status >= 500) {
        return {
          submitted: true,
          confirmed: false,
          customer_id: id,
          adjustment_id: requestId,
          confirmation_reference: requestId,
          confirmation_error: "The subtraction result could not be confirmed.",
          amount: numericAmount,
          effectiveDate,
          description: normalizedDescription
        };
      }
      throw new AdminAuthError(
        "verification",
        safeDiagnosticText(error.message || "The subtraction could not be completed.")
      );
    }

    if (!data || data.success !== true || data.customer_id !== id
      || !Number.isFinite(Number(data.balance))
      || typeof data.currency !== "string"
      || typeof data.activity_id !== "string") {
      try {
        const confirmedResult = await confirmBalanceSubtractionFromActivity(
          client,
          id,
          numericAmount,
          normalizedDescription,
          effectiveDate,
          requestId
        );
        if (confirmedResult) {
          return {
            ...confirmedResult,
            submitted: true,
            confirmed: true,
            amount: numericAmount,
            effectiveDate,
            description: normalizedDescription
          };
        }
      } catch (confirmationError) {
        logBalanceDiagnostic("debit-response-confirmation-failed", {
          customerId: id,
          requestId,
          error: balanceErrorDiagnostic(confirmationError)
        }, "error");
      }
      return {
        submitted: true,
        confirmed: false,
        customer_id: id,
        adjustment_id: typeof data?.adjustment_id === "string" ? data.adjustment_id : requestId,
        confirmation_reference: requestId,
        confirmation_error: "The subtraction was submitted, but confirmation could not be completed.",
        amount: numericAmount,
        effectiveDate,
        description: normalizedDescription
      };
    }

    return {
      ...data,
      submitted: true,
      confirmed: true,
      balance: Number(data.balance),
      amount: numericAmount,
      effectiveDate,
      description: normalizedDescription
    };
  }

  async function requireFinancialReadAccess(customerId) {
    const session = await validateCurrentSession();
    if (!session || !["mother_admin", "child_admin"].includes(session.role)) {
      throw new AdminAuthError("membership", "An authenticated administrator session is required to view customer financial records.");
    }
    if (session.role === "child_admin" && session.customerId !== customerId) {
      throw new AdminAuthError("membership", "Child Admins may view financial records only for their assigned customer.");
    }
    return session;
  }

  async function loadAllRows(query, description) {
    const rows = [];
    const pageSize = 1000;
    for (let offset = 0; ; offset += pageSize) {
      const { data, error } = await query.range(offset, offset + pageSize - 1);
      if (error) {
        throw new AdminAuthError(
          "verification",
          `${description}: ${error.message || "Supabase request failed."}`
        );
      }
      const page = data || [];
      rows.push(...page);
      if (page.length < pageSize) return rows;
    }
  }

  async function getAccessibleBalanceTotals() {
    const session = await validateCurrentSession();
    if (!session || !["mother_admin", "child_admin"].includes(session.role)) {
      throw new AdminAuthError("membership", "An authenticated administrator session is required to view balance totals.");
    }

    const client = await supabaseClientPromise;
    let accountsQuery = client
      .from("customer_accounts")
      .select("id")
      .eq("is_active", true)
      .is("deleted_at", null)
      .order("id", { ascending: true });
    if (session.role === "child_admin") {
      if (!session.customerId) {
        throw new AdminAuthError("membership", "The Child Admin has no assigned customer account.");
      }
      accountsQuery = accountsQuery.eq("id", session.customerId);
    }

    const [accounts, balances] = await Promise.all([
      loadAllRows(accountsQuery, "Valid customer accounts could not be loaded for balance totals"),
      loadAllRows(
        client
          .from("account_balances")
          .select("customer_id, currency, balance")
          .order("customer_id", { ascending: true }),
        "Stored balance totals could not be loaded from account_balances"
      )
    ]);

    const validCustomerIds = new Set(accounts.map((account) => account.id));
    const totalsByCurrency = new Map();
    balances.forEach((row) => {
      if (!validCustomerIds.has(row.customer_id)) return;
      const amount = Number(row.balance);
      if (!Number.isFinite(amount) || typeof row.currency !== "string" || !row.currency.trim()) {
        throw new AdminAuthError("verification", "A stored balance has an invalid amount or currency.");
      }
      const currency = row.currency.trim().toUpperCase();
      totalsByCurrency.set(currency, (totalsByCurrency.get(currency) || 0) + amount);
    });

    if (!totalsByCurrency.has("USD")) totalsByCurrency.set("USD", 0);
    return Array.from(totalsByCurrency, ([currency, balance]) => ({ currency, balance }))
      .sort((left, right) => left.currency.localeCompare(right.currency));
  }

  async function getMotherAdminDashboardStatistics() {
    await requireMotherAdmin();
    const client = await supabaseClientPromise;
    const [customersResult, activeCustomersResult, inactiveCustomersResult, transactionsResult, completedTransactionsResult, pendingCardRequestsResult] = await Promise.all([
      client
        .from("customer_accounts")
        .select("id", { count: "exact", head: true })
        .is("deleted_at", null),
      client
        .from("customer_accounts")
        .select("id", { count: "exact", head: true })
        .eq("is_active", true)
        .is("deleted_at", null),
      client
        .from("customer_accounts")
        .select("id", { count: "exact", head: true })
        .eq("is_active", false)
        .is("deleted_at", null),
      client
        .from("account_activity")
        .select("id", { count: "exact", head: true })
        .is("deleted_at", null),
      client
        .from("account_activity")
        .select("id", { count: "exact", head: true })
        .eq("status", "completed")
        .is("deleted_at", null),
      client
        .from("card_requests")
        .select("id", { count: "exact", head: true })
        .eq("status", "pending")
        .is("deleted_at", null)
    ]);

    const failedResult = [
      customersResult,
      activeCustomersResult,
      inactiveCustomersResult,
      transactionsResult,
      completedTransactionsResult,
      pendingCardRequestsResult
    ].find(({ error }) => error);
    if (failedResult) {
      throw new AdminAuthError(
        "verification",
        `Dashboard statistics could not be loaded: ${failedResult.error.message || "Supabase request failed."}`
      );
    }

    return {
      customers: {
        total: customersResult.count || 0,
        active: activeCustomersResult.count || 0,
        inactive: inactiveCustomersResult.count || 0
      },
      transactions: {
        total: transactionsResult.count || 0,
        completed: completedTransactionsResult.count || 0
      },
      pendingCardRequests: pendingCardRequestsResult.count || 0
    };
  }

  async function listCustomerActivity(customerId) {
    const id = validateCustomerId(customerId);
    await requireFinancialReadAccess(id);

    const client = await supabaseClientPromise;
    const { data, error } = await client
      .from("account_activity_feed")
      .select("feed_id, customer_id, source_type, activity_type, direction, amount, currency, description, effective_date, recorded_at, reference, status")
      .eq("customer_id", id)
      .order("recorded_at", { ascending: false });
    if (error) {
      throw new AdminAuthError(
        "verification",
        `Customer transaction history could not be loaded from account_activity_feed: ${error.message || "Supabase request failed."}`
      );
    }
    return (data || []).filter((row) => row.customer_id === id);
  }

  function getSession() {
    return verifiedSession;
  }

  function redirectToRoleRoute(session) {
    window.location.replace(routeForRole(session.role));
  }

  async function requireRole(role) {
    let session;
    try {
      session = await validateCurrentSession();
      if (!session) {
        window.location.replace(`login.html?reason=${encodeURIComponent("sign_in")}`);
        return null;
      }
      if (session.role !== role) {
        redirectToRoleRoute(session);
        return null;
      }
      return session;
    } catch (error) {
      const code = error instanceof AdminAuthError ? error.code : "verification";
      window.location.replace(`login.html?reason=${encodeURIComponent(code)}`);
      return null;
    }
  }

  async function clearSession() {
    const client = await supabaseClientPromise;
    invalidateVerifiedSession();
    const { error } = await client.auth.signOut({ scope: "local" });
    if (error) throw new AdminAuthError("verification", getErrorMessage("verification"));
  }

  window.CrestBankAdminAuth = Object.freeze({
    authenticate,
    createPasswordVerifier,
    restoreSession,
    invokeProvisioningFunction,
    createCustomerAccount,
    inviteCustomer,
    listCustomerAccounts,
    listManagedCustomerNotifications,
    saveManagedCustomerNotification,
    deleteManagedCustomerNotification,
    listManagedCardRequests,
    updateManagedCardRequest,
    getManagedCustomerSupport,
    saveManagedCustomerSupport,
    getAssignedCustomerProfile,
    getChildAdminAssignment,
    validateCustomerProfileImage,
    getCustomerProfilePictureUrl,
    saveCustomerProfile,
    setChildAdminAssignment,
    updateCustomerProfile,
    setCustomerActive,
    listCustomerBalances,
    addCustomerBalance,
    subtractCustomerBalance,
    getAccessibleBalanceTotals,
    getMotherAdminDashboardStatistics,
    listCustomerActivity,
    getSession,
    clearSession,
    redirectToRoleRoute,
    requireRole,
    getErrorMessage
  });
})();
