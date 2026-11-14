const clock = document.querySelector("[data-clock]");
const date = document.querySelector("[data-date]");
const greeting = document.querySelector("[data-greeting]");
const balanceToggle = document.querySelector("[data-balance-toggle]");
const balanceAmount = document.querySelector("[data-balance-amount]");
const cryptoAmount = document.querySelector("[data-crypto-amount]");
const sidebar = document.querySelector(".sidebar");
const sidebarToggle = document.querySelector("[data-sidebar-toggle]");
const sidebarScrim = document.querySelector(".sidebar-scrim");
const toast = document.querySelector("[data-toast]");
let toastTimer;
let balanceIsVisible = true;
let currentCustomer = null;
let currentBalance = null;
let currentBtcBalance = null;
const isDashboardPage = document.body.classList.contains("dashboard-page");

if (isDashboardPage) document.body.dataset.authState = "pending";

try {
  const savedTheme = localStorage.getItem("crestbank-demo-theme");
  if (savedTheme === "light" || savedTheme === "dark") {
    document.documentElement.dataset.theme = savedTheme;
  }
  balanceIsVisible = localStorage.getItem("crestbank-demo-hideBalances") !== "true";
} catch (error) {
  console.error("Could not load saved dashboard preferences.", error);
}

function applyCustomerProfile(profile) {
  if (!profile) return;
  document.querySelectorAll("[data-profile-field]").forEach((field) => {
    const key = field.dataset.profileField;
    const value = profile[key];
    field.value = key === "updated_at" && value
      ? new Date(value).toLocaleDateString()
      : value || "Not provided";
  });
  document.querySelectorAll("[data-profile-email]").forEach((field) => {
    field.textContent = profile.email;
  });
  document.querySelectorAll("[data-profile-name]").forEach((field) => {
    field.textContent = profile.full_name;
  });
  const fullName = typeof profile.full_name === "string" ? profile.full_name : "";
  const initials = fullName
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0].toUpperCase())
    .join("");
  document.querySelectorAll("[data-customer-avatar]").forEach((field) => {
    if (!profile.profile_picture_url) {
      field.textContent = initials;
      field.removeAttribute("data-image-loaded");
      return;
    }
    const image = document.createElement("img");
    image.src = profile.profile_picture_url;
    image.alt = "";
    image.draggable = false;
    image.loading = "eager";
    image.decoding = "async";
    image.addEventListener("load", () => {
      field.dataset.imageLoaded = "true";
    }, { once: true });
    image.addEventListener("error", () => {
      field.textContent = initials;
      field.removeAttribute("data-image-loaded");
      console.error("Could not display the Supabase customer profile picture.");
    }, { once: true });
    field.replaceChildren(image);
  });
}

