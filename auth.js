let authenticateCustomer;
const CUSTOMER_SUPABASE_URL = "https://sporydimnwnjsocctwjj.supabase.co";
const CUSTOMER_SUPABASE_PUBLISHABLE_KEY = "sb_publishable_841rlNlcjVWz5ZwEm_HXaw_rq9w5N-A";

document.querySelectorAll("[data-password-toggle]").forEach((toggle) => {
  toggle.addEventListener("click", () => {
    const password = document.getElementById(toggle.dataset.passwordToggle);
    const showPassword = password.type === "password";
    password.type = showPassword ? "text" : "password";
    toggle.setAttribute("aria-pressed", String(showPassword));
    toggle.setAttribute("aria-label", showPassword ? "Hide password" : "Show password");
  });
});

document.querySelectorAll("[data-auth-form]").forEach((form) => {
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const message = form.querySelector(".form-message");
    const password = form.querySelector('[name="password"]');
    const confirmation = form.querySelector('[name="confirmPassword"]');

    if (confirmation && password.value !== confirmation.value) {
      confirmation.setCustomValidity("Passwords do not match.");
      confirmation.reportValidity();
      confirmation.addEventListener("input", () => confirmation.setCustomValidity(""), { once: true });
      return;
    }

    if (confirmation) {
      message.hidden = false;
      return;
    }

    return authenticateCustomer(form, message);
  });
});

const customerLoginForm = document.querySelector(".login-form[data-auth-form]");

