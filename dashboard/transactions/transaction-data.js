function formatTransactionDate(value, options) {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? "Date not available"
    : new Intl.DateTimeFormat("en-US", options).format(date);
}

function getTransactionType(record) {
  if (record.activity_type === "addition") return "Deposit";
  if (record.activity_type === "deduction") return "Withdrawal";
  const labels = {
    deposit: "Deposit",
    withdrawal: "Withdrawal",
    transfer: "Transfer",
    swap: "Swap",
    card: "Card activity",
    other: "Account activity"
  };
  return labels[record.activity_type] || "Account activity";
}

window.CrestBankTransactions = Object.freeze({
  format(record) {
    const type = getTransactionType(record);
    const description = typeof record.description === "string" ? record.description.trim() : "";
    const title = description && description.toLowerCase() !== type.toLowerCase()
      ? `${type} · ${description}`
      : type;
    const amountValue = Math.abs(Number(record.amount));
    const currency = typeof record.currency === "string" && /^[A-Z]{3}$/.test(record.currency)
      ? record.currency
      : "USD";
    const amount = new Intl.NumberFormat("en-US", {
      style: "currency",
      currency,
      minimumFractionDigits: 2
    }).format(amountValue);
    const signedAmount = record.direction === "outgoing"
      ? `-${amount}`
      : record.direction === "incoming"
        ? `+${amount}`
        : amount;
    const transactionType = record.activity_type;
    const categories = [];
    if (transactionType === "transfer") {
      categories.push(record.direction === "outgoing" ? "sent" : "received");
    } else if (transactionType === "deposit" || transactionType === "addition") {
      categories.push("deposits", "received");
    } else if (transactionType === "withdrawal" || transactionType === "deduction") {
      categories.push("withdrawals", "sent");
    } else if (transactionType === "swap") {
      categories.push("swaps");
    } else if (transactionType === "card") {
      categories.push("card");
    } else if (transactionType === "other") {
      categories.push(record.direction === "outgoing" ? "sent" : "received");
    }

    return {
      type,
      title,
      amount: signedAmount,
      currency,
      date: formatTransactionDate(record.recorded_at, {
        year: "numeric",
        month: "short",
        day: "numeric"
      }),
      time: formatTransactionDate(record.recorded_at, {
        hour: "numeric",
        minute: "2-digit"
      }),
      dateTime: formatTransactionDate(record.recorded_at, {
        year: "numeric",
        month: "short",
        day: "numeric",
        hour: "numeric",
        minute: "2-digit"
      }),
      categories,
      description: description || type,
      reference: record.reference || "Not recorded",
      destination: record.destination || "Not recorded",
      fee: record.fee === null || record.fee === undefined ? "Not recorded" : String(record.fee),
      message: record.message || description || "Not recorded",
      status: record.status || "Recorded"
    };
  },
  async get(feedId) {
    if (typeof feedId !== "string" || !feedId.trim()) return null;
    const records = await window.CrestBankCustomerAuth.listCustomerActivity(100);
    const record = records.find((item) => item.feed_id === feedId.trim());
    if (!record
      || ["administrative_balance_reset", "migration_reset", "initial_balance"].includes(record.activity_type)
      || record.source_type === "administrative_balance_reset") {
      return null;
    }
    return this.format(record);
  }
});
