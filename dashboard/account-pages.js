const accountStatus = document.querySelector("[data-account-status]");

function showAccountStatus(message) {
  if (!accountStatus) return;
  accountStatus.textContent = message;
  accountStatus.classList.add("is-visible");
  accountStatus.classList.remove("is-error");
}

document.querySelectorAll("[data-password-visibility]").forEach((toggle) => {
  toggle.addEventListener("click", () => {
    const input = document.getElementById(toggle.dataset.passwordVisibility);
    const isVisible = input.type === "text";
    input.type = isVisible ? "password" : "text";
    toggle.setAttribute("aria-pressed", String(!isVisible));
    toggle.setAttribute(
      "aria-label",
      `${isVisible ? "Show" : "Hide"} ${input.labels[0].textContent.toLowerCase()}`
    );
    toggle.querySelector("use").setAttribute("href", isVisible ? "#icon-eye" : "#icon-eye-off");
  });
});

const passwordForm = document.querySelector("[data-password-form]");
if (passwordForm) {
  const currentPassword = passwordForm.querySelector("[name='currentPassword']");
  const newPassword = passwordForm.querySelector("[name='newPassword']");
  const confirmPassword = passwordForm.querySelector("[name='confirmPassword']");
  const passwordStatus = passwordForm.querySelector("[data-password-status]");

  confirmPassword.addEventListener("input", () => confirmPassword.setCustomValidity(""));
  newPassword.addEventListener("input", () => confirmPassword.setCustomValidity(""));
  passwordForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    confirmPassword.setCustomValidity(
      confirmPassword.value === newPassword.value ? "" : "The new passwords do not match."
    );
    if (!currentPassword.reportValidity()) return;
    if (!newPassword.reportValidity()) return;
    if (!confirmPassword.reportValidity()) return;

    const submitButton = passwordForm.querySelector("[data-change-password]");
    submitButton.disabled = true;
    passwordForm.setAttribute("aria-busy", "true");
    passwordStatus.textContent = "";
    passwordStatus.classList.remove("is-visible", "is-error");
    try {
      if (!window.CrestBankCustomerAuth
        || typeof window.CrestBankCustomerAuth.changeCustomerPassword !== "function") {
        throw new Error("Password security is unavailable. Refresh and try again.");
      }
      await window.CrestBankCustomerAuth.changeCustomerPassword(
        currentPassword.value,
        newPassword.value
      );
      passwordForm.querySelectorAll("input").forEach((input) => {
        input.value = "";
        input.type = "password";
      });
      passwordForm.querySelectorAll("[data-password-visibility]").forEach((toggle) => {
        toggle.setAttribute("aria-pressed", "false");
        toggle.setAttribute("aria-label", `Show ${toggle.dataset.passwordVisibility.replaceAll("-", " ")}`);
        toggle.querySelector("use").setAttribute("href", "#icon-eye");
      });
      passwordStatus.textContent = "Your password was changed successfully.";
    } catch (error) {
      passwordStatus.textContent = error.message || "Your password could not be changed. Please try again.";
      passwordStatus.classList.add("is-error");
    } finally {
      submitButton.disabled = false;
      passwordForm.removeAttribute("aria-busy");
      passwordStatus.classList.add("is-visible");
    }
  });
}

