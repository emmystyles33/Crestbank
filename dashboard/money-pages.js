function localDateValue(date = new Date()) {
  return [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, "0"),
    String(date.getDate()).padStart(2, "0")
  ].join("-");
}

document.querySelectorAll("[data-today]").forEach((dateInput) => {
  dateInput.value = localDateValue();
  dateInput.max = dateInput.value;
});

document.querySelectorAll("[data-demo-form]").forEach((form) => {
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const invalidField = form.querySelector(":invalid");

    if (invalidField) {
      invalidField.focus();
      invalidField.reportValidity();
      return;
    }

    const message = form.querySelector(".money-message");
    message.textContent = form.dataset.success;
    message.classList.add("is-visible");
  });
});

const swapForm = document.querySelector("[data-swap-form]");
if (swapForm) {
  const fromCurrency = swapForm.querySelector("#swap-from-currency");
  const toCurrency = swapForm.querySelector("#swap-to-currency");
  const fromAmount = swapForm.querySelector("#swap-from-amount");
  const availableBalance = swapForm.querySelector("[data-available-balance]");
  const swapMessage = swapForm.querySelector("[data-swap-message]");
  const estimate = swapForm.querySelector("#swap-estimate");
  const received = swapForm.querySelector("[data-swap-received]");
  const networkFeeBtc = 0.000001;
  const serviceFeeBtc = 0.00000008;
  const minimumUsd = 10;
  const submitButton = swapForm.querySelector("[type='submit']");
  const rateOutput = swapForm.querySelector("[data-swap-rate]");
  let quote = null;
  let quoteUpdatedAt = 0;
  let quoteLoading = false;
  let quoteErrorMessage = "";
  let swapInProgress = false;
  let usdBalance = null;
  let pendingRequestId = null;
  const btcFormatter = new Intl.NumberFormat("en-US", {
    minimumFractionDigits: 8,
    maximumFractionDigits: 8
  });
  const usdFormatter = new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  });

  function formatBtc(value) {
    return `${btcFormatter.format(Math.max(0, value))} BTC`;
  }

  function getAuthService() {
    const auth = window.CrestBankCustomerAuth;
    if (!auth
      || typeof auth.getCustomerBalance !== "function"
      || typeof auth.getCustomerSwapQuote !== "function"
      || typeof auth.submitCustomerUsdToBtcSwap !== "function") {
      throw new Error("The authenticated swap service is unavailable.");
    }
    return auth;
  }

  function quoteIsFresh() {
    return Number.isFinite(quote) && quote > 0;
  }

  function updateQuoteLabel() {
    if (!quoteIsFresh()) {
      rateOutput.textContent = quoteLoading
        ? "Loading simulated BTC/USD rate…"
        : /authentication|required|session|sign in|login/i.test(quoteErrorMessage)
          ? "Sign in required"
          : quoteErrorMessage
            ? "Quote request failed"
            : "Simulated rate unavailable";
      return;
    }
    rateOutput.textContent = `1 BTC = ${usdFormatter.format(quote)} USD`;
    swapForm.querySelector("[data-swap-quote-time]").textContent =
      ` LIVE MARKET PRICE · provided ${new Date(quoteUpdatedAt).toLocaleTimeString()}.`;
  }

  function updateSwapAvailability() {
    const usdToBtc = fromCurrency.value === "USD" && toCurrency.value === "BTC";
    availableBalance.textContent = usdBalance === null ? "Loading…" : usdFormatter.format(usdBalance);
    fromAmount.min = String(minimumUsd);
    fromAmount.max = usdBalance === null ? "" : String(usdBalance);
    fromAmount.step = "0.01";
    fromAmount.placeholder = "10.00";
    updateQuoteLabel();
    submitButton.disabled = !usdToBtc
      || usdBalance === null
      || !quoteIsFresh()
      || quoteLoading
      || swapInProgress;

    const amount = Number(fromAmount.value);
    if (!Number.isFinite(amount) || amount <= 0) {
      estimate.textContent = "—";
      received.textContent = "—";
      if (!usdToBtc) swapMessage.textContent = "Only USD-to-BTC swaps are currently supported.";
      else if (usdBalance === null) swapMessage.textContent = "Your stored USD balance is unavailable.";
      else if (!quoteIsFresh() && !quoteLoading) {
        swapMessage.textContent = quoteErrorMessage || "The simulated BTC rate is unavailable. Try again shortly.";
      }
      else if (quoteIsFresh()) swapMessage.textContent = "Enter an amount to see the estimated receipt.";
      return;
    }
    if (!quoteIsFresh()) {
      estimate.textContent = "—";
      received.textContent = "—";
      if (!quoteLoading) {
        swapMessage.textContent = quoteErrorMessage
          ? `${quoteErrorMessage} No swap can be submitted without a current quote.`
          : "The simulated BTC rate is unavailable. No swap can be submitted without a rate.";
      }
      return;
    }

    const roundedUsd = Math.round(amount * 100) / 100;
    const grossBtcSats = Math.floor(roundedUsd / quote * 100000000);
    const netBtcSats = Math.max(0, grossBtcSats - Math.round((networkFeeBtc + serviceFeeBtc) * 100000000));
    estimate.textContent = formatBtc(grossBtcSats / 100000000);
    received.textContent = formatBtc(netBtcSats / 100000000);
    swapMessage.textContent = !usdToBtc
      ? "Only USD-to-BTC swaps are currently supported."
      : roundedUsd < minimumUsd
        ? "The minimum swap is $10.00 USD."
        : usdBalance !== null && roundedUsd > usdBalance
          ? "This amount is above your available USD balance."
          : netBtcSats <= 0
            ? "The amount is too small to cover the displayed BTC fees."
            : "Review the estimated BTC received before confirming the swap.";
  }

  async function loadBalances() {
    const auth = getAuthService();
    const usd = await auth.getCustomerBalance();
    if (!Number.isFinite(usd.balance) || usd.balance < 0) {
      throw new Error("The stored customer USD balance is invalid.");
    }
    usdBalance = usd.balance;
    updateSwapAvailability();
  }

  async function loadQuote() {
    if (quoteLoading) return;
    quoteLoading = true;
    quoteErrorMessage = "";
    updateSwapAvailability();
    try {
      const result = await getAuthService().getCustomerSwapQuote();
      quote = result.usdPerBtc;
      quoteUpdatedAt = Date.parse(result.fetchedAt) || Date.now();
    } catch (error) {
      quote = null;
      quoteUpdatedAt = 0;
      console.error("Could not load the server-side simulated BTC/USD rate.", error);
      const message = error && error.message ? String(error.message) : "";
      quoteErrorMessage = /authentication|required|session|sign in|login/i.test(message)
        ? "Your customer session is missing or expired. Please sign in again to load the simulated BTC rate."
        : message || "Could not load the simulated BTC rate. No swap was made.";
      swapForm.querySelector("[data-swap-quote-time]").textContent = quoteErrorMessage;
    } finally {
      quoteLoading = false;
      updateSwapAvailability();
      if (quoteErrorMessage) swapMessage.textContent = quoteErrorMessage;
    }
  }

  fromCurrency.addEventListener("change", updateSwapAvailability);
  toCurrency.addEventListener("change", updateSwapAvailability);
  fromAmount.addEventListener("input", () => {
    pendingRequestId = null;
    fromAmount.setCustomValidity("");
    updateSwapAvailability();
  });

  swapForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    updateSwapAvailability();
    const amount = Number(fromAmount.value);
    const roundedUsd = Math.round(amount * 100) / 100;
    if (swapInProgress) return;
    if (fromCurrency.value !== "USD" || toCurrency.value !== "BTC") {
      swapMessage.textContent = "Only USD-to-BTC swaps are currently supported.";
      return;
    }
    if (!quoteIsFresh()) {
      swapMessage.textContent = "The simulated BTC rate is required. Please wait for it to load.";
      if (!quoteLoading) loadQuote();
      return;
    }
    if (!Number.isFinite(amount) || amount <= 0 || !Number.isFinite(roundedUsd)) {
      fromAmount.focus();
      swapMessage.textContent = "Enter a valid USD amount greater than zero.";
      return;
    }
    if (roundedUsd < minimumUsd) {
      fromAmount.setCustomValidity("The minimum swap is $10.00 USD.");
      fromAmount.reportValidity();
      return;
    }
    if (usdBalance === null) {
      swapMessage.textContent = "Your stored USD balance is unavailable. No swap was submitted.";
      return;
    }
    if (roundedUsd > usdBalance) {
      swapMessage.textContent = "This amount is above your available USD balance.";
      return;
    }

    swapInProgress = true;
    submitButton.disabled = true;
    submitButton.textContent = "Processing swap…";
    fromAmount.disabled = true;
    swapMessage.textContent = "Submitting the authenticated swap. Please wait…";
    let completedMessage = null;
    try {
      if (!pendingRequestId) {
        if (typeof crypto.randomUUID !== "function") {
          throw new Error("This browser cannot create a secure swap request ID.");
        }
        pendingRequestId = crypto.randomUUID();
      }
      const result = await getAuthService().submitCustomerUsdToBtcSwap(roundedUsd, pendingRequestId);
      usdBalance = result.usdBalance;
      fromAmount.value = "";
      pendingRequestId = null;
      try {
        await loadBalances();
      } catch (refreshError) {
        console.error("The swap was confirmed, but the balance refresh failed.", refreshError);
      }
      const completedAt = result.completedAt ? new Date(result.completedAt).toLocaleString() : "just now";
      completedMessage = `${result.duplicate ? "Swap was already completed" : "Swap completed"}: `
        + `${usdFormatter.format(result.usdAmount)} USD converted to ${formatBtc(result.btcAmount)} `
        + `at ${usdFormatter.format(result.usdPerBtc)} per BTC (${completedAt}).`;
    } catch (error) {
      console.error("The authenticated USD-to-BTC swap could not be completed.", error);
      swapMessage.textContent = error.message || "The swap could not be completed. No success was reported.";
    } finally {
      swapInProgress = false;
      fromAmount.disabled = false;
      submitButton.textContent = "Swap Now";
      updateSwapAvailability();
      if (completedMessage) {
        swapMessage.textContent = completedMessage;
        document.dispatchEvent(new CustomEvent("crestbank:balance-changed"));
      }
    }
  });

  updateSwapAvailability();
  loadBalances().catch((error) => {
    console.error("Could not load the customer's persistent swap balances.", error);
    usdBalance = null;
    updateSwapAvailability();
    swapMessage.textContent = error.message || "Your stored balances could not be loaded.";
  });
  loadQuote();
  window.setInterval(loadQuote, 60000);
  window.addEventListener("focus", loadQuote);
  window.addEventListener("pageshow", (event) => {
    if (event.persisted) {
      loadBalances().catch((error) => {
        console.error("Could not refresh the customer's persistent swap balances.", error);
        usdBalance = null;
        updateSwapAvailability();
        swapMessage.textContent = error.message || "Your stored balances could not be refreshed.";
      });
      loadQuote();
    }
  });
}
