const desktopState = {
  view: "apartments",
  query: "",
  loaded: false,
  collapsedSections: {},
  recentWindows: [],
  selectMode: false,
  selectedIds: new Set(),
};

const viewMeta = {
  apartments: {
    title: "Apartments",
    kicker: "Residence registry",
    key: "apts",
    action: "getApartments",
    newType: "apartment",
    empty: "No apartments found.",
  },
  assets: {
    title: "Assets",
    kicker: "Equipment register",
    key: "assets",
    action: "getAssets",
    newType: "asset",
    empty: "No assets found.",
  },
  tickets: {
    title: "Tickets",
    kicker: "Maintenance desk",
    key: "tickets",
    action: "getMaintenance",
    newType: "maintenance",
    empty: "No tickets found.",
  },
  inventory: {
    title: "Inventory",
    kicker: "Stock, tools & valuation — managers only",
    key: "inventory", // not a real cache key — renderDesktop() special-cases this view
    empty: "",
  },
  vendors: {
    title: "Vendors",
    kicker: "Supplier directory",
    key: "vendors",
    action: "getVendors",
    newType: "vendor",
    empty: "No vendors found.",
  },
  accounts: {
    title: "Accounts",
    kicker: "Payment ledger",
    key: "payments",
    action: "getPayments",
    newType: "payment",
    empty: "No payments found.",
  },
  staff: {
    title: "Staff",
    kicker: "Team directory",
    key: "staff",
    action: "getStaff",
    newType: "staff",
    empty: "No staff records found.",
  },
  archived: {
    title: "Archived",
    kicker: "Retired assets, staff, vendors & inventory",
    key: "archived", // not a real cache key — renderDesktop() special-cases this view, see renderArchivedShortcuts()
    empty: "Nothing archived yet.",
  },
  servicecharge: {
    title: "Service Charge",
    kicker: "Contributions, expenses & balances — managers only",
    key: "servicecharge", // not a real cache key — renderDesktop() special-cases this view
    empty: "",
  },
  pettycash: {
    title: "Petty Cash",
    kicker: "Inflow, outflow & running balance — managers only",
    key: "pettycash", // not a real cache key — renderDesktop() special-cases this view
    empty: "",
  },
  energy: {
    title: "Energy",
    kicker: "Diesel, EKEDC & remittances — managers only",
    key: "energy", // not a real cache key — renderDesktop() special-cases this view
    empty: "",
  },
  reports: {
    title: "Reports",
    kicker: "Desktop shortcuts",
    key: "reports",
    empty: "Choose a report action.",
  },
  settings: {
    title: "Settings",
    kicker: "Configuration",
    key: "settings",
    empty: "",
  },
  help: {
    title: "Help & Support",
    kicker: "Getting the most out of Facility Pro",
    key: "help",
    empty: "",
  },
};

// Login.js owns the boot sequence — it calls initDesktop() once a valid
// session exists (stored session on load, or right after a successful
// login), instead of this file self-triggering on DOMContentLoaded.

async function initDesktop() {
  registerServiceWorkerIfSupported();
  installDesktopCompatibilityShims();
  wireDesktopEvents();

  // Paint instantly from the last successful load before touching the
  // network, so the desktop shell never sits blank/blocked on boot.
  const hadCache = hydrateCacheFromLocalBackup();
  if (hadCache) {
    desktopState.loaded = true;
    applySettingsToUIHeaders();
    renderDesktop();
    // The loader defaults to visible in CSS; hide it now that real
    // (cached) content is on screen, instead of leaving it up for the
    // full duration of the background refetch below.
    setGlobalLoading(false);
  }

  // [BUG FIX] Sequential, not Promise.all — firing getSettings and
  // getAllData simultaneously risked exactly the queued-request 404
  // documented on callApiSequential in Core.js, right at app startup.
  // [FEATURE] One-time: the stock and equipment already on record were
  // all paid from Petty Cash, and the Petty Cash balance no longer
  // estimates them from stock value — so the first launch after that
  // change turns them into real ledger entries. The work happens in
  // local-api.js (backup first, all-or-nothing, and it never runs a
  // second time). Done BEFORE the data below loads so nothing is drawn
  // from a ledger that is about to change.
  let stockImport = null;
  let stockImportError = null;
  if (window.localApi) {
    const importResult = await callApi("importStockToPettyCash", {});
    if (importResult && importResult.status === "success" && importResult.alreadyDone === false) {
      stockImport = importResult;
      clearAllLedgerCaches();
    } else if (importResult && importResult.status === "error") {
      stockImportError = importResult.message;
    }
  }

  await loadDesktopSettings();
  await loadDesktopData(hadCache);
  renderDesktop();

  if (stockImport && stockImport.tools + stockImport.receipts > 0) {
    showToast(
      `Existing stock imported into Petty Cash: ${stockImport.tools} tool(s) and ${stockImport.receipts} stock receipt(s), ₦${formatMoney(stockImport.total)} in total. A backup of your data was saved first.` +
        (stockImport.mixedIssues > 0
          ? ` ${stockImport.mixedIssues} past issue(s) drew on both older untracked stock and receipts, so each was treated as coming from whichever supplied more.`
          : ""),
      "success",
    );
  }
  if (stockImportError) {
    showToast("Couldn't import existing stock into Petty Cash — nothing was changed. " + stockImportError, "error");
  }

  // [FEATURE] The automatic exit-sync to the mobile relay (see
  // mobile-sync.js/main.js's before-quit handler) fails completely
  // silently otherwise — the app just quits either way. This is what
  // actually surfaces that failure, the next time the app opens after
  // it happened, rather than mobile just quietly going stale with no
  // visible trace of why.
  if (window.localApi && appSettings.lastSyncError) {
    showToast("Last sync to mobile failed: " + appSettings.lastSyncError + " — try \"Sync Now\" in Settings.", "warning");
  }
}

function installDesktopCompatibilityShims() {
  window.bootstrapDataRegistriesPipeline = async () => {
    await loadDesktopData();
    renderDesktop();
  };

  window.refreshData = async () => {
    await loadAndRender();
  };

  // generateNextRecordId, populateUnitDropdown, and syncSettingsInputsToUIFields
  // are shared with the mobile shell via Core.js — no override needed here.
  // applySettingsToUIHeaders and commitApplicationSettingsData are overridden
  // below because they touch desktop-only DOM (#desktop-brand/#desktop-logo)
  // and desktop's post-save behavior (no page navigation) respectively.

  window.applySettingsToUIHeaders = () => {
    const brand = document.getElementById("desktop-brand");
    if (brand) brand.textContent = appSettings.estateName || "Facility Pro";
    const logo = document.getElementById("desktop-logo");
    const logoUrl = getDirectImageUrl(appSettings.logoUrl);
    if (logo && logoUrl) {
      logo.src = logoUrl;
      logo.style.display = "block";
    }
  };

  window.commitApplicationSettingsData = async () => {
    const savedToCloud = await saveApplicationSettingsFromForm();
    showToast(
      savedToCloud ? "Settings saved" : "Saved locally. Cloud sync offline.",
      savedToCloud ? "success" : "warning",
    );
  };
}

function wireDesktopEvents() {
  document.querySelectorAll("[data-view]").forEach((button) => {
    button.addEventListener("click", () => setDesktopView(button.dataset.view));
  });

  // Single delegated handler for everything rendered inside dynamic markup
  // (record cards, popout/print/toggle buttons, section headers, bulk
  // action bar) — see handleDesktopActionClick for why this replaces
  // per-render addEventListener/onclick wiring.
  document.addEventListener("click", handleDesktopActionClick);
  document.addEventListener("keydown", handleDesktopActionKeydown);

  const debouncedSearch = debounce((value) => {
    desktopState.query = value.trim().toLowerCase();
    renderDesktop();
  }, 200);
  document.getElementById("global-search").addEventListener("input", (event) => {
    debouncedSearch(event.target.value);
  });

  document.getElementById("refresh-now").addEventListener("click", loadAndRender);
  document.getElementById("sync-now").addEventListener("click", async () => {
    await processSyncQueue();
    await loadAndRender();
    // [FEATURE] Also pushes the latest data to the mobile relay when
    // running locally — see mobile-sync.js (main process) and
    // Code.gs's uploadMobileSnapshot. Not shown as a separate button;
    // "Sync Now" already reads to the user as "make sure everything
    // is up to date", which this is now also part of.
    if (window.localApi) {
      const result = await window.localApi.syncMobileSnapshot();
      if (result && result.status === "success") {
        showToast("Synced. Mobile view updated too.", "success");
      } else {
        showToast("Synced locally, but couldn't reach the mobile relay: " + ((result && result.message) || "unknown error"), "warning");
      }
      // The sync attempt just wrote lastSyncAt/lastSyncError directly
      // to disk (see mobile-sync.js's recordSyncOutcome), but the
      // renderer's own appSettings is a separate cached copy that
      // won't reflect that on its own — re-fetch it so the Settings
      // screen's status card (if currently open) shows the result of
      // what just happened, not stale information from before this click.
      const freshSettings = await callApi("getSettings", {});
      if (freshSettings && typeof freshSettings === "object") {
        appSettings = { ...appSettings, ...freshSettings };
        if (desktopState.view === "settings") renderSettingsShortcuts();
      }
    }
  });
  document.getElementById("new-record").addEventListener("click", openNewRecord);

  document.addEventListener("keydown", (event) => {
    const mod = event.metaKey || event.ctrlKey;
    if (!mod) return;
    if (event.key.toLowerCase() === "k") {
      event.preventDefault();
      document.getElementById("global-search")?.focus();
    } else if (event.key.toLowerCase() === "n") {
      const overlay = document.getElementById("modalOverlay");
      if (overlay && overlay.style.display === "flex") return; // don't hijack while a form is open
      event.preventDefault();
      openNewRecord();
    }
  });
}

