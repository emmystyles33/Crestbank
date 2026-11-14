const requestHistory = document.querySelector("[data-card-request-history]");
const requestHistoryStatus = document.querySelector("[data-card-request-history-status]");

function formatRequestDate(value) {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? "Date not available"
    : new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeStyle: "short" }).format(date);
}

function appendRequestHistory(container, entries) {
  if (!entries.length) {
    const empty = document.createElement("p");
    empty.textContent = "No review updates have been recorded.";
    container.append(empty);
    return;
  }
  const list = document.createElement("ol");
  list.className = "card-request-events";
  entries.slice().reverse().forEach((entry) => {
    const item = document.createElement("li");
    const status = document.createElement("strong");
    status.textContent = entry.status === "rejected" ? "declined" : entry.status;
    const description = document.createElement("span");
    description.textContent = entry.description;
    const time = document.createElement("time");
    time.dateTime = entry.occurred_at;
    time.textContent = formatRequestDate(entry.occurred_at);
    item.append(status, description, time);
    list.append(item);
  });
  container.append(list);
}

async function loadCardRequestHistory() {
  requestHistory.replaceChildren();
  requestHistoryStatus.textContent = "Loading your requests from Supabase…";
  try {
    const requests = await window.CrestBankCustomerAuth.listCardRequests();
    if (!requests.length) {
      requestHistoryStatus.textContent = "No card requests found.";
      return;
    }

    requests.forEach((request) => {
      const card = document.createElement("article");
      card.className = "card-request-record";
      const heading = document.createElement("div");
      heading.className = "card-request-record-heading";
      const title = document.createElement("h3");
      title.textContent = request.card_type;
      const status = document.createElement("span");
      const requestStatus = ["pending", "reviewing", "approved", "rejected"].includes(request.status)
        ? request.status
        : "unknown";
      status.className = `card-request-status${requestStatus === "unknown" ? "" : ` is-${requestStatus}`}`;
      status.textContent = requestStatus === "rejected" ? "declined" : requestStatus;
      heading.append(title, status);

      const details = document.createElement("p");
      details.textContent = [
        `Requested limit: ${new Intl.NumberFormat("en-US", {
          style: "currency",
          currency: "USD",
          minimumFractionDigits: 2
        }).format(Number(request.credit_limit))}`,
        `Submitted: ${formatRequestDate(request.created_at)}`,
        `Updated: ${formatRequestDate(request.updated_at)}`
      ].join(" · ");

      const history = document.createElement("div");
      history.className = "card-request-record-history";
      appendRequestHistory(history, request.history || []);
      card.append(heading, details, history);
      requestHistory.append(card);
    });
    requestHistoryStatus.textContent = `${requests.length} card request${requests.length === 1 ? "" : "s"} loaded.`;
  } catch (error) {
    requestHistoryStatus.textContent =
      `Your card requests could not be loaded: ${error.message || "Supabase request failed."}`;
    requestHistoryStatus.classList.add("is-error");
  }
}

loadCardRequestHistory();
