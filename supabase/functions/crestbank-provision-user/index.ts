import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const allowedOrigins = new Set([
  "https://crestbank.site",
  "https://crestbnk.netlify.app",
  "http://127.0.0.1:3000",
  "http://localhost:3000",
]);

function createCorsHeaders(origin: string | null): Headers {
  const headers = new Headers({
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
  });
  if (origin && allowedOrigins.has(origin)) {
    headers.set("Access-Control-Allow-Origin", origin);
  }
  return headers;
}

function getIssuedAt(token: string): number | null {
  try {
    const part = token.split(".")[1];
    if (!part) return null;
    const payload = JSON.parse(atob(part.replace(/-/g, "+").replace(/_/g, "/")));
    return Number.isFinite(payload.iat) ? payload.iat : null;
  } catch {
    return null;
  }
}

function stringField(body: Record<string, unknown>, name: string, maximum: number) {
  const value = typeof body[name] === "string" ? body[name].trim() : "";
  return value.length <= maximum ? value : "";
}

Deno.serve(async (req: Request) => {
  const origin = req.headers.get("Origin");
  const corsHeaders = createCorsHeaders(origin);
  const json = (status: number, body: unknown) => {
    const headers = new Headers(corsHeaders);
    headers.set("Content-Type", "application/json");
    return new Response(JSON.stringify(body), { status, headers });
  };

  if (req.method === "OPTIONS") {
    if (!origin || !allowedOrigins.has(origin)) return json(403, { error: "Origin is not allowed" });
    const requestedMethod = req.headers.get("Access-Control-Request-Method");
    if (requestedMethod && requestedMethod.toUpperCase() !== "POST") {
      return json(405, { error: "CORS method is not allowed" });
    }
    return new Response(null, { status: 204, headers: corsHeaders });
  }
  if (origin && !allowedOrigins.has(origin)) return json(403, { error: "Origin is not allowed" });
  if (req.method !== "POST") return json(405, { error: "Method not allowed" });

  const url = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !anonKey || !serviceKey) return json(500, { error: "Server configuration is incomplete" });

  const authHeader = req.headers.get("Authorization") ?? "";
  const token = authHeader.replace(/^Bearer\s+/i, "");
  if (!token || token === authHeader) return json(401, { error: "Authentication required" });

  const callerClient = createClient(url, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: `Bearer ${token}` } },
  });
  const adminClient = createClient(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const { data: authData, error: authError } = await callerClient.auth.getUser();
  if (authError || !authData.user) return json(401, { error: "Invalid session" });

  let emailRequestBody: Record<string, unknown>;
  try {
    emailRequestBody = await req.json();
  } catch {
    return json(400, { error: "Invalid JSON body" });
  }
  if (!emailRequestBody || typeof emailRequestBody !== "object" || Array.isArray(emailRequestBody)) {
    return json(400, { error: "Invalid request body" });
  }

  const emailOperation = emailRequestBody.operation;
  if (emailOperation === "change-customer-email") {
    const customerId = stringField(emailRequestBody, "customer_id", 128);
    const email = stringField(emailRequestBody, "email", 254).toLowerCase();
    if (!customerId || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return json(400, { error: "A valid customer ID and email address are required" });
    }

    const { data: membership, error: membershipError } = await adminClient
      .from("admin_memberships")
      .select("role,customer_id,session_valid_after")
      .eq("user_id", authData.user.id)
      .in("role", ["mother_admin", "child_admin"])
      .eq("is_active", true)
      .is("deleted_at", null)
      .maybeSingle();
    if (membershipError) return json(500, { error: "Could not verify administrator access" });
    if (!membership) return json(403, { error: "Administrator access is required" });

    const issuedAt = getIssuedAt(token);
    const validAfter = new Date(membership.session_valid_after).getTime();
    if (issuedAt === null || !Number.isFinite(validAfter) || Math.floor(validAfter / 1000) > issuedAt) {
      return json(401, { error: "Administrator session is no longer valid; sign in again" });
    }
    if (membership.role === "child_admin" && membership.customer_id !== customerId) {
      return json(403, { error: "Child Admins may change only their assigned customer's email" });
    }

    const { data: account, error: accountError } = await adminClient
      .from("customer_accounts")
      .select("id,is_active,deleted_at")
      .eq("id", customerId)
      .maybeSingle();
    if (accountError) return json(500, { error: "Could not verify the customer account" });
    if (!account || !account.is_active || account.deleted_at) {
      return json(404, { error: "Active customer account not found" });
    }

    const { data: profile, error: profileError } = await adminClient
      .from("customer_profiles")
      .select("customer_id,email")
      .eq("customer_id", customerId)
      .is("deleted_at", null)
      .maybeSingle();
    if (profileError) return json(500, { error: "Could not load the customer profile" });
    if (!profile) return json(404, { error: "The active customer profile could not be found" });

    const { data: authLink, error: linkError } = await adminClient
      .from("customer_auth_links")
      .select("user_id")
      .eq("customer_id", customerId)
      .is("deleted_at", null)
      .maybeSingle();
    if (linkError) return json(500, { error: "Could not verify the customer login link" });
    if (!authLink) {
      return json(409, { error: "This customer has no linked login account to update" });
    }

    const escapedEmailPattern = email.replace(/[\\%_]/g, "\\$&");
    const { data: existingProfile, error: duplicateProfileError } = await adminClient
      .from("customer_profiles")
      .select("customer_id")
      .ilike("email", escapedEmailPattern)
      .neq("customer_id", customerId)
      .is("deleted_at", null)
      .limit(1);
    if (duplicateProfileError) {
      return json(500, { error: "Could not check whether another customer profile uses this email" });
    }
    if (existingProfile?.length) {
      return json(409, { error: "Another customer profile already uses this email address" });
    }

    const { data: authUserData, error: authUserError } = await adminClient.auth.admin.getUserById(authLink.user_id);
    if (authUserError || !authUserData.user) {
      return json(500, { error: "The customer's linked login account could not be loaded" });
    }
    const previousAuthEmail = authUserData.user.email?.trim().toLowerCase();
    const previousProfileEmail = profile.email.trim().toLowerCase();
    if (previousAuthEmail === email && previousProfileEmail === email) {
      return json(200, {
        success: true,
        operation: emailOperation,
        customer_id: customerId,
        email,
        updated: false,
      });
    }

    const { error: authUpdateError } = await adminClient.auth.admin.updateUserById(authLink.user_id, {
      email,
      email_confirm: true,
    });
    if (authUpdateError) {
      const duplicate = authUpdateError.code === "email_exists"
        || authUpdateError.code === "user_already_exists"
        || String(authUpdateError.message || "").toLowerCase().includes("already registered");
      return json(duplicate ? 409 : 400, {
        error: duplicate
          ? "Another login account already uses this email address"
          : authUpdateError.message || "The customer login email could not be updated",
      });
    }

    const { data: updatedProfile, error: profileUpdateError } = await adminClient
      .from("customer_profiles")
      .update({ email })
      .eq("customer_id", customerId)
      .is("deleted_at", null)
      .select("customer_id,email")
      .maybeSingle();
    if (profileUpdateError || !updatedProfile) {
      const { error: rollbackError } = await adminClient.auth.admin.updateUserById(authLink.user_id, {
        email: authUserData.user.email,
        email_confirm: authUserData.user.email_confirmed_at != null,
      });
      if (rollbackError) {
        return json(500, {
          error: "The profile email update failed and the login email could not be restored. Contact CrestBank support before retrying.",
        });
      }
      return json(500, { error: "The profile email update failed; the login email was restored" });
    }

    return json(200, {
      success: true,
      operation: emailOperation,
      customer_id: customerId,
      email: updatedProfile.email,
      updated: true,
    });
  }

  let body: Record<string, unknown> = emailRequestBody;
  const operation = emailOperation;

  const { data: mother, error: motherError } = await adminClient
    .from("admin_memberships")
    .select("user_id,session_valid_after")
    .eq("user_id", authData.user.id)
    .eq("role", "mother_admin")
    .eq("is_active", true)
    .is("deleted_at", null)
    .maybeSingle();

  if (motherError || !mother) return json(403, { error: "Mother Admin access required" });
  const issuedAt = getIssuedAt(token);
  if (issuedAt === null || Math.floor(new Date(mother.session_valid_after).getTime() / 1000) > issuedAt) {
    return json(401, { error: "Session expired; sign in again" });
  }

  if (operation === "create-customer") {
    const customerId = stringField(body, "customer_id", 128);
    const email = stringField(body, "email", 254).toLowerCase();
    const password = typeof body.password === "string" ? body.password : "";
    const fullName = stringField(body, "full_name", 100);
    const phone = stringField(body, "phone", 200);
    const country = stringField(body, "country", 200);
    const state = stringField(body, "state", 200);
    const city = stringField(body, "city", 200);
    const postalCode = stringField(body, "postal_code", 200);
    const residentialAddress = stringField(body, "residential_address", 160);

    if (!customerId || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !fullName) {
      return json(400, { error: "A valid customer ID, full name, and email are required" });
    }
    if (password.length < 8 || password.length > 72) {
      return json(400, { error: "Temporary password must be between 8 and 72 characters" });
    }
    if ([body.phone, body.country, body.state, body.city, body.postal_code]
      .some((value) => typeof value === "string" && value.trim().length > 200)
      || (typeof body.residential_address === "string" && body.residential_address.trim().length > 160)) {
      return json(400, { error: "A customer profile field is too long" });
    }

    const { data: existingProfile, error: profileLookupError } = await adminClient
      .from("customer_profiles")
      .select("customer_id")
      .ilike("email", email)
      .is("deleted_at", null)
      .maybeSingle();
    if (profileLookupError) return json(500, { error: "Could not check for an existing customer profile" });
    if (existingProfile) return json(409, { error: "A customer profile already uses this email address" });

    let createdAuth: { user: { id: string } | null } | null = null;
    let createAuthError: { code?: string; message?: string } | null = null;
    try {
      ({ data: createdAuth, error: createAuthError } = await adminClient.auth.admin.createUser({
        email,
        password,
        email_confirm: true,
      }));
    } catch {
      return json(502, { error: "The customer Auth account could not be created because the Auth service could not be reached" });
    }
    const createdUser = createdAuth?.user;
    if (createAuthError || !createdUser) {
      const duplicate = createAuthError?.code === "email_exists"
        || createAuthError?.code === "user_already_exists"
        || String(createAuthError?.message || "").toLowerCase().includes("already registered");
      return json(duplicate ? 409 : 400, {
        error: duplicate
          ? "An Auth account already uses this email address"
          : createAuthError?.message ?? "Could not create the customer Auth account",
      });
    }

    let verifiedAuthUser = false;
    try {
      const { data: verifiedAuth, error: verifyAuthError } = await adminClient.auth.admin.getUserById(createdUser.id);
      verifiedAuthUser = !verifyAuthError
        && verifiedAuth.user?.email?.trim().toLowerCase() === email;
    } catch {
      console.error("Could not verify the newly created Auth account through Supabase Auth Admin.");
    }
    if (!verifiedAuthUser) {
      let cleanupFailed = false;
      try {
        const { error: cleanupError } = await adminClient.auth.admin.deleteUser(createdUser.id);
        cleanupFailed = Boolean(cleanupError);
      } catch {
        cleanupFailed = true;
      }
      if (cleanupFailed) {
        return json(500, {
          error: "The newly created Auth account could not be verified or removed. Contact the account owner before retrying.",
        });
      }
      return json(502, { error: "The newly created Auth account could not be verified and was removed." });
    }

    let linkedCustomerId: string | null = null;
    let customerError: { code?: string; message?: string } | null = null;
    try {
      ({ data: linkedCustomerId, error: customerError } = await callerClient.rpc(
        "create_customer_with_auth_link",
        {
          p_customer_id: customerId,
          p_auth_user_id: createdUser.id,
          p_full_name: fullName,
          p_email: email,
          p_phone: phone,
          p_country: country,
          p_state: state,
          p_city: city,
          p_postal_code: postalCode,
          p_residential_address: residentialAddress,
        },
      ));
    } catch (error) {
      customerError = {
        message: error instanceof Error ? error.message : "Database request failed",
      };
    }

    if (customerError || linkedCustomerId !== customerId) {
      let cleanupFailed = false;
      try {
        const { error: cleanupError } = await adminClient.auth.admin.deleteUser(createdUser.id);
        cleanupFailed = Boolean(cleanupError);
      } catch {
        cleanupFailed = true;
      }
      if (cleanupFailed) {
        return json(500, {
          error: "Provisioning did not complete cleanly and the Auth account could not be removed. Customer records may exist; contact the account owner before retrying.",
        });
      }
      const duplicate = customerError?.code === "23505"
        || String(customerError?.message || "").toLowerCase().includes("duplicate key");
      return json(duplicate ? 409 : 400, {
        error: duplicate
          ? "The customer ID or another unique customer value already exists"
          : customerError?.message ?? "Customer records could not be created",
      });
    }

    return json(200, {
      success: true,
      operation: "create-customer",
      email,
      customer_id: customerId,
      email_confirmed: true,
      message: "Customer created and can sign in with the supplied password.",
    });
  }

  if (!["invite-child", "invite-customer"].includes(typeof operation === "string" ? operation : "")) {
    return json(400, { error: "Unsupported operation" });
  }

  const email = stringField(body, "email", 254).toLowerCase();
  const customerId = stringField(body, "customer_id", 128);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !customerId) {
    return json(400, { error: "A valid email and customer ID are required" });
  }

  const { data: account, error: accountError } = await adminClient
    .from("customer_accounts")
    .select("id,is_active,deleted_at")
    .eq("id", customerId)
    .maybeSingle();
  if (accountError || !account || !account.is_active || account.deleted_at) {
    return json(404, { error: "Active customer account not found" });
  }

  if (operation === "invite-child") {
    const { data: existingChild, error: childCheckError } = await adminClient
      .from("admin_memberships")
      .select("user_id")
      .eq("role", "child_admin")
      .is("deleted_at", null)
      .maybeSingle();
    if (childCheckError) return json(500, { error: "Could not verify Child Admin membership" });
    if (existingChild) return json(409, { error: "A Child Admin is already provisioned" });
  } else {
    const { data: profile, error: profileError } = await adminClient
      .from("customer_profiles")
      .select("email,deleted_at")
      .eq("customer_id", customerId)
      .maybeSingle();
    if (profileError || !profile || profile.deleted_at || profile.email.trim().toLowerCase() !== email) {
      return json(400, { error: "Email must match the active customer profile" });
    }
    const { data: existingLink, error: linkError } = await adminClient
      .from("customer_auth_links")
      .select("user_id")
      .eq("customer_id", customerId)
      .is("deleted_at", null)
      .maybeSingle();
    if (linkError) return json(500, { error: "Could not verify customer login link" });
    if (existingLink) return json(409, { error: "This customer already has a login" });
  }

  const redirectTo = Deno.env.get("CRESTBANK_INVITE_REDIRECT_URL");
  const inviteOptions = redirectTo ? { redirectTo } : undefined;
  const { data: invited, error: inviteError } = await adminClient.auth.admin.inviteUserByEmail(email, inviteOptions);
  if (inviteError || !invited.user) return json(400, { error: inviteError?.message ?? "Invitation failed" });

  const now = new Date().toISOString();
  const insertRow = operation === "invite-child"
    ? { user_id: invited.user.id, role: "child_admin", customer_id: customerId, is_active: true, session_valid_after: now }
    : { user_id: invited.user.id, customer_id: customerId, session_valid_after: now };

  const table = operation === "invite-child" ? "admin_memberships" : "customer_auth_links";
  const { error: linkInsertError } = await adminClient.from(table).insert(insertRow);
  if (linkInsertError) {
    const { error: cleanupError } = await adminClient.auth.admin.deleteUser(invited.user.id);
    if (cleanupError) {
      return json(500, { error: "The invitation could not be linked and its Auth account could not be removed. Contact the account owner." });
    }
    return json(500, { error: "Invitation could not be linked to the CrestBank account" });
  }

  return json(200, {
    success: true,
    operation,
    email,
    customer_id: customerId,
    message: "Invitation sent. The invited user must complete the Supabase email invitation before signing in.",
  });
});
