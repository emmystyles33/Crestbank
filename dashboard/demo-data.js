(function () {
  const platformStorageKey = "crestbank-demo-platform-v2";
  const legacyStorageKey = "crestbank-demo-admin-state";
  const maryCustomerId = "customer-mary-king";
  const defaultChildAdmin = {
    id: "child-admin-demo",
    email: "child@crestbank.demo",
    role: "child_admin",
    customerId: maryCustomerId,
    isActive: true,
    passwordVerifier: null
  };

  function createId(prefix, existingIds = []) {
    let id;
    do {
      let value;
      if (window.crypto && typeof window.crypto.randomUUID === "function") {
        value = window.crypto.randomUUID();
      } else {
        value = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`;
      }
      id = `${prefix}-${value}`;
    } while (existingIds.includes(id));
    return id;
  }

  function clone(value) {
    return JSON.parse(JSON.stringify(value));
  }

  function localDateString(date = new Date()) {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, "0");
    const day = String(date.getDate()).padStart(2, "0");
    return `${year}-${month}-${day}`;
  }

  function defaultProfile() {
    return {
      name: "Mary King",
      email: "mary@example.com",
      phone: "",
      country: "United States",
      state: "",
      city: "",
      address: "",
      postalCode: "",
      picture: ""
    };
  }

  function defaultPlatform() {
    return {
      schemaVersion: 5,
      activeCustomerId: maryCustomerId,
      customers: [{
        id: maryCustomerId,
        profile: defaultProfile(),
        balance: 4500000,
        btcBalance: 0,
        isActive: true,
        support: { email: "crestbanksupport@gmail.com", phone: "" },
        notifications: [],
        notificationHistory: [],
        cardRequests: [],
        cardRequestHistory: [],
        balanceAdjustments: [],
        swapHistory: []
      }],
      childAdmin: { ...defaultChildAdmin },
      migration: null
    };
  }

  function parseJson(value, description) {
    try {
      return JSON.parse(value);
    } catch (error) {
      console.error(`Could not parse ${description}.`, error);
      throw new Error(`${description} is invalid. No stored data was changed.`);
    }
  }

  function normalizeCustomer(customer, legacySupport) {
    const profile = { ...defaultProfile(), ...(customer.profile || {}) };
    const notifications = Array.isArray(customer.notifications)
      ? customer.notifications.map((notification) => ({
          ...notification,
          id: notification.id || createId("notification"),
          customerId: customer.id
        }))
      : [];
    const cardRequests = Array.isArray(customer.cardRequests)
      ? customer.cardRequests.map((request) => ({
          ...request,
          id: request.id || createId("card-request"),
          customerId: customer.id,
          customerEmail: request.customerEmail || profile.email,
          status: request.status || "pending",
          history: Array.isArray(request.history) ? request.history : [{
            status: request.status || "pending",
            changedAt: request.createdAt || new Date().toISOString(),
            description: "Request imported into the demo data layer."
          }]
        }))
      : [];

    return {
      ...customer,
      id: customer.id,
      profile,
      balance: Number.isFinite(Number(customer.balance)) ? Number(customer.balance) : 0,
      btcBalance: Number.isFinite(Number(customer.btcBalance)) && Number(customer.btcBalance) >= 0
        ? Number(customer.btcBalance)
        : 0,
      isActive: customer.isActive !== false,
      support: {
        email: "",
        phone: "",
        ...legacySupport,
        ...(customer.support || {})
      },
      notifications,
      notificationHistory: Array.isArray(customer.notificationHistory)
        ? customer.notificationHistory
        : notifications.map((notification) => ({
            id: createId("notification-history"),
            notificationId: notification.id,
            customerId: customer.id,
            action: "created",
            title: notification.title,
            message: notification.message,
            changedAt: notification.createdAt || new Date().toISOString()
          })),
      cardRequests,
      cardRequestHistory: Array.isArray(customer.cardRequestHistory)
        ? customer.cardRequestHistory
        : cardRequests.flatMap((request) => request.history.map((entry) => ({
            id: createId("card-request-history"),
            requestId: request.id,
            customerId: customer.id,
            status: entry.status,
            description: entry.description || "Request imported into the demo data layer.",
            changedAt: entry.changedAt
          }))),
      balanceAdjustments: Array.isArray(customer.balanceAdjustments)
        ? customer.balanceAdjustments
        : [],
      swapHistory: Array.isArray(customer.swapHistory) ? customer.swapHistory : []
    };
  }

  function normalizePlatform(platform) {
    if (!platform || typeof platform !== "object" || Array.isArray(platform)) {
      throw new Error("Saved customer data has an invalid format. No stored data was changed.");
    }
    if (!Array.isArray(platform.customers) || !platform.customers.length) {
      throw new Error("Saved customer data has no customer records. No stored data was changed.");
    }

    const legacySupport = {
      email: "crestbanksupport@gmail.com",
      phone: "",
      ...(platform.support || {})
    };
    const customers = platform.customers.map((customer) => normalizeCustomer(customer, legacySupport));
    const customerIds = customers.map((customer) => customer.id);
    if (customerIds.some((id) => typeof id !== "string" || !id.trim())
      || new Set(customerIds).size !== customerIds.length) {
      throw new Error("Saved customer IDs are invalid or duplicated. No stored data was changed.");
    }

    const activeCustomerId = customerIds.includes(platform.activeCustomerId)
      ? platform.activeCustomerId
      : customers[0].id;
    const childAdmin = platform.childAdmin === undefined
      ? { ...defaultChildAdmin }
      : platform.childAdmin;
    if (childAdmin !== null) {
      if (typeof childAdmin !== "object"
        || childAdmin.id !== defaultChildAdmin.id
        || childAdmin.role !== "child_admin"
        || typeof childAdmin.email !== "string"
        || !childAdmin.email.trim()
        || typeof childAdmin.isActive !== "boolean") {
        throw new Error("Saved child administrator settings are invalid. No stored data was changed.");
      }
      const assignedCustomer = customers.find((customer) => customer.id === childAdmin.customerId);
      if (!assignedCustomer || !assignedCustomer.isActive) {
        throw new Error("The child administrator must be assigned to an active customer. No stored data was changed.");
      }
    }

    return {
      ...platform,
      schemaVersion: 5,
      activeCustomerId,
      customers,
      childAdmin,
      balanceAdjustmentHistory: Array.isArray(platform.balanceAdjustmentHistory)
        ? platform.balanceAdjustmentHistory
        : customers.flatMap((customer) => customer.balanceAdjustments),
      support: undefined,
      migration: platform.migration || null
    };
  }

  function migrateLegacyData(rawLegacyData) {
    const legacy = parseJson(rawLegacyData, "Saved preview data");
    if (!legacy || typeof legacy !== "object" || Array.isArray(legacy)) {
      throw new Error("Saved preview data has an invalid format. No stored data was changed.");
    }

    const initial = defaultPlatform();
    const customer = initial.customers[0];
    customer.support = {
      email: "crestbanksupport@gmail.com",
      phone: "",
      ...(legacy.support || {})
    };
    customer.profile = { ...customer.profile, ...(legacy.profile || {}) };
    customer.balance = Number.isFinite(Number(legacy.balance))
      ? Number(legacy.balance)
      : customer.balance;
    customer.notifications = Array.isArray(legacy.notifications)
      ? legacy.notifications.map((notification) => ({
          ...notification,
          id: notification.id || createId("notification"),
          customerId: customer.id
        }))
      : [];
    customer.notificationHistory = customer.notifications.map((notification) => ({
      id: createId("notification-history"),
      notificationId: notification.id,
      customerId: customer.id,
      action: "created",
      title: notification.title,
      message: notification.message,
      changedAt: notification.createdAt || new Date().toISOString()
    }));
    customer.cardRequests = Array.isArray(legacy.cardRequests)
      ? legacy.cardRequests.map((request) => ({
          ...request,
          id: request.id || createId("card-request"),
          customerId: customer.id,
          customerEmail: request.customerEmail || customer.profile.email,
          status: request.status || "pending",
          history: [{
            status: request.status || "pending",
            changedAt: request.createdAt || new Date().toISOString(),
            description: "Request imported during migration."
          }]
        }))
      : [];
    customer.cardRequestHistory = customer.cardRequests.flatMap((request) => request.history.map((entry) => ({
      id: createId("card-request-history"),
      requestId: request.id,
      customerId: customer.id,
      status: entry.status,
      description: entry.description,
      changedAt: entry.changedAt
    })));
    initial.migration = {
      sourceKey: legacyStorageKey,
      legacySnapshot: rawLegacyData,
      migratedAt: new Date().toISOString()
    };
    return initial;
  }

  function readPlatform() {
    let current;
    let legacy;
    try {
      current = localStorage.getItem(platformStorageKey);
      if (current === null) legacy = localStorage.getItem(legacyStorageKey);
    } catch (error) {
      console.error("Could not read CrestBank demo storage.", error);
      throw new Error("Browser storage is unavailable. Enable local storage to use this preview.");
    }

    if (current !== null) {
      const savedPlatform = parseJson(current, "Saved customer data");
      const normalized = normalizePlatform(savedPlatform);
      const needsSupportMigration = Object.prototype.hasOwnProperty.call(savedPlatform, "support")
        || savedPlatform.schemaVersion < 5
        || savedPlatform.customers.some((customer) => !customer.support);
      if (needsSupportMigration) writePlatform(normalized);
      return normalized;
    }

    const initial = legacy === null
      ? defaultPlatform()
      : migrateLegacyData(legacy);
    writePlatform(initial);
    return initial;
  }

  function writePlatform(platform) {
    const normalized = normalizePlatform(platform);
    try {
      localStorage.setItem(platformStorageKey, JSON.stringify(normalized));
    } catch (error) {
      console.error("Could not save CrestBank demo data.", error);
      throw new Error("Changes could not be saved in this browser. Check available storage and try again.");
    }
  }

  function getAccessContext() {
    const config = window.CrestBankAdminConfig;
    if (!config) {
      const platform = readPlatform();
      return { role: "customer", customerId: platform.activeCustomerId };
    }

    const auth = window.CrestBankAdminAuth;
    if (!auth) throw new Error("The demo administrator session could not be validated.");
    const session = auth.getSession();
    if (!session) throw new Error("A server-verified administrator session is required.");
    return { role: session.role, customerId: session.customerId || null };
  }

  function requireMotherAdmin() {
    const context = getAccessContext();
    if (context.role !== "mother_admin") {
      throw new Error("This operation is available to the mother admin only.");
    }
    return context;
  }

  function requireCustomerAccess(customerId, allowPublicCurrentCustomer = false) {
    const context = getAccessContext();
    if (context.role === "mother_admin") return context;
    if (context.role === "child_admin" && customerId === context.customerId) return context;
    if (allowPublicCurrentCustomer
      && context.role === "customer"
      && customerId === context.customerId) return context;
    throw new Error("You are not authorized to access this customer account.");
  }

  function getPlatform() {
    requireMotherAdmin();
    return clone(readPlatform());
  }

  function getCustomers() {
    requireMotherAdmin();
    return clone(readPlatform().customers);
  }

  function getCurrentCustomerId() {
    const context = getAccessContext();
    return context.role === "child_admin" ? context.customerId : readPlatform().activeCustomerId;
  }

  function setCurrentCustomerId(customerId) {
    requireMotherAdmin();
    const platform = readPlatform();
    if (!platform.customers.some((customer) => customer.id === customerId)) {
      throw new Error("The requested customer does not exist.");
    }
    platform.activeCustomerId = customerId;
    writePlatform(platform);
  }

  function getCustomer(customerId = getCurrentCustomerId()) {
    requireCustomerAccess(customerId, true);
    const customer = readPlatform().customers.find((record) => record.id === customerId);
    if (!customer) throw new Error("The requested customer does not exist.");
    return clone(customer);
  }

  function updateCustomer(customerId, changes) {
    const context = requireCustomerAccess(customerId);
    const allowedKeys = context.role === "mother_admin" ? ["profile", "isActive"] : ["profile"];
    if (!changes || typeof changes !== "object"
      || Object.keys(changes).some((key) => !allowedKeys.includes(key))) {
      throw new Error("Only authorized customer profile or status fields may be updated.");
    }
    const platform = readPlatform();
    const index = platform.customers.findIndex((customer) => customer.id === customerId);
    if (index < 0) throw new Error("The requested customer does not exist.");
    if (Object.prototype.hasOwnProperty.call(changes, "balance")
      && Number(changes.balance) !== platform.customers[index].balance) {
      throw new Error("Use a balance adjustment so every balance change is recorded in history.");
    }
    if (changes.isActive === false && platform.childAdmin
      && platform.childAdmin.customerId === customerId) {
      throw new Error("Assign the child admin to another active customer before deactivating this account.");
    }
    platform.customers[index] = {
      ...platform.customers[index],
      ...changes,
      id: customerId,
      balance: platform.customers[index].balance,
      profile: changes.profile
        ? { ...platform.customers[index].profile, ...changes.profile }
        : platform.customers[index].profile
    };
    writePlatform(platform);
    return getCustomer(customerId);
  }

  function createCustomer(profile = {}, balance = 0) {
    requireMotherAdmin();
    const platform = readPlatform();
    const initialBalance = Number(balance);
    if (!Number.isFinite(initialBalance) || initialBalance < 0) {
      throw new Error("A new demo customer must have a valid non-negative balance.");
    }
    const customer = normalizeCustomer({
      id: createId("customer", platform.customers.map((record) => record.id)),
      profile: { ...defaultProfile(), ...profile },
      balance: initialBalance,
      isActive: true,
      notifications: [],
      notificationHistory: [],
      cardRequests: [],
      cardRequestHistory: [],
      balanceAdjustments: [],
      swapHistory: []
    });
    customer.support = { email: "", phone: "" };
    platform.customers.push(customer);
    writePlatform(platform);
    return clone(customer);
  }

  function addBalance(customerId, amount) {
    requireCustomerAccess(customerId);
    return applyBalanceAdjustment(customerId, "add", amount, "Legacy balance addition").balance;
  }

  function applyBalanceAdjustment(customerId, direction, amount, description, adjustmentDate = null) {
    requireCustomerAccess(customerId);
    const value = Number(amount);
    const note = typeof description === "string" ? description.trim() : "";
    if (!Number.isFinite(value) || value <= 0 || !note) {
      throw new Error("Enter a valid positive amount and an adjustment description.");
    }
    if (direction !== "add" && direction !== "subtract") {
      throw new Error("Choose whether to add or subtract the demo balance.");
    }
    const date = adjustmentDate == null ? localDateString() : adjustmentDate;
    if (typeof date !== "string") throw new Error("Enter a valid adjustment date.");
    const dateParts = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
    if (!dateParts) throw new Error("Enter a valid adjustment date.");
    const dateValue = new Date(Date.UTC(Number(dateParts[1]), Number(dateParts[2]) - 1, Number(dateParts[3])));
    if (dateValue.toISOString().slice(0, 10) !== date) {
      throw new Error("Enter a valid adjustment date.");
    }

    const platform = readPlatform();
    const customer = platform.customers.find((record) => record.id === customerId);
    if (!customer) throw new Error("The requested customer does not exist.");
    const roundedValue = Math.round(value * 100) / 100;
    if (roundedValue <= 0) {
      throw new Error("Enter an amount of at least one cent.");
    }
    const signedAmount = direction === "add" ? roundedValue : -roundedValue;
    const balance = Math.round((customer.balance + signedAmount) * 100) / 100;
    if (!Number.isFinite(balance) || balance < 0 || balance > 1000000000000) {
      throw new Error(balance < 0
        ? "This deduction would make the demo balance negative."
        : "The resulting demo balance exceeds the supported limit.");
    }

    const adjustment = {
      id: createId("balance-adjustment", platform.balanceAdjustmentHistory.map((entry) => entry.id)),
      customerId,
      amount: signedAmount,
      date,
      timestamp: new Date().toISOString(),
      description: note
    };
    customer.balance = balance;
    customer.balanceAdjustments.push(adjustment);
    platform.balanceAdjustmentHistory.push(adjustment);
    writePlatform(platform);
    return { balance, adjustment: clone(adjustment) };
  }

  function getBalanceAdjustments(customerId) {
    return clone(getCustomer(customerId).balanceAdjustments.slice().reverse());
  }

  function applyDemoSwap(customerId, direction, amount, usdPerBtc, networkFeeBtc, serviceFeeBtc) {
    requireCustomerAccess(customerId, true);
    if (direction !== "USD_TO_BTC" && direction !== "BTC_TO_USD") {
      throw new Error("Choose a supported currency pair.");
    }

    const exchangeRate = Number(usdPerBtc);
    const networkFeeSats = Math.round(Number(networkFeeBtc) * 100000000);
    const serviceFeeSats = Math.round(Number(serviceFeeBtc) * 100000000);
    const decimalPlaces = direction === "USD_TO_BTC" ? 2 : 8;
    const amountText = String(amount).trim();
    const amountPattern = new RegExp(`^\\d+(?:\\.\\d{1,${decimalPlaces}})?$`);
    if (!amountPattern.test(amountText)
      || !Number.isFinite(exchangeRate) || exchangeRate <= 0
      || !Number.isSafeInteger(networkFeeSats) || networkFeeSats < 0
      || !Number.isSafeInteger(serviceFeeSats) || serviceFeeSats < 0) {
      throw new Error("The swap amount, quote, or fee is invalid.");
    }
    const [wholeAmount, fractionalAmount = ""] = amountText.split(".");
    const amountScale = 10 ** decimalPlaces;
    const scaledAmount = Number(wholeAmount) * amountScale
      + Number(fractionalAmount.padEnd(decimalPlaces, "0"));
    if (!Number.isSafeInteger(scaledAmount) || scaledAmount <= 0) {
      throw new Error("The swap amount exceeds the supported precision or limit.");
    }

    const platform = readPlatform();
    const customer = platform.customers.find((record) => record.id === customerId);
    if (!customer || !customer.isActive) throw new Error("The requested customer account is unavailable.");

    const currentBtcSats = Math.round(customer.btcBalance * 100000000);
    const feesSats = networkFeeSats + serviceFeeSats;
    let usdBalanceCents = Math.round(customer.balance * 100);
    let resultingBtcSats = currentBtcSats;
    let receivedAmount;
    let swappedAmount;
    let fromCurrency;
    let toCurrency;

    if (direction === "USD_TO_BTC") {
      const inputCents = scaledAmount;
      if (inputCents < 1000) {
        throw new Error("Enter at least $10.00 USD, using cents.");
      }
      if (inputCents > usdBalanceCents) throw new Error("There is not enough USD available in this demo wallet.");
      const receivedSats = Math.floor((inputCents / 100) / exchangeRate * 100000000) - feesSats;
      if (receivedSats <= 0) throw new Error("The amount is too small to cover the displayed BTC fees.");
      resultingBtcSats += receivedSats;
      usdBalanceCents -= inputCents;
      receivedAmount = receivedSats / 100000000;
      swappedAmount = inputCents / 100;
      fromCurrency = "USD";
      toCurrency = "BTC";
    } else {
      const inputSats = scaledAmount;
      if (inputSats / 100000000 * exchangeRate < 10) {
        throw new Error("The minimum swap is $10.00 USD or the equivalent in BTC.");
      }
      if (inputSats > currentBtcSats) throw new Error("There is not enough BTC available in this demo wallet.");
      const receivedSats = inputSats - feesSats;
      const receivedCents = Math.round((receivedSats / 100000000) * exchangeRate * 100);
      if (receivedSats <= 0 || receivedCents <= 0) {
        throw new Error("The amount is too small to cover the displayed BTC fees.");
      }
      resultingBtcSats -= inputSats;
      usdBalanceCents += receivedCents;
      receivedAmount = receivedCents / 100;
      swappedAmount = inputSats / 100000000;
      fromCurrency = "BTC";
      toCurrency = "USD";
    }

    if (!Number.isSafeInteger(usdBalanceCents) || usdBalanceCents < 0
      || usdBalanceCents > 100000000000000
      || !Number.isSafeInteger(resultingBtcSats) || resultingBtcSats < 0
      || resultingBtcSats > 2100000000000000) {
      throw new Error("The resulting demo wallet balance exceeds the supported limit.");
    }

    const swap = {
      id: createId("swap", customer.swapHistory.map((entry) => entry.id)),
      customerId,
      fromCurrency,
      toCurrency,
      amount: swappedAmount,
      amountReceived: receivedAmount,
      exchangeRateUsdPerBtc: exchangeRate,
      networkFeeBtc: networkFeeSats / 100000000,
      serviceFeeBtc: serviceFeeSats / 100000000,
      createdAt: new Date().toISOString()
    };
    customer.balance = usdBalanceCents / 100;
    customer.btcBalance = resultingBtcSats / 100000000;
    customer.swapHistory.push(swap);
    writePlatform(platform);
    return {
      customer: clone(customer),
      swap: clone(swap)
    };
  }

  function getSwapHistory(customerId = getCurrentCustomerId()) {
    return clone(getCustomer(customerId).swapHistory.slice().reverse());
  }

  function deleteCustomer(customerId) {
    requireMotherAdmin();
    const platform = readPlatform();
    if (platform.customers.length <= 1) {
      throw new Error("At least one demo customer account must remain.");
    }
    if (platform.childAdmin && platform.childAdmin.customerId === customerId) {
      throw new Error("Assign the child admin to another active customer before deleting this account.");
    }
    const index = platform.customers.findIndex((customer) => customer.id === customerId);
    if (index < 0) throw new Error("The requested customer does not exist.");
    platform.customers.splice(index, 1);
    platform.balanceAdjustmentHistory = platform.balanceAdjustmentHistory
      .filter((entry) => entry.customerId !== customerId);
    if (platform.activeCustomerId === customerId) {
      platform.activeCustomerId = platform.customers[0].id;
    }
    writePlatform(platform);
  }

  function addNotification(customerId, notification) {
    requireCustomerAccess(customerId);
    const customer = getCustomer(customerId);
    const createdAt = notification.createdAt || new Date().toISOString();
    const entry = {
      ...notification,
      id: createId("notification"),
      customerId,
      createdAt,
      history: [{ action: "created", changedAt: createdAt, title: notification.title, message: notification.message }]
    };
    const platform = readPlatform();
    const record = platform.customers.find((item) => item.id === customerId);
    record.notifications.push(entry);
    record.notificationHistory.push({
      id: createId("notification-history"),
      notificationId: entry.id,
      customerId,
      action: "created",
      title: entry.title,
      message: entry.message,
      changedAt: createdAt
    });
    writePlatform(platform);
    return clone(entry);
  }

  function updateNotification(customerId, notificationId, changes) {
    requireCustomerAccess(customerId);
    const platform = readPlatform();
    const customer = platform.customers.find((record) => record.id === customerId);
    if (!customer) throw new Error("The requested customer does not exist.");
    const notification = customer.notifications.find((entry) => entry.id === notificationId);
    if (!notification) throw new Error("The requested notification does not exist.");
    const title = typeof changes.title === "string" ? changes.title.trim() : notification.title;
    const message = typeof changes.message === "string" ? changes.message.trim() : notification.message;
    if (!title || !message) throw new Error("A notification title and message are required.");
    notification.title = title;
    notification.message = message;
    notification.history = [...(notification.history || []), {
      action: "edited",
      changedAt: new Date().toISOString(),
      title,
      message
    }];
    customer.notificationHistory.push({
      id: createId("notification-history"),
      notificationId,
      customerId,
      action: "edited",
      title,
      message,
      changedAt: notification.history[notification.history.length - 1].changedAt
    });
    writePlatform(platform);
    return clone(notification);
  }

  function deleteNotification(customerId, notificationId) {
    requireCustomerAccess(customerId);
    const platform = readPlatform();
    const customer = platform.customers.find((record) => record.id === customerId);
    if (!customer) throw new Error("The requested customer does not exist.");
    const index = customer.notifications.findIndex((entry) => entry.id === notificationId);
    if (index < 0) throw new Error("The requested notification does not exist.");
    const [notification] = customer.notifications.splice(index, 1);
    customer.notificationHistory.push({
      id: createId("notification-history"),
      notificationId,
      customerId,
      action: "deleted",
      title: notification.title,
      message: notification.message,
      changedAt: new Date().toISOString()
    });
    writePlatform(platform);
  }

  function addCardRequest(customerId, request) {
    requireCustomerAccess(customerId, true);
    const customer = getCustomer(customerId);
    const createdAt = request.createdAt || new Date().toISOString();
    const entry = {
      ...request,
      id: createId("card-request"),
      customerId,
      status: "pending",
      createdAt,
      history: [{
        status: "pending",
        changedAt: createdAt,
        description: "Card request submitted."
      }]
    };
    const platform = readPlatform();
    const record = platform.customers.find((item) => item.id === customerId);
    record.cardRequests.push(entry);
    record.cardRequestHistory.push({
      id: createId("card-request-history"),
      requestId: entry.id,
      customerId,
      status: "pending",
      description: "Card request submitted.",
      changedAt: createdAt
    });
    writePlatform(platform);
    return clone(entry);
  }

  function updateCardRequest(customerId, requestId, changes) {
    requireCustomerAccess(customerId);
    const customer = getCustomer(customerId);
    const requestIndex = customer.cardRequests.findIndex((request) => request.id === requestId);
    if (requestIndex < 0) throw new Error("The requested card application does not exist.");
    const cardRequests = customer.cardRequests.slice();
    const previous = cardRequests[requestIndex];
    const status = typeof changes.status === "string" ? changes.status.trim() : previous.status;
    const description = typeof changes.description === "string" ? changes.description.trim() : "";
    if (!["pending", "approved", "rejected", "reviewing"].includes(status)) {
      throw new Error("Choose a valid card request status.");
    }
    if (!description) throw new Error("Enter a description for the card request update.");
    const changedAt = new Date().toISOString();
    cardRequests[requestIndex] = {
      ...previous,
      status,
      customerId,
      history: [...(previous.history || []), { status, changedAt, description }]
    };
    const platform = readPlatform();
    const record = platform.customers.find((item) => item.id === customerId);
    record.cardRequests = cardRequests;
    record.cardRequestHistory.push({
      id: createId("card-request-history"),
      requestId,
      customerId,
      status,
      description,
      changedAt
    });
    writePlatform(platform);
    return clone(cardRequests[requestIndex]);
  }

  function getCardRequests() {
    const context = getAccessContext();
    if (context.role !== "mother_admin" && context.role !== "child_admin") {
      throw new Error("Administrator access is required to view managed card requests.");
    }
    const platform = readPlatform();
    const customers = context.role === "mother_admin"
      ? platform.customers
      : platform.customers.filter((customer) => customer.id === context.customerId);
    return clone(customers.flatMap((customer) => customer.cardRequests.map((request) => ({
      customer: {
        id: customer.id,
        profile: { name: customer.profile.name, email: customer.profile.email }
      },
      request
    }))).reverse());
  }

  function getChildAdminForAuth() {
    return clone(readPlatform().childAdmin);
  }

  function getChildAdmin() {
    requireMotherAdmin();
    return getChildAdminForAuth();
  }

  function saveChildAdmin(changes) {
    requireMotherAdmin();
    const platform = readPlatform();
    if (!platform.childAdmin) throw new Error("Create the single child administrator first.");
    const customerId = Object.prototype.hasOwnProperty.call(changes, "customerId")
      ? changes.customerId
      : platform.childAdmin.customerId;
    const customer = platform.customers.find((record) => record.id === customerId);
    if (!customer || !customer.isActive) {
      throw new Error("The child administrator must be assigned to an existing active customer.");
    }
    const email = Object.prototype.hasOwnProperty.call(changes, "email")
      ? String(changes.email).trim().toLowerCase()
      : platform.childAdmin.email;
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      throw new Error("Enter a valid child administrator email address.");
    }
    platform.childAdmin = {
      ...platform.childAdmin,
      email,
      customerId,
      isActive: Object.prototype.hasOwnProperty.call(changes, "isActive")
        ? Boolean(changes.isActive)
        : platform.childAdmin.isActive,
      passwordVerifier: Object.prototype.hasOwnProperty.call(changes, "passwordVerifier")
        ? clone(changes.passwordVerifier)
        : platform.childAdmin.passwordVerifier
    };
    writePlatform(platform);
    return getChildAdmin();
  }

  function createChildAdmin(details) {
    requireMotherAdmin();
    const platform = readPlatform();
    if (platform.childAdmin) throw new Error("Only one child administrator can exist.");
    const customer = platform.customers.find((record) => record.id === details.customerId);
    if (!customer || !customer.isActive) {
      throw new Error("Assign the child administrator to an existing active customer.");
    }
    const email = String(details.email || "").trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      throw new Error("Enter a valid child administrator email address.");
    }
    platform.childAdmin = {
      ...defaultChildAdmin,
      email,
      customerId: details.customerId,
      isActive: true,
      passwordVerifier: details.passwordVerifier ? clone(details.passwordVerifier) : null
    };
    writePlatform(platform);
    return getChildAdmin();
  }

  function getSupport(customerId = getCurrentCustomerId()) {
    requireCustomerAccess(customerId, true);
    const customer = readPlatform().customers.find((record) => record.id === customerId);
    if (!customer) throw new Error("The requested customer does not exist.");
    return clone(customer.support);
  }

  function updateSupport(customerId, support) {
    requireCustomerAccess(customerId);
    const platform = readPlatform();
    const customer = platform.customers.find((record) => record.id === customerId);
    if (!customer) throw new Error("The requested customer does not exist.");
    customer.support = {
      ...customer.support,
      email: String(support.email || "").trim(),
      phone: String(support.phone || "").trim()
    };
    writePlatform(platform);
    return clone(customer.support);
  }

  window.CrestBankDemoStore = {
    getPlatform,
    getCustomers,
    getCurrentCustomerId,
    setCurrentCustomerId,
    getCustomer,
    updateCustomer,
    createCustomer,
    addBalance,
    applyBalanceAdjustment,
    getBalanceAdjustments,
    applyDemoSwap,
    getSwapHistory,
    deleteCustomer,
    addNotification,
    updateNotification,
    deleteNotification,
    addCardRequest,
    updateCardRequest,
    getCardRequests,
    getChildAdmin,
    getChildAdminForAuth,
    saveChildAdmin,
    createChildAdmin,
    getSupport,
    updateSupport
  };
})();