// ─────────────────────────────────────────────
// § DELEGATED CLICK/KEYDOWN HANDLING
// Record-card markup (renderRecordCard, renderPaymentCard,
// renderSectionBlock, renderBulkActionBar, renderRecentWindowsList) uses
// data-action attributes instead of inline onclick="..." strings, and the
// cards themselves are opened here too instead of re-attaching a fresh
// addEventListener to every card on every render. Because closest()
// always matches the innermost data-action element first, a click on a
// nested button (popout/print/toggle) never also opens the card — no
// event.stopPropagation() needed anywhere in the markup.
// ─────────────────────────────────────────────
function handleDesktopActionClick(event) {
  const actionEl = event.target.closest("[data-action]");
  if (actionEl) {
    dispatchDesktopAction(actionEl);
    return;
  }

  const card = event.target.closest(".record-card[data-index]");
  if (card) activateDesktopCard(card);
}

function handleDesktopActionKeydown(event) {
  if (event.key !== "Enter" && event.key !== " ") return;
  const card = event.target.closest(".record-card[data-index]");
  if (!card) return;
  event.preventDefault();
  activateDesktopCard(card);
}

function activateDesktopCard(card) {
  const index = Number(card.dataset.index);
  const item = desktopState.lastRecords?.[index];
  if (!item) return;

  const bulkConfig = bulkActionConfig[desktopState.view];
  if (desktopState.selectMode && bulkConfig) {
    toggleCardSelection(bulkConfig.idField(item));
  } else {
    openDesktopRecord(desktopState.view, item);
  }
}

function dispatchDesktopAction(actionEl) {
  const action = actionEl.dataset.action;
  const id = actionEl.dataset.id;

  switch (action) {
    case "popout-record":
      openRecordInNewWindow(actionEl.dataset.view, Number(actionEl.dataset.index));
      break;
    case "toggle-payment-request":
      togglePaymentRequestVisibility(id, actionEl);
      break;
    case "print-payment":
      printSinglePaymentSystem(id);
      break;
    case "toggle-section":
      toggleSection(actionEl.dataset.sectionKey);
      break;
    case "bulk-action":
      runBulkAction(actionEl.dataset.key);
      break;
    case "cancel-select-mode":
      toggleSelectMode();
      break;
    case "export-csv":
      exportViewAsCsv(desktopState.view, desktopState.lastRecords || []);
      break;
    case "open-recent-window": {
      const win = desktopState.recentWindows?.[Number(actionEl.dataset.index)];
      if (win) window.desktopBridge.openRecordWindow(win.title, win.rowsHtml);
      break;
    }
  }
}

async function loadDesktopSettings() {
  const stored = localStorage.getItem("facility_pro_config_meta");
  if (stored) {
    try {
      appSettings = { ...appSettings, ...JSON.parse(stored) };
    } catch (error) {
      console.warn("Stored settings unavailable", error);
    }
  }

  try {
    const cloudSettings = await callApiStrict("getSettings", {});
    if (cloudSettings && typeof cloudSettings === "object") {
      appSettings = { ...appSettings, ...cloudSettings };
      localStorage.setItem("facility_pro_config_meta", JSON.stringify(appSettings));
    }
  } catch (error) {
    console.warn("Cloud settings unavailable", error);
  }

  applySettingsToUIHeaders();
}

async function loadDesktopData(silent = false) {
  if (!silent) setGlobalLoading(true, "Loading desktop workspace...");
  try {
    await loadAllDataFromServer();
    desktopState.loaded = true;
  } catch (error) {
    console.warn("Could not load desktop data", error);
  } finally {
    setGlobalLoading(false);
  }
}

async function loadAndRender() {
  await loadDesktopData();
  renderDesktop();
  showToast("Desktop data refreshed", "success", 1800);
}

function setDesktopView(view) {
  desktopState.view = view;
  desktopState.selectMode = false;
  desktopState.selectedIds = new Set();
  document.getElementById("detail-panel").hidden = true;
  document.querySelectorAll(".nav-item").forEach((button) => {
    button.classList.toggle("active", button.dataset.view === view);
  });
  renderDesktop();
}

function renderDesktop() {
  const meta = viewMeta[desktopState.view] || viewMeta.apartments;
  document.getElementById("section-title").textContent = meta.title;
  document.getElementById("section-kicker").textContent = meta.kicker;
  updateMetrics();
  renderOverdueDigest();

  const prButton = document.getElementById("print-pending-prs");
  if (prButton) prButton.style.display = desktopState.view === "accounts" ? "inline-flex" : "none";

  const exportBtn = document.getElementById("export-csv-btn");
  if (exportBtn) {
    exportBtn.style.display = CSV_EXPORT_COLUMNS[desktopState.view] ? "inline-flex" : "none";
  }

  const selectBtn = document.getElementById("toggle-select-mode");
  if (selectBtn) {
    const supportsSelect = !!bulkActionConfig[desktopState.view];
    selectBtn.style.display = supportsSelect ? "inline-flex" : "none";
    selectBtn.classList.toggle("active", desktopState.selectMode);
    selectBtn.innerHTML = desktopState.selectMode
      ? `<i class="fas fa-xmark"></i> Exit Select`
      : `<i class="fas fa-check-double"></i> Select`;
  }

  const plantLogBtn = document.getElementById("new-plant-log-btn");
  if (plantLogBtn) plantLogBtn.style.display = desktopState.view === "utilities" ? "inline-flex" : "none";

  // [FEATURE] Apartments/Assets counts only show while viewing the
  // Apartments dashboard; Open Tickets only shows while viewing
  // Tickets itself — none of these persist across every section
  // anymore.
  const isApartmentsView = desktopState.view === "apartments";
  const metricApartmentsBtn = document.getElementById("metric-apartments-btn");
  if (metricApartmentsBtn) metricApartmentsBtn.style.display = isApartmentsView ? "" : "none";
  const metricAssetsBtn = document.getElementById("metric-assets-btn");
  if (metricAssetsBtn) metricAssetsBtn.style.display = isApartmentsView ? "" : "none";
  const metricTicketsBtn = document.getElementById("metric-tickets-btn");
  if (metricTicketsBtn) metricTicketsBtn.style.display = desktopState.view === "tickets" ? "" : "none";

  if (desktopState.view === "reports") return renderReportShortcuts();
  if (desktopState.view === "settings") return renderSettingsShortcuts();
  if (desktopState.view === "help") return renderHelpView();
  if (desktopState.view === "archived") return renderArchivedShortcuts();
  if (desktopState.view === "servicecharge") return renderServiceChargeShortcuts();
  if (desktopState.view === "pettycash") return renderPettyCashShortcuts();
  if (desktopState.view === "energy") return renderEnergyShortcuts();
  if (desktopState.view === "inventory") return renderInventoryShortcuts();

  // [FEATURE] Archived assets/staff/vendors live only in the Archive
  // view — they no longer appear in (or count toward) these live lists.
  const archivableType = { assets: "asset", staff: "staff", vendors: "vendor" }[desktopState.view];
  const liveSource = (cache[meta.key] || []).filter((item) => !archivableType || !isRecordArchived(archivableType, item));
  const records = sortRecords(desktopState.view, filterRecords(liveSource));
  desktopState.lastRecords = records;
  document.getElementById("record-count").textContent = `${records.length} ${records.length === 1 ? "record" : "records"}`;
  const sectionedConfig = sectionedViewConfig[desktopState.view];
  document.getElementById("card-grid").innerHTML = records.length
    ? sectionedConfig
      ? renderSectionedGrid(desktopState.view, records, sectionedConfig)
      : records.map((item, index) => renderRecordCard(desktopState.view, item, index)).join("")
    : `<div class="empty-state">${escapeHtml(meta.empty)}</div>`;

  const bulkConfig = bulkActionConfig[desktopState.view];
  document.querySelectorAll(".record-card").forEach((card) => {
    const index = Number(card.dataset.index);
    const item = records[index];
    if (desktopState.selectMode && bulkConfig && item) {
      const id = bulkConfig.idField(item);
      card.dataset.selectId = id;
      card.classList.toggle("selected", desktopState.selectedIds.has(id));
    }
  });

  renderBulkActionBar();
}

// ─────────────────────────────────────────────
// § SECTIONED / COLLAPSIBLE GRIDS
// All sections default collapsed and are independently toggleable —
// see renderSectionBlock()/isSectionCollapsed() below.
// ─────────────────────────────────────────────
function isMaintenanceDueSoon(item) {
  const status = String(item.status || item.Status || "");
  if (status === "Faulty" || status === "Under Repair" || status === "Archived") return false;
  const nextDate = parseToLocalDateObject(item.nextService || item.NextService || "");
  if (!nextDate) return false;
  const weekOut = new Date(startOfToday());
  weekOut.setDate(weekOut.getDate() + 7);
  return nextDate <= weekOut;
}

