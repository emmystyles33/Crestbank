let childSession = null;
let assignedCustomer;
let assignedSupport = { email: "", phone: "" };
let editingNotificationId = null;
let liveChildNotifications = null;
let liveChildNotificationHistory = [];
let childNotificationLoadError = null;
let childNotificationRequestId = 0;
let liveChildCardRequests = null;
let childCardRequestRequestId = 0;
const pendingChildBalanceOperations = new Map();
let childBalanceAddInProgress = false;
let childProfilePicturePreviewUrl = null;
let childProfilePictureRequestId = 0;

window.CrestBankAdminAuth.requireRole("child_admin")
  .then(async (session) => {
    if (!session) return;
    childSession = session;
    try {
      const result = await window.CrestBankAdminAuth.getAssignedCustomerProfile(childSession.customerId);
      assignedCustomer = { ...result.account, profile: result.profile };
      renderAssignedCustomer();
      loadChildOverviewBalanceTotals();
      loadChildFinancialRecords();
      loadChildManagedSupport();
      loadChildManagedNotifications();
      loadChildManagedCardRequests();
      bindChildManagementForms();
      document.body.classList.remove("admin-auth-pending");
    } catch (error) {
      console.error("Could not load the assigned customer.", error);
      const status = document.querySelector("[data-child-error]");
      status.textContent = `The assigned customer could not be loaded: ${error.message || "Supabase request failed."}`;
      status.classList.add("is-visible", "is-error");
      document.body.classList.remove("admin-auth-pending");
    }
  })
  .catch((error) => {
    console.error("Could not verify the child administrator page session.");
    window.location.replace(`login.html?reason=${encodeURIComponent("verification")}`);
  });

function showChildStatus(selector, message, isError = false) {
  const status = document.querySelector(selector);
  status.textContent = message;
  status.classList.add("is-visible");
  status.classList.toggle("is-error", isError);
}

function formatChildUsd(amount) {
  return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(amount);
}

function formatChildCurrencyTotals(totals) {
  const values = totals.map((total) => {
    let formatted;
    try {
      formatted = new Intl.NumberFormat("en-US", {
        style: "currency",
        currency: total.currency,
        minimumFractionDigits: 2
      }).format(total.balance);
    } catch (error) {
      formatted = `${Number(total.balance).toFixed(2)} ${total.currency}`;
    }
    return `${total.currency} ${formatted}`;
  });
  if (!totals.some((total) => total.currency === "USD")) values.unshift("USD $0.00");
  return values.join(" · ");
}

function formatChildCurrency(amount, currency) {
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

async function loadChildOverviewBalanceTotals() {
  const balance = document.querySelector("[data-child-customer-balance]");
  const status = document.querySelector("[data-child-balance-overview-status]");
  balance.textContent = "Loading…";
  showChildStatus("[data-child-balance-overview-status]", "Loading assigned-account balances from Supabase…");
  try {
    const totals = await window.CrestBankAdminAuth.getAccessibleBalanceTotals();
    balance.textContent = formatChildCurrencyTotals(totals);
    showChildStatus("[data-child-balance-overview-status]", "Only balances permitted for this assigned account. Simulated only.");
  } catch (error) {
    balance.textContent = "Unavailable";
    showChildStatus(
      "[data-child-balance-overview-status]",
      `Balance totals could not be loaded: ${error.message || "Supabase request failed."}`,
      true
    );
  }
}

function renderChildStoredBalances(balances) {
  const container = document.querySelector("[data-child-stored-balances]");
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
    amount.textContent = formatChildCurrency(balance.balance, balance.currency);
    const updated = document.createElement("time");
    if (balance.updated_at) {
      updated.dateTime = balance.updated_at;
      updated.textContent = `Updated ${new Date(balance.updated_at).toLocaleString()}`;
    } else {
      updated.textContent = "Update time not available";
    }
    item.append(amount, updated);
    container.append(item);
  });
}

