const cardRequestForm = document.querySelector("[data-card-request]");
const cardRequestMessage = cardRequestForm.querySelector("[data-request-message]");
const cardRequestSubmit = cardRequestForm.querySelector("[type='submit']");
const cardRequestHistoryLink = cardRequestForm.querySelector("[data-request-history-link]");

function initializeResponsiveSelect(wrapper) {
  const select = wrapper.querySelector("select");
  const trigger = wrapper.querySelector(".request-select-trigger");
  const menu = wrapper.querySelector('[role="listbox"]');
  const triggerLabel = trigger.querySelector("span");
  const options = Array.from(select.options).filter((option) => !option.disabled && option.value);
  const optionElements = options.map((option) => {
    const element = document.createElement("div");
    element.className = "request-select-option";
    element.setAttribute("role", "option");
    element.tabIndex = -1;
    element.textContent = option.textContent.trim();
    element.dataset.value = option.value;
    menu.append(element);
    return element;
  });

  function syncSelection() {
    const selectedOption = select.selectedOptions[0];
    triggerLabel.textContent = selectedOption && selectedOption.value
      ? selectedOption.textContent.trim()
      : select.options[0].textContent.trim();
    if (select.value) trigger.setAttribute("aria-invalid", "false");
    else trigger.removeAttribute("aria-invalid");
    optionElements.forEach((element) => {
      element.setAttribute("aria-selected", String(element.dataset.value === select.value));
    });
  }

  function closeMenu(returnFocus = false) {
    menu.hidden = true;
    trigger.setAttribute("aria-expanded", "false");
    if (returnFocus) trigger.focus();
  }

  function chooseOption(optionElement) {
    select.value = optionElement.dataset.value;
    select.dispatchEvent(new Event("change", { bubbles: true }));
    syncSelection();
    closeMenu(true);
  }

  function openMenu(focusSelected = false) {
    document.querySelectorAll("[data-responsive-select] [role='listbox']:not([hidden])").forEach((openMenuElement) => {
      if (openMenuElement !== menu) {
        openMenuElement.hidden = true;
        openMenuElement.parentElement.querySelector(".request-select-trigger")
          .setAttribute("aria-expanded", "false");
      }
    });
    menu.hidden = false;
    trigger.setAttribute("aria-expanded", "true");
    const selectedIndex = optionElements.findIndex((element) => element.dataset.value === select.value);
    const target = focusSelected && selectedIndex >= 0
      ? optionElements[selectedIndex]
      : optionElements[0];
    if (target) target.focus();
  }

  trigger.addEventListener("click", () => {
    if (menu.hidden) openMenu(true);
    else closeMenu();
  });

  trigger.addEventListener("keydown", (event) => {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      openMenu(true);
    } else if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      openMenu(true);
    }
  });

  optionElements.forEach((element, index) => {
    element.addEventListener("click", () => chooseOption(element));
    element.addEventListener("keydown", (event) => {
      let nextIndex = index;
      if (event.key === "ArrowDown") nextIndex = (index + 1) % optionElements.length;
      else if (event.key === "ArrowUp") nextIndex = (index - 1 + optionElements.length) % optionElements.length;
      else if (event.key === "Home") nextIndex = 0;
      else if (event.key === "End") nextIndex = optionElements.length - 1;
      else if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        chooseOption(element);
        return;
      } else if (event.key === "Escape") {
        event.preventDefault();
        closeMenu(true);
        return;
      } else {
        return;
      }
      event.preventDefault();
      optionElements[nextIndex].focus();
    });
  });

  document.addEventListener("click", (event) => {
    if (!wrapper.contains(event.target)) closeMenu();
  });
  select.addEventListener("change", syncSelection);
  syncSelection();
  return syncSelection;
}

const responsiveSelectSyncers = Array.from(
  document.querySelectorAll("[data-responsive-select]"),
  initializeResponsiveSelect
);
cardRequestForm.addEventListener("reset", () => {
  window.setTimeout(() => responsiveSelectSyncers.forEach((sync) => sync()), 0);
});

function showCardRequestMessage(message, isError = false, showHistoryLink = false) {
  cardRequestMessage.textContent = message;
  cardRequestMessage.classList.add("is-visible");
  cardRequestMessage.classList.toggle("is-error", isError);
  cardRequestHistoryLink.hidden = !showHistoryLink;
}

cardRequestForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const emptySelect = Array.from(cardRequestForm.querySelectorAll("select[required]"))
    .find((select) => !select.value);
  if (emptySelect) {
    const trigger = emptySelect.closest("[data-responsive-select]")
      .querySelector(".request-select-trigger");
    trigger.setAttribute("aria-invalid", "true");
    trigger.focus();
    return;
  }
  if (!cardRequestForm.reportValidity()) return;

  const formData = new FormData(cardRequestForm);
  const request = {
    card_type: cardRequestForm.elements.namedItem("cardType").selectedOptions[0].textContent.trim(),
    credit_limit: formData.get("creditLimit"),
    employment_status: formData.get("employmentStatus"),
    monthly_income: formData.get("monthlyIncome"),
    country: formData.get("country"),
    residential_address: formData.get("address")
  };
  cardRequestSubmit.disabled = true;
  cardRequestHistoryLink.hidden = true;
  showCardRequestMessage("Submitting your request securely…");
  try {
    const savedRequest = await window.CrestBankCustomerAuth.submitCardRequest(request);
    cardRequestForm.reset();
    showCardRequestMessage(
      `Your ${savedRequest.card_type} request was submitted successfully and is now pending review. You will receive an in-app notification when it is approved or declined.`,
      false,
      true
    );
  } catch (error) {
    showCardRequestMessage(
      `Your card request could not be submitted: ${error.message || "Supabase request failed."}`,
      true
    );
  } finally {
    cardRequestSubmit.disabled = false;
  }
});
