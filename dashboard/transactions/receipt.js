const receiptCard = document.querySelector("[data-receipt]");
const receiptUnavailable = document.querySelector("[data-receipt-unavailable]");
const receiptActions = document.querySelector("[data-receipt-actions]");
const receiptStatus = document.querySelector("[data-receipt-status]");
let receipt = null;

function getReceiptText() {
  return [
    "CRESTBANK — ACCOUNT ACTIVITY SUMMARY",
    "",
    `Reference ID: ${receipt.reference}`,
    `Date: ${receipt.date}`,
    `Time: ${receipt.time}`,
    `Description: ${receipt.description}`,
    `Type: ${receipt.type}`,
    `Amount: ${receipt.amount}`,
    `Currency: ${receipt.currency}`,
    `Status: ${receipt.status}`,
    "",
    "Simulated account activity; not proof of real funds or a real-world transaction."
  ].join("\n");
}

function showReceiptStatus(message) {
  receiptStatus.textContent = message;
  receiptStatus.classList.add("is-visible");
}

document.querySelector("[data-download-receipt]").addEventListener("click", () => {
  const file = new Blob([getReceiptText()], { type: "text/plain;charset=utf-8" });
  const downloadUrl = URL.createObjectURL(file);
  const link = document.createElement("a");
  link.href = downloadUrl;
  link.download = `crestbank-activity-${receipt.reference.replace(/[^A-Za-z0-9_-]/g, "-")}.txt`;
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(downloadUrl), 1000);
});

document.querySelector("[data-share-receipt]").addEventListener("click", async () => {
  const shareData = { title: "CrestBank account activity summary", text: getReceiptText() };
  if (navigator.share) {
    try {
      await navigator.share(shareData);
      showReceiptStatus("Activity summary shared.");
    } catch (error) {
      if (error.name !== "AbortError") {
        showReceiptStatus("The activity summary could not be shared. You can download or print it instead.");
      }
    }
    return;
  }

  try {
    await navigator.clipboard.writeText(getReceiptText());
    showReceiptStatus("Activity summary copied. You can paste it into a message.");
  } catch (error) {
    showReceiptStatus("Sharing is unavailable here. You can download or print the activity summary instead.");
  }
});

document.querySelector("[data-print-receipt]").addEventListener("click", () => window.print());

async function loadReceipt() {
  const transactionId = new URLSearchParams(window.location.search).get("transaction");
  try {
    receipt = await window.CrestBankTransactions.get(transactionId);
    if (!receipt) {
      receiptUnavailable.hidden = false;
      return;
    }
    document.querySelectorAll("[data-transaction-field]").forEach((element) => {
      const field = element.dataset.transactionField;
      element.textContent = receipt[field];
    });
    document.querySelector("[data-transaction-details-link]").href =
      `transaction-details.html?transaction=${encodeURIComponent(transactionId)}`;
    receiptCard.hidden = false;
    receiptActions.hidden = false;
  } catch (error) {
    receiptUnavailable.querySelector(".transactions-empty").textContent =
      `The activity summary could not be loaded: ${error.message || "Supabase request failed."}`;
    receiptUnavailable.hidden = false;
  }
}

loadReceipt();
