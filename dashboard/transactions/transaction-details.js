const detailCard = document.querySelector("[data-transaction-details]");
const unavailable = document.querySelector("[data-transaction-unavailable]");

async function loadTransactionDetails() {
  const transactionId = new URLSearchParams(window.location.search).get("transaction");
  try {
    const transaction = await window.CrestBankTransactions.get(transactionId);
    if (!transaction) {
      unavailable.hidden = false;
      return;
    }
    document.querySelectorAll("[data-transaction-field]").forEach((element) => {
      const field = element.dataset.transactionField;
      element.textContent = transaction[field];
    });
    document.querySelectorAll("[data-receipt-link]").forEach((link) => {
      link.href = `receipt.html?transaction=${encodeURIComponent(transactionId)}`;
    });
    detailCard.hidden = false;
  } catch (error) {
    unavailable.querySelector(".transactions-empty").textContent =
      `Transaction details could not be loaded: ${error.message || "Supabase request failed."}`;
    unavailable.hidden = false;
  }
}

if (!new URLSearchParams(window.location.search).has("transaction")) {
  unavailable.hidden = false;
} else {
  loadTransactionDetails();
}
