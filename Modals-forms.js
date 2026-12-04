// =========================================================
// MODALS-FORMS.JS — openModal(): all record-type form builders
//                   (apartment, asset, maintenance,
//                   payment, inventory, utility, generator,
//                   staff, vendor)
// Load order: 5th
// Depends on: core.js, init.js, records.js, modals-core.js
// =========================================================

// § ASSET MAINTENANCE HISTORY
// A lightweight append-only log per asset, separate from the asset's own
// lastServiced/nextService fields — this tracks the running history of
// what was actually done, not just the next due date.
// ─────────────────────────────────────────────
let editingMaintenanceLogId = null; // non-null while the mini-form is in "edit" mode

// [FEATURE] Predefined category list for the Inventory module's item
// forms — a dropdown rather than free text, so categories stay
// consistent (matters for filtering/reporting later, and avoids
// "Plumbing" vs "plumbing" vs "Plumbing " variants piling up).
const INVENTORY_CATEGORIES = [
  "Plumbing",
  "Electrical",
  "Cleaning",
  "Painting",
  "Carpentry",
  "Gardening",
  "Security",
  "Safety Equipment",
  "Office Supplies",
  "General",
];

function buildInventoryCategoryOptionsHtml(selectedValue) {
  return INVENTORY_CATEGORIES.map(
    (c) => `<option value="${escapeHtml(c)}" ${selectedValue === c ? "selected" : ""}>${escapeHtml(c)}</option>`,
  ).join("");
}

// [FEATURE] Predefined category list for SHARED Service Charge
// expenses specifically — deliberately not applied to Apartment
// Expense, since per-unit maintenance items ("Plumbing Repair for Unit
// 5") are naturally varied and one-off, while these categories exist
// so Budgets and Recurring Expense Templates can reliably match actual
// spend to a category (that only makes sense for estate-wide,
// recurring-style costs like staff salary or generator diesel).
const SERVICE_CHARGE_CATEGORIES = [
  "Staff Salary",
  "Generator",
  "Electricity Vending",
  "Security",
  "Cleaning",
  "Utilities",
  "Repairs & Maintenance",
  "Insurance",
  "Administrative",
  "Petty Cash Topup",
  "Other",
];

// [FEATURE] Logged as a normal Service Charge expense (debits the
// pool), but automatically creates a Petty Cash INFLOW instead of the
// usual "Pay from Petty Cash" OUTFLOW — this category means the
// opposite kind of transaction: moving money OUT of the pool and INTO
// the till, not paying for something using cash already in the till.
// See logSharedExpense in Code.gs, which checks for this exact string.
const PETTY_CASH_TOPUP_CATEGORY = "Petty Cash Topup";

// [FEATURE] Fixed list for manual Petty Cash outflows — Miscellaneous
// deliberately last, as the catch-all for anything not covered above.
// Entries linked to a Service Charge expense (via "Pay from Petty
// Cash") keep that expense's own category instead of this list, since
// this dropdown is only shown on the standalone Outflow form.
const PETTY_CASH_OUTFLOW_CATEGORIES = [
  "Electricity Vending",
  "Fuel / Diesel",
  "Transport",
  "Repairs & Maintenance",
  "Office Supplies",
  "Refreshments",
  "Miscellaneous",
];

function buildServiceChargeCategoryOptionsHtml(selectedValue) {
  return SERVICE_CHARGE_CATEGORIES.map(
    (c) => `<option value="${escapeHtml(c)}" ${selectedValue === c ? "selected" : ""}>${escapeHtml(c)}</option>`,
  ).join("");
}

function renderAssetMaintenanceHistory(assetTag) {
  const listEl = document.getElementById("assetMaintHistoryList");
  if (!listEl) return;
  const entries = (cache.maintenanceLog || [])
    .filter((l) => l && String(l.assetTag || l.AssetTag || "") === String(assetTag))
    .sort((a, b) => {
      const da = parseToLocalDateObject(a.date || a.Date) || new Date(0);
      const db = parseToLocalDateObject(b.date || b.Date) || new Date(0);
      return db - da;
    });

  if (entries.length === 0) {
    listEl.innerHTML = `<p style="color:var(--muted); font-size:14px; margin:0;">No maintenance history logged yet.</p>`;
    return;
  }

  listEl.innerHTML = entries
    .map((entry) => {
      const cost = entry.cost || entry.Cost;
      const logId = escapeHtml(entry.logId || entry.LogId || "");
      return `<div style="padding:8px 0; border-bottom:1px solid #eee;">
        <div style="display:flex; justify-content:space-between; gap:8px; align-items:flex-start;">
          <strong style="font-size:14px;">${escapeHtml(formatDateForDisplay(entry.date || entry.Date))}</strong>
          <div style="display:flex; align-items:center; gap:10px; flex-shrink:0;">
            ${cost ? `<span style="font-size:13px; font-weight:800; color:var(--muted);">₦${escapeHtml(formatMoney(cost))}</span>` : ""}
            <button type="button" data-modal-action="edit-maintenance-log" data-log-id="${logId}" data-asset-tag="${escapeHtml(assetTag)}" style="background:none; border:0; color:var(--primary); cursor:pointer; font-size:12px; padding:0;" title="Edit"><i class="fas fa-pen"></i></button>
            <button type="button" data-modal-action="delete-maintenance-log" data-log-id="${logId}" data-asset-tag="${escapeHtml(assetTag)}" style="background:none; border:0; color:var(--danger); cursor:pointer; font-size:12px; padding:0;" title="Delete"><i class="fas fa-trash"></i></button>
          </div>
        </div>
        <div style="font-size:14px; color:#333; margin-top:2px;">${escapeHtml(entry.note || entry.Note || "")}</div>
      </div>`;
    })
    .join("");
}

function startEditMaintenanceLogEntry(logId, assetTag) {
  const entry = (cache.maintenanceLog || []).find(
    (l) => l && String(l.logId || l.LogId || "") === String(logId),
  );
  if (!entry) return;

  editingMaintenanceLogId = logId;
  document.getElementById("a_log_date").value = fromSheetDate(entry.date || entry.Date || "");
  document.getElementById("a_log_note").value = entry.note || entry.Note || "";
  document.getElementById("a_log_cost").value = entry.cost || entry.Cost || "";
  const btn = document.getElementById("a_log_add_btn");
  btn.textContent = "Update Entry";
  const cancelBtn = document.getElementById("a_log_cancel_btn");
  if (cancelBtn) cancelBtn.style.display = "inline-block";
}

function cancelEditMaintenanceLogEntry() {
  editingMaintenanceLogId = null;
  document.getElementById("a_log_note").value = "";
  document.getElementById("a_log_cost").value = "";
  document.getElementById("a_log_date").value = new Date().toISOString().split("T")[0];
  const btn = document.getElementById("a_log_add_btn");
  btn.textContent = "Add Entry";
  const cancelBtn = document.getElementById("a_log_cancel_btn");
  if (cancelBtn) cancelBtn.style.display = "none";
}

async function deleteMaintenanceLogEntry(logId, assetTag) {
  if (!confirm("Delete this maintenance log entry? This cannot be undone.")) return;
  try {
    const result = await callApi("deleteMaintenanceLog", { logId });
    if (result && result.status === "error") {
      showToast(result.message || "Could not delete log entry.", "error");
      return;
    }
    cache.maintenanceLog = (cache.maintenanceLog || []).filter(
      (l) => String(l.logId || l.LogId || "") !== String(logId),
    );
    if (editingMaintenanceLogId === logId) cancelEditMaintenanceLogEntry();
    renderAssetMaintenanceHistory(assetTag);
    showToast("Maintenance log entry deleted", "success");
  } catch (e) {
    showToast("Could not delete log entry.", "error");
  }
}

async function addAssetMaintenanceLogEntry(assetTag) {
  const dateEl = document.getElementById("a_log_date");
  const noteEl = document.getElementById("a_log_note");
  const costEl = document.getElementById("a_log_cost");
  const btn = document.getElementById("a_log_add_btn");
  const note = sanitizeInput(noteEl.value);
  if (!dateEl.value || !note) {
    showToast("Date and note are required for a log entry.", "warning");
    return;
  }

  const isEditing = !!editingMaintenanceLogId;
  btn.disabled = true;
  btn.textContent = isEditing ? "Updating..." : "Adding...";
  try {
    const logId = isEditing
      ? editingMaintenanceLogId
      : await generateNextRecordId(
          "MLOG",
          "MaintenanceLog",
          "logId",
          cache.maintenanceLog || [],
        );
    const entry = {
      logId,
      assetTag,
      date: toSheetDate(dateEl.value),
      note,
      cost: costEl.value ? parseFloat(costEl.value) || 0 : "",
    };
    const result = await callApi(isEditing ? "updateMaintenanceLog" : "saveMaintenanceLog", entry);
    if (result && result.status === "error") {
      showToast(result.message || "Could not save log entry.", "error");
      return;
    }
    cache.maintenanceLog = cache.maintenanceLog || [];
    if (isEditing) {
      const idx = cache.maintenanceLog.findIndex(
        (l) => String(l.logId || l.LogId || "") === String(logId),
      );
      if (idx !== -1) cache.maintenanceLog[idx] = entry;
    } else {
      cache.maintenanceLog.push(entry);
    }
    renderAssetMaintenanceHistory(assetTag);
    cancelEditMaintenanceLogEntry();
    showToast(isEditing ? "Maintenance log entry updated" : "Maintenance log entry added", "success");
  } catch (e) {
    showToast("Could not save log entry.", "error");
  } finally {
    btn.disabled = false;
    if (!editingMaintenanceLogId) btn.textContent = "Add Entry";
  }
}

// ─────────────────────────────────────────────
// § MODAL FORMS
//
// submitModalRecord() is the single choke point every submit.onclick
// below routes through instead of calling callApi() directly. It does
// two things none of the 12 handlers below were doing on their own:
//
//   1. [BUG FIX] callApi() resolves normally even when the server
//      rejected the write (e.g. a permission error, an immutable-state
//      error, or the new conflict check below) — it only rejects on a
//      genuine network/JS failure. Every .then() below was written
//      assuming resolution == success, so a server-side rejection was
//      silently swallowed: the modal closed, a false "success" toast
//      showed, and refreshData() then reloaded the OLD unchanged
//      record with no explanation. submitModalRecord() checks
//      result.status itself, shows the real error, and throws so the
//      existing .catch() blocks (which already reset the Save button)
//      fire correctly instead of being skipped.
//
//   2. [FEATURE] Optimistic-concurrency conflict detection. When
//      editing an existing record, it attaches expectedUpdatedAt (the
//      updatedAt value this modal was opened with) to update* calls.
//      The server rejects the write with code:'CONFLICT' if someone
//      else has saved a change to that record since — see Code.gs.
// ─────────────────────────────────────────────
async function submitModalRecord(action, data, sourceRecord, listRefreshKey) {
  if (action.indexOf("update") === 0 && sourceRecord && data.expectedUpdatedAt === undefined) {
    const expected = sourceRecord.updatedAt || sourceRecord.UpdatedAt;
    if (expected) data = { ...data, expectedUpdatedAt: expected };
  }

  const result = await callApi(action, data);

  if (result && result.status === "error") {
    if (result.code === "CONFLICT") {
      showToast(result.message || "This record changed elsewhere. Please reopen it.", "error");
      if (listRefreshKey) refreshData(listRefreshKey);
    } else {
      showToast(result.message || "Save failed.", "error");
    }
    throw new Error(result.message || "Save failed");
  }

  return result;
}

// [FEATURE] Mobile read-only viewer — every "New X"/edit modal in the
// app funnels through this one function regardless of which button
// triggered it (a static "New Contribution" button, a dynamically
// rendered list row's edit action, anything), so blocking here is the
// single chokepoint that catches all of them at once, rather than
// hunting down and hiding dozens of individual buttons across every
// screen (including ones rendered dynamically inside other modals,
// which a purely CSS-based approach would miss). Anything not in this
// allowlist is treated as a write and blocked outright; the allowlist
// itself only needs to name the handful of modals that are actually
// pure viewing/printing, not data entry.
const MOBILE_READONLY_ALLOWED_MODALS = new Set([
  "inventorytimeline", "printinventoryreport", "scapartmentbalance", "reportgroupeditor",
]);

const MOBILE_READONLY_DETAIL_TITLES = {
  apartment: "Apartment Details", asset: "Asset Details", maintenance: "Ticket Details",
  staff: "Staff Details", vendor: "Vendor Details", payment: "Payment Details",
  utility: "Utility Details", generator: "Plant Log Details",
};

// [FEATURE] Fields never worth showing in the generic detail view —
// photos is a raw list of Drive links, not useful as plain text here,
// and notes2 is a secondary/duplicate notes field. Matched
// case-insensitively since the same field can appear under different
// casings on different records (see the dedup step below).
const MOBILE_READONLY_DETAIL_EXCLUDED_FIELDS = new Set(["photos", "notes2"]);

// Substring match, case-insensitive, against the field's own key —
// covers rent/deposit/amount/cost/price/budget/fee/charge across every
// record type this view needs to handle, without hardcoding a
// different field list per type (Apartments' "rent" and
// "serviceChargeDeposit", Payments' "amount", Assets' "cost", a
// Recurring Template's "defaultAmount", etc. all match one of these).
const MOBILE_READONLY_MONEY_KEY_PATTERN = /rent|deposit|amount|cost|price|budget|fee|charge/i;

// [FEATURE] Generic, record-type-agnostic detail view for the mobile
// read-only viewer — every field on the record, label/value, no
// inputs, no save button. Reuses the same "just list every non-empty
// field" approach as desktop's existing multi-window snapshot feature
// (openRecordInNewWindow), since both solve the same underlying
// problem: showing a record's full detail without needing separate,
// hand-built layouts for apartments vs. vendors vs. staff vs. every
// other type this needs to cover.
function showReadOnlyRecordDetails(type, record) {
  const body = document.getElementById("modalBody");
  const submit = document.getElementById("modalSubmit");
  const title = document.getElementById("modalTitle");
  const overlay = document.getElementById("modalOverlay");
  if (!body || !submit || !title || !overlay) return;

  lastFocusedElement = document.activeElement;
  overlay.style.display = "flex";
  void overlay.offsetWidth;
  overlay.classList.add("active");

  title.innerText = MOBILE_READONLY_DETAIL_TITLES[type] || "Record Details";
  submit.style.display = "none";

  // [BUG FIX] Some records carry the same field under more than one
  // casing (e.g. both "type" and "Type" with the same value) — likely
  // left over from records created at different points in the app's
  // history. Left un-deduped, the generic field list below showed
  // both as separate rows. Keeps the first non-empty value seen for
  // each case-insensitive key, in the record's own field order.
  const seen = new Map();
  Object.entries(record || {}).forEach(([key, value]) => {
    if (value === "" || value === null || value === undefined) return;
    const normalizedKey = key.toLowerCase();
    if (MOBILE_READONLY_DETAIL_EXCLUDED_FIELDS.has(normalizedKey)) return;
    if (!seen.has(normalizedKey)) seen.set(normalizedKey, { key, value });
  });

  const rowsHtml = Array.from(seen.values())
    .map(({ key, value }) => {
      let displayValue = String(value);
      if (MOBILE_READONLY_MONEY_KEY_PATTERN.test(key) && !isNaN(parseFloat(value))) {
        displayValue = "₦" + formatMoney(value);
      } else if (/^\d{4}-\d{2}-\d{2}/.test(displayValue)) {
        displayValue = formatDateForDisplay(displayValue);
      }
      return `<div class="form-field span-3" style="display:flex; justify-content:space-between; gap:12px; padding:8px 0; border-bottom:1px solid #eee;">
          <span style="color:var(--muted); font-size:13px;">${escapeHtml(labelize(key))}</span>
          <strong style="text-align:right; word-break:break-word;">${escapeHtml(displayValue)}</strong>
        </div>`;
    })
    .join("");

  body.innerHTML = rowsHtml || `<p style="color:var(--muted);">No details available.</p>`;
}

