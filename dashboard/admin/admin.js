window.CrestBankAdminAuth.requireRole("mother_admin")
  .then((ownerSession) => {
    if (!ownerSession) return;
    initializeOwnerDashboard();
    document.body.classList.remove("admin-auth-pending");
  })
  .catch((error) => {
    console.error("Could not verify the administrator page session.");
    window.location.replace(`login.html?reason=${encodeURIComponent("verification")}`);
  });

function initializeOwnerDashboard() {
  const store = window.CrestBankDemoStore;
  const adminSidebar = document.querySelector(".admin-sidebar");
  const adminScrim = document.querySelector(".admin-scrim");
  const adminToggle = document.querySelector("[data-admin-toggle]");
  const adminStatus = document.querySelector("[data-admin-error]");
  const notificationCustomerSelect = document.querySelector("[data-notification-customer]");
  const profileForm = document.querySelector("[data-profile-form]");
  const addBalanceForm = document.querySelector("[data-add-balance-form]");
  const createCustomerForm = document.querySelector("[data-create-customer-form]");
  const createCustomerStatus = document.querySelector("[data-create-customer-status]");
  const createCustomerSubmit = document.querySelector("[data-create-customer-submit]");
  const createCustomerPictureInput = createCustomerForm.elements.namedItem("profile_picture");
  const createCustomerPicturePreview = document.querySelector("[data-create-customer-picture-preview]");
  const notificationForm = document.querySelector("[data-notification-form]");
  const supportForm = document.querySelector("[data-support-form]");
  const childAdminForm = document.querySelector("[data-child-admin-form]");
  const customerListStatus = document.querySelector("[data-customer-list-status]");
  const customerStatusFilter = document.querySelector("[data-customer-status-filter]");
  let customerId = store.getCurrentCustomerId();
  let customer;
  let liveCustomers = null;
  let liveCustomer = null;
  let liveChildAdmin = null;
  let editingNotificationId = null;
  let liveNotifications = null;
  let liveNotificationHistory = [];
  let notificationLoadError = null;
  let notificationRequestId = 0;
  let profilePicturePreviewUrl = null;
  let profilePictureRequestId = 0;
  let createCustomerPicturePreviewUrl = null;
  let createCustomerPictureRequestId = 0;
  const pendingBalanceOperations = new Map();
  let balanceAddInProgress = false;
  let supportRequestId = 0;
  let liveCardRequests = null;
  let cardRequestRequestId = 0;
  let financialRequestId = 0;

  function showStatus(element, message, isError = false) {
    element.textContent = message;
    element.classList.add("is-visible");
    element.classList.toggle("is-error", isError);
  }

  function createCustomerId() {
    if (window.crypto && typeof window.crypto.randomUUID === "function") {
      return `customer-${window.crypto.randomUUID()}`;
    }
    if (window.crypto && typeof window.crypto.getRandomValues === "function") {
      const bytes = window.crypto.getRandomValues(new Uint8Array(16));
      const value = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
      return `customer-${value}`;
    }
    throw new Error("Secure random ID generation is unavailable in this browser.");
  }

  function createBalanceRequestId() {
    if (window.crypto && typeof window.crypto.randomUUID === "function") {
      return window.crypto.randomUUID();
    }
    if (window.crypto && typeof window.crypto.getRandomValues === "function") {
      const bytes = window.crypto.getRandomValues(new Uint8Array(16));
      bytes[6] = (bytes[6] & 0x0f) | 0x40;
      bytes[8] = (bytes[8] & 0x3f) | 0x80;
      const value = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
      return `${value.slice(0, 8)}-${value.slice(8, 12)}-${value.slice(12, 16)}-${value.slice(16, 20)}-${value.slice(20)}`;
    }
    throw new Error("Secure submission ID generation is unavailable in this browser.");
  }

  function localDateString(date = new Date()) {
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
  }

  function customerCreateProfile() {
    return {
      full_name: createCustomerForm.elements.namedItem("full_name").value.trim(),
      email: createCustomerForm.elements.namedItem("email").value.trim().toLowerCase(),
      phone: createCustomerForm.elements.namedItem("phone").value.trim(),
      country: createCustomerForm.elements.namedItem("country").value.trim(),
      state: createCustomerForm.elements.namedItem("state").value.trim(),
      city: createCustomerForm.elements.namedItem("city").value.trim(),
      postal_code: createCustomerForm.elements.namedItem("postal_code").value.trim(),
      residential_address: createCustomerForm.elements.namedItem("residential_address").value.trim()
    };
  }

  function setCreateCustomerBusy(isBusy) {
    createCustomerSubmit.disabled = isBusy;
    createCustomerForm.querySelector("[data-create-customer-cancel]").disabled = isBusy;
    createCustomerPictureInput.disabled = isBusy;
  }

  function clearCreateCustomerPicturePreview() {
    if (createCustomerPicturePreviewUrl) {
      URL.revokeObjectURL(createCustomerPicturePreviewUrl);
      createCustomerPicturePreviewUrl = null;
    }
    createCustomerPicturePreview.removeAttribute("src");
    createCustomerPicturePreview.hidden = true;
  }

  function formatUsd(amount) {
    return new Intl.NumberFormat("en-US", {
      style: "currency",
      currency: "USD",
      minimumFractionDigits: 2
    }).format(amount);
  }

  function formatCurrency(amount, currency) {
    const numericAmount = Number(amount);
    if (!Number.isFinite(numericAmount)) return `${amount} ${currency}`;
    try {
      return new Intl.NumberFormat("en-US", {
        style: "currency",
        currency,
        minimumFractionDigits: 2
      }).format(numericAmount);
    } catch (error) {
      return `${numericAmount.toFixed(2)} ${currency}`;
    }
  }

  function formatCurrencyTotals(totals) {
    const values = totals.map((total) =>
      `${total.currency} ${formatCurrency(total.balance, total.currency)}`
    );
    if (!totals.some((total) => total.currency === "USD")) {
      values.unshift("USD $0.00");
    }
    return values.join(" · ");
  }

  async function loadOverviewBalanceTotals() {
    const value = document.querySelector("[data-stat-total-balance]");
    const status = document.querySelector("[data-stat-balance-status]");
    value.textContent = "Loading…";
    showStatus(status, "Loading balances from Supabase…");
    try {
      const totals = await window.CrestBankAdminAuth.getAccessibleBalanceTotals();
      value.textContent = formatCurrencyTotals(totals);
      showStatus(status, "Permitted active-account balances. Simulated only.");
    } catch (error) {
      value.textContent = "Unavailable";
      showStatus(
        status,
        `Balance totals could not be loaded: ${error.message || "Supabase request failed."}`,
        true
      );
    }
  }

  async function loadDashboardStatistics() {
    const totalCustomers = document.querySelector("[data-stat-total-customers]");
    const activeCustomers = document.querySelector("[data-stat-active-customers]");
    const inactiveCustomers = document.querySelector("[data-stat-inactive-customers]");
    const transactions = document.querySelector("[data-stat-transactions]");
    const pendingRequests = document.querySelector("[data-stat-pending-requests]");
    const status = document.querySelector("[data-statistics-status]");
    [totalCustomers, activeCustomers, inactiveCustomers, transactions, pendingRequests]
      .forEach((value) => { value.textContent = "Loading…"; });
    showStatus(status, "Loading dashboard statistics from Supabase…");

    try {
      const statistics = await window.CrestBankAdminAuth.getMotherAdminDashboardStatistics();
      totalCustomers.textContent = String(statistics.customers.total);
      activeCustomers.textContent = String(statistics.customers.active);
      inactiveCustomers.textContent = String(statistics.customers.inactive);
      transactions.textContent = String(statistics.transactions.total);
      pendingRequests.textContent = String(statistics.pendingCardRequests);
      document.querySelector("[data-stat-transactions-detail]").textContent =
        `${statistics.transactions.completed} completed`;
      showStatus(status, "Counts from permitted Supabase records. Balance adjustments are excluded from transaction counts.");
    } catch (error) {
      [totalCustomers, activeCustomers, inactiveCustomers, transactions, pendingRequests]
        .forEach((value) => { value.textContent = "Unavailable"; });
      document.querySelector("[data-stat-transactions-detail]").textContent = "";
      showStatus(
        status,
        `Dashboard statistics could not be loaded: ${error.message || "Supabase request failed."}`,
        true
      );
    }
  }

  function escapeText(value) {
    return String(value || "");
  }

  function formatRegistrationDate(value) {
    if (!value) return "Not available";
    const date = new Date(value);
    return Number.isNaN(date.getTime())
      ? "Not available"
      : new Intl.DateTimeFormat("en-US", { dateStyle: "medium" }).format(date);
  }

  function formatDateTime(value) {
    if (!value) return "Date not available";
    const date = new Date(value);
    return Number.isNaN(date.getTime())
      ? "Date not available"
      : new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeStyle: "short" }).format(date);
  }

  function renderCustomerOptions() {
    const list = document.querySelector("[data-customer-list]");
    list.replaceChildren();
    const visibleCustomers = (liveCustomers || []).filter((record) =>
      record.id !== liveChildAdmin?.customer_id
    );
    if (liveCustomers === null) {
      list.textContent = "Loading customer accounts…";
    } else {
      const search = document.querySelector("[data-customer-search]").value.trim().toLowerCase();
      const statusFilter = customerStatusFilter.value;
      const matchingCustomers = visibleCustomers.filter((record) => {
        const profile = record.profile || {};
        const matchesSearch = [profile.full_name, profile.email, record.id].some((value) =>
          String(value || "").toLowerCase().includes(search)
        );
        const matchesStatus = statusFilter === "all"
          || (statusFilter === "active" ? record.is_active : !record.is_active);
        return matchesSearch && matchesStatus;
      });

      if (!matchingCustomers.length) {
        const empty = document.createElement("p");
        empty.className = "admin-empty";
        empty.textContent = visibleCustomers.length
          ? "No customer accounts match these search and status filters."
          : "No customer accounts were found.";
        list.append(empty);
      }

      matchingCustomers.forEach((record) => {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "admin-customer-option admin-customer-card";
        const name = document.createElement("strong");
        name.textContent = record.profile?.full_name || "Profile unavailable";
        const email = document.createElement("span");
        email.textContent = record.profile?.email || "No profile email";
        const id = document.createElement("code");
        id.textContent = record.id;
        const status = document.createElement("small");
        status.textContent = record.is_active ? "Active" : "Inactive";
        if (!record.is_active) status.classList.add("is-inactive");
        const registration = document.createElement("span");
        registration.textContent = `Registered ${formatRegistrationDate(record.created_at)}`;
        button.append(name, email, id, status, registration);
        button.addEventListener("click", () => selectLiveCustomer(record.id));
        list.append(button);
      });

      showStatus(
        customerListStatus,
        visibleCustomers.length ? `${visibleCustomers.length} customer account${visibleCustomers.length === 1 ? "" : "s"} loaded.` : "No customer accounts were found."
      );
    }

    const sidebarCustomers = document.querySelector("[data-sidebar-customers]");
    sidebarCustomers.replaceChildren();
    visibleCustomers.forEach((record) => {
      const link = document.createElement("a");
      link.href = "#customer-account";
      link.className = `admin-nav-link admin-customer-nav${record.id === (liveCustomer && liveCustomer.id) ? " is-active" : ""}`;
      link.dataset.customerNav = record.id;
      const icon = document.createElementNS("http://www.w3.org/2000/svg", "svg");
      icon.setAttribute("class", "admin-icon");
      const use = document.createElementNS("http://www.w3.org/2000/svg", "use");
      use.setAttribute("href", "#admin-icon-user");
      icon.append(use);
      const label = document.createElement("span");
      label.textContent = record.profile?.full_name || record.profile?.email || record.id;
      link.append(icon, label);
      link.addEventListener("click", (event) => {
        event.preventDefault();
        selectLiveCustomer(record.id);
        closeAdminSidebar();
      });
      sidebarCustomers.append(link);
    });

    notificationCustomerSelect.replaceChildren();
    visibleCustomers.forEach((record) => {
      const notificationOption = document.createElement("option");
      notificationOption.value = record.id;
      notificationOption.textContent = record.profile?.full_name || record.profile?.email || record.id;
      notificationCustomerSelect.append(notificationOption);
    });
    if (visibleCustomers.some((record) => record.id === liveCustomer?.id)) {
      notificationCustomerSelect.value = liveCustomer.id;
    } else if (visibleCustomers.length) {
      notificationCustomerSelect.value = visibleCustomers[0].id;
    }

    const availableOptions = (liveCustomers || []).filter((record) => record.is_active);
    document.querySelectorAll("[data-child-admin-assignment]").forEach((select) => {
      const selected = select.value;
      select.replaceChildren();
      availableOptions.forEach((record) => {
        const option = document.createElement("option");
        option.value = record.id;
        option.textContent = `${record.profile?.full_name || record.profile?.email || record.id} · ${record.id}`;
        select.append(option);
      });
      if (availableOptions.some((record) => record.id === liveChildAdmin?.customer_id)) {
        select.value = liveChildAdmin.customer_id;
      } else if (availableOptions.some((record) => record.id === selected)) {
        select.value = selected;
      } else if (availableOptions.length) {
        select.value = availableOptions[0].id;
      }
    });
  }

  function renderCustomerBalances(balances) {
    const container = document.querySelector("[data-account-balances]");
    container.replaceChildren();
    if (!balances.length) {
      const empty = document.createElement("p");
      empty.className = "admin-empty";
      empty.textContent = "No stored balance records exist for this customer.";
      container.append(empty);
      return;
    }
    balances.forEach((balance) => {
      const item = document.createElement("article");
      item.className = "admin-list-item";
      const amount = document.createElement("strong");
      amount.textContent = formatCurrency(balance.balance, balance.currency);
      const label = document.createElement("p");
      label.textContent = "Stored simulated balance — not real funds.";
      const updated = document.createElement("time");
      if (balance.updated_at) {
        updated.dateTime = balance.updated_at;
        updated.textContent = `Updated ${formatRegistrationDate(balance.updated_at)}`;
      } else {
        updated.textContent = "Update time not available";
      }
      item.append(amount, label, updated);
      container.append(item);
    });
  }

  function renderCustomerActivity(activity) {
    const container = document.querySelector("[data-account-activity]");
    container.replaceChildren();
    if (!activity.length) {
      const empty = document.createElement("p");
      empty.className = "admin-empty";
      empty.textContent = "No transaction or account-activity records exist for this customer.";
      container.append(empty);
      return;
    }
    activity.forEach((record) => {
      const item = document.createElement("article");
      item.className = "admin-list-item";
      const heading = document.createElement("strong");
      const isAdministrativeReset = record.activity_type === "migration_reset"
        || record.source_type === "administrative_balance_reset";
      const isBalanceAdditionActivity = record.source_type === "account_activity"
        && record.activity_type === "other"
        && record.direction === "incoming"
        && record.reference?.startsWith("balance-add:");
      const isBalanceDebitActivity = record.source_type === "account_activity"
        && record.activity_type === "withdrawal"
        && record.direction === "outgoing"
        && record.reference?.startsWith("balance-debit:");
      const activityLabel = isAdministrativeReset
        ? "Administrative simulated-balance reset (audit amount)"
        : record.source_type === "balance_adjustment"
          ? "Simulated balance adjustment"
          : isBalanceDebitActivity
            ? "Simulated balance debit"
          : isBalanceAdditionActivity
            ? "Simulated balance addition activity"
            : [record.activity_type, record.direction].filter(Boolean).join(" · ") || "Account activity";
      heading.textContent = `${activityLabel} · ${formatCurrency(record.amount, record.currency)}`;

      const details = document.createElement("p");
      const metadata = [
        `ID: ${record.reference || record.feed_id}`,
        record.status && `Status: ${record.status}`,
        record.description,
        record.effective_date && `Effective date: ${record.effective_date}`
      ].filter(Boolean);
      details.textContent = metadata.join(" · ") || "No additional details.";

      const timestamp = document.createElement("time");
      if (record.recorded_at) {
        timestamp.dateTime = record.recorded_at;
        timestamp.textContent = formatDateTime(record.recorded_at);
      } else {
        timestamp.textContent = "Date not available";
      }
      item.append(heading, details, timestamp);
      container.append(item);
    });
  }

  function clearCustomerFinancialRecords() {
    financialRequestId += 1;
    document.querySelector("[data-account-balances]").replaceChildren();
    document.querySelector("[data-account-activity]").replaceChildren();
    showStatus(document.querySelector("[data-account-balances-status]"), "Select a customer to view stored balances.");
    showStatus(document.querySelector("[data-account-activity-status]"), "Select a customer to view account activity.");
  }

  async function loadCustomerFinancialRecords(selectedCustomerId) {
    const requestId = ++financialRequestId;
    const balancesStatus = document.querySelector("[data-account-balances-status]");
    const activityStatus = document.querySelector("[data-account-activity-status]");
    showStatus(balancesStatus, "Loading stored balances…");
    showStatus(activityStatus, "Loading transaction history…");
    document.querySelector("[data-account-balances]").replaceChildren();
    document.querySelector("[data-account-activity]").replaceChildren();

    const [balancesResult, activityResult] = await Promise.allSettled([
      window.CrestBankAdminAuth.listCustomerBalances(selectedCustomerId),
      window.CrestBankAdminAuth.listCustomerActivity(selectedCustomerId)
    ]);
    if (requestId !== financialRequestId || liveCustomer?.id !== selectedCustomerId) return;

    if (balancesResult.status === "fulfilled") {
      renderCustomerBalances(balancesResult.value);
      showStatus(balancesStatus, `${balancesResult.value.length} stored balance record${balancesResult.value.length === 1 ? "" : "s"} loaded.`);
    } else {
      document.querySelector("[data-account-balances]").replaceChildren();
      showStatus(
        balancesStatus,
        `Could not load stored balances: ${balancesResult.reason?.message || "Supabase request failed."}`,
        true
      );
    }

    if (activityResult.status === "fulfilled") {
      renderCustomerActivity(activityResult.value);
      showStatus(
        activityStatus,
        `${activityResult.value.length} account-activity or balance-audit record${activityResult.value.length === 1 ? "" : "s"} loaded.`
      );
    } else {
      document.querySelector("[data-account-activity]").replaceChildren();
      showStatus(
        activityStatus,
        `Could not load transaction history: ${activityResult.reason?.message || "Supabase request failed."}`,
        true
      );
    }
  }

  function renderLiveCustomerDetails() {
    if (!liveCustomer) return;
    const details = document.querySelector("[data-customer-details]");
    details.replaceChildren();
    const profile = liveCustomer.profile || {};
    [
      ["Customer ID", liveCustomer.id],
      ["Account status", liveCustomer.is_active ? "Active" : "Inactive"],
      ["Registered", formatRegistrationDate(liveCustomer.created_at)],
      ["Profile created", formatRegistrationDate(profile.created_at)],
      ["Profile updated", formatRegistrationDate(profile.updated_at)],
      ["Authentication link", liveCustomer.hasLinkedAuth ? "Linked" : "Not linked"],
      ["Full name", profile.full_name],
      ["Email", profile.email],
      ["Phone", profile.phone],
      ["Country", profile.country],
      ["State / Province", profile.state],
      ["City", profile.city],
      ["Postal / ZIP code", profile.postal_code],
      ["Residential address", profile.residential_address]
    ].forEach(([label, value]) => {
      const row = document.createElement("div");
      const term = document.createElement("dt");
      const detail = document.createElement("dd");
      term.textContent = label;
      detail.textContent = value || "Not provided";
      row.append(term, detail);
      details.append(row);
    });
    document.querySelector("[data-customer-toggle]").textContent =
      liveCustomer.is_active ? "Deactivate customer" : "Activate customer";
    document.querySelector("[data-customer-toggle]").disabled = false;
    document.querySelector("[data-selected-customer-title]").textContent =
      profile.full_name || "Customer account";
    document.querySelector("[data-selected-customer-subtitle]").textContent =
      `${profile.email || "No profile email"} · ${liveCustomer.id} · ${liveCustomer.is_active ? "Active" : "Inactive"}`;
  }

  function renderLiveProfile() {
    const profile = liveCustomer && liveCustomer.profile;
    if (!profile) {
      profileForm.querySelectorAll("input").forEach((input) => { input.disabled = true; });
      profileForm.querySelector('button[type="submit"]').disabled = true;
      document.querySelector("[data-profile-status]").textContent =
        "No active profile is available to edit.";
      return;
    }

    const fields = {
      name: profile.full_name,
      email: profile.email,
      phone: profile.phone,
      country: profile.country,
      state: profile.state,
      city: profile.city,
      postalCode: profile.postal_code,
      address: profile.residential_address
    };
    for (const [field, value] of Object.entries(fields)) {
      const input = profileForm.elements.namedItem(field);
      input.disabled = false;
      input.value = value || "";
    }
    profileForm.elements.namedItem("email").readOnly = true;
    const pictureInput = profileForm.elements.namedItem("picture");
    pictureInput.disabled = false;
    profileForm.querySelector('button[type="submit"]').disabled = false;
    const requestId = ++profilePictureRequestId;
    const preview = document.querySelector("[data-profile-preview]");
    const fallback = document.querySelector("[data-profile-image-fallback]");
    preview.hidden = true;
    fallback.hidden = false;
    if (profilePicturePreviewUrl) {
      URL.revokeObjectURL(profilePicturePreviewUrl);
      profilePicturePreviewUrl = null;
    }
    if (profile.profile_picture_path) {
      window.CrestBankAdminAuth.getCustomerProfilePictureUrl(liveCustomer.id, profile.profile_picture_path)
        .then((url) => {
          if (requestId !== profilePictureRequestId || !url) return;
          preview.src = url;
          preview.hidden = false;
          fallback.hidden = true;
        })
        .catch((error) => {
          if (requestId !== profilePictureRequestId) return;
          showStatus(
            document.querySelector("[data-profile-status]"),
            `Profile picture could not be loaded: ${error.message || "Supabase Storage request failed."}`,
            true
          );
        });
    }
  }

  async function loadLiveCustomers() {
    showStatus(customerListStatus, "Loading customer accounts…");
    liveCustomers = await window.CrestBankAdminAuth.listCustomerAccounts();
    renderCustomerOptions();
    if (liveCustomer) {
      liveCustomer = liveCustomers.find((record) => record.id === liveCustomer.id) || null;
      if (liveCustomer) {
        renderLiveCustomerDetails();
        renderLiveProfile();
        await loadManagedCustomerSupport(liveCustomer.id);
        await loadManagedCustomerNotifications(liveCustomer.id);
      } else {
        clearLiveCustomerSelection();
      }
    }
  }

  function clearLiveCustomerSelection() {
    liveCustomer = null;
    liveNotifications = null;
    liveNotificationHistory = [];
    notificationCustomerSelect.replaceChildren();
    loadManagedCustomerNotifications(null);
    document.querySelector("[data-customer-details]").replaceChildren();
    document.querySelector("[data-selected-customer-title]").textContent = "Customer account";
    document.querySelector("[data-selected-customer-subtitle]").textContent =
      "Select a customer account to view its details.";
    document.querySelector("[data-customer-toggle]").disabled = true;
    profileForm.reset();
    renderLiveProfile();
    supportForm.reset();
    supportForm.querySelectorAll("input, button").forEach((input) => { input.disabled = true; });
    showStatus(document.querySelector("[data-support-status]"), "Select a customer account to load its support contacts.");
    addBalanceForm.reset();
    addBalanceForm.querySelectorAll("input, button").forEach((input) => { input.disabled = true; });
    addBalanceForm.elements.namedItem("effectiveDate").value = localDateString();
    showStatus(document.querySelector("[data-add-balance-status]"), "Select a customer to add a balance.");
    clearCustomerFinancialRecords();
  }

  async function loadManagedCustomerSupport(selectedCustomerId) {
    const requestId = ++supportRequestId;
    const submitButton = supportForm.querySelector('button[type="submit"]');
    supportForm.querySelectorAll("input").forEach((input) => { input.disabled = true; });
    submitButton.disabled = true;
    supportForm.reset();
    showStatus(document.querySelector("[data-support-status]"), "Loading customer support contacts from Supabase…");
    try {
      const contacts = await window.CrestBankAdminAuth.getManagedCustomerSupport(selectedCustomerId);
      if (requestId !== supportRequestId || liveCustomer?.id !== selectedCustomerId) return;
      supportForm.elements.namedItem("email").value = contacts.email || "";
      supportForm.elements.namedItem("phone").value = contacts.phone || "";
      supportForm.querySelectorAll("input").forEach((input) => { input.disabled = false; });
      submitButton.disabled = false;
      showStatus(
        document.querySelector("[data-support-status]"),
        contacts.email || contacts.phone
          ? "Support contacts loaded from Supabase."
          : "No support contacts are set for this customer yet."
      );
    } catch (error) {
      if (requestId !== supportRequestId || liveCustomer?.id !== selectedCustomerId) return;
      showStatus(
        document.querySelector("[data-support-status]"),
        error.message || "Customer support contacts could not be loaded.",
        true
      );
    }
  }

  function selectLiveCustomer(id) {
    liveCustomer = (liveCustomers || []).find((record) => record.id === id) || null;
    if (!liveCustomer) return;
    try {
      window.sessionStorage.setItem("crestbank-mother-admin-selected-customer", id);
    } catch (error) {
      console.warn("The selected customer could not be remembered for this browser tab.");
    }
    renderCustomerOptions();
    notificationCustomerSelect.value = id;
    renderLiveCustomerDetails();
    renderLiveProfile();
    addBalanceForm.querySelectorAll("input, button").forEach((input) => { input.disabled = false; });
    if (!addBalanceForm.elements.namedItem("effectiveDate").value) {
      addBalanceForm.elements.namedItem("effectiveDate").value = localDateString();
    }
    showStatus(document.querySelector("[data-add-balance-status]"), "Enter the amount and transaction date.");
    showOwnerView("customer");
    loadManagedCustomerSupport(id);
    loadCustomerFinancialRecords(id);
    loadManagedCustomerNotifications(id);
  }

  clearLiveCustomerSelection();

  addBalanceForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (balanceAddInProgress) return;
    if (!liveCustomer) {
      showStatus(document.querySelector("[data-add-balance-status]"), "Select a customer before adjusting a balance.", true);
      return;
    }
    if (!addBalanceForm.reportValidity()) return;

    const operation = event.submitter?.dataset.balanceOperation === "subtraction"
      ? "subtraction"
      : "addition";
    const operationLabel = operation === "subtraction" ? "subtraction" : "addition";
    const selectedCustomerId = liveCustomer.id;
    const amount = addBalanceForm.elements.namedItem("amount").value;
    const effectiveDate = addBalanceForm.elements.namedItem("effectiveDate").value;
    const description = addBalanceForm.elements.namedItem("description").value.trim()
      || `Simulated balance ${operation}`;
    const fingerprint = JSON.stringify([selectedCustomerId, operation, amount, description, effectiveDate]);
    let pendingOperation = pendingBalanceOperations.get(fingerprint);
    if (!pendingOperation) {
      try {
        pendingOperation = { requestId: createBalanceRequestId() };
        pendingBalanceOperations.set(fingerprint, pendingOperation);
      } catch (error) {
        showStatus(document.querySelector("[data-add-balance-status]"), error.message, true);
        return;
      }
    }

    balanceAddInProgress = true;
    const submitButtons = addBalanceForm.querySelectorAll("[data-balance-operation]");
    submitButtons.forEach((button) => { button.disabled = true; });
    showStatus(
      document.querySelector("[data-add-balance-status]"),
      `${operation === "subtraction" ? "Subtracting" : "Adding"} simulated balance and saving its activity and notification…`
    );
    try {
      const requestReference = pendingOperation.requestId;
      const saveBalanceOperation = operation === "subtraction"
        ? window.CrestBankAdminAuth.subtractCustomerBalance
        : window.CrestBankAdminAuth.addCustomerBalance;
      const result = await saveBalanceOperation(
        selectedCustomerId,
        amount,
        description,
        effectiveDate,
        requestReference
      );
      if (result.confirmed === true) pendingBalanceOperations.delete(fingerprint);
      if (liveCustomer?.id === selectedCustomerId) {
        if (result.confirmed === true) {
          addBalanceForm.elements.namedItem("amount").value = "";
          addBalanceForm.elements.namedItem("description").value = "";
          addBalanceForm.elements.namedItem("effectiveDate").value = localDateString();
        }
        await loadCustomerFinancialRecords(selectedCustomerId);
        const reference = result.confirmation_reference || result.adjustment_id || requestReference;
        if (result.confirmed === false) {
          showStatus(
            document.querySelector("[data-add-balance-status]"),
            `Balance ${operationLabel} submitted, but confirmation is incomplete. Reference: ${reference}. Retry only with the same operation and details.`,
            true
          );
        } else {
          showStatus(
            document.querySelector("[data-add-balance-status]"),
            `${formatCurrency(result.amount, result.currency)} ${operation === "subtraction" ? "subtracted" : "added"}. New simulated balance: ${formatCurrency(result.balance, result.currency)}. Customer notification and activity saved.`
          );
        }
      }
      await Promise.all([loadOverviewBalanceTotals(), loadDashboardStatistics()]);
    } catch (error) {
      showStatus(
        document.querySelector("[data-add-balance-status]"),
        `${error.message || `The balance ${operationLabel} could not be completed.`} If the request may have completed, retry without changing the operation, amount, date, or description.`,
        true
      );
    } finally {
      balanceAddInProgress = false;
      submitButtons.forEach((button) => { button.disabled = !liveCustomer; });
    }
  });

  function renderDetails() {
    const details = document.querySelector("[data-customer-details]");
    details.replaceChildren();
    [
      ["Customer ID", customer.id],
      ["Name", customer.profile.name],
      ["Email", customer.profile.email],
      ["Status", customer.isActive ? "Active" : "Inactive"],
      ["Notifications", customer.notifications.length],
      ["Card requests", customer.cardRequests.length]
    ].forEach(([label, value]) => {
      const row = document.createElement("div");
      const term = document.createElement("dt");
      const detail = document.createElement("dd");
      term.textContent = label;
      detail.textContent = escapeText(value);
      row.append(term, detail);
      details.append(row);
    });
    document.querySelector("[data-customer-toggle]").textContent = customer.isActive
      ? "Deactivate customer"
      : "Activate customer";
    document.querySelector("[data-selected-customer-title]").textContent = customer.profile.name || "Customer account";
    document.querySelector("[data-selected-customer-subtitle]").textContent =
      `${customer.profile.email} · ${customer.id} · ${customer.isActive ? "Active" : "Inactive"}`;
  }

  function renderNotifications() {
    const container = document.querySelector("[data-admin-notifications]");
    const historyContainer = document.querySelector("[data-notification-history]");
    const status = document.querySelector("[data-notification-load-status]");
    container.replaceChildren();
    historyContainer.replaceChildren();
    if (!liveCustomer) {
      container.textContent = "Select a customer to view recent notifications.";
      historyContainer.textContent = "Select a customer to view notification history.";
      showStatus(status, "Select a customer account to load its notifications.");
      return;
    }
    if (liveNotifications === null) {
      container.textContent = notificationLoadError ? "Recent notifications could not be loaded." : "Loading recent notifications…";
      historyContainer.textContent = notificationLoadError ? "Notification history could not be loaded." : "Loading notification history…";
      return;
    }
    if (!liveNotifications.length) {
      const empty = document.createElement("p");
      empty.className = "admin-empty";
      empty.textContent = "No dashboard notifications for this customer.";
      container.append(empty);
    }
    liveNotifications.forEach((notification) => {
      const item = document.createElement("article");
      item.className = "admin-list-item";
      const title = document.createElement("strong");
      title.textContent = notification.title;
      const message = document.createElement("p");
      message.textContent = notification.message;
      const time = document.createElement("time");
      time.dateTime = notification.created_at;
      time.textContent = new Date(notification.created_at).toLocaleString();
      const readStatus = document.createElement("p");
      readStatus.textContent = notification.read_state_available === false
        ? "Read status unavailable"
        : notification.read_at
          ? `Read ${new Date(notification.read_at).toLocaleString()}`
          : "Unread";
      item.append(title, message, time, readStatus);
      container.append(item);
    });
    renderHistoryItems(historyContainer, liveNotificationHistory.map((entry) => ({
      title: `${entry.action}: ${entry.title_snapshot}`,
      description: `${entry.customer_id} · ${entry.message_snapshot}`,
      timestamp: entry.occurred_at
    })), "No notification history for this customer.");
  }

  async function loadManagedCustomerNotifications(selectedCustomerId) {
    const requestId = ++notificationRequestId;
    const status = document.querySelector("[data-notification-load-status]");
    if (!selectedCustomerId) {
      liveNotifications = null;
      liveNotificationHistory = [];
      renderNotifications();
      return;
    }
    liveNotifications = null;
    liveNotificationHistory = [];
    notificationLoadError = null;
    showStatus(status, "Loading notifications from Supabase…");
    renderNotifications();
    try {
      const result = await window.CrestBankAdminAuth.listManagedCustomerNotifications(selectedCustomerId);
      if (requestId !== notificationRequestId || liveCustomer?.id !== selectedCustomerId) return;
      liveNotifications = result.notifications;
      liveNotificationHistory = result.history;
      notificationLoadError = null;
      renderLiveCustomerDetails();
      renderNotifications();
      const readStateMessage = result.readStateAvailable
        ? ""
        : " Read status is unavailable because notification read-state storage is not configured.";
      showStatus(
        status,
        `${liveNotifications.length} notification${liveNotifications.length === 1 ? "" : "s"} loaded from Supabase.${readStateMessage}`
      );
    } catch (error) {
      if (requestId !== notificationRequestId || liveCustomer?.id !== selectedCustomerId) return;
      liveNotifications = null;
      liveNotificationHistory = [];
      notificationLoadError = error;
      renderNotifications();
      showStatus(status, `Notifications could not be loaded: ${error.message || "Supabase request failed."}`, true);
    }
  }

  function renderHistoryItems(container, entries, emptyMessage) {
    container.replaceChildren();
    if (!entries.length) {
      const empty = document.createElement("p");
      empty.className = "admin-empty";
      empty.textContent = emptyMessage;
      container.append(empty);
      return;
    }
    entries.forEach((entry) => {
      const item = document.createElement("article");
      item.className = "admin-list-item";
      const title = document.createElement("strong");
      title.textContent = entry.title;
      const description = document.createElement("p");
      description.textContent = entry.description;
      const time = document.createElement("time");
      time.dateTime = entry.timestamp;
      time.textContent = new Date(entry.timestamp).toLocaleString();
      item.append(title, description, time);
      container.append(item);
    });
  }

  function renderCardRequests() {
    const container = document.querySelector("[data-card-request-list]");
    const requestLoadStatus = document.querySelector("[data-card-request-status]");
    container.replaceChildren();
    if (liveCardRequests === null) {
      container.textContent = "Loading card requests…";
      return;
    }
    if (!liveCardRequests.length) {
      const empty = document.createElement("p");
      empty.className = "admin-empty";
      empty.textContent = "No customer card requests have been submitted yet.";
      container.append(empty);
      return;
    }

    liveCardRequests.forEach((request) => {
      const card = document.createElement("article");
      card.className = "admin-request-card";
      const heading = document.createElement("div");
      heading.className = "admin-request-heading";
      const title = document.createElement("h3");
      title.textContent = request.card_type;
      const requestStatus = document.createElement("span");
      requestStatus.className = "admin-request-status";
      requestStatus.textContent = request.status;
      heading.append(title, requestStatus);
      const grid = document.createElement("dl");
      grid.className = "admin-request-fields";
      [
        ["Customer", request.customer_name || request.customer_id],
        ["Customer ID", request.customer_id],
        ["Submitted", formatDateTime(request.created_at)],
        ["Last updated", formatDateTime(request.updated_at)],
        ["Customer email", request.customer_email],
        ["Requested limit", formatUsd(Number(request.credit_limit) || 0)],
        ["Employment", request.employment_status],
        ["Monthly income", formatUsd(Number(request.monthly_income) || 0)],
        ["Country", request.country],
        ["Residential address", request.residential_address]
      ].forEach(([label, value]) => {
        const wrapper = document.createElement("div");
        const term = document.createElement("dt");
        const detail = document.createElement("dd");
        term.textContent = label;
        detail.textContent = escapeText(value);
        wrapper.append(term, detail);
        grid.append(wrapper);
      });
      const form = document.createElement("form");
      form.className = "admin-form admin-request-update";
      const transitions = request.status === "pending"
        ? ["reviewing", "approved", "rejected"]
        : request.status === "reviewing"
          ? ["approved", "rejected"]
          : [];
      if (transitions.length) {
        const statusLabel = document.createElement("label");
        statusLabel.textContent = "Update status";
        const select = document.createElement("select");
        select.required = true;
        const prompt = document.createElement("option");
        prompt.value = "";
        prompt.textContent = "Choose a decision";
        prompt.disabled = true;
        prompt.selected = true;
        select.append(prompt);
        transitions.forEach((value) => {
          const option = document.createElement("option");
          option.value = value;
          option.textContent = value[0].toUpperCase() + value.slice(1);
          select.append(option);
        });
        statusLabel.append(select);
        const button = document.createElement("button");
        button.type = "submit";
        button.className = "admin-button";
        button.textContent = "Save request update";
        form.append(statusLabel, button);
        form.addEventListener("submit", async (event) => {
          event.preventDefault();
          if (!form.reportValidity()) return;
          button.disabled = true;
          showStatus(requestLoadStatus, "Saving the card request decision to Supabase…");
          try {
            await window.CrestBankAdminAuth.updateManagedCardRequest(
              request.customer_id,
              request.id,
              select.value
            );
            await Promise.all([loadManagedCardRequests(), loadDashboardStatistics()]);
          } catch (error) {
            await Promise.all([loadManagedCardRequests(), loadDashboardStatistics()]);
            showStatus(requestLoadStatus, `Card request update could not be completed: ${error.message || "Supabase request failed."}`, true);
          } finally {
            button.disabled = false;
          }
        });
      } else {
        const closed = document.createElement("p");
        closed.className = "admin-login-copy";
        closed.textContent = "This request has reached a final status and cannot be changed.";
        form.append(closed);
      }
      const history = document.createElement("div");
      history.className = "admin-request-history";
      renderHistoryItems(history, (request.history || []).slice().reverse().map((entry) => ({
        title: entry.status,
        description: entry.description,
        timestamp: entry.occurred_at
      })), "No request history.");
      card.append(heading, grid, form, history);
      container.append(card);
    });
  }

  async function loadManagedCardRequests() {
    const requestId = ++cardRequestRequestId;
    const status = document.querySelector("[data-card-request-status]");
    liveCardRequests = null;
    showStatus(status, "Loading card requests from Supabase…");
    renderCardRequests();
    try {
      const requests = await window.CrestBankAdminAuth.listManagedCardRequests();
      if (requestId !== cardRequestRequestId) return;
      liveCardRequests = requests;
      renderCardRequests();
      showStatus(status, `${requests.length} card request${requests.length === 1 ? "" : "s"} loaded from Supabase.`);
    } catch (error) {
      if (requestId !== cardRequestRequestId) return;
      liveCardRequests = null;
      document.querySelector("[data-card-request-list]").replaceChildren();
      showStatus(status, `Card requests could not be loaded: ${error.message || "Supabase request failed."}`, true);
    }
  }

  async function loadChildAdminAssignment() {
    try {
      liveChildAdmin = await window.CrestBankAdminAuth.getChildAdminAssignment();
      renderChildAdmin();
      renderCustomerOptions();
    } catch (error) {
      liveChildAdmin = null;
      console.error("Could not load the live child admin assignment.", error);
      renderChildAdmin();
      showStatus(document.querySelector("[data-child-admin-status]"), `Child admin assignment could not be loaded: ${error.message || "Supabase request failed."}`, true);
    }
  }

  function renderChildAdmin() {
    const summary = document.querySelector("[data-child-admin-summary]");
    const assignment = document.querySelector("[data-child-admin-assignment]");
    const activeCustomerCount = (liveCustomers || []).filter((record) => record.is_active).length;

    if (!liveChildAdmin) {
      summary.textContent = "No customer assignment is configured. Select an active customer account to assign.";
      document.querySelector("[data-child-admin-submit]").textContent = "Assign customer to Child Admin";
      assignment.disabled = activeCustomerCount === 0;
      document.querySelector("[data-stat-child-admin]").textContent = "Not configured";
      return;
    }

    const assignedCustomer = (liveCustomers || []).find((record) => record.id === liveChildAdmin.customer_id);
    const assignedLabel = assignedCustomer?.profile?.full_name
      || assignedCustomer?.profile?.email
      || liveChildAdmin.customer_id;
    const assignedEmail = assignedCustomer?.profile?.email;
    summary.textContent = `Child Admin status: ${liveChildAdmin.is_active ? "active" : "inactive"}. Currently assigned to ${assignedLabel} (${liveChildAdmin.customer_id}).`
      + (assignedEmail ? ` ${assignedLabel} (${assignedEmail}) is the assigned account.` : "");
    document.querySelector("[data-child-admin-submit]").textContent = "Save Child Admin assignment";
    assignment.disabled = activeCustomerCount === 0;
    if (assignedCustomer?.is_active) {
      assignment.value = liveChildAdmin.customer_id;
    }
    document.querySelector("[data-stat-child-admin]").textContent =
      liveChildAdmin.is_active ? "Active" : "Inactive";
  }

  function renderStats() {
    document.querySelector("[data-stat-child-admin]").textContent = liveChildAdmin
      ? (liveChildAdmin.is_active ? "Active" : "Inactive")
      : "Not configured";
  }

  function renderSelectedCustomer() {
    customer = store.getCustomer(customerId);
    renderDetails();
    renderNotifications();
  }

  function refresh() {
    renderCustomerOptions();
    renderStats();
    renderSelectedCustomer();
    renderCustomerOptions();
  }

  function reloadSelected() {
    refresh();
  }

  function selectCustomer(nextCustomerId) {
    try {
      customerId = nextCustomerId;
      store.setCurrentCustomerId(customerId);
      customer = store.getCustomer(customerId);
      notificationCustomerSelect.value = customerId;
      refresh();
      showOwnerView("customer");
    } catch (error) {
      showStatus(document.querySelector("[data-customer-status]"), error.message, true);
    }
  }

  try {
    refresh();
  } catch (error) {
    console.error("Could not load the admin preview.", error);
    showStatus(adminStatus, error.message, true);
  }

  loadOverviewBalanceTotals();
  loadDashboardStatistics();
  loadManagedCardRequests();
  document.querySelector("[data-card-request-refresh]").addEventListener("click", loadManagedCardRequests);

  document.querySelector("[data-create-customer-toggle]").addEventListener("click", () => {
    createCustomerForm.hidden = !createCustomerForm.hidden;
    if (!createCustomerForm.hidden) createCustomerForm.elements.namedItem("full_name").focus();
  });
  const createCustomerPassword = createCustomerForm.elements.namedItem("password");
  const createCustomerPasswordConfirmation = createCustomerForm.elements.namedItem("confirm_password");
  createCustomerPassword.addEventListener("input", () => createCustomerPasswordConfirmation.setCustomValidity(""));
  createCustomerPasswordConfirmation.addEventListener("input", () => createCustomerPasswordConfirmation.setCustomValidity(""));
  createCustomerPictureInput.addEventListener("change", async (event) => {
    const requestId = ++createCustomerPictureRequestId;
    const file = event.currentTarget.files[0] || null;
    clearCreateCustomerPicturePreview();
    if (!file) return;
    try {
      await window.CrestBankAdminAuth.validateProfileImageFile(file);
      if (requestId !== createCustomerPictureRequestId
        || createCustomerPictureInput.files[0] !== file) return;
      createCustomerPicturePreviewUrl = URL.createObjectURL(file);
      createCustomerPicturePreview.src = createCustomerPicturePreviewUrl;
      createCustomerPicturePreview.hidden = false;
      showStatus(createCustomerStatus, "Profile picture preview ready.");
    } catch (error) {
      if (requestId !== createCustomerPictureRequestId) return;
      createCustomerPictureInput.value = "";
      clearCreateCustomerPicturePreview();
      showStatus(createCustomerStatus, error.message || "The selected profile picture is invalid.", true);
    }
  });
  createCustomerForm.querySelector("[data-create-customer-cancel]").addEventListener("click", () => {
    createCustomerPictureRequestId += 1;
    createCustomerForm.reset();
    clearCreateCustomerPicturePreview();
    createCustomerForm.hidden = true;
    createCustomerStatus.textContent = "";
    createCustomerStatus.classList.remove("is-visible", "is-error");
  });
  createCustomerForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    createCustomerPasswordConfirmation.setCustomValidity(
      createCustomerPassword.value === createCustomerPasswordConfirmation.value
        ? ""
        : "Passwords do not match."
    );
    if (!createCustomerForm.reportValidity()) return;
    const profile = customerCreateProfile();
    const temporaryPassword = createCustomerPassword.value;
    const profilePicture = createCustomerPictureInput.files[0] || null;
    setCreateCustomerBusy(true);
    showStatus(
      createCustomerStatus,
      profilePicture ? "Validating the profile picture and creating the customer account securely…" : "Creating the customer account securely…"
    );
    let customerId;
    try {
      if (profilePicture) {
        await window.CrestBankAdminAuth.validateProfileImageFile(profilePicture);
      }
      customerId = createCustomerId();
      const result = await window.CrestBankAdminAuth.createCustomerAccount(customerId, profile, temporaryPassword);
      let pictureError = null;
      if (profilePicture) {
        showStatus(createCustomerStatus, "Customer account created. Saving the profile picture…");
        try {
          await window.CrestBankAdminAuth.saveCustomerProfile(customerId, profile, profilePicture);
        } catch (error) {
          pictureError = error.message || "The selected profile picture could not be saved.";
        }
      }
      createCustomerForm.reset();
      clearCreateCustomerPicturePreview();
      createCustomerForm.hidden = true;
      showStatus(
        createCustomerStatus,
        pictureError
          ? `Customer created successfully, but the profile picture could not be saved: ${pictureError}`
          : `Customer created successfully. Email ${result.email} is confirmed for immediate sign-in. Customer ID: ${result.customer_id}.`,
        Boolean(pictureError)
      );
      const refreshResults = await Promise.allSettled([
        loadLiveCustomers(),
        loadOverviewBalanceTotals(),
        loadDashboardStatistics()
      ]);
      if (refreshResults.some((refreshResult) => refreshResult.status === "rejected")) {
        const refreshMessage = pictureError
          ? `Dashboard data could not be refreshed. The customer was created, but the profile picture could not be saved: ${pictureError}`
          : "Customer created successfully, but the dashboard could not refresh all data. Reload the page to see the latest records.";
        showStatus(
          createCustomerStatus,
          refreshMessage,
          true
        );
      }
    } catch (error) {
      showStatus(createCustomerStatus, error.message || "The customer account could not be created.", true);
    } finally {
      createCustomerPassword.value = "";
      createCustomerPasswordConfirmation.value = "";
      setCreateCustomerBusy(false);
    }
  });

  loadLiveCustomers().then(async () => {
    await loadChildAdminAssignment();
    let restoredCustomerId = null;
    try {
      restoredCustomerId = window.sessionStorage.getItem("crestbank-mother-admin-selected-customer");
    } catch (error) {
      restoredCustomerId = null;
    }
    const restoredCustomer = liveCustomers.find((record) =>
      record.id === restoredCustomerId
      && record.id !== liveChildAdmin?.customer_id
    );
    if (!liveCustomer && restoredCustomer) {
      selectLiveCustomer(restoredCustomerId);
    } else if (!liveCustomer && restoredCustomerId) {
      try {
        window.sessionStorage.removeItem("crestbank-mother-admin-selected-customer");
      } catch (error) {
        console.warn("The previous customer selection could not be cleared.");
      }
    }
  }).catch((error) => {
    console.error("Could not load Supabase customer accounts.", error);
    liveCustomers = [];
    clearLiveCustomerSelection();
    document.querySelector("[data-customer-list]").replaceChildren();
    renderCustomerOptions();
    showStatus(
      customerListStatus,
      `Could not load customer accounts: ${error.message || "Supabase request failed."}`,
      true
    );
  });

  document.querySelector("[data-customer-toggle]").addEventListener("click", async (event) => {
    const button = event.currentTarget;
    if (!liveCustomer) return;
    button.disabled = true;
    try {
      const nextStatus = !liveCustomer.is_active;
      await window.CrestBankAdminAuth.setCustomerActive(liveCustomer.id, nextStatus);
      loadOverviewBalanceTotals();
      loadDashboardStatistics();
      liveCustomer.is_active = nextStatus;
      renderLiveCustomerDetails();
      renderCustomerOptions();
      showStatus(
        document.querySelector("[data-customer-status]"),
        `Customer account ${nextStatus ? "activated" : "deactivated"}.`
      );
      try {
        await loadLiveCustomers();
      } catch (refreshError) {
        showStatus(
          document.querySelector("[data-customer-status]"),
          `Account status was saved, but the customer list could not be refreshed: ${refreshError.message || "request failed."}`,
          true
        );
      }
    } catch (error) {
      showStatus(
        document.querySelector("[data-customer-status]"),
        error.message || "The customer account status could not be changed.",
        true
      );
    } finally {
      button.disabled = false;
    }
  });

  profileForm.elements.namedItem("picture").addEventListener("change", async (event) => {
    const file = event.currentTarget.files[0];
    if (!file || !liveCustomer) return;
    const status = document.querySelector("[data-profile-status]");
    try {
      await window.CrestBankAdminAuth.validateCustomerProfileImage(liveCustomer.id, file);
      if (profilePicturePreviewUrl) URL.revokeObjectURL(profilePicturePreviewUrl);
      profilePicturePreviewUrl = URL.createObjectURL(file);
      const preview = document.querySelector("[data-profile-preview]");
      preview.src = profilePicturePreviewUrl;
      preview.hidden = false;
      document.querySelector("[data-profile-image-fallback]").hidden = true;
      showStatus(status, "Image preview ready. Save profile changes to upload it.");
    } catch (error) {
      event.currentTarget.value = "";
      showStatus(status, error.message || "The selected profile picture is invalid.", true);
    }
  });

  profileForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!profileForm.reportValidity() || !liveCustomer || !liveCustomer.profile) return;
    const status = document.querySelector("[data-profile-status]");
    const submitButton = profileForm.querySelector('button[type="submit"]');
    const selectedCustomerId = liveCustomer.id;
    const imageFile = profileForm.elements.namedItem("picture").files[0] || null;
    submitButton.disabled = true;
    const changes = {
      full_name: profileForm.elements.namedItem("name").value.trim(),
      email: profileForm.elements.namedItem("email").value.trim(),
      phone: profileForm.elements.namedItem("phone").value.trim(),
      country: profileForm.elements.namedItem("country").value.trim(),
      state: profileForm.elements.namedItem("state").value.trim(),
      city: profileForm.elements.namedItem("city").value.trim(),
      postal_code: profileForm.elements.namedItem("postalCode").value.trim(),
      residential_address: profileForm.elements.namedItem("address").value.trim()
    };
    showStatus(status, imageFile ? "Uploading picture and saving profile to Supabase…" : "Saving profile to Supabase…");
    try {
      const profile = await window.CrestBankAdminAuth.saveCustomerProfile(
        selectedCustomerId,
        changes,
        imageFile
      );
      if (liveCustomer?.id === selectedCustomerId) {
        liveCustomer.profile = profile;
        profileForm.elements.namedItem("picture").value = "";
        if (profilePicturePreviewUrl) {
          URL.revokeObjectURL(profilePicturePreviewUrl);
          profilePicturePreviewUrl = null;
        }
        renderLiveCustomerDetails();
      }
      await loadLiveCustomers();
      showStatus(
        status,
        profile.pictureCleanupWarning
          ? `${profile.pictureCleanupWarning} The current picture and profile are saved.`
          : "Customer profile and picture saved to Supabase."
      );
    } catch (error) {
      showStatus(status, error.message || "The customer profile could not be saved.", true);
    } finally {
      submitButton.disabled = false;
    }
  });

  notificationForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!notificationForm.reportValidity()) return;
    const targetCustomerId = notificationCustomerSelect.value;
    if (!targetCustomerId) {
      showStatus(document.querySelector("[data-notification-status]"), "Select a customer account before saving a notification.", true);
      return;
    }
    const data = {
      title: notificationForm.elements.namedItem("title").value.trim(),
      message: notificationForm.elements.namedItem("message").value.trim()
    };
    const submit = document.querySelector("[data-notification-submit]");
    submit.disabled = true;
    showStatus(document.querySelector("[data-notification-status]"), "Saving notification to Supabase…");
    try {
      await window.CrestBankAdminAuth.saveManagedCustomerNotification(
        targetCustomerId,
        editingNotificationId,
        data
      );
      editingNotificationId = null;
      notificationForm.reset();
      notificationCustomerSelect.value = targetCustomerId;
      document.querySelector("[data-notification-submit]").textContent = "Send notification";
      document.querySelector("[data-notification-cancel]").hidden = true;
      liveCustomer = (liveCustomers || []).find((record) => record.id === targetCustomerId) || liveCustomer;
      if (liveCustomer?.id === targetCustomerId) {
        renderCustomerOptions();
        renderLiveCustomerDetails();
        renderLiveProfile();
        await loadManagedCustomerNotifications(targetCustomerId);
      }
      showStatus(document.querySelector("[data-notification-status]"), "Notification saved to Supabase.");
    } catch (error) {
      showStatus(document.querySelector("[data-notification-status]"), error.message, true);
    } finally {
      submit.disabled = false;
    }
  });
  notificationCustomerSelect.addEventListener("change", () => {
    const selected = (liveCustomers || []).find((record) => record.id === notificationCustomerSelect.value);
    if (!selected) return;
    liveCustomer = selected;
    renderCustomerOptions();
    renderLiveCustomerDetails();
    renderLiveProfile();
    loadManagedCustomerSupport(selected.id);
    loadManagedCustomerNotifications(selected.id);
  });
  document.querySelector("[data-notification-cancel]").addEventListener("click", () => {
    editingNotificationId = null;
    notificationForm.reset();
    document.querySelector("[data-notification-submit]").textContent = "Send notification";
    document.querySelector("[data-notification-cancel]").hidden = true;
  });

  supportForm.addEventListener("submit", (event) => {
    event.preventDefault();
    if (!liveCustomer) {
      showStatus(document.querySelector("[data-support-status]"), "Select a customer account before saving support contacts.", true);
      return;
    }
    const email = supportForm.elements.namedItem("email");
    if (!email.reportValidity()) return;
    const phone = supportForm.elements.namedItem("phone").value.trim();
    if (!email.value.trim() && !phone) {
      showStatus(document.querySelector("[data-support-status]"), "Enter at least an email address or a phone number.", true);
      return;
    }
    const submitButton = supportForm.querySelector('button[type="submit"]');
    const targetCustomerId = liveCustomer.id;
    const requestId = supportRequestId;
    submitButton.disabled = true;
    showStatus(document.querySelector("[data-support-status]"), "Saving customer support contacts to Supabase…");
    window.CrestBankAdminAuth.saveManagedCustomerSupport(targetCustomerId, {
      email: email.value.trim(),
      phone
    })
      .then((contacts) => {
        if (requestId !== supportRequestId || liveCustomer?.id !== targetCustomerId) return;
        supportForm.elements.namedItem("email").value = contacts.email || "";
        supportForm.elements.namedItem("phone").value = contacts.phone || "";
        showStatus(document.querySelector("[data-support-status]"), "Support contacts saved to Supabase. The customer Support page will use these details.");
      })
      .catch((error) => {
        if (requestId !== supportRequestId || liveCustomer?.id !== targetCustomerId) return;
        showStatus(document.querySelector("[data-support-status]"), error.message || "Support contacts could not be saved.", true);
      })
      .finally(() => {
        if (requestId === supportRequestId && liveCustomer?.id === targetCustomerId) {
          submitButton.disabled = false;
        }
      });
  });

  childAdminForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!childAdminForm.reportValidity()) return;
    const customerId = document.querySelector("[data-child-admin-assignment]").value;
    try {
      await window.CrestBankAdminAuth.setChildAdminAssignment(customerId);
      await loadChildAdminAssignment();
      if (liveCustomer?.id === customerId) clearLiveCustomerSelection();
      renderCustomerOptions();
      showStatus(document.querySelector("[data-child-admin-status]"), "Child Admin customer assignment saved to Supabase.");
    } catch (error) {
      console.error("Could not save child admin settings.", error);
      showStatus(document.querySelector("[data-child-admin-status]"), error.message, true);
    }
  });

  adminToggle.addEventListener("click", () => {
    const isOpen = adminSidebar.classList.toggle("is-open");
    adminScrim.classList.toggle("is-visible", isOpen);
    adminToggle.setAttribute("aria-expanded", String(isOpen));
  });
  adminScrim.addEventListener("click", closeAdminSidebar);
  function showOwnerView(name) {
    document.querySelectorAll("[data-owner-view]").forEach((view) => {
      view.hidden = view.dataset.ownerView !== name;
    });
    document.querySelectorAll("[data-admin-nav]").forEach((link) => {
      link.classList.toggle("is-active", link.dataset.adminNav === name);
    });
    document.querySelectorAll("[data-customer-nav]").forEach((link) => {
      link.classList.toggle("is-active", name === "customer" && link.dataset.customerNav === liveCustomer?.id);
    });
    if (name === "overview") {
      document.querySelector(".admin-topbar h1").textContent = "Admin console";
    } else if (name === "child-admin") {
      document.querySelector(".admin-topbar h1").textContent = "Child admin";
    } else {
      document.querySelector(".admin-topbar h1").textContent =
        liveCustomer?.profile?.full_name || customer.profile.name || "Customer account";
    }
    if (window.location.hash !== `#${name === "customer" ? "customer-account" : name}`) {
      window.history.replaceState(null, "", `#${name === "customer" ? "customer-account" : name}`);
    }
  }

  function closeAdminSidebar() {
    adminSidebar.classList.remove("is-open");
    adminScrim.classList.remove("is-visible");
    adminToggle.setAttribute("aria-expanded", "false");
  }

  document.querySelector("[data-admin-nav='overview']").addEventListener("click", (event) => {
    event.preventDefault();
    showOwnerView("overview");
    closeAdminSidebar();
  });
  document.querySelector("[data-admin-nav='child-admin']").addEventListener("click", (event) => {
    event.preventDefault();
    showOwnerView("child-admin");
    closeAdminSidebar();
  });
  document.querySelector("[data-customer-search]").addEventListener("input", renderCustomerOptions);
  customerStatusFilter.addEventListener("change", renderCustomerOptions);
  document.querySelector("[data-back-overview]").addEventListener("click", () => showOwnerView("overview"));
  document.querySelectorAll("[data-admin-nav]").forEach((link) => {
    link.addEventListener("click", () => {
      closeAdminSidebar();
    });
  });
  document.querySelector("[data-admin-logout]").addEventListener("click", async () => {
    try {
      await window.CrestBankAdminAuth.clearSession();
      window.location.replace("login.html");
    } catch (error) {
      console.error("Could not sign out the administrator.");
      showStatus(adminStatus, error.message, true);
    }
  });
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") closeAdminSidebar();
  });
}