document.querySelectorAll("[data-select]").forEach((select) => {
  const trigger = select.querySelector("[role='combobox']");
  const menu = select.querySelector("[role='listbox']");
  const options = Array.from(select.querySelectorAll("[role='option']"));
  const value = select.querySelector("input[type='hidden']");
  const label = trigger.querySelector("[data-select-value]");

  function closeSelect({ restoreFocus = false } = {}) {
    menu.hidden = true;
    trigger.setAttribute("aria-expanded", "false");
    select.classList.remove("opens-up");
    if (restoreFocus) trigger.focus();
  }

  function openSelect() {
    document.querySelectorAll("[data-select]").forEach((other) => {
      if (other !== select) {
        other.querySelector("[role='listbox']").hidden = true;
        other.querySelector("[role='combobox']").setAttribute("aria-expanded", "false");
        other.classList.remove("opens-up");
      }
    });
    const triggerRect = trigger.getBoundingClientRect();
    const spaceBelow = window.innerHeight - triggerRect.bottom;
    const spaceAbove = triggerRect.top;
    select.classList.toggle("opens-up", spaceBelow < 150 && spaceAbove > spaceBelow);
    menu.hidden = false;
    trigger.setAttribute("aria-expanded", "true");
    const selected = options.find((option) => option.getAttribute("aria-selected") === "true") || options[0];
    if (selected) selected.focus();
  }

  function chooseOption(option) {
    if (!option) return;
    value.value = option.dataset.value;
    label.textContent = option.textContent.trim();
    options.forEach((item) => item.setAttribute("aria-selected", String(item === option)));
    closeSelect({ restoreFocus: true });
    value.dispatchEvent(new Event("change", { bubbles: true }));
  }

  trigger.addEventListener("click", () => {
    if (menu.hidden) openSelect();
    else closeSelect();
  });
  options.forEach((option) => option.addEventListener("click", () => chooseOption(option)));
  trigger.addEventListener("keydown", (event) => {
    if (event.key === "ArrowDown" || event.key === "ArrowUp" || event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      openSelect();
    }
  });
  menu.addEventListener("keydown", (event) => {
    const currentIndex = options.indexOf(document.activeElement);
    if (event.key === "Escape") {
      event.preventDefault();
      closeSelect({ restoreFocus: true });
    } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const direction = event.key === "ArrowDown" ? 1 : -1;
      options[(currentIndex + direction + options.length) % options.length].focus();
    } else if (event.key === "Home" || event.key === "End") {
      event.preventDefault();
      options[event.key === "Home" ? 0 : options.length - 1].focus();
    } else if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      chooseOption(options[currentIndex]);
    } else if (event.key.length === 1) {
      const matchingOption = options.find((option) =>
        option.textContent.trim().toLowerCase().startsWith(event.key.toLowerCase())
      );
      if (matchingOption) matchingOption.focus();
    }
  });
  document.addEventListener("click", (event) => {
    if (!select.contains(event.target) && !menu.hidden) closeSelect();
  });
});

const settingsForm = document.querySelector("[data-settings-form]");
if (settingsForm) {
  const preferences = {
    transfers: true,
    cardActivity: true,
    promotions: false,
    hideBalances: false,
    theme: "light",
    language: window.CrestBankI18n ? window.CrestBankI18n.getLanguage() : "en"
  };
  const themeSelect = settingsForm.querySelector("[name='theme']");
  const languageSelect = settingsForm.querySelector("[name='language']");

  try {
    ["transfers", "cardActivity", "promotions", "hideBalances"].forEach((key) => {
      const saved = localStorage.getItem(`crestbank-demo-${key}`);
      if (saved === "true" || saved === "false") preferences[key] = saved === "true";
    });
    const savedTheme = localStorage.getItem("crestbank-demo-theme");
    if (savedTheme === "light" || savedTheme === "dark") preferences.theme = savedTheme;
  } catch {
    showAccountStatus("Your browser blocked local preference storage. Settings will remain temporary.");
  }

  document.querySelectorAll("[data-setting-toggle]").forEach((toggle) => {
    const key = toggle.dataset.settingToggle;
    toggle.setAttribute("aria-checked", String(Boolean(preferences[key])));
    toggle.addEventListener("click", () => {
      const enabled = toggle.getAttribute("aria-checked") !== "true";
      toggle.setAttribute("aria-checked", String(enabled));
    });
  });
  document.querySelectorAll("[data-select]").forEach((select) => {
    const value = select.querySelector("input[type='hidden']");
    const option = select.querySelector(`[role='option'][data-value="${preferences[value.name]}"]`);
    if (option) {
      value.value = option.dataset.value;
      select.querySelector("[data-select-value]").textContent = option.textContent.trim();
      select.querySelectorAll("[role='option']").forEach((item) => {
        item.setAttribute("aria-selected", String(item === option));
      });
    }
  });

  settingsForm.addEventListener("submit", (event) => {
    event.preventDefault();
    document.querySelectorAll("[data-setting-toggle]").forEach((toggle) => {
      preferences[toggle.dataset.settingToggle] = toggle.getAttribute("aria-checked") === "true";
    });
    preferences.theme = themeSelect.value;
    try {
      Object.entries(preferences)
        .filter(([key]) => key !== "language")
        .forEach(([key, value]) => {
        localStorage.setItem(`crestbank-demo-${key}`, String(value));
      });
      document.documentElement.dataset.theme = preferences.theme;
      showAccountStatus(
        window.CrestBankI18n
          ? window.CrestBankI18n.t("Preferences saved on this browser.")
          : "Preferences saved on this browser."
      );
    } catch {
      showAccountStatus("Your browser blocked local storage. Preferences were not saved.");
    }
  });
}