async function loadCustomerSupportContacts() {
  const emailRow = document.querySelector("[data-support-email-row]");
  const phoneRow = document.querySelector("[data-support-phone-row]");
  const status = document.querySelector("[data-support-contact-status]");
  if (!emailRow || !phoneRow || !status) return;

  try {
    const contacts = await window.CrestBankCustomerAuth.getCustomerSupport(currentCustomer.customerId);
    const email = typeof contacts.email === "string" ? contacts.email.trim() : "";
    const phone = typeof contacts.phone === "string" ? contacts.phone.trim() : "";
    const emailLink = document.querySelector("[data-support-email-link]");
    const emailLabel = document.querySelector("[data-support-email]");
    const phoneLink = document.querySelector("[data-support-phone-link]");
    const phoneLabel = document.querySelector("[data-support-phone]");
    const hasValidEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
    const dialablePhone = phone.replace(/[^\d+*#,;()-]/g, "");
    const hasDialablePhone = /\d/.test(dialablePhone);

    emailRow.hidden = !hasValidEmail;
    phoneRow.hidden = !hasDialablePhone;
    if (hasValidEmail) {
      emailLink.href = `mailto:${encodeURIComponent(email)}?subject=${encodeURIComponent("CrestBank support request")}`;
      emailLabel.textContent = email;
    }
    if (hasDialablePhone) {
      phoneLink.href = `tel:${encodeURIComponent(dialablePhone)}`;
      phoneLabel.textContent = phone;
    }
    status.textContent = hasValidEmail || hasDialablePhone
      ? "Use the customer-specific support contact details configured for your account."
      : "No support email or phone has been configured for this account yet.";
  } catch (error) {
    console.error("Could not load customer-specific support contacts.", error);
    emailRow.hidden = true;
    phoneRow.hidden = true;
    status.textContent = "Support contacts could not be loaded. Please try again later.";
  }
}

function updateDateTime() {
  if (!clock || !date) return;
  const now = new Date();
  const hour = now.getHours();
  const greetingKey = hour < 12
    ? "Good morning, {name}"
    : hour < 18
      ? "Good afternoon, {name}"
      : "Good evening, {name}";
  const customerName = currentCustomer && currentCustomer.profile
    ? currentCustomer.profile.full_name
    : "there";
  if (greeting) {
    greeting.textContent = window.CrestBankI18n
      ? window.CrestBankI18n.t(greetingKey, { name: customerName })
      : `${greetingKey.split(",")[0]}, ${customerName}`;
  }
  const locale = window.CrestBankI18n ? window.CrestBankI18n.getLocale() : "en-US";
  clock.dateTime = now.toISOString();
  clock.textContent = new Intl.DateTimeFormat(locale, {
    hour: "numeric",
    minute: "2-digit",
    second: "2-digit"
  }).format(now);
  date.textContent = new Intl.DateTimeFormat(locale, {
    weekday: "long",
    year: "numeric",
    month: "long",
    day: "numeric"
  }).format(now);
}

function showToast(message) {
  toast.textContent = message;
  toast.classList.add("is-visible");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove("is-visible"), 2800);
}

function closeSidebar() {
  sidebar.classList.remove("is-open");
  sidebarScrim.classList.remove("is-visible");
  sidebarToggle.setAttribute("aria-expanded", "false");
}

document.querySelectorAll("a[href]").forEach((link) => {
  const href = link.getAttribute("href");
  if (!href || href.startsWith("#")) return;

  const destination = new URL(href, window.location.href);
  if (destination.origin !== window.location.origin) return;

  link.setAttribute("href", `${destination.pathname}${destination.search}${destination.hash}`);
  if (destination.pathname === "/login/index.html") {
    link.dataset.customerLogout = "";
  }
});

if (clock && date) {
  updateDateTime();
  setInterval(updateDateTime, 1000);
}

function renderBalanceVisibility() {
  if (!balanceToggle) return;
  const formattedBalance = currentBalance
    ? new Intl.NumberFormat("en-US", {
      style: "currency",
      currency: currentBalance.currency || "USD"
    }).format(currentBalance.balance)
    : "Loading…";
  const formattedBitcoin = currentBtcBalance === null
    ? "Unavailable"
    : `${new Intl.NumberFormat("en-US", {
      minimumFractionDigits: 8,
      maximumFractionDigits: 8
    }).format(currentBtcBalance)} BTC`;
  if (balanceAmount) {
    balanceAmount.textContent = balanceIsVisible
      ? formattedBalance
      : currentBalance ? "••••••••" : "Unavailable";
  }
  document.querySelectorAll("[data-wallet-balance][data-currency='USD']").forEach((walletBalance) => {
    walletBalance.textContent = currentBalance
      ? balanceIsVisible ? formattedBalance : "••••••••"
      : "Unavailable";
  });
  document.querySelectorAll("[data-wallet-balance][data-currency='BTC']").forEach((walletBalance) => {
    walletBalance.textContent = currentBtcBalance === null
      ? "Unavailable"
      : balanceIsVisible ? formattedBitcoin : "••••••••";
  });
  if (cryptoAmount) cryptoAmount.textContent = balanceIsVisible ? formattedBitcoin : "••••••••";
  balanceToggle.setAttribute("aria-label", balanceIsVisible ? "Hide balance" : "Show balance");
  const icon = balanceToggle.querySelector("use");
  if (icon) icon.setAttribute("href", balanceIsVisible ? "#icon-eye" : "#icon-eye-off");
}

function renderRecentActivity(records) {
  const container = document.querySelector("[data-recent-activity]");
  if (!container) return;
  container.replaceChildren();
  if (!records.length) {
    const empty = document.createElement("p");
    empty.className = "activity-card activity-empty";
    empty.textContent = "No recent account activity.";
    container.append(empty);
    return;
  }

  records.forEach((record) => {
    const item = document.createElement("article");
    item.className = "activity-card";
    const isOutgoing = record.direction === "outgoing";
    const icon = document.createElement("span");
    icon.className = `activity-icon${isOutgoing ? " is-outgoing" : ""}`;
    icon.setAttribute("aria-hidden", "true");
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("class", "icon");
    const use = document.createElementNS("http://www.w3.org/2000/svg", "use");
    use.setAttribute("href", isOutgoing ? "#icon-send" : "#icon-arrow-down-left");
    svg.append(use);
    icon.append(svg);

    const description = document.createElement("div");
    description.className = "activity-description";
    const title = document.createElement("h3");
    let activityName = typeof record.activity_type === "string"
      ? record.activity_type.replaceAll("_", " ")
      : "Account activity";
    if (record.source_type === "account_activity" && record.reference?.startsWith("balance-add:")) {
      activityName = "Deposit";
    } else if (record.source_type === "account_activity" && record.reference?.startsWith("balance-debit:")) {
      activityName = "Withdrawal";
    }
    const activityDescription = record.activity_type === "swap"
      && /^USD to BTC simulated swap$/i.test(String(record.description || "").trim())
      ? "USD to BTC successful"
      : record.description;
    const displayDescription = activityName === "Withdrawal"
      && /^Simulated balance subtraction$/i.test(String(activityDescription || "").trim())
      ? ""
      : activityDescription;
    title.textContent = displayDescription
      ? `${activityName} · ${displayDescription}`
      : activityName;
    const time = document.createElement("time");
    if (record.recorded_at) {
      time.dateTime = record.recorded_at;
      time.textContent = new Date(record.recorded_at).toLocaleString();
    } else {
      time.textContent = "Date not available";
    }
    description.append(title, time);

    const amount = document.createElement("span");
    const isIncoming = record.direction === "incoming";
    amount.className = `activity-amount${isOutgoing ? " is-outgoing" : ""}${!isOutgoing && !isIncoming ? " is-neutral" : ""}`;
    const numericAmount = Number(record.amount);
    const formattedAmount = new Intl.NumberFormat("en-US", {
      style: "currency",
      currency: record.currency || "USD"
    }).format(Math.abs(numericAmount));
    amount.textContent = `${isOutgoing ? "−" : isIncoming ? "+" : ""}${formattedAmount}`;
    item.append(icon, description, amount);
    container.append(item);
  });
}

if (balanceToggle) {
  renderBalanceVisibility();
  balanceToggle.addEventListener("click", () => {
    balanceIsVisible = !balanceIsVisible;
    renderBalanceVisibility();
  });
}

if (sidebarToggle) sidebarToggle.addEventListener("click", () => {
  const isOpen = sidebar.classList.toggle("is-open");
  sidebarScrim.classList.toggle("is-visible", isOpen);
  sidebarToggle.setAttribute("aria-expanded", String(isOpen));
});

if (sidebarScrim) sidebarScrim.addEventListener("click", closeSidebar);
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape") {
    closeSidebar();
    document.querySelectorAll(".popover:not([hidden])").forEach((popover) => {
      popover.hidden = true;
      const button = document.querySelector(`[aria-controls="${popover.id}"]`);
      if (button) button.setAttribute("aria-expanded", "false");
    });
  }
});

