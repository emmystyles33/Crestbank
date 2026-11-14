const notificationList = document.querySelector("[data-customer-notification-list]");
const notificationStatus = document.querySelector("[data-customer-notification-status]");
const unreadCount = document.querySelector("[data-unread-count]");
const markAllReadButton = document.querySelector("[data-mark-all-read]");
let customerNotifications = [];

function getNotificationPresentation(notification) {
  const title = String(notification.title || "");
  const message = String(notification.message || "");
  const normalizedTitle = title.trim().toLowerCase();

  if (normalizedTitle === "btc purchase completed"
    || /simulated usd to btc swap has been completed/i.test(message)) {
    return {
      title: "USD to BTC swap completed",
      message: "USD to BTC swap has been completed.",
      kind: "swap"
    };
  }

  const balanceChange = message.match(
    /^A simulated balance (?:deduction|debit|addition|credit) of \$?([\d,]+(?:\.\d{1,2})?)\s+(?:has been (?:deducted from|added to) your account\.|was recorded on [^.]+\.)\s*(.*)$/i
  );
  const isWithdrawal = normalizedTitle.includes("deduct")
    || normalizedTitle.includes("withdraw")
    || /balance (?:deduction|debit)/i.test(message);
  const isDeposit = normalizedTitle.includes("add")
    || normalizedTitle.includes("deposit")
    || /balance (?:addition|credit)/i.test(message);

  if (balanceChange && (isWithdrawal || isDeposit)) {
    const amount = new Intl.NumberFormat("en-US", {
      style: "currency",
      currency: "USD",
      minimumFractionDigits: 2,
      maximumFractionDigits: 2
    }).format(Number(balanceChange[1].replace(/,/g, "")));
    const detail = balanceChange[2].trim();
    return {
      title: isWithdrawal ? "Withdraw" : "Deposit",
      message: `${isWithdrawal ? "Withdraw" : "Deposit"} of ${amount} has been ${
        isWithdrawal ? "deducted from" : "added to"
      } your account.${detail ? ` ${detail}` : ""}`,
      kind: isWithdrawal ? "withdrawal" : "deposit"
    };
  }

  return { title, message, kind: "" };
}

function showNotificationStatus(message, isError = false) {
  notificationStatus.textContent = message;
  notificationStatus.classList.add("is-visible");
  notificationStatus.classList.toggle("is-error", isError);
}

function renderCustomerNotifications() {
  notificationList.replaceChildren();
  const readStateAvailable = !customerNotifications.some(
    (notification) => notification.read_state_available === false
  );
  const unread = customerNotifications.filter((notification) => !notification.read_at).length;
  unreadCount.textContent = !customerNotifications.length || readStateAvailable
    ? `${unread} unread`
    : "Read status unavailable";
  markAllReadButton.disabled = !readStateAvailable || unread === 0;

  if (!customerNotifications.length) {
    const empty = document.createElement("li");
    empty.className = "admin-empty";
    empty.textContent = "You have no notifications.";
    notificationList.append(empty);
    return;
  }

  customerNotifications.forEach((notification) => {
    const presentation = getNotificationPresentation(notification);
    const item = document.createElement("li");
    const card = document.createElement("article");
    card.className = `notification-item${readStateAvailable && !notification.read_at ? " is-unread" : ""}`;
    const icon = document.createElement("span");
    icon.className = "account-link-icon";
    icon.setAttribute("aria-hidden", "true");
    icon.textContent = "i";
    const copy = document.createElement("span");
    copy.className = "notification-item-copy";
    const title = document.createElement("strong");
    title.textContent = presentation.title;
    if (presentation.kind) title.classList.add(`notification-title-${presentation.kind}`);
    const message = document.createElement("p");
    message.textContent = presentation.message;
    const time = document.createElement("time");
    time.dateTime = notification.created_at;
    time.textContent = new Date(notification.created_at).toLocaleString();
    copy.append(title, message, time);
    const unreadDot = document.createElement("span");
    unreadDot.className = "unread-dot";
    unreadDot.setAttribute("aria-hidden", "true");
    card.append(icon, copy, unreadDot);

    if (notification.read_state_available === false) {
      const readState = document.createElement("span");
      readState.className = "notification-read-state";
      readState.textContent = "Read status unavailable";
      card.append(readState);
    } else if (!notification.read_at) {
      const readButton = document.createElement("button");
      readButton.className = "notification-mark-all";
      readButton.type = "button";
      readButton.textContent = "Mark as read";
      readButton.setAttribute("aria-label", `Mark ${presentation.title} as read`);
      readButton.addEventListener("click", () => markNotificationRead(notification.id, readButton));
      card.append(readButton);
    } else {
      const readState = document.createElement("span");
      readState.className = "notification-read-state";
      readState.textContent = "Read";
      card.append(readState);
    }

    item.append(card);
    notificationList.append(item);
  });
}

async function loadCustomerNotifications() {
  notificationList.replaceChildren();
  unreadCount.textContent = "Loading…";
  markAllReadButton.disabled = true;
  showNotificationStatus("Loading your notifications from CrestBank…");
  try {
    customerNotifications = await window.CrestBankCustomerAuth.listNotifications();
    renderCustomerNotifications();
    showNotificationStatus(
      customerNotifications.some((notification) => notification.read_state_available === false)
        ? "Notifications are up to date. Read status is unavailable until notification read-state storage is configured."
        : "Notifications are up to date."
    );
  } catch (error) {
    customerNotifications = [];
    unreadCount.textContent = "Unavailable";
    notificationList.replaceChildren();
    showNotificationStatus(
      `Notifications could not be loaded: ${error.message || "Supabase request failed."}`,
      true
    );
  }
}

async function markNotificationRead(notificationId, button) {
  button.disabled = true;
  try {
    await window.CrestBankCustomerAuth.markNotificationRead(notificationId);
    customerNotifications = await window.CrestBankCustomerAuth.listNotifications();
    renderCustomerNotifications();
    showNotificationStatus("Notification marked as read.");
  } catch (error) {
    button.disabled = false;
    showNotificationStatus(
      `Read status could not be saved: ${error.message || "Supabase request failed."}`,
      true
    );
  }
}

markAllReadButton.addEventListener("click", async () => {
  markAllReadButton.disabled = true;
  try {
    await window.CrestBankCustomerAuth.markAllNotificationsRead();
    customerNotifications = await window.CrestBankCustomerAuth.listNotifications();
    renderCustomerNotifications();
    showNotificationStatus("All notifications marked as read.");
  } catch (error) {
    showNotificationStatus(
      `Read status could not be saved: ${error.message || "Supabase request failed."}`,
      true
    );
  }
});

loadCustomerNotifications();