const securitySettingsLink = document.querySelector("[data-security-settings-link]");
if (securitySettingsLink) {
  securitySettingsLink.addEventListener("click", () => {
    try {
      sessionStorage.setItem("crestbank-focus-password-settings", "true");
    } catch (error) {
      console.error("Could not save the requested security navigation state.", error);
    }
  });
}

const currentSessionRow = document.querySelector("[data-current-session]");
const sessionRefreshButton = document.querySelector("[data-refresh-session]");
const signOutOtherSessionsButton = document.querySelector("[data-sign-out-other-sessions]");
if (currentSessionRow && sessionRefreshButton && signOutOtherSessionsButton) {
  const sessionDetails = currentSessionRow.querySelector("[data-session-details]");
  const accountStatus = document.querySelector("[data-account-status]");

  function showSecurityStatus(message, isError = false) {
    if (!accountStatus) return;
    accountStatus.textContent = message;
    accountStatus.classList.add("is-visible");
    accountStatus.classList.toggle("is-error", isError);
  }

  function describeCurrentDevice(userAgent) {
    const browser = /Edg\//.test(userAgent) ? "Microsoft Edge"
      : /Firefox\//.test(userAgent) ? "Mozilla Firefox"
        : /Chrome\//.test(userAgent) ? "Google Chrome"
          : /Safari\//.test(userAgent) ? "Safari"
            : "Browser";
    const device = /Android/.test(userAgent) ? "Android device"
      : /iPhone|iPad|iPod/.test(userAgent) ? "Apple mobile device"
        : /Windows/.test(userAgent) ? "Windows device"
          : /Macintosh|Mac OS X/.test(userAgent) ? "Mac device"
            : /Linux/.test(userAgent) ? "Linux device"
              : "This device";
    return `${browser} on ${device}`;
  }

  async function loadCurrentSession() {
    sessionRefreshButton.disabled = true;
    currentSessionRow.setAttribute("aria-busy", "true");
    try {
      const session = await window.CrestBankCustomerAuth.getCustomerCurrentSession();
      sessionDetails.textContent = `${describeCurrentDevice(session.userAgent)} · Active now`;
      showSecurityStatus("Your current signed-in session has been loaded.");
    } catch (error) {
      sessionDetails.textContent = "Session details could not be loaded.";
      showSecurityStatus(error.message || "Your current session could not be loaded.", true);
    } finally {
      sessionRefreshButton.disabled = false;
      currentSessionRow.removeAttribute("aria-busy");
    }
  }

  sessionRefreshButton.addEventListener("click", loadCurrentSession);
  signOutOtherSessionsButton.addEventListener("click", async () => {
    if (!window.confirm("Sign out of all other CrestBank sessions? This device will remain signed in.")) return;
    signOutOtherSessionsButton.disabled = true;
    try {
      await window.CrestBankCustomerAuth.signOutOtherCustomerSessions();
      showSecurityStatus("Other signed-in sessions have been signed out. This device remains signed in.");
    } catch (error) {
      showSecurityStatus(error.message || "Other sessions could not be signed out.", true);
    } finally {
      signOutOtherSessionsButton.disabled = false;
    }
  });

  loadCurrentSession();
}

if (window.location.hash === "#password-title") {
  document.querySelector("#password-title")?.scrollIntoView({ block: "center" });
}

try {
  if (sessionStorage.getItem("crestbank-focus-password-settings") === "true") {
    sessionStorage.removeItem("crestbank-focus-password-settings");
    document.querySelector("#password-title")?.scrollIntoView({ block: "center" });
    document.querySelector("#current-password")?.focus({ preventScroll: true });
  }
} catch (error) {
  console.error("Could not restore the requested security navigation state.", error);
}