// § OVERDUE / DUE-SOON DIGEST
// A glanceable summary of what needs attention right now, shown above the
// dashboard metrics regardless of which view is currently open. Clicking a
// pill jumps straight to that view (whose first section already surfaces
// the relevant records, per sectionedViewConfig).
// ─────────────────────────────────────────────
function renderOverdueDigest() {
  const banner = document.getElementById("overdue-digest");
  if (!banner) return;

  const dueAssets = (cache.assets || []).filter(
    (a) => a && !isRecordArchived("asset", a) && (String(a.status || a.Status || "") === "Faulty" || isMaintenanceDueSoon(a)),
  ).length;
  const openTickets = (cache.tickets || []).filter(
    (t) => t && String(t.status || t.Status || "") !== "Resolved",
  ).length;
  const leaseExpiryWindow = new Date(startOfToday());
  leaseExpiryWindow.setDate(leaseExpiryWindow.getDate() + 30);
  const expiringLeases = (cache.apts || []).filter((a) => {
    if (!a || String(a.type || a.Type || "").toLowerCase() === "services") return false;
    const leaseEnd = parseToLocalDateObject(a.leaseEnd || a.LeaseEnd || "");
    return leaseEnd && leaseEnd <= leaseExpiryWindow;
  }).length;

  const items = [
    dueAssets
      ? { count: dueAssets, label: `asset${dueAssets === 1 ? "" : "s"} need attention`, view: "assets" }
      : null,
    openTickets
      ? { count: openTickets, label: `ticket${openTickets === 1 ? "" : "s"} open`, view: "tickets" }
      : null,
    expiringLeases
      ? { count: expiringLeases, label: `lease${expiringLeases === 1 ? "" : "s"} expiring within 30 days`, view: "apartments" }
      : null,
  ].filter(Boolean);

  if (items.length === 0) {
    banner.hidden = true;
    banner.innerHTML = "";
    return;
  }

  banner.hidden = false;
  banner.innerHTML = items
    .map(
      (item) =>
        `<button class="digest-pill" data-view="${item.view}"><strong>${item.count}</strong> ${escapeHtml(item.label)}</button>`,
    )
    .join("");

  banner.querySelectorAll(".digest-pill").forEach((pill) => {
    pill.addEventListener("click", () => setDesktopView(pill.dataset.view));
  });
}

const sectionedViewConfig = {
  accounts: {
    classify: (item) => (isPaymentPaid(item) ? "cleared" : "pending"),
    sections: [
      { key: "pending", label: "Pending Payments" },
      { key: "cleared", label: "Cleared Payments" },
    ],
  },
  apartments: {
    classify: (item) => {
      if (String(item.type || item.Type || "").toLowerCase() === "services") return "common";
      return String(item.status || item.Status || "Vacant") === "Occupied" ? "occupied" : "vacant";
    },
    sections: [
      { key: "vacant", label: "Vacant" },
      { key: "occupied", label: "Occupied" },
      { key: "common", label: "Services" },
    ],
  },
  assets: {
    classify: (item) => {
      const s = String(item.status || item.Status || "");
      if (s === "Faulty" || s === "Under Repair") return "faulty";
      if (isMaintenanceDueSoon(item)) return "duesoon";
      return "operational";
    },
    sections: [
      { key: "faulty", label: "Faulty" },
      { key: "duesoon", label: "Maintenance Due (7 Days)" },
      { key: "operational", label: "Operational" },
    ],
  },
  tickets: {
    classify: (item) => {
      const s = String(item.status || item.Status || "Open");
      if (s === "In Progress") return "inprogress";
      if (s === "Resolved") return "resolved";
      return "open";
    },
    sections: [
      { key: "inprogress", label: "In Progress" },
      { key: "open", label: "Open" },
      { key: "resolved", label: "Resolved" },
    ],
  },
};

// ─────────────────────────────────────────────
// § BULK ACTIONS
// A view opts in by having an entry here. `idField` extracts a unique
// identifier per record; each action has a `filter` (which selected
// records it applies to) and a `run` (the actual per-record API call).
// ─────────────────────────────────────────────
const bulkActionConfig = {
  tickets: {
    idField: (item) => item.ticketId || item.TicketId || "",
    actions: [
      {
        key: "resolve",
        label: "Mark Resolved",
        icon: "fa-check",
        filter: (item) => String(item.status || item.Status || "") !== "Resolved",
        confirm: (n) => `Mark ${n} ticket${n === 1 ? "" : "s"} as Resolved?`,
        run: (item) => callApi("updateMaintenance", { ...item, status: "Resolved" }),
      },
    ],
  },
  accounts: {
    idField: (item) => item.paymentId || item.PaymentId || "",
    actions: [
      {
        key: "markpaid",
        label: "Mark Paid",
        icon: "fa-check",
        filter: (item) => !isPaymentPaid(item),
        confirm: (n) => `Mark ${n} payment${n === 1 ? "" : "s"} as Paid? Paid payments can no longer be edited.`,
        run: (item) => callApi("updatePayment", { ...item, isPaid: true }),
      },
    ],
  },
};

function toggleSelectMode() {
  desktopState.selectMode = !desktopState.selectMode;
  desktopState.selectedIds = new Set();
  renderDesktop();
}

function toggleCardSelection(id) {
  if (desktopState.selectedIds.has(id)) {
    desktopState.selectedIds.delete(id);
  } else {
    desktopState.selectedIds.add(id);
  }
  renderBulkActionBar();
  document.querySelectorAll(`.record-card[data-select-id]`).forEach((card) => {
    card.classList.toggle("selected", desktopState.selectedIds.has(card.dataset.selectId));
  });
}

function renderBulkActionBar() {
  const bar = document.getElementById("bulk-action-bar");
  if (!bar) return;
  const config = bulkActionConfig[desktopState.view];
  const count = desktopState.selectedIds.size;

  if (!desktopState.selectMode || !config) {
    bar.hidden = true;
    return;
  }

  bar.hidden = false;
  bar.innerHTML = `
    <span class="bulk-count">${count} selected</span>
    ${config.actions
      .map(
        (a) =>
          `<button class="bulk-action-btn" ${count === 0 ? "disabled" : ""} data-action="bulk-action" data-key="${escapeHtml(a.key)}"><i class="fas ${a.icon}"></i> ${escapeHtml(a.label)}</button>`,
      )
      .join("")}
    <button class="bulk-cancel-btn" data-action="cancel-select-mode">Cancel</button>
  `;
}

async function runBulkAction(actionKey) {
  const config = bulkActionConfig[desktopState.view];
  if (!config) return;
  const action = config.actions.find((a) => a.key === actionKey);
  if (!action) return;

  const records = desktopState.lastRecords || [];
  const targets = records.filter(
    (item) => item && desktopState.selectedIds.has(config.idField(item)) && action.filter(item),
  );
  if (targets.length === 0) return;

  if (!confirm(action.confirm(targets.length))) return;

  showToast(`Applying "${action.label}" to ${targets.length} record${targets.length === 1 ? "" : "s"}...`, "info", 3000);
  let succeeded = 0;
  let failed = 0;
  for (const item of targets) {
    try {
      const result = await action.run(item);
      if (result && result.status === "error") failed++;
      else succeeded++;
    } catch (e) {
      failed++;
    }
  }

  desktopState.selectMode = false;
  desktopState.selectedIds = new Set();
  await loadDesktopData(true);
  renderDesktop();

  if (failed === 0) {
    showToast(`${succeeded} record${succeeded === 1 ? "" : "s"} updated`, "success");
  } else {
    showToast(`${succeeded} updated, ${failed} failed`, "warning");
  }
}

function isSectionCollapsed(sectionKey) {
  return desktopState.collapsedSections[sectionKey] !== false;
}

function toggleSection(sectionKey) {
  desktopState.collapsedSections[sectionKey] = !isSectionCollapsed(sectionKey);
  renderDesktop();
}

function renderSectionedGrid(view, records, config) {
  const buckets = {};
  records.forEach((item, index) => {
    const key = config.classify(item);
    (buckets[key] = buckets[key] || []).push({ item, index });
  });

  let html = "";
  config.sections.forEach((def) => {
    html += renderSectionBlock(view, def, buckets[def.key] || []);
    delete buckets[def.key];
  });

  const leftover = Object.keys(buckets).reduce((acc, key) => acc.concat(buckets[key]), []);
  if (leftover.length) {
    html += renderSectionBlock(view, { key: "other", label: "Other" }, leftover);
  }

  return html;
}

function renderSectionBlock(view, def, entries) {
  const count = entries.length;
  const sectionKey = `${view}:${def.key}`;
  const forceOpenForSearch = !!desktopState.query && count > 0;
  // [CHANGE] All groups — including the first — default closed now.
  // isSectionCollapsed() already treats "no explicit entry yet" as
  // collapsed, so nothing special is needed here beyond just applying
  // that uniformly instead of force-opening the first section.
  const collapsed = forceOpenForSearch ? false : isSectionCollapsed(sectionKey);
  const caret = `<i class="fas fa-chevron-${collapsed ? "right" : "down"}" style="margin-left:8px; font-size:12px; color:var(--muted);"></i>`;
  const labelAttrs = `data-action="toggle-section" data-section-key="${escapeHtml(sectionKey)}" style="cursor:pointer;"`;

  let body = "";
  if (!collapsed) {
    body = count
      ? entries.map(({ item, index }) => renderRecordCard(view, item, index)).join("")
      : `<div class="empty-state">No records in this section.</div>`;
  }

  return `
    <div class="section-label" ${labelAttrs}>${escapeHtml(def.label)} (${count})${caret}</div>
    ${body}
  `;
}