function renderChildAccountActivity(activity) {
  const container = document.querySelector("[data-child-account-activity]");
  container.replaceChildren();
  const nonResetActivity = activity.filter((record) =>
    record.activity_type !== "migration_reset"
    && record.source_type !== "administrative_balance_reset"
  );
  const matchedTransactions = new Set();
  const visibleActivity = nonResetActivity.filter((record) => {
    if (record.source_type !== "balance_adjustment") return true;
    const transactionTypes = record.activity_type === "addition"
      ? ["deposit", "other"]
      : record.activity_type === "deduction"
        ? ["withdrawal"]
        : [];
    if (!transactionTypes.length) return true;
    const direction = record.activity_type === "deduction" ? "outgoing" : "incoming";
    const matchingTransaction = nonResetActivity.find((candidate) =>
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
  if (!visibleActivity.length) {
    const empty = document.createElement("p");
    empty.className = "admin-empty";
    empty.textContent = "No transaction or account-activity records exist for this customer.";
    container.append(empty);
    return 0;
  }
  visibleActivity.forEach((record) => {
    const item = document.createElement("article");
    item.className = "admin-list-item";
    const isBalanceAdditionActivity = record.source_type === "account_activity"
      && ["deposit", "other"].includes(record.activity_type)
      && record.direction === "incoming"
      && record.reference?.startsWith("balance-add:");
    const isBalanceDebitActivity = record.source_type === "account_activity"
      && record.activity_type === "withdrawal"
      && record.direction === "outgoing"
      && record.reference?.startsWith("balance-debit:");
    const label = record.source_type === "balance_adjustment"
      ? "Simulated balance adjustment"
      : isBalanceDebitActivity
        ? "withdrawal · outgoing"
        : isBalanceAdditionActivity
          ? "deposit · incoming"
          : [record.activity_type, record.direction].filter(Boolean).join(" · ") || "Account activity";
    const heading = document.createElement("strong");
    heading.textContent = `${label} · ${formatChildCurrency(record.amount, record.currency)}`;
    const details = document.createElement("p");
    details.textContent = [
      `ID: ${record.reference || record.feed_id}`,
      record.status && `Status: ${record.status}`,
      record.description,
      record.effective_date && `Effective date: ${record.effective_date}`
    ].filter(Boolean).join(" · ") || "No additional details.";
    const timestamp = document.createElement("time");
    if (record.recorded_at) {
      timestamp.dateTime = record.recorded_at;
      timestamp.textContent = new Date(record.recorded_at).toLocaleString();
    } else {
      timestamp.textContent = "Date not available";
    }
    item.append(heading, details, timestamp);
    container.append(item);
  });
  return visibleActivity.length;
}

async function loadChildManagedSupport() {
  const form = document.querySelector("[data-child-support-form]");
  const submit = form.querySelector('button[type="submit"]');
  submit.disabled = true;
  showChildStatus("[data-child-support-status]", "Loading customer support contacts from Supabase…");
  try {
    assignedSupport = await window.CrestBankAdminAuth.getManagedCustomerSupport(childSession.customerId);
    form.elements.namedItem("email").value = assignedSupport.email || "";
    form.elements.namedItem("phone").value = assignedSupport.phone || "";
    showChildStatus(
      "[data-child-support-status]",
      assignedSupport.email || assignedSupport.phone
        ? "Support contacts loaded from Supabase."
        : "No support contacts are set for this customer yet."
    );
  } catch (error) {
    showChildStatus(
      "[data-child-support-status]",
      `Support contacts could not be loaded: ${error.message || "Supabase request failed."}`,
      true
    );
  } finally {
    submit.disabled = false;
  }
}

async function loadChildFinancialRecords() {
  const balancesContainer = document.querySelector("[data-child-stored-balances]");
  const activityContainer = document.querySelector("[data-child-account-activity]");
  showChildStatus("[data-child-stored-balances-status]", "Loading stored balances from Supabase…");
  showChildStatus("[data-child-account-activity-status]", "Loading account activity from Supabase…");

  const [balancesResult, activityResult] = await Promise.allSettled([
    window.CrestBankAdminAuth.listCustomerBalances(childSession.customerId),
    window.CrestBankAdminAuth.listCustomerActivity(childSession.customerId)
  ]);
  if (balancesResult.status === "fulfilled") {
    renderChildStoredBalances(balancesResult.value);
    const storedBalance = balancesResult.value.find((record) => record.currency === "USD");
    document.querySelector("[data-child-stored-current-balance]").textContent =
      storedBalance ? formatChildCurrency(storedBalance.balance, storedBalance.currency) : "$0.00";
    showChildStatus(
      "[data-child-stored-balances-status]",
      `${balancesResult.value.length} stored balance record${balancesResult.value.length === 1 ? "" : "s"} loaded.`
    );
  } else {
    balancesContainer.replaceChildren();
    document.querySelector("[data-child-stored-current-balance]").textContent = "Unavailable";
    showChildStatus(
      "[data-child-stored-balances-status]",
      `Could not load stored balances: ${balancesResult.reason?.message || "Supabase request failed."}`,
      true
    );
  }

  if (activityResult.status === "fulfilled") {
    const visibleActivityCount = renderChildAccountActivity(activityResult.value);
    showChildStatus(
      "[data-child-account-activity-status]",
      `${visibleActivityCount} account-activity or balance-audit record${visibleActivityCount === 1 ? "" : "s"} loaded.`
    );
  } else {
    activityContainer.replaceChildren();
    showChildStatus(
      "[data-child-account-activity-status]",
      `Could not load account activity: ${activityResult.reason?.message || "Supabase request failed."}`,
      true
    );
  }
}

function localChildDateString(date = new Date()) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function createChildBalanceRequestId() {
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

function renderChildDetails(selector, fields) {
  const container = document.querySelector(selector);
  container.replaceChildren();
  fields.forEach(([label, value]) => {
    const row = document.createElement("div");
    const term = document.createElement("dt");
    const detail = document.createElement("dd");
    term.textContent = label;
    detail.textContent = value || "Not provided";
    row.append(term, detail);
    container.append(row);
  });
}

function renderHistory(container, entries, emptyMessage, titleFromEntry, descriptionFromEntry, timeTextFromEntry) {
  container.replaceChildren();
  if (!entries.length) {
    const empty = document.createElement("p");
    empty.className = "admin-empty";
    empty.textContent = emptyMessage;
    container.append(empty);
    return;
  }
  entries.slice().reverse().forEach((entry) => {
    const item = document.createElement("article");
    item.className = "admin-list-item";
    const title = document.createElement("strong");
    title.textContent = titleFromEntry(entry);
    const description = document.createElement("p");
    description.textContent = descriptionFromEntry(entry);
    const time = document.createElement("time");
    const timestamp = entry.changedAt || entry.timestamp || entry.createdAt;
    time.dateTime = timestamp;
    time.textContent = timeTextFromEntry
      ? timeTextFromEntry(entry)
      : new Date(timestamp).toLocaleString();
    item.append(title, description, time);
    container.append(item);
  });
}

function renderChildNotifications() {
  const container = document.querySelector("[data-child-notifications]");
  const historyContainer = document.querySelector("[data-child-notification-history]");
  container.replaceChildren();
  historyContainer.replaceChildren();
  if (liveChildNotifications === null) {
    container.textContent = childNotificationLoadError
      ? "Recent notifications could not be loaded."
      : "Loading recent notifications…";
    historyContainer.textContent = childNotificationLoadError
      ? "Notification history could not be loaded."
      : "Loading notification history…";
    return;
  }
  if (!liveChildNotifications.length) {
    const empty = document.createElement("p");
    empty.className = "admin-empty";
    empty.textContent = "No notifications are available for this account.";
    container.append(empty);
  }
  liveChildNotifications.forEach((notification) => {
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

  renderHistory(
    historyContainer,
    liveChildNotificationHistory.map((entry) => ({
      action: entry.action,
      title: entry.title_snapshot,
      customerId: entry.customer_id,
      message: entry.message_snapshot,
      timestamp: entry.occurred_at
    })),
    "No notification history is available.",
    (entry) => `${entry.action}: ${entry.title}`,
    (entry) => `${entry.customerId} · ${entry.message}`,
    (entry) => new Date(entry.timestamp).toLocaleString()
  );
}

async function loadChildManagedNotifications() {
  const requestId = ++childNotificationRequestId;
  const statusSelector = "[data-child-notification-load-status]";
  liveChildNotifications = null;
  liveChildNotificationHistory = [];
  childNotificationLoadError = null;
  showChildStatus(statusSelector, "Loading notifications from Supabase…");
  renderChildNotifications();
  try {
    const result = await window.CrestBankAdminAuth.listManagedCustomerNotifications(childSession.customerId);
    if (requestId !== childNotificationRequestId) return;
    liveChildNotifications = result.notifications;
    liveChildNotificationHistory = result.history;
    childNotificationLoadError = null;
    renderChildNotifications();
    const readStateMessage = result.readStateAvailable
      ? ""
      : " Read status is unavailable because notification read-state storage is not configured.";
    showChildStatus(
      statusSelector,
      `${liveChildNotifications.length} notification${liveChildNotifications.length === 1 ? "" : "s"} loaded from Supabase.${readStateMessage}`
    );
  } catch (error) {
    if (requestId !== childNotificationRequestId) return;
    liveChildNotifications = null;
    liveChildNotificationHistory = [];
    childNotificationLoadError = error;
    renderChildNotifications();
    showChildStatus(statusSelector, `Notifications could not be loaded: ${error.message || "Supabase request failed."}`, true);
  }
}

function renderChildRequests() {
  const container = document.querySelector("[data-child-card-requests]");
  container.replaceChildren();
  if (liveChildCardRequests === null) {
    container.textContent = "Loading assigned customer requests…";
    return;
  }
  if (!liveChildCardRequests.length) {
    const empty = document.createElement("p");
    empty.className = "admin-empty";
    empty.textContent = "No card requests are available for the assigned customer.";
    container.append(empty);
    return;
  }
  liveChildCardRequests.forEach((request) => {
    const item = document.createElement("article");
    item.className = "admin-request-card";
    const heading = document.createElement("div");
    heading.className = "admin-request-heading";
    const title = document.createElement("h3");
    title.textContent = request.card_type || "Card request";
    const status = document.createElement("span");
    status.className = "admin-request-status";
    status.textContent = request.status;
    heading.append(title, status);
    const details = document.createElement("dl");
    details.className = "admin-request-fields";
    [
      ["Customer", request.customer_name || childSession.customerId],
      ["Submitted", new Date(request.created_at).toLocaleString()],
      ["Last updated", new Date(request.updated_at).toLocaleString()],
      ["Requested limit", formatChildUsd(Number(request.credit_limit) || 0)],
      ["Employment", request.employment_status],
      ["Monthly income", formatChildUsd(Number(request.monthly_income) || 0)],
      ["Country", request.country],
      ["Residential address", request.residential_address]
    ].forEach(([label, value]) => {
      const row = document.createElement("div");
      const term = document.createElement("dt");
      const detail = document.createElement("dd");
      term.textContent = label;
      detail.textContent = value || "Not provided";
      row.append(term, detail);
      details.append(row);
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
      const save = document.createElement("button");
      save.type = "submit";
      save.className = "admin-button";
      save.textContent = "Save request update";
      form.append(statusLabel, save);
      form.addEventListener("submit", async (event) => {
        event.preventDefault();
        if (!form.reportValidity()) return;
        save.disabled = true;
        showChildStatus("[data-child-card-requests-status]", "Saving request decision to Supabase…");
        try {
          await window.CrestBankAdminAuth.updateManagedCardRequest(
            childSession.customerId,
            request.id,
            select.value
          );
          await loadChildManagedCardRequests();
        } catch (error) {
          await loadChildManagedCardRequests();
          showChildStatus(
            "[data-child-card-requests-status]",
            `Request update could not be completed: ${error.message || "Supabase request failed."}`,
            true
          );
        } finally {
          save.disabled = false;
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
    renderHistory(
      history,
      (request.history || []).slice().reverse().map((entry) => ({
        status: entry.status,
        description: entry.description,
        timestamp: entry.occurred_at
      })),
      "No request history is available.",
      (entry) => entry.status,
      (entry) => entry.description,
      (entry) => new Date(entry.timestamp).toLocaleString()
    );
    item.append(heading, details, form, history);
    container.append(item);
  });
}

async function loadChildManagedCardRequests() {
  const requestId = ++childCardRequestRequestId;
  liveChildCardRequests = null;
  showChildStatus("[data-child-card-requests-status]", "Loading assigned customer requests from Supabase…");
  renderChildRequests();
  try {
    const requests = await window.CrestBankAdminAuth.listManagedCardRequests();
    if (requestId !== childCardRequestRequestId) return;
    liveChildCardRequests = requests;
    renderChildRequests();
    showChildStatus(
      "[data-child-card-requests-status]",
      `${requests.length} card request${requests.length === 1 ? "" : "s"} loaded from Supabase.`
    );
  } catch (error) {
    if (requestId !== childCardRequestRequestId) return;
    liveChildCardRequests = null;
    document.querySelector("[data-child-card-requests]").replaceChildren();
    showChildStatus(
      "[data-child-card-requests-status]",
      `Card requests could not be loaded: ${error.message || "Supabase request failed."}`,
      true
    );
  }
}

function renderChildProfileForm() {
  const form = document.querySelector("[data-child-profile-form]");
  const mappedProfile = {
    name: assignedCustomer.profile.full_name || "",
    email: assignedCustomer.profile.email || "",
    phone: assignedCustomer.profile.phone || "",
    country: assignedCustomer.profile.country || "",
    state: assignedCustomer.profile.state || "",
    city: assignedCustomer.profile.city || "",
    postalCode: assignedCustomer.profile.postal_code || "",
    address: assignedCustomer.profile.residential_address || ""
  };
  for (const [field, value] of Object.entries(mappedProfile)) {
    const input = form.elements.namedItem(field);
    if (input && input.type !== "file") input.value = value || "";
  }
  const requestId = ++childProfilePictureRequestId;
  const preview = document.querySelector("[data-child-profile-preview]");
  const fallback = document.querySelector("[data-child-profile-image-fallback]");
  preview.hidden = true;
  fallback.hidden = false;
  if (childProfilePicturePreviewUrl) {
    URL.revokeObjectURL(childProfilePicturePreviewUrl);
    childProfilePicturePreviewUrl = null;
  }
  if (assignedCustomer.profile.profile_picture_path) {
    window.CrestBankAdminAuth.getCustomerProfilePictureUrl(
      childSession.customerId,
      assignedCustomer.profile.profile_picture_path
    )
      .then((url) => {
        if (requestId !== childProfilePictureRequestId || !url) return;
        preview.src = url;
        preview.hidden = false;
        fallback.hidden = true;
      })
      .catch((error) => {
        if (requestId !== childProfilePictureRequestId) return;
        showChildStatus(
          "[data-child-profile-status]",
          `Profile picture could not be loaded: ${error.message || "Supabase Storage request failed."}`,
          true
        );
      });
  }
}

function renderAssignedCustomer() {
  document.querySelector("[data-child-customer-name]").textContent =
    assignedCustomer.profile.full_name || "Name not provided";
  document.querySelector("[data-child-customer-email]").textContent =
    assignedCustomer.profile.email || "Email not provided";
  const notificationCustomerSelect = document.querySelector("[data-child-notification-customer]");
  const notificationCustomerOption = document.createElement("option");
  notificationCustomerOption.value = childSession.customerId;
  notificationCustomerOption.textContent = [
    assignedCustomer.profile.full_name || "Assigned customer",
    assignedCustomer.profile.email || childSession.customerId
  ].join(" · ");
  notificationCustomerSelect.replaceChildren(notificationCustomerOption);
  notificationCustomerSelect.value = childSession.customerId;
  const supportForm = document.querySelector("[data-child-support-form]");
  supportForm.elements.namedItem("email").value = assignedSupport.email || "";
  supportForm.elements.namedItem("phone").value = assignedSupport.phone || "";
  renderChildProfileForm();
  renderChildNotifications();
}

function bindChildManagementForms() {
  const addBalanceForm = document.querySelector("[data-child-add-balance-form]");
  const addBalanceSubmitButtons = addBalanceForm.querySelectorAll("[data-child-balance-operation]");
  const addBalanceDate = addBalanceForm.elements.namedItem("effectiveDate");
  addBalanceDate.value = localChildDateString();
  addBalanceForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (childBalanceAddInProgress || !addBalanceForm.reportValidity()) return;

    const operation = event.submitter?.dataset.childBalanceOperation === "subtraction"
      ? "subtraction"
      : "addition";
    const operationLabel = operation === "subtraction" ? "subtraction" : "addition";
    const amount = addBalanceForm.elements.namedItem("amount").value;
    const effectiveDate = addBalanceDate.value;
    const description = addBalanceForm.elements.namedItem("description").value.trim()
      || `Simulated balance ${operation}`;
    const fingerprint = JSON.stringify([childSession.customerId, operation, amount, description, effectiveDate]);
    let pendingOperation = pendingChildBalanceOperations.get(fingerprint);
    if (!pendingOperation) {
      try {
        pendingOperation = { requestId: createChildBalanceRequestId() };
        pendingChildBalanceOperations.set(fingerprint, pendingOperation);
      } catch (error) {
        showChildStatus("[data-child-add-balance-status]", error.message, true);
        return;
      }
    }

    childBalanceAddInProgress = true;
    addBalanceSubmitButtons.forEach((button) => { button.disabled = true; });
    showChildStatus(
      "[data-child-add-balance-status]",
      `${operation === "subtraction" ? "Subtracting" : "Adding"} simulated balance and saving its activity and notification…`
    );
    try {
      const requestReference = pendingOperation.requestId;
      const saveBalanceOperation = operation === "subtraction"
        ? window.CrestBankAdminAuth.subtractCustomerBalance
        : window.CrestBankAdminAuth.addCustomerBalance;
      const result = await saveBalanceOperation(
        childSession.customerId,
        amount,
        description,
        effectiveDate,
        requestReference
      );
      if (result.confirmed === true) pendingChildBalanceOperations.delete(fingerprint);
      if (result.confirmed === true) {
        addBalanceForm.elements.namedItem("amount").value = "";
        addBalanceForm.elements.namedItem("description").value = "";
        addBalanceDate.value = localChildDateString();
      }
      await Promise.all([
        loadChildFinancialRecords(),
        loadChildOverviewBalanceTotals()
      ]);
      const reference = result.confirmation_reference || result.adjustment_id || requestReference;
      if (result.confirmed === false) {
        showChildStatus(
          "[data-child-add-balance-status]",
          `Balance ${operationLabel} submitted, but confirmation is incomplete. Reference: ${reference}. Retry only with the same operation and details.`,
          true
        );
      } else {
        showChildStatus(
          "[data-child-add-balance-status]",
          `${formatChildCurrency(result.amount, result.currency)} ${operation === "subtraction" ? "subtracted" : "added"}. New simulated balance: ${formatChildCurrency(result.balance, result.currency)}. Customer notification and activity saved.`
        );
      }
    } catch (error) {
      showChildStatus(
        "[data-child-add-balance-status]",
        `${error.message || `The balance ${operationLabel} could not be completed.`} If the request may have completed, retry without changing the operation, amount, date, or description.`,
        true
      );
    } finally {
      childBalanceAddInProgress = false;
      addBalanceSubmitButtons.forEach((button) => { button.disabled = false; });
    }
  });

  document.querySelector("[data-child-card-requests-refresh]").addEventListener(
    "click",
    loadChildManagedCardRequests
  );
  document.querySelector("[data-child-support-form]").addEventListener("submit", async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const email = form.elements.namedItem("email");
    if (!email.reportValidity()) return;
    const phone = form.elements.namedItem("phone").value.trim();
    if (!email.value.trim() && !phone) {
      showChildStatus("[data-child-support-status]", "Enter at least a support email or phone number.", true);
      return;
    }
    const submit = form.querySelector('button[type="submit"]');
    submit.disabled = true;
    try {
      assignedSupport = await window.CrestBankAdminAuth.saveManagedCustomerSupport(
        childSession.customerId,
        { email: email.value.trim(), phone }
      );
      showChildStatus("[data-child-support-status]", "Support details saved to Supabase.");
    } catch (error) {
      showChildStatus(
        "[data-child-support-status]",
        error.message || "Customer support contacts could not be saved.",
        true
      );
    } finally {
      submit.disabled = false;
    }
  });

  const profileForm = document.querySelector("[data-child-profile-form]");
  const pictureInput = profileForm.elements.namedItem("picture");
  pictureInput.addEventListener("change", async (event) => {
    const image = event.currentTarget.files[0];
    if (!image) return;
    try {
      await window.CrestBankAdminAuth.validateCustomerProfileImage(childSession.customerId, image);
      if (childProfilePicturePreviewUrl) URL.revokeObjectURL(childProfilePicturePreviewUrl);
      childProfilePicturePreviewUrl = URL.createObjectURL(image);
      const preview = document.querySelector("[data-child-profile-preview]");
      preview.src = childProfilePicturePreviewUrl;
      preview.hidden = false;
      document.querySelector("[data-child-profile-image-fallback]").hidden = true;
      showChildStatus("[data-child-profile-status]", "Image preview ready. Save profile changes to upload it.");
    } catch (error) {
      event.currentTarget.value = "";
      showChildStatus("[data-child-profile-status]", error.message || "The selected profile picture is invalid.", true);
    }
  });

  profileForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!profileForm.reportValidity()) return;
    const submit = profileForm.querySelector('button[type="submit"]');
    const image = pictureInput.files[0] || null;
    const profile = {
      full_name: profileForm.elements.namedItem("name").value.trim(),
      email: profileForm.elements.namedItem("email").value.trim(),
      phone: profileForm.elements.namedItem("phone").value.trim(),
      country: profileForm.elements.namedItem("country").value.trim(),
      state: profileForm.elements.namedItem("state").value.trim(),
      city: profileForm.elements.namedItem("city").value.trim(),
      postal_code: profileForm.elements.namedItem("postalCode").value.trim(),
      residential_address: profileForm.elements.namedItem("address").value.trim()
    };
    submit.disabled = true;
    showChildStatus(
      "[data-child-profile-status]",
      image ? "Uploading picture and saving profile to Supabase…" : "Saving profile to Supabase…"
    );
    try {
      const savedProfile = await window.CrestBankAdminAuth.saveCustomerProfile(
        childSession.customerId,
        profile,
        image
      );
      assignedCustomer.profile = savedProfile;
      pictureInput.value = "";
      renderAssignedCustomer();
      showChildStatus(
        "[data-child-profile-status]",
        savedProfile.pictureCleanupWarning
          ? `${savedProfile.pictureCleanupWarning} The current picture and profile are saved.`
          : "Customer profile and picture saved to Supabase."
      );
    } catch (error) {
      showChildStatus(
        "[data-child-profile-status]",
        error.message || "The customer profile could not be saved.",
        true
      );
    } finally {
      submit.disabled = false;
    }
  });

  const notificationForm = document.querySelector("[data-child-notification-form]");
  notificationForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!notificationForm.reportValidity()) return;
    const targetCustomerId = notificationForm.elements.namedItem("customerId").value;
    if (!targetCustomerId || targetCustomerId !== childSession.customerId) {
      showChildStatus(
        "[data-child-notification-status]",
        "Notifications can only be sent to your assigned customer.",
        true
      );
      return;
    }
    const details = {
      title: notificationForm.elements.namedItem("title").value.trim(),
      message: notificationForm.elements.namedItem("message").value.trim()
    };
    const submit = document.querySelector("[data-child-notification-submit]");
    submit.disabled = true;
    showChildStatus("[data-child-notification-status]", "Saving notification to Supabase…");
    try {
      await window.CrestBankAdminAuth.saveManagedCustomerNotification(
      targetCustomerId,
        editingNotificationId,
        details
      );
      editingNotificationId = null;
      notificationForm.reset();
      document.querySelector("[data-child-notification-submit]").textContent = "Send notification";
      document.querySelector("[data-child-notification-cancel]").hidden = true;
      await loadChildManagedNotifications();
      showChildStatus("[data-child-notification-status]", "Notification saved to Supabase.");
    } catch (error) {
      showChildStatus("[data-child-notification-status]", error.message, true);
    } finally {
      submit.disabled = false;
    }
  });
  document.querySelector("[data-child-notification-cancel]").addEventListener("click", () => {
    editingNotificationId = null;
    notificationForm.reset();
    document.querySelector("[data-child-notification-submit]").textContent = "Send notification";
    document.querySelector("[data-child-notification-cancel]").hidden = true;
  });
}

const childSidebar = document.querySelector(".admin-sidebar");
const childScrim = document.querySelector(".admin-scrim");
const childToggle = document.querySelector("[data-admin-toggle]");

function closeChildSidebar() {
  childSidebar.classList.remove("is-open");
  childScrim.classList.remove("is-visible");
  childToggle.setAttribute("aria-expanded", "false");
}

childToggle.addEventListener("click", () => {
  const isOpen = childSidebar.classList.toggle("is-open");
  childScrim.classList.toggle("is-visible", isOpen);
  childToggle.setAttribute("aria-expanded", String(isOpen));
});
childScrim.addEventListener("click", closeChildSidebar);
document.querySelectorAll("[data-child-nav]").forEach((link) => {
  link.addEventListener("click", () => {
    const view = link.dataset.childNav;
    document.querySelectorAll("[data-child-view]").forEach((section) => {
      section.hidden = section.dataset.childView !== view;
    });
    document.querySelectorAll("[data-child-nav]").forEach((item) => {
      item.classList.toggle("is-active", item === link);
    });
    document.querySelector("[data-child-page-title]").textContent = link.textContent.trim();
    closeChildSidebar();
  });
});
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape") closeChildSidebar();
});
document.querySelector("[data-admin-logout]").addEventListener("click", async () => {
  try {
    await window.CrestBankAdminAuth.clearSession();
    window.location.replace("login.html");
  } catch (error) {
    console.error("Could not sign out the child administrator.");
    const status = document.querySelector("[data-child-error]");
    status.textContent = error.message;
    status.classList.add("is-visible", "is-error");
  }
});
