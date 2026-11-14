const transferForm = document.querySelector("[data-transfer-form]");
const transferDate = document.querySelector("#transfer-date");
const accountNumber = document.querySelector("#account-number");
const confirmAccountNumber = document.querySelector("#confirm-account-number");
const transferMessage = document.querySelector("[data-transfer-message]");
const accountTypeField = transferForm.querySelector('[name="accountType"]');
const accountTypeTrigger = transferForm.querySelector("[data-account-type-trigger]");
const accountTypeValue = transferForm.querySelector("[data-account-type-value]");
const accountTypeOptions = [...transferForm.querySelectorAll("[data-account-type-option]")];
const accountTypeListbox = transferForm.querySelector("[role='listbox']");
const accountTypeError = transferForm.querySelector("[data-account-type-error]");
const transferDialog = document.querySelector("[data-transfer-dialog]");
const reviewStep = document.querySelector("[data-transfer-review]");
const codeStep = document.querySelector("[data-transfer-code-step]");
const statusLayer = transferDialog.querySelector("[data-transfer-status-layer]");
const processingStatus = transferDialog.querySelector("[data-transfer-processing]");
const failureStatus = transferDialog.querySelector("[data-transfer-failure]");
const transferCodeBoxes = [...transferDialog.querySelectorAll(".transfer-code-boxes input")];
const sendTransferButton = transferDialog.querySelector("[data-transfer-send]");
const transferCodeError = transferDialog.querySelector("[data-transfer-code-error]");
const requiredTransferCode = "287659";
let transferTimer;

function resetSendButton() {
  clearTimeout(transferTimer);
  sendTransferButton.disabled = false;
  sendTransferButton.classList.remove("is-loading");
  sendTransferButton.removeAttribute("aria-busy");
  sendTransferButton.textContent = "Send transfer";
  statusLayer.hidden = true;
  processingStatus.hidden = false;
  failureStatus.hidden = true;
  transferCodeError.hidden = true;
  transferCodeError.textContent = "";
}

function setReviewValue(selector, value) {
  const element = transferDialog.querySelector(selector);
  element.textContent = value;
}

function closeAccountTypeOptions() {
  accountTypeListbox.hidden = true;
  accountTypeTrigger.setAttribute("aria-expanded", "false");
}

function openAccountTypeOptions(activeIndex = accountTypeOptions.findIndex((option) => option.dataset.accountTypeOption === accountTypeField.value)) {
  const rect = accountTypeTrigger.getBoundingClientRect();
  const viewportPadding = 12;
  const gap = 4;
  const availableBelow = window.innerHeight - rect.bottom - viewportPadding - gap;
  const availableAbove = rect.top - viewportPadding - gap;
  const openAbove = availableBelow < 150 && availableAbove > availableBelow;
  const availableHeight = Math.max(1, openAbove ? availableAbove : availableBelow);
  const width = Math.min(rect.width, window.innerWidth - viewportPadding * 2);
  const left = Math.max(viewportPadding, Math.min(rect.left, window.innerWidth - width - viewportPadding));

  accountTypeListbox.style.left = `${left}px`;
  accountTypeListbox.style.width = `${width}px`;
  accountTypeListbox.style.maxHeight = `${Math.min(220, availableHeight)}px`;
  accountTypeListbox.style.top = openAbove
    ? `${Math.max(viewportPadding, rect.top - Math.min(220, availableHeight) - gap)}px`
    : `${rect.bottom + gap}px`;
  accountTypeListbox.hidden = false;
  accountTypeTrigger.setAttribute("aria-expanded", "true");
  if (activeIndex >= 0) accountTypeOptions[activeIndex].focus();
}

function selectAccountType(option) {
  accountTypeField.value = option.dataset.accountTypeOption;
  accountTypeValue.textContent = option.textContent;
  accountTypeOptions.forEach((item) => {
    item.setAttribute("aria-selected", String(item === option));
  });
  accountTypeError.hidden = true;
  closeAccountTypeOptions();
  accountTypeTrigger.focus();
}

accountTypeTrigger.addEventListener("click", () => {
  if (accountTypeListbox.hidden) openAccountTypeOptions();
  else closeAccountTypeOptions();
});

accountTypeTrigger.addEventListener("keydown", (event) => {
  if (event.key === "ArrowDown" || event.key === "ArrowUp") {
    event.preventDefault();
    const index = event.key === "ArrowDown" ? 0 : accountTypeOptions.length - 1;
    openAccountTypeOptions(index);
  }
});

accountTypeOptions.forEach((option, index) => {
  option.addEventListener("click", () => selectAccountType(option));
  option.addEventListener("keydown", (event) => {
    let nextIndex = index;
    if (event.key === "ArrowDown") nextIndex = (index + 1) % accountTypeOptions.length;
    else if (event.key === "ArrowUp") nextIndex = (index - 1 + accountTypeOptions.length) % accountTypeOptions.length;
    else if (event.key === "Home") nextIndex = 0;
    else if (event.key === "End") nextIndex = accountTypeOptions.length - 1;
    else if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      selectAccountType(option);
      return;
    } else if (event.key === "Escape") {
      event.preventDefault();
      closeAccountTypeOptions();
      accountTypeTrigger.focus();
      return;
    } else {
      return;
    }
    event.preventDefault();
    accountTypeOptions[nextIndex].focus();
  });
});