function updateMetrics() {
  // [BUG FIX] Common Area/Service units (type: 'services') aren't real
  // tenancy apartments and shouldn't count toward this metric — same
  // exclusion the Apartments view itself already applies when grouping
  // into Vacant/Occupied/Services sections.
  const realApartments = (cache.apts || []).filter(
    (a) => a && String(a.type || a.Type || "").toLowerCase() !== "services",
  );
  setText("metric-apartments", activeCount(realApartments));
  setText("metric-assets", activeCount((cache.assets || []).filter((a) => !isRecordArchived("asset", a))));
  setText(
    "metric-tickets",
    (cache.tickets || []).filter((item) => !isClosedStatus(item.status || item.Status)).length,
  );
}

function filterRecords(records) {
  if (!desktopState.query) return records;
  return records.filter((item) =>
    Object.values(item || {}).join(" ").toLowerCase().includes(desktopState.query),
  );
}

function sortRecords(view, records) {
  if (view !== "accounts") return records;
  return [...records].sort((a, b) => Number(isPaymentPaid(a)) - Number(isPaymentPaid(b)));
}

function isPaymentPaid(item) {
  return String(item.isPaid || item.IsPaid || "").toUpperCase() === "TRUE" || item.isPaid === true;
}

function renderRecordCard(view, item, index) {
  if (view === "accounts") return renderPaymentCard(item, index);
  const model = getCardModel(view, item);
  const selectMode = desktopState.selectMode && !!bulkActionConfig[view];
  return `
    <div class="record-card generic-card ${model.tone} ${selectMode ? "select-mode" : ""}" data-index="${index}" role="button" tabindex="0" style="cursor:pointer; position:relative;">
      ${selectMode ? `<span class="select-check"><i class="fas fa-check"></i></span>` : `<button class="card-popout-btn" title="Open in new window" data-action="popout-record" data-view="${view}" data-index="${index}"><i class="fas fa-up-right-from-square"></i></button>`}
      <h2>${escapeHtml(model.title)}</h2>
      <p>${escapeHtml(model.subtitle)}</p>
      <small>${escapeHtml(model.meta)}</small>
    </div>
  `;
}

function renderPaymentCard(item, index) {
  const model = getCardModel("accounts", item);
  const paymentId = escapeHtml(item.paymentId || item.PaymentId || "");
  const showPaymentRequest =
    item.showPaymentRequest !== false && item.ShowPaymentRequest !== false;
  const pendingClass = isPaymentPaid(item) ? "" : "pending-shadow";
  const selectMode = desktopState.selectMode && !!bulkActionConfig.accounts;
  return `
    <div class="record-card ${model.tone} ${pendingClass} ${selectMode ? "select-mode" : ""}" data-index="${index}" role="button" tabindex="0" style="cursor:pointer; position:relative;">
      ${selectMode ? `<span class="select-check"><i class="fas fa-check"></i></span>` : ""}
      <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:12px;">
        <div>
          <h2>${escapeHtml(model.title)}</h2>
          <p>${escapeHtml(model.subtitle)}</p>
          <small>${escapeHtml(model.meta)}</small>
        </div>
        <div style="display:flex; flex-direction:column; align-items:flex-end; gap:8px;">
          <button class="card-popout-btn" style="position:static;" title="Open in new window" data-action="popout-record" data-view="accounts" data-index="${index}"><i class="fas fa-up-right-from-square"></i></button>
          <label style="display:flex; align-items:center; gap:4px; background:#f8f9fa; border:2px solid var(--line); padding:4px 8px; border-radius:6px; cursor:pointer; font-size:11px; font-weight:700; color:#333; white-space:nowrap;" data-action="toggle-payment-request" data-id="${paymentId}">
            <input type="checkbox" ${showPaymentRequest ? "checked" : ""} style="width:32px; height:16px; margin:0; pointer-events:none;">
            <span>Show PR</span>
          </label>
          <button data-action="print-payment" data-id="${paymentId}" style="background:var(--blue); color:#fff; border:none; padding:6px 12px; border-radius:6px; font-size:11px; font-weight:800; cursor:pointer; min-height:32px; white-space:nowrap;"><i class="fas fa-print"></i> Print</button>
        </div>
      </div>
    </div>
  `;
}

function getCardModel(view, item) {
  if (view === "apartments") {
    const unit = getUnitNumber(item) || item.id || "Unit";
    return {
      title: `Unit ${unit}`,
      subtitle: item.tenant || item.Tenant || item.type || item.Type || "Apartment",
      meta: `Status: ${item.status || item.Status || "Available"}`,
      tone: statusTone(item.status || item.Status),
    };
  }

  if (view === "assets") {
    const nextDate = parseToLocalDateObject(item.nextService || item.NextService || "");
    const overdue = nextDate && nextDate < startOfToday();
    return {
      title: item.type || item.Type || item.tag || item.Tag || "Asset",
      subtitle: [getUnitNumber(item) && `Unit ${getUnitNumber(item)}`, item.loc || item.Loc || item.specs || item.Specs]
        .filter(Boolean)
        .join(" | "),
      meta: `ID: ${item.tag || item.Tag || "No tag"} | ${item.status || item.Status || "Active"}`,
      tone: overdue ? "danger" : statusTone(item.status || item.Status),
    };
  }

  if (view === "tickets") {
    return {
      title: item.issue || item.Issue || item.category || item.Category || "Maintenance Ticket",
      subtitle: [getUnitNumber(item) && `Unit ${getUnitNumber(item)}`, item.description || item.Description]
        .filter(Boolean)
        .join(" | "),
      meta: `ID: ${item.ticketId || item.TicketId || "N/A"} | ${item.status || item.Status || "Open"}`,
      tone: statusTone(item.status || item.Status),
    };
  }

  if (view === "vendors") {
    return {
      title: item.company || item.Company || item.name || item.Name || "Vendor",
      subtitle: item.trade || item.Trade || item.service || item.Service || item.phone || item.Phone || item.email || item.Email || "",
      meta: `Status: ${item.status || item.Status || "Active"}`,
      tone: statusTone(item.status || item.Status),
    };
  }

  if (view === "staff") {
    return {
      title: item.name || item.Name || "Staff",
      subtitle: item.role || item.Role || "",
      meta: `ID: ${item.rowId || item.RowId || "N/A"}`,
      tone: "",
    };
  }

  if (view === "utilities") {
    const isPlantLog = isUtilityPlantRecord(item);
    return {
      title: getUnitNumber(item) || item.equipment || item.Equipment || (isPlantLog ? "Plant Log" : "Meter Log"),
      subtitle: item.type || item.Type || (isPlantLog ? "Plant Check" : "Meter Reading"),
      meta: `Reading: ${item.reading || item.Reading || 0}`,
      tone: isPlantLog ? "warning" : "",
    };
  }

  return {
    title: item.party || item.Party || item.paymentId || item.PaymentId || "Payment",
    subtitle: item.reason || item.Reason || item.type || item.Type || "",
    meta: `${item.direction || item.Direction || "Ledger"} | ${formatMoney(item.amount || item.Amount || 0)}`,
    tone: String(item.direction || item.Direction || "").toLowerCase() === "outflow" ? "warning" : "",
  };
}

// Mirrors the isPlant check in Records.js's mobile utilities card —
// Utilities and Plant/generator logs share one sheet, distinguished
// per-record rather than by a separate view.
function isUtilityPlantRecord(item) {
  const unitId = getUnitNumber(item);
  return item.type === "Plant Check" || String(unitId).includes("GENERATOR") || unitId === "DIESEL-TANK";
}

function openDesktopRecord(view, item) {
  let type = viewMeta[view]?.newType;
  if (view === "utilities") {
    type = isUtilityPlantRecord(item) ? "generator" : "utility";
  }
  if (type && typeof openModal === "function") {
    openModal(type, item);
    return;
  }
  showRecordDetails(item);
}

function showRecordDetails(item) {
  const panel = document.getElementById("detail-panel");
  const rows = Object.entries(item || {})
    .filter(([, value]) => value !== "" && value !== null && value !== undefined)
    .slice(0, 24)
    .map(
      ([key, value]) =>
        `<div class="detail-row"><span>${escapeHtml(labelize(key))}</span><strong>${escapeHtml(String(value))}</strong></div>`,
    )
    .join("");

  panel.innerHTML = `
    <button class="panel-close" aria-label="Close"><i class="fas fa-xmark"></i></button>
    <h2>${escapeHtml(getCardModel(desktopState.view, item).title)}</h2>
    ${rows || "<p>No details available.</p>"}
  `;
  panel.hidden = false;
  panel.querySelector(".panel-close").addEventListener("click", () => {
    panel.hidden = true;
  });
}