if (customerLoginForm || document.body.classList.contains("dashboard-page")) {
  const CUSTOMER_DASHBOARD_PATH = "/dashboard/index.html";
  const CUSTOMER_LOGIN_PATH = "/login/index.html";
  const redirectGuard = window.__crestbankCustomerRedirectGuard || (window.__crestbankCustomerRedirectGuard = { active: false });
  const redirectToCustomerLogin = (destination = CUSTOMER_LOGIN_PATH) => {
    if (redirectGuard.active) return;
    if (window.location.pathname === destination) return;
    redirectGuard.active = true;
    window.location.replace(destination);
  };
  let loginInProgress = false;
  const CUSTOMER_AUTH_ERROR_MESSAGES = {
    invalid_credentials: "Email or password is incorrect.",
    network: "We couldn't reach CrestBank authentication. Check your connection and try again.",
    inactive: "This customer account is inactive. Contact CrestBank support for help.",
    unlinked: "No active linked customer account could be verified. It may be unlinked, inactive, or deleted.",
    profile: "We couldn't verify the customer profile. Contact CrestBank support.",
    invalid_session: "Your sign-in session is invalid or expired. Please sign in again.",
    verification: "We couldn't verify customer access. Please try again or contact support."
  };

  class CustomerAuthError extends Error {
    constructor(code) {
      super(CUSTOMER_AUTH_ERROR_MESSAGES[code] || CUSTOMER_AUTH_ERROR_MESSAGES.verification);
      this.code = code;
    }
  }

  let activeDiagnosticOperation = null;
  let lastLoggedHttpFailure = null;

  function safeDiagnosticMessage(value) {
    return String(value || "No error message provided.")
      .replace(/Bearer\s+\S+/gi, "Bearer [redacted]")
      .replace(/\b(?:sb_publishable|sb_secret)_[A-Za-z0-9_-]+\b/g, "[redacted key]")
      .replace(/\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\b/g, "[redacted token]");
  }

  function logCustomerAuthFailure(operation, target, error, status) {
    console.error("CrestBank customer auth diagnostic", {
      operation,
      target,
      httpStatus: Number.isInteger(status) ? status : null,
      supabaseErrorCode: error && error.code ? String(error.code) : "not provided",
      message: safeDiagnosticMessage(error && error.message)
    });
  }

  async function diagnosticFetch(input, init) {
    const requestUrl = new URL(typeof input === "string" ? input : input.url);
    try {
      const response = await fetch(input, init);
      if (response.status === 429 && requestUrl.pathname === "/auth/v1/token") {
        pauseAutoRefreshForRateLimit();
      }
      if (!response.ok) {
        let body = {};
        try {
          body = await response.clone().json();
        } catch (error) {
          body = {};
        }
        const operation = activeDiagnosticOperation || {
          name: "Supabase request",
          target: `${requestUrl.origin}${requestUrl.pathname}`
        };
        lastLoggedHttpFailure = operation.name;
        logCustomerAuthFailure(
          operation.name,
          `${requestUrl.origin}${requestUrl.pathname}`,
          {
            code: body.code || body.error_code || "not provided",
            message: body.message || body.msg || body.error_description || body.error
          },
          response.status
        );
      }
      return response;
    } catch (error) {
      const operation = activeDiagnosticOperation || {
        name: "Supabase request",
        target: `${requestUrl.origin}${requestUrl.pathname}`
      };
      lastLoggedHttpFailure = operation.name;
      logCustomerAuthFailure(operation.name, operation.target, {
        code: error && error.code ? error.code : "network_error",
        message: error && error.message
      });
      throw error;
    }
  }

  async function runCustomerAuthOperation(operation, target, callback) {
    const previousOperation = activeDiagnosticOperation;
    lastLoggedHttpFailure = null;
    activeDiagnosticOperation = { name: operation, target };
    try {
      const result = await callback();
      if (result && result.error) {
        if (lastLoggedHttpFailure !== operation) {
          logCustomerAuthFailure(operation, target, result.error, result.error.status);
        }
        throw result.error;
      }
      return result;
    } catch (error) {
      if (lastLoggedHttpFailure !== operation) {
        logCustomerAuthFailure(operation, target, error, error && error.status);
      }
      throw error;
    } finally {
      activeDiagnosticOperation = previousOperation;
    }
  }

  const rateLimitCooldownMs = 60 * 1000;
  const sharedAuthLifecycle = window.__crestbankSupabaseLifecycle
    || (window.__crestbankSupabaseLifecycle = {
      client: null,
      clientPromise: null,
      cooldownUntil: 0,
      resumeTimer: null,
      customerValidation: null,
      customerValidationPromise: null,
      customerValidationRevision: 0,
      authSubscription: null
    });

  function pauseAutoRefreshForRateLimit(client = sharedAuthLifecycle.client) {
    sharedAuthLifecycle.cooldownUntil = Math.max(
      sharedAuthLifecycle.cooldownUntil,
      Date.now() + rateLimitCooldownMs
    );
    if (client) client.auth.stopAutoRefresh();
    if (sharedAuthLifecycle.resumeTimer) {
      window.clearTimeout(sharedAuthLifecycle.resumeTimer);
    }
    sharedAuthLifecycle.resumeTimer = window.setTimeout(() => {
      sharedAuthLifecycle.resumeTimer = null;
      if (Date.now() >= sharedAuthLifecycle.cooldownUntil && sharedAuthLifecycle.client) {
        sharedAuthLifecycle.client.auth.startAutoRefresh();
      }
    }, Math.max(0, sharedAuthLifecycle.cooldownUntil - Date.now()));
  }

  const customerSupabaseClientPromise = sharedAuthLifecycle.clientPromise
    || (sharedAuthLifecycle.clientPromise = import("https://esm.sh/@supabase/supabase-js@2")
      .then(({ createClient }) => {
        const client = createClient(
          CUSTOMER_SUPABASE_URL,
          CUSTOMER_SUPABASE_PUBLISHABLE_KEY,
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
        sharedAuthLifecycle.createClient = createClient;
        sharedAuthLifecycle.client = client;
        if (!sharedAuthLifecycle.authSubscription) {
          const { data } = client.auth.onAuthStateChange((event) => {
            sharedAuthLifecycle.customerValidation = null;
            sharedAuthLifecycle.customerValidationRevision += 1;
            if (["SIGNED_IN", "SIGNED_OUT", "USER_UPDATED", "PASSWORD_RECOVERY"].includes(event)) {
              sharedAuthLifecycle.customerValidationPromise = null;
            }
          });
          sharedAuthLifecycle.authSubscription = data.subscription;
        }
        if (Date.now() < sharedAuthLifecycle.cooldownUntil) {
          client.auth.stopAutoRefresh();
          pauseAutoRefreshForRateLimit(client);
        }
        return client;
      })
      .catch(() => {
        sharedAuthLifecycle.clientPromise = null;
        throw new CustomerAuthError("network");
      }));

  function isNetworkError(error) {
    return error && (error.name === "TypeError"
      || error.name === "AuthRetryableFetchError"
      || error.code === "network_error"
      || error.code === "over_request_rate_limit"
      || error.status === 429
      || (Number.isInteger(error.status) && error.status >= 500));
  }

  function getIssuedAt(accessToken) {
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
      throw new CustomerAuthError("invalid_session");
    }
  }

  async function clearCustomerSession(client) {
    const { error } = await client.auth.signOut({ scope: "local" });
    if (error) {
      console.error("Could not clear the rejected customer session.");
    }
  }

  async function verifyCustomerSession(client) {
    let sessionData;
    try {
      ({ data: sessionData } = await runCustomerAuthOperation(
        "auth.getSession",
        "/auth/v1/session (local session store)",
        () => client.auth.getSession()
      ));
    } catch (error) {
      throw new CustomerAuthError(isNetworkError(error) ? "network" : "verification");
    }
    const authSession = sessionData.session;
    if (!authSession) {
      const error = { code: "no_session", message: "Supabase returned no active session." };
      logCustomerAuthFailure("auth.getSession", "/auth/v1/session (local session store)", error);
      redirectToCustomerLogin();
      throw new CustomerAuthError("invalid_session");
    }

    let userData;
    try {
      ({ data: userData } = await runCustomerAuthOperation(
        "auth.getUser",
        "/auth/v1/user",
        () => client.auth.getUser()
      ));
    } catch (error) {
      throw new CustomerAuthError(isNetworkError(error) ? "network" : "invalid_session");
    }
    if (!userData || !userData.user) {
      const error = { code: "user_not_found", message: "Supabase returned no authenticated user." };
      logCustomerAuthFailure("auth.getUser", "/auth/v1/user", error);
      redirectToCustomerLogin();
      throw new CustomerAuthError("invalid_session");
    }

    const issuedAt = getIssuedAt(authSession.access_token);
    const userId = userData.user.id;
    let link;
    try {
      ({ data: link } = await runCustomerAuthOperation(
        "customer_auth_links lookup",
        "/rest/v1/customer_auth_links",
        () => client
          .from("customer_auth_links")
          .select("user_id, customer_id, session_valid_after, deleted_at")
          .eq("user_id", userId)
          .maybeSingle()
      ));
    } catch (error) {
      throw new CustomerAuthError(isNetworkError(error) ? "network" : "verification");
    }
    if (!link || link.user_id !== userId || link.deleted_at !== null) {
      logCustomerAuthFailure("customer_auth_links lookup", "/rest/v1/customer_auth_links", {
        code: "customer_link_not_found",
        message: "No active customer_auth_links row matches the authenticated user."
      });
      redirectToCustomerLogin();
      throw new CustomerAuthError("unlinked");
    }

    const validAfter = Date.parse(link.session_valid_after);
    if (!Number.isFinite(validAfter)) {
      logCustomerAuthFailure("session_valid_after validation", "customer_auth_links.session_valid_after", {
        code: "invalid_session_valid_after",
        message: "The linked customer session_valid_after value is invalid."
      });
      throw new CustomerAuthError("verification");
    }
    if (issuedAt < validAfter) {
      logCustomerAuthFailure("session_valid_after validation", "customer_auth_links.session_valid_after", {
        code: "session_predates_validity",
        message: "The access token was issued before customer session_valid_after."
      });
      throw new CustomerAuthError("invalid_session");
    }

    let accountResult;
    let profileResult;
    try {
      [accountResult, profileResult] = await Promise.all([
        runCustomerAuthOperation(
          "customer_accounts lookup",
          "/rest/v1/customer_accounts",
          () => client
            .from("customer_accounts")
            .select("id, is_active, deleted_at")
            .eq("id", link.customer_id)
            .maybeSingle()
        ),
        runCustomerAuthOperation(
          "customer_profiles lookup",
          "/rest/v1/customer_profiles",
          () => client
            .from("customer_profiles")
            .select("customer_id, full_name, email, phone, country, state, city, postal_code, residential_address, profile_picture_path, preferred_language, deleted_at")
            .eq("customer_id", link.customer_id)
            .maybeSingle()
        )
      ]);
    } catch (error) {
      throw new CustomerAuthError(isNetworkError(error) ? "network" : "verification");
    }
    const account = accountResult.data;
    if (!account || account.id !== link.customer_id) {
      logCustomerAuthFailure("customer_accounts lookup", "/rest/v1/customer_accounts", {
        code: "customer_account_not_found",
        message: "No customer_accounts row is visible for the linked customer."
      });
      redirectToCustomerLogin();
      throw new CustomerAuthError("unlinked");
    }
    if (account.is_active !== true || account.deleted_at !== null) {
      logCustomerAuthFailure("customer_accounts status validation", "/rest/v1/customer_accounts", {
        code: "customer_account_inactive",
        message: "The linked customer account is inactive or deleted."
      });
      redirectToCustomerLogin();
      throw new CustomerAuthError("inactive");
    }

    const profile = profileResult.data;
    if (!profile || profile.customer_id !== link.customer_id || profile.deleted_at !== null) {
      logCustomerAuthFailure("customer_profiles lookup", "/rest/v1/customer_profiles", {
        code: "customer_profile_not_found",
        message: "No matching non-deleted customer_profiles row is visible."
      });
      redirectToCustomerLogin();
      throw new CustomerAuthError("profile");
    }

    if (profile.profile_picture_path) {
      const picturePathPattern = /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}\/[0-9a-f]{32}\.(jpg|jpeg|png|webp)$/;
      if (!picturePathPattern.test(profile.profile_picture_path)
        || profile.profile_picture_path.split("/")[0] !== link.customer_id) {
        logCustomerAuthFailure("customer profile picture validation", "customer_profiles.profile_picture_path", {
          code: "invalid_profile_picture_path",
          message: "The customer profile picture path is invalid or belongs to another customer."
        });
        throw new CustomerAuthError("profile");
      }
      let pictureResult;
      try {
        pictureResult = await runCustomerAuthOperation(
          "customer profile picture URL",
          "/storage/v1/object/sign/crestbank-profile-pictures",
          () => client.storage
            .from("crestbank-profile-pictures")
            .createSignedUrl(profile.profile_picture_path, 86400)
        );
      } catch (error) {
        throw new CustomerAuthError(isNetworkError(error) ? "network" : "verification");
      }
      if (pictureResult.error || !pictureResult.data?.signedUrl) {
        logCustomerAuthFailure(
          "customer profile picture URL",
          "/storage/v1/object/sign/crestbank-profile-pictures",
          pictureResult.error || { code: "missing_signed_url", message: "Storage returned no signed image URL." }
        );
        throw new CustomerAuthError("verification");
      }
      profile.profile_picture_url = pictureResult.data.signedUrl;
    } else {
      profile.profile_picture_url = null;
    }

    return { userId, customerId: link.customer_id, profile };
  }

  async function validateCustomerSession(client) {
    const now = Date.now();
    const cached = sharedAuthLifecycle.customerValidation;
    if (cached && cached.expiresAt > now) return cached.customer;
    if (sharedAuthLifecycle.customerValidationPromise) {
      return sharedAuthLifecycle.customerValidationPromise;
    }

    const revisionAtStart = sharedAuthLifecycle.customerValidationRevision;
    const validationPromise = verifyCustomerSession(client);
    sharedAuthLifecycle.customerValidationPromise = validationPromise;
    try {
      const customer = await validationPromise;
      if (revisionAtStart === sharedAuthLifecycle.customerValidationRevision) {
        sharedAuthLifecycle.customerValidation = {
          customer,
          expiresAt: Date.now() + 15_000
        };
      }
      return customer;
    } finally {
      if (sharedAuthLifecycle.customerValidationPromise === validationPromise) {
        sharedAuthLifecycle.customerValidationPromise = null;
      }
    }
  }

  async function invokeCustomerSwap(body) {
    const client = await customerSupabaseClientPromise;
    const isQuoteRequest = body.operation === "quote";
    if (!isQuoteRequest) await validateCustomerSession(client);
    try {
      const { data } = await runCustomerAuthOperation(
        "customer simulated swap service",
        "/functions/v1/crestbank-simulated-swap",
        () => client.functions.invoke(
          "crestbank-simulated-swap",
          isQuoteRequest ? { method: "GET" } : { body }
        )
      );
      if (!data || typeof data !== "object") {
        throw new Error("The swap service returned an invalid response.");
      }
      return data;
    } catch (error) {
      const response = error && error.context;
      if (response && typeof response.clone === "function") {
        let responseErrorMessage = "";
        try {
          const responseBody = await response.clone().json();
          const serverMessage = responseBody?.error || responseBody?.message || responseBody?.msg;
          if (typeof serverMessage === "string" && serverMessage.trim()) {
            responseErrorMessage = serverMessage.trim();
          }
        } catch {
          responseErrorMessage = "";
        }
        if (responseErrorMessage) {
          if (/authentication|required|session|sign in|login/i.test(responseErrorMessage)) {
            throw new Error("Your customer session is missing or expired. Please sign in again to load the simulated BTC rate.");
          }
          throw new Error(responseErrorMessage);
        }
      }
      const message = error && error.message ? String(error.message) : "";
      if (/authentication|required|session|sign in|login/i.test(message)) {
        throw new Error("Your customer session is missing or expired. Please sign in again to load the simulated BTC rate.");
      }
      throw new Error(message || "The swap service could not complete the request.");
    }
  }

  window.CrestBankCustomerAuth = Object.freeze({
    async getAuthenticatedCustomer() {
      const client = await customerSupabaseClientPromise;
      return validateCustomerSession(client);
    },
    async updatePreferredLanguage(language) {
      const supportedLanguages = ["en", "fr", "es", "ar", "pt", "de", "ja", "it", "ru", "tr"];
      if (!supportedLanguages.includes(language)) {
        throw new Error("Choose a supported dashboard language.");
      }
      const client = await customerSupabaseClientPromise;
      const customer = await validateCustomerSession(client);
      const { data, error } = await runCustomerAuthOperation(
        "save customer language preference",
        "/functions/v1/crestbank-customer-language",
        () => client.functions.invoke("crestbank-customer-language", {
          body: { preferred_language: language }
        })
      );
      if (error) {
        throw new Error(error.message || "The language preference could not be saved.");
      }
      if (!data || data.preferred_language !== language) {
        throw new Error("The language service did not confirm the saved preference.");
      }
      customer.profile.preferred_language = language;
      return language;
    },
    async changeCustomerPassword(currentPassword, newPassword) {
      if (typeof currentPassword !== "string" || !currentPassword
        || typeof newPassword !== "string"
        || newPassword.length < 8
        || !/[a-z]/.test(newPassword)
        || !/[A-Z]/.test(newPassword)
        || !/[0-9]/.test(newPassword)
        || !/[^A-Za-z0-9]/.test(newPassword)) {
        throw new Error("Enter your current password and a valid new password.");
      }
      const client = await customerSupabaseClientPromise;
      const customer = await validateCustomerSession(client);
      let authUser;
      try {
        const { data } = await runCustomerAuthOperation(
          "load authenticated customer identity for password change",
          "/auth/v1/user",
          () => client.auth.getUser()
        );
        authUser = data.user;
      } catch {
        throw new Error("Your signed-in account could not be verified. Please sign in again.");
      }
      if (!authUser || authUser.id !== customer.userId || !authUser.email) {
        throw new Error("Your signed-in account could not be verified. Please sign in again.");
      }
      const createClient = sharedAuthLifecycle.createClient;
      if (typeof createClient !== "function") {
        throw new CustomerAuthError("verification");
      }
      const passwordCheckClient = createClient(
        CUSTOMER_SUPABASE_URL,
        CUSTOMER_SUPABASE_PUBLISHABLE_KEY,
        {
          auth: {
            persistSession: false,
            autoRefreshToken: false,
            detectSessionInUrl: false
          },
          global: { fetch: diagnosticFetch }
        }
      );
      let passwordOperationError;
      try {
        const { data } = await runCustomerAuthOperation(
          "verify current customer password",
          "/auth/v1/token?grant_type=password",
          () => passwordCheckClient.auth.signInWithPassword({
            email: authUser.email,
            password: currentPassword
          })
        );
        if (!data.user || data.user.id !== customer.userId) {
          throw new Error("The verified login does not match the current customer session.");
        }
      } catch (error) {
        passwordOperationError = error;
      } finally {
        try {
          const { error: signOutError } = await passwordCheckClient.auth.signOut({ scope: "local" });
          if (signOutError) {
            console.error("Could not clear the temporary password verification session.");
          }
        } catch {
          console.error("Could not clear the temporary password verification session.");
        }
      }
      if (passwordOperationError) {
        if (passwordOperationError.code === "invalid_credentials"
          || String(passwordOperationError.message || "").toLowerCase().includes("invalid login credentials")) {
          throw new Error("The current password is incorrect.");
        }
        console.error("The authenticated customer password update failed.", {
          code: passwordOperationError.code || "not provided",
          status: Number.isInteger(passwordOperationError.status) ? passwordOperationError.status : null
        });
        if (String(passwordOperationError.message || "").includes("does not match the current customer session")) {
          throw new Error("The current password could not be verified for this account.");
        }
        throw new Error("Your password could not be updated. Check the password requirements and try again.");
      }
      try {
        await runCustomerAuthOperation(
          "update authenticated customer password",
          "/auth/v1/user",
          () => client.auth.updateUser({ password: newPassword })
        );
      } catch (error) {
        console.error("The authenticated customer password update failed.", {
          code: error.code || "not provided",
          status: Number.isInteger(error.status) ? error.status : null
        });
        const authMessage = String(error.message || "");
        if (error.code === "weak_password" || /password.*(weak|length|characters|requirements)/i.test(authMessage)) {
          throw new Error(authMessage || "Choose a stronger password that meets the listed requirements.");
        }
        throw new Error("Your password could not be updated. Check the password requirements and try again.");
      }
      return true;
    },
    async getCustomerCurrentSession() {
      const client = await customerSupabaseClientPromise;
      await validateCustomerSession(client);
      let session;
      try {
        const { data } = await runCustomerAuthOperation(
          "load current customer session",
          "/auth/v1/session",
          () => client.auth.getSession()
        );
        session = data.session;
      } catch (error) {
        throw new CustomerAuthError(isNetworkError(error) ? "network" : "verification");
      }
      if (!session) {
        throw new CustomerAuthError("verification");
      }
      return {
        userAgent: navigator.userAgent
      };
    },
    async signOutOtherCustomerSessions() {
      const client = await customerSupabaseClientPromise;
      await validateCustomerSession(client);
      try {
        await runCustomerAuthOperation(
          "sign out other customer sessions",
          "/auth/v1/logout?scope=others",
          () => client.auth.signOut({ scope: "others" })
        );
      } catch {
        throw new Error("Other sessions could not be signed out. Please try again.");
      }
      sharedAuthLifecycle.customerValidation = null;
      return true;
    },
    async getCustomerSupport(customerId) {
      if (typeof customerId !== "string" || !customerId.trim()) {
        throw new CustomerAuthError("verification");
      }
      const client = await customerSupabaseClientPromise;
      const { data, error } = await runCustomerAuthOperation(
        "customer support contacts lookup",
        "/rest/v1/customer_support",
        () => client
          .from("customer_support")
          .select("customer_id, email, phone")
          .eq("customer_id", customerId.trim())
          .is("deleted_at", null)
          .maybeSingle()
      );
      if (error) {
        throw new CustomerAuthError(isNetworkError(error) ? "network" : "verification");
      }
      if (!data) return { email: "", phone: "" };
      return { email: data.email || "", phone: data.phone || "" };
    },
    async getCustomerBalance() {
      const client = await customerSupabaseClientPromise;
      const customer = await validateCustomerSession(client);
      const { data, error } = await runCustomerAuthOperation(
        "customer account balance lookup",
        "/rest/v1/account_balances",
        () => client
          .from("account_balances")
          .select("customer_id,currency,balance,updated_at")
          .eq("customer_id", customer.customerId)
          .maybeSingle()
      );
      if (error) {
        throw new CustomerAuthError(isNetworkError(error) ? "network" : "verification");
      }
      if (!data || data.customer_id !== customer.customerId || !Number.isFinite(Number(data.balance))) {
        throw new CustomerAuthError("verification");
      }
      return {
        balance: Number(data.balance),
        currency: data.currency,
        updated_at: data.updated_at
      };
    },
    async getCustomerBtcBalance() {
      const client = await customerSupabaseClientPromise;
      const customer = await validateCustomerSession(client);
      const { data, error } = await runCustomerAuthOperation(
        "customer BTC balance lookup",
        "/rest/v1/customer_btc_balances",
        () => client
          .from("customer_btc_balances")
          .select("customer_id,balance_btc,updated_at")
          .eq("customer_id", customer.userId)
          .maybeSingle()
      );
      if (error) {
        throw new CustomerAuthError(isNetworkError(error) ? "network" : "verification");
      }
      if (!data) return { balance: 0, updated_at: null };
      if (data.customer_id !== customer.userId
        || !Number.isFinite(Number(data.balance_btc))
        || Number(data.balance_btc) < 0) {
        throw new CustomerAuthError("verification");
      }
      return {
        balance: Number(data.balance_btc),
        updated_at: data.updated_at
      };
    },
    async getCustomerSwapQuote() {
      const quote = await invokeCustomerSwap({ operation: "quote" });
      if (!Number.isFinite(Number(quote.usd_per_btc)) || Number(quote.usd_per_btc) <= 0) {
        throw new Error("The swap service returned an invalid BTC/USD quote.");
      }
      return {
        usdPerBtc: Number(quote.usd_per_btc),
        fetchedAt: quote.fetched_at
      };
    },
    async submitCustomerUsdToBtcSwap(usdAmount, requestId) {
      if (!Number.isFinite(usdAmount) || usdAmount < 10
        || Math.round(usdAmount * 100) / 100 !== usdAmount
        || typeof requestId !== "string"
        || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(requestId)) {
        throw new Error("Enter a valid USD amount and try again.");
      }
      const result = await invokeCustomerSwap({
        operation: "swap",
        usd_amount: usdAmount,
        request_id: requestId
      });
      const numericFields = [
        "usd_amount",
        "btc_amount",
        "usd_per_btc",
        "usd_balance",
        "btc_balance"
      ];
      if (result.success !== true
        || result.status !== "completed"
        || numericFields.some((field) => typeof result[field] !== "number" || !Number.isFinite(result[field]))
        || Number(result.usd_balance) < 0
        || Number(result.btc_balance) < 0
        || (result.duplicate !== undefined && typeof result.duplicate !== "boolean")
        || typeof result.completed_at !== "string"
        || typeof result.activity_id !== "string") {
        throw new Error("The swap service returned an invalid transaction result.");
      }
      return {
        duplicate: result.duplicate === true,
        usdAmount: Number(result.usd_amount),
        btcAmount: Number(result.btc_amount),
        usdPerBtc: Number(result.usd_per_btc),
        usdBalance: Number(result.usd_balance),
        btcBalance: Number(result.btc_balance),
        completedAt: result.completed_at,
        activityId: result.activity_id
      };
    },
    async listCustomerActivity(limit = 5) {
      if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
        throw new Error("A valid customer activity limit is required.");
      }
      const client = await customerSupabaseClientPromise;
      const customer = await validateCustomerSession(client);
      const { data, error } = await runCustomerAuthOperation(
        "customer account activity lookup",
        "/rest/v1/account_activity_feed",
        () => client
          .from("account_activity_feed")
          .select("feed_id,customer_id,source_type,activity_type,direction,amount,currency,description,effective_date,recorded_at,reference,status")
          .eq("customer_id", customer.customerId)
          .order("recorded_at", { ascending: false })
          .limit(100)
      );
      if (error) {
        throw new CustomerAuthError(isNetworkError(error) ? "network" : "verification");
      }

      const records = (data || []).filter((record) =>
        record.customer_id === customer.customerId
        && record.activity_type !== "migration_reset"
        && record.source_type !== "administrative_balance_reset"
      );
      const matchedTransactions = new Set();
      const visibleRecords = records.filter((record) => {
        if (record.source_type !== "balance_adjustment") return true;
        const transactionTypes = record.activity_type === "addition"
          ? ["deposit", "other"]
          : record.activity_type === "deduction"
            ? ["withdrawal"]
            : [];
        if (!transactionTypes.length) return true;
        const direction = record.activity_type === "deduction" ? "outgoing" : "incoming";
        const matchingTransaction = records.find((candidate) =>
          candidate.source_type === "account_activity"
          && transactionTypes.includes(candidate.activity_type)
          && candidate.direction === direction
          && candidate.customer_id === record.customer_id
          && Math.round(Number(candidate.amount) * 100) === Math.round(Number(record.amount) * 100)
          && candidate.currency === record.currency
          && candidate.description === record.description
          && candidate.effective_date === record.effective_date
          && !matchedTransactions.has(candidate.feed_id)
        );
        if (matchingTransaction) matchedTransactions.add(matchingTransaction.feed_id);
        return !matchingTransaction;
      });
      return visibleRecords.slice(0, limit);
    },
    async listCardRequests() {
      const client = await customerSupabaseClientPromise;
      const customer = await validateCustomerSession(client);
      const { data, error } = await runCustomerAuthOperation(
        "customer card requests lookup",
        "/rest/v1/card_requests",
        () => client
          .from("card_requests")
          .select("id, customer_id, card_type, credit_limit, employment_status, monthly_income, country, residential_address, customer_email, status, created_at, updated_at")
          .eq("customer_id", customer.customerId)
          .is("deleted_at", null)
          .order("created_at", { ascending: false })
      );
      if (error) {
        throw new CustomerAuthError(isNetworkError(error) ? "network" : "verification");
      }
      const requests = data || [];
      if (!requests.length) return [];
      const { data: events, error: eventsError } = await runCustomerAuthOperation(
        "customer card request history lookup",
        "/rest/v1/card_request_events",
        () => client
          .from("card_request_events")
          .select("card_request_id, status, description, occurred_at")
          .eq("customer_id", customer.customerId)
          .in("card_request_id", requests.map((request) => request.id))
          .order("occurred_at", { ascending: false })
      );
      if (eventsError) {
        throw new CustomerAuthError(isNetworkError(eventsError) ? "network" : "verification");
      }
      const historyByRequest = new Map();
      (events || []).forEach((entry) => {
        const history = historyByRequest.get(entry.card_request_id) || [];
        history.push(entry);
        historyByRequest.set(entry.card_request_id, history);
      });
      return requests.map((request) => ({
        ...request,
        history: historyByRequest.get(request.id) || []
      }));
    },
    async submitCardRequest(values) {
      const client = await customerSupabaseClientPromise;
      const customer = await validateCustomerSession(client);
      const allowedCardTypes = ["CrestBank Classic", "CrestBank Rewards", "CrestBank Travel"];
      const allowedEmploymentStatuses = ["Employed", "Self-employed", "Student", "Retired", "Other"];
      const allowedCountries = [
        "Australia", "Canada", "Ghana", "India", "Kenya", "Nigeria",
        "New Zealand", "United Kingdom", "United States", "Other"
      ];
      const linkedProfileFound = Boolean(
        customer.profile && customer.profile.customer_id === customer.customerId
      );
      const verifiedEmail = linkedProfileFound && typeof customer.profile.email === "string"
        ? customer.profile.email.trim()
        : "";
      const validProfileEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(verifiedEmail);
      if (!linkedProfileFound) {
        throw new Error("Your customer profile could not be verified for this account. Please contact CrestBank support.");
      }
      if (!validProfileEmail) {
        throw new Error("Your linked customer profile does not have a valid email address. Please contact CrestBank support.");
      }
      const request = {
        customer_id: customer.customerId,
        card_type: values?.card_type,
        credit_limit: Number(values?.credit_limit),
        employment_status: values?.employment_status,
        monthly_income: Number(values?.monthly_income),
        country: values?.country,
        customer_email: verifiedEmail,
        residential_address: typeof values?.residential_address === "string"
          ? values.residential_address.trim()
          : ""
      };
      if (!allowedCardTypes.includes(request.card_type)
        || !Number.isFinite(request.credit_limit)
        || request.credit_limit < 500
        || request.credit_limit > 50000
        || (request.credit_limit - 500) % 100 !== 0
        || !allowedEmploymentStatuses.includes(request.employment_status)
        || !Number.isFinite(request.monthly_income)
        || request.monthly_income < 0
        || request.monthly_income > 10000000
        || request.monthly_income % 100 !== 0
        || !allowedCountries.includes(request.country)
        || request.residential_address.length < 1
        || request.residential_address.length > 160) {
        throw new Error("Check the card request details and enter values allowed by the application form.");
      }
      console.info("CrestBank card request submission diagnostics", {
        authenticatedCustomerFound: Boolean(customer.userId && customer.customerId),
        linkedProfileFound,
        validProfileEmail,
        customerEmailPopulated: Boolean(request.customer_email)
      });
      const { data, error } = await runCustomerAuthOperation(
        "submit customer card request",
        "/rest/v1/card_requests",
        () => client
          .from("card_requests")
          .insert(request)
          .select("id, customer_id, card_type, credit_limit, employment_status, monthly_income, country, residential_address, customer_email, status, created_at, updated_at")
          .single()
      );
      if (error) {
        throw new CustomerAuthError(isNetworkError(error) ? "network" : "verification");
      }
      return data;
    },
    async listNotifications() {
      const client = await customerSupabaseClientPromise;
      const customer = await validateCustomerSession(client);
      const notificationsResult = await runCustomerAuthOperation(
        "customer notifications lookup",
        "/rest/v1/notifications",
        () => client
          .from("notifications")
          .select("id, customer_id, title, message, created_at")
          .eq("customer_id", customer.customerId)
          .is("deleted_at", null)
          .order("created_at", { ascending: false })
      );
      let readsResult = null;
      let readStateAvailable = true;
      try {
        readsResult = await runCustomerAuthOperation(
          "customer notification read-state lookup",
          "/rest/v1/notification_reads",
          () => client
            .from("notification_reads")
            .select("notification_id, read_at")
            .eq("customer_id", customer.customerId)
        );
      } catch (error) {
        const message = String(error?.message || "").toLowerCase();
        const missingTable = error?.code === "42P01"
          || error?.code === "PGRST205"
          || (/notification_reads/.test(message)
            && (/could not find|does not exist|not found/.test(message)));
        if (!missingTable) {
          throw new CustomerAuthError(isNetworkError(error) ? "network" : "verification");
        }
        readStateAvailable = false;
      }
      const readAtByNotification = new Map(
        (readStateAvailable ? readsResult?.data || [] : [])
          .map((row) => [row.notification_id, row.read_at])
      );
      return (notificationsResult.data || []).map((notification) => ({
        ...notification,
        read_at: readAtByNotification.get(notification.id) || null,
        read_state_available: readStateAvailable
      }));
    },
    async markNotificationRead(notificationId) {
      const client = await customerSupabaseClientPromise;
      const customer = await validateCustomerSession(client);
      if (typeof notificationId !== "string" || !notificationId.trim()) {
        throw new Error("A valid notification ID is required.");
      }
      const notificationResult = await runCustomerAuthOperation(
        "customer notification verification",
        "/rest/v1/notifications",
        () => client
          .from("notifications")
          .select("id")
          .eq("id", notificationId.trim())
          .eq("customer_id", customer.customerId)
          .is("deleted_at", null)
          .maybeSingle()
      );
      if (!notificationResult.data) {
        throw new Error("This notification is no longer available.");
      }
      const { error } = await runCustomerAuthOperation(
        "mark customer notification read",
        "/rest/v1/notification_reads",
        () => client
          .from("notification_reads")
          .upsert({
            notification_id: notificationId.trim(),
            customer_id: customer.customerId,
            read_at: new Date().toISOString()
          }, { onConflict: "customer_id,notification_id" })
      );
      if (error) throw new Error(error.message || "The notification read state could not be saved.");
    },
    async markAllNotificationsRead() {
      const client = await customerSupabaseClientPromise;
      const customer = await validateCustomerSession(client);
      const notificationsResult = await runCustomerAuthOperation(
        "customer notifications lookup",
        "/rest/v1/notifications",
        () => client
          .from("notifications")
          .select("id")
          .eq("customer_id", customer.customerId)
          .is("deleted_at", null)
      );
      const readsResult = await runCustomerAuthOperation(
        "customer notification read-state lookup",
        "/rest/v1/notification_reads",
        () => client
          .from("notification_reads")
          .select("notification_id")
          .eq("customer_id", customer.customerId)
      );
      const readIds = new Set((readsResult.data || []).map((row) => row.notification_id));
      const unreadRows = (notificationsResult.data || [])
        .filter((notification) => !readIds.has(notification.id))
        .map((notification) => ({
          notification_id: notification.id,
          customer_id: customer.customerId,
          read_at: new Date().toISOString()
        }));
      if (!unreadRows.length) return;
      await runCustomerAuthOperation(
        "mark all customer notifications read",
        "/rest/v1/notification_reads",
        () => client
          .from("notification_reads")
          .upsert(unreadRows, { onConflict: "customer_id,notification_id" })
      );
    },
    async signOut() {
      const client = await customerSupabaseClientPromise;
      const { error } = await client.auth.signOut({ scope: "local" });
      if (error) throw new CustomerAuthError(isNetworkError(error) ? "network" : "verification");
    }
  });

  if (customerLoginForm) {
    authenticateCustomer = async function (form, message) {
      if (loginInProgress) return;
      loginInProgress = true;
      const submitButton = form.querySelector('button[type="submit"]');
      const identity = form.querySelector('[name="identity"]');
      const password = form.querySelector('[name="password"]');
      submitButton.disabled = true;
      form.setAttribute("aria-busy", "true");
      message.textContent = "";

      try {
        const client = await customerSupabaseClientPromise;
        let signInError;
        try {
          ({ error: signInError } = await runCustomerAuthOperation(
            "auth.signInWithPassword",
            "/auth/v1/token?grant_type=password",
            () => client.auth.signInWithPassword({
              email: identity.value.trim(),
              password: password.value
            })
          ));
        } catch (error) {
          signInError = error;
        }

        if (signInError) {
          if (signInError.code === "invalid_credentials"
            || String(signInError.message || "").toLowerCase().includes("invalid login credentials")) {
            throw new CustomerAuthError("invalid_credentials");
          }
          if (signInError.code === "user_banned" || signInError.status === 403) {
            throw new CustomerAuthError("inactive");
          }
          throw new CustomerAuthError(isNetworkError(signInError) ? "network" : "verification");
        }

        try {
          await validateCustomerSession(client);
        } catch (error) {
          await clearCustomerSession(client);
          throw error;
        }

        window.location.assign(CUSTOMER_DASHBOARD_PATH);
      } catch (error) {
        message.textContent = error instanceof CustomerAuthError
          ? error.message
          : CUSTOMER_AUTH_ERROR_MESSAGES.verification;
      } finally {
        submitButton.disabled = false;
        form.removeAttribute("aria-busy");
        loginInProgress = false;
      }
    };
  }
}
