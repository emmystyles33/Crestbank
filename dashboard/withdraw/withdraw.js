const withdrawalForm = document.querySelector("[data-withdrawal-form]");
const withdrawalAmount = withdrawalForm.querySelector("#withdrawal-amount");
const accountNumber = withdrawalForm.querySelector("#withdrawal-account");
const accountNumberConfirm = withdrawalForm.querySelector("#withdrawal-account-confirm");
const withdrawalDialog = document.querySelector("[data-withdrawal-dialog]");
const withdrawalReview = withdrawalDialog.querySelector("[data-withdrawal-review]");
const withdrawalConfirmation = withdrawalDialog.querySelector("[data-withdrawal-confirmation]");
const withdrawalStatus = withdrawalDialog.querySelector("[data-withdrawal-status]");
const processingStatus = withdrawalDialog.querySelector("[data-withdrawal-processing]");
const failureStatus = withdrawalDialog.querySelector("[data-withdrawal-failure]");
const withdrawalCodeError = withdrawalDialog.querySelector("[data-withdrawal-code-error]");
const withdrawalCodeBoxes = [...withdrawalDialog.querySelectorAll(".withdrawal-code-boxes input")];
const availableBalanceLabel = document.querySelector("[data-current-balance]");
const balanceError = document.querySelector("[data-balance-error]");
const requiredWithdrawalCode = "776894";
let withdrawalTimer;
let availableBalance = null;

async function loadAvailableBalance() {
  try {
    if (!window.CrestBankCustomerAuth
      || typeof window.CrestBankCustomerAuth.getCustomerBalance !== "function") {
      throw new Error("Customer balance service is unavailable.");
    }
    const balance = await window.CrestBankCustomerAuth.getCustomerBalance();
    if (!Number.isFinite(balance.balance) || balance.balance < 0) {
      throw new Error("Customer balance is invalid.");
    }
    availableBalance = balance.balance;
    const currency = balance.currency || "USD";
    availableBalanceLabel.textContent = new Intl.NumberFormat("en-US", {
      style: "currency",
      currency
    }).format(availableBalance);
    balanceError.hidden = true;
    balanceError.textContent = "";
    withdrawalAmount.max = String(availableBalance);
    withdrawalAmount.disabled = false;
  } catch (error) {
    availableBalance = null;
    availableBalanceLabel.textContent = "Unavailable";
    withdrawalAmount.disabled = true;
    withdrawalAmount.removeAttribute("max");
    balanceError.textContent = " Balance could not be loaded. Please refresh or contact support.";
    balanceError.hidden = false;
    console.error("Unable to load authenticated customer balance for withdrawal.", error);
  }
}

loadAvailableBalance();

window.addEventListener("pageshow", (event) => {
  if (event.persisted) void loadAvailableBalance();
});

function setReviewValue(selector, value) {
  withdrawalDialog.querySelector(selector).textContent = value;
}

function resetWithdrawalDialog() {
  clearTimeout(withdrawalTimer);
  withdrawalReview.hidden = false;
  withdrawalConfirmation.hidden = true;
  withdrawalStatus.hidden = true;
  processingStatus.hidden = false;
  failureStatus.hidden = true;
  withdrawalCodeError.hidden = true;
  withdrawalCodeError.classList.remove("is-visible");
  withdrawalCodeError.textContent = "";
  withdrawalCodeBoxes.forEach((box) => { box.value = ""; });
}