function renderReportShortcuts() {
  document.getElementById("record-count").textContent = "Report builder";
  document.getElementById("card-grid").innerHTML = `
    <div class="desktop-form-card">
      <label>SELECT CATEGORY PROFILE</label>
      <select id="rep-profile-selector">
        <option value="">-- Select Category --</option>
        <option value="apartments">Apartments & Tenancy</option>
        <option value="equipment">Assets, Equipment & Maintenance</option>
        <option value="financials">Financials & Ledger</option>
        <option value="executive">Executive & Dashboards</option>
      </select>

      <label>SELECT PRINT TYPE CONFIGURATION</label>
      <select id="rep-layout-selector"></select>
      <div id="rep-dynamic-parameters-frame"></div>

      <div class="desktop-report-actions">
        <button class="action-btn" id="desktop-preview-report">
          <i class="fas fa-eye"></i> Generate Preview
        </button>
      </div>

      <div id="report-onscreen-preview-card" class="desktop-report-preview">
        <h3><i class="fas fa-eye"></i> Layout Print Preview</h3>
        <div id="report-preview-viewport"></div>
        <div class="desktop-report-actions">
          <button class="action-btn success" id="desktop-pdf-report">
            <i class="fas fa-share-alt"></i> Save PDF
          </button>
          <button class="action-btn dark" id="desktop-print-report">
            <i class="fas fa-print"></i> Print
          </button>
          <button class="action-btn" id="desktop-csv-report">
            <i class="fas fa-file-csv"></i> CSV
          </button>
        </div>
      </div>
    </div>
    <div class="desktop-form-card">
      <h3 style="margin:0 0 12px; font-size:15px;">Report Groups</h3>
      <button class="action-btn success" id="desktop-new-report-group" style="margin-bottom:12px;">
        <i class="fas fa-plus"></i> New Report Group
      </button>
      <div id="desktop-report-groups-list"></div>
    </div>
  `;

  document.getElementById("rep-profile-selector").addEventListener("change", handleReportProfileSwitch);
  document.getElementById("rep-layout-selector").addEventListener("change", handleReportLayoutSwitch);
  document.getElementById("desktop-preview-report").addEventListener("click", compileReportPreview);
  document.getElementById("desktop-new-report-group").addEventListener("click", () => openModal("reportgroupeditor"));
  document.getElementById("desktop-pdf-report").addEventListener("click", downloadCurrentReportPDF);
  document.getElementById("desktop-print-report").addEventListener("click", printCurrentReport);
  document.getElementById("desktop-csv-report").addEventListener("click", downloadCurrentReportCSV);
  renderReportGroupsList();
}

