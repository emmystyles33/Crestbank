const filterButtons = document.querySelectorAll("[data-filter]");
const transactionList = document.querySelector("[data-transaction-list]");
const emptyState = document.querySelector("[data-empty-state]");
const transactionStatus = document.querySelector("[data-transaction-status]");
let transactionRows = [];
let currentFilter = "all";

function applyTransactionFilter(filter = currentFilter) {
  currentFilter = filter;
  let visibleCount = 0;
  filterButtons.forEach((filterButton) => {
    const selected = filterButton.dataset.filter === filter;
    filterButton.classList.toggle("is-selected", selected);
    filterButton.setAttribute("aria-pressed", String(selected));
  });
  transactionRows.forEach((row) => {
    const categories = row.dataset.transactionTypes.split(" ");
    const visible = filter === "all" || categories.includes(filter);
    row.hidden = !visible;
    if (visible) visibleCount += 1;
  });

  transactionList.querySelectorAll(".transaction-date-heading").forEach((heading) => {
    const hasVisibleRows = Array.from(heading.nextElementSibling?.children || [])
      .some((row) => !row.hidden);
    heading.hidden = !hasVisibleRows;
  });
  emptyState.hidden = visibleCount > 0;
}

function createTransactionRow(record) {
  const row = document.createElement("a");
  const transaction = window.CrestBankTransactions.format(record);
  row.className = "transaction-row";
  row.dataset.transactionTypes = transaction.categories.join(" ");
  row.href = `transaction-details.html?transaction=${encodeURIComponent(record.feed_id)}`;
  row.setAttribute("aria-label", `View details for ${transaction.title}, ${transaction.amount}`);

  const icon = document.createElement("span");
  icon.className = "transaction-icon";
  icon.setAttribute("aria-hidden", "true");
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("class", "icon");
  const use = document.createElementNS("http://www.w3.org/2000/svg", "use");
  use.setAttribute(
    "href",
    record.direction === "outgoing"
      ? "#icon-send"
      : record.activity_type === "swap"
        ? "#icon-swap"
        : "#icon-plus"
  );
  svg.append(use);
  icon.append(svg);

  const copy = document.createElement("div");
  copy.className = "transaction-copy";
  const title = document.createElement("h3");
  title.textContent = transaction.title;
  const time = document.createElement("time");
  time.dateTime = record.recorded_at || "";
  time.textContent = transaction.dateTime;
  copy.append(title, time);

  const amount = document.createElement("strong");
  amount.className = `transaction-amount${record.direction === "outgoing" ? " is-outgoing" : ""}`;
  amount.textContent = transaction.amount;
  row.append(icon, copy, amount);
  return row;
}

function renderTransactions(records) {
  transactionList.replaceChildren();
  transactionRows = [];
  const visibleTransactions = records.filter((record) =>
    !["administrative_balance_reset", "migration_reset", "initial_balance"].includes(record.activity_type)
    && !["administrative_balance_reset"].includes(record.source_type)
  );
  const groups = new Map();
  visibleTransactions.forEach((record) => {
    const dateKey = new Date(record.recorded_at).toISOString().slice(0, 10);
    const group = groups.get(dateKey) || [];
    group.push(record);
    groups.set(dateKey, group);
  });

  groups.forEach((recordsForDate) => {
    const heading = document.createElement("h2");
    heading.className = "transaction-date-heading";
    heading.textContent = new Intl.DateTimeFormat("en-US", {
      year: "numeric",
      month: "short",
      day: "numeric"
    }).format(new Date(recordsForDate[0].recorded_at));
    const group = document.createElement("div");
    recordsForDate.forEach((record) => {
      const row = createTransactionRow(record);
      transactionRows.push(row);
      group.append(row);
    });
    transactionList.append(heading, group);
  });

  if (!visibleTransactions.length) {
    transactionStatus.textContent = "No recorded transactions were found.";
  } else {
    transactionStatus.textContent = `${visibleTransactions.length} transaction${visibleTransactions.length === 1 ? "" : "s"} loaded from Supabase.`;
  }
  applyTransactionFilter();
}

async function loadTransactions() {
  transactionStatus.textContent = "Loading your transactions from Supabase…";
  try {
    const records = await window.CrestBankCustomerAuth.listCustomerActivity(100);
    renderTransactions(records);
  } catch (error) {
    transactionList.replaceChildren();
    transactionStatus.textContent =
      `Transactions could not be loaded: ${error.message || "Supabase request failed."}`;
    transactionStatus.classList.add("is-error");
    emptyState.hidden = true;
  }
}

filterButtons.forEach((button) => {
  button.addEventListener("click", () => applyTransactionFilter(button.dataset.filter));
});

loadTransactions();