document.querySelectorAll("[data-popover-toggle]").forEach((button) => {
  const destination = button.matches(".avatar-button")
    ? "/dashboard/profile/index.html"
    : button.matches(".notification-button")
      ? "/dashboard/notifications/index.html"
      : null;
  if (destination) {
    button.setAttribute("aria-label", button.matches(".avatar-button") ? "Go to profile" : "Go to notifications");
    button.removeAttribute("aria-expanded");
    button.removeAttribute("aria-controls");
  }

  button.addEventListener("click", () => {
    if (destination) {
      window.location.assign(destination);
      return;
    }

    const popover = document.getElementById(button.dataset.popoverToggle);
    const willOpen = popover.hidden;
    document.querySelectorAll(".popover").forEach((item) => { item.hidden = true; });
    document.querySelectorAll("[data-popover-toggle]").forEach((item) => item.setAttribute("aria-expanded", "false"));
    popover.hidden = !willOpen;
    button.setAttribute("aria-expanded", String(willOpen));
  });
});

document.querySelectorAll("[data-section]").forEach((button) => {
  button.addEventListener("click", () => {
    closeSidebar();
    const section = button.dataset.section.toLowerCase().replace(/\s+/g, "-");
    const routes = {
      home: "/dashboard/index.html",
      wallet: "/dashboard/wallet/index.html",
      cards: "/dashboard/cards/index.html",
      transactions: "/dashboard/transactions/index.html",
      transfer: "/dashboard/transfer/index.html",
      withdraw: "/dashboard/withdraw/index.html",
      "fund-wallet": "/dashboard/fund-wallet/index.html",
      swap: "/dashboard/swap/index.html",
      support: "/dashboard/support/index.html",
      notifications: "/dashboard/notifications/index.html",
      profile: "/dashboard/profile/index.html",
      settings: "/dashboard/settings/index.html",
      security: "/dashboard/security/index.html"
    };
    const route = routes[section];
    if (route) window.location.assign(route);
  });
});