async function openModal(type, editData = null) {
  if (window.isMobileReadOnly && !MOBILE_READONLY_ALLOWED_MODALS.has(type)) {
    // [FEATURE] Tapping an existing apartment/vendor/staff/etc. row
    // and tapping "New X" both used to funnel through here identically
    // — but only one of them has anything to actually view. editData
    // present means an existing record was tapped (openRecordRow in
    // Records.js always passes the full record it found), so show its
    // fields read-only instead of just refusing outright. No editData
    // means this is a "New X" create attempt, which has nothing to
    // view and stays blocked exactly as before.
    if (editData) {
      showReadOnlyRecordDetails(type, editData);
    } else {
      showToast("This is a read-only view of data from the desktop app. Make changes there instead.", "warning");
    }
    return;
  }

  lastFocusedElement = document.activeElement;
  const body = document.getElementById("modalBody");
  const submit = document.getElementById("modalSubmit");
  const title = document.getElementById("modalTitle");
  const overlay = document.getElementById("modalOverlay");
  const isEdit = !!editData;
  if (!body || !submit || !title || !overlay) return;

  overlay.style.display = "flex";
  void overlay.offsetWidth;
  overlay.classList.add("active");

  body.innerHTML = "";
  submit.disabled = false;
  submit.style.display = "block";
  submit.innerText = isEdit ? "Update" : "Save";
  submit.classList.remove("loading");

  // [FEATURE] One ID per modal session, reused across every retry of
  // this same save (a manual re-click, or the offline sync queue's
  // automatic retry) — callApi attaches it to every write request
  // below. The server checks this before creating a new record, so a
  // save that actually succeeded but lost its response on the way
  // back can be safely retried without producing a duplicate. See
  // requireIdempotent/recordIdempotent in Code.gs for the server side.
  window.currentModalRequestId = `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;

  const ls = 'style="font-size: 19px; padding: 12px; margin-bottom: 6px;"';
  const lbl =
    'style="font-size: 15px; color: var(--text); font-weight:800; display: block; margin-top: 8px; margin-bottom: 2px;"';

  currentModalFiles = [];
  currentAvatarPhoto = "";
  currentSelectedRecord = editData;

  // ── APARTMENT ──
  if (type === "apartment") {
    const currentUnit = getUnitNumber(editData);
    title.innerText = "Unit Profile: " + escapeHtml(currentUnit);
    if (isEdit && (editData.photos || editData.Photos))
      currentModalFiles = String(editData.photos || editData.Photos)
        .split(",")
        .filter(Boolean);
    // The apartment record has its own meterNo field, but it's a
    // separate, one-time-set value from the per-reading meterNo that
    // shows up on Utilities log entries for this unit (those are a
    // different sheet, tied together only by matching apt numbers).
    // If the apartment doesn't have one yet, suggest whatever the most
    // recent electricity log for this unit used, rather than making
    // the admin hunt it down and retype it — still editable either way.
    const suggestedMeterNo =
      editData.meterNo ||
      editData.MeterNo ||
      [...(cache.utilities || [])]
        .filter(
          (u) =>
            u &&
            String(getUnitNumber(u)) === String(currentUnit) &&
            (u.type === "Electricity" || u.Type === "Electricity") &&
            (u.meterNo || u.MeterNo),
        )
        .sort((a, b) => new Date(b.updatedAt || b.date || 0) - new Date(a.updatedAt || a.date || 0))[0]?.meterNo ||
      "";

    // [FEATURE] Suggested weight defaults to a ratio by apartment type
    // (Studio : 1-Bedroom : 2-Bedroom = 1 : 1.25 : 1.5) when nobody's
    // set a custom weight for this unit yet — mirrors
    // getDefaultWeightForType() in Code.gs exactly, so what you see
    // here is what actually gets used if you save it as-is. Still
    // fully editable for a genuine per-unit override.
    // [FEATURE] A unit on Airbnb status doesn't carry a normal annual
    // service charge the way a long-let unit does, so this defaults
    // its weight to 0 rather than guessing a ratio against long-let
    // pricing — adjust on the backend if that's not right for a
    // specific unit. Keyed off Status, not Type: Airbnb is a listing
    // status (a Studio/1-Bed/2-Bed temporarily run as a short-let),
    // not a separate apartment type.
    const getDefaultWeightForType = (type, status) => {
      if (String(status || "").toLowerCase().startsWith("airbnb")) return 0;
      const t = String(type || "").toLowerCase();
      if (t.includes("studio")) return 1;
      if (t.includes("2") && t.includes("bed")) return 1.5;
      if (t.includes("1") && t.includes("bed")) return 1.25;
      return 1;
    };
    const suggestedWeight =
      editData.weight ||
      editData.Weight ||
      getDefaultWeightForType(editData.type || editData.Type, editData.status || editData.Status);

    body.innerHTML = `
      <div class="form-grid-3">
        <div class="form-field"><label ${lbl}>Tenant Name</label><input id="f_tenant" value="${escapeHtml(editData.tenant || editData.Tenant || "")}" ${ls}></div>
        <div class="form-field"><label ${lbl}>Apartment Type</label><input id="f_type" data-apt-protected="1" value="${escapeHtml(editData.type || editData.Type || "Standard")}" disabled ${ls}></div>
        <div class="form-field"><label ${lbl}>Current Rent (₦)</label><input id="f_rent" data-apt-protected="1" disabled type="text" inputmode="numeric" placeholder="Annual rent amount" oninput="maskCurrencyInput(this)" value="${(editData.rent || editData.Rent) ? formatMoney(editData.rent || editData.Rent) : ""}" ${ls}></div>
        <div class="form-field"><label ${lbl}>Service Charge Deposit (₦)</label><input id="f_deposit" data-apt-protected="1" disabled type="text" inputmode="numeric" placeholder="Service charge deposit amount" oninput="maskCurrencyInput(this)" value="${(editData.serviceChargeDeposit || editData.ServiceChargeDeposit) ? formatMoney(editData.serviceChargeDeposit || editData.ServiceChargeDeposit) : ""}" ${ls}></div>
        <div class="form-field"><label ${lbl}>Meter No</label><input id="f_meter" data-apt-protected="1" value="${escapeHtml(suggestedMeterNo)}" disabled ${ls}></div>
        <div class="form-field"><label ${lbl}>Service Charge Weight <span style="font-weight:600; color:var(--muted);">(default: Studio 1 : 1-Bed 1.25 : 2-Bed 1.5)</span></label><input id="f_weight" data-apt-protected="1" type="number" min="0" step="0.05" value="${escapeHtml(String(suggestedWeight))}" disabled ${ls}></div>
        ${window.isMobileReadOnly ? "" : `
        <div class="form-field span-3" id="aptLockBar" style="display:flex; align-items:center; gap:8px; flex-wrap:wrap; padding:8px 10px; border:1px dashed var(--border); border-radius:8px;">
          <i id="aptLockIcon" class="fas fa-lock" style="color:var(--muted);"></i>
          <span id="aptLockText" style="font-size:12px; font-weight:700; color:var(--muted);">Type, rent, deposit, meter no and weight are locked.</span>
          <input id="aptUnlockCode" type="password" autocomplete="off" placeholder="Admin code" style="max-width:170px;" ${ls}>
          <button type="button" id="aptUnlockBtn" class="action-btn" style="width:auto; margin:0;">Unlock</button>
          <span id="aptUnlockMsg" style="font-size:12px; font-weight:700;"></span>
        </div>`}
        <div class="form-field">
          <label ${lbl}>Status State</label>
          <select id="f_status" ${ls}>
            <option value="Occupied" ${String(editData.status || editData.Status) === "Occupied" ? "selected" : ""}>Occupied</option>
            <option value="Vacant" ${String(editData.status || editData.Status) === "Vacant" ? "selected" : ""}>Vacant</option>
            <option value="Common Area" ${String(editData.status || editData.Status) === "Common Area" ? "selected" : ""}>Common Area</option>
            <option value="Airbnb - Occupied" ${String(editData.status || editData.Status) === "Airbnb - Occupied" ? "selected" : ""}>Airbnb - Occupied</option>
            <option value="Airbnb - Vacant" ${String(editData.status || editData.Status) === "Airbnb - Vacant" ? "selected" : ""}>Airbnb - Vacant</option>
          </select>
        </div>
        <div class="form-field"><label ${lbl}>Phone 1</label><input id="f_p1" type="tel" maxlength="11" inputmode="numeric" oninput="this.value=this.value.replace(/[^0-9]/g,'')" value="${escapeHtml(editData.phone1 || editData.Phone1 || "")}" ${ls}></div>
        <div class="form-field"><label ${lbl}>Phone 2</label><input id="f_p2" type="tel" maxlength="11" inputmode="numeric" oninput="this.value=this.value.replace(/[^0-9]/g,'')" value="${escapeHtml(editData.phone2 || editData.Phone2 || "")}" ${ls}></div>
        <div class="form-field"><label ${lbl}>Lease End</label><input id="f_lease" type="date" value="${fromSheetDate(editData.leaseEnd || editData.LeaseEnd)}" ${ls}></div>
        <div class="form-field"><label ${lbl}>Last Inspected</label><input id="f_inspected" type="date" value="${fromSheetDate(editData.inspected || editData.Inspected)}" ${ls}></div>
        <div class="form-field span-3"><label ${lbl}>Notes 1</label><textarea id="f_notes" rows="2" ${ls}>${escapeHtml(editData.notes || editData.Notes || "")}</textarea></div>
        <div class="form-field span-3"><label ${lbl}>Notes 2</label><textarea id="f_notes2" rows="2" ${ls}>${escapeHtml(editData.notes2 || editData.Notes2 || "")}</textarea></div>
        <div class="form-field span-3">
          <label ${lbl}>Form Attachments</label>
          <div id="aptPreviews" class="modal-preview-grid" style="display:none;"></div>
          <label class="icon-upload-label"><i class="fas fa-paperclip"></i><input type="file" id="cameraInput" accept="image/*,application/pdf" style="display:none"></label>
        </div>
      </div>`;
    if (isEdit && currentModalFiles.length > 0)
      populateModalInlineImageGalleryPreviews("aptPreviews");
    document.getElementById("cameraInput").onchange = (e) =>
      processIncomingMultiAttachments(e.target.files, "aptPreviews");
    wireApartmentFieldLock();
    // The weight's displayed suggestion still updates when Status
    // changes (unless a custom weight is set), so switching a unit
    // to/from Airbnb doesn't leave a stale ratio on screen.
    document.getElementById("f_status").addEventListener("change", (e) => {
      const weightInput = document.getElementById("f_weight");
      if (weightInput && !(editData.weight || editData.Weight)) {
        weightInput.value = getDefaultWeightForType(document.getElementById("f_type").value, e.target.value);
      }
    });
    submit.onclick = () => {
      submit.disabled = true;
      submit.classList.add("loading");
      submitModalRecord("updateApartment", {
        apt: currentUnit,
        tenant: sanitizeInput(document.getElementById("f_tenant").value),
        status: document.getElementById("f_status").value,
        rent: document.getElementById("f_rent").value.replace(/,/g, ""),
        serviceChargeDeposit: document.getElementById("f_deposit").value.replace(/,/g, ""),
        meterNo: sanitizeInput(document.getElementById("f_meter").value),
        weight: document.getElementById("f_weight").value,
        phone1: String(document.getElementById("f_p1").value),
        phone2: String(document.getElementById("f_p2").value),
        leaseEnd: toSheetDate(document.getElementById("f_lease").value),
        inspected: toSheetDate(document.getElementById("f_inspected").value),
        notes: sanitizeInput(document.getElementById("f_notes").value),
        notes2: sanitizeInput(document.getElementById("f_notes2").value),
        photos: currentModalFiles.join(","),
        type: document.getElementById("f_type").value,
        oldApt: currentUnit,
      }, editData, "apartments")
        .then(() => {
          closeModal();
          refreshData("apartments");
          showToast("Apartment updated", "success");
        })
        .catch(() => {
          submit.disabled = false;
          submit.classList.remove("loading");
        });
    };
  }

  // ── SERVICE CHARGE: CONTRIBUTION ──
  // Not a "record" in the usual cache/refreshData sense (the Service
  // Charge ledger is deliberately excluded from getAllData — see
  // Code.gs — so staff/viewer accounts never receive it at all). These
  // three branches call the API directly and refresh the dedicated
  // Service Charge section view instead of going through
  // submitModalRecord()'s cache-based flow.
  else if (type === "contribution") {
    title.innerText = "Log Contribution";
    body.innerHTML = `
      <div class="form-field span-3"><label ${lbl}>Apartment</label><select id="sc_apt" ${ls}></select></div>
      <div class="form-field"><label ${lbl}>Amount (₦)</label><input id="sc_amount" type="text" inputmode="numeric" oninput="maskCurrencyInput(this)" ${ls}></div>
      <div class="form-field"><label ${lbl}>Date</label><input id="sc_date" type="date" value="${getLocalDateString()}" ${ls}></div>
      <div class="form-field span-3"><label ${lbl}>Notes (optional)</label><input id="sc_description" ${ls}></div>
    `;
    populateOccupiedUnitDropdown("sc_apt");

    submit.onclick = () => {
      const apt = document.getElementById("sc_apt").value;
      const amount = document.getElementById("sc_amount").value.replace(/,/g, "");
      if (!apt || !amount || Number(amount) <= 0) {
        showToast("Select an apartment and enter a positive amount.", "error");
        return;
      }
      submit.disabled = true;
      submit.classList.add("loading");
      callApi("logContribution", {
        apt,
        amount,
        date: document.getElementById("sc_date").value,
        description: sanitizeInput(document.getElementById("sc_description").value),
      })
        .then((result) => {
          submit.disabled = false;
          submit.classList.remove("loading");
          if (!result || result.status !== "success") {
            showToast((result && result.message) || "Failed to log contribution.", "error");
            return;
          }
          closeModal();
          showToast("Contribution logged.", "success");
          if (result.entry && typeof patchLocalServiceChargeEntries === "function") patchLocalServiceChargeEntries([result.entry]);
          else if (typeof refreshServiceChargeSection === "function") refreshServiceChargeSection();
        })
        .catch(() => {
          submit.disabled = false;
          submit.classList.remove("loading");
        });
    };
  }

  // ── SERVICE CHARGE: EXPENSE (apartment-specific or shared) ──
  // A single form covers both — checking just one apartment debits
  // that unit alone (the weighted split degenerates to 100% of the
  // amount going to whichever one apartment is checked), checking
  // several splits the amount across them by weight. See
  // logSharedExpense in Code.gs.
  else if (type === "sharedexpense") {
    title.innerText = "Log Expense";
    const realApts = (cache.apts || []).filter(
      (a) =>
        a &&
        String(a.type || a.Type || "").toLowerCase() !== "services" &&
        String(a.status || a.Status || "").toLowerCase() === "occupied",
    );
    body.innerHTML = `
      <div class="form-field span-3"><label ${lbl}>Category</label><select id="sc_se_category" ${ls} onchange="const isTopup = this.value === '${PETTY_CASH_TOPUP_CATEGORY}'; document.getElementById('sc_se_petty_cash_field').style.display = isTopup ? 'none' : 'block'; document.getElementById('sc_se_topup_note').style.display = isTopup ? 'block' : 'none'; document.getElementById('sc_se_apt_section').style.display = isTopup ? 'none' : 'block';">${buildServiceChargeCategoryOptionsHtml("")}</select></div>
      <div class="form-field"><label ${lbl}>Total Amount (₦)</label><input id="sc_se_amount" type="text" inputmode="numeric" oninput="maskCurrencyInput(this)" ${ls}></div>
      <div class="form-field"><label ${lbl}>Date</label><input id="sc_se_date" type="date" value="${getLocalDateString()}" ${ls}></div>
      <div class="form-field span-3"><label ${lbl}>Notes (optional)</label><input id="sc_se_description" ${ls}></div>
      <div class="form-field span-3" id="sc_se_petty_cash_field"><label style="display:flex; align-items:center; gap:6px; font-weight:700; cursor:pointer;"><input type="checkbox" id="sc_se_from_petty_cash" style="width:auto;"> Pay from Petty Cash</label></div>
      <div class="form-field span-3" id="sc_se_topup_note" style="display:none; background:#f0f4ff; border:2px solid #c7d2fe; border-radius:10px; padding:10px 14px;">
        <small style="font-weight:700; color:#4f46e5;"><i class="fas fa-diagram-project"></i> This debits the Service Charge pool and credits Petty Cash with the same amount as a single transfer — not split across any apartments.</small>
      </div>
      <div class="form-field span-3" id="sc_se_apt_section">
        <label ${lbl}>Apartments</label>
        <p style="font-size:12px; color:var(--muted); margin:0 0 8px 0;">The amount is split by weight across whichever apartments are checked below — check just one to debit that unit alone.</p>
        <div style="display:flex; gap:8px; margin-bottom:8px;">
          <button type="button" id="sc_se_select_all" style="background:var(--text); color:#fff; border:0; border-radius:6px; padding:6px 12px; font-size:12px; font-weight:700; cursor:pointer;">All</button>
          <button type="button" id="sc_se_select_none" style="background:#f0f0f0; color:#333; border:0; border-radius:6px; padding:6px 12px; font-size:12px; font-weight:700; cursor:pointer;">None</button>
        </div>
        <div style="max-height:220px; overflow-y:auto; border:2px solid var(--border); border-radius:8px; padding:8px 12px;">
          ${realApts
            .map((a) => {
              const unit = getUnitNumber(a);
              return `<label style="display:flex; align-items:center; gap:8px; font-weight:700; padding:5px 0; cursor:pointer;">
                <input type="checkbox" class="sc_se_apt_cb" value="${escapeHtml(unit)}" style="width:auto;">
                Unit ${escapeHtml(unit)}
              </label>`;
            })
            .join("")}
        </div>
      </div>
    `;

    document.getElementById("sc_se_select_all").onclick = () => {
      document.querySelectorAll(".sc_se_apt_cb").forEach((cb) => (cb.checked = true));
    };
    document.getElementById("sc_se_select_none").onclick = () => {
      document.querySelectorAll(".sc_se_apt_cb").forEach((cb) => (cb.checked = false));
    };

    submit.onclick = async () => {
      const amount = document.getElementById("sc_se_amount").value.replace(/,/g, "");
      const category = document.getElementById("sc_se_category").value;
      const isTopup = category === PETTY_CASH_TOPUP_CATEGORY;
      const selectedApts = Array.from(document.querySelectorAll(".sc_se_apt_cb:checked")).map((el) => el.value);
      if (!category || !amount || Number(amount) <= 0) {
        showToast("Enter a category and a positive amount.", "error");
        return;
      }
      if (!isTopup && selectedApts.length === 0) {
        showToast("Select at least one apartment.", "error");
        return;
      }
      submit.disabled = true;
      submit.classList.add("loading");
      // [FEATURE] Full-screen overlay (not just the button spinner) —
      // this can involve several sequential server steps (the expense
      // itself, an optional Petty Cash link, then a full ledger
      // refresh), and without it the screen looked idle in between,
      // inviting a second click or a premature page refresh.
      setGlobalLoading(true, "Saving expense...");
      try {
        const result = await callApi("logSharedExpense", {
          amount,
          category,
          date: document.getElementById("sc_se_date").value,
          description: sanitizeInput(document.getElementById("sc_se_description").value),
          fromPettyCash: isTopup ? false : document.getElementById("sc_se_from_petty_cash").checked,
          selectedApts: isTopup ? [] : selectedApts,
        });
        if (!result || result.status !== "success") {
          showToast((result && result.message) || "Failed to log expense.", "error");
          return;
        }
        if (Array.isArray(result.entries) && typeof patchLocalServiceChargeEntries === "function") {
          patchLocalServiceChargeEntries(result.entries);
          if (result.pettyCashEntry && typeof patchLocalPettyCashEntry === "function") {
            patchLocalPettyCashEntry(result.pettyCashEntry);
          }
        } else if (typeof refreshServiceChargeSection === "function") {
          setGlobalLoading(true, "Refreshing ledger...");
          await refreshServiceChargeSection();
        }
        closeModal();
        showToast(
          isTopup
            ? "Petty Cash topped up."
            : result.splits.length === 1
              ? `Expense logged to Unit ${result.splits[0].apt}.`
              : `Expense split across ${result.splits.length} apartment(s).`,
          "success",
        );
      } finally {
        setGlobalLoading(false);
        submit.disabled = false;
        submit.classList.remove("loading");
      }
    };
  }

  // ── SERVICE CHARGE: BUDGET ──
  // Saving a budget for a category that already has one doesn't
  // overwrite it — it adds a new effective-from entry, so past
  // variance reports still reflect what the budget actually was then.
  else if (type === "servicechargebudget") {
    title.innerText = "Set Category Budget";
    body.innerHTML = `
      <div class="form-field span-3"><label ${lbl}>Category</label><select id="scb_category" ${ls}>${buildServiceChargeCategoryOptionsHtml("")}</select></div>
      <div class="form-field"><label ${lbl}>Monthly Budget (₦)</label><input id="scb_amount" type="text" inputmode="numeric" oninput="maskCurrencyInput(this)" ${ls}></div>
      <div class="form-field"><label ${lbl}>Effective From</label><input id="scb_effective" type="date" value="${getLocalDateString()}" ${ls}></div>
      <p style="font-size:12px; color:var(--muted); grid-column:span 3; margin:0;">This applies as this category's standing monthly budget going forward — it doesn't need to be re-entered every month.</p>
    `;

    submit.onclick = () => {
      const category = document.getElementById("scb_category").value;
      const amount = document.getElementById("scb_amount").value.replace(/,/g, "");
      if (!category || !amount) {
        showToast("Select a category and enter a budget amount.", "error");
        return;
      }
      submit.disabled = true;
      submit.classList.add("loading");
      callApi("saveServiceChargeBudget", {
        category,
        monthlyBudgetAmount: amount,
        effectiveFrom: document.getElementById("scb_effective").value,
      })
        .then((result) => {
          submit.disabled = false;
          submit.classList.remove("loading");
          if (!result || result.status !== "success") {
            showToast((result && result.message) || "Failed to save budget.", "error");
            return;
          }
          closeModal();
          showToast("Budget saved.", "success");
          if (typeof refreshServiceChargeSection === "function") refreshServiceChargeSection();
        })
        .catch(() => {
          submit.disabled = false;
          submit.classList.remove("loading");
        });
    };
  }

  // ── SERVICE CHARGE: RECURRING EXPENSE TEMPLATE ──
  else if (type === "recurringtemplate") {
    title.innerText = isEdit ? "Edit Recurring Expense" : "New Recurring Expense";
    body.innerHTML = `
      <div class="form-field span-3"><label ${lbl}>Category</label><select id="rxt_category" ${ls}>${buildServiceChargeCategoryOptionsHtml(isEdit ? editData.category : "")}</select></div>
      <div class="form-field span-3"><label ${lbl}>Description</label><input id="rxt_description" value="${isEdit ? escapeHtml(editData.description || "") : ""}" placeholder="e.g. Monthly generator diesel" ${ls}></div>
      <div class="form-field"><label ${lbl}>Default Amount (₦)</label><input id="rxt_amount" type="text" inputmode="numeric" oninput="maskCurrencyInput(this)" value="${isEdit ? formatMoney(editData.defaultAmount || 0) : ""}" ${ls}></div>
      <div class="form-field"><label ${lbl}>Day of Month Due</label><input id="rxt_day" type="number" min="1" max="28" value="${isEdit ? escapeHtml(editData.dayOfMonth || 1) : "1"}" ${ls}></div>
      <p style="font-size:12px; color:var(--muted); grid-column:span 3; margin:0;">This won't log anything by itself — it'll show up as "due" on the Service Charge section each month until you confirm it, and you can still adjust the amount at confirmation time.</p>
    `;

    submit.onclick = () => {
      const category = document.getElementById("rxt_category").value;
      const description = sanitizeInput(document.getElementById("rxt_description").value);
      const amount = document.getElementById("rxt_amount").value.replace(/,/g, "");
      if (!category || !description || !amount) {
        showToast("Category, description, and a default amount are required.", "error");
        return;
      }
      const payload = {
        category,
        description,
        defaultAmount: amount,
        dayOfMonth: document.getElementById("rxt_day").value,
      };
      if (isEdit) payload.templateId = editData.templateId;
      submit.disabled = true;
      submit.classList.add("loading");
      callApi(isEdit ? "updateRecurringExpenseTemplate" : "saveRecurringExpenseTemplate", payload)
        .then((result) => {
          submit.disabled = false;
          submit.classList.remove("loading");
          if (!result || result.status !== "success") {
            showToast((result && result.message) || "Failed to save template.", "error");
            return;
          }
          closeModal();
          showToast(isEdit ? "Template updated." : "Recurring expense created.", "success");
          if (typeof refreshServiceChargeSection === "function") refreshServiceChargeSection();
        })
        .catch(() => {
          submit.disabled = false;
          submit.classList.remove("loading");
        });
    };
  }

  // ── SERVICE CHARGE: CONFIRM RECURRING EXPENSE ──
  else if (type === "confirmrecurring") {
    title.innerText = "Confirm Recurring Expense";
    body.innerHTML = `
      <div class="form-field span-3"><label ${lbl}>Category</label><input value="${escapeHtml(editData.category)}" disabled ${ls}></div>
      <div class="form-field span-3"><label ${lbl}>Description</label><input id="cr_description" value="${escapeHtml(editData.description || "")}" ${ls}></div>
      <div class="form-field"><label ${lbl}>Amount (₦)</label><input id="cr_amount" type="text" inputmode="numeric" oninput="maskCurrencyInput(this)" value="${formatMoney(editData.defaultAmount || 0)}" ${ls}></div>
      <div class="form-field"><label ${lbl}>Date</label><input id="cr_date" type="date" value="${getLocalDateString()}" ${ls}></div>
      <div class="form-field span-3"><label style="display:flex; align-items:center; gap:6px; font-weight:700; cursor:pointer;"><input type="checkbox" id="cr_from_petty_cash" style="width:auto;"> Pay from Petty Cash</label></div>
      <p style="font-size:12px; color:var(--muted); grid-column:span 3; margin:0;">Confirming logs this as a normal Shared Expense — split by weight across occupied units, same as logging it manually.</p>
    `;
    submit.innerText = "Confirm & Log";

    submit.onclick = () => {
      const amount = document.getElementById("cr_amount").value.replace(/,/g, "");
      if (!amount || Number(amount) <= 0) {
        showToast("Enter a positive amount.", "error");
        return;
      }
      submit.disabled = true;
      submit.classList.add("loading");
      callApi("confirmRecurringExpense", {
        templateId: editData.templateId,
        amount,
        description: sanitizeInput(document.getElementById("cr_description").value),
        date: document.getElementById("cr_date").value,
        fromPettyCash: document.getElementById("cr_from_petty_cash").checked,
      })
        .then((result) => {
          submit.disabled = false;
          submit.classList.remove("loading");
          if (!result || result.status !== "success") {
            showToast((result && result.message) || "Failed to confirm expense.", "error");
            return;
          }
          closeModal();
          showToast("Recurring expense confirmed and logged.", "success");
          if (typeof refreshServiceChargeSection === "function") refreshServiceChargeSection();
        })
        .catch(() => {
          submit.disabled = false;
          submit.classList.remove("loading");
        });
    };
  }

  // ── REPORT GROUPS: CREATE / EDIT ──
  // Reads ALL_REPORTS_FLAT (Reports.js) so every real report in the
  // app is offered here automatically — nothing to keep in sync by
  // hand when a new report type gets added later.
  // ── SERVICE CHARGE: APARTMENT BALANCE VIEWER (view-only) ──
  // A quick way to check one apartment's own Service Charge standing
  // and full activity without generating a printed report — pick a
  // unit, see its balance and every contribution/expense that's ever
  // touched it, re-rendering live as the selection changes.
  else if (type === "scapartmentbalance") {
    title.innerText = "Apartment Service Charge Balance";
    submit.innerText = "Print Ledger";
    body.innerHTML = `
      <div class="form-field span-3"><label ${lbl}>Select Apartment</label>
        <select id="scab_apt" onchange="renderScApartmentBalanceDetail(this.value)" ${ls}></select>
      </div>
      <div class="form-field span-3" id="scab_detail"></div>
    `;
    populateUnitDropdown("scab_apt");
    setTimeout(() => {
      const sel = document.getElementById("scab_apt");
      if (sel && sel.value) renderScApartmentBalanceDetail(sel.value);
    }, 0);

    submit.onclick = () => {
      printApartmentServiceChargeBalance(document.getElementById("scab_apt")?.value);
    };
  }

  // ── INVENTORY: PRINT REPORT (Tools/Equipment or Consumables, as of a date) ──
  // A single "as of" date covers "monthly", "annual", or any other
  // period — end of this month/year are just quick shortcuts that
  // fill the same date field, since valuing stock only ever needs one
  // cutoff, not a start+end range.
  else if (type === "printinventoryreport") {
    title.innerText = "Print Inventory Report";
    submit.innerText = "Print";
    const today = getLocalDateString();
    body.innerHTML = `
      <div class="form-field span-3"><label ${lbl}>Report</label>
        <select id="pir_type" ${ls}>
          <option value="consumables">Consumables</option>
          <option value="tools">Tools / Equipment</option>
        </select>
      </div>
      <div class="form-field span-3"><label ${lbl}>As Of Date</label>
        <input type="date" id="pir_asof" value="${today}" ${ls}>
      </div>
      <div class="form-field span-3" style="display:flex; gap:8px;">
        <button type="button" id="pir_end_of_month" style="background:#f0f0f0; color:#333; border:0; border-radius:6px; padding:6px 12px; font-size:12px; font-weight:700; cursor:pointer;">End of This Month</button>
        <button type="button" id="pir_end_of_year" style="background:#f0f0f0; color:#333; border:0; border-radius:6px; padding:6px 12px; font-size:12px; font-weight:700; cursor:pointer;">End of This Year</button>
      </div>
    `;
    document.getElementById("pir_end_of_month").onclick = () => {
      const now = new Date();
      const lastDay = new Date(now.getFullYear(), now.getMonth() + 1, 0);
      document.getElementById("pir_asof").value = lastDay.toISOString().split("T")[0];
    };
    document.getElementById("pir_end_of_year").onclick = () => {
      const now = new Date();
      document.getElementById("pir_asof").value = `${now.getFullYear()}-12-31`;
    };

    submit.onclick = async () => {
      const reportType = document.getElementById("pir_type").value;
      const asOfDate = document.getElementById("pir_asof").value;
      if (!asOfDate) {
        showToast("Select an as-of date.", "error");
        return;
      }
      submit.disabled = true;
      submit.classList.add("loading");
      try {
        if (reportType === "consumables") {
          await printConsumablesAsOfDate(asOfDate);
        } else {
          await printToolsAsOfDate(asOfDate);
        }
        closeModal();
      } finally {
        submit.disabled = false;
        submit.classList.remove("loading");
      }
    };
  }

  else if (type === "reportgroupeditor") {
    title.innerText = isEdit ? "Edit Report Group" : "New Report Group";
    const selectedKeys = isEdit ? editData.reportKeys || [] : [];
    const profileLabels = { apartments: "Apartments", equipment: "Equipment", financials: "Financials", executive: "Executive" };
    const byProfile = {};
    ALL_REPORTS_FLAT.forEach((r) => {
      if (!byProfile[r.profile]) byProfile[r.profile] = [];
      byProfile[r.profile].push(r);
    });

    body.innerHTML = `
      <div class="form-field span-3"><label ${lbl}>Group Name</label><input id="rg_name" value="${isEdit ? escapeHtml(editData.name || "") : ""}" placeholder="e.g. Board Meeting Pack" ${ls}></div>
      <div class="form-field span-3">
        ${Object.entries(byProfile)
          .map(
            ([profile, reports]) => `
          <div style="margin-top:10px; font-weight:900; font-size:11px; text-transform:uppercase; color:var(--muted); border-bottom:1px solid #eee; padding-bottom:4px;">${escapeHtml(profileLabels[profile] || profile)}</div>
          ${reports
            .map(
              (r) => `<label style="display:flex; align-items:center; gap:8px; font-weight:700; padding:6px 0; cursor:pointer;">
                <input type="checkbox" class="report-group-cb" value="${escapeHtml(r.key)}" ${selectedKeys.includes(r.key) ? "checked" : ""} style="width:auto;">
                ${escapeHtml(r.label)}${REPORTS_REQUIRING_MANUAL_UNIT.includes(r.key) ? ` <span style="color:var(--muted); font-weight:400; font-size:11px;">(needs a specific apartment — always run manually, even in a group)</span>` : ""}
              </label>`,
            )
            .join("")}
        `,
          )
          .join("")}
      </div>
      <div class="form-field span-3" style="margin-top:4px;">
        <label style="display:flex; align-items:center; gap:8px; font-weight:700; padding:6px 0; cursor:pointer;">
          <input type="checkbox" id="rg_include_apartments" ${isEdit && editData.includeApartmentBreakdowns ? "checked" : ""} style="width:auto;">
          Include a full breakdown page for each occupied apartment in "Service Charge — Overall"
        </label>
      </div>
    `;

    submit.onclick = () => {
      const name = sanitizeInput(document.getElementById("rg_name").value);
      const checked = Array.from(document.querySelectorAll(".report-group-cb:checked")).map((el) => el.value);
      if (!name) {
        showToast("Enter a group name.", "error");
        return;
      }
      if (checked.length === 0) {
        showToast("Select at least one report.", "error");
        return;
      }
      // [BUG FIX] Spread the existing group first. Rebuilding it from
      // just the fields on this form used to drop everything else the
      // group carried: per-report paper orientations, and the
      // `period: "year"` that makes "Yearly Executive Summary" show a
      // year picker (editing it turned it into a monthly group).
      saveReportGroup({
        ...(isEdit ? editData : {}),
        id: isEdit ? editData.id : "group-" + Date.now(),
        name,
        reportKeys: checked,
        includeApartmentBreakdowns: document.getElementById("rg_include_apartments")?.checked === true,
      });
      closeModal();
      showToast(isEdit ? "Group updated." : "Group created.", "success");
      if (typeof renderReportGroupsList === "function") renderReportGroupsList();
    };
  }

  // ── PETTY CASH: INFLOW ──
  else if (type === "pettycashinflow") {
    title.innerText = isEdit ? "Edit Petty Cash Inflow" : "Log Petty Cash Inflow";
    body.innerHTML = `
      <div class="form-field"><label ${lbl}>Amount (₦)</label><input id="pc_in_amount" type="text" inputmode="numeric" oninput="maskCurrencyInput(this)" value="${isEdit ? formatMoney(editData.amount || 0) : ""}" ${ls}></div>
      <div class="form-field"><label ${lbl}>Date</label><input id="pc_in_date" type="date" value="${isEdit && editData.date ? String(editData.date).slice(0, 10) : getLocalDateString()}" ${ls}></div>
      <div class="form-field span-3"><label ${lbl}>Category</label><input id="pc_in_category" placeholder="e.g. Top-up from Estate Account" value="${isEdit ? escapeHtml(editData.category || "") : ""}" ${ls}></div>
      <div class="form-field span-3"><label ${lbl}>Notes (optional)</label><input id="pc_in_description" value="${isEdit ? escapeHtml(editData.description || "") : ""}" ${ls}></div>
    `;

    submit.onclick = () => {
      const amount = document.getElementById("pc_in_amount").value.replace(/,/g, "");
      if (!amount || Number(amount) <= 0) {
        showToast("Enter a positive amount.", "error");
        return;
      }
      const payload = {
        amount,
        date: document.getElementById("pc_in_date").value,
        category: sanitizeInput(document.getElementById("pc_in_category").value) || "Inflow",
        description: sanitizeInput(document.getElementById("pc_in_description").value),
      };
      if (isEdit) payload.entryId = editData.entryId;
      submit.disabled = true;
      submit.classList.add("loading");
      callApi(isEdit ? "updatePettyCashEntry" : "logPettyCashInflow", payload)
        .then((result) => {
          submit.disabled = false;
          submit.classList.remove("loading");
          if (!result || result.status !== "success") {
            showToast((result && result.message) || "Failed to save entry.", "error");
            return;
          }
          closeModal();
          showToast(isEdit ? "Entry updated." : "Petty cash inflow logged.", "success");
          if (result.entry && typeof patchLocalPettyCashEntry === "function") patchLocalPettyCashEntry(result.entry);
          else if (typeof refreshPettyCashSection === "function") refreshPettyCashSection();
        })
        .catch(() => {
          submit.disabled = false;
          submit.classList.remove("loading");
        });
    };
  }

  // ── PETTY CASH: OUTFLOW ──
  else if (type === "pettycashoutflow") {
    title.innerText = isEdit ? "Edit Petty Cash Outflow" : "Log Petty Cash Outflow";
    body.innerHTML = `
      <div class="form-field"><label ${lbl}>Amount (₦)</label><input id="pc_out_amount" type="text" inputmode="numeric" oninput="maskCurrencyInput(this)" value="${isEdit ? formatMoney(editData.amount || 0) : ""}" ${ls}></div>
      <div class="form-field"><label ${lbl}>Date</label><input id="pc_out_date" type="date" value="${isEdit && editData.date ? String(editData.date).slice(0, 10) : getLocalDateString()}" ${ls}></div>
      <div class="form-field"><label ${lbl}>Category</label><select id="pc_out_category" ${ls}>${PETTY_CASH_OUTFLOW_CATEGORIES.map((c) => `<option value="${escapeHtml(c)}" ${isEdit && editData.category === c ? "selected" : ""}>${escapeHtml(c)}</option>`).join("")}</select></div>
      <div class="form-field"><label ${lbl}>Apartment</label><select id="pc_out_apt" ${ls}></select></div>
      <div class="form-field span-3"><label ${lbl}>Notes (optional)</label><input id="pc_out_description" value="${isEdit ? escapeHtml(editData.description || "") : ""}" ${ls}></div>
    `;
    populateUnitDropdown("pc_out_apt", isEdit ? editData.apt : "");
    // [FEATURE] Apartment is required for an outflow — "Shared" (a
    // general/estate-wide expense not tied to one unit) replaces the
    // usual blank "-- Choose Unit --" placeholder as the first, default
    // option, rather than leaving the field blank/optional.
    const pcOutAptSelect = document.getElementById("pc_out_apt");
    if (pcOutAptSelect && pcOutAptSelect.options.length > 0) {
      pcOutAptSelect.options[0].value = "Shared";
      pcOutAptSelect.options[0].textContent = "Shared";
      if (isEdit && (!editData.apt || editData.apt === "Shared")) pcOutAptSelect.value = "Shared";
    }

    submit.onclick = () => {
      const amount = document.getElementById("pc_out_amount").value.replace(/,/g, "");
      const apt = document.getElementById("pc_out_apt").value;
      if (!apt) {
        showToast("Select an apartment (or Shared).", "error");
        return;
      }
      if (!amount || Number(amount) <= 0) {
        showToast("Enter a positive amount.", "error");
        return;
      }
      const payload = {
        amount,
        date: document.getElementById("pc_out_date").value,
        category: sanitizeInput(document.getElementById("pc_out_category").value) || "Outflow",
        apt,
        description: sanitizeInput(document.getElementById("pc_out_description").value),
      };
      if (isEdit) payload.entryId = editData.entryId;
      submit.disabled = true;
      submit.classList.add("loading");
      callApi(isEdit ? "updatePettyCashEntry" : "logPettyCashOutflow", payload)
        .then((result) => {
          submit.disabled = false;
          submit.classList.remove("loading");
          if (!result || result.status !== "success") {
            showToast((result && result.message) || "Failed to save entry.", "error");
            return;
          }
          closeModal();
          showToast(isEdit ? "Entry updated." : "Petty cash outflow logged.", "success");
          if (result.entry && typeof patchLocalPettyCashEntry === "function") patchLocalPettyCashEntry(result.entry);
          else if (typeof refreshPettyCashSection === "function") refreshPettyCashSection();
        })
        .catch(() => {
          submit.disabled = false;
          submit.classList.remove("loading");
        });
    };
  }

  // ── ENERGY LEDGER ──
  // Direction (inflow/outflow) is derived from the transaction type
  // server-side, not sent from here — the dropdown only ever offers
  // valid type values, so there's nothing to get inconsistent.
  else if (type === "energytransaction") {
    title.innerText = isEdit ? "Edit Energy Transaction" : "Log Energy Transaction";
    const types = ["Energy Remittance", "Diesel Purchase", "EKEDC Payments"];
    body.innerHTML = `
      <div class="form-field span-3"><label ${lbl}>Transaction Type</label>
        <select id="en_type" ${ls}>
          ${types.map((t) => `<option value="${escapeHtml(t)}" ${isEdit && editData.type === t ? "selected" : ""}>${escapeHtml(t)}</option>`).join("")}
        </select>
      </div>
      <div class="form-field"><label ${lbl}>Amount (₦)</label><input id="en_amount" type="text" inputmode="numeric" oninput="maskCurrencyInput(this)" value="${isEdit ? formatMoney(editData.amount || 0) : ""}" ${ls}></div>
      <div class="form-field"><label ${lbl}>Date</label><input id="en_date" type="date" value="${isEdit && editData.date ? String(editData.date).slice(0, 10) : getLocalDateString()}" ${ls}></div>
      <div class="form-field span-3"><label ${lbl}>Notes (optional)</label><input id="en_description" value="${isEdit ? escapeHtml(editData.description || "") : ""}" ${ls}></div>
    `;

    submit.onclick = () => {
      const amount = document.getElementById("en_amount").value.replace(/,/g, "");
      if (!amount || Number(amount) <= 0) {
        showToast("Enter a positive amount.", "error");
        return;
      }
      const payload = {
        type: document.getElementById("en_type").value,
        amount,
        date: document.getElementById("en_date").value,
        description: sanitizeInput(document.getElementById("en_description").value),
      };
      if (isEdit) payload.entryId = editData.entryId;
      submit.disabled = true;
      submit.classList.add("loading");
      callApi(isEdit ? "updateEnergyEntry" : "logEnergyTransaction", payload)
        .then((result) => {
          submit.disabled = false;
          submit.classList.remove("loading");
          if (!result || result.status !== "success") {
            showToast((result && result.message) || "Failed to save entry.", "error");
            return;
          }
          closeModal();
          showToast(isEdit ? "Entry updated." : "Transaction logged.", "success");
          if (result.entry && typeof patchLocalEnergyEntry === "function") patchLocalEnergyEntry(result.entry);
          else if (typeof refreshEnergySection === "function") refreshEnergySection();
        })
        .catch(() => {
          submit.disabled = false;
          submit.classList.remove("loading");
        });
    };
  }

  // ── ASSET ──
  else if (type === "asset") {
    const uniqueTag = isEdit
      ? editData.tag || editData.Tag
      : await generateNextRecordId("AST", "Assets", "tag", cache.assets || []);
    title.innerText = isEdit ? "Update Asset" : "Register Facility Asset";
    if (isEdit && (editData.photos || editData.Photos))
      currentModalFiles = String(editData.photos || editData.Photos)
        .split(",")
        .filter(Boolean);

    let defaultInterval = "30";
    if (isEdit) {
      const lsN = fromSheetDate(
        editData.lastServiced || editData.LastServiced || "",
      );
      const nsN = fromSheetDate(
        editData.nextService || editData.NextService || "",
      );
      if (lsN && nsN) {
        const dDays = Math.ceil(
          Math.abs(new Date(nsN) - new Date(lsN)) / (1000 * 60 * 60 * 24),
        );
        defaultInterval = String(
          [30, 60, 90, 120, 150, 180].reduce((prev, curr) =>
            Math.abs(curr - dDays) < Math.abs(prev - dDays) ? curr : prev,
          ),
        );
      }
    }

    body.innerHTML = `
      <label ${lbl}>Asset Tag</label><input type="text" value="${escapeHtml(uniqueTag)}" disabled ${ls} style="background:#e9ecef; font-weight:900;">
      <label ${lbl}>Unit Connection</label><select id="a_apt" ${ls}></select>
      <label ${lbl}>Category Class Type</label><input id="a_type" value="${isEdit ? escapeHtml(editData.type || editData.Type) : ""}" ${ls}>
      <label ${lbl}>Functional Status</label>
      <select id="a_status" ${ls}>
        ${["Operational", "Faulty", "Under Repair", "Archived"].map((s) => `<option value="${s}" ${isEdit && String(editData.status || editData.Status) === s ? "selected" : ""}>${s}</option>`).join("")}
      </select>
      <label ${lbl}>Specs / Config Profile</label><input id="a_specs" value="${isEdit ? escapeHtml(editData.specs || editData.Specs) : ""}" ${ls}>
      <label ${lbl}>Internal Placement Area</label><input id="a_loc" value="${isEdit ? escapeHtml(editData.loc || editData.Loc) : ""}" ${ls}>
      <label ${lbl}>Last Serviced Date</label><input id="a_serviced" type="date" value="${isEdit ? fromSheetDate(editData.lastServiced || editData.LastServiced) : ""}" ${ls}>
      <label ${lbl}>Last Inspected Date</label><input id="a_inspected" type="date" value="${isEdit ? fromSheetDate(editData.lastInspected || editData.LastInspected) : ""}" ${ls}>
      <label ${lbl}>Next PM Due In</label>
      <select id="a_nextServiceInterval" ${ls}>
        ${[30, 60, 90, 120, 150, 180].map((d) => `<option value="${d}" ${defaultInterval === String(d) ? "selected" : ""}>${d} days</option>`).join("")}
      </select>
      <label ${lbl}>Notes</label><textarea id="a_notes" rows="2" ${ls}>${isEdit ? escapeHtml(editData.notes || editData.Notes) : ""}</textarea>
      <label ${lbl}>Form Attachments</label>
      <div id="assetPreviews" class="modal-preview-grid" style="display:none;"></div>
      <label class="icon-upload-label"><i class="fas fa-paperclip"></i><input type="file" id="assetCameraInput" accept="image/*,application/pdf" style="display:none"></label>
      ${
        isEdit
          ? `<div style="margin-top:18px; padding-top:14px; border-top:2px dashed var(--border);">
        <label ${lbl}>Maintenance History</label>
        <div id="assetMaintHistoryList" style="max-height:220px; overflow-y:auto; margin-bottom:10px;"></div>
        <div style="display:flex; gap:6px; flex-wrap:wrap; align-items:flex-end;">
          <div style="flex:1; min-width:130px;"><label style="font-size:12px; font-weight:800; margin:0 0 2px;">Date</label><input id="a_log_date" type="date" value="${new Date().toISOString().split("T")[0]}" style="margin:0; font-size:15px; padding:8px;"></div>
          <div style="flex:2; min-width:160px;"><label style="font-size:12px; font-weight:800; margin:0 0 2px;">Note</label><input id="a_log_note" type="text" placeholder="e.g. Replaced compressor belt" style="margin:0; font-size:15px; padding:8px;"></div>
          <div style="flex:1; min-width:90px;"><label style="font-size:12px; font-weight:800; margin:0 0 2px;">Cost (₦)</label><input id="a_log_cost" type="number" placeholder="Optional" style="margin:0; font-size:15px; padding:8px;"></div>
          <button id="a_log_add_btn" type="button" style="background:var(--primary); color:#fff; border:0; border-radius:8px; padding:9px 14px; font-weight:800; cursor:pointer; white-space:nowrap;">Add Entry</button>
          <button id="a_log_cancel_btn" type="button" data-modal-action="cancel-edit-maintenance-log" style="display:none; background:#e9ecef; color:#333; border:0; border-radius:8px; padding:9px 14px; font-weight:800; cursor:pointer; white-space:nowrap;">Cancel</button>
        </div>
      </div>`
          : ""
      }`;
    populateUnitDropdown("a_apt", isEdit ? getUnitNumber(editData) : "");
    if (isEdit && currentModalFiles.length > 0)
      populateModalInlineImageGalleryPreviews("assetPreviews");
    document.getElementById("assetCameraInput").onchange = (e) =>
      processIncomingMultiAttachments(e.target.files, "assetPreviews");
    if (isEdit) {
      editingMaintenanceLogId = null;
      renderAssetMaintenanceHistory(uniqueTag);
      document.getElementById("a_log_add_btn").onclick = () =>
        addAssetMaintenanceLogEntry(uniqueTag);
    }
    submit.onclick = () => {
      submit.disabled = true;
      submit.classList.add("loading");
      const lastServicedVal = document.getElementById("a_serviced").value;
      let calculatedNextServiceStr = "";
      if (lastServicedVal) {
        const [y, m, d] = lastServicedVal.split("-");
        const dt = new Date(y, m - 1, d);
        dt.setDate(
          dt.getDate() +
            (parseInt(
              document.getElementById("a_nextServiceInterval").value,
              10,
            ) || 30),
        );
        const pad = (n) => String(n).padStart(2, "0");
        calculatedNextServiceStr = `${pad(dt.getDate())}/${pad(dt.getMonth() + 1)}/${dt.getFullYear()}`;
      }
      submitModalRecord(isEdit ? "updateAsset" : "saveAsset", {
        tag: uniqueTag,
        apt: document.getElementById("a_apt").value,
        type: sanitizeInput(document.getElementById("a_type").value),
        status: document.getElementById("a_status").value,
        specs: sanitizeInput(document.getElementById("a_specs").value),
        loc: sanitizeInput(document.getElementById("a_loc").value),
        lastServiced: toSheetDate(lastServicedVal),
        lastInspected: toSheetDate(
          document.getElementById("a_inspected").value,
        ),
        nextService: calculatedNextServiceStr,
        notes: sanitizeInput(document.getElementById("a_notes").value),
        photos: currentModalFiles.join(","),
      }, editData, "assets")
        .then(() => {
          closeModal();
          refreshData("assets");
          showToast(isEdit ? "Asset updated" : "Asset registered", "success");
        })
        .catch(() => {
          submit.disabled = false;
          submit.classList.remove("loading");
        });
    };
  }

  // ── MAINTENANCE TICKET ──
  else if (type === "maintenance") {
    const uniqueId = isEdit
      ? editData.ticketId || editData.TicketId
      : await generateNextRecordId("TKT", "Maintenance", "ticketId", cache.tickets || []);
    title.innerText = isEdit
      ? "Update Maintenance Ticket"
      : "Log Maintenance Ticket";
    if (isEdit && (editData.photos || editData.Photos))
      currentModalFiles = String(editData.photos || editData.Photos)
        .split(",")
        .filter(Boolean);
    body.innerHTML = `
      <label ${lbl}>Ticket ID</label><input value="${escapeHtml(uniqueId)}" disabled ${ls} style="background:#e9ecef; font-weight:900;">
      <label ${lbl}>Target Unit</label><select id="m_apt" ${ls}></select>
      <label ${lbl}>Category</label><input id="m_cat" value="${isEdit ? escapeHtml(editData.category || editData.Category || "") : ""}" placeholder="e.g. Plumbing, Electrical" ${ls}>
      <label ${lbl}>Description</label><textarea id="m_desc" rows="3" ${ls}>${isEdit ? escapeHtml(editData.description || editData.Description || "") : ""}</textarea>
      <label ${lbl}>Status</label>
      <select id="m_status" ${ls}>
        ${["Open", "In Progress", "Resolved"].map((s) => `<option value="${s}" ${isEdit && String(editData.status || "") === s ? "selected" : ""}>${s}</option>`).join("")}
      </select>
      <label ${lbl}>Date Logged</label><input id="m_date" type="date" value="${isEdit ? fromSheetDate(editData.date) : new Date().toISOString().split("T")[0]}" ${ls}>
      <label ${lbl}>Notes</label><textarea id="m_notes" rows="2" ${ls}>${isEdit ? escapeHtml(editData.notes || "") : ""}</textarea>
      <label ${lbl}>Photos</label>
      <div id="maintPreviews" class="modal-preview-grid" style="display:none;"></div>
      <label class="icon-upload-label"><i class="fas fa-camera"></i><input type="file" id="maintCameraInput" accept="image/*" multiple style="display:none"></label>`;
    populateUnitDropdown("m_apt", isEdit ? getUnitNumber(editData) : "");
    if (isEdit && currentModalFiles.length > 0)
      populateModalInlineImageGalleryPreviews("maintPreviews");
    document.getElementById("maintCameraInput").onchange = (e) =>
      processIncomingMultiAttachments(e.target.files, "maintPreviews");
    submit.onclick = () => {
      submit.disabled = true;
      submit.classList.add("loading");
      submitModalRecord(isEdit ? "updateMaintenance" : "saveMaintenance", {
        ticketId: uniqueId,
        apt: document.getElementById("m_apt").value,
        category: sanitizeInput(document.getElementById("m_cat").value),
        description: sanitizeInput(document.getElementById("m_desc").value),
        status: document.getElementById("m_status").value,
        date: toSheetDate(document.getElementById("m_date").value),
        notes: sanitizeInput(document.getElementById("m_notes").value),
        photos: currentModalFiles.join(","),
      }, editData, "maint")
        .then(() => {
          closeModal();
          refreshData("maint");
          showToast(isEdit ? "Ticket updated" : "Ticket logged", "success");
        })
        .catch(() => {
          submit.disabled = false;
          submit.classList.remove("loading");
        });
    };
  }

  // ── PAYMENT (STAGED) ──
  else if (type === "payment") {
    const uniqueId = isEdit
      ? editData.paymentId
      : await generateNextRecordId("PAY", "Payments", "paymentId", cache.payments);
    const isAlreadyPaid =
      isEdit &&
      (String(editData.isPaid || editData.IsPaid || "").toUpperCase() ===
        "TRUE" ||
        editData.isPaid === true ||
        editData.IsPaid === true);
    const dis = isAlreadyPaid ? "disabled" : "";
    title.innerText = isEdit ? "Edit Ledger Record" : "Log Financial Ledger";

    if (isEdit && (editData.attachments || editData.Attachments)) {
      currentModalFiles = String(editData.attachments || editData.Attachments)
        .split(",")
        .filter(Boolean);
    }

    // Initialise stages from existing data or default
    initPaymentStages(
      isEdit ? editData.stages || editData.Stages || null : null,
    );

    // Build party datalists, direction-specific:
    // INFLOW -> Apartments (tenants) only
    // OUTFLOW -> Vendors + Staff only
    let inflowPartyOpts = "";
    (cache.apts || []).forEach((a) => {
      const uNum = getUnitNumber(a);
      if (uNum && String(a.type || "").toLowerCase() !== "services") {
        const label = `Unit ${uNum}${a.tenant ? " - " + a.tenant : ""}`;
        inflowPartyOpts += `<option value="${escapeHtml(label)}">`;
      }
    });
    let outflowPartyOpts = "";
    (cache.vendors || []).forEach((v) => {
      if (isRecordArchived("vendor", v)) return;
      if (v?.company) outflowPartyOpts += `<option value="${escapeHtml(v.company)}">`;
    });
    (cache.staff || []).forEach((s) => {
      if (isRecordArchived("staff", s)) return;
      const sName = s?.name || s?.Name;
      if (sName) outflowPartyOpts += `<option value="${escapeHtml(sName)}">`;
    });

    // Build reference options
    let inflowRefOpts = '<option value="">-- No Linked Unit --</option>';
    (cache.apts || []).forEach((a) => {
      if (!a) return;
      const uNum = getUnitNumber(a);
      if (uNum && String(a.type || "").toLowerCase() !== "services") {
        const val = `Unit ${uNum}`;
        inflowRefOpts += `<option value="${escapeHtml(val)}" ${isEdit && editData.reference === val ? "selected" : ""}>${escapeHtml(val)} - ${escapeHtml(a.tenant || "Vacant")}</option>`;
      }
    });
    // [FEATURE] Outflow payments used to optionally link to an approved
    // Work Order or Expense Request — both features have since been
    // removed, so there's nothing left to link an outflow payment to.
    // Kept as a plain placeholder rather than removing the field
    // entirely, since existing payment records may still have an old
    // reference value worth preserving/displaying.
    const outflowRefOpts = '<option value="">-- No Linked Record --</option>';

    body.innerHTML = `
      <label ${lbl}>Payment ID</label><input type="text" value="${escapeHtml(uniqueId)}" disabled ${ls} style="background:#e9ecef; font-weight:900;">

      <label ${lbl}>Transaction Direction</label>
      <select id="p_direction" ${ls} ${dis}>
        <option value="INFLOW" ${isEdit && (editData.direction || editData.Direction) === "INFLOW" ? "selected" : ""}>INFLOW (+ Receivables)</option>
        <option value="OUTFLOW" ${isEdit && (editData.direction || editData.Direction) === "OUTFLOW" ? "selected" : ""}>OUTFLOW (− Payables)</option>
      </select>

      <label ${lbl}>Party / Payer / Payee</label>
      <input list="party_list" id="p_party" value="${isEdit ? escapeHtml(editData.party || editData.Party || "") : ""}" placeholder="Type or select..." ${ls} ${dis}>
      <datalist id="party_list"></datalist>

      <label ${lbl}>Bank Name</label>
      <input list="bank_list" id="p_bank" type="text" value="${isEdit ? escapeHtml(editData.bank || editData.Bank || "") : ""}" placeholder="e.g. GTBank, Zenith" ${ls} ${dis}>
      <datalist id="bank_list">
        <option value="Access Bank"><option value="First Bank"><option value="GTBank"><option value="Kuda Bank"><option value="Moniepoint"><option value="Opay"><option value="UBA"><option value="Zenith Bank">
      </datalist>

      <label ${lbl}>Account Number (10 Digits)</label>
      <input id="p_account" type="text" inputmode="numeric" maxlength="10" oninput="this.value=this.value.replace(/[^0-9]/g,'')" value="${isEdit ? escapeHtml(editData.account || editData.Account || "") : ""}" placeholder="0123456789" ${ls} ${dis}>

      <label ${lbl}>Linked Record</label>
      <select id="p_reference" ${ls} ${dis}></select>

      <label ${lbl}>Classification Note</label>
      <input id="p_type" value="${isEdit ? escapeHtml(editData.type || editData.Type || "") : ""}" placeholder="e.g. Rent, Vendor Payment" ${ls} ${dis}>

      <label ${lbl}>Reason / Justification</label>
      <textarea id="p_reason" rows="2" placeholder="Describe the transaction..." ${ls} ${dis}>${isEdit ? escapeHtml(editData.reason || editData.Reason || "") : ""}</textarea>

      <label ${lbl}>Date</label>
      <input id="p_date" type="date" value="${isEdit ? fromSheetDate(editData.date || editData.Date) : new Date().toISOString().split("T")[0]}" ${ls} ${dis}>

      <!-- ═══ STAGED PAYMENT SCHEDULE ═══ -->
      <div style="margin:14px 0 4px 0; padding:12px; background:#f0f4ff; border-radius:12px; border:2px solid #c7d2fe;">
        <div style="font-size:12px; font-weight:800; color:#4f46e5; text-transform:uppercase; margin-bottom:8px; letter-spacing:0.5px;">
          <i class="fas fa-layer-group"></i> Contract Payment Schedule
        </div>
        <label ${lbl} style="margin-top:4px;">Total Contract Value (₦)</label>
        <input id="p_total_job" type="number" value="${isEdit ? escapeHtml(editData.totalJobValue || editData.TotalJobValue || "") : ""}" placeholder="Full contract value" ${ls} ${dis} oninput="refreshStagesSummaryOnly()">

        <div id="stages-table-container"></div>

        <label ${lbl}>Payment Request</label>
        <select id="p_payment_request" ${ls} ${dis} onchange="syncPaymentAmountFromRequestSelection()">
          <option value="">-- Select Stage --</option>
        </select>
        <input type="hidden" id="p_amount" value="${isEdit ? escapeHtml(editData.amount || editData.Amount || "") : ""}">
      </div>

      <!-- ═══ CLEARED STATUS ═══ -->
      <div style="margin-top:15px; padding:12px; border:2px solid ${isAlreadyPaid ? "#198754" : "#DEE2E6"}; border-radius:12px; background:${isAlreadyPaid ? "#E8F5E9" : "#F8F9FA"};">
        <label style="display:flex; align-items:center; gap:10px; margin:0; cursor:pointer;">
          <input type="checkbox" id="p_is_paid" style="width:24px; height:24px; margin:0;" ${isAlreadyPaid ? "checked disabled" : !currentUserMeetsRole("manager") ? "disabled" : ""}>
          <span style="color:${isAlreadyPaid ? "#198754" : "#212529"}; font-weight:900; font-size:16px;">
            ${isAlreadyPaid ? '<i class="fas fa-lock"></i> STATUS: PAID & LOCKED' : "MARK AS PAID / CLEARED"}
          </span>
        </label>
        ${isAlreadyPaid ? '<p style="margin:4px 0 0 0; font-size:12px; color:#198754;">This ledger record has been settled and cannot be modified.</p>' : ""}
        ${!isAlreadyPaid && !currentUserMeetsRole("manager") ? '<p style="margin:4px 0 0 0; font-size:12px; color:var(--muted);">Only managers can mark payments as paid.</p>' : ""}
      </div>

      <label ${lbl} style="margin-top:15px;">Supporting Attachments</label>
      <div id="paymentPreviews" class="modal-preview-grid" style="${currentModalFiles.length > 0 ? "" : "display:none;"}"></div>
      ${isAlreadyPaid ? "" : `<label class="icon-upload-label"><i class="fas fa-paperclip"></i><input type="file" id="p_multi_uploader" accept="image/*,application/pdf" multiple style="display:none"></label>`}`;

    if (isAlreadyPaid) {
      submit.style.display = "none";
    } else {
      submit.style.display = "block";
    }

    // Wire reference dropdown
    const pDir = document.getElementById("p_direction");
    const pRef = document.getElementById("p_reference");
    const pPartyList = document.getElementById("party_list");
    const updateRefDropdown = () => {
      pRef.innerHTML = pDir.value === "INFLOW" ? inflowRefOpts : outflowRefOpts;
      pPartyList.innerHTML = pDir.value === "INFLOW" ? inflowPartyOpts : outflowPartyOpts;
    };
    pDir.addEventListener("change", updateRefDropdown);
    updateRefDropdown();

    // Auto-fill bank/account from party selection
    document.getElementById("p_party").addEventListener("change", (e) => {
      const sel = e.target.value.trim();
      if (!sel) return;
      const vendorMatch = cache.vendors.find(
        (v) => v && (v.company || v.Company) === sel,
      );
      if (vendorMatch?.account || vendorMatch?.Account) {
        document.getElementById("p_bank").value =
          vendorMatch.bank || vendorMatch.Bank || "";
        document.getElementById("p_account").value =
          vendorMatch.account || vendorMatch.Account || "";
        return;
      }
      const staffMatch = cache.staff.find(
        (s) => s && (s.name || s.Name) === sel,
      );
      if (staffMatch?.account || staffMatch?.Account) {
        document.getElementById("p_bank").value =
          staffMatch.bank || staffMatch.Bank || "";
        document.getElementById("p_account").value =
          staffMatch.account || staffMatch.Account || "";
      }
    });

    if (isEdit && currentModalFiles.length > 0)
      populateModalInlineImageGalleryPreviews("paymentPreviews");
    const uploader = document.getElementById("p_multi_uploader");
    if (uploader)
      uploader.onchange = (e) =>
        processIncomingMultiAttachments(e.target.files, "paymentPreviews");

    // Render the staged table, then sync the displayed Amount with whichever
    // Payment Request stage is selected (handles pre-filled edit data too)
    setTimeout(() => {
      renderPaymentStagesTable();
      refreshPaymentRequestDropdown(
        isEdit ? editData.paymentRequest || editData.PaymentRequest || "" : "",
      );
      syncPaymentAmountFromRequestSelection();
      setupPaymentRequestAutoUncheck();
    }, 50);

    submit.onclick = () => {
      const requestVal = document.getElementById("p_payment_request").value;
      if (!requestVal) {
        showToast("Please select a Payment Request stage.", "error");
        return;
      }
      const amtVal = document.getElementById("p_amount").value;
      if (!amtVal) {
        showToast(
          `No amount set for "${requestVal}" — add an amount in the Payment Schedule above.`,
          "error",
        );
        return;
      }
      let accVal = document.getElementById("p_account").value;
      if (accVal) accVal = String(accVal).padStart(10, "0");
      if (accVal && accVal.length !== 10) {
        showToast("Account Number must be exactly 10 digits.", "error");
        return;
      }
      if (!validatePaymentStages()) return;
      submit.disabled = true;
      submit.classList.add("loading");
      submitModalRecord(isEdit ? "updatePayment" : "savePayment", {
        paymentId: uniqueId,
        direction: document.getElementById("p_direction").value,
        party: sanitizeInput(document.getElementById("p_party").value),
        bank: sanitizeInput(document.getElementById("p_bank").value),
        account: accVal,
        reference: document.getElementById("p_reference").value,
        type: sanitizeInput(document.getElementById("p_type").value),
        reason: sanitizeInput(document.getElementById("p_reason").value),
        totalJobValue: document.getElementById("p_total_job").value,
        paymentRequest: requestVal,
        amount: amtVal,
        date: toSheetDate(document.getElementById("p_date").value),
        isPaid: document.getElementById("p_is_paid").checked,
        stages: JSON.stringify(paymentStages),

        attachments: currentModalFiles.join(","),
      }, editData, "payments")
        .then(() => {
          closeModal();
          refreshData("payments");
          showToast(isEdit ? "Payment updated" : "Payment saved", "success");
        })
        .catch(() => {
          submit.disabled = false;
          submit.classList.remove("loading");
        });
    };
  }

  // ── INVENTORY: ITEM MASTER (create/edit) ──
  // ── INVENTORY: CONSUMABLE ITEM (create/edit) ──
  else if (type === "inventoryitem") {
    title.innerText = isEdit ? "Edit Consumable Item" : "New Consumable Item";
    body.innerHTML = `
      ${isEdit ? `<div class="form-field span-3"><label ${lbl}>Item Code</label><input value="${escapeHtml(editData.itemCode)}" disabled ${ls}></div>` : ""}
      <div class="form-field"><label ${lbl}>Name</label><input id="ii_name" value="${isEdit ? escapeHtml(editData.name || "") : ""}" placeholder="e.g. PTFE Tape" ${ls}></div>
      <div class="form-field"><label ${lbl}>Category</label>
        <select id="ii_category" ${ls}>${buildInventoryCategoryOptionsHtml(isEdit ? editData.category : "")}</select>
      </div>
      <div class="form-field"><label ${lbl}>Unit</label><input id="ii_unit" value="${isEdit ? escapeHtml(editData.unit || "") : ""}" placeholder="e.g. Roll, Pcs, Litre" ${ls}></div>
      <div class="form-field"><label ${lbl}>Minimum Qty</label><input id="ii_minqty" type="number" min="0" value="${isEdit ? escapeHtml(editData.minQty || 0) : "0"}" ${ls}></div>
      <div class="form-field"><label ${lbl}>Reorder Level</label><input id="ii_reorderlevel" type="number" min="0" value="${isEdit ? escapeHtml(editData.reorderLevel || 0) : "0"}" ${ls}></div>
      <div class="form-field"><label ${lbl}>Reorder Qty</label><input id="ii_reorderqty" type="number" min="0" value="${isEdit ? escapeHtml(editData.reorderQty || 0) : "0"}" ${ls}></div>
      <div class="form-field span-3"><label ${lbl}>Specification</label><input id="ii_spec" value="${isEdit ? escapeHtml(editData.specification || "") : ""}" placeholder='e.g. ½" × 10 m' ${ls}></div>
      <div class="form-field span-3"><label ${lbl}>Status</label>
        <select id="ii_status" ${ls}>
          <option value="Active" ${!isEdit || editData.status === "Active" ? "selected" : ""}>Active</option>
          <option value="Inactive" ${isEdit && editData.status === "Inactive" ? "selected" : ""}>Inactive</option>
        </select>
      </div>
      ${!isEdit ? `<p style="font-size:12px; color:var(--muted); grid-column:span 3; margin:0;">New items start at zero stock — use "Receive Stock" right after creating this to record its first batch.</p>` : ""}
    `;

    submit.onclick = () => {
      const name = sanitizeInput(document.getElementById("ii_name").value);
      if (!name) {
        showToast("Enter an item name.", "error");
        return;
      }
      const payload = {
        name,
        category: document.getElementById("ii_category").value,
        unit: sanitizeInput(document.getElementById("ii_unit").value),
        minQty: document.getElementById("ii_minqty").value,
        reorderLevel: document.getElementById("ii_reorderlevel").value,
        reorderQty: document.getElementById("ii_reorderqty").value,
        specification: sanitizeInput(document.getElementById("ii_spec").value),
        itemType: "consumable",
        status: document.getElementById("ii_status").value,
      };
      if (isEdit) payload.itemCode = editData.itemCode;
      submit.disabled = true;
      submit.classList.add("loading");
      callApi(isEdit ? "updateInventoryItem" : "saveInventoryItem", payload)
        .then((result) => {
          submit.disabled = false;
          submit.classList.remove("loading");
          if (!result || result.status !== "success") {
            showToast((result && result.message) || "Failed to save item.", "error");
            return;
          }
          closeModal();
          showToast(isEdit ? "Item updated." : `Item ${result.itemCode} created.`, "success");
          if (result.item && typeof patchLocalInventoryItem === "function") patchLocalInventoryItem(result.item);
          else if (typeof refreshInventorySection === "function") refreshInventorySection();
        })
        .catch(() => {
          submit.disabled = false;
          submit.classList.remove("loading");
        });
    };
  }

  // ── INVENTORY: TOOL / EQUIPMENT (create/edit) ──
  else if (type === "inventorytool") {
    title.innerText = isEdit ? "Edit Tool / Equipment" : "New Tool / Equipment";
    body.innerHTML = `
      ${isEdit ? `<div class="form-field span-3"><label ${lbl}>Item Code</label><input value="${escapeHtml(editData.itemCode)}" disabled ${ls}></div>` : ""}
      <div class="form-field"><label ${lbl}>Name</label><input id="it_name" value="${isEdit ? escapeHtml(editData.name || "") : ""}" placeholder="e.g. Angle Grinder" ${ls}></div>
      <div class="form-field"><label ${lbl}>Category</label>
        <select id="it_category" ${ls}>${buildInventoryCategoryOptionsHtml(isEdit ? editData.category : "")}</select>
      </div>
      <div class="form-field"><label ${lbl}>Custodian</label>
        <select id="it_custodian" ${ls}></select>
      </div>
      <div class="form-field"><label ${lbl}>Price (₦)</label><input id="it_price" type="text" inputmode="numeric" oninput="maskCurrencyInput(this)" value="${isEdit ? formatMoney(editData.unitCost || 0) : ""}" ${ls}></div>
      <div class="form-field"><label ${lbl}>Purchase Date</label><input id="it_purchasedate" type="date" value="${isEdit && editData.purchaseDate ? String(editData.purchaseDate).slice(0, 10) : ""}" ${ls}></div>
      <div class="form-field"><label ${lbl}>Quantity</label><input id="it_qty" type="number" min="0" value="${isEdit ? escapeHtml(editData.currentQty || 0) : "1"}" ${ls}></div>
      ${
        !isEdit
          ? '<div class="form-field span-3"><label style="display:flex; align-items:center; gap:6px; font-weight:700; cursor:pointer;"><input type="checkbox" id="it_paid_pc" style="width:auto;"> Paid from Petty Cash</label><div style="font-size:11px; color:var(--muted); margin-top:2px;">Records this purchase (price × quantity) as an outflow in the Petty Cash ledger.</div></div>'
          : String(editData.paidFromPettyCash || "").toLowerCase() === "yes"
            ? '<div class="form-field span-3"><label style="display:flex; align-items:center; gap:6px; font-weight:700;"><input type="checkbox" checked disabled style="width:auto;"> Paid from Petty Cash</label><div style="font-size:11px; color:var(--muted); margin-top:2px;">Recorded in the Petty Cash ledger when this item was added.</div></div>'
            : ""
      }
      <div class="form-field span-3"><label ${lbl}>Specification</label><input id="it_spec" value="${isEdit ? escapeHtml(editData.specification || "") : ""}" placeholder="e.g. Model / capacity" ${ls}></div>
      <div class="form-field span-3"><label ${lbl}>Status</label>
        <select id="it_status" ${ls}>
          <option value="Active" ${!isEdit || editData.status === "Active" ? "selected" : ""}>Active</option>
          <option value="Inactive" ${isEdit && editData.status === "Inactive" ? "selected" : ""}>Inactive</option>
        </select>
      </div>
    `;
    const custodianSel = document.getElementById("it_custodian");
    custodianSel.innerHTML = '<option value="">-- Unassigned --</option><option value="Security">Security</option>';
    (cache.staff || []).forEach((s) => {
      if (!s) return;
      const staffName = s.name || s.Name;
      if (!staffName) return;
      // Archived staff can't be newly assigned a tool — but when editing
      // a tool that's ALREADY assigned to someone since archived, keep
      // them listed so the form doesn't silently blank out the custodian.
      if (isRecordArchived("staff", s) && !(isEdit && editData.custodian === staffName)) return;
      const o = document.createElement("option");
      o.value = staffName;
      o.textContent = staffName;
      if (isEdit && editData.custodian === staffName) o.selected = true;
      custodianSel.appendChild(o);
    });
    if (isEdit && editData.custodian === "Security") custodianSel.value = "Security";

    submit.onclick = () => {
      const name = sanitizeInput(document.getElementById("it_name").value);
      if (!name) {
        showToast("Enter a name.", "error");
        return;
      }
      const payload = {
        name,
        category: document.getElementById("it_category").value,
        custodian: document.getElementById("it_custodian").value,
        unitCost: document.getElementById("it_price").value.replace(/,/g, ""),
        purchaseDate: document.getElementById("it_purchasedate").value,
        currentQty: document.getElementById("it_qty").value,
        specification: sanitizeInput(document.getElementById("it_spec").value),
        itemType: "tool",
        status: document.getElementById("it_status").value,
      };
      if (isEdit) payload.itemCode = editData.itemCode;
      else {
        payload.paidFromPettyCash = document.getElementById("it_paid_pc").checked;
        if (payload.paidFromPettyCash && !(Number(payload.unitCost) > 0 && Number(payload.currentQty) > 0)) {
          showToast("Enter a price and a quantity above zero to record this purchase from Petty Cash.", "error");
          return;
        }
      }
      submit.disabled = true;
      submit.classList.add("loading");
      callApi(isEdit ? "updateInventoryItem" : "saveInventoryItem", payload)
        .then((result) => {
          submit.disabled = false;
          submit.classList.remove("loading");
          if (!result || result.status !== "success") {
            showToast((result && result.message) || "Failed to save item.", "error");
            return;
          }
          closeModal();
          showToast(isEdit ? "Updated." : result.pettyCashEntry ? `${result.itemCode} created and recorded in Petty Cash.` : `${result.itemCode} created.`, "success");
          if (result.pettyCashEntry && typeof notePettyCashEntryAdded === "function") notePettyCashEntryAdded(result.pettyCashEntry);
          if (result.item && typeof patchLocalInventoryItem === "function") patchLocalInventoryItem(result.item);
          else if (typeof refreshInventorySection === "function") refreshInventorySection();
        })
        .catch(() => {
          submit.disabled = false;
          submit.classList.remove("loading");
        });
    };
  }

  // ── INVENTORY: RECEIVE STOCK ──
  else if (type === "receivestock") {
    title.innerText = "Receive Stock";
    body.innerHTML = `
      <div class="form-field span-3"><label ${lbl}>Item</label><select id="rs_item" ${ls}></select></div>
      <div class="form-field"><label ${lbl}>Quantity</label><input id="rs_qty" type="number" min="0" step="1" ${ls}></div>
      <div class="form-field"><label ${lbl}>Unit Cost (₦)</label><input id="rs_cost" type="number" min="0" step="0.01" ${ls}></div>
      <div class="form-field"><label ${lbl}>Date</label><input id="rs_date" type="date" value="${getLocalDateString()}" ${ls}></div>
      <div class="form-field"><label ${lbl}>Delivery Note</label><input id="rs_delivery" ${ls}></div>
      <div class="form-field"><label ${lbl}>Invoice Ref</label><input id="rs_invoice" ${ls}></div>
      <div class="form-field"><label ${lbl}>Person Receiving</label><input id="rs_recipient" ${ls}></div>
      <div class="form-field span-3"><label style="display:flex; align-items:center; gap:6px; font-weight:700; cursor:pointer;"><input type="checkbox" id="rs_paid_pc" style="width:auto;"> Paid from Petty Cash</label><div style="font-size:11px; color:var(--muted); margin-top:2px;">Records this purchase (quantity × unit cost) as an outflow in the Petty Cash ledger.</div></div>
    `;
    populateInventoryItemDropdown("rs_item");

    submit.onclick = () => {
      const itemCode = document.getElementById("rs_item").value;
      const qty = document.getElementById("rs_qty").value;
      if (!itemCode || !qty || Number(qty) <= 0) {
        showToast("Select an item and enter a positive quantity.", "error");
        return;
      }
      const paidFromPettyCash = document.getElementById("rs_paid_pc").checked;
      if (paidFromPettyCash && !(Number(document.getElementById("rs_cost").value) > 0)) {
        showToast("Enter a unit cost above zero to record this purchase from Petty Cash.", "error");
        return;
      }
      submit.disabled = true;
      submit.classList.add("loading");
      callApi("receiveStock", {
        itemCode,
        quantity: qty,
        unitCost: document.getElementById("rs_cost").value,
        date: document.getElementById("rs_date").value,
        deliveryNote: sanitizeInput(document.getElementById("rs_delivery").value),
        invoiceRef: sanitizeInput(document.getElementById("rs_invoice").value),
        personReceiving: sanitizeInput(document.getElementById("rs_recipient").value),
        paidFromPettyCash,
      })
        .then((result) => {
          submit.disabled = false;
          submit.classList.remove("loading");
          if (!result || result.status !== "success") {
            showToast((result && result.message) || "Failed to receive stock.", "error");
            return;
          }
          closeModal();
          showToast(result.pettyCashEntry ? "Stock received and recorded in Petty Cash." : "Stock received.", "success");
          if (result.pettyCashEntry && typeof notePettyCashEntryAdded === "function") notePettyCashEntryAdded(result.pettyCashEntry);
          if (typeof refreshInventorySection === "function") refreshInventorySection();
        })
        .catch(() => {
          submit.disabled = false;
          submit.classList.remove("loading");
        });
    };
  }

  // ── INVENTORY: ISSUE STOCK ──
  else if (type === "issuestock") {
    title.innerText = "Issue Stock";
    body.innerHTML = `
      <div class="form-field span-3" style="background:#f0f4ff; border:2px solid #c7d2fe; border-radius:10px; padding:10px 14px; margin-bottom:4px;">
        <small style="font-weight:700; color:#4f46e5;"><i class="fas fa-diagram-project"></i> This item's cost is automatically moved into Service Charge — debited to the chosen apartment, or split by weight across occupied units if issued to Shared.</small>
      </div>
      <div class="form-field span-3"><label ${lbl}>Item</label><select id="is_item" ${ls}></select></div>
      <div class="form-field"><label ${lbl}>Quantity</label><input id="is_qty" type="number" min="0" step="1" ${ls}></div>
      <div class="form-field"><label ${lbl}>Apartment</label><select id="is_apt" ${ls}></select></div>
      <div class="form-field"><label ${lbl}>Date</label><input id="is_date" type="date" value="${getLocalDateString()}" ${ls}></div>
      <div class="form-field"><label ${lbl}>Department</label><input id="is_department" placeholder="e.g. Maintenance" ${ls}></div>
      <div class="form-field"><label ${lbl}>Recipient</label><input id="is_recipient" placeholder="Who is taking this" ${ls}></div>
      <div class="form-field"><label ${lbl}>Maintenance Ticket (optional)</label><input id="is_ticket" ${ls}></div>
      <div class="form-field span-3"><label ${lbl}>Purpose</label><input id="is_purpose" ${ls}></div>
    `;
    populateInventoryItemDropdown("is_item");
    populateUnitDropdown("is_apt");
    const isAptSelect = document.getElementById("is_apt");
    if (isAptSelect && isAptSelect.options.length > 0) {
      isAptSelect.options[0].value = "Shared";
      isAptSelect.options[0].textContent = "Shared / Common Area";
    }

    submit.onclick = () => {
      const itemCode = document.getElementById("is_item").value;
      const qty = document.getElementById("is_qty").value;
      const apt = document.getElementById("is_apt").value;
      if (!itemCode || !qty || Number(qty) <= 0) {
        showToast("Select an item and enter a positive quantity.", "error");
        return;
      }
      if (!apt) {
        showToast("Select an apartment (or Shared).", "error");
        return;
      }
      submit.disabled = true;
      submit.classList.add("loading");
      callApi("issueStock", {
        itemCode,
        quantity: qty,
        apt,
        date: document.getElementById("is_date").value,
        department: sanitizeInput(document.getElementById("is_department").value),
        recipient: sanitizeInput(document.getElementById("is_recipient").value),
        maintenanceTicket: sanitizeInput(document.getElementById("is_ticket").value),
        purpose: sanitizeInput(document.getElementById("is_purpose").value),
      })
        .then((result) => {
          submit.disabled = false;
          submit.classList.remove("loading");
          if (!result || result.status !== "success") {
            showToast((result && result.message) || "Failed to issue stock.", "error");
            return;
          }
          closeModal();
          showToast(
            result.serviceChargeLinked
              ? "Stock issued and cost recorded to Service Charge."
              : "Stock issued. (No Service Charge entry — item has no cost value.)",
            "success",
          );
          if (result.serviceChargeWarning) {
            showToast("Note: " + result.serviceChargeWarning, "warning");
          }
          if (typeof refreshInventorySection === "function") refreshInventorySection();
        })
        .catch(() => {
          submit.disabled = false;
          submit.classList.remove("loading");
        });
    };
  }

  // ── INVENTORY: STOCK ADJUSTMENT ──
  else if (type === "adjuststock") {
    title.innerText = "Stock Adjustment";
    body.innerHTML = `
      <div class="form-field span-3"><label ${lbl}>Item</label><select id="as_item" ${ls}></select></div>
      <div class="form-field"><label ${lbl}>Quantity Adjustment</label><input id="as_delta" type="number" step="0.01" placeholder="e.g. -2 or 5" ${ls}></div>
      <div class="form-field"><label ${lbl}>Date</label><input id="as_date" type="date" value="${getLocalDateString()}" ${ls}></div>
      <div class="form-field"><label ${lbl}>Reason</label>
        <select id="as_reason" ${ls}>
          <option value="Damaged">Damaged</option>
          <option value="Expired">Expired</option>
          <option value="Missing">Missing</option>
          <option value="Counting Error">Counting Error</option>
          <option value="Return">Return</option>
          <option value="Correction">Correction</option>
        </select>
      </div>
      <p style="font-size:12px; color:var(--muted); grid-column:span 3; margin:0;">Use a negative number for a reduction (damaged, expired, missing) and a positive number for an increase (return, correction).</p>
    `;
    populateInventoryItemDropdown("as_item");

    submit.onclick = () => {
      const itemCode = document.getElementById("as_item").value;
      const delta = document.getElementById("as_delta").value;
      if (!itemCode || !delta || Number(delta) === 0) {
        showToast("Select an item and enter a non-zero adjustment.", "error");
        return;
      }
      submit.disabled = true;
      submit.classList.add("loading");
      callApi("adjustStock", {
        itemCode,
        quantityDelta: delta,
        date: document.getElementById("as_date").value,
        reason: document.getElementById("as_reason").value,
      })
        .then((result) => {
          submit.disabled = false;
          submit.classList.remove("loading");
          if (!result || result.status !== "success") {
            showToast((result && result.message) || "Failed to adjust stock.", "error");
            return;
          }
          closeModal();
          showToast("Stock adjusted.", "success");
          if (typeof refreshInventorySection === "function") refreshInventorySection();
        })
        .catch(() => {
          submit.disabled = false;
          submit.classList.remove("loading");
        });
    };
  }

  // ── INVENTORY: MARK AS ORDERED / CANCEL ORDER ──
  // Nothing about quantity or cost changes here — the order hasn't
  // arrived yet. It's cleared automatically the moment Receive Stock
  // runs against this item, or manually via Cancel Order if the
  // purchase falls through before delivery.
  else if (type === "markonorder") {
    const isCancelling = editData && editData.onOrder === "Yes";
    title.innerText = isCancelling ? "Cancel Order" : "Mark as Ordered";
    if (isCancelling) {
      body.innerHTML = `
        <p style="grid-column:span 3; margin:0;">${escapeHtml(editData.name)} is currently marked as On Order (${escapeHtml(editData.onOrderQty || "")} ${escapeHtml(editData.unit || "")}, ordered ${escapeHtml(formatDateForDisplay(editData.onOrderDate))}).</p>
        <p style="grid-column:span 3; margin:8px 0 0 0; color:var(--muted); font-size:13px;">Cancelling clears this status without affecting stock — use this if the order fell through before delivery.</p>
      `;
      submit.innerText = "Cancel Order";
      submit.onclick = () => {
        submit.disabled = true;
        submit.classList.add("loading");
        callApi("cancelOnOrder", { itemCode: editData.itemCode })
          .then((result) => {
            submit.disabled = false;
            submit.classList.remove("loading");
            if (!result || result.status !== "success") {
              showToast((result && result.message) || "Failed to cancel order.", "error");
              return;
            }
            closeModal();
            showToast("Order cancelled.", "success");
            if (typeof refreshInventorySection === "function") refreshInventorySection();
          })
          .catch(() => {
            submit.disabled = false;
            submit.classList.remove("loading");
          });
      };
    } else {
      body.innerHTML = `
        <div class="form-field span-3"><label ${lbl}>Item</label><input value="${escapeHtml(editData.name)} (${escapeHtml(editData.itemCode)})" disabled ${ls}></div>
        <div class="form-field"><label ${lbl}>Quantity Ordered</label><input id="mo_qty" type="number" min="0" step="0.01" value="${escapeHtml(editData.reorderQty || 0)}" ${ls}></div>
        <div class="form-field"><label ${lbl}>Date</label><input id="mo_date" type="date" value="${getLocalDateString()}" ${ls}></div>
      `;
      submit.onclick = () => {
        const qty = document.getElementById("mo_qty").value;
        if (!qty || Number(qty) <= 0) {
          showToast("Enter a positive order quantity.", "error");
          return;
        }
        submit.disabled = true;
        submit.classList.add("loading");
        callApi("markItemOnOrder", {
          itemCode: editData.itemCode,
          quantity: qty,
          date: document.getElementById("mo_date").value,
        })
          .then((result) => {
            submit.disabled = false;
            submit.classList.remove("loading");
            if (!result || result.status !== "success") {
              showToast((result && result.message) || "Failed to mark as ordered.", "error");
              return;
            }
            closeModal();
            showToast("Marked as ordered.", "success");
            if (typeof refreshInventorySection === "function") refreshInventorySection();
          })
          .catch(() => {
            submit.disabled = false;
            submit.classList.remove("loading");
          });
      };
    }
  }

  // ── INVENTORY: ITEM TIMELINE (view-only) ──
  // "The most important screen" per the original spec — every
  // receive/issue/adjustment for one item, chronological, with a
  // running quantity balance after each event.
  else if (type === "inventorytimeline") {
    submit.style.display = "none";
    title.innerText = `${editData.name || ""} — ${editData.itemCode || ""}`;

    const movements = sortByDate(
      (lastFetchedInventoryMovements || []).filter((m) => m && String(m.itemCode) === String(editData.itemCode)),
      "date",
      true,
    );

    let running = 0;
    const withBalance = movements.map((m) => {
      running += Number(m.quantity) || 0;
      return { ...m, runningQty: running };
    });
    const displayRows = [...withBalance].reverse();

    const typeLabels = { receive: "Receive", issue: "Issue", adjustment: "Adjustment" };
    const typeColors = { receive: "#198754", issue: "#dc3545", adjustment: "#fd7e14" };
    const isTool = (editData.itemType || "consumable") === "tool";

    const rowsHtml = displayRows.length
      ? displayRows
          .map((m) => {
            const qtyDisplay = `${Number(m.quantity) >= 0 ? "+" : ""}${m.quantity} ${editData.unit || ""}`;
            let detail = "";
            if (m.movementType === "issue") detail = `${escapeHtml(m.apt || "")}${m.purpose ? " — " + escapeHtml(m.purpose) : ""}`;
            else if (m.movementType === "receive") detail = `${escapeHtml(m.deliveryNote || "")}${m.invoiceRef ? " / " + escapeHtml(m.invoiceRef) : ""}`;
            else if (m.movementType === "adjustment") detail = escapeHtml(m.reason || "");
            return `<div style="display:flex; justify-content:space-between; align-items:center; padding:8px 0; border-bottom:1px solid #eee;">
              <div>
                <span style="background:${typeColors[m.movementType] || "#666"}22; color:${typeColors[m.movementType] || "#666"}; padding:2px 8px; border-radius:10px; font-size:11px; font-weight:800;">${typeLabels[m.movementType] || m.movementType}</span>
                <span style="margin-left:8px; font-size:12px; color:#666;">${escapeHtml(formatDateForDisplay(m.date))}</span>
                ${detail ? `<div style="font-size:12px; color:#666; margin-top:2px;">${detail}</div>` : ""}
              </div>
              <div style="text-align:right;">
                <div style="font-weight:800; color:${Number(m.quantity) >= 0 ? "#198754" : "#dc3545"};">${qtyDisplay}</div>
                <div style="font-size:11px; color:#666;">Balance: ${m.runningQty} ${escapeHtml(editData.unit || "")}</div>
              </div>
            </div>`;
          })
          .join("")
      : `<p style="color:var(--muted); font-size:13px;">No movements recorded yet.</p>`;

    const onOrderBadge = !isTool && editData.onOrder === "Yes"
      ? `<div style="margin-top:6px;"><span style="background:#fff3cd; color:#856404; padding:2px 8px; border-radius:10px; font-size:11px; font-weight:800;">ON ORDER: ${escapeHtml(editData.onOrderQty || "")} ${escapeHtml(editData.unit || "")} (${escapeHtml(formatDateForDisplay(editData.onOrderDate))})</span></div>`
      : "";

    body.innerHTML = `
      <div class="form-field span-3" style="background:#f9f9f9; border-radius:8px; padding:12px; display:flex; justify-content:space-between; align-items:center; gap:10px;">
        <div>
          <strong>Current ${isTool ? "quantity" : "stock"}: ${isTool ? (editData.currentQty || 0) : (editData.currentQty || 0) + " " + escapeHtml(editData.unit || "")}</strong><br>
          ${isTool ? `<span style="font-size:12px; color:#666;">Status: ${escapeHtml(editData.status || "—")}</span><br>` : ""}
          ${!isTool ? `<span style="font-size:12px; color:#666;">Weighted-avg unit cost: ₦${formatMoney(editData.unitCost || 0)}</span>` : `<span style="font-size:12px; color:#666;">Custodian: ${escapeHtml(editData.custodian || "Unassigned")} · Price: ₦${formatMoney(editData.unitCost || 0)}${editData.purchaseDate ? ` · Purchased: ${escapeHtml(formatDateForDisplay(editData.purchaseDate))}` : ""}</span>`}
          ${onOrderBadge}
        </div>
        <div style="display:flex; flex-direction:column; gap:6px; align-items:flex-end;">
          <button type="button" data-modal-action="edit-inventory-item" data-id="${escapeHtml(editData.itemCode)}" style="background:var(--text); color:#fff; border:0; border-radius:6px; padding:6px 12px; font-size:12px; font-weight:700; cursor:pointer; white-space:nowrap;">Edit</button>
          ${!isTool ? `<button type="button" data-modal-action="mark-item-on-order" data-id="${escapeHtml(editData.itemCode)}" style="background:${editData.onOrder === "Yes" ? "#fdecea" : "#fff3cd"}; color:${editData.onOrder === "Yes" ? "#dc3545" : "#856404"}; border:0; border-radius:6px; padding:6px 12px; font-size:12px; font-weight:700; cursor:pointer; white-space:nowrap;">${editData.onOrder === "Yes" ? "Cancel Order" : "Mark as Ordered"}</button>` : ""}
        </div>
      </div>
      <div class="form-field span-3">${rowsHtml}</div>
    `;
  }

  // ── UTILITY ──
  else if (type === "utility") {
    title.innerText = isEdit ? "Update Utility Data" : "Record Utility Data";
    body.innerHTML = `
      <label ${lbl}>Select Asset Unit</label><select id="u_apt" ${ls}></select>
      <label ${lbl}>Utility Profile Class</label>
      <select id="u_type" ${ls}>
        <option value="Electricity" ${isEdit && editData.type === "Electricity" ? "selected" : ""}>Electricity Meter</option>
        <option value="Water" ${isEdit && editData.type === "Water" ? "selected" : ""}>Water Gauge</option>
      </select>
      <label ${lbl}>Meter Box Serial No</label><input id="u_meter" value="${isEdit ? escapeHtml(editData.meterNo || "") : ""}" disabled ${ls}>
      <label ${lbl}>Consumption Meter Reading</label><input id="u_reading" type="number" value="${isEdit ? escapeHtml(editData.reading || "") : ""}" ${ls}>
      <label ${lbl}>Token Purchase Cost (₦)</label><input id="u_amount" type="number" value="${isEdit ? escapeHtml(editData.amount || editData.Amount || "") : ""}" ${ls}>
      <label ${lbl}>Log Notes</label><textarea id="u_notes" rows="2" ${ls}>${isEdit ? escapeHtml(editData.notes || "") : ""}</textarea>`;
    populateUnitDropdown("u_apt", isEdit ? getUnitNumber(editData) : "");
    submit.onclick = () => {
      submit.disabled = true;
      submit.classList.add("loading");
      submitModalRecord(isEdit ? "updateUtility" : "saveUtility", {
        rowId: isEdit ? editData.rowId || editData.id || "" : "",
        apt: document.getElementById("u_apt").value,
        type: document.getElementById("u_type").value,
        meterNo: sanitizeInput(document.getElementById("u_meter").value),
        reading: document.getElementById("u_reading").value,
        amount: document.getElementById("u_amount").value,
        notes: sanitizeInput(document.getElementById("u_notes").value),
        photos: isEdit ? editData.photos || "" : "",
      }, editData, "utilities")
        .then(() => {
          closeModal();
          refreshData("utilities");
          showToast(isEdit ? "Utility updated" : "Utility logged", "success");
        })
        .catch(() => {
          submit.disabled = false;
          submit.classList.remove("loading");
        });
    };
  }

  // ── GENERATOR ──
  else if (type === "generator") {
    title.innerText = isEdit ? "Update Plant Status" : "Log Plant Status";
    body.innerHTML = `
      <label ${lbl}>Select Heavy Plant Machine</label>
      <select id="g_equipment" ${ls}>
        <option value="GENERATOR-1" ${isEdit && String(editData.apt || editData.Apt) === "GENERATOR-1" ? "selected" : ""}>Generator 1 (Main)</option>
        <option value="GENERATOR-2" ${isEdit && String(editData.apt || editData.Apt) === "GENERATOR-2" ? "selected" : ""}>Generator 2 (Backup)</option>
        <option value="DIESEL-TANK" ${isEdit && String(editData.apt || editData.Apt) === "DIESEL-TANK" ? "selected" : ""}>Bulk Diesel Fuel Reservoir</option>
      </select>
      <label ${lbl}>S/N</label><input id="g_sn" value="${isEdit ? escapeHtml(editData.sn || editData.SN || "") : ""}" disabled ${ls}>
      <label ${lbl}>Engine Run Hours Meter</label><input id="g_reading" type="number" step="0.1" value="${isEdit ? escapeHtml(editData.reading || "") : ""}" ${ls}>
      <label ${lbl}>Tank Current Level</label>
      <select id="g_tank" ${ls}>
        ${["Tank Level: Full (100%)", "Tank Level: Half Full (50%)", "Tank Level: Critical (10%)"].map((v) => `<option value="${v}" ${isEdit && editData.meterNo === v ? "selected" : ""}>${v.replace("Tank Level: ", "")}</option>`).join("")}
      </select>
      <label ${lbl}>Diesel Liters Added</label><input id="g_added" type="number" value="${isEdit ? escapeHtml(editData.amount || editData.Amount || "") : ""}" ${ls}>
      <label ${lbl}>Field Observations</label><textarea id="g_notes" rows="2" ${ls}>${isEdit ? escapeHtml(editData.notes || "") : ""}</textarea>`;
    setTimeout(() => {
      const updateSN = () => {
        const eq = document.getElementById("g_equipment").value;
        const snInput = document.getElementById("g_sn");
        if (!snInput) return;
        if (isEdit && editData.sn) {
          snInput.value = editData.sn;
          return;
        }
        if (eq === "GENERATOR-1") snInput.value = "SN-G1-MAIN-101";
        else if (eq === "GENERATOR-2") snInput.value = "SN-G2-STBY-202";
        else if (eq === "DIESEL-TANK") snInput.value = "SN-DT-BULK-303";
      };
      document
        .getElementById("g_equipment")
        .addEventListener("change", updateSN);
      updateSN();
    }, 0);
    submit.onclick = () => {
      submit.disabled = true;
      submit.classList.add("loading");
      submitModalRecord(isEdit ? "updateUtility" : "saveUtility", {
        rowId: isEdit ? editData.rowId || editData.id || "" : "",
        apt: document.getElementById("g_equipment").value,
        type: "Plant Check",
        meterNo: document.getElementById("g_tank").value,
        reading: document.getElementById("g_reading").value,
        amount: document.getElementById("g_added").value || 0,
        notes: sanitizeInput(document.getElementById("g_notes").value),
        photos: isEdit ? editData.photos || "" : "",
        sn: document.getElementById("g_sn").value,
      }, editData, "utilities")
        .then(() => {
          closeModal();
          refreshData("utilities");
          showToast(
            isEdit ? "Plant log updated" : "Plant log saved",
            "success",
          );
        })
        .catch(() => {
          submit.disabled = false;
          submit.classList.remove("loading");
        });
    };
  }

  // ── STAFF ──
  else if (type === "staff") {
    const uniqueId = isEdit
      ? editData.rowId || editData.RowId
      : await generateNextRecordId("STF", "Staff", "rowId", cache.staff);
    title.innerText = "Staff Profile Management";
    currentAvatarPhoto = isEdit ? editData.passport || editData.Passport : "";
    if (isEdit && (editData.attachments || editData.Attachments))
      currentModalFiles = String(editData.attachments || editData.Attachments)
        .split(",")
        .filter(Boolean);
    const avatarSrc = currentAvatarPhoto
      ? getDirectImageUrl(currentAvatarPhoto)
      : "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' width='60' height='60'%3E%3Cpath d='M12 12c2.21 0 4-1.79 4-4s-1.79-4-4-4-4 1.79-4 4 1.79 4 4 4zm0 2c-2.67 0-8 1.34-8 4v2h16v-2c0-2.66-5.33-4-8-4z' fill='%236c757d'/%3E%3C/svg%3E";
    body.innerHTML = `
      <div class="passport-frame-container" style="position:relative;">
        <img id="passport_frame_view" src="${avatarSrc}" style="width:100%; height:100%; object-fit:cover;" alt="Staff photo">
        <label style="position:absolute; bottom:2px; right:2px; background:var(--primary); color:#fff; width:28px; height:28px; border-radius:50%; display:flex; align-items:center; justify-content:center; border:2px solid #fff; cursor:pointer;"><i class="fas fa-camera" style="font-size:12px;"></i><input type="file" id="st_pass_uploader" accept="image/*" capture="environment" style="display:none"></label>
        <div id="p_avatar_remove_btn" data-modal-action="clear-avatar-photo" style="position:absolute; top:2px; right:2px; background:var(--danger); color:white; border:2px solid white; border-radius:50%; width:22px; height:22px; display:${currentAvatarPhoto ? "flex" : "none"}; align-items:center; justify-content:center; font-size:12px; font-weight:900; cursor:pointer; z-index:15;" role="button" aria-label="Remove">&times;</div>
      </div>
      <label ${lbl}>Staff ID</label><input id="st_id" value="${escapeHtml(uniqueId)}" ${ls} ${isEdit ? "disabled" : ""}>
      <label ${lbl}>Full Name</label><input id="st_name" value="${isEdit ? escapeHtml(editData.name || editData.Name) : ""}" ${ls}>
      <label ${lbl}>Address</label><input id="st_address" value="${isEdit ? escapeHtml(editData.address || editData.Address || "") : ""}" ${ls}>
      <label ${lbl}>Role / Specialization</label><input id="st_role" value="${isEdit ? escapeHtml(editData.role || editData.Role) : ""}" ${ls}>
      <label ${lbl}>Phone 1</label><input id="st_p1" type="tel" maxlength="11" inputmode="numeric" oninput="this.value=this.value.replace(/[^0-9]/g,'')" value="${isEdit ? escapeHtml(editData.phone1 || editData.Phone1 || "") : ""}" ${ls}>
      <label ${lbl}>Phone 2</label><input id="st_p2" type="tel" maxlength="11" inputmode="numeric" oninput="this.value=this.value.replace(/[^0-9]/g,'')" value="${isEdit ? escapeHtml(editData.phone2 || editData.Phone2 || "") : ""}" ${ls}>
      <label ${lbl}>Email</label><input id="st_email" type="email" value="${isEdit ? escapeHtml(editData.email || editData.Email || "") : ""}" ${ls}>
      <label ${lbl}>Bank Name</label><input list="bank_list" id="st_bank" value="${isEdit ? escapeHtml(editData.bank || editData.Bank || "") : ""}" placeholder="e.g. GTBank" ${ls}>
      <label ${lbl}>Account Number</label><input id="st_account" type="text" inputmode="numeric" maxlength="10" oninput="this.value=this.value.replace(/[^0-9]/g,'')" value="${isEdit ? escapeHtml(editData.account || editData.Account || "") : ""}" placeholder="10 Digit Account Number" ${ls}>
      <label ${lbl}>Archive State</label>
      <select id="st_archived" ${ls}>
        <option value="No" ${isEdit && String(editData.archived || editData.Archived) === "No" ? "selected" : ""}>Active Member</option>
        <option value="Yes" ${isEdit && String(editData.archived || editData.Archived) === "Yes" ? "selected" : ""}>Archived / Deactivated</option>
      </select>
      <label ${lbl}>Form Attachments</label>
      <div id="stAttachmentsPreviews" class="modal-preview-grid" style="display:none;"></div>
      <label class="icon-upload-label"><i class="fas fa-paperclip"></i><input type="file" id="st_multi_uploader" accept="image/*,application/pdf" multiple style="display:none"></label>`;
    if (isEdit && currentModalFiles.length > 0)
      populateModalInlineImageGalleryPreviews("stAttachmentsPreviews");
    document.getElementById("st_pass_uploader").onchange = (e) => {
      const file = e.target.files[0];
      if (!file) return;
      const r = new FileReader();
      r.onload = async (evt) => {
        let comp = evt.target.result;
        if (file.size > 200 * 1024)
          comp = await compressImageToTargetLimit(evt.target.result, 185000);
        callApi("uploadImage", {
          base64: comp,
          name: "pass_" + uniqueId + ".jpg",
        }).then((res) => {
          if (res?.url) {
            currentAvatarPhoto = res.url;
            document.getElementById("passport_frame_view").src =
              getDirectImageUrl(res.url);
            document.getElementById("p_avatar_remove_btn").style.display =
              "flex";
          }
        });
      };
      r.readAsDataURL(file);
    };
    document.getElementById("st_multi_uploader").onchange = (e) =>
      processIncomingMultiAttachments(e.target.files, "stAttachmentsPreviews");
    submit.onclick = () => {
      const p1 = document.getElementById("st_p1").value;
      const p2 = document.getElementById("st_p2").value;
      if (!p1 || p1.length !== 11) {
        showToast("Phone 1 must be exactly 11 digits.", "error");
        return;
      }
      if (p2 && p2.length !== 11) {
        showToast("Phone 2 must be exactly 11 digits if provided.", "error");
        return;
      }
      submit.disabled = true;
      submit.classList.add("loading");
      submitModalRecord(isEdit ? "updateStaff" : "saveStaff", {
        rowId: document.getElementById("st_id").value,
        name: sanitizeInput(document.getElementById("st_name").value),
        address: sanitizeInput(document.getElementById("st_address").value),
        role: sanitizeInput(document.getElementById("st_role").value),
        phone1: String(p1),
        phone2: String(p2),
        email: sanitizeInput(document.getElementById("st_email").value),
        bank: sanitizeInput(document.getElementById("st_bank").value),
        account: String(document.getElementById("st_account").value).padStart(
          10,
          "0",
        ),
        passport: currentAvatarPhoto,
        attachments: currentModalFiles.join(","),
        archived: document.getElementById("st_archived").value,
      }, editData, "staff")
        .then(() => {
          closeModal();
          refreshData("staff");
          showToast(isEdit ? "Staff updated" : "Staff registered", "success");
        })
        .catch(() => {
          submit.disabled = false;
          submit.classList.remove("loading");
        });
    };
  }

  // ── VENDOR ──
  else if (type === "vendor") {
    const uniqueId = isEdit
      ? editData.rowId || editData.RowId
      : await generateNextRecordId("VND", "Vendors", "rowId", cache.vendors);
    title.innerText = "Vendor SLA Registry Profile";
    currentAvatarPhoto = isEdit ? editData.passport || editData.Passport : "";
    if (isEdit && (editData.attachments || editData.Attachments))
      currentModalFiles = String(editData.attachments || editData.Attachments)
        .split(",")
        .filter(Boolean);
    let vPhone1 = isEdit
      ? String(editData.phone1 || editData.Phone1 || "").replace(/[^0-9]/g, "")
      : "";
    if (vPhone1.length === 10 && !vPhone1.startsWith("0"))
      vPhone1 = "0" + vPhone1;
    let vPhone2 = isEdit
      ? String(editData.phone2 || editData.Phone2 || "").replace(/[^0-9]/g, "")
      : "";
    if (vPhone2.length === 10 && !vPhone2.startsWith("0"))
      vPhone2 = "0" + vPhone2;
    const avatarSrc = currentAvatarPhoto
      ? getDirectImageUrl(currentAvatarPhoto)
      : "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' width='60' height='60'%3E%3Cpath d='M12 12c2.21 0 4-1.79 4-4s-1.79-4-4-4-4 1.79-4 4 1.79 4 4 4zm0 2c-2.67 0-8 1.34-8 4v2h16v-2c0-2.66-5.33-4-8-4z' fill='%236c757d'/%3E%3C/svg%3E";
    body.innerHTML = `
      <div class="passport-frame-container" style="position:relative;">
        <img id="vendor_frame_view" src="${avatarSrc}" style="width:100%; height:100%; object-fit:cover;" alt="Vendor photo">
        <label style="position:absolute; bottom:2px; right:2px; background:var(--primary); color:#fff; width:28px; height:28px; border-radius:50%; display:flex; align-items:center; justify-content:center; border:2px solid #fff; cursor:pointer;"><i class="fas fa-camera" style="font-size:12px;"></i><input type="file" id="v_pass_uploader" accept="image/*" capture="environment" style="display:none"></label>
        <div id="p_avatar_remove_btn" data-modal-action="clear-avatar-photo" style="position:absolute; top:2px; right:2px; background:var(--danger); color:white; border:2px solid white; border-radius:50%; width:22px; height:22px; display:${currentAvatarPhoto ? "flex" : "none"}; align-items:center; justify-content:center; font-size:12px; font-weight:900; cursor:pointer; z-index:15;" role="button" aria-label="Remove">&times;</div>
      </div>
      <label ${lbl}>Vendor ID</label><input id="v_id" value="${escapeHtml(uniqueId)}" ${ls} ${isEdit ? "disabled" : ""}>
      <label ${lbl}>Corporate Entity Name</label><input id="v_company" value="${isEdit ? escapeHtml(editData.company || editData.Company) : ""}" ${ls}>
      <label ${lbl}>Business Address</label><input id="v_address" value="${isEdit ? escapeHtml(editData.address || editData.Address || "") : ""}" ${ls}>
      <label ${lbl}>Trade Domain</label><input id="v_trade" value="${isEdit ? escapeHtml(editData.trade || editData.Trade) : ""}" ${ls}>
      <label ${lbl}>Primary Contact Name</label><input id="v_contact" value="${isEdit ? escapeHtml(editData.contactName || editData.ContactName) : ""}" ${ls}>
      <label ${lbl}>Phone 1</label><input id="v_phone1" type="tel" maxlength="11" inputmode="numeric" oninput="this.value=this.value.replace(/[^0-9]/g,'')" value="${escapeHtml(vPhone1)}" ${ls}>
      <label ${lbl}>Phone 2</label><input id="v_phone2" type="tel" maxlength="11" inputmode="numeric" oninput="this.value=this.value.replace(/[^0-9]/g,'')" value="${escapeHtml(vPhone2)}" ${ls}>
      <label ${lbl}>Corporate Email</label><input id="v_email" type="email" value="${isEdit ? escapeHtml(editData.email || editData.Email || "") : ""}" ${ls}>
      <label ${lbl}>Bank Name</label><input list="bank_list" id="v_bank" value="${isEdit ? escapeHtml(editData.bank || editData.Bank || "") : ""}" placeholder="e.g. Zenith Bank" ${ls}>
      <label ${lbl}>Account Number</label><input id="v_account" type="text" inputmode="numeric" maxlength="10" oninput="this.value=this.value.replace(/[^0-9]/g,'')" value="${isEdit ? escapeHtml(editData.account || editData.Account || "") : ""}" placeholder="10 Digit Account Number" ${ls}>
      <label ${lbl}>SLA Contract Expiration</label><input id="v_end" type="date" value="${isEdit ? fromSheetDate(editData.contractEnd || editData.ContractEnd) : ""}" ${ls}>
      <label ${lbl}>Archive State</label>
      <select id="v_archived" ${ls}>
        <option value="No" ${isEdit && String(editData.archived || editData.Archived) === "No" ? "selected" : ""}>Active Portfolio</option>
        <option value="Yes" ${isEdit && String(editData.archived || editData.Archived) === "Yes" ? "selected" : ""}>Archived</option>
      </select>
      <label ${lbl}>Form Attachments</label>
      <div id="vAttachmentsPreviews" class="modal-preview-grid" style="display:none;"></div>
      <label class="icon-upload-label"><i class="fas fa-paperclip"></i><input type="file" id="v_multi_uploader" accept="image/*,application/pdf" multiple style="display:none"></label>`;
    if (isEdit && currentModalFiles.length > 0)
      populateModalInlineImageGalleryPreviews("vAttachmentsPreviews");
    document.getElementById("v_pass_uploader").onchange = (e) => {
      const file = e.target.files[0];
      if (!file) return;
      const r = new FileReader();
      r.onload = async (evt) => {
        let comp = evt.target.result;
        if (file.size > 200 * 1024)
          comp = await compressImageToTargetLimit(evt.target.result, 185000);
        callApi("uploadImage", {
          base64: comp,
          name: "vpass_" + uniqueId + ".jpg",
        }).then((res) => {
          if (res?.url) {
            currentAvatarPhoto = res.url;
            document.getElementById("vendor_frame_view").src =
              getDirectImageUrl(res.url);
            document.getElementById("p_avatar_remove_btn").style.display =
              "flex";
          }
        });
      };
      r.readAsDataURL(file);
    };
    document.getElementById("v_multi_uploader").onchange = (e) =>
      processIncomingMultiAttachments(e.target.files, "vAttachmentsPreviews");
    submit.onclick = () => {
      const p1 = document.getElementById("v_phone1").value;
      const p2 = document.getElementById("v_phone2").value;
      if (!p1 || p1.length !== 11) {
        showToast("Phone 1 must be exactly 11 digits.", "error");
        return;
      }
      if (p2 && p2.length !== 11) {
        showToast("Phone 2 must be exactly 11 digits if provided.", "error");
        return;
      }
      submit.disabled = true;
      submit.classList.add("loading");
      submitModalRecord(isEdit ? "updateVendor" : "saveVendor", {
        rowId: document.getElementById("v_id").value,
        company: sanitizeInput(document.getElementById("v_company").value),
        address: sanitizeInput(document.getElementById("v_address").value),
        trade: sanitizeInput(document.getElementById("v_trade").value),
        contactName: sanitizeInput(document.getElementById("v_contact").value),
        phone1: String(p1),
        phone2: String(p2),
        email: sanitizeInput(document.getElementById("v_email").value),
        bank: sanitizeInput(document.getElementById("v_bank").value),
        account: String(document.getElementById("v_account").value).padStart(
          10,
          "0",
        ),
        contractEnd: toSheetDate(document.getElementById("v_end").value),
        passport: currentAvatarPhoto,
        attachments: currentModalFiles.join(","),
        archived: document.getElementById("v_archived").value,
      }, editData, "vendors")
        .then(() => {
          closeModal();
          refreshData("vendors");
          showToast(isEdit ? "Vendor updated" : "Vendor registered", "success");
        })
        .catch(() => {
          submit.disabled = false;
          submit.classList.remove("loading");
        });
    };
  }

  // ── APP USER (Manage Users — admin only, enforced server-side
  //    regardless of who can reach this UI; see checkBusinessPermission
  //    in Code.gs. Not a business record, so it doesn't go through
  //    cache/refreshData like everything else — renderUsersList()
  //    below re-fetches the roster directly on success. ──
  else if (type === "user") {
    title.innerText = isEdit ? "Edit User: " + escapeHtml(editData.name) : "New User";
    body.innerHTML = `
      <div class="form-field span-3"><label ${lbl}>Full Name</label><input id="u_name" value="${isEdit ? escapeHtml(editData.name || "") : ""}" ${ls}></div>
      <div class="form-field"><label ${lbl}>Role</label>
        <select id="u_role" ${ls}>
          ${["viewer", "staff", "manager", "admin"]
            .map((r) => `<option value="${r}" ${isEdit && editData.role === r ? "selected" : ""}>${r.charAt(0).toUpperCase() + r.slice(1)}</option>`)
            .join("")}
        </select>
      </div>
      <div class="form-field"><label ${lbl}>Email <span style="font-weight:600; color:var(--muted);">(for the daily digest)</span></label><input id="u_email" type="email" value="${isEdit ? escapeHtml(editData.email || "") : ""}" ${ls}></div>
      ${
        isEdit
          ? `<div class="form-field"><label ${lbl}>Account Status</label>
              <select id="u_active" ${ls}>
                <option value="true" ${editData.active ? "selected" : ""}>Active</option>
                <option value="false" ${!editData.active ? "selected" : ""}>Disabled</option>
              </select>
            </div>`
          : `<div class="form-field"><label ${lbl}>Starting PIN</label><input id="u_pin" type="text" inputmode="numeric" placeholder="At least 4 digits" ${ls}></div>`
      }
    `;

    submit.onclick = () => {
      const name = sanitizeInput(document.getElementById("u_name").value);
      const role = document.getElementById("u_role").value;
      const email = sanitizeInput(document.getElementById("u_email").value);

      if (!name) {
        showToast("Name is required.", "error");
        return;
      }

      const action = isEdit ? "updateUser" : "createUser";
      const payload = isEdit
        ? {
            userId: editData.userId,
            name,
            role,
            email,
            active: document.getElementById("u_active").value === "true",
          }
        : { name, role, email, pin: document.getElementById("u_pin").value.trim() };

      if (!isEdit && payload.pin.length < 4) {
        showToast("Starting PIN must be at least 4 digits.", "error");
        return;
      }

      submit.disabled = true;
      submit.classList.add("loading");
      submitModalRecord(action, payload)
        .then(() => {
          closeModal();
          showToast(isEdit ? "User updated." : "User created.", "success");
          renderUsersList(isDesktopShell() ? "desktop-user-list" : "mobile-user-list");
        })
        .catch(() => {
          submit.disabled = false;
          submit.classList.remove("loading");
        });
    };
  }

  // Focus first input
  setTimeout(() => {
    const firstInput = body.querySelector(
      "input:not([disabled]), select:not([disabled]), textarea:not([disabled])",
    );
    if (firstInput) firstInput.focus();
  }, 100);
}

function closeModal() {
  const overlay = document.getElementById("modalOverlay");
  if (overlay) {
    overlay.classList.remove("active");
    setTimeout(() => {
      overlay.style.display = "none";
      document.getElementById("modalBody").innerHTML = "";
    }, 200);
  }
  window.currentModalRequestId = null;
  if (lastFocusedElement) lastFocusedElement.focus();
  // [BUG FIX] This used to unconditionally call
  // bootstrapDataRegistriesPipeline() — a full reload of all 12 sheets,
  // with its own full-screen "Loading..." overlay — on every single
  // close, including plain Cancel clicks where nothing changed. Every
  // save handler already calls refreshData(listRefreshKey) itself for
  // just the list that actually changed, so this was firing a second,
  // much heavier reload on top of that on every successful save (and a
  // pointless one on every cancel). Given how long a full getAllData
  // can take, that full-screen loader appearing right after the modal
  // closes was easy to mistake for "the dialog didn't close" — the
  // modal really did close instantly; it was just immediately covered.
}

// ─────────────────────────────────────────────

// ─────────────────────────────────────────────
// § APARTMENT FIELD LOCK
// ─────────────────────────────────────────────
// Apartment Type, Rent, Service Charge Deposit, Meter No and Service
// Charge Weight open locked in the edit form so they can't be changed
// by a stray keystroke. They unlock with the app's single admin code —
// the same one set under Settings → Transaction Lock — and only for the
// form that's open; reopening it locks them again.
//
// The code is checked by the desktop backend (verifyAdminCode in
// electron/local-api.js), so it never has to be held or compared here.
// This replaces a first version that kept its own separate code in this
// browser's localStorage; any hash that version left behind is removed
// below so there's only ever one code in the app.
try {
  localStorage.removeItem("facility_pro_apt_unlock_hash");
} catch (err) {
  /* storage unavailable — nothing to clean up */
}

function wireApartmentFieldLock() {
  const btn = document.getElementById("aptUnlockBtn");
  const input = document.getElementById("aptUnlockCode");
  const msg = document.getElementById("aptUnlockMsg");
  if (!btn || !input) return;

  const showMessage = (text, ok) => {
    if (!msg) return;
    msg.textContent = text;
    msg.style.color = ok ? "var(--success)" : "var(--danger)";
  };

  const unlockFields = () => {
    document.querySelectorAll('[data-apt-protected="1"]').forEach((el) => {
      el.disabled = false;
    });
    const icon = document.getElementById("aptLockIcon");
    const text = document.getElementById("aptLockText");
    if (icon) {
      icon.className = "fas fa-lock-open";
      icon.style.color = "var(--success)";
    }
    if (text) text.textContent = "Unlocked for this edit. Reopening the form locks them again.";
    input.style.display = "none";
    btn.style.display = "none";
    showMessage("", true);
  };

  const attemptUnlock = async () => {
    const code = input.value.trim();
    if (!code) {
      showMessage("Enter the admin code.", false);
      return;
    }
    btn.disabled = true;
    try {
      const result = await callApi("verifyAdminCode", { code: code });
      if (result && result.status === "success") {
        unlockFields();
      } else {
        input.value = "";
        showMessage((result && result.message) || "Couldn't check the code.", false);
        input.focus();
      }
    } catch (err) {
      showMessage("Couldn't check the code.", false);
    } finally {
      btn.disabled = false;
    }
  };

  btn.addEventListener("click", attemptUnlock);
  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      attemptUnlock();
    }
  });
}