withdrawalForm.addEventListener("submit", (event) => {
  event.preventDefault();
  if (availableBalance === null) {
    balanceError.textContent = " Balance is unavailable; withdrawal cannot be submitted.";
    balanceError.hidden = false;
    return;
  }
  accountNumberConfirm.setCustomValidity(
    accountNumber.value.trim().toUpperCase() === accountNumberConfirm.value.trim().toUpperCase()
      ? ""
      : "The account numbers do not match."
  );
  withdrawalForm.querySelectorAll('[name="recipient"], [name="bankName"]').forEach((field) => {
    field.setCustomValidity(field.value.trim() ? "" : "This field is required.");
  });
  const invalidField = withdrawalForm.querySelector(":invalid");
  if (invalidField) {
    invalidField.focus();
    invalidField.reportValidity();
    return;
  }

  const amount = Number(withdrawalAmount.value);
  if (amount > availableBalance) {
    withdrawalAmount.setCustomValidity("This amount is above your available balance.");
    withdrawalAmount.reportValidity();
    withdrawalAmount.addEventListener("input", () => withdrawalAmount.setCustomValidity(""), { once: true });
    return;
  }

  const formData = new FormData(withdrawalForm);
  const account = String(formData.get("accountNumber")).replace(/\s/g, "");
  const bankCode = String(formData.get("bankCode")).replace(/\s/g, "");
  setReviewValue("[data-review-recipient]", formData.get("recipient"));
  setReviewValue("[data-review-bank]", formData.get("bankName"));
  setReviewValue("[data-review-account]", `Ending in ${account.slice(-4)}`);
  setReviewValue("[data-review-bank-code]", `Ending in ${bankCode.slice(-4)}`);
  setReviewValue("[data-review-amount]", new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: 2
  }).format(amount));
  setReviewValue("[data-review-date]", formData.get("withdrawalDate"));
  const description = String(formData.get("description") || "").trim();
  const descriptionRow = withdrawalDialog.querySelector("[data-review-description-row]");
  descriptionRow.hidden = !description;
  if (description) setReviewValue("[data-review-description]", description);

  resetWithdrawalDialog();
  withdrawalDialog.showModal();
});

accountNumberConfirm.addEventListener("input", () => accountNumberConfirm.setCustomValidity(""));
withdrawalAmount.addEventListener("input", () => withdrawalAmount.setCustomValidity(""));
withdrawalForm.querySelectorAll('[name="recipient"], [name="bankName"]').forEach((field) => {
  field.addEventListener("input", () => field.setCustomValidity(""));
});

withdrawalDialog.querySelectorAll("[data-withdrawal-close]").forEach((button) => {
  button.addEventListener("click", () => withdrawalDialog.close());
});

withdrawalDialog.addEventListener("click", (event) => {
  if (event.target === withdrawalDialog) withdrawalDialog.close();
});

withdrawalDialog.addEventListener("close", resetWithdrawalDialog);

withdrawalDialog.querySelector("[data-withdrawal-continue]").addEventListener("click", () => {
  withdrawalReview.hidden = true;
  withdrawalConfirmation.hidden = false;
  withdrawalCodeBoxes[0].focus();
});

withdrawalDialog.querySelector("[data-withdrawal-review-back]").addEventListener("click", () => {
  withdrawalConfirmation.hidden = true;
  withdrawalReview.hidden = false;
});

withdrawalDialog.querySelector("[data-withdrawal-process]").addEventListener("click", () => {
  const firstInvalidBox = withdrawalCodeBoxes.find((box) => !box.checkValidity());
  if (firstInvalidBox) {
    firstInvalidBox.focus();
    firstInvalidBox.reportValidity();
    return;
  }
  const enteredCode = withdrawalCodeBoxes.map((box) => box.value).join("");
  if (enteredCode !== requiredWithdrawalCode) {
    withdrawalCodeError.textContent = "Wrong withdrawal code. Check the code and try again.";
    withdrawalCodeError.hidden = false;
    withdrawalCodeError.classList.add("is-visible");
    withdrawalCodeBoxes[0].focus();
    return;
  }
  withdrawalCodeError.hidden = true;
  withdrawalCodeError.classList.remove("is-visible");
  withdrawalCodeError.textContent = "";
  withdrawalConfirmation.hidden = true;
  withdrawalStatus.hidden = false;
  processingStatus.hidden = false;
  failureStatus.hidden = true;
  withdrawalTimer = setTimeout(() => {
    processingStatus.hidden = true;
    failureStatus.hidden = false;
  }, 5000);
});

withdrawalDialog.querySelector("[data-withdrawal-failure-close]").addEventListener("click", () => {
  withdrawalDialog.close();
});

withdrawalCodeBoxes.forEach((box, index) => {
  box.addEventListener("input", () => {
    box.value = box.value.replace(/[^0-9]/g, "").slice(0, 1);
    withdrawalCodeError.hidden = true;
    withdrawalCodeError.classList.remove("is-visible");
    withdrawalCodeError.textContent = "";
    if (box.value && withdrawalCodeBoxes[index + 1]) withdrawalCodeBoxes[index + 1].focus();
  });
  box.addEventListener("keydown", (event) => {
    if (event.key === "Backspace" && !box.value && withdrawalCodeBoxes[index - 1]) {
      withdrawalCodeBoxes[index - 1].focus();
    }
  });
});