document.querySelectorAll("[data-action]").forEach((button) => {
  button.addEventListener("click", () => {
    showToast(`${button.dataset.action} isn't connected to account services yet.`);
  });
});

document.querySelectorAll("[data-customer-logout]").forEach((link) => {
  link.addEventListener("click", async (event) => {
    event.preventDefault();
    link.setAttribute("aria-disabled", "true");
    try {
      await window.CrestBankCustomerAuth.signOut();
      window.location.replace("/login/index.html");
    } catch (error) {
      console.error("Could not sign out the customer.");
      link.removeAttribute("aria-disabled");
      showToast("Sign out failed. Please try again.");
    }
  });
});

async function initializeCustomerDashboard() {
  try {
    currentCustomer = await window.CrestBankCustomerAuth.getAuthenticatedCustomer();
    if (window.CrestBankI18n) {
      await window.CrestBankI18n.setLanguage(currentCustomer.profile.preferred_language || "en");
    }
    applyCustomerProfile(currentCustomer.profile);
    await loadCustomerSupportContacts();
    const failedStatus = document.querySelector("[data-dashboard-access-error]");
    if (failedStatus) failedStatus.remove();
    document.body.dataset.authState = "authenticated";
    updateDateTime();
    const recentActivity = document.querySelector("[data-recent-activity]");
    const notificationDot = document.querySelector("[data-notification-dot]");
    await Promise.all([
      balanceAmount ? (async () => {
        try {
          currentBalance = await window.CrestBankCustomerAuth.getCustomerBalance();
        } catch (error) {
          console.error("Could not load the customer's stored balance.", error);
          currentBalance = null;
          const balanceStatus = document.querySelector("[data-balance-status]");
          if (balanceStatus) balanceStatus.textContent = "Your stored balance could not be loaded.";
        }
        try {
          const btcBalance = await window.CrestBankCustomerAuth.getCustomerBtcBalance();
          currentBtcBalance = btcBalance.balance;
        } catch (error) {
          console.error("Could not load the customer's stored BTC balance.", error);
          currentBtcBalance = null;
        }
        renderBalanceVisibility();
      })() : Promise.resolve(),
      recentActivity ? (async () => {
        try {
          const activity = await window.CrestBankCustomerAuth.listCustomerActivity(5);
          renderRecentActivity(activity);
        } catch (error) {
          console.error("Could not load the customer's recent account activity.", error);
          recentActivity.replaceChildren();
          const errorMessage = document.createElement("p");
          errorMessage.className = "activity-card activity-empty";
          errorMessage.textContent = "Recent activity could not be loaded. Please try again later.";
          recentActivity.append(errorMessage);
        }
      })() : Promise.resolve(),
      notificationDot ? (async () => {
        try {
          const notifications = await window.CrestBankCustomerAuth.listNotifications();
          notificationDot.hidden = !notifications.some((notification) => !notification.read_at);
        } catch (error) {
          console.error("Could not load the customer notification indicator.", error);
          notificationDot.hidden = true;
        }
      })() : Promise.resolve()
    ]);
  } catch (error) {
    console.error("Customer dashboard access could not be verified.", error);
    if (["invalid_session", "inactive", "unlinked", "profile"].includes(error?.code)) {
      if (window.location.pathname !== "/login/index.html") {
        window.location.replace("/login/index.html");
      }
      return;
    }

    document.body.dataset.authState = "error";
    let status = document.querySelector("[data-dashboard-access-error]");
    if (!status) {
      status = document.createElement("section");
      status.className = "dashboard-access-error";
      status.dataset.dashboardAccessError = "";
      status.setAttribute("role", "alert");
      const message = document.createElement("p");
      message.textContent = "We couldn't verify your session just now. Your sign-in has not been cleared.";
      const retryButton = document.createElement("button");
      retryButton.type = "button";
      retryButton.textContent = "Try again";
      retryButton.addEventListener("click", () => {
        retryButton.disabled = true;
        document.body.dataset.authState = "pending";
        void initializeCustomerDashboard().finally(() => {
          retryButton.disabled = false;
        });
      });
      status.append(message, retryButton);
      document.body.append(status);
    }
  }
}

initializeCustomerDashboard();

window.addEventListener("pageshow", (event) => {
  if (event.persisted && isDashboardPage) void initializeCustomerDashboard();
});