document.addEventListener("click", (event) => {
  if (!event.target.closest("[data-account-type-select]")) closeAccountTypeOptions();
});

window.addEventListener("resize", closeAccountTypeOptions);
window.addEventListener("scroll", closeAccountTypeOptions, true);

function resetTransferDialog() {
  resetSendButton();
  reviewStep.hidden = false;
  codeStep.hidden = true;
  transferCodeBoxes.forEach((box) => { box.value = ""; });
}

function getLocalDateValue(date = new Date()) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

transferDate.value = getLocalDateValue();
transferDate.max = transferDate.value;

transferForm.addEventListener("submit", (event) => {
  event.preventDefault();
  confirmAccountNumber.setCustomValidity(
    confirmAccountNumber.value === accountNumber.value ? "" : "Account numbers do not match."
  );
  if (!accountTypeField.value) {
    accountTypeError.hidden = false;
    accountTypeTrigger.focus();
    return;
  }
  const invalidField = transferForm.querySelector(":invalid");

  if (invalidField) {
    invalidField.focus();
    invalidField.reportValidity();
    return;
  }

  const formData = new FormData(transferForm);
  const amount = Number(formData.get("amount"));
  const account = String(formData.get("accountNumber"));
  setReviewValue("[data-review-recipient]", formData.get("recipientName"));
  setReviewValue("[data-review-bank]", formData.get("bankName") || "Not provided");
  setReviewValue("[data-review-account]", `Ending in ${account.slice(-4)}`);
  setReviewValue("[data-review-type]", accountTypeValue.textContent);
  setReviewValue("[data-review-amount]", new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD"
  }).format(amount));
  setReviewValue("[data-review-date]", formData.get("transferDate"));
  const description = String(formData.get("description") || "").trim();
  const descriptionRow = transferDialog.querySelector("[data-review-description-row]");
  descriptionRow.hidden = !description;
  if (description) setReviewValue("[data-review-description]", description);
  resetTransferDialog();
  transferDialog.showModal();
});

confirmAccountNumber.addEventListener("input", () => {
  confirmAccountNumber.setCustomValidity("");
  transferMessage.classList.remove("is-visible");
});

accountNumber.addEventListener("input", () => transferMessage.classList.remove("is-visible"));

transferDialog.querySelectorAll("[data-transfer-close]").forEach((button) => {
  button.addEventListener("click", () => transferDialog.close());
});

transferDialog.addEventListener("click", (event) => {
  if (event.target === transferDialog) transferDialog.close();
});

transferDialog.addEventListener("close", resetTransferDialog);

transferDialog.querySelector("[data-transfer-next]").addEventListener("click", () => {
  reviewStep.hidden = true;
  codeStep.hidden = false;
  transferCodeBoxes[0].focus();
});

transferDialog.querySelector("[data-transfer-back]").addEventListener("click", () => {
  resetSendButton();
  codeStep.hidden = true;
  reviewStep.hidden = false;
});

sendTransferButton.addEventListener("click", () => {
  const firstInvalidBox = transferCodeBoxes.find((box) => !box.checkValidity());
  if (firstInvalidBox) {
    firstInvalidBox.focus();
    firstInvalidBox.reportValidity();
    return;
  }
  if (sendTransferButton.disabled) return;

  const enteredCode = transferCodeBoxes.map((box) => box.value).join("");
  if (enteredCode !== requiredTransferCode) {
    transferCodeError.textContent = "Wrong transfer code. Check the code and try again.";
    transferCodeError.hidden = false;
    transferCodeBoxes[0].focus();
    return;
  }
  transferCodeError.hidden = true;
  transferCodeError.textContent = "";
  statusLayer.hidden = false;
  processingStatus.hidden = false;
  failureStatus.hidden = true;
  sendTransferButton.disabled = true;
  sendTransferButton.classList.add("is-loading");
  sendTransferButton.setAttribute("aria-busy", "true");
  sendTransferButton.textContent = "Processing...";
  transferTimer = setTimeout(() => {
    processingStatus.hidden = true;
    failureStatus.hidden = false;
  }, 5000);
});

transferDialog.querySelector("[data-transfer-failure-close]").addEventListener("click", () => {
  transferDialog.close();
});

transferCodeBoxes.forEach((box, index) => {
  box.addEventListener("input", () => {
    box.value = box.value.replace(/[^0-9]/g, "").slice(0, 1);
    transferCodeError.hidden = true;
    transferCodeError.textContent = "";
    if (box.value && transferCodeBoxes[index + 1]) transferCodeBoxes[index + 1].focus();
  });
  box.addEventListener("keydown", (event) => {
    if (event.key === "Backspace" && !box.value && transferCodeBoxes[index - 1]) {
      transferCodeBoxes[index - 1].focus();
    }
  });
});