function renderSettingsShortcuts() {
  document.getElementById("record-count").textContent = "Editable settings";
  document.getElementById("card-grid").innerHTML = `
    <div class="desktop-form-card">
      <label>ESTATE NAME</label>
      <input type="text" id="cfg-estate-name" />
      <label>ESTATE ADDRESS</label>
      <input type="text" id="cfg-estate-address" />
      <label>FM COMPANY NAME</label>
      <input type="text" id="cfg-fm-name" />
      <label>FM COMPANY ADDRESS</label>
      <input type="text" id="cfg-fm-address" />
      <label>COMPANY LOGO URL</label>
      <input type="text" id="cfg-logo-url" />
      ${
        window.localApi
          ? `<small style="display: block; color: #888; margin-top: -8px; margin-bottom: 12px;">
        A web link (https://...) to an image, or an attachment:// address from a photo already uploaded elsewhere in the app.
      </small>`
          : `<small style="display: block; color: #888; margin-top: -8px; margin-bottom: 12px;">
        If using a Google Drive link, the file's sharing setting must be
        "Anyone with the link" (Viewer) — otherwise the logo will fail to
        load with a 401 error.
      </small>`
      }
      ${
        window.localApi
          ? ""
          : `<label>MAIN GOOGLE DRIVE FOLDER NAME</label>
      <input type="text" id="cfg-main-folder" />`
      }
      <button class="action-btn success" id="desktop-save-settings">
        <i class="fas fa-save"></i> Save Settings
      </button>
    </div>
    ${
      window.localApi
        ? `<div class="desktop-form-card">
      <h3 style="margin:0 0 8px; font-size:15px;">Attachments Folder</h3>
      <p style="margin:0 0 12px; font-size:12px; color:var(--muted);">Where photos and PDF attachments uploaded throughout the app are saved on this computer.</p>
      <p id="desktop-attachments-folder-path" style="margin:0 0 12px; font-size:13px; font-weight:700; word-break:break-all;">Loading...</p>
      <button class="action-btn" id="desktop-choose-attachments-folder-btn" style="width:auto; background:#0d6efd;">
        <i class="fas fa-folder-open"></i> Choose Folder
      </button>
    </div>`
        : ""
    }
    ${
      window.localApi
        ? `<div class="desktop-form-card">
      <h3 style="margin:0 0 8px; font-size:15px;">Mobile Sync</h3>
      <p style="margin:0 0 8px; font-size:12px; color:var(--muted);">Pushed automatically when you close the app, or any time via "Sync Now" in the sidebar.</p>
      <p id="desktop-drive-sync-folder-path" style="margin:0 0 12px; font-size:13px; font-weight:700; word-break:break-all;">Loading...</p>
      <button class="action-btn" id="desktop-choose-drive-sync-folder-btn" style="width:auto; background:#0d6efd; margin-bottom:12px;">
        <i class="fas fa-folder-open"></i> Choose Folder
      </button>
      ${
        appSettings.lastSyncError
          ? `<p style="margin:0; font-size:13px; font-weight:700; color:#dc3545;">Last attempt failed: ${escapeHtml(appSettings.lastSyncError)}</p>`
          : ""
      }
      <p style="margin:0 0 12px; font-size:13px; font-weight:700;">${
        appSettings.lastSyncAt
          ? "Last synced: " + escapeHtml(formatDateForDisplay(appSettings.lastSyncAt)) + " at " + escapeHtml(new Date(appSettings.lastSyncAt).toLocaleTimeString())
          : "Never synced yet."
      }</p>
      <hr style="margin:4px 0 12px; border:0; border-top:1px solid var(--border);">
      <p style="margin:0 0 8px; font-size:12px; color:var(--muted);">Setting this app up on a new machine that shares the same Drive account as one already syncing? Pull its existing data in once, instead of starting empty. This overwrites everything below with what's in the folder above — a backup of this machine's current data is made first.</p>
      <button class="action-btn" id="desktop-import-drive-sync-btn" style="width:auto; background:#6f42c1;">
        <i class="fas fa-cloud-download-alt"></i> Import from Drive Sync
      </button>
    </div>`
        : ""
    }
    ${
      window.localApi
        ? `<div class="desktop-form-card">
      <h3 style="margin:0 0 8px; font-size:15px;">Admin Code &amp; Transaction Lock</h3>
      <p style="margin:0 0 12px; font-size:12px; color:var(--muted);">The admin code is the one unlock code for the whole app. It unlocks protected apartment details (type, rent, deposit, meter no, weight) in the apartment edit form, and the ledger entries below. Petty Cash, Service Charge and Energy ledger entries lock 72 hours after they're created. Unlock them here to edit or delete older entries, then lock them back when you're done.</p>
      <div id="desktop-lock-status-row" style="margin-bottom:12px;"></div>
      <div id="desktop-lock-action-row"></div>
      <hr style="margin:16px 0; border:0; border-top:1px solid var(--border);">
      <label>ADMIN UNLOCK CODE</label>
      ${
        appSettings.transactionsAdminCode
          ? `<label style="font-size:11px; color:#888; margin-top:4px;">CURRENT CODE</label>
      <input type="password" id="desktop-admin-current-code-input" placeholder="Enter the current code" style="margin-bottom:8px;" />
      <label style="font-size:11px; color:#888;">NEW CODE</label>`
          : ""
      }
      <div style="display:flex; gap:8px; align-items:center;">
        <input type="password" id="desktop-admin-code-input" placeholder="${appSettings.transactionsAdminCode ? "New code" : "Set a code"}" style="flex:1;" />
        <button class="action-btn" id="desktop-save-admin-code-btn" style="width:auto; white-space:nowrap;">Save</button>
      </div>
      <small style="display:block; color:#888; margin-top:6px;">${appSettings.transactionsAdminCode ? "A code is set. Confirm it above to change it." : "No code set yet — set one before you can unlock transactions."}</small>
      <div id="desktop-recovery-key-box"></div>
      ${
        appSettings.transactionsAdminCode
          ? `<details style="margin-top:14px;">
        <summary style="cursor:pointer; font-size:12px; font-weight:800;">Forgot the admin code?</summary>
        ${
          appSettings.adminRecoveryHash
            ? `<p style="margin:8px 0; font-size:12px; color:var(--muted);">Enter the recovery key you saved when the code was set, and choose a new code. The key works once; you'll get a new one.</p>
        <input type="text" id="desktop-recovery-key-input" placeholder="XXXX-XXXX-XXXX-XXXX" autocomplete="off" spellcheck="false" style="margin-bottom:8px; text-transform:uppercase; font-family:monospace;" />
        <div style="display:flex; gap:8px; align-items:center;">
          <input type="password" id="desktop-recovery-new-code-input" placeholder="New admin code" style="flex:1;" />
          <button class="action-btn" id="desktop-recovery-reset-btn" style="width:auto; white-space:nowrap;">Reset Code</button>
        </div>`
            : `<p style="margin:8px 0; font-size:12px; color:var(--muted);">There's no recovery key for the current code; it was set before recovery keys existed. Change the code above (using the current code) to get one.</p>`
        }
      </details>`
          : ""
      }
    </div>`
        : ""
    }
    ${/* [CLEANUP] A "Sync Conflicts" card used to sit here, listing
          offline writes the remote backend had rejected because another
          client edited the same record first. With no backend there is
          no second writer and no deferred write — every save goes
          straight to the local file before the call returns — so this
          card could only ever have read "No sync conflicts." */ ""}
    ${
      window.localApi
        ? ""
        : `<div class="desktop-form-card">
      <h3 style="margin:0 0 8px; font-size:15px;">Team Access</h3>
      <p style="margin:0 0 12px; font-size:12px; color:var(--muted);">Manage who can log in and what they're allowed to do. Only admins can see this.</p>
      <div id="desktop-user-list"></div>
      <button class="action-btn" id="desktop-new-user-btn" style="width:auto; margin-top:12px;">
        <i class="fas fa-user-plus"></i> New User
      </button>
    </div>`
    }
  `;
  syncSettingsInputsToUIFields();
  document
    .getElementById("desktop-save-settings")
    .addEventListener("click", commitApplicationSettingsData);
  // [BUG FIX] Team Access — login/PINs/user management — is dead
  // functionality once running locally (LOCAL_ACTOR in local-api.js
  // replaced the whole concept), so the card above isn't rendered at
  // all in that case. Guard here too since this listener wiring runs
  // either way and the button/list it targets won't exist.
  const newUserBtn = document.getElementById("desktop-new-user-btn");
  if (newUserBtn) {
    newUserBtn.addEventListener("click", () => openModal("user"));
    renderUsersList("desktop-user-list");
  }

  const chooseFolderBtn = document.getElementById("desktop-choose-attachments-folder-btn");
  if (chooseFolderBtn) {
    displayCurrentAttachmentsFolder();
    chooseFolderBtn.addEventListener("click", async () => {
      const result = await window.localApi.selectAttachmentsFolder();
      if (result && result.status === "success") {
        showToast("Attachments folder updated.", "success");
        displayCurrentAttachmentsFolder();
      } else if (result && result.status !== "cancelled") {
        showToast((result && result.message) || "Could not update the attachments folder.", "error");
      }
    });
  }

  const chooseDriveSyncFolderBtn = document.getElementById("desktop-choose-drive-sync-folder-btn");
  if (chooseDriveSyncFolderBtn) {
    displayCurrentDriveSyncFolder();
    chooseDriveSyncFolderBtn.addEventListener("click", async () => {
      const result = await window.localApi.selectDriveSyncFolder();
      if (result && result.status === "success") {
        showToast("Drive sync folder updated.", "success");
        displayCurrentDriveSyncFolder();
      } else if (result && result.status !== "cancelled") {
        showToast((result && result.message) || "Could not update the Drive sync folder.", "error");
      }
    });
  }

  const importDriveSyncBtn = document.getElementById("desktop-import-drive-sync-btn");
  if (importDriveSyncBtn) {
    importDriveSyncBtn.addEventListener("click", async () => {
      if (!confirm("This will overwrite Apartments, Assets, and every other record on this machine with what's in the Drive sync folder. A backup of the current local data is made first. Continue?")) {
        return;
      }
      importDriveSyncBtn.disabled = true;
      const result = await window.localApi.importDriveSyncSnapshot();
      importDriveSyncBtn.disabled = false;
      if (result && result.status === "success") {
        showToast("Imported " + (result.imported || []).length + " collections from Drive. Backup saved to " + result.backupPath, "success");
        if (typeof reloadAllDataAndRerender === "function") reloadAllDataAndRerender();
        else location.reload();
      } else {
        showToast((result && result.message) || "Import failed.", "error");
      }
    });
  }

  const saveAdminCodeBtn = document.getElementById("desktop-save-admin-code-btn");
  if (saveAdminCodeBtn) {
    renderTransactionLockControls();
    saveAdminCodeBtn.addEventListener("click", async () => {
      const input = document.getElementById("desktop-admin-code-input");
      const currentInput = document.getElementById("desktop-admin-current-code-input");
      const code = (input.value || "").trim();
      if (!code) {
        showToast("Enter a code first.", "warning");
        return;
      }
      const payload = { code };
      if (currentInput) payload.currentCode = (currentInput.value || "").trim();
      const result = await callApi("setTransactionsAdminCode", payload);
      if (result && result.status === "success") {
        appSettings.transactionsAdminCode = code;
        if (result.recoveryKey) appSettings.adminRecoveryHash = "set";
        showToast("Admin code saved.", "success");
        renderSettingsShortcuts();
        showAdminRecoveryKey(result.recoveryKey);
      } else {
        showToast((result && result.message) || "Could not save the code.", "error");
      }
    });
  }

  const recoveryResetBtn = document.getElementById("desktop-recovery-reset-btn");
  if (recoveryResetBtn) {
    recoveryResetBtn.addEventListener("click", async () => {
      const keyInput = document.getElementById("desktop-recovery-key-input");
      const newCodeInput = document.getElementById("desktop-recovery-new-code-input");
      const recoveryKey = (keyInput.value || "").trim();
      const newCode = (newCodeInput.value || "").trim();
      if (!recoveryKey || !newCode) {
        showToast("Enter the recovery key and a new code.", "warning");
        return;
      }
      recoveryResetBtn.disabled = true;
      const result = await callApi("resetAdminCodeWithRecoveryKey", { recoveryKey, newCode });
      recoveryResetBtn.disabled = false;
      if (result && result.status === "success") {
        appSettings.transactionsAdminCode = newCode;
        appSettings.transactionsUnlocked = false;
        appSettings.adminRecoveryHash = "set";
        showToast("Admin code reset.", "success");
        renderSettingsShortcuts();
        showAdminRecoveryKey(result.recoveryKey);
      } else {
        showToast((result && result.message) || "Could not reset the code.", "error");
      }
    });
  }
}

// [FEATURE] Shows a freshly issued admin recovery key once, right after
// the code is set, changed or reset. Only a hash is stored, so this is
// the only time the key can ever be seen; the box stays until the
// person confirms they've saved it.
function showAdminRecoveryKey(recoveryKey) {
  const box = document.getElementById("desktop-recovery-key-box");
  if (!box || !recoveryKey) return;
  box.innerHTML = `
    <div style="margin-top:12px; padding:12px; border:2px solid var(--warning, #e8890c); border-radius:8px; background:#fff8ec;">
      <div style="font-size:12px; font-weight:900; text-transform:uppercase; margin-bottom:6px;"><i class="fas fa-key"></i> Save your recovery key</div>
      <div style="font-size:12px; margin-bottom:8px;">If you forget the admin code, this key lets you set a new one. Write it down or store it somewhere safe. <strong>It won't be shown again</strong>, and any older key no longer works.</div>
      <div style="display:flex; gap:8px; align-items:center; flex-wrap:wrap;">
        <code id="desktop-recovery-key-value" style="font-size:18px; font-weight:800; letter-spacing:1px; padding:6px 10px; background:#fff; border:1px solid var(--border); border-radius:6px; user-select:all;">${escapeHtml(recoveryKey)}</code>
        <button class="action-btn" id="desktop-recovery-copy-btn" style="width:auto; margin:0;"><i class="fas fa-copy"></i> Copy</button>
        <button class="action-btn" id="desktop-recovery-done-btn" style="width:auto; margin:0; background:#6c757d;">I've saved it</button>
      </div>
    </div>`;
  document.getElementById("desktop-recovery-copy-btn").addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(recoveryKey);
      showToast("Recovery key copied.", "success");
    } catch (err) {
      const range = document.createRange();
      range.selectNodeContents(document.getElementById("desktop-recovery-key-value"));
      const sel = window.getSelection();
      sel.removeAllRanges();
      sel.addRange(range);
      showToast("Press Ctrl+C to copy the selected key.", "info");
    }
  });
  document.getElementById("desktop-recovery-done-btn").addEventListener("click", () => {
    box.innerHTML = "";
  });
  box.scrollIntoView({ behavior: "smooth", block: "center" });
}

// [FEATURE] Status + Unlock/Lock button for "Transaction Lock" in
// Settings (see local-api.js's unlockTransactions/lockTransactions).
// Re-rendered standalone (not as part of the whole Settings screen)
// after a successful unlock/lock so the admin-code inputs above it
// don't lose whatever the person was mid-typing.
function renderTransactionLockControls() {
  const statusRow = document.getElementById("desktop-lock-status-row");
  const actionRow = document.getElementById("desktop-lock-action-row");
  if (!statusRow || !actionRow) return;

  const refreshLedgerTables = () => {
    if (typeof refreshPettyCashSection === "function") refreshPettyCashSection();
    if (typeof refreshServiceChargeSection === "function") refreshServiceChargeSection();
    if (typeof refreshEnergySection === "function") refreshEnergySection();
  };

  if (appSettings.transactionsUnlocked) {
    statusRow.innerHTML = `<span style="color:#198754; font-weight:800;"><i class="fas fa-lock-open"></i> Unlocked — editing enabled for all transactions${
      appSettings.transactionsUnlockedAt
        ? " since " + escapeHtml(new Date(appSettings.transactionsUnlockedAt).toLocaleString())
        : ""
    }</span>`;
    actionRow.innerHTML = `<button class="action-btn" id="desktop-lock-btn" style="width:auto; background:#6f42c1;"><i class="fas fa-lock"></i> Lock Transactions</button>`;
    document.getElementById("desktop-lock-btn").addEventListener("click", async () => {
      const result = await callApi("lockTransactions", {});
      if (result && result.status === "success") {
        appSettings.transactionsUnlocked = false;
        showToast("Transactions locked.", "success");
        renderTransactionLockControls();
        refreshLedgerTables();
      } else {
        showToast((result && result.message) || "Could not lock transactions.", "error");
      }
    });
  } else {
    statusRow.innerHTML = `<span style="color:#dc3545; font-weight:800;"><i class="fas fa-lock"></i> Locked</span>`;
    actionRow.innerHTML = `<div style="display:flex; gap:8px; align-items:center;">
      <input type="password" id="desktop-unlock-code-input" placeholder="Admin code" style="flex:1;" />
      <button class="action-btn" id="desktop-unlock-btn" style="width:auto; white-space:nowrap;"><i class="fas fa-lock-open"></i> Unlock</button>
    </div>`;
    const codeInput = document.getElementById("desktop-unlock-code-input");
    const attemptUnlock = async () => {
      const result = await callApi("unlockTransactions", { code: codeInput.value });
      if (result && result.status === "success") {
        appSettings.transactionsUnlocked = true;
        appSettings.transactionsUnlockedAt = new Date().toISOString();
        showToast("Transactions unlocked for editing.", "success");
        renderTransactionLockControls();
        refreshLedgerTables();
      } else {
        showToast((result && result.message) || "Incorrect code.", "error");
      }
    };
    document.getElementById("desktop-unlock-btn").addEventListener("click", attemptUnlock);
    codeInput.addEventListener("keydown", (event) => {
      if (event.key === "Enter") attemptUnlock();
    });
  }
}

// [FEATURE] Shows the folder attachments currently save to — read
// fresh from Settings each time rather than cached, since it can also
// change via the picker without a full page reload.
async function displayCurrentAttachmentsFolder() {
  const el = document.getElementById("desktop-attachments-folder-path");
  if (!el) return;
  const settings = await callApi("getSettings", {});
  el.textContent = (settings && settings.attachmentsFolder) || "Not yet set — using the default location.";
}

// [BUG FIX] Mirrors displayCurrentAttachmentsFolder() above, for the
// Drive sync folder — there was previously no UI showing this at all,
// since mobile-sync.js just silently assumed a hardcoded path.
async function displayCurrentDriveSyncFolder() {
  const el = document.getElementById("desktop-drive-sync-folder-path");
  if (!el) return;
  const settings = await callApi("getSettings", {});
  el.textContent = (settings && settings.driveSyncFolder) || "Not set yet — choose the Drive-synced folder on this machine.";
}

// [REMOVED] runCloudMigration() / "Import from Cloud" — this one-time
// Apps Script migration button has been retired now that the desktop
// app's local JSON store is the system of record. It always replaced
// local data wholesale with whatever was in the (now stale, no-longer-
// updated) cloud backend, which is exactly what wiped out local-only
// Maintenance/Staff/MaintenanceLog/RecurringExpenseTemplates/
// ServiceChargeBudgets entries once (2026-10-19) — there is no reason
// to ever run it again, so the button, its handler, and migration.js's
// runMigration() IPC channel are gone rather than left as a trap.

function openNewRecord() {
  const type = viewMeta[desktopState.view]?.newType;
  if (type && typeof openModal === "function") {
    openModal(type);
    return;
  }
  showToast("New records are not available for this section yet.", "warning");
}

// Reuses renderArchiveBinDashboardView() from Records.js as-is (shared
// with the mobile shell) rather than re-implementing the cross-sheet
// archived-records aggregation. Note: those cards render with mobile's
// .card styling, not desktop's .record-card — a known, acceptable
// cosmetic mismatch in just this one view rather than a functional gap.
function renderArchivedShortcuts() {
  document.getElementById("record-count").textContent = "";
  document.getElementById("card-grid").innerHTML = `
    <div class="desktop-form-card" style="grid-column:1/-1; margin-bottom:16px;">
      <label>Filter by system segment</label>
      <select id="archive-segment-filter">
        <option value="ALL">-- ALL ARCHIVED RECORDS --</option>
        <option value="assets">Assets</option>
        <option value="staff">Staff</option>
        <option value="vendors">Vendors</option>
      </select>
    </div>
    <div id="archived-list" style="grid-column:1/-1; display:grid; gap:12px; grid-template-columns:repeat(auto-fill, minmax(240px,1fr));"></div>
  `;
  document.getElementById("archive-segment-filter").addEventListener("change", renderArchivedListBody);
  renderArchivedListBody();
}

function renderArchivedListBody() {
  const listEl = document.getElementById("archived-list");
  // renderArchiveBinDashboardView already writes its own "No archived
  // items match this selection." fallback into the container when
  // empty — nothing extra needed here.
  if (listEl) renderArchiveBinDashboardView(listEl);
}

// Manager+ only — the nav entry above is hidden for staff/viewer
// (Login.js), and the server refuses getServiceChargeLedger outright
// for them regardless, so this is defense in depth, not the real gate.
function renderServiceChargeShortcuts() {
  document.getElementById("record-count").textContent = "";
  document.getElementById("card-grid").innerHTML = `
    <div id="desktop-sc-summary" style="grid-column:1/-1;"></div>
    <div id="desktop-sc-recurring-due" style="grid-column:1/-1;"></div>
    <div class="desktop-form-card" style="grid-column:1/-1;">
      <h3 style="margin:0 0 12px; font-size:15px;">Log an Entry</h3>
      <div style="display:flex; gap:10px; flex-wrap:wrap;">
        <button class="action-btn" style="width:auto; background:var(--green);" onclick="openModal('contribution')"><i class="fas fa-hand-holding-dollar"></i> New Contribution</button>
        <button class="action-btn" style="width:auto; background:var(--red);" onclick="openModal('sharedexpense')"><i class="fas fa-receipt"></i> New Expense</button>
        <button class="action-btn" style="width:auto;" onclick="openModal('scapartmentbalance')"><i class="fas fa-magnifying-glass-dollar"></i> View Apartment Balance</button>
      </div>
    </div>
    <div class="desktop-form-card" style="grid-column:1/-1;">
      <h3 style="margin:0 0 12px; font-size:15px;">Ledger</h3>
      <div id="desktop-sc-ledger"></div>
    </div>
    <div class="desktop-form-card" style="grid-column:1/-1;">
      <h3 style="margin:0 0 12px; font-size:15px;">Category Budgets</h3>
      <button class="action-btn" style="width:auto; background:var(--blue); margin-bottom:12px;" onclick="openModal('servicechargebudget')"><i class="fas fa-plus"></i> Set Category Budget</button>
      <div id="desktop-sc-budgets-list"></div>
    </div>
    <div class="desktop-form-card" style="grid-column:1/-1;">
      <h3 style="margin:0 0 12px; font-size:15px;">Recurring Expenses</h3>
      <button class="action-btn" style="width:auto; background:#fd7e14; margin-bottom:12px;" onclick="openModal('recurringtemplate')"><i class="fas fa-plus"></i> New Recurring Expense</button>
      <div id="desktop-sc-recurring-list"></div>
    </div>
  `;
  refreshServiceChargeSection();
}

function renderPettyCashShortcuts() {
  document.getElementById("record-count").textContent = "";
  document.getElementById("card-grid").innerHTML = `
    <div id="desktop-pc-summary" style="grid-column:1/-1;"></div>
    <div class="desktop-form-card" style="grid-column:1/-1;">
      <h3 style="margin:0 0 12px; font-size:15px;">Log an Entry</h3>
      <div style="display:flex; gap:10px; flex-wrap:wrap;">
        <button class="action-btn" style="width:auto; background:var(--green);" onclick="openModal('pettycashinflow')"><i class="fas fa-arrow-down"></i> New Inflow</button>
        <button class="action-btn" style="width:auto; background:var(--red);" onclick="openModal('pettycashoutflow')"><i class="fas fa-arrow-up"></i> New Outflow</button>
      </div>
    </div>
    <div class="desktop-form-card" style="grid-column:1/-1;">
      <h3 style="margin:0 0 12px; font-size:15px;">Ledger</h3>
      <div id="desktop-pc-ledger"></div>
    </div>
  `;
  refreshPettyCashSection();
}

function renderEnergyShortcuts() {
  document.getElementById("record-count").textContent = "";
  document.getElementById("card-grid").innerHTML = `
    <div id="desktop-energy-summary" style="grid-column:1/-1;"></div>
    <div class="desktop-form-card" style="grid-column:1/-1;">
      <h3 style="margin:0 0 12px; font-size:15px;">Log an Entry</h3>
      <button class="action-btn" style="width:auto; background:var(--blue);" onclick="openModal('energytransaction')"><i class="fas fa-plus"></i> Add Transaction</button>
    </div>
    <div class="desktop-form-card" style="grid-column:1/-1;">
      <h3 style="margin:0 0 12px; font-size:15px;">Ledger</h3>
      <div id="desktop-energy-ledger"></div>
    </div>
  `;
  refreshEnergySection();
}

function renderInventoryShortcuts() {
  document.getElementById("record-count").textContent = "";
  document.getElementById("card-grid").innerHTML = `
    <div id="desktop-inv-summary" style="grid-column:1/-1;"></div>
    <div class="desktop-form-card" style="grid-column:1/-1;">
      <h3 style="margin:0 0 12px; font-size:15px;">Actions</h3>
      <div style="display:flex; gap:10px; flex-wrap:wrap;">
        <button class="action-btn" style="width:auto; background:var(--blue);" onclick="openModal('inventoryitem')"><i class="fas fa-plus"></i> New Consumable Item</button>
        <button class="action-btn" style="width:auto; background:#6f42c1;" onclick="openModal('inventorytool')"><i class="fas fa-screwdriver-wrench"></i> New Tool / Equipment</button>
        <button class="action-btn" style="width:auto; background:var(--green);" onclick="openModal('receivestock')"><i class="fas fa-arrow-down"></i> Receive Stock</button>
        <button class="action-btn" style="width:auto; background:var(--red);" onclick="openModal('issuestock')"><i class="fas fa-arrow-up"></i> Issue Stock</button>
        <button class="action-btn" style="width:auto; background:#fd7e14;" onclick="openModal('adjuststock')"><i class="fas fa-sliders"></i> Stock Adjustment</button>
        <button class="action-btn" style="width:auto;" onclick="openModal('printinventoryreport')"><i class="fas fa-print"></i> Print Report</button>
      </div>
    </div>
    <div class="desktop-form-card" style="grid-column:1/-1;">
      <h3 style="margin:0 0 12px; font-size:15px;">Items</h3>
      <div id="desktop-inv-list"></div>
    </div>
  `;
  refreshInventorySection();
}

function renderHelpView() {
  document.getElementById("record-count").textContent = "";
  const topics = [
    {
      icon: "fa-building",
      title: "Apartments",
      body: "Tracks every unit's tenancy status (Vacant/Occupied), tenant details, rent, service charge deposit, and lease dates. Units marked type 'services' are grouped as Common Area rather than counted in tenancy stats. Leases expiring within 30 days surface in the digest banner above.",
    },
    {
      icon: "fa-screwdriver-wrench",
      title: "Assets",
      body: "Equipment register with status (Operational/Faulty/Under Repair/Archived) and a scheduled maintenance date. Each asset also has its own append-only Maintenance History log — open any asset and use \"Add Entry\" to record what was actually done, separate from the next-due date.",
    },
    {
      icon: "fa-clipboard-list",
      title: "Tickets",
      body: "Maintenance tickets move through Open \u2192 In Progress \u2192 Resolved. Use \"Select\" at the top of this view to bulk-mark several tickets Resolved at once.",
    },
    {
      icon: "fa-boxes-stacked",
      title: "Inventory",
      body: "Manager+ only. Separate forms for Consumables (tracked stock quantity, received/issued/adjusted, with reorder tracking) and Tools/Equipment (assigned to a custodian, with a price and purchase date instead of a stock quantity). New consumables start at zero stock — use Receive Stock to log the first batch, which also sets its weighted-average cost. Issuing stock automatically debits Service Charge for the value, split by weight across occupied units if issued to Shared rather than a specific apartment. Items at or below their reorder level can be marked \"On Order\" until the delivery clears it automatically. See Reports for Consumption (by category/apartment/employee/wastage) and Stock Valuation (opening + purchases − issues = closing) breakdowns.",
    },
    {
      icon: "fa-truck",
      title: "Vendors",
      body: "Your supplier directory, referenced when logging expenses and payments.",
    },
    {
      icon: "fa-money-check-dollar",
      title: "Accounts",
      body: "The full payment ledger, split into Pending and Cleared. Paid records are locked from editing. \"Print Pending PRs\" prints a summary sheet plus one voucher per pending payment (two per page). \"Select\" lets you bulk-mark several pending payments as Paid at once.",
    },
    {
      icon: "fa-users",
      title: "Staff",
      body: "Staff directory — referenced as custodians for tools and participants on tickets.",
    },
    {
      icon: "fa-coins",
      title: "Service Charge",
      body: "Manager+ only. Log Contributions (inflow), Apartment Expenses (debited to one unit), and Shared Expenses (split by weight across units occupied on the transaction date). Set a standing monthly Budget per category and compare against actual spend in the Budget vs Actual report. Recurring Expenses (e.g. staff salary, generator diesel) surface as \"due\" each month until confirmed — the amount stays editable at confirmation time, since costs like diesel fluctuate. Any Apartment or Shared Expense can optionally also create a linked Petty Cash outflow if it was physically paid from the till.",
    },
    {
      icon: "fa-wallet",
      title: "Petty Cash",
      body: "Manager+ only. Log cash Inflow/Outflow with a running balance shown after every entry. Entries can only be edited or deleted within 72 hours of creation.",
    },
    {
      icon: "fa-bolt",
      title: "Energy",
      body: "Manager+ only. Records Energy Remittance (inflow), Diesel Purchase, and EKEDC Payments (both outflow), with a running balance. Direction is derived automatically from the transaction type.",
    },
    {
      icon: "fa-file-lines",
      title: "Reports",
      body: "Generate printable reports by category — Apartments, Equipment, Financials, or Executive — with a live preview before printing. Report Groups let you bundle any combination of reports under a name you choose; generating a group runs every included report automatically with sensible current-period defaults, skipping only the few that need one specific apartment picked by hand.",
    },
    {
      icon: "fa-box-archive",
      title: "Archived",
      body: "Retired assets, staff, and vendors — filterable by type.",
    },
  ];

  const shortcuts = [
    { keys: "Ctrl/Cmd + K", desc: "Focus the search bar" },
    { keys: "Ctrl/Cmd + N", desc: "Create a new record in the current section" },
    { keys: "Enter / Space", desc: "Open the focused card (keyboard navigation)" },
  ];

  const supportName = escapeHtml(appSettings.fmName || "Facility Operations Management");
  const supportAddr = escapeHtml(appSettings.fmAddress || "");

  document.getElementById("card-grid").innerHTML = `
    <div class="desktop-form-card" style="grid-column:1/-1;">
      <div style="display:grid; grid-template-columns:repeat(auto-fill, minmax(280px, 1fr)); gap:16px; margin-bottom:8px;">
        ${topics
          .map(
            (t) => `<div style="border:2px solid #e4e8ec; border-radius:14px; padding:16px;">
              <div style="display:flex; align-items:center; gap:10px; margin-bottom:8px;">
                <i class="fas ${t.icon}" style="color:var(--blue); font-size:16px;"></i>
                <strong style="font-size:15px;">${escapeHtml(t.title)}</strong>
              </div>
              <p style="margin:0; font-size:13px; line-height:1.5; color:#444;">${t.body}</p>
            </div>`,
          )
          .join("")}
      </div>

      <div style="margin-top:8px; padding-top:20px; border-top:2px dashed var(--border);">
        <label>KEYBOARD SHORTCUTS</label>
        <div style="display:grid; gap:6px; margin-top:6px;">
          ${shortcuts
            .map(
              (s) => `<div style="display:flex; justify-content:space-between; align-items:center; padding:8px 12px; background:#f8f9fa; border-radius:8px;">
                <span style="font-size:13px; color:#444;">${escapeHtml(s.desc)}</span>
                <code style="background:#101820; color:#fff; padding:3px 10px; border-radius:6px; font-size:12px; font-weight:800;">${escapeHtml(s.keys)}</code>
              </div>`,
            )
            .join("")}
        </div>
      </div>

      <div style="margin-top:20px; padding-top:20px; border-top:2px dashed var(--border);">
        <label>NEED FURTHER HELP?</label>
        <p style="margin:6px 0 0; font-size:13px; color:#444;">Contact your facility management team directly:</p>
        <p style="margin:6px 0 0; font-size:14px; font-weight:800;">${supportName}</p>
        ${supportAddr ? `<p style="margin:2px 0 0; font-size:13px; color:var(--muted);">${supportAddr}</p>` : ""}
      </div>
    </div>
  `;
}

function activeCount(records) {
  return (records || []).filter((item) => !isClosedStatus(item.status || item.Status || item.archived || item.Archived)).length;
}

function isClosedStatus(value) {
  const status = String(value || "").toLowerCase();
  return ["closed", "resolved", "complete", "completed", "paid", "archived", "declined", "yes"].includes(status);
}

function statusTone(value) {
  const status = String(value || "").toLowerCase();
  if (["declined", "archived", "closed", "inactive"].includes(status)) return "declined";
  if (["pending", "open", "in progress", "low stock"].includes(status)) return "warning";
  if (["overdue", "urgent"].includes(status)) return "danger";
  return "";
}

function startOfToday() {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  return today;
}

// § MULTI-WINDOW SUPPORT
// Opens a small, independent read-only window with a snapshot of the
// record's fields via the Electron bridge exposed in preload.js. This is
// a point-in-time snapshot, not a live view — intended for quick
// side-by-side reference, not for editing.
function openRecordInNewWindow(view, index) {
  const item = (desktopState.lastRecords || [])[index];
  if (!item) return;

  if (!window.desktopBridge || typeof window.desktopBridge.openRecordWindow !== "function") {
    showToast("Multi-window is only available in the desktop app.", "warning");
    return;
  }

  const model = getCardModel(view, item);
  const rowsHtml = Object.entries(item || {})
    .filter(([, value]) => value !== "" && value !== null && value !== undefined)
    .map(
      ([key, value]) =>
        `<div class="row"><span>${escapeHtml(labelize(key))}</span><strong>${escapeHtml(String(value))}</strong></div>`,
    )
    .join("");

  openSnapshotWindow(model.title, rowsHtml);
}

// Recent windows list (in-memory only, resets on app restart). Lets the
// user reopen a snapshot without re-navigating and re-clicking the card.
const MAX_RECENT_WINDOWS = 8;

function openSnapshotWindow(title, rowsHtml) {
  window.desktopBridge.openRecordWindow(title, rowsHtml);
  desktopState.recentWindows = desktopState.recentWindows || [];
  desktopState.recentWindows.unshift({ title, rowsHtml, ts: Date.now() });
  if (desktopState.recentWindows.length > MAX_RECENT_WINDOWS) {
    desktopState.recentWindows.length = MAX_RECENT_WINDOWS;
  }
  renderRecentWindowsList();
}

function renderRecentWindowsList() {
  const listEl = document.getElementById("recent-windows-list");
  if (!listEl) return;
  const recent = desktopState.recentWindows || [];
  if (recent.length === 0) {
    listEl.innerHTML = `<div style="padding:14px; color:var(--muted); font-size:13px;">No windows opened yet. Use the <i class="fas fa-up-right-from-square"></i> icon on any card.</div>`;
    return;
  }
  listEl.innerHTML = recent
    .map(
      (w, i) =>
        `<button class="recent-window-item" data-action="open-recent-window" data-index="${i}">
          <i class="fas fa-clone"></i>
          <span>${escapeHtml(w.title)}</span>
        </button>`,
    )
    .join("");
}

function setText(id, value) {
  const el = document.getElementById(id);
  if (el) el.textContent = value;
}
