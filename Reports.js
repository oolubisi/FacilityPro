// =========================================================
// REPORTS.JS — Reports Engine (profile/layout selectors,
//              report compilers, apartment manifest/dossier)
// Load order: 7th (last)
// Depends on: core.js, init.js, pdf.js (compileAndDownloadUnifiedPDF)
// =========================================================

// § REPORTS ENGINE
// ─────────────────────────────────────────────

// [BUG FIX] #report-onscreen-preview-card only exists in index.html
// (mobile) — desktop.html never had it. Every report generator in this
// file called .style.display on it unguarded, so EVERY report has
// always crashed with "Cannot read properties of null" when run from
// the desktop shell, right after rendering (the report content itself
// still displays; this just throws afterward and pollutes the
// console — but it's still a real bug worth closing everywhere at
// once rather than patching one call site at a time).
function setOnscreenPreviewCardDisplay(value) {
  const el = document.getElementById("report-onscreen-preview-card");
  if (el) el.style.display = value;
}

function initReportsEngine() {
  setGlobalLoading(true, "Loading reports...");
  loadReportDataBundle()
    .then(() => {
      if (cache.apts) sortApartmentsCacheList();
      document.getElementById("rep-profile-selector").value = "";
      document.getElementById("rep-layout-selector").innerHTML =
        "<option value=''>-- Choose Configurations --</option>";
      document.getElementById("rep-dynamic-parameters-frame").innerHTML = "";
      refreshReportPresetSelector();
      renderReportGroupsList();
      setOnscreenPreviewCardDisplay("none");
      setGlobalLoading(false);
    })
    .catch(() => setGlobalLoading(false));
}

async function loadReportDataBundle() {
  const bundled = await callApiStrict("getAllData", {});
  if (bundled && typeof bundled === "object" && !Array.isArray(bundled) && bundled.apartments) {
    cache.apts = Array.isArray(bundled.apartments) ? bundled.apartments : [];
    cache.assets = Array.isArray(bundled.assets) ? bundled.assets : [];
    cache.tickets = Array.isArray(bundled.maintenance) ? bundled.maintenance : [];
    cache.inventory = Array.isArray(bundled.inventory) ? bundled.inventory : [];
    cache.staff = Array.isArray(bundled.staff) ? bundled.staff : [];
    cache.vendors = Array.isArray(bundled.vendors) ? bundled.vendors : [];
    cache.utilities = Array.isArray(bundled.utilities) ? bundled.utilities : [];
    cache.payments = Array.isArray(bundled.payments) ? bundled.payments : [];
    return;
  }
  // [BUG FIX] Sequential, not Promise.all — Apps Script queues
  // simultaneous requests to the same script internally; firing 5 at
  // once meant several sat waiting long enough for their one-time
  // redirect URL to expire, producing 404s that never reached Code.gs
  // at all (see callApiSequential in Core.js).
  const [apts, assets, tickets, utilities, payments] = await callApiSequential([
    ["getApartments", {}],
    ["getAssets", {}],
    ["getMaintenance", {}],
    ["getUtilities", {}],
    ["getPayments", {}],
  ]);
  cache.apts = Array.isArray(apts) ? apts : [];
  cache.assets = Array.isArray(assets) ? assets : [];
  cache.tickets = Array.isArray(tickets) ? tickets : [];
  cache.utilities = Array.isArray(utilities) ? utilities : [];
  cache.payments = Array.isArray(payments) ? payments : [];
}

function getReportPresets() {
  try {
    return JSON.parse(localStorage.getItem("facility_pro_report_presets") || "[]");
  } catch (e) {
    return [];
  }
}

function saveReportPresets(presets) {
  localStorage.setItem("facility_pro_report_presets", JSON.stringify(presets));
}

function collectReportParameters() {
  const params = {};
  document
    .querySelectorAll("#rep-dynamic-parameters-frame input, #rep-dynamic-parameters-frame select")
    .forEach((el) => {
      if (el.id) params[el.id] = el.value;
    });
  return params;
}

function applyReportParameters(params) {
  Object.entries(params || {}).forEach(([id, value]) => {
    const el = document.getElementById(id);
    if (el) el.value = value;
  });
}

function refreshReportPresetSelector() {
  const selector = document.getElementById("rep-preset-selector");
  if (!selector) return;
  const presets = getReportPresets();
  selector.innerHTML = '<option value="">-- Saved Presets --</option>';
  presets.forEach((preset) => {
    const option = document.createElement("option");
    option.value = preset.name;
    option.textContent = preset.name;
    selector.appendChild(option);
  });
}

function saveCurrentReportPreset() {
  const profile = document.getElementById("rep-profile-selector")?.value;
  const layout = document.getElementById("rep-layout-selector")?.value;
  if (!profile || !layout) {
    showToast("Choose a report category and type first.", "warning");
    return;
  }
  const defaultName =
    document.getElementById("rep-layout-selector").selectedOptions[0]?.textContent ||
    layout;
  const name = prompt("Preset name", defaultName);
  if (!name) return;
  const presets = getReportPresets().filter((preset) => preset.name !== name);
  presets.push({
    name: sanitizeInput(name),
    profile,
    layout,
    params: collectReportParameters(),
    savedAt: new Date().toISOString(),
  });
  saveReportPresets(presets.sort((a, b) => a.name.localeCompare(b.name)));
  refreshReportPresetSelector();
  document.getElementById("rep-preset-selector").value = sanitizeInput(name);
  showToast("Report preset saved", "success");
}

function loadSelectedReportPreset() {
  const selector = document.getElementById("rep-preset-selector");
  const name = selector?.value;
  if (!name) return;
  const preset = getReportPresets().find((item) => item.name === name);
  if (!preset) return;
  document.getElementById("rep-profile-selector").value = preset.profile;
  handleReportProfileSwitch();
  document.getElementById("rep-layout-selector").value = preset.layout;
  handleReportLayoutSwitch();
  applyReportParameters(preset.params);
  selector.value = name;
  showToast("Report preset loaded", "success");
}

function deleteSelectedReportPreset() {
  const selector = document.getElementById("rep-preset-selector");
  const name = selector?.value;
  if (!name) {
    showToast("Select a preset to delete.", "warning");
    return;
  }
  if (!confirm(`Delete report preset "${name}"?`)) return;
  saveReportPresets(getReportPresets().filter((preset) => preset.name !== name));
  refreshReportPresetSelector();
  showToast("Report preset deleted", "success");
}

function setReportSelection(profile, layout, params = {}) {
  document.getElementById("rep-profile-selector").value = profile;
  handleReportProfileSwitch();
  document.getElementById("rep-layout-selector").value = layout;
  handleReportLayoutSwitch();
  applyReportParameters(params);
}

function monthRangeFor(monthStr) {
  const [y, m] = monthStr.split("-").map(Number);
  const last = new Date(y, m, 0).getDate();
  return {
    month: monthStr,
    start: `${monthStr}-01`,
    end: `${monthStr}-${String(last).padStart(2, "0")}`,
  };
}

// [FEATURE] A From/To month range where From and To can differ — the
// report group pickers need this (so a pack can be generated for, say,
// Jan–Mar rather than only one month at a time), not just the
// single-month case monthRangeFor covers.
function monthRangeAcross(fromMonthStr, toMonthStr) {
  const from = fromMonthStr || toMonthStr;
  const to = toMonthStr || fromMonthStr;
  return {
    monthFrom: from,
    monthTo: to,
    start: monthRangeFor(from).start,
    end: monthRangeFor(to).end,
  };
}

function getCurrentMonthRange() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  return monthRangeFor(`${y}-${m}`);
}

// [FEATURE] Report Groups — user-defined, named collections of any
// reports in the app (see ALL_REPORTS_FLAT below), generated together
// as one bundled PDF. Stored in localStorage, same as Report Presets
// above — per-device, not shared across staff accounts. Seeded once
// with a default "Monthly Report Pack" group so existing habits carry
// over; after that the user owns the list entirely (rename, edit
// membership, delete, add new groups) via the "reportgroupeditor"
// modal in Modals-forms.js.
const REPORT_GROUPS_STORAGE_KEY = "facility_pro_report_groups";
const REPORT_GROUPS_SEEDED_KEY = "facility_pro_report_groups_seeded";

function getReportGroups() {
  if (!localStorage.getItem(REPORT_GROUPS_SEEDED_KEY)) {
    const defaultGroup = {
      id: "default-monthly-pack",
      name: "Monthly Report Pack",
      reportKeys: ["monthly_fm", "kpi_dashboard", "ledger_summary", "pm_schedule"],
    };
    localStorage.setItem(REPORT_GROUPS_STORAGE_KEY, JSON.stringify([defaultGroup]));
    localStorage.setItem(REPORT_GROUPS_SEEDED_KEY, "true");
  }
  let groups;
  try {
    groups = JSON.parse(localStorage.getItem(REPORT_GROUPS_STORAGE_KEY));
    if (!Array.isArray(groups)) groups = [];
  } catch (e) {
    groups = [];
  }

  // [FEATURE] "End Of Month" — a built-in group matching the estate's
  // standard printed end-of-month report exactly: Executive KPI
  // Dashboard, then Energy Ledger, then Petty Cash Ledger, then Service
  // Charge — Overall with a full breakdown page appended for every
  // apartment occupied during the selected month (that report also
  // always appends the Occupancy Report as its own last page). Added
  // here unconditionally of the one-time REPORT_GROUPS_SEEDED_KEY flag
  // above, so it reaches accounts that already had groups seeded before
  // this existed, not just brand-new ones. Only added once (checked by
  // id) — after that it's an ordinary group the user can rename, edit,
  // or delete like any other.
  if (!groups.some((g) => g && g.id === "end-of-month")) {
    groups.push({
      id: "end-of-month",
      name: "End Of Month",
      reportKeys: ["kpi_dashboard", "energy_ledger", "petty_cash", "sc_overall"],
      includeApartmentBreakdowns: true,
    });
    saveReportGroups(groups);
  }

  // [FEATURE] "Yearly Executive Summary" — the Executive KPI Dashboard
  // run across a full calendar year instead of a single month, giving
  // year-total inflows/expenses per ledger (Service Charge, Petty Cash,
  // Energy) and opening/closing occupancy for the year, in the same
  // headline-cards + period-breakdown layout the dashboard always uses
  // — it already supports an arbitrary From/To month range, a year is
  // just Jan–Dec of one year. `period: "year"` tells the groups list to
  // show a year picker here instead of the usual month picker.
  if (!groups.some((g) => g && g.id === "yearly-executive-summary")) {
    groups.push({
      id: "yearly-executive-summary",
      name: "Yearly Executive Summary",
      reportKeys: ["kpi_dashboard"],
      period: "year",
    });
    saveReportGroups(groups);
  }

  return groups;
}

function saveReportGroups(groups) {
  localStorage.setItem(REPORT_GROUPS_STORAGE_KEY, JSON.stringify(groups));
}

function saveReportGroup(group) {
  const groups = getReportGroups();
  const existingIndex = groups.findIndex((g) => g.id === group.id);
  if (existingIndex === -1) {
    groups.push(group);
  } else {
    groups[existingIndex] = group;
  }
  saveReportGroups(groups);
}

function deleteReportGroup(groupId) {
  saveReportGroups(getReportGroups().filter((g) => g.id !== groupId));
}

// ─────────────────────────────────────────────
// § PAPER ORIENTATION
// ─────────────────────────────────────────────
// [FEATURE] Every report can be printed portrait or landscape, chosen
// per report: a "Paper" selector under a single report's parameters,
// and one per report inside each Report Group, so a pack can mix both
// (e.g. Service Charge — Overall landscape, the rest portrait).
//
// A pack is one print job, so mixing orientations relies on CSS named
// pages: each pack section carries an fp-orient-portrait or
// fp-orient-landscape class, and styles.css maps those to
// `@page fp-portrait` / `@page fp-landscape`. Chromium (which Electron
// uses) starts a new sheet with the right size and layout width
// whenever that changes. The pack's outer wrapper takes the first
// section's orientation so the estate header shares that first page
// rather than printing on a page of its own.
//
// A report's own default (what it prints as if nobody changes it) is
// whatever it sets in window.currentReportOrientation when generated;
// REPORT_DEFAULT_ORIENTATION mirrors that for the selectors, which have
// to show a value before anything is generated.
const REPORT_DEFAULT_ORIENTATION = { sc_overall: "landscape" };

function normalizeOrientation(value) {
  return value === "landscape" ? "landscape" : value === "portrait" ? "portrait" : "";
}

function getReportDefaultOrientation(key) {
  return REPORT_DEFAULT_ORIENTATION[key] || "portrait";
}

// What a group will print a given report as. A choice saved on the
// group wins; otherwise the report's own default.
function getReportGroupOrientation(group, key) {
  return (
    normalizeOrientation(group && group.orientations && group.orientations[key]) ||
    getReportDefaultOrientation(key)
  );
}

function setReportGroupOrientation(groupId, key, value) {
  const orientation = normalizeOrientation(value);
  if (!orientation) return;
  const group = getReportGroups().find((g) => g.id === groupId);
  if (!group) return;
  group.orientations = Object.assign({}, group.orientations, { [key]: orientation });
  saveReportGroup(group);
}

// The orientation the current output should print in. Packs carry
// their own per-section orientations; window.currentReportOrientation
// then holds the first section's, which sets the default page.
function getEffectiveReportOrientation() {
  if (window.currentReportIsPack) return window.currentReportOrientation || "portrait";
  const picker = document.getElementById("rep-orientation");
  const chosen = normalizeOrientation(picker && picker.value);
  return chosen || window.currentReportOrientation || "portrait";
}

// Drawn in its own strip just below the parameters frame (which every
// layout redraws from scratch) so it appears for every report on both
// the desktop and mobile report screens without touching either page.
function renderReportOrientationPicker(layout) {
  const paramsFrame = document.getElementById("rep-dynamic-parameters-frame");
  if (!paramsFrame) return;
  let frame = document.getElementById("rep-orientation-frame");
  if (!frame) {
    frame = document.createElement("div");
    frame.id = "rep-orientation-frame";
    frame.style.marginTop = "10px";
    paramsFrame.insertAdjacentElement("afterend", frame);
  }
  if (!layout) {
    frame.innerHTML = "";
    return;
  }
  const current = getReportDefaultOrientation(layout);
  frame.innerHTML = `<label>PAPER ORIENTATION</label>
    <select id="rep-orientation" class="form-control">
      <option value="portrait" ${current === "portrait" ? "selected" : ""}>Portrait</option>
      <option value="landscape" ${current === "landscape" ? "selected" : ""}>Landscape</option>
    </select>`;
}

// [FEATURE] Runs each report in the group through the exact same
// compileReportPreview() dispatch a manually-run report uses — it
// already knows how to build every layout, so nothing here duplicates
// that logic. What this adds is auto-filling whichever parameters
// that report happens to need with a sensible current-period default
// (current month, today, etc.), since there's no one manually sitting
// at the params form for each one. A report that has no safe default
// (which single apartment?) is skipped rather than guessed — see
// REPORTS_REQUIRING_MANUAL_UNIT — and named in the summary toast so
// nothing silently goes missing from the pack.
function autoFillReportParameters(key, monthFromOverride, monthToOverride, yearOverride) {
  // [FEATURE] A year override spans the whole calendar year (Jan–Dec)
  // instead of a month range — used by year-scoped Report Groups like
  // "Yearly Executive Summary". It takes priority over a month-range
  // override (From/To month — From and To can be the same month, or
  // different for a true range), which in turn takes priority over "no
  // override" (today's current month, the original default behavior).
  let monthFromVal, monthToVal, startVal, endVal;
  if (yearOverride) {
    const y = Number(yearOverride);
    monthFromVal = `${y}-01`;
    monthToVal = `${y}-12`;
    startVal = `${y}-01-01`;
    endVal = `${y}-12-31`;
  } else if (monthFromOverride || monthToOverride) {
    const r = monthRangeAcross(monthFromOverride, monthToOverride);
    monthFromVal = r.monthFrom;
    monthToVal = r.monthTo;
    startVal = r.start;
    endVal = r.end;
  } else {
    const r = getCurrentMonthRange();
    monthFromVal = r.month;
    monthToVal = r.month;
    startVal = r.start;
    endVal = r.end;
  }
  const today = new Date().toISOString().split("T")[0];

  const monthFrom = document.getElementById("rep-param-month-from");
  const monthTo = document.getElementById("rep-param-month-to");
  if (monthFrom && monthTo) {
    monthFrom.value = monthFromVal;
    monthTo.value = monthToVal;
  }
  const dateField = document.getElementById("rep-param-date");
  if (dateField) dateField.value = today;

  const startDate = document.getElementById("rep_start_date");
  const endDate = document.getElementById("rep_end_date");
  if (startDate && endDate) {
    startDate.value = startVal;
    endDate.value = endVal;
  }
  // [BUG FIX] sc_overall/petty_cash/energy_ledger default their own
  // period selector to "Current Month"/"Current Year", which (per
  // resolveServiceChargeReportPeriod) recomputes from TODAY's real
  // date and ignores whatever start/end we just filled in above. When
  // an explicit month or year override is given (a Report Group
  // generated for a specific past period), force that selector to
  // "Custom Range" so the override actually takes effect instead of
  // being silently overridden back to the live current month.
  const periodSelect = document.getElementById("rep_sc_period");
  if (periodSelect && (monthFromOverride || monthToOverride || yearOverride)) periodSelect.value = "custom";

  // "Ledger" report's type selector has no meaningful default of its
  // own (its first option is a blank placeholder) — Inflow is as
  // reasonable a choice as any for an unattended run.
  if (key === "ledger") {
    const ledgerType = document.getElementById("rep-ledger-type");
    if (ledgerType && !ledgerType.value) ledgerType.value = "inflow_paid_pending";
  }
}

async function generateReportGroupPack(groupId, monthFromOverride, monthToOverride, yearOverride) {
  const group = getReportGroups().find((g) => g.id === groupId);
  if (!group) {
    showToast("Report group not found.", "error");
    return;
  }
  // [BUG FIX] The From/To month picker lets either field be changed
  // independently, so nothing stops someone setting "To" before
  // "From" — silently produces a backwards, empty-looking range
  // instead of catching the mistake. String comparison is safe here
  // since both are always "YYYY-MM".
  if (monthFromOverride && monthToOverride && monthToOverride < monthFromOverride) {
    showToast("'To' month can't be before 'From' month.", "warning");
    return;
  }
  const viewport = document.getElementById("report-preview-viewport");
  if (!viewport) return;

  const sections = [];
  const skipped = [];

  // [FEATURE] Lets a group (like the built-in "End Of Month") ask its
  // Service Charge — Overall section to include a full breakdown page
  // per occupied apartment, without needing the on-screen checkbox to
  // be ticked — there's no one sitting at that form during an
  // unattended pack run. Read inside the sc_overall branch of
  // compileReportPreview; reset after this pack so it never leaks into
  // an unrelated report run later.
  window.__forceScApartmentBreakdowns = !!group.includeApartmentBreakdowns;

  // [BUG FIX] compileReportPreview() is async and guarded by a shared
  // "a report action is already in progress" flag (reportActionInProgress
  // in runReportAction) — it refuses to start a second report until the
  // first one's promise has actually resolved, showing "Still working on
  // the previous request" and bailing out. capture()/the loop below used
  // to fire each report's render without awaiting it, so by the time the
  // next report in the group started, the previous one's guard hadn't
  // cleared yet — every report after the first got rejected by that
  // guard and silently produced no content, leaving the pack with just
  // one section. Awaiting each one in turn (one report fully finishes,
  // including its own internal awaits, before the next starts) is what
  // actually fixes it.
  let firstOrientation = "";
  const capture = async (title, key, renderFn) => {
    await renderFn();
    if (window.currentReportRawContent) {
      // The group's saved choice wins; otherwise what the report itself
      // just chose while rendering (its natural default).
      const orientation =
        normalizeOrientation(group.orientations && group.orientations[key]) ||
        normalizeOrientation(window.currentReportOrientation) ||
        "portrait";
      if (!firstOrientation) firstOrientation = orientation;
      // [BUG FIX] Reports built with generateTitleBar (Executive KPI
      // Dashboard, Occupancy, PM Schedule, Asset Register…) already
      // open with their own title and run date. Adding the pack's
      // heading on top printed the title twice, the extra one undated
      // with its own rule underneath. Only add it for reports that
      // don't title themselves.
      const hasOwnTitle = window.currentReportRawContent.includes('data-fp-title-bar="1"');
      const packHeading = hasOwnTitle
        ? ""
        : `<h2 style="font-size:18px; font-weight:900; text-transform:uppercase; border-bottom:2px solid #000; padding-bottom:8px; margin:0 0 14px 0;">${escapeHtml(title)}</h2>`;
      sections.push(`
        <section class="fp-orient-${orientation}" style="page-break-after:always;">
          ${packHeading}
          ${window.currentReportRawContent}
        </section>`);
    }
  };

  for (const key of group.reportKeys) {
    const entry = ALL_REPORTS_FLAT.find((r) => r.key === key);
    if (!entry) continue; // report has since been removed from the app
    if (REPORTS_REQUIRING_MANUAL_UNIT.includes(key)) {
      skipped.push(entry.label);
      continue;
    }
    await capture(entry.label, key, async () => {
      setReportSelection(entry.profile, key, {});
      autoFillReportParameters(key, monthFromOverride, monthToOverride, yearOverride);
      await compileReportPreview();
    });
  }

  window.__forceScApartmentBreakdowns = false;

  if (sections.length === 0) {
    showToast("None of this group's reports could be generated automatically.", "warning");
    return;
  }

  const packHtml = `<div class="fp-report-root" style="font-family:'Helvetica','Inter',sans-serif; color:#000; background:#fff; box-sizing:border-box; width:100%; max-width:900px; margin:0 auto; padding:0; line-height:1.4;">
    ${sections.join("")}
  </div>`;
  const ref = generateReportRef("PACK");
  const wrapped = wrapReportContent(packHtml, group.name, ref, false, firstOrientation || "portrait");
  viewport.innerHTML = wrapped;
  const printContainer = document.getElementById("report-print-container");
  if (printContainer) printContainer.innerHTML = wrapped;
  window.currentReportFilename = group.name.replace(/\s+/g, "_") + "_" + Date.now();
  window.currentReportAttachmentManifest = [];
  window.currentReportTitle = group.name;
  window.currentReportShowTitleLine = false;
  window.currentReportRef = ref;
  window.currentReportRawContent = packHtml;
  window.currentReportOrientation = firstOrientation || "portrait";
  window.currentReportIsPack = true;
  setOnscreenPreviewCardDisplay("block");
  showToast(
    skipped.length > 0
      ? `Generated "${group.name}". Skipped (needs a specific apartment, run manually): ${skipped.join(", ")}.`
      : `Generated "${group.name}".`,
    skipped.length > 0 ? "warning" : "success",
  );
}

function renderReportGroupsList() {
  const listId = isDesktopShell() ? "desktop-report-groups-list" : "mobile-report-groups-list";
  const el = document.getElementById(listId);
  if (!el) return;

  const groups = getReportGroups();
  if (groups.length === 0) {
    el.innerHTML = `<p style="color:#666; font-size:13px;">No report groups yet — create one to bundle several reports into a single generate.</p>`;
    return;
  }

  // [FEATURE] An inline period picker per group so a group whose
  // reports are date-ranged — above all "End Of Month" and "Yearly
  // Executive Summary" — can be generated for whichever past period is
  // needed, not just today's. Passed straight through to
  // generateReportGroupPack, which forces every date-ranged report in
  // the group onto that exact period; a group with no date-ranged
  // reports at all just ignores it. `group.period === "year"` shows a
  // plain year number input; every other group shows a From/To month
  // range (From and To can be the same month for a single-month run,
  // or different for a true multi-month range).
  el.innerHTML = groups
    .map((g) => {
      const isYearly = g.period === "year";
      const periodInputId = `report-group-period-${g.id}`;
      const fromInputId = `report-group-from-${g.id}`;
      const toInputId = `report-group-to-${g.id}`;
      const currentMonth = getCurrentMonthRange().month;
      const periodInputHtml = isYearly
        ? `<input type="number" id="${escapeHtml(periodInputId)}" value="${new Date().getFullYear()}" min="2000" max="2100" step="1" title="Year this pack's reports should cover" style="padding:5px 6px; font-size:12px; width:72px;">`
        : `<input type="month" id="${escapeHtml(fromInputId)}" value="${currentMonth}" title="From month" style="padding:5px 6px; font-size:12px; width:auto;" onclick="if (this.showPicker) { try { this.showPicker(); } catch (e) {} }" oninput="const t=document.getElementById('${escapeHtml(toInputId)}'); t.min=this.value; if (t.value && t.value < this.value) t.value = this.value;">
           <span style="font-size:11px; color:#666;">&ndash;</span>
           <input type="month" id="${escapeHtml(toInputId)}" value="${currentMonth}" min="${currentMonth}" title="To month" style="padding:5px 6px; font-size:12px; width:auto;" onclick="if (this.showPicker) { try { this.showPicker(); } catch (e) {} }" oninput="document.getElementById('${escapeHtml(fromInputId)}').max = this.value;">`;
      const generateOnclick = isYearly
        ? `generateReportGroupPack('${escapeHtml(g.id)}', undefined, undefined, document.getElementById('${escapeHtml(periodInputId)}').value)`
        : `generateReportGroupPack('${escapeHtml(g.id)}', document.getElementById('${escapeHtml(fromInputId)}').value, document.getElementById('${escapeHtml(toInputId)}').value)`;
      // [FEATURE] One paper-orientation selector per report in the
      // group, saved on the group as soon as it changes. Reports a pack
      // skips (they need a specific apartment) aren't listed.
      const orientationChips = g.reportKeys
        .map((key) => {
          const entry = ALL_REPORTS_FLAT.find((r) => r.key === key);
          if (!entry || REPORTS_REQUIRING_MANUAL_UNIT.includes(key)) return "";
          const o = getReportGroupOrientation(g, key);
          return `<label style="display:inline-flex; align-items:center; gap:5px; font-size:11px; font-weight:700; border:1px solid #ddd; border-radius:6px; padding:3px 6px; background:#fafafa;">
            ${escapeHtml(entry.label)}
            <select onchange="setReportGroupOrientation('${escapeHtml(g.id)}', '${escapeHtml(key)}', this.value)" title="Paper orientation for ${escapeHtml(entry.label)}" style="font-size:11px; padding:2px 4px; width:auto; margin:0;">
              <option value="portrait" ${o === "portrait" ? "selected" : ""}>Portrait</option>
              <option value="landscape" ${o === "landscape" ? "selected" : ""}>Landscape</option>
            </select>
          </label>`;
        })
        .join("");
      return `<div style="display:flex; justify-content:space-between; align-items:center; padding:10px 0; border-bottom:1px solid #eee; gap:10px; flex-wrap:wrap;">
        <div>
          <strong style="font-size:13px;">${escapeHtml(g.name)}</strong>
          <div style="font-size:12px; color:#666;">${g.reportKeys.length} report${g.reportKeys.length === 1 ? "" : "s"}</div>
        </div>
        <div style="display:flex; gap:6px; flex-shrink:0; align-items:center;">
          ${periodInputHtml}
          <button type="button" onclick="${generateOnclick}" style="background:var(--primary, #0d6efd); color:#fff; border:0; border-radius:6px; padding:6px 12px; font-size:12px; font-weight:700; cursor:pointer;">Generate</button>
          <button type="button" onclick="editReportGroup('${escapeHtml(g.id)}')" style="background:var(--text, #333); color:#fff; border:0; border-radius:6px; padding:6px 10px; font-size:12px; font-weight:700; cursor:pointer;">Edit</button>
          <button type="button" onclick="deleteReportGroupConfirm('${escapeHtml(g.id)}')" style="background:#fdecea; color:#dc3545; border:0; border-radius:6px; padding:6px 10px; font-size:12px; font-weight:700; cursor:pointer;">Delete</button>
        </div>
        ${orientationChips ? `<div style="flex-basis:100%; display:flex; flex-wrap:wrap; gap:6px; align-items:center;"><span style="font-size:11px; color:#666; font-weight:700;">PAPER:</span>${orientationChips}</div>` : ""}
      </div>`;
    })
    .join("");
}

function editReportGroup(groupId) {
  const group = getReportGroups().find((g) => g.id === groupId);
  if (!group) {
    showToast("Report group not found.", "error");
    return;
  }
  openModal("reportgroupeditor", group);
}

function deleteReportGroupConfirm(groupId) {
  if (!window.confirm("Delete this report group? This can't be undone.")) return;
  deleteReportGroup(groupId);
  renderReportGroupsList();
  showToast("Group deleted.", "success");
}

// Single source of truth for every real report in the app, keyed by
// profile — shared between the report picker (below) and the Report
// Groups feature, so a report only needs to be listed once for both
// to know about it. The "" placeholder rows are filtered out wherever
// this is consumed as a flat list (see ALL_REPORTS_FLAT).
const REPORT_LAYOUT_OPTIONS_BY_PROFILE = {
  apartments: [
    ["", "-- Select Report --"],
    ["occupancy_report", "Apartment Occupancy Report"],
    ["apt_custom_print", "Apartments Manifest"],
    ["detailed_profile", "Detailed Apartment Profile"],
  ],
  equipment: [
    ["", "-- Select Report --"],
    ["generator_log", "Generator & Diesel Log"],
    ["pm_schedule", "PM Schedule"],
    ["asset_register", "Master Asset Register"],
    ["ticket_report", "Maintenance Tickets"],
    ["consumables_register", "Consumables Register"],
    ["tools_register", "Tools / Equipment Register"],
    ["inventory_consumption", "Inventory Consumption"],
    ["inventory_valuation", "Inventory Stock Valuation"],
  ],
  financials: [
    ["", "-- Select Report --"],
    ["ledger_summary", "Comprehensive Financial Ledger"],
    ["pending_outflow", "Pending Outflow"],
    ["ledger", "Ledger"],
    ["sc_overall", "Service Charge — Overall"],
    ["sc_per_apartment", "Service Charge — Per Apartment"],
    ["sc_budget_variance", "Service Charge — Budget vs Actual"],
    ["petty_cash", "Petty Cash Ledger"],
    ["energy_ledger", "Energy Ledger"],
  ],
  executive: [
    ["", "-- Select Report --"],
    ["daily_operations", "Daily Operations Report"],
    ["monthly_fm", "Monthly FM Report"],
    ["kpi_dashboard", "Executive KPI Dashboard"],
    ["data_quality", "Data Quality Audit"],
  ],
};

// Reports that need one specific, meaningful-only-per-run choice with
// no safe universal default (which single apartment?) — Report Groups
// skips these rather than guessing, and says so when it does.
const REPORTS_REQUIRING_MANUAL_UNIT = ["occupancy_report", "detailed_profile", "sc_per_apartment"];

// Flattened for anything that just needs "every real report,
// regardless of profile" — e.g. the Report Groups checklist.
const ALL_REPORTS_FLAT = Object.entries(REPORT_LAYOUT_OPTIONS_BY_PROFILE).flatMap(([profile, rows]) =>
  rows.filter(([key]) => key !== "").map(([key, label]) => ({ profile, key, label })),
);

function handleReportProfileSwitch() {
  const profile = document.getElementById("rep-profile-selector").value;
  const layoutSel = document.getElementById("rep-layout-selector");
  const paramsFrame = document.getElementById("rep-dynamic-parameters-frame");
  layoutSel.innerHTML = "";
  paramsFrame.innerHTML = "";
  setOnscreenPreviewCardDisplay("none");

  const options = REPORT_LAYOUT_OPTIONS_BY_PROFILE;
  (options[profile] || [])
    // [FEATURE] Service Charge, Petty Cash, AND Inventory reports are
    // manager+ only, same as their whole sections — filtered out of
    // the picker entirely for other roles rather than just disabled,
    // matching "no access at all" (the server would also refuse the
    // underlying fetch regardless, but there's no reason to let staff
    // even see these exist).
    .filter(
      ([val]) =>
        (val.indexOf("sc_") !== 0 &&
          val !== "petty_cash" &&
          val !== "energy_ledger" &&
          val !== "kpi_dashboard" &&
          val.indexOf("inventory_") !== 0 &&
          val !== "consumables_register" &&
          val !== "tools_register") ||
        currentUserMeetsRole("manager"),
    )
    .forEach(([val, label]) => {
      const o = document.createElement("option");
      o.value = val;
      o.textContent = label;
      layoutSel.appendChild(o);
    });
}

// [FEATURE] Shared attribute strings for every date/month range picker
// in the report params form (START DATE/END DATE pairs, the Ledger
// report's own pair, the KPI/Monthly FM month pair) — one place to
// keep two behaviors consistent everywhere:
//  1. Clicking anywhere in the box opens the native picker, not just
//     the small calendar icon (a plain click otherwise just drops a
//     text caret into whichever segment was clicked).
//  2. Moving the start value past the current end value snaps the end
//     value forward to match it, rather than silently allowing (or
//     just warning about) a backwards range.
// Both type="date" and type="month" inputs support showPicker(), so
// this one pair of attribute strings covers every range in the app.
const OPEN_PICKER_ON_CLICK = ` onclick="if (this.showPicker) { try { this.showPicker(); } catch (e) {} }"`;
function dateRangeSnapAttrs(startId, endId) {
  return {
    startAttrs: `${OPEN_PICKER_ON_CLICK} oninput="const e=document.getElementById('${endId}'); if (e) { e.min=this.value; if (e.value && this.value && e.value < this.value) e.value = this.value; } "`,
    endAttrs: `${OPEN_PICKER_ON_CLICK} oninput="const s=document.getElementById('${startId}'); if (s) s.max=this.value;"`,
  };
}

function handleReportLayoutSwitch() {
  const layout = document.getElementById("rep-layout-selector").value;
  const paramsFrame = document.getElementById("rep-dynamic-parameters-frame");
  paramsFrame.innerHTML = "";
  renderReportOrientationPicker(layout);
  if (layout === "detailed_profile") {
    paramsFrame.innerHTML = `
      <label>SELECT APARTMENT UNIT</label><select id="rep-param-unit" class="form-control"></select>
      <div style="display:flex; flex-wrap:wrap; gap:16px; margin-top:10px;">
        <label style="display:flex; align-items:center; gap:6px; font-weight:700; cursor:pointer;"><input type="checkbox" id="rep-dossier-include-rent" checked style="width:auto;"> Include Current Rent</label>
        <label style="display:flex; align-items:center; gap:6px; font-weight:700; cursor:pointer;"><input type="checkbox" id="rep-dossier-include-deposit" checked style="width:auto;"> Include Service Charge Deposit</label>
        <label style="display:flex; align-items:center; gap:6px; font-weight:700; cursor:pointer;"><input type="checkbox" id="rep-dossier-include-phone" checked style="width:auto;"> Include Phone 1</label>
        <label style="display:flex; align-items:center; gap:6px; font-weight:700; cursor:pointer;"><input type="checkbox" id="rep-dossier-include-lease" checked style="width:auto;"> Include Lease End Date</label>
        <label style="display:flex; align-items:center; gap:6px; font-weight:700; cursor:pointer;"><input type="checkbox" id="rep-dossier-include-notes1" checked style="width:auto;"> Include Notes 1</label>
        <label style="display:flex; align-items:center; gap:6px; font-weight:700; cursor:pointer;"><input type="checkbox" id="rep-dossier-include-notes2" checked style="width:auto;"> Include Notes 2</label>
        <label style="display:flex; align-items:center; gap:6px; font-weight:700; cursor:pointer;"><input type="checkbox" id="rep-dossier-include-assets" checked style="width:auto;"> Include Assets</label>
        <label style="display:flex; align-items:center; gap:6px; font-weight:700; cursor:pointer;"><input type="checkbox" id="rep-dossier-include-attachments" checked style="width:auto;"> Include Attachments</label>
      </div>`;
    populateUnitDropdown("rep-param-unit");
  } else if (
    [
      "ledger_summary",
      "generator_log",
      "ticket_report",
      "pending_outflow",
    ].includes(layout)
  ) {
    {
      const { startAttrs, endAttrs } = dateRangeSnapAttrs("rep_start_date", "rep_end_date");
      paramsFrame.innerHTML = `<div style="display:flex; gap:10px;"><div style="flex:1;"><label>START DATE</label><input type="date" id="rep_start_date"${startAttrs}></div><div style="flex:1;"><label>END DATE</label><input type="date" id="rep_end_date"${endAttrs}></div></div>`;
    }
  } else if (
    layout === "sc_overall" ||
    layout === "sc_per_apartment" ||
    layout === "petty_cash" ||
    layout === "energy_ledger" ||
    layout === "inventory_consumption" ||
    layout === "inventory_valuation" ||
    layout === "sc_budget_variance"
  ) {
    const unitPickerHtml =
      layout === "sc_per_apartment"
        ? `<label>SELECT APARTMENT UNIT</label><select id="rep-param-unit" class="form-control"></select>`
        : "";
    const groupByHtml =
      layout === "inventory_consumption"
        ? `<label style="margin-top:10px; display:block;">GROUP BY</label>
           <select id="rep_inv_groupby" class="form-control">
             <option value="category">Category</option>
             <option value="apartment">Apartment</option>
             <option value="month">Month</option>
             <option value="employee">Recipient / Employee</option>
             <option value="mostused">Most-Used Items</option>
             <option value="highestcost">Highest-Cost Items</option>
             <option value="wastage">Wastage / Adjustments</option>
           </select>`
        : "";
    const scDateAttrs = dateRangeSnapAttrs("rep_start_date", "rep_end_date");
    paramsFrame.innerHTML = `
      ${unitPickerHtml}
      <label ${unitPickerHtml ? 'style="margin-top:10px; display:block;"' : ""}>REPORT PERIOD</label>
      <select id="rep_sc_period" class="form-control">
        <option value="current_month" ${layout === "energy_ledger" ? "" : "selected"}>Current Month</option>
        <option value="previous_month">Previous Month</option>
        <option value="current_year" ${layout === "energy_ledger" ? "selected" : ""}>Current Year</option>
        <option value="custom">Custom Range</option>
      </select>
      <div id="rep_sc_custom_dates" style="display:none; margin-top:10px;">
        <div style="display:flex; gap:10px;">
          <div style="flex:1;"><label>START DATE</label><input type="date" id="rep_start_date"${scDateAttrs.startAttrs}></div>
          <div style="flex:1;"><label>END DATE</label><input type="date" id="rep_end_date"${scDateAttrs.endAttrs}></div>
        </div>
      </div>
      ${groupByHtml}
      ${
        layout === "sc_overall"
          ? `<label style="display:flex; align-items:center; gap:6px; font-weight:700; cursor:pointer; margin-top:14px;"><input type="checkbox" id="rep_sc_include_apartments" style="width:auto;"> Include a full breakdown report for each occupied apartment</label>`
          : ""
      }`;
    if (layout === "sc_per_apartment") populateUnitDropdown("rep-param-unit");
    document.getElementById("rep_sc_period").addEventListener("change", (e) => {
      document.getElementById("rep_sc_custom_dates").style.display =
        e.target.value === "custom" ? "block" : "none";
    });
  } else if (layout === "ledger") {
    const ledgerDateAttrs = dateRangeSnapAttrs("rep_start_date", "rep_end_date");
    paramsFrame.innerHTML = `
      <label>SELECT LEDGER TYPE</label>
      <select id="rep-ledger-type">
        <option value="">-- Select Ledger Type --</option>
        <option value="inflow_paid_pending">Inflow - Paid & Pending</option>
        <option value="outflow_paid_pending">Outflow - Paid & Pending</option>
      </select>
      <div style="display:flex; gap:10px; margin-top:10px;">
        <div style="flex:1;"><label>START DATE</label><input type="date" id="rep_start_date"${ledgerDateAttrs.startAttrs}></div>
        <div style="flex:1;"><label>END DATE</label><input type="date" id="rep_end_date"${ledgerDateAttrs.endAttrs}></div>
      </div>`;
  } else if (layout === "daily_operations") {
    paramsFrame.innerHTML = `<label>REPORT DATE</label><input type="date" id="rep-param-date" value="${new Date().toISOString().split("T")[0]}"${OPEN_PICKER_ON_CLICK}>`;
  } else if (layout === "monthly_fm" || layout === "kpi_dashboard") {
    const now = new Date();
    const prevMonthDate = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    const prevMonthStr = `${prevMonthDate.getFullYear()}-${String(prevMonthDate.getMonth() + 1).padStart(2, "0")}`;
    // [FEATURE] showPicker() on click (not just on the native calendar
    // icon) so clicking anywhere in either box opens the month/year
    // picker — a plain click otherwise just drops a text caret into
    // whichever segment was clicked. Guarded by a feature check since
    // showPicker() isn't universally supported.
    const openPickerOnClick = ` onclick="if (this.showPicker) { try { this.showPicker(); } catch (e) {} }"`;
    paramsFrame.innerHTML = `
      <label>FROM MONTH</label>
      <input type="month" id="rep-param-month-from" value="${prevMonthStr}"${openPickerOnClick}>
      <label style="margin-top:10px; display:block;">TO MONTH</label>
      <input type="month" id="rep-param-month-to" value="${prevMonthStr}" min="${prevMonthStr}"${openPickerOnClick}>
      <div id="rep-param-month-range" style="margin-top:6px; font-size:12px; color:#666;"></div>
    `;
    const fromInput = document.getElementById("rep-param-month-from");
    const toInput = document.getElementById("rep-param-month-to");
    const updateMonthRangeLabel = () => {
      const fromVal = fromInput?.value;
      const toVal = toInput?.value;
      const rangeEl = document.getElementById("rep-param-month-range");
      if (!fromVal || !toVal || !rangeEl) return;
      const [fy, fm] = fromVal.split("-").map(Number);
      const [ty, tm] = toVal.split("-").map(Number);
      const first = new Date(fy, fm - 1, 1);
      const last = new Date(ty, tm, 0);
      const fmt = (d) => d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
      if (last < first) {
        rangeEl.textContent = "⚠ 'To' month is before 'From' month.";
      } else {
        rangeEl.textContent = `Covers ${fmt(first)} – ${fmt(last)}`;
      }
    };
    // [BUG FIX] Moving "From" past the current "To" used to just show
    // the "⚠ before From month" warning and leave it at that — now
    // "To" snaps forward to match "From" instead, same as the Report
    // Groups period pickers.
    fromInput.addEventListener("input", () => {
      toInput.min = fromInput.value;
      if (toInput.value && fromInput.value && toInput.value < fromInput.value) {
        toInput.value = fromInput.value;
      }
      updateMonthRangeLabel();
    });
    toInput.addEventListener("input", updateMonthRangeLabel);
    updateMonthRangeLabel();
  }
}

// [FEATURE] Reusable SVG pie chart + legend for reports. Built as pure
// SVG (no canvas, no charting library) because reports are rendered
// server-side to PDF (Code.gs's handleGeneratePDF via
// Utilities.newBlob(...).getAs(PDF)) — there's no JS runtime available
// at PDF-render time, only whatever static HTML/SVG we hand it.
//
// items: [{ label, value, color }, ...] — every item becomes both a
// pie slice AND a legend row (that pairing is the whole point: nothing
// should show up in the chart without also being labeled). Items with
// a zero or negative value are skipped (an empty/negative wedge has no
// meaningful angle to draw), but still worth knowing about if a
// category you expected is silently missing from the chart.
function buildPieChartWithLegend(items, options = {}) {
  const size = options.size || 220;
  const radius = size / 2;
  const cx = radius;
  const cy = radius;

  const usable = items.filter((i) => i && Number(i.value) > 0);
  const total = usable.reduce((sum, i) => sum + Number(i.value), 0);

  if (total <= 0) {
    return `<div style="text-align:center; color:#666; font-size:13px; padding:20px;">No data to chart.</div>`;
  }

  let cumulativeAngle = -90; // start at 12 o'clock, matches conventional pie-chart orientation
  const slices = usable
    .map((item) => {
      const fraction = Number(item.value) / total;
      const angle = fraction * 360;
      const startAngle = cumulativeAngle;
      const endAngle = cumulativeAngle + angle;
      cumulativeAngle = endAngle;

      // A full-circle single-item pie can't be drawn as one SVG arc
      // (start === end point), so draw it as a full <circle> instead.
      if (fraction >= 0.9999) {
        return `<circle cx="${cx}" cy="${cy}" r="${radius}" fill="${escapeHtml(item.color)}"></circle>`;
      }

      const toXY = (angleDeg) => {
        const rad = (angleDeg * Math.PI) / 180;
        return [cx + radius * Math.cos(rad), cy + radius * Math.sin(rad)];
      };
      const [x1, y1] = toXY(startAngle);
      const [x2, y2] = toXY(endAngle);
      const largeArcFlag = angle > 180 ? 1 : 0;

      return `<path d="M ${cx} ${cy} L ${x1.toFixed(2)} ${y1.toFixed(2)} A ${radius} ${radius} 0 ${largeArcFlag} 1 ${x2.toFixed(2)} ${y2.toFixed(2)} Z" fill="${escapeHtml(item.color)}"></path>`;
    })
    .join("");

  const legendRows = usable
    .map((item) => {
      const pct = ((Number(item.value) / total) * 100).toFixed(1);
      return `<div style="display:flex; align-items:center; gap:8px; padding:4px 0;">
        <span style="display:inline-block; width:14px; height:14px; border-radius:3px; background:${escapeHtml(item.color)}; flex-shrink:0;"></span>
        <span style="font-weight:700; flex:1;">${escapeHtml(item.label)}</span>
        <span style="font-weight:900;">${pct}%</span>
        ${options.showValues !== false ? `<span style="color:#666; min-width:110px; text-align:right;">${escapeHtml(options.valuePrefix || "")}${formatMoney(item.value)}</span>` : ""}
      </div>`;
    })
    .join("");

  return `<div style="display:flex; align-items:center; gap:24px; flex-wrap:wrap; page-break-inside:avoid;">
    <svg width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" style="flex-shrink:0;">${slices}</svg>
    <div style="flex:1; min-width:200px; font-size:13px;">${legendRows}</div>
  </div>`;
}

// [FEATURE] Resolves the Service Charge report period selector into
// actual start/end date strings. "Previous Month"/"Current Month" are
// computed from today's date each time — deliberately not cached
// anywhere, so a report generated on any day of the month always
// reflects the correct calendar month boundaries. "Custom Range" just
// reads the two date inputs, same as every other date-range report.
function resolveServiceChargeReportPeriod() {
  const period = document.getElementById("rep_sc_period")?.value || "custom";
  // [BUG FIX] toISOString() converts to UTC — for any timezone ahead of
  // UTC (e.g. WAT, UTC+1, this app's actual context), local midnight on
  // the 1st shifts backward to the previous day once converted, making
  // "Previous/Current Month" silently start one day early. Format from
  // local date components instead, with no UTC conversion involved.
  const toDateInputValue = (d) => {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return `${y}-${m}-${day}`;
  };

  if (period === "previous_month") {
    const now = new Date();
    const firstOfThisMonth = new Date(now.getFullYear(), now.getMonth(), 1);
    const lastOfPrevMonth = new Date(firstOfThisMonth.getTime() - 1);
    const firstOfPrevMonth = new Date(lastOfPrevMonth.getFullYear(), lastOfPrevMonth.getMonth(), 1);
    return { start: toDateInputValue(firstOfPrevMonth), end: toDateInputValue(lastOfPrevMonth) };
  }

  if (period === "current_month") {
    const now = new Date();
    const firstOfThisMonth = new Date(now.getFullYear(), now.getMonth(), 1);
    const lastOfThisMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0);
    return { start: toDateInputValue(firstOfThisMonth), end: toDateInputValue(lastOfThisMonth) };
  }

  if (period === "current_year") {
    const now = new Date();
    const firstOfThisYear = new Date(now.getFullYear(), 0, 1);
    const lastOfThisYear = new Date(now.getFullYear(), 11, 31);
    return { start: toDateInputValue(firstOfThisYear), end: toDateInputValue(lastOfThisYear) };
  }

  return {
    start: document.getElementById("rep_start_date")?.value,
    end: document.getElementById("rep_end_date")?.value,
  };
}

// [FEATURE] Shared busy-guard for report actions (Generate/Download/
// Print) — shows a spinner on the triggering button and blocks
// re-invoking any of these three while one is already running. One
// shared flag across all three since they're mutually exclusive from
// the user's perspective (e.g. clicking Print while a report is still
// being generated shouldn't queue up a second, conflicting run).
let reportActionInProgress = false;

async function runReportAction(buttonIds, loadingLabel, workFn) {
  if (reportActionInProgress) {
    showToast("Still working on the previous request — please wait.", "warning");
    return;
  }
  reportActionInProgress = true;
  // Mobile and desktop render their own separate report-action buttons
  // with different IDs, both wired to these same shared functions —
  // check every candidate and use whichever one actually exists in
  // the current shell's DOM.
  const ids = Array.isArray(buttonIds) ? buttonIds : [buttonIds];
  const btn = ids.map((id) => document.getElementById(id)).find((el) => el);
  const originalHtml = btn ? btn.innerHTML : null;
  if (btn) {
    btn.disabled = true;
    btn.innerHTML = `<i class="fas fa-spinner fa-spin"></i> ${escapeHtml(loadingLabel)}`;
  }
  try {
    await workFn();
  } catch (err) {
    console.error("Report action failed:", err);
    showToast("Something went wrong. Please try again.", "error");
  } finally {
    reportActionInProgress = false;
    if (btn) {
      btn.disabled = false;
      btn.innerHTML = originalHtml;
    }
  }
}

// data-fp-title-bar marks a report that carries its own dated title, so
// a report pack knows not to add its own (undated) one on top — see
// capture() in generateReportGroupPack.
function generateTitleBar(titleText) {
  return `
    <div data-fp-title-bar="1" style="border-bottom:2px solid #000; padding-bottom:10px; margin-bottom:15px; display:flex; justify-content:space-between; align-items:flex-end; page-break-inside:avoid; page-break-after:avoid;">
      <h2 style="margin:0; font-size:18px; font-weight:900; text-transform:uppercase;">${escapeHtml(titleText)}</h2>
      <div style="text-align:right; font-size:12px;"><p style="margin:0; color:#555;">RUN DATE:</p><p style="margin:2px 0 0 0; font-weight:bold;">${new Date().toLocaleDateString("en-GB")}</p></div>
    </div>`;
}

async function compileReportPreview() {
  await runReportAction(["rep-generate-btn", "desktop-preview-report"], "Generating...", async () => {
  const layout = document.getElementById("rep-layout-selector").value;
  const viewport = document.getElementById("report-preview-viewport");
  if (!layout) return;

  // [BUG FIX] Reset here, not per-report — otherwise a report that
  // doesn't explicitly set this (i.e. every one except Service Charge
  // Overall) would silently inherit "landscape" left over from a
  // previous report generated earlier in the same session.
  window.currentReportOrientation = "portrait";
  window.currentReportIsPack = false;

  if (layout === "apt_custom_print") {
    generateApartmentManifestReport();
    return;
  }
  if (layout === "detailed_profile") {
    const unit = document.getElementById("rep-param-unit")?.value;
    if (!unit) {
      showToast("Please select a unit.", "warning");
      return;
    }
    generateApartmentDossierReport(unit, {
      includeRent: document.getElementById("rep-dossier-include-rent")?.checked !== false,
      includeDeposit: document.getElementById("rep-dossier-include-deposit")?.checked !== false,
      includePhone: document.getElementById("rep-dossier-include-phone")?.checked !== false,
      includeLease: document.getElementById("rep-dossier-include-lease")?.checked !== false,
      includeNotes1: document.getElementById("rep-dossier-include-notes1")?.checked !== false,
      includeNotes2: document.getElementById("rep-dossier-include-notes2")?.checked !== false,
      includeAssets: document.getElementById("rep-dossier-include-assets")?.checked !== false,
      includeAttachments: document.getElementById("rep-dossier-include-attachments")?.checked !== false,
    });
    return;
  }
  if (layout === "ledger_summary") {
    generateComprehensiveFinancialLedger();
    return;
  }
  if (layout === "sc_overall") {
    const { start: startDate, end: endDate } = resolveServiceChargeReportPeriod();
    if (!startDate || !endDate) {
      showToast("Please select a start and end date.", "warning");
      return;
    }
    const includeApartmentBreakdowns =
      document.getElementById("rep_sc_include_apartments")?.checked === true ||
      window.__forceScApartmentBreakdowns === true;
    await generateServiceChargeOverallReport(startDate, endDate, includeApartmentBreakdowns);
    return;
  }
  if (layout === "sc_per_apartment") {
    const unit = document.getElementById("rep-param-unit")?.value;
    const { start: startDate, end: endDate } = resolveServiceChargeReportPeriod();
    if (!unit || !startDate || !endDate) {
      showToast("Please select a unit and a start/end date.", "warning");
      return;
    }
    await generateServiceChargePerApartmentReport(unit, startDate, endDate);
    return;
  }
  if (layout === "petty_cash") {
    const { start: startDate, end: endDate } = resolveServiceChargeReportPeriod();
    if (!startDate || !endDate) {
      showToast("Please select a start and end date.", "warning");
      return;
    }
    await generatePettyCashReport(startDate, endDate);
    return;
  }
  if (layout === "energy_ledger") {
    const { start: startDate, end: endDate } = resolveServiceChargeReportPeriod();
    if (!startDate || !endDate) {
      showToast("Please select a start and end date.", "warning");
      return;
    }
    await generateEnergyLedgerReport(startDate, endDate);
    return;
  }
  if (layout === "inventory_consumption") {
    const { start: startDate, end: endDate } = resolveServiceChargeReportPeriod();
    const groupBy = document.getElementById("rep_inv_groupby")?.value || "category";
    if (!startDate || !endDate) {
      showToast("Please select a start and end date.", "warning");
      return;
    }
    await generateInventoryConsumptionReport(startDate, endDate, groupBy);
    return;
  }
  if (layout === "inventory_valuation") {
    const { start: startDate, end: endDate } = resolveServiceChargeReportPeriod();
    if (!startDate || !endDate) {
      showToast("Please select a start and end date.", "warning");
      return;
    }
    await generateInventoryValuationReport(startDate, endDate);
    return;
  }
  if (layout === "consumables_register") {
    await generateConsumablesRegisterReport();
    return;
  }
  if (layout === "tools_register") {
    await generateToolsRegisterReport();
    return;
  }
  if (layout === "sc_budget_variance") {
    const { start: startDate, end: endDate } = resolveServiceChargeReportPeriod();
    if (!startDate || !endDate) {
      showToast("Please select a start and end date.", "warning");
      return;
    }
    await generateServiceChargeBudgetVarianceReport(startDate, endDate);
    return;
  }
  if (layout === "pending_outflow") {
    generatePendingOutflowReport();
    return;
  }
  if (layout === "ledger") {
    const ledgerType = document.getElementById("rep-ledger-type")?.value;
    if (!ledgerType) {
      showToast("Please select a ledger type.", "warning");
      return;
    }
    generateLedgerReport(ledgerType);
    return;
  }

  let out = `<div style="font-family:'Helvetica','Inter',sans-serif; color:#000; background:#fff; box-sizing:border-box; width:100%; max-width:900px; margin:0 auto; padding:0; line-height:1.4;">`;

  if (layout === "occupancy_report") {
    out += generateTitleBar("APARTMENT OCCUPANCY REPORT");
    const rows = (cache.apts || [])
      .map((a) => {
        if (!a) return "";
        const isOcc = String(a.status || "").toLowerCase() === "occupied";
        return `<tr><td style="padding:6px; border:1px solid #000;">${escapeHtml(a.unit || a.Unit || a.apt || "N/A")}</td><td style="padding:6px; border:1px solid #000;">${escapeHtml(a.type || a.Type || "N/A")}</td><td style="padding:6px; border:1px solid #000; font-weight:bold; color:${isOcc ? "#198754" : "#DC3545"};">${escapeHtml((a.status || "VACANT").toUpperCase())}</td><td style="padding:6px; border:1px solid #000;">${escapeHtml(a.tenant || a.Tenant || "N/A")}</td><td style="padding:6px; border:1px solid #000;">${escapeHtml(a.leaseEnd || "N/A")}</td></tr>`;
      })
      .join("");
    out += `<table style="width:100%; border-collapse:collapse; font-size:12px; margin-bottom:20px; page-break-inside:auto;"><thead style="display:table-header-group;"><tr style="background:#f4f4f4; -webkit-print-color-adjust:exact;"><th style="padding:8px 6px; border:1px solid #000;">Unit</th><th style="padding:8px 6px; border:1px solid #000;">Type</th><th style="padding:8px 6px; border:1px solid #000;">Status</th><th style="padding:8px 6px; border:1px solid #000;">Tenant</th><th style="padding:8px 6px; border:1px solid #000;">Lease Expiry</th></tr></thead><tbody>${rows || `<tr><td colspan="5" style="padding:10px; text-align:center;">No data.</td></tr>`}</tbody></table>`;
  } else if (layout === "pm_schedule") {
    out += generateTitleBar("PREVENTIVE MAINTENANCE SCHEDULE");
    const rows = (cache.assets || [])
      .filter((a) => a && String(a.status || "") !== "Archived")
      .map((a) => {
        let pmStatus = "Active",
          color = "#198754";
        if (a.nextService) {
          const diff =
            (new Date(a.nextService) - new Date()) / (1000 * 60 * 60 * 24);
          if (diff < 0) {
            pmStatus = "Overdue";
            color = "#DC3545";
          } else if (diff <= 14) {
            pmStatus = "Due Soon";
            color = "#FFC107";
          }
        }
        return `<tr><td style="padding:6px; border:1px solid #000; font-weight:bold;">${escapeHtml(a.tag || "N/A")}</td><td style="padding:6px; border:1px solid #000;">${escapeHtml(a.type || "N/A")}</td><td style="padding:6px; border:1px solid #000;">${escapeHtml(a.loc || a.location || "N/A")}</td><td style="padding:6px; border:1px solid #000;">${escapeHtml(a.lastServiced || "-")}</td><td style="padding:6px; border:1px solid #000;">${escapeHtml(a.nextService || "-")}</td><td style="padding:6px; border:1px solid #000; font-weight:bold; color:${color};">${escapeHtml(pmStatus.toUpperCase())}</td></tr>`;
      })
      .join("");
    out += `<table style="width:100%; border-collapse:collapse; font-size:12px; page-break-inside:auto;"><thead style="display:table-header-group;"><tr style="background:#f4f4f4; -webkit-print-color-adjust:exact;"><th style="padding:8px 6px; border:1px solid #000;">Tag</th><th style="padding:8px 6px; border:1px solid #000;">Type</th><th style="padding:8px 6px; border:1px solid #000;">Location</th><th style="padding:8px 6px; border:1px solid #000;">Last Service</th><th style="padding:8px 6px; border:1px solid #000;">Next Service</th><th style="padding:8px 6px; border:1px solid #000;">PM Status</th></tr></thead><tbody>${rows || `<tr><td colspan="6" style="padding:10px; text-align:center;">No data.</td></tr>`}</tbody></table>`;
  } else if (layout === "ledger_summary") {
    // Handled above
  } else if (layout === "asset_register") {
    out += generateTitleBar("MASTER ASSET REGISTER");
    const rows = (cache.assets || [])
      .filter(
        (a) =>
          a && String(a.status || a.Status || "").toLowerCase() !== "archived",
      )
      .map((a) => {
        const nextDate = parseToLocalDateObject(
          a.nextService || a.NextService || "",
        );
        const isOverdue =
          nextDate && nextDate <= new Date().setHours(0, 0, 0, 0);
        const pmStatus = isOverdue ? "OVERDUE" : nextDate ? "ACTIVE" : "N/A";
        const pmColor = isOverdue ? "#DC3545" : "#198754";
        return `<tr><td style="padding:6px; border:1px solid #000; font-weight:bold;">${escapeHtml(a.tag || a.Tag || "N/A")}</td><td style="padding:6px; border:1px solid #000;">${escapeHtml(a.type || a.Type || "N/A")}</td><td style="padding:6px; border:1px solid #000;">${escapeHtml(getUnitNumber(a) || "N/A")}</td><td style="padding:6px; border:1px solid #000;">${escapeHtml(a.loc || a.Loc || a.location || "N/A")}</td><td style="padding:6px; border:1px solid #000;">${escapeHtml(a.status || a.Status || "N/A")}</td><td style="padding:6px; border:1px solid #000;">${formatDateForDisplay(a.lastServiced || a.LastServiced)}</td><td style="padding:6px; border:1px solid #000; color:${pmColor}; font-weight:bold;">${pmStatus}</td></tr>`;
      })
      .join("");
    out += `<table style="width:100%; border-collapse:collapse; font-size:12px; page-break-inside:auto;"><thead style="display:table-header-group;"><tr style="background:#f4f4f4; -webkit-print-color-adjust:exact;"><th style="padding:8px 6px; border:1px solid #000;">Tag</th><th style="padding:8px 6px; border:1px solid #000;">Type</th><th style="padding:8px 6px; border:1px solid #000;">Unit</th><th style="padding:8px 6px; border:1px solid #000;">Location</th><th style="padding:8px 6px; border:1px solid #000;">Status</th><th style="padding:8px 6px; border:1px solid #000;">Last Service</th><th style="padding:8px 6px; border:1px solid #000;">PM Status</th></tr></thead><tbody>${rows || `<tr><td colspan="7" style="padding:10px; text-align:center;">No assets found.</td></tr>`}</tbody></table>`;
  } else if (layout === "generator_log") {
    out += generateTitleBar("GENERATOR & DIESEL LOG");
    const startRaw = document.getElementById("rep_start_date")?.value;
    const endRaw = document.getElementById("rep_end_date")?.value;
    let plantLogs = (cache.utilities || [])
      .filter((u) => u && u.type === "Plant Check")
      .sort(
        (a, b) =>
          new Date(b.date || b.Date || 0) - new Date(a.date || a.Date || 0),
      );

    if (startRaw && endRaw) {
      const s = new Date(startRaw),
        e = new Date(endRaw);
      e.setHours(23, 59, 59, 999);
      plantLogs = plantLogs.filter((u) => {
        const d = new Date(fromSheetDate(u.date || u.Date || "") || 0);
        return d >= s && d <= e;
      });
    }

    const rows = plantLogs
      .map((u) => {
        return `<tr><td style="padding:6px; border:1px solid #000;">${escapeHtml(getUnitNumber(u) || "N/A")}</td><td style="padding:6px; border:1px solid #000;">${formatDateForDisplay(u.date || u.Date)}</td><td style="padding:6px; border:1px solid #000;">${escapeHtml(u.reading || u.Reading || "N/A")}</td><td style="padding:6px; border:1px solid #000;">${escapeHtml(u.meterNo || u.MeterNo || "N/A")}</td><td style="padding:6px; border:1px solid #000;">${escapeHtml(u.amount || u.Amount || "0")}L</td><td style="padding:6px; border:1px solid #000;">${escapeHtml(u.notes || u.Notes || "")}</td></tr>`;
      })
      .join("");

    // Calculate burn rate if we have at least 2 readings for same generator
    let burnRateHtml = "";
    const gen1Logs = plantLogs.filter((u) =>
      String(getUnitNumber(u)).includes("GENERATOR-1"),
    );
    if (gen1Logs.length >= 2) {
      const curr = gen1Logs[0],
        prev = gen1Logs[1];
      const delta =
        parseFloat(curr.reading || 0) - parseFloat(prev.reading || 0);
      const liters = parseFloat(curr.amount || curr.Amount || 0);
      if (delta > 0 && liters > 0) {
        const rate = (liters / delta).toFixed(2);
        burnRateHtml = `<div style="background:#e8f4fd; border:2px solid #0d6efd; border-radius:12px; padding:14px; margin-bottom:15px;"><div style="font-size:11px; font-weight:800; color:#0d6efd; text-transform:uppercase;">Generator 1 Burn Rate</div><div style="font-size:22px; font-weight:900; color:#000;">${rate} L/Hr</div><div style="font-size:12px; color:#666;">Based on last ${delta.toFixed(1)} hours with ${liters}L added</div></div>`;
      }
    }

    out += burnRateHtml;
    out += `<table style="width:100%; border-collapse:collapse; font-size:12px; page-break-inside:auto;"><thead style="display:table-header-group;"><tr style="background:#f4f4f4; -webkit-print-color-adjust:exact;"><th style="padding:8px 6px; border:1px solid #000;">Equipment</th><th style="padding:8px 6px; border:1px solid #000;">Date</th><th style="padding:8px 6px; border:1px solid #000;">Run Hours</th><th style="padding:8px 6px; border:1px solid #000;">Tank Level</th><th style="padding:8px 6px; border:1px solid #000;">Diesel Added</th><th style="padding:8px 6px; border:1px solid #000;">Notes</th></tr></thead><tbody>${rows || `<tr><td colspan="6" style="padding:10px; text-align:center;">No plant logs found.</td></tr>`}</tbody></table>`;
  } else if (layout === "ticket_report") {
    out += generateTitleBar("MAINTENANCE TICKETS REPORT");
    const startRaw = document.getElementById("rep_start_date")?.value;
    const endRaw = document.getElementById("rep_end_date")?.value;
    let tickets = cache.tickets || [];

    if (startRaw && endRaw) {
      const s = new Date(startRaw),
        e = new Date(endRaw);
      e.setHours(23, 59, 59, 999);
      tickets = tickets.filter((t) => {
        const d = new Date(fromSheetDate(t.date || t.Date || "") || 0);
        return d >= s && d <= e;
      });
    }

    const openCount = tickets.filter(
      (t) => String(t.status || t.Status || "").toLowerCase() === "open",
    ).length;
    const resolvedCount = tickets.filter(
      (t) => String(t.status || t.Status || "").toLowerCase() === "resolved",
    ).length;
    const inProgressCount = tickets.filter(
      (t) => String(t.status || t.Status || "").toLowerCase() === "in progress",
    ).length;

    out += `<div style="display:grid; grid-template-columns:1fr 1fr 1fr; gap:10px; margin-bottom:15px;">
      <div style="background:#fdecea; border:2px solid #dc3545; border-radius:12px; padding:12px; text-align:center;"><div style="font-size:11px; font-weight:800; color:#dc3545; text-transform:uppercase;">Open</div><div style="font-size:22px; font-weight:900;">${openCount}</div></div>
      <div style="background:#fff8e1; border:2px solid #ffc107; border-radius:12px; padding:12px; text-align:center;"><div style="font-size:11px; font-weight:800; color:#856404; text-transform:uppercase;">In Progress</div><div style="font-size:22px; font-weight:900;">${inProgressCount}</div></div>
      <div style="background:#e8f5e9; border:2px solid #198754; border-radius:12px; padding:12px; text-align:center;"><div style="font-size:11px; font-weight:800; color:#198754; text-transform:uppercase;">Resolved</div><div style="font-size:22px; font-weight:900;">${resolvedCount}</div></div>
    </div>`;

    const rows = tickets
      .map((t) => {
        const status = String(t.status || t.Status || "").toLowerCase();
        const statusColor =
          status === "resolved"
            ? "#198754"
            : status === "in progress"
              ? "#856404"
              : "#dc3545";
        return `<tr><td style="padding:6px; border:1px solid #000; font-weight:bold;">${escapeHtml(t.ticketId || t.TicketId || "N/A")}</td><td style="padding:6px; border:1px solid #000;">${formatDateForDisplay(t.date || t.Date)}</td><td style="padding:6px; border:1px solid #000;">${escapeHtml(getUnitNumber(t) || "N/A")}</td><td style="padding:6px; border:1px solid #000;">${escapeHtml(t.category || t.Category || "N/A")}</td><td style="padding:6px; border:1px solid #000; color:${statusColor}; font-weight:bold;">${escapeHtml(String(t.status || t.Status || "OPEN").toUpperCase())}</td><td style="padding:6px; border:1px solid #000;">${escapeHtml(t.description || t.Description || "")}</td></tr>`;
      })
      .join("");

    out += `<table style="width:100%; border-collapse:collapse; font-size:12px; page-break-inside:auto;"><thead style="display:table-header-group;"><tr style="background:#f4f4f4; -webkit-print-color-adjust:exact;"><th style="padding:8px 6px; border:1px solid #000;">Ticket ID</th><th style="padding:8px 6px; border:1px solid #000;">Date</th><th style="padding:8px 6px; border:1px solid #000;">Unit</th><th style="padding:8px 6px; border:1px solid #000;">Category</th><th style="padding:8px 6px; border:1px solid #000;">Status</th><th style="padding:8px 6px; border:1px solid #000;">Description</th></tr></thead><tbody>${rows || `<tr><td colspan="6" style="padding:10px; text-align:center;">No tickets found.</td></tr>`}</tbody></table>`;
  } else if (layout === "daily_operations") {
    out += generateTitleBar("DAILY OPERATIONS REPORT");
    const reportDate = document.getElementById("rep-param-date")?.value;
    if (!reportDate) {
      showToast("Please select a report date.", "warning");
      return;
    }
    const targetDate = new Date(reportDate);
    targetDate.setHours(0, 0, 0, 0);
    const nextDay = new Date(targetDate);
    nextDay.setDate(nextDay.getDate() + 1);

    const dayTickets = (cache.tickets || []).filter((t) => {
      const d = new Date(fromSheetDate(t.date || t.Date || "") || 0);
      return d >= targetDate && d < nextDay;
    });
    const dayUtilities = (cache.utilities || []).filter((u) => {
      const d = new Date(fromSheetDate(u.date || u.Date || "") || 0);
      return d >= targetDate && d < nextDay;
    });

    out += `<div style="margin-bottom:15px;"><strong>Report Date:</strong> ${formatDateForDisplay(reportDate)}</div>`;

    out += `<h3 style="font-size:13px; font-weight:900; text-transform:uppercase; margin:15px 0 8px 0; border-bottom:1px solid #000; padding-bottom:4px;">Maintenance Tickets (${dayTickets.length})</h3>`;
    out += `<table style="width:100%; border-collapse:collapse; font-size:12px; margin-bottom:15px;"><thead><tr style="background:#f4f4f4;"><th style="padding:6px; border:1px solid #000;">ID</th><th style="padding:6px; border:1px solid #000;">Unit</th><th style="padding:6px; border:1px solid #000;">Category</th><th style="padding:6px; border:1px solid #000;">Status</th></tr></thead><tbody>${dayTickets.map((t) => `<tr><td style="padding:6px; border:1px solid #ccc;">${escapeHtml(t.ticketId || t.TicketId)}</td><td style="padding:6px; border:1px solid #ccc;">${escapeHtml(getUnitNumber(t) || "N/A")}</td><td style="padding:6px; border:1px solid #ccc;">${escapeHtml(t.category || t.Category || "")}</td><td style="padding:6px; border:1px solid #ccc;">${escapeHtml(t.status || t.Status || "")}</td></tr>`).join("") || `<tr><td colspan="4" style="padding:10px; text-align:center;">No tickets</td></tr>`}</tbody></table>`;

    out += `<h3 style="font-size:13px; font-weight:900; text-transform:uppercase; margin:15px 0 8px 0; border-bottom:1px solid #000; padding-bottom:4px;">Utility Logs (${dayUtilities.length})</h3>`;
    out += `<table style="width:100%; border-collapse:collapse; font-size:12px;"><thead><tr style="background:#f4f4f4;"><th style="padding:6px; border:1px solid #000;">Unit</th><th style="padding:6px; border:1px solid #000;">Type</th><th style="padding:6px; border:1px solid #000;">Reading</th><th style="padding:6px; border:1px solid #000;">Amount</th></tr></thead><tbody>${dayUtilities.map((u) => `<tr><td style="padding:6px; border:1px solid #ccc;">${escapeHtml(getUnitNumber(u) || "N/A")}</td><td style="padding:6px; border:1px solid #ccc;">${escapeHtml(u.type || u.Type || "")}</td><td style="padding:6px; border:1px solid #ccc;">${escapeHtml(u.reading || u.Reading || "N/A")}</td><td style="padding:6px; border:1px solid #ccc; text-align:right;">N${formatMoney(u.amount || u.Amount || 0)}</td></tr>`).join("") || `<tr><td colspan="4" style="padding:10px; text-align:center;">No utility logs</td></tr>`}</tbody></table>`;
  } else if (layout === "monthly_fm") {
    out += generateTitleBar("MONTHLY FM REPORT");
    const fromVal = document.getElementById("rep-param-month-from")?.value;
    const toVal = document.getElementById("rep-param-month-to")?.value;
    if (!fromVal || !toVal) {
      showToast("Please select a From and To month.", "warning");
      return;
    }
    const [fromYear, fromMonth] = fromVal.split("-");
    const [toYear, toMonth] = toVal.split("-");
    const monthStart = new Date(parseInt(fromYear), parseInt(fromMonth) - 1, 1);
    const monthEnd = new Date(
      parseInt(toYear),
      parseInt(toMonth),
      0,
      23,
      59,
      59,
      999,
    );
    if (monthEnd < monthStart) {
      showToast("'To' month can't be before 'From' month.", "warning");
      return;
    }

    const monthTickets = (cache.tickets || []).filter((t) => {
      const d = new Date(fromSheetDate(t.date || t.Date || "") || 0);
      return d >= monthStart && d <= monthEnd;
    });
    const monthPayments = (cache.payments || []).filter((p) => {
      const d = new Date(fromSheetDate(p.date || p.Date || "") || 0);
      return d >= monthStart && d <= monthEnd;
    });

    const totalInflow = monthPayments
      .filter((p) => p.direction === "INFLOW")
      .reduce((s, p) => s + parseFloat(p.amount || p.Amount || 0), 0);
    const totalOutflow = monthPayments
      .filter((p) => p.direction === "OUTFLOW")
      .reduce((s, p) => s + parseFloat(p.amount || p.Amount || 0), 0);
    const netPosition = totalInflow - totalOutflow;

    out += `<div style="display:grid; grid-template-columns:1fr 1fr; gap:12px; margin-bottom:20px;">
      <div style="background:#e8f4fd; border:2px solid #0d6efd; border-radius:12px; padding:14px; text-align:center; page-break-inside:avoid;"><div style="font-size:11px; font-weight:800; color:#0d6efd; text-transform:uppercase;">Tickets Logged</div><div style="font-size:22px; font-weight:900;">${monthTickets.length}</div></div>
    </div>`;

    out += `<div style="background:#f8f9fa; border:2px solid #000; border-radius:12px; padding:16px; margin-bottom:20px; text-align:center;">
      <div style="display:grid; grid-template-columns:1fr 1fr; gap:12px;">
        <div><div style="font-size:11px; font-weight:800; text-transform:uppercase; color:#198754;">Total Inflow</div><div style="font-size:20px; font-weight:900; color:#198754;">N${formatMoney(totalInflow)}</div></div>
        <div><div style="font-size:11px; font-weight:800; text-transform:uppercase; color:#dc3545;">Total Outflow</div><div style="font-size:20px; font-weight:900; color:#dc3545;">N${formatMoney(totalOutflow)}</div></div>
      </div>
      <div style="border-top:1px solid #adb5bd; margin-top:10px; padding-top:10px;">
        <div style="font-size:11px; font-weight:800; text-transform:uppercase;">Net Position</div>
        <div style="font-size:24px; font-weight:900; color:${netPosition >= 0 ? "#198754" : "#dc3545"};">${netPosition >= 0 ? "" : "-"}N${formatMoney(Math.abs(netPosition))}</div>
      </div>
    </div>`;
  } else if (layout === "kpi_dashboard") {
    out += generateTitleBar("EXECUTIVE KPI DASHBOARD");

    const fromVal = document.getElementById("rep-param-month-from")?.value;
    const toVal = document.getElementById("rep-param-month-to")?.value;
    if (!fromVal || !toVal) {
      showToast("Please select a From and To month.", "warning");
      return;
    }
    const [fromYear, fromMonth] = fromVal.split("-").map(Number);
    const [toYear, toMonth] = toVal.split("-").map(Number);
    const monthStart = new Date(fromYear, fromMonth - 1, 1);
    const monthEnd = new Date(toYear, toMonth, 0, 23, 59, 59, 999);
    if (monthEnd < monthStart) {
      showToast("'To' month can't be before 'From' month.", "warning");
      return;
    }
    const dayBeforeStart = new Date(monthStart.getTime() - 1);

    // [FEATURE] Service Charge/Petty Cash/Energy are manager+-only
    // sections — fetched here (not from cache, since none of the
    // three participate in getAllData). This whole report is now
    // filtered out of the picker for non-managers (see the dropdown
    // population above), so reaching this point already implies the
    // role check passed. OccupancyLog is the same history Service
    // Charge uses to determine who was occupying a unit on a given
    // date — reused here to work out occupancy AS OF a specific date,
    // not just its live status right now.
    // [BUG FIX] One bundled request instead of four separate ones —
    // each individual request pays Apps Script's redirect-based
    // execution model once (POST -> 302 -> one-time execution URL),
    // and that redirect step has shown a real, evidenced chance of
    // dropping the POST body and 404ing before reaching Code.gs at
    // all. Sequential calls and spacing between them reduced how
    // often that happened, but didn't eliminate it — one request
    // means one chance instead of four, which is the more direct fix.
    // callApiStrict still retries this single call on failure and
    // returns null (not a stale/empty fallback) so a dropped
    // connection here shows "Unavailable" honestly rather than a
    // confident-looking wrong number.
    const bundled = await callApiStrict("getKpiDashboardData", {});
    const scLedger = bundled ? bundled.serviceCharge : null;
    const pettyCashLedger = bundled ? bundled.pettyCash : null;
    const energyLedger = bundled ? bundled.energy : null;
    const occupancyLog = bundled ? bundled.occupancyLog : null;
    const inventoryItems = bundled ? bundled.inventoryItems : null;
    const inventoryMovements = bundled ? bundled.inventoryMovements : null;

    // [BUG FIX] The headline cards and Net Position now reflect the
    // END of the selected period, not "right now" — with a range
    // picker in place, showing today's live numbers while the user
    // has a past period selected was confusing and inconsistent with
    // the breakdown table below, which was already period-anchored.
    // Selecting the current month naturally converges on today's
    // actual figures anyway, since nothing is dated in the future.
    // excludeRow is optional — when provided, matching rows are
    // skipped entirely (neither credited nor debited). Used for the
    // Service Charge pool here: the pool is the cash the estate still
    // holds OUTSIDE Petty Cash, so a transfer into Petty Cash (a Topup)
    // is deducted from it, and an expense later paid FROM Petty Cash is
    // left out — that money already left the pool when it was
    // transferred, and deducting it again would count it twice. (This
    // deliberately differs from the live Service Charge screen, which
    // treats a topup as a pure transfer and so still counts cash held
    // in Petty Cash as part of the pool.)
    function ledgerBalanceAsOf(ledger, asOfDate, positiveDirection, excludeRow) {
      const cutoff = asOfDate ? new Date(asOfDate).getTime() : null;
      let balance = 0;
      (ledger || []).forEach((r) => {
        if (!r) return;
        if (excludeRow && excludeRow(r)) return;
        const rowTime = new Date(r.date).getTime();
        if (cutoff !== null && (isNaN(rowTime) || rowTime > cutoff)) return;
        const amt = Number(r.amount) || 0;
        balance += String(r.direction).toLowerCase() === positiveDirection ? amt : -amt;
      });
      return balance;
    }
    const paidFromPettyCash = (r) => String(r.paidFromPettyCash).toLowerCase() === "yes";
    function monthActivityByDirection(ledger, positiveDirection, excludeRow) {
      return activityInRange(ledger, positiveDirection, monthStart, monthEnd, excludeRow);
    }
    // [FEATURE] Same credit/debit split as monthActivityByDirection,
    // but against an explicit range rather than the report's own
    // monthStart/monthEnd — used by the Monthly Totals breakdown below
    // to total each individual calendar month inside a longer (e.g.
    // full-year) selected period.
    function activityInRange(ledger, positiveDirection, rangeStart, rangeEnd, excludeRow) {
      let credit = 0;
      let debit = 0;
      (ledger || []).forEach((r) => {
        if (!r) return;
        if (excludeRow && excludeRow(r)) return;
        const d = new Date(r.date);
        if (isNaN(d.getTime()) || d < rangeStart || d > rangeEnd) return;
        const amt = Math.abs(Number(r.amount) || 0);
        if (String(r.direction).toLowerCase() === positiveDirection) credit += amt;
        else debit += amt;
      });
      return { credit, debit };
    }

    const occupancyLogFailed = occupancyLog === null;
    const occupancyLogSafe = Array.isArray(occupancyLog) ? occupancyLog : [];
    const realApts = (cache.apts || []).filter(
      (a) => a && String(a.type || a.Type || "").toLowerCase() !== "services",
    );
    function occupiedCountAsOf(cutoffDate) {
      return realApts.filter((a) =>
        wasApartmentOccupiedDuringPeriod(getUnitNumber(a), occupancyLogSafe, cutoffDate, cutoffDate, a),
      ).length;
    }
    function occupancyRateAsOf(cutoffDate) {
      return realApts.length > 0 ? (occupiedCountAsOf(cutoffDate) / realApts.length) * 100 : 0;
    }

    const totalApts = realApts.length;
    // A failed OccupancyLog fetch would otherwise silently read as
    // "nobody has ever moved in" (0% for both), which looks like a
    // real, if surprising, result rather than the error it actually
    // is — same reasoning as the three ledger balances below.
    const openingOccupancyRate = occupancyLogFailed ? null : occupancyRateAsOf(monthStart);
    const closingOccupancyRate = occupancyLogFailed ? null : occupancyRateAsOf(monthEnd);
    const closingOccupiedCount = occupancyLogFailed ? null : occupiedCountAsOf(monthEnd);

    const scBalance = Array.isArray(scLedger) ? ledgerBalanceAsOf(scLedger, monthEnd, "credit", paidFromPettyCash) : null;
    // Petty Cash balance = the ledger's own total. Stock and equipment
    // bought with Petty Cash are real ledger outflows (ticked "paid from
    // Petty Cash"), so nothing is estimated or subtracted on top, and it
    // always agrees with the Petty Cash ledger and its printed report.
    const pettyCashBalance = Array.isArray(pettyCashLedger) ? ledgerBalanceAsOf(pettyCashLedger, monthEnd, "inflow") : null;
    const energyBalance = Array.isArray(energyLedger) ? ledgerBalanceAsOf(energyLedger, monthEnd, "inflow") : null;

    // [FEATURE] Net Position deliberately excludes Energy — it's
    // Service Charge + Petty Cash only. Energy still gets its own
    // headline card and its own row in the Period Breakdown table
    // below; it's just not folded into this particular sum. Net
    // Position only sums whichever of the two actually loaded — one
    // failed fetch (e.g. a transient error) shouldn't make the other
    // balance look wrong by folding a silent zero into the total;
    // it's excluded from the sum entirely, same as it shows
    // "Unavailable" rather than "N0.00" in its own card.
    const netPositionBalances = [scBalance, pettyCashBalance];
    const netPosition = netPositionBalances.some((v) => v !== null)
      ? netPositionBalances.reduce((s, v) => s + (v || 0), 0)
      : null;

    const balanceCard = (label, value, color) =>
      `<div style="background:#fff; border:2px solid #000; border-radius:12px; padding:14px; text-align:center; page-break-inside:avoid;">
        <div style="font-size:11px; font-weight:800; text-transform:uppercase; color:var(--muted, #666);">${escapeHtml(label)}</div>
        <div style="font-size:20px; font-weight:900; color:${value === null ? "#999" : value >= 0 ? color : "#dc3545"};">${value === null ? "Unavailable" : `${value >= 0 ? "" : "-"}N${formatMoney(Math.abs(value))}`}</div>
      </div>`;

    const asOfLabel = monthEnd.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });

    out += `<div style="display:grid; grid-template-columns:1fr 1fr 1fr 1fr; gap:12px; margin-bottom:20px;">
      <div style="background:#e8f4fd; border:2px solid #0d6efd; border-radius:12px; padding:14px; text-align:center; page-break-inside:avoid;"><div style="font-size:11px; font-weight:800; color:#0d6efd; text-transform:uppercase;">Occupancy Rate</div><div style="font-size:28px; font-weight:900; color:${closingOccupancyRate === null ? "#999" : "inherit"};">${closingOccupancyRate === null ? "Unavailable" : closingOccupancyRate.toFixed(1) + "%"}</div><div style="font-size:12px; color:#666;">${closingOccupancyRate === null ? "Couldn't load occupancy data" : `${closingOccupiedCount} / ${totalApts} units as of ${escapeHtml(asOfLabel)}`}</div></div>
      ${balanceCard("Service Charge Pool (less transfers to Petty Cash)", scBalance, "#198754")}
      ${balanceCard("Petty Cash", pettyCashBalance, "#198754")}
      ${balanceCard("Energy", energyBalance, "#198754")}
    </div>`;

    out += `<div style="display:grid; grid-template-columns:1fr; gap:12px; margin-bottom:20px;">
      <div style="background:#e8f5e9; border:2px solid #198754; border-radius:12px; padding:14px; text-align:center; page-break-inside:avoid;"><div style="font-size:11px; font-weight:800; color:#198754; text-transform:uppercase;">Net Position as of ${escapeHtml(asOfLabel)} (Service Charge Pool + Unspent Petty Cash)</div><div style="font-size:24px; font-weight:900; color:${netPosition === null ? "#999" : netPosition >= 0 ? "#198754" : "#dc3545"};">${netPosition === null ? "Unavailable" : `${netPosition >= 0 ? "" : "-"}N${formatMoney(Math.abs(netPosition))}`}</div></div>
    </div>`;

    // [FEATURE] Period breakdown — Opening (balance/rate at the start
    // of the selected From month), Period Activity (total unsigned
    // activity for the ledgers across the whole range; percentage
    // change for occupancy), and Closing (same period-end figures
    // already computed above for the headline cards — reused here
    // rather than recalculated). A single month is just a range where
    // From and To are the same — no special-casing needed.
    const openingScBalance = Array.isArray(scLedger) ? ledgerBalanceAsOf(scLedger, dayBeforeStart, "credit", paidFromPettyCash) : null;
    const openingPettyCashBalance = Array.isArray(pettyCashLedger) ? ledgerBalanceAsOf(pettyCashLedger, dayBeforeStart, "inflow") : null;
    const openingEnergyBalance = Array.isArray(energyLedger) ? ledgerBalanceAsOf(energyLedger, dayBeforeStart, "inflow") : null;

    // [FEATURE] Tools/Consumables value — same "reconstruct value as
    // of a date" approach as the Inventory Stock Valuation report and
    // the Inventory section's own Print Report feature, computed here
    // so they can appear as their own rows in this same breakdown
    // table rather than requiring a separate report.
    function inventoryValueAsOf(itemTypeFilter, asOfDate) {
      return computeInventoryValueAsOf(inventoryItems, inventoryMovements, itemTypeFilter, asOfDate);
    }

    function inventoryActivityInPeriod(itemTypeFilter) {
      if (itemTypeFilter === "tool") {
        // Tools have no disposal tracking — "activity" is just the
        // value of tools newly purchased within the period.
        const credit = Array.isArray(inventoryItems)
          ? inventoryItems
              .filter((i) => i && i.itemType === "tool" && i.purchaseDate)
              .filter((i) => {
                const d = new Date(i.purchaseDate);
                return !isNaN(d.getTime()) && d >= monthStart && d <= monthEnd;
              })
              .reduce((s, i) => s + (Number(i.currentQty) || 0) * (Number(i.unitCost) || 0), 0)
          : null;
        return { credit, debit: credit === null ? null : 0 };
      }
      if (!Array.isArray(inventoryMovements)) return { credit: null, debit: null };
      const periodMoves = inventoryMovements.filter((m) => {
        if (!m) return false;
        const d = new Date(m.date);
        return !isNaN(d.getTime()) && d >= monthStart && d <= monthEnd;
      });
      const credit = periodMoves.filter((m) => m.movementType === "receive").reduce((s, m) => s + (Number(m.totalValue) || 0), 0);
      const debit = periodMoves.filter((m) => m.movementType === "issue").reduce((s, m) => s + Math.abs(Number(m.totalValue) || 0), 0);
      return { credit, debit };
    }

    // Asset values (what the estate holds in stock and equipment) — a
    // different question from what was spent from Petty Cash, which is
    // answered by the Petty Cash row above from the ledger itself.
    const openingToolsValue = inventoryValueAsOf("tool", dayBeforeStart);
    const closingToolsValue = inventoryValueAsOf("tool", monthEnd);
    const toolsActivity = inventoryActivityInPeriod("tool");
    const openingConsumablesValue = inventoryValueAsOf("consumable", dayBeforeStart);
    const closingConsumablesValue = inventoryValueAsOf("consumable", monthEnd);
    const consumablesActivity = inventoryActivityInPeriod("consumable");

    const breakdownRow = (label, opening, credit, debit, closing, isPercent) => {
      const fmt = (v) => {
        if (v === null) return "Unavailable";
        if (isPercent) return `${v.toFixed(1)}%`;
        return `${v >= 0 ? "" : "-"}N${formatMoney(Math.abs(v))}`;
      };
      const fmtSigned = (v) => {
        if (v === null) return "Unavailable";
        if (isPercent) return `${v > 0 ? "+" : ""}${v.toFixed(1)}%`;
        return v > 0 ? `N${formatMoney(v)}` : "—";
      };
      // Credits and non-negative closing balances print in plain black;
      // only a negative closing balance is flagged red, and an
      // unavailable one grey — so red always means "this is overdrawn",
      // not just "this is a closing balance".
      const closingColor = isPercent ? "" : closing === null ? "color:#999;" : closing < 0 ? "color:#dc3545;" : "";
      return `<tr style="border-bottom:1px solid #eee;">
        <td style="padding:8px 6px; font-weight:700;">${escapeHtml(label)}</td>
        <td style="padding:8px 6px; text-align:right;">${fmt(opening)}</td>
        <td style="padding:8px 6px; text-align:right;">${fmtSigned(credit)}</td>
        <td style="padding:8px 6px; text-align:right; color:#dc3545;">${fmtSigned(debit)}</td>
        <td style="padding:8px 6px; text-align:right; font-weight:700; ${closingColor}">${fmt(closing)}</td>
      </tr>`;
    };

    // [FEATURE] Split into two separate boxes — Occupancy/Service
    // Charge/Petty Cash (the estate's core financial position) in one,
    // Energy/Tools/Consumables (asset and utility tracking, a
    // different kind of number) in a second box below it — rather
    // than one long table mixing both kinds of rows together.
    const periodLabel = `${escapeHtml(monthStart.toLocaleString("en-US", { month: "short", year: "numeric" }))}${monthStart.getFullYear() === monthEnd.getFullYear() && monthStart.getMonth() === monthEnd.getMonth() ? "" : ` – ${escapeHtml(monthEnd.toLocaleString("en-US", { month: "short", year: "numeric" }))}`}`;
    // [BUG FIX] width:189mm (not 100%) — same fix already applied to
    // the Inventory print tables earlier this session: a percentage
    // width stretches to fill the page based on content-sized columns,
    // which clips the left/right borders when this prints. An explicit
    // width avoids that mismatch.
    const breakdownTableHeader = `<table style="width:189mm; border-collapse:collapse; font-size:13px; border:1px solid #000;">
        <thead><tr style="border-bottom:2px solid #000; text-align:left;">
          <th style="padding:8px 6px;">Item</th>
          <th style="padding:8px 6px; text-align:right;">Opening Balance</th>
          <th style="padding:8px 6px; text-align:right;">Credit</th>
          <th style="padding:8px 6px; text-align:right;">Debit</th>
          <th style="padding:8px 6px; text-align:right;">Closing Balance</th>
        </tr></thead>
        <tbody>`;

    out += `<div class="fp-keep-together" style="background:#fff; border:2px solid #000; border-radius:12px; padding:16px; margin-top:12px;">
      <h3 style="font-size:13px; font-weight:900; text-transform:uppercase; margin:0 0 12px 0; border-bottom:1px solid #ccc; padding-bottom:4px;">Period Breakdown — ${periodLabel}</h3>
      ${breakdownTableHeader}
          ${(() => {
            const activity = Array.isArray(scLedger) ? monthActivityByDirection(scLedger, "credit", paidFromPettyCash) : null;
            return breakdownRow(
              "Service Charge Pool",
              openingScBalance,
              activity ? activity.credit : null,
              activity ? activity.debit : null,
              scBalance,
              false,
            );
          })()}
          ${(() => {
            const activity = Array.isArray(pettyCashLedger) ? monthActivityByDirection(pettyCashLedger, "inflow") : null;
            return breakdownRow(
              "Petty Cash",
              openingPettyCashBalance,
              activity ? activity.credit : null,
              activity ? activity.debit : null,
              pettyCashBalance,
              false,
            );
          })()}
        </tbody>
      </table>
    </div>
    <div class="fp-keep-together" style="background:#fff; border:2px solid #000; border-radius:12px; padding:16px; margin-top:12px;">
      <h3 style="font-size:13px; font-weight:900; text-transform:uppercase; margin:0 0 12px 0; border-bottom:1px solid #ccc; padding-bottom:4px;">Energy &amp; Inventory — ${periodLabel}</h3>
      ${breakdownTableHeader}
          ${(() => {
            const activity = Array.isArray(energyLedger) ? monthActivityByDirection(energyLedger, "inflow") : null;
            return breakdownRow(
              "Energy",
              openingEnergyBalance,
              activity ? activity.credit : null,
              activity ? activity.debit : null,
              energyBalance,
              false,
            );
          })()}
          ${breakdownRow("Tools / Equipment Value", openingToolsValue, toolsActivity.credit, toolsActivity.debit, closingToolsValue, false)}
          ${breakdownRow("Consumables Value", openingConsumablesValue, consumablesActivity.credit, consumablesActivity.debit, closingConsumablesValue, false)}
        </tbody>
      </table>
    </div>
    ${(() => {
      // [FEATURE] Monthly Totals — walks every calendar month from the
      // From month to the To month, inclusive, totaling each ledger's
      // credit/debit activity within that single month and the
      // occupancy rate as of that month's end — the same building
      // blocks already used for the headline cards above, just run
      // once per month instead of once for the whole period.
      const monthKeys = [];
      let cursor = new Date(monthStart.getFullYear(), monthStart.getMonth(), 1);
      const limit = new Date(monthEnd.getFullYear(), monthEnd.getMonth(), 1);
      while (cursor <= limit) {
        monthKeys.push({ y: cursor.getFullYear(), m: cursor.getMonth() });
        cursor = new Date(cursor.getFullYear(), cursor.getMonth() + 1, 1);
      }
      // [FEATURE] A single-month run (the ordinary current-month
      // dashboard) would otherwise show just the one row already
      // covered by the headline cards above — instead, trail it back
      // 5 more months so there's always a 6-month trend to read, even
      // when only one month was explicitly selected. An explicit
      // multi-month range (e.g. the Yearly Executive Summary) is left
      // exactly as selected.
      if (monthKeys.length <= 1) {
        const anchor = monthKeys[0] || { y: monthStart.getFullYear(), m: monthStart.getMonth() };
        monthKeys.length = 0;
        for (let i = 5; i >= 0; i--) {
          const d = new Date(anchor.y, anchor.m - i, 1);
          monthKeys.push({ y: d.getFullYear(), m: d.getMonth() });
        }
      }

      const monthRows = monthKeys
        .map(({ y, m }) => {
          const subStart = new Date(y, m, 1);
          const subEnd = new Date(y, m + 1, 0, 23, 59, 59, 999);
          const label = subStart.toLocaleString("en-US", { month: "short", year: "numeric" });
          const scAct = Array.isArray(scLedger) ? activityInRange(scLedger, "credit", subStart, subEnd, paidFromPettyCash) : null;
          const pcAct = Array.isArray(pettyCashLedger) ? activityInRange(pettyCashLedger, "inflow", subStart, subEnd) : null;
          const enAct = Array.isArray(energyLedger) ? activityInRange(energyLedger, "inflow", subStart, subEnd) : null;
          const occRate = occupancyLogFailed ? null : occupancyRateAsOf(subEnd);
          const fmtAmt = (v) => (v === null ? "—" : `N${formatMoney(v)}`);
          const fmtPct = (v) => (v === null ? "—" : `${v.toFixed(1)}%`);
          // [FEATURE] A heavier left border on the first column of each
          // ledger group (Service Charge / Petty Cash / Energy /
          // Occupancy) — the header row's colspan groups already imply
          // the grouping, but without a visible divider the numbers
          // all run together into one undifferentiated row.
          const GROUP_DIVIDER = "border-left:1px solid #000;";
          return `<tr style="border-bottom:1px solid #eee;">
            <td style="padding:7px 6px; font-weight:700;">${escapeHtml(label)}</td>
            <td style="padding:7px 6px; text-align:right; color:#198754; ${GROUP_DIVIDER}">${fmtAmt(scAct ? scAct.credit : null)}</td>
            <td style="padding:7px 6px; text-align:right; color:#dc3545;">${fmtAmt(scAct ? scAct.debit : null)}</td>
            <td style="padding:7px 6px; text-align:right; color:#198754; ${GROUP_DIVIDER}">${fmtAmt(pcAct ? pcAct.credit : null)}</td>
            <td style="padding:7px 6px; text-align:right; color:#dc3545;">${fmtAmt(pcAct ? pcAct.debit : null)}</td>
            <td style="padding:7px 6px; text-align:right; color:#198754; ${GROUP_DIVIDER}">${fmtAmt(enAct ? enAct.credit : null)}</td>
            <td style="padding:7px 6px; text-align:right; color:#dc3545;">${fmtAmt(enAct ? enAct.debit : null)}</td>
            <td style="padding:7px 6px; text-align:right; font-weight:700; ${GROUP_DIVIDER}">${fmtPct(occRate)}</td>
          </tr>`;
        })
        .join("");

      return `<div class="fp-keep-together" style="background:#fff; border:2px solid #000; border-radius:12px; padding:16px; margin-top:12px; page-break-inside:avoid;">
        <h3 style="font-size:13px; font-weight:900; text-transform:uppercase; margin:0 0 12px 0; border-bottom:1px solid #ccc; padding-bottom:4px;">Monthly Totals</h3>
        <table style="width:189mm; border-collapse:collapse; font-size:12px; border:1px solid #000;">
          <thead>
            <tr style="border-bottom:2px solid #000; text-align:right;">
              <th style="padding:7px 6px; text-align:left;" rowspan="2">Month</th>
              <th style="padding:7px 6px; border-left:1px solid #000;" colspan="2">Service Charge</th>
              <th style="padding:7px 6px; border-left:1px solid #000;" colspan="2">Petty Cash</th>
              <th style="padding:7px 6px; border-left:1px solid #000;" colspan="2">Energy</th>
              <th style="padding:7px 6px; border-left:1px solid #000;" rowspan="2">Occupancy</th>
            </tr>
            <tr style="border-bottom:2px solid #000; text-align:right; font-size:11px; color:#666;">
              <th style="padding:0 6px 6px; border-left:1px solid #000;">Inflow</th>
              <th style="padding:0 6px 6px;">Outflow</th>
              <th style="padding:0 6px 6px; border-left:1px solid #000;">Inflow</th>
              <th style="padding:0 6px 6px;">Outflow</th>
              <th style="padding:0 6px 6px; border-left:1px solid #000;">Inflow</th>
              <th style="padding:0 6px 6px;">Outflow</th>
            </tr>
          </thead>
          <tbody>${monthRows}</tbody>
        </table>
      </div>`;
    })()}`;
  } else if (layout === "data_quality") {
    out += generateTitleBar("DATA QUALITY AUDIT");
    const issues = buildDataQualityIssues();
    const rows = issues
      .map(
        (issue) => `<tr>
          <td style="padding:6px; border:1px solid #000; font-weight:bold;">${escapeHtml(issue.area)}</td>
          <td style="padding:6px; border:1px solid #000;">${escapeHtml(issue.record)}</td>
          <td style="padding:6px; border:1px solid #000;">${escapeHtml(issue.issue)}</td>
          <td style="padding:6px; border:1px solid #000;">${escapeHtml(issue.severity)}</td>
        </tr>`,
      )
      .join("");
    out += `<div style="display:grid; grid-template-columns:1fr 1fr; gap:12px; margin-bottom:15px;">
      <div style="background:#fdecea; border:2px solid #dc3545; border-radius:12px; padding:14px; text-align:center;"><div style="font-size:11px; font-weight:800; color:#dc3545; text-transform:uppercase;">Issues Found</div><div style="font-size:24px; font-weight:900;">${issues.length}</div></div>
      <div style="background:#e8f5e9; border:2px solid #198754; border-radius:12px; padding:14px; text-align:center;"><div style="font-size:11px; font-weight:800; color:#198754; text-transform:uppercase;">Records Checked</div><div style="font-size:24px; font-weight:900;">${getTotalRecordCount()}</div></div>
    </div>`;
    out += `<table style="width:100%; border-collapse:collapse; font-size:12px;"><thead style="display:table-header-group;"><tr style="background:#f4f4f4;"><th style="padding:8px 6px; border:1px solid #000;">Area</th><th style="padding:8px 6px; border:1px solid #000;">Record</th><th style="padding:8px 6px; border:1px solid #000;">Issue</th><th style="padding:8px 6px; border:1px solid #000;">Severity</th></tr></thead><tbody>${rows || `<tr><td colspan="4" style="padding:10px; text-align:center;">No data quality issues found.</td></tr>`}</tbody></table>`;
  } else {
    out += `<p style="padding:20px; font-weight:700; color:var(--muted);">Report type not available. Please select a different report.</p>`;
  }

  out += `</div>`;
  const ref = generateReportRef("RPT");
  const wrapped = wrapReportContent(
    out,
    layout.replace(/_/g, " ").toUpperCase(),
    ref,
    false,
  );
  if (viewport) viewport.innerHTML = wrapped;
  const printContainer = document.getElementById("report-print-container");
  if (printContainer) printContainer.innerHTML = wrapped;
  window.currentReportFilename = "Facility_Report_" + Date.now();
  window.currentReportAttachmentManifest = [];
  window.currentReportTitle = layout;
  window.currentReportShowTitleLine = false;
  window.currentReportRef = ref;
  window.currentReportRawContent = out;
  setOnscreenPreviewCardDisplay("block");
  });
}

function getTotalRecordCount() {
  return [
    cache.apts,
    cache.assets,
    cache.tickets,
    cache.inventory,
    cache.staff,
    cache.vendors,
    cache.utilities,
    cache.payments,
  ].reduce((sum, list) => sum + (Array.isArray(list) ? list.length : 0), 0);
}

function buildDataQualityIssues() {
  const issues = [];
  const add = (area, record, issue, severity = "Medium") =>
    issues.push({ area, record: String(record || "N/A"), issue, severity });

  (cache.apts || []).forEach((a) => {
    const unit = getUnitNumber(a);
    if (!unit) add("Apartments", a.tenant || a.Tenant, "Missing unit/apartment number", "High");
    if (!a.type && !a.Type) add("Apartments", unit, "Missing unit type");
  });
  (cache.assets || []).forEach((a) => {
    if (isRecordArchived("asset", a)) return;
    const tag = a.tag || a.Tag;
    if (!tag) add("Assets", getUnitNumber(a), "Missing asset tag", "High");
    if (!getUnitNumber(a)) add("Assets", tag, "Missing linked unit/service area");
    if ((a.photos || a.Photos || "").includes("drive.google.com") && !extractDriveFileId(a.photos || a.Photos)) {
      add("Assets", tag, "Photo link is not a supported Drive file URL");
    }
  });
  (cache.tickets || []).forEach((t) => {
    const id = t.ticketId || t.TicketId;
    if (!id) add("Maintenance", getUnitNumber(t), "Missing ticket ID", "High");
    if (!t.date && !t.Date) add("Maintenance", id, "Missing ticket date");
    if (!t.description && !t.Description) add("Maintenance", id, "Missing description");
  });
  (cache.payments || []).forEach((p) => {
    const id = p.paymentId || p.PaymentId;
    if (!id) add("Payments", p.party || p.Party, "Missing payment ID", "High");
    if (!p.direction && !p.Direction) add("Payments", id, "Missing direction");
    if (!p.party && !p.Party) add("Payments", id, "Missing party");
    try {
      const stages = p.stages || p.Stages ? JSON.parse(p.stages || p.Stages) : [];
      const stageTotal = stages.reduce((sum, s) => sum + (parseFloat(s.amount) || 0), 0);
      const total = parseFloat(p.totalJobValue || p.TotalJobValue || 0);
      if (total && stageTotal > total) add("Payments", id, "Payment stages exceed total contract value", "High");
    } catch (e) {
      add("Payments", id, "Invalid payment stages JSON", "High");
    }
  });
  return issues;
}

function downloadCurrentReportCSV() {
  const source = document.getElementById("report-preview-viewport");
  if (!source || !source.innerHTML.trim()) {
    showToast("Please generate a report first.", "warning");
    return;
  }
  const rows = [];
  source.querySelectorAll("table").forEach((table) => {
    table.querySelectorAll("tr").forEach((tr) => {
      const cells = [...tr.querySelectorAll("th,td")].map((cell) =>
        `"${String(cell.textContent || "").replace(/\s+/g, " ").trim().replace(/"/g, '""')}"`,
      );
      if (cells.length) rows.push(cells.join(","));
    });
    rows.push("");
  });
  if (!rows.length) {
    showToast("No table data found for CSV export.", "warning");
    return;
  }
  const blob = new Blob([rows.join("\n")], { type: "text/csv;charset=utf-8" });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = `${window.currentReportFilename || "Facility_Report"}.csv`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  showToast("CSV exported", "success");
}

// =========================================================
// § COMPREHENSIVE FINANCIAL LEDGER
// =========================================================
function generateComprehensiveFinancialLedger() {
  const viewport = document.getElementById("report-preview-viewport");
  if (!viewport) return;

  const startRaw = document.getElementById("rep_start_date")?.value;
  const endRaw = document.getElementById("rep_end_date")?.value;
  if (!startRaw || !endRaw) {
    showToast("Please select a date range.", "warning");
    return;
  }
  const startDate = new Date(startRaw);
  const endDate = new Date(endRaw);
  endDate.setHours(23, 59, 59, 999);

  let totalInflow = 0,
    totalOutflow = 0,
    pendingInflow = 0,
    totalUnpaid = 0;

  const inflowPaidRows = [];
  const inflowPendingRows = [];
  (cache.payments || []).forEach((p) => {
    if (!p || p.direction !== "INFLOW") return;
    const d = new Date(fromSheetDate(p.date || p.Date || "") || 0);
    if (d < startDate || d > endDate) return;

    if (p.stages || p.Stages) {
      try {
        const stages = JSON.parse(p.stages || p.Stages);
        const totalContract =
          parseFloat(p.totalJobValue || p.TotalJobValue || 0) || 0;
        const paidStagesTotal = stages.reduce(
          (sum, s) =>
            sum + (s.status === "Paid" ? parseFloat(s.amount) || 0 : 0),
          0,
        );
        const unpaidAmt = Math.max(totalContract - paidStagesTotal, 0);
        stages.forEach((s) => {
          if (s.status === "Paid") {
            totalInflow += parseFloat(s.amount) || 0;
            inflowPaidRows.push({
              id: p.paymentId || p.PaymentId,
              date: p.date || p.Date,
              party: p.party || p.Party || "N/A",
              amount: parseFloat(s.amount) || 0,
              type: p.type || p.Type || "",
              stageLabel: s.label,
            });
          } else {
            inflowPendingRows.push({
              id: p.paymentId || p.PaymentId,
              date: p.date || p.Date,
              party: p.party || p.Party || "N/A",
              amount: parseFloat(s.amount) || 0,
              type: p.type || p.Type || "",
              stageLabel: s.label,
            });
          }
        });
        pendingInflow += unpaidAmt;
      } catch (e) {}
    } else {
      const isCleared =
        String(p.isPaid).toUpperCase() === "TRUE" || p.isPaid === true;
      const amt = parseFloat(p.amount || p.Amount || 0);
      if (isCleared) {
        totalInflow += amt;
        inflowPaidRows.push({
          id: p.paymentId || p.PaymentId,
          date: p.date || p.Date,
          party: p.party || p.Party || "N/A",
          amount: amt,
          type: p.type || p.Type || "",
        });
      } else {
        pendingInflow += amt;
        inflowPendingRows.push({
          id: p.paymentId || p.PaymentId,
          date: p.date || p.Date,
          party: p.party || p.Party || "N/A",
          amount: amt,
          type: p.type || p.Type || "",
        });
      }
    }
  });

  const outflowPaidRows = [];
  const outflowPendingRows = [];
  (cache.payments || []).forEach((p) => {
    if (!p || p.direction !== "OUTFLOW") return;
    const d = new Date(fromSheetDate(p.date || p.Date || "") || 0);
    if (d < startDate || d > endDate) return;

    if (p.stages || p.Stages) {
      try {
        const stages = JSON.parse(p.stages || p.Stages);
        const totalContract =
          parseFloat(p.totalJobValue || p.TotalJobValue || 0) || 0;
        const paidStagesTotal = stages.reduce(
          (sum, s) =>
            sum + (s.status === "Paid" ? parseFloat(s.amount) || 0 : 0),
          0,
        );
        const unpaidAmt = Math.max(totalContract - paidStagesTotal, 0);
        totalUnpaid += unpaidAmt;
        stages.forEach((s) => {
          if (s.status === "Paid") {
            totalOutflow += parseFloat(s.amount) || 0;
            outflowPaidRows.push({
              id: p.paymentId || p.PaymentId,
              date: p.date || p.Date,
              party: p.party || p.Party || "N/A",
              amount: parseFloat(s.amount) || 0,
              type: p.type || p.Type || "",
              stageLabel: s.label,
            });
          } else {
            outflowPendingRows.push({
              id: p.paymentId || p.PaymentId,
              date: p.date || p.Date,
              party: p.party || p.Party || "N/A",
              amount: parseFloat(s.amount) || 0,
              type: p.type || p.Type || "",
              stageLabel: s.label,
            });
          }
        });
      } catch (e) {}
    } else {
      const isCleared =
        String(p.isPaid).toUpperCase() === "TRUE" || p.isPaid === true;
      const amt = parseFloat(p.amount || p.Amount || 0);
      if (isCleared) {
        totalOutflow += amt;
        outflowPaidRows.push({
          id: p.paymentId || p.PaymentId,
          date: p.date || p.Date,
          party: p.party || p.Party || "N/A",
          amount: amt,
          type: p.type || p.Type || "",
        });
      } else {
        totalUnpaid += amt;
        outflowPendingRows.push({
          id: p.paymentId || p.PaymentId,
          date: p.date || p.Date,
          party: p.party || p.Party || "N/A",
          amount: amt,
          type: p.type || p.Type || "",
        });
      }
    }
  });

  const netPosition = totalInflow - totalOutflow;
  const netColor = netPosition >= 0 ? "#198754" : "#dc3545";

  let out = `<div style="font-family:'Helvetica','Inter',sans-serif; color:#000; background:#fff; box-sizing:border-box; width:100%; max-width:900px; margin:0 auto; padding:0; line-height:1.4;">`;

  out += `
    <div style="border-bottom:2px solid #000; padding-bottom:10px; margin-bottom:15px; display:flex; justify-content:space-between; align-items:flex-end;">
      <h2 style="margin:0; font-size:18px; font-weight:900; text-transform:uppercase;">COMPREHENSIVE FINANCIAL LEDGER</h2>
      <div style="text-align:right; font-size:12px;">
        <p style="margin:0; color:#555;">PERIOD:</p>
        <p style="margin:2px 0 0 0; font-weight:bold;">${startDate.toLocaleDateString("en-GB")} &mdash; ${endDate.toLocaleDateString("en-GB")}</p>
      </div>
    </div>`;

  // 1. NET FINANCIAL POSITION
  out += `
    <div style="margin-bottom:25px; page-break-inside:avoid;">
      <h3 style="font-size:14px; font-weight:900; text-transform:uppercase; margin:0 0 10px 0; color:#000; border-bottom:1px solid #000; padding-bottom:4px;">1. Net Financial Position</h3>
      <div style="background:#fff; border:2px solid #000; border-radius:16px; padding:16px; page-break-inside:avoid;">
        <div style="display:flex; justify-content:space-between; align-items:center; padding:8px 0; border-bottom:1px solid #e9ecef;">
          <span style="font-size:14px; font-weight:800; text-transform:uppercase; color:#000; letter-spacing:0.3px;">Total Inflow</span>
          <span style="font-size:16px; font-weight:900; font-family:'Inter',sans-serif; color:#198754;">N${formatMoney(totalInflow)}</span>
        </div>
        <div style="display:flex; justify-content:space-between; align-items:center; padding:8px 0; border-bottom:1px solid #e9ecef;">
          <span style="font-size:14px; font-weight:800; text-transform:uppercase; color:#000; letter-spacing:0.3px;">Pending Inflow</span>
          <span style="font-size:16px; font-weight:900; font-family:'Inter',sans-serif; color:#0d6efd;">N${formatMoney(pendingInflow)}</span>
        </div>
        <div style="display:flex; justify-content:space-between; align-items:center; padding:8px 0; border-bottom:1px solid #e9ecef;">
          <span style="font-size:14px; font-weight:800; text-transform:uppercase; color:#000; letter-spacing:0.3px;">Total Outflow</span>
          <span style="font-size:16px; font-weight:900; font-family:'Inter',sans-serif; color:#dc3545;">N${formatMoney(totalOutflow)}</span>
        </div>
        <div style="display:flex; justify-content:space-between; align-items:center; padding:8px 0; border-bottom:1px solid #e9ecef;">
          <span style="font-size:14px; font-weight:800; text-transform:uppercase; color:#000; letter-spacing:0.3px;">Total Unpaid</span>
          <span style="font-size:16px; font-weight:900; font-family:'Inter',sans-serif; color:#fd7e14;">N${formatMoney(totalUnpaid)}</span>
        </div>
        <div style="border-top:2px solid #adb5bd; margin:10px 0;"></div>
        <div style="display:flex; justify-content:space-between; align-items:center; padding:8px 0;">
          <span style="font-size:14px; font-weight:800; text-transform:uppercase; color:#000; letter-spacing:0.3px;">Net Position</span>
          <span style="font-size:16px; font-weight:900; font-family:'Inter',sans-serif; color:${netColor};">${netPosition < 0 ? "-" : ""}N${formatMoney(Math.abs(netPosition))}</span>
        </div>
      </div>
    </div>`;

  const renderTable = (title, rows, color, isPending) => {
    const total = rows.reduce((sum, r) => sum + r.amount, 0);
    const pendingLabel = isPending ? " &mdash; PENDING" : " &mdash; PAID";
    return `
    <div style="margin-bottom:25px; page-break-inside:avoid;">
      <h3 style="font-size:14px; font-weight:900; text-transform:uppercase; margin:0 0 10px 0; color:${color}; border-bottom:2px solid ${color}; padding-bottom:4px;">${title}${pendingLabel}</h3>
      <table style="width:100%; border-collapse:collapse; font-size:12px; margin-bottom:8px;">
        <thead><tr style="background:#f4f4f4; -webkit-print-color-adjust:exact;">
          <th style="padding:8px 6px; border:1px solid #000; text-align:left;">ID</th>
          <th style="padding:8px 6px; border:1px solid #000; text-align:left;">Date</th>
          <th style="padding:8px 6px; border:1px solid #000; text-align:left;">Party</th>
          <th style="padding:8px 6px; border:1px solid #000; text-align:right;">Amount</th>
          <th style="padding:8px 6px; border:1px solid #000; text-align:left;">Type</th>
        </tr></thead>
        <tbody>
          ${rows
            .map(
              (r) => `<tr>
            <td style="padding:6px; border:1px solid #ccc;">${escapeHtml(r.id)}</td>
            <td style="padding:6px; border:1px solid #ccc;">${formatDateForDisplay(r.date)}</td>
            <td style="padding:6px; border:1px solid #ccc;">${escapeHtml(r.party)}${r.stageLabel ? ` <span style="font-size:10px; color:#666;">(${escapeHtml(r.stageLabel)})</span>` : ""}</td>
            <td style="padding:6px; border:1px solid #ccc; text-align:right; font-weight:700;">N${formatMoney(r.amount)}</td>
            <td style="padding:6px; border:1px solid #ccc;">${escapeHtml(r.type)}</td>
          </tr>`,
            )
            .join("")}
          <tr style="background:#f9f9f9; font-weight:900;">
            <td colspan="3" style="padding:8px; border:1px solid #000; text-align:right;">TOTAL</td>
            <td style="padding:8px; border:1px solid #000; text-align:right; color:${color};">N${formatMoney(total)}</td>
            <td style="padding:8px; border:1px solid #000;"></td>
          </tr>
        </tbody>
      </table>
    </div>`;
  };

  out += renderTable("2. Total Outflow", outflowPaidRows, "#dc3545", false);
  out += renderTable("3. Outflow", outflowPendingRows, "#fd7e14", true);
  out += renderTable("4. Inflow", inflowPaidRows, "#198754", false);
  out += renderTable("5. Inflow", inflowPendingRows, "#0d6efd", true);

  out += `</div>`;

  const ref = generateReportRef("RPT");
  const wrapped = wrapReportContent(out, "Comprehensive Financial Ledger", ref, false);
  viewport.innerHTML = wrapped;
  const printContainer = document.getElementById("report-print-container");
  if (printContainer) printContainer.innerHTML = wrapped;
  window.currentReportFilename = "Comprehensive_Financial_Ledger_" + Date.now();
  window.currentReportAttachmentManifest = [];
  window.currentReportTitle = "Comprehensive Financial Ledger";
  window.currentReportShowTitleLine = false;
  window.currentReportRef = ref;
  window.currentReportRawContent = out;
  setOnscreenPreviewCardDisplay("block");
}

// =========================================================
// § SERVICE CHARGE — OVERALL REPORT
// Manager+ only (see checkBusinessPermission in Code.gs and the
// dropdown filter in handleReportProfileSwitch above). Fetches the
// ledger directly rather than from cache, since it's deliberately
// excluded from getAllData — see Code.gs's comments on why.
// =========================================================
async function generateServiceChargeOverallReport(startDateStr, endDateStr, includeApartmentBreakdowns = false) {
  const viewport = document.getElementById("report-preview-viewport");
  if (!viewport) return;

  viewport.innerHTML = `<p style="padding:20px; color:#666;">Loading Service Charge data...</p>`;

  const [ledger, occupancyLog, pettyLedgerRaw, invItemsRaw, invMovesRaw] = await callApiSequential([
    ["getServiceChargeLedger", {}],
    ["getOccupancyLog", {}],
    ["getPettyCashLedger", {}],
    ["getInventoryItems", {}],
    ["getInventoryMovements", {}],
  ]);
  if (!ledger || !Array.isArray(ledger)) {
    viewport.innerHTML = `<p style="padding:20px; color:#dc3545; font-weight:700;">${escapeHtml((ledger && ledger.message) || "Couldn't load the Service Charge ledger.")}</p>`;
    return;
  }

  const startDate = new Date(startDateStr);
  const endDate = new Date(endDateStr);
  endDate.setHours(23, 59, 59, 999);
  const dayBeforeStart = new Date(startDate.getTime() - 1);

  // Opening/closing pooled balance comes from the same function the
  // live Service Charge summary uses (Modals-core.js), so this report
  // and the live view always agree. A Petty Cash Topup is a pure
  // transfer between tills and is left out of the pool, the lists, and
  // the totals below entirely.
  const pettyLedgerForPool = Array.isArray(pettyLedgerRaw) ? pettyLedgerRaw : null;
  const invItemsForPool = Array.isArray(invItemsRaw) ? invItemsRaw : null;
  const invMovesForPool = Array.isArray(invMovesRaw) ? invMovesRaw : [];
  // Pooled Balance = ledger balance less tools/equipment, consumables
  // and the Petty Cash till (see computePooledBalanceBreakdown).
  const openingBreakdown = computePooledBalanceBreakdown(ledger, pettyLedgerForPool, invItemsForPool, invMovesForPool, dayBeforeStart);
  const closingBreakdown = computePooledBalanceBreakdown(ledger, pettyLedgerForPool, invItemsForPool, invMovesForPool, endDate);
  const openingTotal = openingBreakdown.pooled;
  const closingTotal = closingBreakdown.pooled;

  // Historically-accurate occupancy count for THIS period — not
  // "currently occupied right now," which could be wrong for a report
  // covering a past month if a unit's status has since changed. Falls
  // back to real apartment data for units with no logged history yet.
  const occupancyLogSafe = Array.isArray(occupancyLog) ? occupancyLog : [];
  const realApartments = (cache.apts || []).filter(
    (a) => a && String(a.type || a.Type || "").toLowerCase() !== "services",
  );
  const occupiedDuringPeriod = realApartments.filter((a) =>
    wasApartmentOccupiedDuringPeriod(getUnitNumber(a), occupancyLogSafe, startDateStr, endDateStr, a),
  );

  const periodRows = ledger.filter((row) => {
    if (!row || row.type === "petty_cash_topup") return false;
    const d = new Date(row.date);
    return !isNaN(d.getTime()) && d >= startDate && d <= endDate;
  });

  let totalContributions = 0,
    totalSharedExpense = 0,
    totalApartmentExpense = 0;
  periodRows.forEach((row) => {
    const amt = Number(row.amount) || 0;
    if (row.type === "contribution") totalContributions += amt;
    else if (row.type === "shared_expense") totalSharedExpense += amt;
    else if (row.type === "apartment_expense") totalApartmentExpense += amt;
  });
  // Every expense counts once, including those paid from Petty Cash —
  // topups never appear (see above), so nothing is counted twice.
  const totalExpenses = totalSharedExpense + totalApartmentExpense;

  const typeLabels = { contribution: "Contribution", apartment_expense: "Apartment Expense", shared_expense: "Shared Expense", petty_cash_topup: "Petty Cash Topup" };

  // [FEATURE] Every logged transaction gets one persistent Entry Number
  // (yy/mm/NNN, assigned server-side at logging time — see
  // generateNextServiceChargeEntryNumber in Code.gs). A shared expense
  // is stored as one ledger row per affected apartment, but all of them
  // carry the SAME entry number, since they're one logical transaction
  // — grouped here into a single line item per entry number, matching
  // that transaction-level view. Entries logged before this feature
  // shipped won't have an entryNumber yet — grouped by expenseId as a
  // fallback so they still display sensibly.
  //
  // [BUG FIX] The displayed apartment count now comes from the FULL,
  // unfiltered ledger — not periodRows (already date-filtered to the
  // selected report period) — matching how the Per-Apartment report's
  // own "(N apts)" count is computed. Using periodRows here caused the
  // two reports to disagree on the same expense's unit count if, for
  // any reason, not every one of that expense's linked rows shared the
  // exact same date. The unit count for a shared expense is a fixed
  // fact about that transaction — it shouldn't change depending on
  // which report period you happen to be viewing it through.
  const sharedExpenseFullUnitCounts = {};
  ledger.forEach((row) => {
    if (!row || row.type !== "shared_expense") return;
    const key = row.entryNumber || row.expenseId || row.entryId;
    sharedExpenseFullUnitCounts[key] = (sharedExpenseFullUnitCounts[key] || 0) + 1;
  });

  const entryGroups = {};
  const entryOrder = [];
  periodRows.forEach((row) => {
    const key = row.entryNumber || row.expenseId || row.entryId;
    if (!entryGroups[key]) {
      entryGroups[key] = { ...row, amount: 0, apts: [], fullUnitCount: sharedExpenseFullUnitCounts[key] || 1 };
      entryOrder.push(key);
    }
    entryGroups[key].amount += Number(row.amount) || 0;
    entryGroups[key].apts.push(row.apt);
  });
  const groupedRows = entryOrder.map((key) => entryGroups[key]);

  // [FEATURE] Balance-after-transaction — computed from the FULL
  // ledger's transactions (grouped by entry, same as above) in
  // chronological order, not just the ones falling in the displayed
  // period, so it correctly continues from the pooled balance as it
  // stood before the period started (same principle as Opening Pooled
  // Balance). Each transaction's net effect on the pool is the signed
  // sum of every row belonging to it — a shared expense's total debit
  // across all its apartments, a contribution's credit, etc.
  const fullEntryNet = {};
  const fullEntryDates = {};
  const fullEntryOrder = [];
  ledger.forEach((row) => {
    if (!row || row.type === "petty_cash_topup") return;
    const key = row.entryNumber || row.expenseId || row.entryId;
    if (fullEntryNet[key] === undefined) {
      fullEntryNet[key] = 0;
      fullEntryDates[key] = row.date;
      fullEntryOrder.push(key);
    }
    const amt = Number(row.amount) || 0;
    fullEntryNet[key] += row.direction === "credit" ? amt : -amt;
  });
  const sortedFullKeys = [...fullEntryOrder].sort(
    (a, b) => new Date(fullEntryDates[a]) - new Date(fullEntryDates[b]),
  );
  let runningPoolBalance = 0;
  const poolBalanceAfterEntry = {};
  sortedFullKeys.forEach((key) => {
    runningPoolBalance += fullEntryNet[key];
    poolBalanceAfterEntry[key] = runningPoolBalance;
  });

  const sortedRows = sortByDate(groupedRows, "date", true);
  const activityTable = sortedRows.length
    ? `<table style="width:100%; border-collapse:collapse; font-size:12px; margin-top:8px; table-layout:fixed;">
        <colgroup>
          <col style="width:8%;">
          <col style="width:11%;">
          <col style="width:9%;">
          <col style="width:11%;">
          <col style="width:17%;">
          <col style="width:20%;">
          <col style="width:12%;">
          <col style="width:12%;">
        </colgroup>
        <thead><tr style="border-bottom:2px solid #000; text-align:left;">
          <th style="padding:6px 4px;">Entry #</th>
          <th style="padding:6px 4px;">Date</th>
          <th style="padding:6px 4px;">Apt</th>
          <th style="padding:6px 4px;">Type</th>
          <th style="padding:6px 4px;">Category</th>
          <th style="padding:6px 4px;">Notes</th>
          <th style="padding:6px 2px; text-align:right;">Amount</th>
          <th style="padding:6px 4px; text-align:right;">Ledger Bal.</th>
        </tr></thead>
        <tbody>
          ${sortedRows
            .map((row) => {
              const key = row.entryNumber || row.expenseId || row.entryId;
              const balance = poolBalanceAfterEntry[key];
              return `<tr style="border-bottom:1px solid #eee;">
                <td style="padding:5px 4px; font-weight:700;">${escapeHtml(row.entryNumber || "—")}</td>
                <td style="padding:5px 4px; white-space:nowrap;">${escapeHtml(formatDateForDisplay(row.date))}</td>
                <td style="padding:5px 4px; font-weight:700;">${row.fullUnitCount > 1 ? `${row.fullUnitCount} apts` : escapeHtml(row.apts[0] || "")}</td>
                <td style="padding:5px 4px;">${typeLabels[row.type] || row.type}</td>
                <td style="padding:5px 4px; word-break:break-word; overflow-wrap:break-word; white-space:normal;">${escapeHtml(row.category || "")}</td>
                <td style="padding:5px 4px; word-break:break-word; overflow-wrap:break-word; white-space:normal; color:#555;">${escapeHtml(row.description || "")}</td>
                <td style="padding:5px 2px; text-align:right; font-weight:700; color:${row.direction === "credit" ? "#198754" : "#dc3545"};">${row.direction === "credit" ? "+" : "-"}₦${formatMoney(row.amount)}</td>
                <td style="padding:5px 4px; text-align:right; font-weight:700; color:${balance >= 0 ? "#000" : "#dc3545"};">₦${formatMoney(balance)}</td>
              </tr>`;
            })
            .join("")}
        </tbody>
      </table>`
    : `<p style="color:#666; font-size:13px; margin-top:8px;">No activity in this period.</p>`;

  // [FEATURE] Detailed per-unit occupancy report, appended as the
  // report's final page (page-break-before:always). Any status
  // transitions that fell WITHIN the period itself are called out
  // (e.g. a mid-period move-in/move-out) — the Yes/No column reflects
  // wasApartmentOccupiedDuringPeriod()'s full-history overlap check,
  // while the Notes column only shows events dated inside this
  // specific window, for extra transparency on partial-period units.
  const sortedApartmentsForOccupancy = [...realApartments].sort((a, b) =>
    String(getUnitNumber(a)).localeCompare(String(getUnitNumber(b)), undefined, { numeric: true }),
  );
  const occupancyRows = sortedApartmentsForOccupancy
    .map((a) => {
      const unit = getUnitNumber(a);
      const occupied = wasApartmentOccupiedDuringPeriod(unit, occupancyLogSafe, startDateStr, endDateStr, a);
      const eventsWithinPeriod = occupancyLogSafe
        .filter((e) => e && String(e.apt) === String(unit))
        .map((e) => ({ event: String(e.event || "").toLowerCase(), date: new Date(e.date) }))
        .filter((e) => !isNaN(e.date.getTime()) && e.date >= startDate && e.date <= endDate)
        .sort((x, y) => x.date - y.date);
      const notes = eventsWithinPeriod
        .map((e) => `${e.event === "occupied" ? "Occupied" : "Vacated"} ${escapeHtml(formatDateForDisplay(e.date))}`)
        .join(", ");
      return `<tr style="border-bottom:1px solid #eee;">
        <td style="padding:6px 4px; font-weight:700;">${escapeHtml(unit)}</td>
        <td style="padding:6px 4px;">${escapeHtml(a.type || a.Type || "")}</td>
        <td style="padding:6px 4px; font-weight:700; color:${occupied ? "#198754" : "#dc3545"};">${occupied ? "Yes" : "No"}</td>
        <td style="padding:6px 4px; color:#666;">${notes || "—"}</td>
      </tr>`;
    })
    .join("");

  const occupancyReportPage = `<div style="page-break-before:always; break-before:page;">
    <h3 style="font-size:14px; font-weight:900; text-transform:uppercase; margin:20px 0 10px 0; text-decoration:underline;">Occupancy Report (${escapeHtml(formatDateForDisplay(startDateStr))} &mdash; ${escapeHtml(formatDateForDisplay(endDateStr))})</h3>
    <p style="font-size:12px; color:#666; margin:0 0 10px 0;">${occupiedDuringPeriod.length} of ${realApartments.length} apartments occupied at some point during this period.</p>
    <table style="width:100%; border-collapse:collapse; font-size:12px;">
      <thead><tr style="border-bottom:2px solid #000; text-align:left;">
        <th style="padding:6px 4px;">Apartment</th>
        <th style="padding:6px 4px;">Type</th>
        <th style="padding:6px 4px;">Occupied This Period</th>
        <th style="padding:6px 4px;">Notes</th>
      </tr></thead>
      <tbody>${occupancyRows}</tbody>
    </table>
  </div>`;

  // [FEATURE] Optional, off by default — one full per-apartment
  // breakdown page for every unit that was occupied at some point
  // during the period, using the exact same builder the standalone
  // Per-Apartment report uses. Inserted AFTER the Occupancy Report
  // page, which stays second-to-last and leads into them.
  let apartmentBreakdownPages = "";
  if (includeApartmentBreakdowns) {
    apartmentBreakdownPages = occupiedDuringPeriod
      .map((a) => {
        const unit = getUnitNumber(a);
        return `<div style="page-break-before:always; break-before:page;">
          <h3 style="font-size:14px; font-weight:900; text-transform:uppercase; margin:0 0 10px 0; text-decoration:underline;">Unit ${escapeHtml(unit)}</h3>
          ${buildServiceChargeApartmentSectionHtml(unit, ledger, occupancyLogSafe, startDateStr, endDateStr)}
        </div>`;
      })
      .join("");
  }

  const out = `<div style="font-size:13px;">
    <table style="width:100%; border-collapse:collapse; border:2px solid #000; font-size:14px; font-weight:bold; margin-bottom:20px;">
      <tr><td style="border:1px solid #000; padding:6px; width:25%; background:#f9f9f9;">Opening Pooled Balance</td><td style="border:1px solid #000; padding:6px; width:25%;">₦${formatMoney(openingTotal)}</td><td style="border:1px solid #000; padding:6px; width:25%; background:#f9f9f9;">Closing Pooled Balance</td><td style="border:1px solid #000; padding:6px; width:25%;">₦${formatMoney(closingTotal)}</td></tr>
      <tr><td style="border:1px solid #000; padding:6px; background:#f9f9f9;">Total Contributions</td><td style="border:1px solid #000; padding:6px; color:#198754;">₦${formatMoney(totalContributions)}</td><td style="border:1px solid #000; padding:6px; background:#f9f9f9;">Total Expenses</td><td style="border:1px solid #000; padding:6px; color:#dc3545;">₦${formatMoney(totalExpenses)}</td></tr>
      <tr><td style="border:1px solid #000; padding:6px; background:#f9f9f9;">Shared Expenses</td><td style="border:1px solid #000; padding:6px;">₦${formatMoney(totalSharedExpense)}</td><td style="border:1px solid #000; padding:6px; background:#f9f9f9;">Apartment-Specific Expenses</td><td style="border:1px solid #000; padding:6px;">₦${formatMoney(totalApartmentExpense)}</td></tr>
      <tr><td style="border:1px solid #000; padding:6px; background:#f9f9f9;">Apartments Occupied This Period</td><td colspan="3" style="border:1px solid #000; padding:6px;">${occupiedDuringPeriod.length} of ${realApartments.length}</td></tr>
    </table>
    <table style="width:100%; border-collapse:collapse; border:2px solid #000; font-size:13px; margin-bottom:20px;">
      <thead><tr style="background:#f9f9f9; border-bottom:2px solid #000; text-align:left;">
        <th style="padding:6px; border:1px solid #000;">Pooled Balance Reconciliation</th>
        <th style="padding:6px; border:1px solid #000; text-align:right;">Opening</th>
        <th style="padding:6px; border:1px solid #000; text-align:right;">Closing</th>
      </tr></thead>
      <tbody>
        ${[
          ["Ledger balance (contributions less all expenses)", openingBreakdown.ledgerBalance, closingBreakdown.ledgerBalance, false],
          ["Less: Tools / Equipment", openingBreakdown.tools, closingBreakdown.tools, true],
          ["Less: Consumables", openingBreakdown.consumables, closingBreakdown.consumables, true],
          ["Less: Petty Cash balance", openingBreakdown.petty, closingBreakdown.petty, true],
        ]
          .map(
            ([label, o, c, neg]) => `<tr><td style="padding:6px; border:1px solid #000;">${label}</td><td style="padding:6px; border:1px solid #000; text-align:right;">${neg ? "-" : ""}₦${formatMoney(o)}</td><td style="padding:6px; border:1px solid #000; text-align:right;">${neg ? "-" : ""}₦${formatMoney(c)}</td></tr>`,
          )
          .join("")}
        <tr style="font-weight:900; background:#f9f9f9;"><td style="padding:6px; border:1px solid #000;">Pooled Balance</td><td style="padding:6px; border:1px solid #000; text-align:right; ${openingTotal < 0 ? "color:#dc3545;" : ""}">₦${formatMoney(openingTotal)}</td><td style="padding:6px; border:1px solid #000; text-align:right; ${closingTotal < 0 ? "color:#dc3545;" : ""}">₦${formatMoney(closingTotal)}</td></tr>
      </tbody>
    </table>
    ${closingBreakdown.missing.length ? `<p style="font-size:11px; color:#dc3545; margin:-12px 0 16px;">Couldn't load ${closingBreakdown.missing.join(" / ")} — pooled balance may be overstated.</p>` : ""}
    <h3 style="font-size:14px; font-weight:900; text-transform:uppercase; margin:0 0 6px 0; text-decoration:underline;">Activity (${escapeHtml(formatDateForDisplay(startDateStr))} &mdash; ${escapeHtml(formatDateForDisplay(endDateStr))})</h3>
    ${activityTable}
    ${occupancyReportPage}
    ${apartmentBreakdownPages}
  </div>`;

  const ref = generateReportRef("RPT");
  const wrapped = wrapReportContent(out, "Service Charge — Overall", ref);
  viewport.innerHTML = wrapped;
  const printContainer = document.getElementById("report-print-container");
  if (printContainer) printContainer.innerHTML = wrapped;
  window.currentReportFilename = "Service_Charge_Overall_" + Date.now();
  window.currentReportAttachmentManifest = [];
  window.currentReportTitle = "Service Charge — Overall";
  window.currentReportShowTitleLine = true;
  window.currentReportOrientation = "landscape";
  window.currentReportRef = ref;
  window.currentReportRawContent = out;
  setOnscreenPreviewCardDisplay("block");
}

// =========================================================
// § SERVICE CHARGE — PER-APARTMENT REPORT
// =========================================================
// [FEATURE] Shared by the standalone Per-Apartment report AND the
// Overall report's optional "include per-apartment breakdowns"
// checkbox — one apartment's balance summary + itemized activity for a
// period, as a content fragment (not a full wrapped report). Avoids
// having two copies of this logic that could drift apart.
function buildServiceChargeApartmentSectionHtml(unitId, ledger, occupancyLog, startDateStr, endDateStr) {
  const unitLedger = ledger.filter((row) => row && String(row.apt) === String(unitId));
  const unitAptRecord = (cache.apts || []).find((a) => a && String(getUnitNumber(a)) === String(unitId));
  const wasOccupied = wasApartmentOccupiedDuringPeriod(unitId, occupancyLog, startDateStr, endDateStr, unitAptRecord);

  const startDate = new Date(startDateStr);
  const endDate = new Date(endDateStr);
  endDate.setHours(23, 59, 59, 999);
  const dayBeforeStart = new Date(startDate.getTime() - 1);

  const openingBalance = (computeServiceChargeBalancesAsOf(unitLedger, dayBeforeStart) || {})[unitId] || 0;
  const closingBalance = (computeServiceChargeBalancesAsOf(unitLedger, endDate) || {})[unitId] || 0;

  const periodRows = unitLedger.filter((row) => {
    const d = new Date(row.date);
    return !isNaN(d.getTime()) && d >= startDate && d <= endDate;
  });

  let totalContributions = 0,
    totalDebits = 0;
  periodRows.forEach((row) => {
    const amt = Number(row.amount) || 0;
    if (row.direction === "credit") totalContributions += amt;
    else totalDebits += amt;
  });

  const typeLabels = { contribution: "Contribution", apartment_expense: "Apartment Expense" };
  // [FEATURE] "Shared Expense" now shows how many apartments that
  // specific expense was actually split across (e.g. "Shared Expense
  // (4 apts)") instead of a static "(share)" label — counted from the
  // FULL ledger (not just this apartment's own rows), grouped by
  // expenseId, since all of a shared expense's rows carry the same one.
  const sharedExpenseUnitCounts = {};
  ledger.forEach((row) => {
    if (!row || row.type !== "shared_expense") return;
    const key = row.expenseId || row.entryId;
    sharedExpenseUnitCounts[key] = (sharedExpenseUnitCounts[key] || 0) + 1;
  });
  const getTypeLabel = (row) => {
    if (row.type === "shared_expense") {
      const key = row.expenseId || row.entryId;
      const count = sharedExpenseUnitCounts[key] || 1;
      return `Shared Expense (${count} apt${count === 1 ? "" : "s"})`;
    }
    return typeLabels[row.type] || row.type;
  };
  const sortedRows = sortByDate(periodRows, "date", true);

  // [FEATURE] Balance-after-transaction — computed from this
  // apartment's FULL ledger history (chronological), not just the
  // period being displayed, so it correctly continues from the
  // opening balance rather than restarting at zero.
  let runningBalance = 0;
  const balanceAfterEntryId = {};
  sortByDate(unitLedger, "date", true)
    .forEach((row) => {
      const amt = Number(row.amount) || 0;
      runningBalance += row.direction === "credit" ? amt : -amt;
      balanceAfterEntryId[row.entryId] = runningBalance;
    });

  const activityTable = sortedRows.length
    ? `<table style="width:100%; border-collapse:collapse; font-size:12px; margin-top:8px; table-layout:fixed;">
        <colgroup>
          <col style="width:9%;">
          <col style="width:12%;">
          <col style="width:15%;">
          <col style="width:16%;">
          <col style="width:20%;">
          <col style="width:14%;">
          <col style="width:14%;">
        </colgroup>
        <thead><tr style="border-bottom:2px solid #000; text-align:left;">
          <th style="padding:6px 4px;">Entry #</th>
          <th style="padding:6px 4px;">Date</th>
          <th style="padding:6px 4px;">Type</th>
          <th style="padding:6px 4px;">Category</th>
          <th style="padding:6px 4px;">Notes</th>
          <th style="padding:6px 2px; text-align:right;">Amount</th>
          <th style="padding:6px 4px; text-align:right;">Balance</th>
        </tr></thead>
        <tbody>
          ${sortedRows
            .map(
              (row) => `<tr style="border-bottom:1px solid #eee;">
            <td style="padding:5px 4px; font-weight:700;">${escapeHtml(row.entryNumber || "—")}</td>
            <td style="padding:5px 4px; white-space:nowrap;">${escapeHtml(formatDateForDisplay(row.date))}</td>
            <td style="padding:5px 4px;">${escapeHtml(getTypeLabel(row))}</td>
            <td style="padding:5px 4px; word-break:break-word; overflow-wrap:break-word; white-space:normal;">${escapeHtml(row.category || "")}</td>
            <td style="padding:5px 4px; word-break:break-word; overflow-wrap:break-word; white-space:normal; color:#555;">${escapeHtml(row.description || "")}</td>
            <td style="padding:5px 2px; text-align:right; font-weight:700; color:${row.direction === "credit" ? "#198754" : "#dc3545"};">${row.direction === "credit" ? "+" : "-"}₦${formatMoney(row.amount)}</td>
            <td style="padding:5px 4px; text-align:right; font-weight:700; color:${balanceAfterEntryId[row.entryId] >= 0 ? "#000" : "#dc3545"};">₦${formatMoney(balanceAfterEntryId[row.entryId])}</td>
          </tr>`,
            )
            .join("")}
        </tbody>
      </table>`
    : `<p style="color:#666; font-size:13px; margin-top:8px;">No activity in this period.</p>`;

  return `<div style="font-size:13px;">
    <table style="width:100%; border-collapse:collapse; border:2px solid #000; font-size:14px; font-weight:bold; margin-bottom:20px;">
      <tr><td style="border:1px solid #000; padding:6px; width:25%; background:#f9f9f9;">Opening Balance</td><td style="border:1px solid #000; padding:6px; width:25%;">₦${formatMoney(openingBalance)}</td><td style="border:1px solid #000; padding:6px; width:25%; background:#f9f9f9;">Closing Balance</td><td style="border:1px solid #000; padding:6px; width:25%;">₦${formatMoney(closingBalance)}</td></tr>
      <tr><td style="border:1px solid #000; padding:6px; background:#f9f9f9;">Contributions This Period</td><td style="border:1px solid #000; padding:6px; color:#198754;">₦${formatMoney(totalContributions)}</td><td style="border:1px solid #000; padding:6px; background:#f9f9f9;">Expenses This Period</td><td style="border:1px solid #000; padding:6px; color:#dc3545;">₦${formatMoney(totalDebits)}</td></tr>
      <tr><td style="border:1px solid #000; padding:6px; background:#f9f9f9;">Occupied This Period</td><td colspan="3" style="border:1px solid #000; padding:6px; color:${wasOccupied ? "#198754" : "#dc3545"};">${wasOccupied ? "Yes" : "No"}</td></tr>
    </table>
    <h3 style="font-size:14px; font-weight:900; text-transform:uppercase; margin:0 0 6px 0; text-decoration:underline;">Activity (${escapeHtml(formatDateForDisplay(startDateStr))} &mdash; ${escapeHtml(formatDateForDisplay(endDateStr))})</h3>
    ${activityTable}
  </div>`;
}

async function generateServiceChargePerApartmentReport(unitId, startDateStr, endDateStr) {
  const viewport = document.getElementById("report-preview-viewport");
  if (!viewport) return;

  viewport.innerHTML = `<p style="padding:20px; color:#666;">Loading Service Charge data...</p>`;

  const [ledger, occupancyLog] = await callApiSequential([
    ["getServiceChargeLedger", {}],
    ["getOccupancyLog", {}],
  ]);
  if (!ledger || !Array.isArray(ledger)) {
    viewport.innerHTML = `<p style="padding:20px; color:#dc3545; font-weight:700;">${escapeHtml((ledger && ledger.message) || "Couldn't load the Service Charge ledger.")}</p>`;
    return;
  }

  const out = buildServiceChargeApartmentSectionHtml(
    unitId,
    ledger,
    Array.isArray(occupancyLog) ? occupancyLog : [],
    startDateStr,
    endDateStr,
  );

  const ref = generateReportRef("RPT");
  const wrapped = wrapReportContent(out, `Service Charge — Unit ${escapeHtml(unitId)}`, ref);
  viewport.innerHTML = wrapped;
  const printContainer = document.getElementById("report-print-container");
  if (printContainer) printContainer.innerHTML = wrapped;
  window.currentReportFilename = `Service_Charge_${unitId}_` + Date.now();
  window.currentReportAttachmentManifest = [];
  window.currentReportTitle = `Service Charge — Unit ${unitId}`;
  window.currentReportShowTitleLine = true;
  window.currentReportRef = ref;
  window.currentReportRawContent = out;
  setOnscreenPreviewCardDisplay("block");
}

// =========================================================
// § PETTY CASH REPORT
// Reuses resolveServiceChargeReportPeriod() and the same period-
// selector UI as the two Service Charge reports (Previous/Current
// Month/Custom Range) — the period concept and its resolution logic
// aren't specific to either feature.
// =========================================================
async function generatePettyCashReport(startDateStr, endDateStr) {
  const viewport = document.getElementById("report-preview-viewport");
  if (!viewport) return;

  viewport.innerHTML = `<p style="padding:20px; color:#666;">Loading Petty Cash ledger...</p>`;

  const ledger = await callApiStrict("getPettyCashLedger", {});
  if (!ledger || !Array.isArray(ledger)) {
    viewport.innerHTML = `<p style="padding:20px; color:#dc3545; font-weight:700;">${escapeHtml((ledger && ledger.message) || "Couldn't load the Petty Cash ledger.")}</p>`;
    return;
  }

  const startDate = new Date(startDateStr);
  const endDate = new Date(endDateStr);
  endDate.setHours(23, 59, 59, 999);
  const dayBeforeStart = new Date(startDate.getTime() - 1);

  // Opening and closing balance are simply the ledger's own totals.
  // Stock and equipment bought with Petty Cash are real ledger outflows
  // (ticked "paid from Petty Cash"), so nothing is estimated or
  // subtracted on top, and Opening + Inflow - Outflow = Closing holds
  // by construction.
  const openingBalance = computePettyCashBalanceAsOf(ledger, dayBeforeStart);
  const closingBalance = computePettyCashBalanceAsOf(ledger, endDate);

  // Running balance is computed from the FULL ledger chronologically
  // (matching the live ledger table's own logic) so each period row's
  // balance correctly continues from the opening balance rather than
  // restarting at zero — then filtered down to just the rows that
  // actually fall within the selected period for display.
  let running = 0;
  const withBalance = sortByDate(ledger, "date", true)
    .map((row) => {
      const amt = Number(row.amount) || 0;
      running += String(row.direction).toLowerCase() === "inflow" ? amt : -amt;
      return { ...row, runningBalance: running };
    });
  const periodRows = withBalance.filter((row) => {
    const d = new Date(row.date);
    return !isNaN(d.getTime()) && d >= startDate && d <= endDate;
  });

  let totalInflow = 0,
    totalOutflow = 0;
  periodRows.forEach((row) => {
    const amt = Number(row.amount) || 0;
    if (String(row.direction).toLowerCase() === "inflow") totalInflow += amt;
    else totalOutflow += amt;
  });

  // [FEATURE] The groups listed under Total Outflow. classifyPettyCashOutflows
  // (Modals-core.js, shared with the live summary) puts every outflow row
  // in exactly one group, so they always add up to Total Outflow —
  // including stock and equipment bought with Petty Cash, which are
  // ordinary ledger rows linked to their item.
  const outflowRows = periodRows.filter((row) => String(row.direction).toLowerCase() === "outflow");
  const groups = classifyPettyCashOutflows(outflowRows);

  const activityTable = periodRows.length
    ? `<table style="width:100%; border-collapse:collapse; font-size:12px; margin-top:8px; table-layout:fixed;">
        <colgroup>
          <col style="width:12%;">
          <col style="width:10%;">
          <col style="width:18%;">
          <col style="width:28%;">
          <col style="width:16%;">
          <col style="width:16%;">
        </colgroup>
        <thead><tr style="border-bottom:2px solid #000; text-align:left;">
          <th style="padding:6px 4px;">Date</th>
          <th style="padding:6px 4px;">Apt</th>
          <th style="padding:6px 4px;">Category</th>
          <th style="padding:6px 4px;">Notes</th>
          <th style="padding:6px 4px; text-align:right;">Amount</th>
          <th style="padding:6px 4px; text-align:right;">Balance</th>
        </tr></thead>
        <tbody>
          ${periodRows
            .map((row) => {
              const isInflow = String(row.direction).toLowerCase() === "inflow";
              return `<tr style="border-bottom:1px solid #eee;">
                <td style="padding:5px 4px;">${escapeHtml(formatDateForDisplay(row.date))}</td>
                <td style="padding:5px 4px; font-weight:700;">${escapeHtml(row.apt || "")}</td>
                <td style="padding:5px 4px;">${escapeHtml(row.category || "")}${row.linkedServiceChargeEntry ? ` <span style="color:#666; font-size:11px;">(SC ${escapeHtml(row.linkedServiceChargeEntry)})</span>` : ""}${row.linkedInventoryItem ? ` <span style="color:#666; font-size:11px;">(Stock ${escapeHtml(row.linkedInventoryItem)})</span>` : ""}</td>
                <td style="padding:5px 4px; word-break:break-word; overflow-wrap:break-word; white-space:normal; color:#555;">${escapeHtml(row.description || "")}</td>
                <td style="padding:5px 4px; text-align:right; font-weight:700; color:${isInflow ? "#198754" : "#dc3545"};">${isInflow ? "+" : "-"}₦${formatMoney(row.amount)}</td>
                <td style="padding:5px 4px; text-align:right; font-weight:700; color:${row.runningBalance >= 0 ? "#000" : "#dc3545"};">₦${formatMoney(row.runningBalance)}</td>
              </tr>`;
            })
            .join("")}
        </tbody>
      </table>`
    : `<p style="color:#666; font-size:13px; margin-top:8px;">No activity in this period.</p>`;

  const out = `<div style="font-size:13px;">
    <table style="width:100%; border-collapse:collapse; border:2px solid #000; font-size:14px; font-weight:bold; margin-bottom:20px;">
      <tr><td style="border:1px solid #000; padding:6px; width:25%; background:#f9f9f9;">Opening Balance</td><td style="border:1px solid #000; padding:6px; width:25%; color:${openingBalance >= 0 ? "#000" : "#dc3545"};">₦${formatMoney(openingBalance)}</td><td style="border:1px solid #000; padding:6px; width:25%; background:#f9f9f9;">Closing Balance</td><td style="border:1px solid #000; padding:6px; width:25%; color:${closingBalance >= 0 ? "#000" : "#dc3545"};">₦${formatMoney(closingBalance)}</td></tr>
      <tr><td style="border:1px solid #000; padding:6px; background:#f9f9f9;">Total Inflow</td><td style="border:1px solid #000; padding:6px; color:#198754;">₦${formatMoney(totalInflow)}</td><td style="border:1px solid #000; padding:6px; background:#f9f9f9;">Total Outflow</td><td style="border:1px solid #000; padding:6px; color:#dc3545;">₦${formatMoney(totalOutflow)}</td></tr>
      <tr><td colspan="4" style="border:1px solid #000; padding:6px; background:#eee; font-size:12px; text-transform:uppercase;">Total Outflow is made up of</td></tr>
      <tr><td style="border:1px solid #000; padding:6px; background:#f9f9f9;">Electricity Vending</td><td style="border:1px solid #000; padding:6px;">₦${formatMoney(groups.electricityVending)}</td><td style="border:1px solid #000; padding:6px; background:#f9f9f9;">Individual Apartment</td><td style="border:1px solid #000; padding:6px;">₦${formatMoney(groups.individualApartment)}</td></tr>
      <tr><td style="border:1px solid #000; padding:6px; background:#f9f9f9;">Shared Expense</td><td style="border:1px solid #000; padding:6px;">₦${formatMoney(groups.sharedExpense)}</td><td style="border:1px solid #000; padding:6px; background:#f9f9f9;">Tools / Equipment Purchases</td><td style="border:1px solid #000; padding:6px;">₦${formatMoney(groups.tools)}</td></tr>
      <tr><td style="border:1px solid #000; padding:6px; background:#f9f9f9;">Consumables Purchases</td><td style="border:1px solid #000; padding:6px;">₦${formatMoney(groups.consumables)}</td><td style="border:1px solid #000; padding:6px; background:#f9f9f9;">Other Expenses</td><td style="border:1px solid #000; padding:6px;">₦${formatMoney(groups.other)}</td></tr>
    </table>
    <h3 style="font-size:14px; font-weight:900; text-transform:uppercase; margin:0 0 6px 0; text-decoration:underline;">Activity (${escapeHtml(formatDateForDisplay(startDateStr))} &mdash; ${escapeHtml(formatDateForDisplay(endDateStr))})</h3>
    ${activityTable}
  </div>`;

  const ref = generateReportRef("RPT");
  const wrapped = wrapReportContent(out, "Petty Cash Ledger", ref);
  viewport.innerHTML = wrapped;
  const printContainer = document.getElementById("report-print-container");
  if (printContainer) printContainer.innerHTML = wrapped;
  window.currentReportFilename = "Petty_Cash_Ledger_" + Date.now();
  window.currentReportAttachmentManifest = [];
  window.currentReportTitle = "Petty Cash Ledger";
  window.currentReportShowTitleLine = true;
  window.currentReportRef = ref;
  window.currentReportRawContent = out;
  setOnscreenPreviewCardDisplay("block");
}

// =========================================================
// § ENERGY LEDGER REPORT
// Mirrors generatePettyCashReport exactly — same opening/closing
// balance logic, same running-balance-then-filter-to-period approach
// — reading from the Energy Ledger instead. Portrait by default (no
// window.currentReportOrientation override needed), per how this
// report was requested.
// =========================================================
async function generateEnergyLedgerReport(startDateStr, endDateStr) {
  const viewport = document.getElementById("report-preview-viewport");
  if (!viewport) return;

  viewport.innerHTML = `<p style="padding:20px; color:#666;">Loading Energy ledger...</p>`;

  const ledger = await callApiStrict("getEnergyLedger", {});
  if (!ledger || !Array.isArray(ledger)) {
    viewport.innerHTML = `<p style="padding:20px; color:#dc3545; font-weight:700;">${escapeHtml((ledger && ledger.message) || "Couldn't load the Energy ledger.")}</p>`;
    return;
  }

  const startDate = new Date(startDateStr);
  const endDate = new Date(endDateStr);
  endDate.setHours(23, 59, 59, 999);
  const dayBeforeStart = new Date(startDate.getTime() - 1);

  const openingBalance = computeEnergyBalanceAsOf(ledger, dayBeforeStart);
  const closingBalance = computeEnergyBalanceAsOf(ledger, endDate);

  let running = 0;
  const withBalance = sortByDate(ledger, "date", true)
    .map((row) => {
      const amt = Number(row.amount) || 0;
      running += String(row.direction).toLowerCase() === "inflow" ? amt : -amt;
      return { ...row, runningBalance: running };
    });
  const periodRows = withBalance.filter((row) => {
    const d = new Date(row.date);
    return !isNaN(d.getTime()) && d >= startDate && d <= endDate;
  });

  let totalInflow = 0,
    totalOutflow = 0,
    dieselTotal = 0,
    ekedcTotal = 0;
  periodRows.forEach((row) => {
    const amt = Number(row.amount) || 0;
    if (String(row.direction).toLowerCase() === "inflow") totalInflow += amt;
    else totalOutflow += amt;
    if (row.type === "Diesel Purchase") dieselTotal += amt;
    if (row.type === "EKEDC Payments") ekedcTotal += amt;
  });

  const activityTable = periodRows.length
    ? `<table style="width:100%; border-collapse:collapse; font-size:12px; margin-top:8px; table-layout:fixed;">
        <colgroup>
          <col style="width:12%;">
          <col style="width:20%;">
          <col style="width:32%;">
          <col style="width:18%;">
          <col style="width:18%;">
        </colgroup>
        <thead><tr style="border-bottom:2px solid #000; text-align:left;">
          <th style="padding:6px 4px;">Date</th>
          <th style="padding:6px 4px;">Type</th>
          <th style="padding:6px 4px;">Notes</th>
          <th style="padding:6px 4px; text-align:right;">Amount</th>
          <th style="padding:6px 4px; text-align:right;">Balance</th>
        </tr></thead>
        <tbody>
          ${periodRows
            .map((row) => {
              const isInflow = String(row.direction).toLowerCase() === "inflow";
              return `<tr style="border-bottom:1px solid #eee;">
                <td style="padding:5px 4px;">${escapeHtml(formatDateForDisplay(row.date))}</td>
                <td style="padding:5px 4px; font-weight:700;">${escapeHtml(row.type || "")}</td>
                <td style="padding:5px 4px; word-break:break-word; overflow-wrap:break-word; white-space:normal; color:#555;">${escapeHtml(row.description || "")}</td>
                <td style="padding:5px 4px; text-align:right; font-weight:700; color:${isInflow ? "#198754" : "#dc3545"};">${isInflow ? "+" : "-"}₦${formatMoney(row.amount)}</td>
                <td style="padding:5px 4px; text-align:right; font-weight:700; color:${row.runningBalance >= 0 ? "#000" : "#dc3545"};">₦${formatMoney(row.runningBalance)}</td>
              </tr>`;
            })
            .join("")}
        </tbody>
      </table>`
    : `<p style="color:#666; font-size:13px; margin-top:8px;">No activity in this period.</p>`;

  const out = `<div style="font-size:13px;">
    <table style="width:100%; border-collapse:collapse; border:2px solid #000; font-size:14px; font-weight:bold; margin-bottom:20px;">
      <tr><td style="border:1px solid #000; padding:6px; width:25%; background:#f9f9f9;">Opening Balance</td><td style="border:1px solid #000; padding:6px; width:25%; color:${openingBalance >= 0 ? "#000" : "#dc3545"};">₦${formatMoney(openingBalance)}</td><td style="border:1px solid #000; padding:6px; width:25%; background:#f9f9f9;">Closing Balance</td><td style="border:1px solid #000; padding:6px; width:25%; color:${closingBalance >= 0 ? "#000" : "#dc3545"};">₦${formatMoney(closingBalance)}</td></tr>
      <tr><td style="border:1px solid #000; padding:6px; background:#f9f9f9;">Total Remittance (Inflow)</td><td style="border:1px solid #000; padding:6px; color:#198754;">₦${formatMoney(totalInflow)}</td><td style="border:1px solid #000; padding:6px; background:#f9f9f9;">Total Outflow</td><td style="border:1px solid #000; padding:6px; color:#dc3545;">₦${formatMoney(totalOutflow)}</td></tr>
      <tr><td style="border:1px solid #000; padding:6px; background:#f9f9f9;">Diesel Purchases</td><td style="border:1px solid #000; padding:6px;">₦${formatMoney(dieselTotal)}</td><td style="border:1px solid #000; padding:6px; background:#f9f9f9;">EKEDC Payments</td><td style="border:1px solid #000; padding:6px;">₦${formatMoney(ekedcTotal)}</td></tr>
    </table>
    <h3 style="font-size:14px; font-weight:900; text-transform:uppercase; margin:0 0 6px 0; text-decoration:underline;">Activity (${escapeHtml(formatDateForDisplay(startDateStr))} &mdash; ${escapeHtml(formatDateForDisplay(endDateStr))})</h3>
    ${activityTable}
  </div>`;

  const ref = generateReportRef("RPT");
  const wrapped = wrapReportContent(out, "Energy Ledger", ref);
  viewport.innerHTML = wrapped;
  const printContainer = document.getElementById("report-print-container");
  if (printContainer) printContainer.innerHTML = wrapped;
  window.currentReportFilename = "Energy_Ledger_" + Date.now();
  window.currentReportAttachmentManifest = [];
  window.currentReportTitle = "Energy Ledger";
  window.currentReportShowTitleLine = true;
  window.currentReportRef = ref;
  window.currentReportRawContent = out;
  setOnscreenPreviewCardDisplay("block");
}

// =========================================================
// § INVENTORY CONSUMPTION REPORT
// Consumption = stock actually issued out (not received, not
// adjusted) — grouped a number of different ways depending on what
// question you're asking. "Wastage" is the one exception: it reads
// adjustment movements with a negative quantity (damaged/expired/
// missing), not issues, since that's genuinely a different question
// ("what did we lose" vs "what did we use").
// =========================================================
async function generateInventoryConsumptionReport(startDateStr, endDateStr, groupBy) {
  const viewport = document.getElementById("report-preview-viewport");
  if (!viewport) return;

  viewport.innerHTML = `<p style="padding:20px; color:#666;">Loading inventory data...</p>`;
  const [items, movements] = await callApiSequential([
    ["getInventoryItems", {}],
    ["getInventoryMovements", {}],
  ]);
  if (!items || !Array.isArray(items) || !movements || !Array.isArray(movements)) {
    viewport.innerHTML = `<p style="padding:20px; color:#dc3545; font-weight:700;">Couldn't load inventory data.</p>`;
    return;
  }

  const itemByCode = {};
  items.forEach((i) => { if (i) itemByCode[i.itemCode] = i; });

  const startDate = new Date(startDateStr);
  const endDate = new Date(endDateStr);
  endDate.setHours(23, 59, 59, 999);

  const inPeriod = (m) => {
    const d = new Date(m.date);
    return !isNaN(d.getTime()) && d >= startDate && d <= endDate;
  };

  const groupLabels = {
    category: "Category",
    apartment: "Apartment",
    month: "Month",
    employee: "Recipient",
    mostused: "Item",
    highestcost: "Item",
    wastage: "Item",
  };

  let rows = [];
  let title = "";

  if (groupBy === "wastage") {
    title = "Wastage / Adjustments";
    const adjustments = movements.filter(
      (m) => m && m.movementType === "adjustment" && Number(m.quantity) < 0 && inPeriod(m),
    );
    const grouped = {};
    adjustments.forEach((m) => {
      const item = itemByCode[m.itemCode];
      const key = m.itemCode;
      if (!grouped[key]) {
        grouped[key] = { label: item ? item.name : m.itemCode, qty: 0, value: 0, reasons: {} };
      }
      grouped[key].qty += Math.abs(Number(m.quantity) || 0);
      grouped[key].value += Math.abs(Number(m.totalValue) || 0);
      const reason = m.reason || "Unspecified";
      grouped[key].reasons[reason] = (grouped[key].reasons[reason] || 0) + Math.abs(Number(m.quantity) || 0);
    });
    rows = Object.values(grouped)
      .map((g) => ({
        ...g,
        reasonSummary: Object.entries(g.reasons).map(([r, q]) => `${r}: ${q}`).join(", "),
      }))
      .sort((a, b) => b.value - a.value);
  } else if (groupBy === "mostused" || groupBy === "highestcost") {
    title = groupBy === "mostused" ? "Most-Used Items" : "Highest-Cost Items";
    const issues = movements.filter((m) => m && m.movementType === "issue" && inPeriod(m));
    const grouped = {};
    issues.forEach((m) => {
      const item = itemByCode[m.itemCode];
      const key = m.itemCode;
      if (!grouped[key]) grouped[key] = { label: item ? item.name : m.itemCode, qty: 0, value: 0 };
      grouped[key].qty += Math.abs(Number(m.quantity) || 0);
      grouped[key].value += Math.abs(Number(m.totalValue) || 0);
    });
    rows = Object.values(grouped).sort((a, b) =>
      groupBy === "mostused" ? b.qty - a.qty : b.value - a.value,
    );
  } else {
    title = `Consumption by ${groupLabels[groupBy] || groupBy}`;
    const issues = movements.filter((m) => m && m.movementType === "issue" && inPeriod(m));
    const grouped = {};
    issues.forEach((m) => {
      const item = itemByCode[m.itemCode];
      let key;
      if (groupBy === "category") key = (item && item.category) || "Uncategorized";
      else if (groupBy === "apartment") key = m.apt || "Shared";
      else if (groupBy === "employee") key = m.recipient || "Unspecified";
      else if (groupBy === "month") key = formatDateForDisplay(m.date).split("/").slice(1).join("/") || "Unknown";
      else key = "Other";
      if (!grouped[key]) grouped[key] = { label: key, qty: 0, value: 0 };
      grouped[key].qty += Math.abs(Number(m.quantity) || 0);
      grouped[key].value += Math.abs(Number(m.totalValue) || 0);
    });
    rows = Object.values(grouped).sort((a, b) => b.value - a.value);
  }

  const totalValue = rows.reduce((s, r) => s + r.value, 0);
  const showReasons = groupBy === "wastage";

  const activityTable = rows.length
    ? `<table style="width:100%; border-collapse:collapse; font-size:12px; margin-top:8px;">
        <thead><tr style="border-bottom:2px solid #000; text-align:left;">
          <th style="padding:6px 4px;">${escapeHtml(groupLabels[groupBy] || "Group")}</th>
          <th style="padding:6px 4px; text-align:right;">Qty</th>
          <th style="padding:6px 4px; text-align:right;">Value</th>
          ${showReasons ? `<th style="padding:6px 4px;">Reasons</th>` : ""}
        </tr></thead>
        <tbody>
          ${rows
            .map(
              (r) => `<tr style="border-bottom:1px solid #eee;">
                <td style="padding:5px 4px; font-weight:700;">${escapeHtml(r.label)}</td>
                <td style="padding:5px 4px; text-align:right;">${r.qty}</td>
                <td style="padding:5px 4px; text-align:right; font-weight:700;">₦${formatMoney(r.value)}</td>
                ${showReasons ? `<td style="padding:5px 4px; word-break:break-word; overflow-wrap:break-word; white-space:normal;">${escapeHtml(r.reasonSummary || "")}</td>` : ""}
              </tr>`,
            )
            .join("")}
        </tbody>
      </table>`
    : `<p style="color:#666; font-size:13px; margin-top:8px;">No activity in this period.</p>`;

  const out = `<div style="font-size:13px;">
    <table style="width:100%; border-collapse:collapse; border:2px solid #000; font-size:14px; font-weight:bold; margin-bottom:20px;">
      <tr><td style="border:1px solid #000; padding:6px; width:50%; background:#f9f9f9;">Total Value</td><td style="border:1px solid #000; padding:6px; width:50%;">₦${formatMoney(totalValue)}</td></tr>
    </table>
    <h3 style="font-size:14px; font-weight:900; text-transform:uppercase; margin:0 0 6px 0; text-decoration:underline;">${escapeHtml(title)} (${escapeHtml(formatDateForDisplay(startDateStr))} &mdash; ${escapeHtml(formatDateForDisplay(endDateStr))})</h3>
    ${activityTable}
  </div>`;

  const ref = generateReportRef("RPT");
  const wrapped = wrapReportContent(out, `Inventory Consumption — ${title}`, ref);
  viewport.innerHTML = wrapped;
  const printContainer = document.getElementById("report-print-container");
  if (printContainer) printContainer.innerHTML = wrapped;
  window.currentReportFilename = "Inventory_Consumption_" + Date.now();
  window.currentReportAttachmentManifest = [];
  window.currentReportTitle = `Inventory Consumption — ${title}`;
  window.currentReportShowTitleLine = true;
  window.currentReportRef = ref;
  window.currentReportRawContent = out;
  setOnscreenPreviewCardDisplay("block");
}

// =========================================================
// § INVENTORY STOCK VALUATION REPORT
// Opening + Purchases − Issues (+/− Adjustments) = Closing.
// Quantity as of a given date is reconstructed exactly by replaying
// every movement up to that point (the ledger is the source of
// truth). Unit cost as of that date uses the most recent movement's
// own recorded unitCostAtTime on or before it — a reasonable
// approximation for items with no movement history yet before the
// period (falls back to the item's current cost), since we don't
// separately store a full cost-history timeline outside the
// movements themselves.
// =========================================================
async function generateInventoryValuationReport(startDateStr, endDateStr) {
  const viewport = document.getElementById("report-preview-viewport");
  if (!viewport) return;

  viewport.innerHTML = `<p style="padding:20px; color:#666;">Loading inventory data...</p>`;
  const [items, movements] = await callApiSequential([
    ["getInventoryItems", {}],
    ["getInventoryMovements", {}],
  ]);
  if (!items || !Array.isArray(items) || !movements || !Array.isArray(movements)) {
    viewport.innerHTML = `<p style="padding:20px; color:#dc3545; font-weight:700;">Couldn't load inventory data.</p>`;
    return;
  }

  const consumables = items.filter((i) => i && (i.itemType || "consumable") === "consumable");
  const startDate = new Date(startDateStr);
  const dayBeforeStart = new Date(startDate.getTime() - 1);
  const endDate = new Date(endDateStr);
  endDate.setHours(23, 59, 59, 999);

  function valueAsOf(itemCode, asOfDate, currentCost) {
    const itemMoves = movements
      .filter((m) => m && m.itemCode === itemCode)
      .map((m) => ({ ...m, _d: new Date(m.date) }))
      .filter((m) => !isNaN(m._d.getTime()))
      .sort((a, b) => a._d - b._d);
    let qty = 0;
    let lastCost = currentCost;
    let foundCostBeforeCutoff = false;
    itemMoves.forEach((m) => {
      if (m._d > asOfDate) return;
      qty += Number(m.quantity) || 0;
      if (m.unitCostAtTime !== undefined && m.unitCostAtTime !== "") {
        lastCost = Number(m.unitCostAtTime) || lastCost;
        foundCostBeforeCutoff = true;
      }
    });
    return { qty, value: qty * (foundCostBeforeCutoff ? lastCost : currentCost) };
  }

  let openingTotal = 0, closingTotal = 0, purchasesTotal = 0, issuesTotal = 0, adjustmentsTotal = 0;
  const rows = consumables.map((item) => {
    const currentCost = Number(item.unitCost) || 0;
    const opening = valueAsOf(item.itemCode, dayBeforeStart, currentCost);
    const closing = valueAsOf(item.itemCode, endDate, currentCost);
    const itemMovesInPeriod = movements.filter((m) => {
      if (!m || m.itemCode !== item.itemCode) return false;
      const d = new Date(m.date);
      return !isNaN(d.getTime()) && d >= startDate && d <= endDate;
    });
    const purchases = itemMovesInPeriod.filter((m) => m.movementType === "receive").reduce((s, m) => s + (Number(m.totalValue) || 0), 0);
    const issues = itemMovesInPeriod.filter((m) => m.movementType === "issue").reduce((s, m) => s + Math.abs(Number(m.totalValue) || 0), 0);
    const adjustments = itemMovesInPeriod.filter((m) => m.movementType === "adjustment").reduce((s, m) => s + (Number(m.totalValue) || 0), 0);

    openingTotal += opening.value;
    closingTotal += closing.value;
    purchasesTotal += purchases;
    issuesTotal += issues;
    adjustmentsTotal += adjustments;

    return {
      name: item.name, itemCode: item.itemCode,
      openingQty: opening.qty, openingValue: opening.value,
      purchases, issues, adjustments,
      closingQty: closing.qty, closingValue: closing.value,
    };
  }).filter((r) => r.openingValue !== 0 || r.closingValue !== 0 || r.purchases !== 0 || r.issues !== 0 || r.adjustments !== 0);

  const rowsHtml = rows.length
    ? rows
        .map(
          (r) => `<tr style="border-bottom:1px solid #eee;">
            <td style="padding:5px 4px; font-weight:700;">${escapeHtml(r.name)}</td>
            <td style="padding:5px 4px; text-align:right;">₦${formatMoney(r.openingValue)}</td>
            <td style="padding:5px 4px; text-align:right; color:#198754;">₦${formatMoney(r.purchases)}</td>
            <td style="padding:5px 4px; text-align:right; color:#dc3545;">₦${formatMoney(r.issues)}</td>
            <td style="padding:5px 4px; text-align:right;">₦${formatMoney(r.adjustments)}</td>
            <td style="padding:5px 4px; text-align:right; font-weight:700;">₦${formatMoney(r.closingValue)}</td>
          </tr>`,
        )
        .join("")
    : `<tr><td colspan="6" style="padding:10px; text-align:center; color:#666;">No inventory activity in this period.</td></tr>`;

  const out = `<div style="font-size:13px;">
    <table style="width:100%; border-collapse:collapse; border:2px solid #000; font-size:14px; font-weight:bold; margin-bottom:20px;">
      <tr><td style="border:1px solid #000; padding:6px; width:25%; background:#f9f9f9;">Opening Value</td><td style="border:1px solid #000; padding:6px; width:25%;">₦${formatMoney(openingTotal)}</td><td style="border:1px solid #000; padding:6px; width:25%; background:#f9f9f9;">Closing Value</td><td style="border:1px solid #000; padding:6px; width:25%;">₦${formatMoney(closingTotal)}</td></tr>
      <tr><td style="border:1px solid #000; padding:6px; background:#f9f9f9;">Purchases</td><td style="border:1px solid #000; padding:6px; color:#198754;">₦${formatMoney(purchasesTotal)}</td><td style="border:1px solid #000; padding:6px; background:#f9f9f9;">Issues</td><td style="border:1px solid #000; padding:6px; color:#dc3545;">₦${formatMoney(issuesTotal)}</td></tr>
      <tr><td style="border:1px solid #000; padding:6px; background:#f9f9f9;">Net Adjustments</td><td colspan="3" style="border:1px solid #000; padding:6px;">₦${formatMoney(adjustmentsTotal)}</td></tr>
    </table>
    <p style="font-size:12px; color:#666; margin:0 0 12px 0;">Reconciliation: Opening + Purchases − Issues + Adjustments = ₦${formatMoney(openingTotal + purchasesTotal - issuesTotal + adjustmentsTotal)} (Closing shown above: ₦${formatMoney(closingTotal)})</p>
    <h3 style="font-size:14px; font-weight:900; text-transform:uppercase; margin:0 0 6px 0; text-decoration:underline;">By Item (${escapeHtml(formatDateForDisplay(startDateStr))} &mdash; ${escapeHtml(formatDateForDisplay(endDateStr))})</h3>
    <table style="width:100%; border-collapse:collapse; font-size:12px; margin-top:8px; table-layout:fixed;">
      <colgroup><col style="width:28%;"><col style="width:16%;"><col style="width:14%;"><col style="width:14%;"><col style="width:14%;"><col style="width:14%;"></colgroup>
      <thead><tr style="border-bottom:2px solid #000; text-align:left;">
        <th style="padding:6px 4px;">Item</th>
        <th style="padding:6px 4px; text-align:right;">Opening</th>
        <th style="padding:6px 4px; text-align:right;">Purchases</th>
        <th style="padding:6px 4px; text-align:right;">Issues</th>
        <th style="padding:6px 4px; text-align:right;">Adjustments</th>
        <th style="padding:6px 4px; text-align:right;">Closing</th>
      </tr></thead>
      <tbody>${rowsHtml}</tbody>
    </table>
  </div>`;

  const ref = generateReportRef("RPT");
  const wrapped = wrapReportContent(out, "Inventory Stock Valuation", ref);
  viewport.innerHTML = wrapped;
  const printContainer = document.getElementById("report-print-container");
  if (printContainer) printContainer.innerHTML = wrapped;
  window.currentReportFilename = "Inventory_Valuation_" + Date.now();
  window.currentReportAttachmentManifest = [];
  window.currentReportTitle = "Inventory Stock Valuation";
  window.currentReportShowTitleLine = true;
  window.currentReportRef = ref;
  window.currentReportRawContent = out;
  setOnscreenPreviewCardDisplay("block");
}

// =========================================================
// § INVENTORY: PRINT AS-OF-DATE REPORTS (Consumables / Tools)
// Triggered directly from the Inventory section's own "Print Report"
// button, not the report builder — prints straight to
// report-print-container rather than going through the on-screen
// report-preview-viewport, since there's no report-builder page
// context to update here.
// =========================================================
async function printConsumablesAsOfDate(asOfDateStr) {
  const printContainer = document.getElementById("report-print-container");
  if (!printContainer) return;

  const [items, movements] = await callApiSequential([
    ["getInventoryItems", {}],
    ["getInventoryMovements", {}],
  ]);
  if (!items || !Array.isArray(items) || !movements || !Array.isArray(movements)) {
    showToast("Couldn't load inventory data.", "error");
    return;
  }

  const asOfDate = new Date(asOfDateStr);
  asOfDate.setHours(23, 59, 59, 999);
  const consumables = items.filter((i) => i && (i.itemType || "consumable") === "consumable");

  // Same reconstruction logic as the Inventory Stock Valuation report
  // — walk every movement for the item up to the cutoff date to
  // recover quantity and the cost that was in effect at that point,
  // rather than assuming today's current quantity/cost applied then.
  function valueAsOf(itemCode, currentCost) {
    const itemMoves = movements
      .filter((m) => m && m.itemCode === itemCode)
      .map((m) => ({ ...m, _d: new Date(m.date) }))
      .filter((m) => !isNaN(m._d.getTime()))
      .sort((a, b) => a._d - b._d);
    let qty = 0;
    let lastCost = currentCost;
    let foundCostBeforeCutoff = false;
    itemMoves.forEach((m) => {
      if (m._d > asOfDate) return;
      qty += Number(m.quantity) || 0;
      if (m.unitCostAtTime !== undefined && m.unitCostAtTime !== "") {
        lastCost = Number(m.unitCostAtTime) || lastCost;
        foundCostBeforeCutoff = true;
      }
    });
    return { qty, cost: foundCostBeforeCutoff ? lastCost : currentCost };
  }

  let totalValue = 0;
  const rows = consumables
    .map((item) => {
      const currentCost = Number(item.unitCost) || 0;
      const { qty, cost } = valueAsOf(item.itemCode, currentCost);
      const value = qty * cost;
      totalValue += value;
      return { item, qty, cost, value };
    })
    .filter((r) => r.qty !== 0)
    .sort((a, b) => String(a.item.name || "").localeCompare(String(b.item.name || "")))
    .map(
      (r) =>
        `<tr><td style="padding:6px; border:1px solid #000; font-weight:bold;">${escapeHtml(r.item.itemCode || "N/A")}</td><td style="padding:6px; border:1px solid #000;">${escapeHtml(r.item.name || "N/A")}</td><td style="padding:6px; border:1px solid #000;">${escapeHtml(r.item.category || "N/A")}</td><td style="padding:6px; border:1px solid #000; text-align:center;">${r.qty} ${escapeHtml(r.item.unit || "")}</td><td style="padding:6px; border:1px solid #000; text-align:right;">₦${formatMoney(r.cost)}</td><td style="padding:6px; border:1px solid #000; text-align:right; font-weight:bold;">₦${formatMoney(r.value)}</td></tr>`,
    )
    .join("");

  const asOfLabel = asOfDate.toLocaleDateString("en-GB");
  const content = `
    <div style="background:#f8f9fa; border:2px solid #000; border-radius:12px; padding:14px; margin-bottom:20px; text-align:center;">
      <div style="font-size:11px; font-weight:800; text-transform:uppercase;">Total Consumables Value as of ${escapeHtml(asOfLabel)}</div>
      <div style="font-size:22px; font-weight:900;">₦${formatMoney(totalValue)}</div>
    </div>
    <table style="width:189mm; border-collapse:collapse; font-size:12px; border:1px solid #000;"><thead><tr style="background:#f4f4f4;"><th style="padding:8px 6px; border:1px solid #000;">Code</th><th style="padding:8px 6px; border:1px solid #000;">Name</th><th style="padding:8px 6px; border:1px solid #000;">Category</th><th style="padding:8px 6px; border:1px solid #000; text-align:center;">Qty</th><th style="padding:8px 6px; border:1px solid #000; text-align:right;">Unit Cost</th><th style="padding:8px 6px; border:1px solid #000; text-align:right;">Value</th></tr></thead><tbody>${rows || `<tr><td colspan="6" style="padding:10px; border:1px solid #000; text-align:center;">No consumables in stock as of this date.</td></tr>`}</tbody></table>
  `;

  const ref = generateReportRef("RPT");
  printContainer.innerHTML = wrapReportContent(content, `Consumables — As of ${asOfLabel}`, ref);
  const originalTitle = document.title;
  document.title = `Consumables_As_Of_${asOfDateStr}`;
  window.print();
  setTimeout(() => {
    document.title = originalTitle;
  }, 1000);
}

async function printToolsAsOfDate(asOfDateStr) {
  const printContainer = document.getElementById("report-print-container");
  if (!printContainer) return;

  const items = await callApiStrict("getInventoryItems", {});
  if (!items || !Array.isArray(items)) {
    showToast("Couldn't load inventory data.", "error");
    return;
  }

  const asOfDate = new Date(asOfDateStr);
  asOfDate.setHours(23, 59, 59, 999);

  // Tools have no movement history to reconstruct a past quantity
  // from — a tool that existed as of the cutoff is one whose purchase
  // date falls on or before it (or has no recorded purchase date at
  // all, treated as always having existed rather than silently
  // excluded for missing data).
  let totalValue = 0;
  const rows = items
    .filter((i) => i && i.itemType === "tool")
    .filter((i) => !i.purchaseDate || new Date(i.purchaseDate) <= asOfDate)
    .sort((a, b) => String(a.name || "").localeCompare(String(b.name || "")))
    .map((i) => {
      const qty = Number(i.currentQty) || 0;
      const cost = Number(i.unitCost) || 0;
      const value = qty * cost;
      totalValue += value;
      return `<tr><td style="padding:6px; border:1px solid #000; font-weight:bold;">${escapeHtml(i.itemCode || "N/A")}</td><td style="padding:6px; border:1px solid #000;">${escapeHtml(i.name || "N/A")}</td><td style="padding:6px; border:1px solid #000;">${escapeHtml(i.category || "N/A")}</td><td style="padding:6px; border:1px solid #000; text-align:center;">${qty}</td><td style="padding:6px; border:1px solid #000;">${escapeHtml(i.custodian || "Unassigned")}</td><td style="padding:6px; border:1px solid #000; text-align:right;">₦${formatMoney(cost)}</td><td style="padding:6px; border:1px solid #000; text-align:right; font-weight:bold;">₦${formatMoney(value)}</td></tr>`;
    })
    .join("");

  const asOfLabel = asOfDate.toLocaleDateString("en-GB");
  const content = `
    <div style="background:#f8f9fa; border:2px solid #000; border-radius:12px; padding:14px; margin-bottom:20px; text-align:center;">
      <div style="font-size:11px; font-weight:800; text-transform:uppercase;">Total Tools / Equipment Value as of ${escapeHtml(asOfLabel)}</div>
      <div style="font-size:22px; font-weight:900;">₦${formatMoney(totalValue)}</div>
    </div>
    <table style="width:189mm; border-collapse:collapse; font-size:12px; border:1px solid #000;"><thead><tr style="background:#f4f4f4;"><th style="padding:8px 6px; border:1px solid #000;">Code</th><th style="padding:8px 6px; border:1px solid #000;">Name</th><th style="padding:8px 6px; border:1px solid #000;">Category</th><th style="padding:8px 6px; border:1px solid #000; text-align:center;">Qty</th><th style="padding:8px 6px; border:1px solid #000;">Custodian</th><th style="padding:8px 6px; border:1px solid #000; text-align:right;">Unit Price</th><th style="padding:8px 6px; border:1px solid #000; text-align:right;">Value</th></tr></thead><tbody>${rows || `<tr><td colspan="7" style="padding:10px; border:1px solid #000; text-align:center;">No tools/equipment as of this date.</td></tr>`}</tbody></table>
  `;

  const ref = generateReportRef("RPT");
  printContainer.innerHTML = wrapReportContent(content, `Tools / Equipment — As of ${asOfLabel}`, ref);
  const originalTitle = document.title;
  document.title = `Tools_Equipment_As_Of_${asOfDateStr}`;
  window.print();
  setTimeout(() => {
    document.title = originalTitle;
  }, 1000);
}

// =========================================================
// § CONSUMABLES REGISTER
// Current-state listing — same shape as Master Asset Register — not
// tied to any period. Only consumables (itemType !== "tool").
// =========================================================
async function generateConsumablesRegisterReport() {
  const viewport = document.getElementById("report-preview-viewport");
  if (!viewport) return;

  viewport.innerHTML = `<p style="padding:20px; color:#666;">Loading inventory data...</p>`;
  const items = await callApiStrict("getInventoryItems", {});
  if (!items || !Array.isArray(items)) {
    viewport.innerHTML = `<p style="padding:20px; color:#dc3545; font-weight:700;">${escapeHtml((items && items.message) || "Couldn't load inventory data.")}</p>`;
    return;
  }

  let out = generateTitleBar("CONSUMABLES REGISTER");
  const consumables = items
    .filter((i) => i && (i.itemType || "consumable") === "consumable")
    .sort((a, b) => String(a.name || "").localeCompare(String(b.name || "")));

  const rows = consumables
    .map((i) => {
      const qty = Number(i.currentQty) || 0;
      const min = Number(i.minQty) || 0;
      const level = Number(i.reorderLevel) || 0;
      let stockStatus = "OK";
      let statusColor = "#198754";
      if (qty <= 0) {
        stockStatus = "OUT OF STOCK";
        statusColor = "#dc3545";
      } else if (qty <= min) {
        stockStatus = "LOW";
        statusColor = "#fd7e14";
      } else if (level > 0 && qty <= level) {
        stockStatus = "REORDER";
        statusColor = "#dc3545";
      }
      if (i.onOrder === "Yes") {
        stockStatus = "ON ORDER";
        statusColor = "#856404";
      }
      return `<tr><td style="padding:6px; border:1px solid #000; font-weight:bold;">${escapeHtml(i.itemCode || "N/A")}</td><td style="padding:6px; border:1px solid #000;">${escapeHtml(i.name || "N/A")}</td><td style="padding:6px; border:1px solid #000;">${escapeHtml(i.category || "N/A")}</td><td style="padding:6px; border:1px solid #000; text-align:right;">${qty} ${escapeHtml(i.unit || "")}</td><td style="padding:6px; border:1px solid #000; text-align:right;">₦${formatMoney(i.unitCost || 0)}</td><td style="padding:6px; border:1px solid #000; color:${statusColor}; font-weight:bold;">${stockStatus}</td><td style="padding:6px; border:1px solid #000;">${escapeHtml(i.status || "Active")}</td></tr>`;
    })
    .join("");

  out += `<table style="width:100%; border-collapse:collapse; font-size:12px; page-break-inside:auto;"><thead style="display:table-header-group;"><tr style="background:#f4f4f4; -webkit-print-color-adjust:exact;"><th style="padding:8px 6px; border:1px solid #000;">Code</th><th style="padding:8px 6px; border:1px solid #000;">Name</th><th style="padding:8px 6px; border:1px solid #000;">Category</th><th style="padding:8px 6px; border:1px solid #000; text-align:right;">Qty</th><th style="padding:8px 6px; border:1px solid #000; text-align:right;">Unit Cost</th><th style="padding:8px 6px; border:1px solid #000;">Stock Status</th><th style="padding:8px 6px; border:1px solid #000;">Item Status</th></tr></thead><tbody>${rows || `<tr><td colspan="7" style="padding:10px; text-align:center;">No consumables found.</td></tr>`}</tbody></table>`;

  const ref = generateReportRef("RPT");
  const wrapped = wrapReportContent(out, "Consumables Register", ref);
  viewport.innerHTML = wrapped;
  const printContainer = document.getElementById("report-print-container");
  if (printContainer) printContainer.innerHTML = wrapped;
  window.currentReportFilename = "Consumables_Register_" + Date.now();
  window.currentReportAttachmentManifest = [];
  window.currentReportTitle = "Consumables Register";
  window.currentReportShowTitleLine = true;
  window.currentReportRef = ref;
  window.currentReportRawContent = out;
  setOnscreenPreviewCardDisplay("block");
}

// =========================================================
// § TOOLS / EQUIPMENT REGISTER
// Current-state listing, same shape as Consumables Register — only
// tools (itemType === "tool"), showing custodian/price/purchase date
// instead of stock-quantity fields, since those don't apply to tools.
// =========================================================
async function generateToolsRegisterReport() {
  const viewport = document.getElementById("report-preview-viewport");
  if (!viewport) return;

  viewport.innerHTML = `<p style="padding:20px; color:#666;">Loading inventory data...</p>`;
  const items = await callApiStrict("getInventoryItems", {});
  if (!items || !Array.isArray(items)) {
    viewport.innerHTML = `<p style="padding:20px; color:#dc3545; font-weight:700;">${escapeHtml((items && items.message) || "Couldn't load inventory data.")}</p>`;
    return;
  }

  let out = generateTitleBar("TOOLS / EQUIPMENT REGISTER");
  const tools = items
    .filter((i) => i && i.itemType === "tool")
    .sort((a, b) => String(a.name || "").localeCompare(String(b.name || "")));

  const totalValue = tools.reduce((s, i) => s + (Number(i.unitCost) || 0) * (Number(i.currentQty) || 0), 0);

  const rows = tools
    .map(
      (i) =>
        `<tr><td style="padding:6px; border:1px solid #000; font-weight:bold;">${escapeHtml(i.itemCode || "N/A")}</td><td style="padding:6px; border:1px solid #000;">${escapeHtml(i.name || "N/A")}</td><td style="padding:6px; border:1px solid #000;">${escapeHtml(i.category || "N/A")}</td><td style="padding:6px; border:1px solid #000; text-align:right;">${Number(i.currentQty) || 0}</td><td style="padding:6px; border:1px solid #000;">${escapeHtml(i.custodian || "Unassigned")}</td><td style="padding:6px; border:1px solid #000; text-align:right;">₦${formatMoney(i.unitCost || 0)}</td><td style="padding:6px; border:1px solid #000;">${i.purchaseDate ? formatDateForDisplay(i.purchaseDate) : "N/A"}</td><td style="padding:6px; border:1px solid #000;">${escapeHtml(i.status || "Active")}</td></tr>`,
    )
    .join("");

  out += `<div style="background:#f8f9fa; border:2px solid #000; border-radius:12px; padding:14px; margin-bottom:20px; text-align:center;">
    <div style="font-size:11px; font-weight:800; color:#000; text-transform:uppercase;">Total Fleet Value</div>
    <div style="font-size:22px; font-weight:900; color:#000;">₦${formatMoney(totalValue)}</div>
  </div>`;
  out += `<table style="width:100%; border-collapse:collapse; font-size:12px; page-break-inside:auto;"><thead style="display:table-header-group;"><tr style="background:#f4f4f4; -webkit-print-color-adjust:exact;"><th style="padding:8px 6px; border:1px solid #000;">Code</th><th style="padding:8px 6px; border:1px solid #000;">Name</th><th style="padding:8px 6px; border:1px solid #000;">Category</th><th style="padding:8px 6px; border:1px solid #000; text-align:right;">Qty</th><th style="padding:8px 6px; border:1px solid #000;">Custodian</th><th style="padding:8px 6px; border:1px solid #000; text-align:right;">Price</th><th style="padding:8px 6px; border:1px solid #000;">Purchase Date</th><th style="padding:8px 6px; border:1px solid #000;">Status</th></tr></thead><tbody>${rows || `<tr><td colspan="8" style="padding:10px; text-align:center;">No tools/equipment found.</td></tr>`}</tbody></table>`;

  const ref = generateReportRef("RPT");
  const wrapped = wrapReportContent(out, "Tools / Equipment Register", ref);
  viewport.innerHTML = wrapped;
  const printContainer = document.getElementById("report-print-container");
  if (printContainer) printContainer.innerHTML = wrapped;
  window.currentReportFilename = "Tools_Equipment_Register_" + Date.now();
  window.currentReportAttachmentManifest = [];
  window.currentReportTitle = "Tools / Equipment Register";
  window.currentReportShowTitleLine = true;
  window.currentReportRef = ref;
  window.currentReportRawContent = out;
  setOnscreenPreviewCardDisplay("block");
}

// =========================================================
// § SERVICE CHARGE — BUDGET VS ACTUAL
// Scoped to Shared Expenses only, matching the fixed category list —
// Apartment Expenses use a separate, free-text taxonomy that was
// deliberately never standardized (per-unit maintenance items are
// naturally varied), so they can't be reliably matched to a budget
// category at all.
// =========================================================
async function generateServiceChargeBudgetVarianceReport(startDateStr, endDateStr) {
  const viewport = document.getElementById("report-preview-viewport");
  if (!viewport) return;

  viewport.innerHTML = `<p style="padding:20px; color:#666;">Loading Service Charge data...</p>`;
  const [ledger, budgets] = await callApiSequential([
    ["getServiceChargeLedger", {}],
    ["getServiceChargeBudgets", {}],
  ]);
  if (!ledger || !Array.isArray(ledger) || !budgets || !Array.isArray(budgets)) {
    viewport.innerHTML = `<p style="padding:20px; color:#dc3545; font-weight:700;">Couldn't load Service Charge data.</p>`;
    return;
  }

  const startDate = new Date(startDateStr);
  const endDate = new Date(endDateStr);
  endDate.setHours(23, 59, 59, 999);
  const monthSpan = Math.max(
    1,
    (endDate.getFullYear() - startDate.getFullYear()) * 12 + (endDate.getMonth() - startDate.getMonth()) + 1,
  );

  function budgetForCategory(category) {
    const applicable = sortByDate(
      budgets.filter((b) => b && b.category === category && new Date(b.effectiveFrom) <= startDate),
      "effectiveFrom",
      false,
    );
    return applicable.length ? Number(applicable[0].monthlyBudgetAmount) || 0 : 0;
  }

  const sharedExpensesInPeriod = ledger.filter((r) => {
    if (!r || r.type !== "shared_expense") return false;
    const d = new Date(r.date);
    return !isNaN(d.getTime()) && d >= startDate && d <= endDate;
  });

  const rows = SERVICE_CHARGE_CATEGORIES.map((category) => {
    const monthlyBudget = budgetForCategory(category);
    const budgetAmount = monthlyBudget * monthSpan;
    const actual = sharedExpensesInPeriod
      .filter((r) => r.category === category)
      .reduce((s, r) => s + (Number(r.amount) || 0), 0);
    return { category, budgetAmount, actual, variance: budgetAmount - actual };
  }).filter((r) => r.budgetAmount > 0 || r.actual > 0);

  const totalBudget = rows.reduce((s, r) => s + r.budgetAmount, 0);
  const totalActual = rows.reduce((s, r) => s + r.actual, 0);

  const rowsHtml = rows.length
    ? rows
        .map(
          (r) => `<tr style="border-bottom:1px solid #eee;">
            <td style="padding:5px 4px; font-weight:700;">${escapeHtml(r.category)}</td>
            <td style="padding:5px 4px; text-align:right;">₦${formatMoney(r.budgetAmount)}</td>
            <td style="padding:5px 4px; text-align:right;">₦${formatMoney(r.actual)}</td>
            <td style="padding:5px 4px; text-align:right; font-weight:700; color:${r.variance >= 0 ? "#198754" : "#dc3545"};">${r.variance >= 0 ? "" : "-"}₦${formatMoney(Math.abs(r.variance))} ${r.variance >= 0 ? "under" : "over"}</td>
          </tr>`,
        )
        .join("")
    : `<tr><td colspan="4" style="padding:10px; text-align:center; color:#666;">No budgets or shared expenses to compare in this period.</td></tr>`;

  const out = `<div style="font-size:13px;">
    <table style="width:100%; border-collapse:collapse; border:2px solid #000; font-size:14px; font-weight:bold; margin-bottom:20px;">
      <tr><td style="border:1px solid #000; padding:6px; width:33%; background:#f9f9f9;">Total Budget</td><td style="border:1px solid #000; padding:6px; width:33%;">₦${formatMoney(totalBudget)}</td><td style="border:1px solid #000; padding:6px; width:34%; background:#f9f9f9;">Total Actual</td></tr>
      <tr><td style="border:1px solid #000; padding:6px; background:#f9f9f9;">Total Variance</td><td colspan="2" style="border:1px solid #000; padding:6px; color:${totalBudget - totalActual >= 0 ? "#198754" : "#dc3545"};">${totalBudget - totalActual >= 0 ? "" : "-"}₦${formatMoney(Math.abs(totalBudget - totalActual))} ${totalBudget - totalActual >= 0 ? "under budget" : "over budget"} (Actual: ₦${formatMoney(totalActual)})</td></tr>
    </table>
    <p style="font-size:12px; color:#666; margin:0 0 12px 0;">Scoped to Shared Expenses only, matched to their category — Apartment-specific expenses use free-text categories and aren't included here.</p>
    <h3 style="font-size:14px; font-weight:900; text-transform:uppercase; margin:0 0 6px 0; text-decoration:underline;">By Category (${escapeHtml(formatDateForDisplay(startDateStr))} &mdash; ${escapeHtml(formatDateForDisplay(endDateStr))})</h3>
    <table style="width:100%; border-collapse:collapse; font-size:12px; margin-top:8px;">
      <thead><tr style="border-bottom:2px solid #000; text-align:left;">
        <th style="padding:6px 4px;">Category</th>
        <th style="padding:6px 4px; text-align:right;">Budget</th>
        <th style="padding:6px 4px; text-align:right;">Actual</th>
        <th style="padding:6px 4px; text-align:right;">Variance</th>
      </tr></thead>
      <tbody>${rowsHtml}</tbody>
    </table>
  </div>`;

  const ref = generateReportRef("RPT");
  const wrapped = wrapReportContent(out, "Service Charge — Budget vs Actual", ref);
  viewport.innerHTML = wrapped;
  const printContainer = document.getElementById("report-print-container");
  if (printContainer) printContainer.innerHTML = wrapped;
  window.currentReportFilename = "Service_Charge_Budget_Variance_" + Date.now();
  window.currentReportAttachmentManifest = [];
  window.currentReportTitle = "Service Charge — Budget vs Actual";
  window.currentReportShowTitleLine = true;
  window.currentReportRef = ref;
  window.currentReportRawContent = out;
  setOnscreenPreviewCardDisplay("block");
}

// =========================================================
// § PENDING OUTFLOW REPORT
// =========================================================
function generatePendingOutflowReport() {
  const viewport = document.getElementById("report-preview-viewport");
  if (!viewport) return;

  const startRaw = document.getElementById("rep_start_date")?.value;
  const endRaw = document.getElementById("rep_end_date")?.value;
  if (!startRaw || !endRaw) {
    showToast("Please select a date range.", "warning");
    return;
  }
  const startDate = new Date(startRaw);
  const endDate = new Date(endRaw);
  endDate.setHours(23, 59, 59, 999);

  let totalPending = 0;
  const pendingRows = [];

  (cache.payments || []).forEach((p) => {
    if (!p || p.direction !== "OUTFLOW") return;
    const d = new Date(fromSheetDate(p.date || p.Date || "") || 0);
    if (d < startDate || d > endDate) return;

    if (p.stages || p.Stages) {
      try {
        const stages = JSON.parse(p.stages || p.Stages);
        const totalContract =
          parseFloat(p.totalJobValue || p.TotalJobValue || 0) || 0;
        const paidStagesTotal = stages.reduce(
          (sum, s) =>
            sum + (s.status === "Paid" ? parseFloat(s.amount) || 0 : 0),
          0,
        );
        const unpaidAmt = Math.max(totalContract - paidStagesTotal, 0);
        if (unpaidAmt > 0) {
          totalPending += unpaidAmt;
          pendingRows.push({
            id: p.paymentId || p.PaymentId,
            date: p.date || p.Date,
            party: p.party || p.Party || "N/A",
            amount: unpaidAmt,
            type: p.type || p.Type || "",
            stages: stages
              .filter((s) => s.status !== "Paid")
              .map((s) => s.label)
              .join(", "),
          });
        }
      } catch (e) {}
    } else {
      const isCleared =
        String(p.isPaid).toUpperCase() === "TRUE" || p.isPaid === true;
      const amt = parseFloat(p.amount || p.Amount || 0);
      if (!isCleared && amt > 0) {
        totalPending += amt;
        pendingRows.push({
          id: p.paymentId || p.PaymentId,
          date: p.date || p.Date,
          party: p.party || p.Party || "N/A",
          amount: amt,
          type: p.type || p.Type || "",
        });
      }
    }
  });

  let out = `<div style="font-family:'Helvetica','Inter',sans-serif; color:#000; background:#fff; box-sizing:border-box; width:100%; max-width:900px; margin:0 auto; padding:0; line-height:1.4;">`;

  out += `
    <div style="border-bottom:2px solid #000; padding-bottom:10px; margin-bottom:15px; display:flex; justify-content:space-between; align-items:flex-end;">
      <h2 style="margin:0; font-size:18px; font-weight:900; text-transform:uppercase;">PENDING OUTFLOW</h2>
      <div style="text-align:right; font-size:12px;">
        <p style="margin:0; color:#555;">PERIOD:</p>
        <p style="margin:2px 0 0 0; font-weight:bold;">${startDate.toLocaleDateString("en-GB")} &mdash; ${endDate.toLocaleDateString("en-GB")}</p>
      </div>
    </div>`;

  out += `
    <div style="background:#fff3cd; border:2px solid #ffc107; border-radius:12px; padding:16px; margin-bottom:20px; page-break-inside:avoid;">
      <div style="display:flex; justify-content:space-between; align-items:center;">
        <span style="font-size:14px; font-weight:800; text-transform:uppercase; color:#856404;">Total Pending Outflow</span>
        <span style="font-size:22px; font-weight:900; color:#dc3545;">N${formatMoney(totalPending)}</span>
      </div>
    </div>`;

  out += `<table style="width:100%; border-collapse:collapse; font-size:12px; margin-bottom:8px;">
    <thead><tr style="background:#f4f4f4; -webkit-print-color-adjust:exact;">
      <th style="padding:8px 6px; border:1px solid #000; text-align:left;">ID</th>
      <th style="padding:8px 6px; border:1px solid #000; text-align:left;">Date</th>
      <th style="padding:8px 6px; border:1px solid #000; text-align:left;">Party</th>
      <th style="padding:8px 6px; border:1px solid #000; text-align:right;">Amount</th>
      <th style="padding:8px 6px; border:1px solid #000; text-align:left;">Type</th>
    </tr></thead>
    <tbody>
      ${
        pendingRows.length > 0
          ? pendingRows
              .map(
                (r) => `<tr>
        <td style="padding:6px; border:1px solid #ccc;">${escapeHtml(r.id)}</td>
        <td style="padding:6px; border:1px solid #ccc;">${formatDateForDisplay(r.date)}</td>
        <td style="padding:6px; border:1px solid #ccc;">${escapeHtml(r.party)}${r.stages ? ` <span style="font-size:10px; color:#666;">(${escapeHtml(r.stages)})</span>` : ""}</td>
        <td style="padding:6px; border:1px solid #ccc; text-align:right; font-weight:700;">N${formatMoney(r.amount)}</td>
        <td style="padding:6px; border:1px solid #ccc;">${escapeHtml(r.type)}</td>
      </tr>`,
              )
              .join("")
          : `<tr><td colspan="5" style="padding:10px; text-align:center; color:#666;">No records</td></tr>`
      }
      <tr style="background:#f9f9f9; font-weight:900;">
        <td colspan="3" style="padding:8px; border:1px solid #000; text-align:right;">TOTAL</td>
        <td style="padding:8px; border:1px solid #000; text-align:right; color:#dc3545;">N${formatMoney(totalPending)}</td>
        <td style="padding:8px; border:1px solid #000;"></td>
      </tr>
    </tbody>
  </table>`;

  out += `</div>`;

  const ref = generateReportRef("RPT");
  const wrapped = wrapReportContent(out, "Pending Outflow", ref, false);
  viewport.innerHTML = wrapped;
  const printContainer = document.getElementById("report-print-container");
  if (printContainer) printContainer.innerHTML = wrapped;
  window.currentReportFilename = "Pending_Outflow_" + Date.now();
  window.currentReportAttachmentManifest = [];
  window.currentReportTitle = "Pending Outflow";
  window.currentReportShowTitleLine = false;
  window.currentReportRef = ref;
  window.currentReportRawContent = out;
  setOnscreenPreviewCardDisplay("block");
}

// =========================================================
// § LEDGER REPORT (Inflow/Outflow/Cash with Paid & Pending)
// =========================================================
function generateLedgerReport(ledgerType) {
  const viewport = document.getElementById("report-preview-viewport");
  if (!viewport) return;

  const startRaw = document.getElementById("rep_start_date")?.value;
  const endRaw = document.getElementById("rep_end_date")?.value;
  if (!startRaw || !endRaw) {
    showToast("Please select a date range.", "warning");
    return;
  }
  const startDate = new Date(startRaw);
  const endDate = new Date(endRaw);
  endDate.setHours(23, 59, 59, 999);

  let out = `<div style="font-family:'Helvetica','Inter',sans-serif; color:#000; background:#fff; box-sizing:border-box; width:100%; max-width:900px; margin:0 auto; padding:0; line-height:1.4;">`;

  const renderTable = (title, rows, color, isPending) => {
    if (rows.length === 0)
      return `<p style="padding:15px; text-align:center; font-weight:700; color:#666;">No ${isPending ? "pending" : "paid"} records found.</p>`;
    const total = rows.reduce((sum, r) => sum + r.amount, 0);
    const statusLabel = isPending ? "PENDING" : "PAID";
    return `
    <div style="margin-bottom:20px; page-break-inside:avoid;">
      <h3 style="font-size:13px; font-weight:900; text-transform:uppercase; margin:0 0 8px 0; color:${color}; border-bottom:2px solid ${color}; padding-bottom:4px;">${title} &mdash; ${statusLabel}</h3>
      <table style="width:100%; border-collapse:collapse; font-size:12px; margin-bottom:8px;">
        <thead><tr style="background:#f4f4f4; -webkit-print-color-adjust:exact;">
          <th style="padding:8px 6px; border:1px solid #000; text-align:left;">ID</th>
          <th style="padding:8px 6px; border:1px solid #000; text-align:left;">Date</th>
          <th style="padding:8px 6px; border:1px solid #000; text-align:left;">Party</th>
          <th style="padding:8px 6px; border:1px solid #000; text-align:right;">Amount</th>
          <th style="padding:8px 6px; border:1px solid #000; text-align:left;">Type</th>
        </tr></thead>
        <tbody>
          ${rows
            .map(
              (r) => `<tr>
            <td style="padding:6px; border:1px solid #ccc;">${escapeHtml(r.id)}</td>
            <td style="padding:6px; border:1px solid #ccc;">${formatDateForDisplay(r.date)}</td>
            <td style="padding:6px; border:1px solid #ccc;">${escapeHtml(r.party)}${r.stageLabel ? ` <span style="font-size:10px; color:#666;">(${escapeHtml(r.stageLabel)})</span>` : ""}</td>
            <td style="padding:6px; border:1px solid #ccc; text-align:right; font-weight:700;">N${formatMoney(r.amount)}</td>
            <td style="padding:6px; border:1px solid #ccc;">${escapeHtml(r.type)}</td>
          </tr>`,
            )
            .join("")}
          <tr style="background:#f9f9f9; font-weight:900;">
            <td colspan="3" style="padding:8px; border:1px solid #000; text-align:right;">TOTAL</td>
            <td style="padding:8px; border:1px solid #000; text-align:right; color:${color};">N${formatMoney(total)}</td>
            <td style="padding:8px; border:1px solid #000;"></td>
          </tr>
        </tbody>
      </table>
    </div>`;
  };

  if (ledgerType === "inflow_paid_pending") {
    const paidRows = [];
    const pendingRows = [];
    let totalPaid = 0,
      totalPending = 0;

    (cache.payments || []).forEach((p) => {
      if (!p || p.direction !== "INFLOW") return;
      const d = new Date(fromSheetDate(p.date || p.Date || "") || 0);
      if (d < startDate || d > endDate) return;

      if (p.stages || p.Stages) {
        try {
          const stages = JSON.parse(p.stages || p.Stages);
          stages.forEach((s) => {
            const amt = parseFloat(s.amount) || 0;
            if (s.status === "Paid") {
              totalPaid += amt;
              paidRows.push({
                id: p.paymentId || p.PaymentId,
                date: p.date || p.Date,
                party: p.party || p.Party || "N/A",
                amount: amt,
                type: p.type || p.Type || "",
                stageLabel: s.label,
              });
            } else {
              totalPending += amt;
              pendingRows.push({
                id: p.paymentId || p.PaymentId,
                date: p.date || p.Date,
                party: p.party || p.Party || "N/A",
                amount: amt,
                type: p.type || p.Type || "",
                stageLabel: s.label,
              });
            }
          });
        } catch (e) {}
      } else {
        const isCleared =
          String(p.isPaid).toUpperCase() === "TRUE" || p.isPaid === true;
        const amt = parseFloat(p.amount || p.Amount || 0);
        if (isCleared) {
          totalPaid += amt;
          paidRows.push({
            id: p.paymentId || p.PaymentId,
            date: p.date || p.Date,
            party: p.party || p.Party || "N/A",
            amount: amt,
            type: p.type || p.Type || "",
          });
        } else {
          totalPending += amt;
          pendingRows.push({
            id: p.paymentId || p.PaymentId,
            date: p.date || p.Date,
            party: p.party || p.Party || "N/A",
            amount: amt,
            type: p.type || p.Type || "",
          });
        }
      }
    });

    out += `
      <div style="border-bottom:2px solid #000; padding-bottom:10px; margin-bottom:15px; display:flex; justify-content:space-between; align-items:flex-end;">
        <h2 style="margin:0; font-size:18px; font-weight:900; text-transform:uppercase;">INFLOW LEDGER</h2>
        <div style="text-align:right; font-size:12px;">
          <p style="margin:0; color:#555;">PERIOD:</p>
          <p style="margin:2px 0 0 0; font-weight:bold;">${startDate.toLocaleDateString("en-GB")} &mdash; ${endDate.toLocaleDateString("en-GB")}</p>
        </div>
      </div>`;

    out += `
      <div style="display:grid; grid-template-columns:1fr 1fr; gap:12px; margin-bottom:20px;">
        <div style="background:#e8f5e9; border:2px solid #198754; border-radius:12px; padding:14px; text-align:center; page-break-inside:avoid;">
          <div style="font-size:11px; font-weight:800; color:#198754; text-transform:uppercase;">Total Paid</div>
          <div style="font-size:20px; font-weight:900; color:#198754;">N${formatMoney(totalPaid)}</div>
        </div>
        <div style="background:#e8f4fd; border:2px solid #0d6efd; border-radius:12px; padding:14px; text-align:center; page-break-inside:avoid;">
          <div style="font-size:11px; font-weight:800; color:#0d6efd; text-transform:uppercase;">Total Pending</div>
          <div style="font-size:20px; font-weight:900; color:#0d6efd;">N${formatMoney(totalPending)}</div>
        </div>
      </div>`;

    out += renderTable("Inflow", paidRows, "#198754", false);
    out += renderTable("Inflow", pendingRows, "#0d6efd", true);
  } else if (ledgerType === "outflow_paid_pending") {
    const paidRows = [];
    const pendingRows = [];
    let totalPaid = 0,
      totalPending = 0;

    (cache.payments || []).forEach((p) => {
      if (!p || p.direction !== "OUTFLOW") return;
      const d = new Date(fromSheetDate(p.date || p.Date || "") || 0);
      if (d < startDate || d > endDate) return;

      if (p.stages || p.Stages) {
        try {
          const stages = JSON.parse(p.stages || p.Stages);
          stages.forEach((s) => {
            const amt = parseFloat(s.amount) || 0;
            if (s.status === "Paid") {
              totalPaid += amt;
              paidRows.push({
                id: p.paymentId || p.PaymentId,
                date: p.date || p.Date,
                party: p.party || p.Party || "N/A",
                amount: amt,
                type: p.type || p.Type || "",
                stageLabel: s.label,
              });
            } else {
              totalPending += amt;
              pendingRows.push({
                id: p.paymentId || p.PaymentId,
                date: p.date || p.Date,
                party: p.party || p.Party || "N/A",
                amount: amt,
                type: p.type || p.Type || "",
                stageLabel: s.label,
              });
            }
          });
        } catch (e) {}
      } else {
        const isCleared =
          String(p.isPaid).toUpperCase() === "TRUE" || p.isPaid === true;
        const amt = parseFloat(p.amount || p.Amount || 0);
        if (isCleared) {
          totalPaid += amt;
          paidRows.push({
            id: p.paymentId || p.PaymentId,
            date: p.date || p.Date,
            party: p.party || p.Party || "N/A",
            amount: amt,
            type: p.type || p.Type || "",
          });
        } else {
          totalPending += amt;
          pendingRows.push({
            id: p.paymentId || p.PaymentId,
            date: p.date || p.Date,
            party: p.party || p.Party || "N/A",
            amount: amt,
            type: p.type || p.Type || "",
          });
        }
      }
    });

    out += `
      <div style="border-bottom:2px solid #000; padding-bottom:10px; margin-bottom:15px; display:flex; justify-content:space-between; align-items:flex-end;">
        <h2 style="margin:0; font-size:18px; font-weight:900; text-transform:uppercase;">OUTFLOW LEDGER</h2>
        <div style="text-align:right; font-size:12px;">
          <p style="margin:0; color:#555;">PERIOD:</p>
          <p style="margin:2px 0 0 0; font-weight:bold;">${startDate.toLocaleDateString("en-GB")} &mdash; ${endDate.toLocaleDateString("en-GB")}</p>
        </div>
      </div>`;

    out += `
      <div style="display:grid; grid-template-columns:1fr 1fr; gap:12px; margin-bottom:20px;">
        <div style="background:#fdecea; border:2px solid #dc3545; border-radius:12px; padding:14px; text-align:center; page-break-inside:avoid;">
          <div style="font-size:11px; font-weight:800; color:#dc3545; text-transform:uppercase;">Total Paid</div>
          <div style="font-size:20px; font-weight:900; color:#dc3545;">N${formatMoney(totalPaid)}</div>
        </div>
        <div style="background:#fff3cd; border:2px solid #ffc107; border-radius:12px; padding:14px; text-align:center;">
          <div style="font-size:11px; font-weight:800; color:#856404; text-transform:uppercase;">Total Pending</div>
          <div style="font-size:20px; font-weight:900; color:#fd7e14;">N${formatMoney(totalPending)}</div>
        </div>
      </div>`;

    out += renderTable("Outflow", paidRows, "#dc3545", false);
    out += renderTable("Outflow", pendingRows, "#fd7e14", true);
  }

  out += `</div>`;

  const ref = generateReportRef("RPT");
  const titleMap = {
    inflow_paid_pending: "Inflow Ledger",
    outflow_paid_pending: "Outflow Ledger",
  };
  const wrapped = wrapReportContent(out, titleMap[ledgerType], ref, false);
  viewport.innerHTML = wrapped;
  const printContainer = document.getElementById("report-print-container");
  if (printContainer) printContainer.innerHTML = wrapped;
  window.currentReportFilename =
    titleMap[ledgerType].replace(/\s+/g, "_") + "_" + Date.now();
  window.currentReportAttachmentManifest = [];
  window.currentReportTitle = titleMap[ledgerType];
  window.currentReportShowTitleLine = false;
  window.currentReportRef = ref;
  window.currentReportRawContent = out;
  setOnscreenPreviewCardDisplay("block");
}

async function downloadCurrentReportPDF() {
  await runReportAction(["rep-download-btn", "desktop-pdf-report"], "Preparing PDF...", async () => {
  const source = document.getElementById("report-preview-viewport");
  if (!source || !source.innerHTML.trim()) {
    showToast("Please generate a report first.", "warning");
    return;
  }
  const rawContent = window.currentReportRawContent || source.innerHTML;
  await compileAndDownloadUnifiedPDF(
    rawContent,
    window.currentReportAttachmentManifest || [],
    window.currentReportFilename || "Facility_Report",
    window.currentReportTitle || "Report",
    window.currentReportRef || "",
    // [BUG FIX] This always defaulted to true regardless of what the
    // report actually chose for its on-screen preview — a report that
    // correctly suppressed the header title (because it embeds its own,
    // e.g. Apartments Manifest, Apartment Dossier) would still get a
    // duplicate title in the DOWNLOADED PDF specifically, since this
    // re-wraps the content separately from the preview. Now reads the
    // same flag each report function sets alongside currentReportTitle.
    window.currentReportShowTitleLine !== false,
    getEffectiveReportOrientation(),
  );
  });
}

// [FEATURE] The static @media print rule in styles.css hardcodes A4
// portrait, since @page rules apply document-wide and can't be scoped
// to an element/class the way normal CSS can. To let specific reports
// (e.g. Service Charge Overall) print landscape instead, this
// injects/updates a single override <style> tag whose @page rule wins
// by simply appearing later in the document than the static one —
// cleared back to portrait for every other report.
function applyReportPrintOrientation(orientation) {
  const styleId = "dynamic-print-orientation";
  let styleEl = document.getElementById(styleId);
  if (!styleEl) {
    styleEl = document.createElement("style");
    styleEl.id = styleId;
    document.head.appendChild(styleEl);
  }
  styleEl.textContent =
    orientation === "landscape"
      ? "@media print { @page { size: A4 landscape; margin: 10mm 10mm 12mm 10mm; } }"
      : "";
}

async function printCurrentReport() {
  await runReportAction(["rep-print-btn", "desktop-print-report"], "Preparing...", async () => {
  const source = document.getElementById("report-preview-viewport");
  if (!source || !source.innerHTML.trim()) {
    showToast("Please generate a report first.", "warning");
    return;
  }
  const originalTitle = document.title;
  document.title = window.currentReportFilename || "Facility_Report";
  applyReportPrintOrientation(getEffectiveReportOrientation());
  window.print();
  await new Promise((resolve) => {
    setTimeout(() => {
      document.title = originalTitle;
      resolve();
    }, 1000);
  });
  });
}

function generateApartmentManifestReport() {
  const viewport = document.getElementById("report-preview-viewport");
  if (!viewport) return;
  window.currentReportFilename = "Apartment_Manifest_" + Date.now();
  window.currentReportAttachmentManifest = [];

  let html = `<div style="font-family:'Arial',sans-serif; color:#000; background:#fff; padding:0; width:100%; margin:0 auto; line-height:1.4;">
    <h3 style="font-size:16px; font-weight:900; text-transform:uppercase; margin:0 0 15px 0; text-decoration:underline;">Apartments Manifest</h3>`;

  (cache.apts || [])
    .filter((a) => a && String(a.type || "").toLowerCase() !== "services")
    .forEach((apt) => {
      const unitId = escapeHtml(getUnitNumber(apt));
      const tenant = escapeHtml(apt.tenant || apt.Tenant || "VACANT");
      const type = escapeHtml(apt.type || apt.Type || "Standard");
      const meter = escapeHtml(
        apt.meterNo || apt.MeterNo || apt.meter || "N/A",
      );
      const rent = apt.rent || apt.Rent;
      const deposit = apt.serviceChargeDeposit || apt.ServiceChargeDeposit;
      const unitAssets = (cache.assets || []).filter(
        (a) =>
          a &&
          String(getUnitNumber(a)) === String(getUnitNumber(apt)) &&
          String(a.status || "") !== "Archived",
      );

      html += `<div style="margin-bottom:25px; page-break-inside:avoid;">
      <table style="width:100%; border-collapse:collapse; border:2px solid #000; font-size:14px; font-weight:bold;">
        <tr><td style="border:1px solid #000; padding:6px; width:15%; background:#f9f9f9;">Unit</td><td style="border:1px solid #000; padding:6px; width:35%;">${unitId}</td><td style="border:1px solid #000; padding:6px; width:15%; background:#f9f9f9;">Tenant</td><td style="border:1px solid #000; padding:6px; width:35%; color:${tenant.toUpperCase() === "VACANT" ? "#DC3545" : "#198754"};">${tenant.toUpperCase()}</td></tr>
        <tr><td style="border:1px solid #000; padding:6px; background:#f9f9f9;">Type</td><td style="border:1px solid #000; padding:6px;">${type}</td><td style="border:1px solid #000; padding:6px; background:#f9f9f9;">Meter No</td><td style="border:1px solid #000; padding:6px;">${meter}</td></tr>
        <tr><td style="border:1px solid #000; padding:6px; background:#f9f9f9;">Current Rent</td><td style="border:1px solid #000; padding:6px;">${rent ? "₦" + formatMoney(rent) + " / yr" : "N/A"}</td><td style="border:1px solid #000; padding:6px; background:#f9f9f9;">Service Charge Deposit</td><td style="border:1px solid #000; padding:6px;">${deposit ? "₦" + formatMoney(deposit) : "N/A"}</td></tr>
      </table>
      <div style="margin-top:10px;"><p style="margin:0 0 5px 0; font-size:13px; font-weight:bold; text-decoration:underline;">REGISTERED ASSETS:</p>
        <ul style="margin:0; padding-left:20px; font-size:13px;">
          ${unitAssets.length > 0 ? unitAssets.map((asset) => `<li style="margin-bottom:4px;">${escapeHtml(asset.type || "Asset")} (${escapeHtml(asset.tag || asset.Tag || "NO-TAG")})${asset.specs || asset.Specs ? ` - ${escapeHtml(asset.specs || asset.Specs)}` : ""}</li>`).join("") : `<li style="color:#666; font-style:italic;">No registered assets</li>`}
        </ul>
      </div>
    </div>`;
    });

  html += `</div>`;
  const ref = generateReportRef("RPT");
  const wrapped = wrapReportContent(html, "Apartments Manifest", ref, false);
  viewport.innerHTML = wrapped;
  const printContainer = document.getElementById("report-print-container");
  if (printContainer) printContainer.innerHTML = wrapped;
  window.currentReportTitle = "Apartments Manifest";
  window.currentReportShowTitleLine = false;
  window.currentReportRef = ref;
  window.currentReportRawContent = html;
  setOnscreenPreviewCardDisplay("block");
}

function generateApartmentDossierReport(targetUnitId, options = {}) {
  const includeRent = options.includeRent !== false;
  const includeDeposit = options.includeDeposit !== false;
  const includePhone = options.includePhone !== false;
  const includeLease = options.includeLease !== false;
  const includeNotes1 = options.includeNotes1 !== false;
  const includeNotes2 = options.includeNotes2 !== false;
  const includeAssets = options.includeAssets !== false;
  const includeAttachments = options.includeAttachments !== false;

  const viewport = document.getElementById("report-preview-viewport");
  if (!viewport) return;
  window.currentReportFilename =
    `Apartment_Dossier_${targetUnitId}_` + Date.now();
  window.currentReportAttachmentManifest = [];

  const apt = (cache.apts || []).find(
    (a) => a && String(getUnitNumber(a)) === String(targetUnitId),
  );
  if (!apt) {
    showToast("Apartment not found.", "error");
    return;
  }

  const type = escapeHtml(apt.type || apt.Type || "Standard");
  const status = escapeHtml(apt.status || apt.Status || "Vacant");
  const meter = escapeHtml(apt.meterNo || apt.MeterNo || apt.meter || "N/A");
  const rent = apt.rent || apt.Rent;
  const deposit = apt.serviceChargeDeposit || apt.ServiceChargeDeposit;
  const phone = escapeHtml(apt.phone1 || apt.Phone1 || "");
  const leaseEndDisplay = escapeHtml(formatDateForDisplay(apt.leaseEnd || apt.LeaseEnd));
  // [BUG FIX] Notes were rendered on a single straight line no matter
  // how the admin formatted them in the edit form — HTML collapses
  // plain whitespace/newlines by default. white-space:pre-wrap keeps
  // line breaks (and any deliberate spacing) exactly as typed, while
  // the text itself still goes through escapeHtml first, so this
  // doesn't reopen any injection risk — it's a display rule, not a
  // change to how the content itself is sanitized.
  const notes1 = escapeHtml(apt.notes || apt.Notes || "");
  const notes2 = escapeHtml(apt.notes2 || apt.Notes2 || "");

  const meterRow = includeRent
    ? `<tr><td style="border:1px solid #000; padding:6px; background:#f9f9f9;">Meter No</td><td style="border:1px solid #000; padding:6px;">${meter}</td><td style="border:1px solid #000; padding:6px; background:#f9f9f9;">Current Rent</td><td style="border:1px solid #000; padding:6px;">${rent ? "₦" + formatMoney(rent) + " / yr" : "N/A"}</td></tr>`
    : `<tr><td style="border:1px solid #000; padding:6px; background:#f9f9f9;">Meter No</td><td colspan="3" style="border:1px solid #000; padding:6px;">${meter}</td></tr>`;
  const depositRow = includeDeposit
    ? `<tr><td style="border:1px solid #000; padding:6px; background:#f9f9f9;">Service Charge Deposit</td><td colspan="3" style="border:1px solid #000; padding:6px;">${deposit ? "₦" + formatMoney(deposit) : "N/A"}</td></tr>`
    : "";

  let phoneLeaseRow = "";
  if (includePhone && includeLease) {
    phoneLeaseRow = `<tr><td style="border:1px solid #000; padding:6px; background:#f9f9f9;">Phone 1</td><td style="border:1px solid #000; padding:6px;">${phone || "N/A"}</td><td style="border:1px solid #000; padding:6px; background:#f9f9f9;">Lease End</td><td style="border:1px solid #000; padding:6px;">${leaseEndDisplay}</td></tr>`;
  } else if (includePhone) {
    phoneLeaseRow = `<tr><td style="border:1px solid #000; padding:6px; background:#f9f9f9;">Phone 1</td><td colspan="3" style="border:1px solid #000; padding:6px;">${phone || "N/A"}</td></tr>`;
  } else if (includeLease) {
    phoneLeaseRow = `<tr><td style="border:1px solid #000; padding:6px; background:#f9f9f9;">Lease End</td><td colspan="3" style="border:1px solid #000; padding:6px;">${leaseEndDisplay}</td></tr>`;
  }

  let html = `<div style="font-family:'Arial',sans-serif; color:#000; background:#fff; padding:0; width:100%; margin:0 auto; line-height:1.4;">
    <h3 style="font-size:16px; font-weight:900; text-transform:uppercase; margin:0 0 15px 0; text-decoration:underline;">Apartment Dossier &bull; Unit ${escapeHtml(targetUnitId)}</h3>
    <table style="width:100%; border-collapse:collapse; border:2px solid #000; font-size:14px; font-weight:bold; margin-bottom:20px;">
      <tr><td style="border:1px solid #000; padding:6px; width:15%; background:#f9f9f9;">Type</td><td style="border:1px solid #000; padding:6px; width:35%;">${type}</td><td style="border:1px solid #000; padding:6px; width:15%; background:#f9f9f9;">Status</td><td style="border:1px solid #000; padding:6px; width:35%; color:${status.toUpperCase() === "VACANT" ? "#DC3545" : "#198754"};">${status}</td></tr>
      ${meterRow}
      ${depositRow}
      ${phoneLeaseRow}
      ${includeNotes1 && notes1 ? `<tr><td style="border:1px solid #000; padding:6px; background:#f9f9f9;">Notes 1</td><td colspan="3" style="border:1px solid #000; padding:6px; font-weight:600; white-space:pre-wrap;">${notes1}</td></tr>` : ""}
      ${includeNotes2 && notes2 ? `<tr><td style="border:1px solid #000; padding:6px; background:#f9f9f9;">Notes 2</td><td colspan="3" style="border:1px solid #000; padding:6px; font-weight:600; white-space:pre-wrap;">${notes2}</td></tr>` : ""}
    </table>`;

  if (includeAssets) {
    html += `<h3 style="font-size:14px; font-weight:bold; margin:20px 0 10px 0; text-decoration:underline;">ASSETS:</h3>
    <div style="display:flex; flex-wrap:wrap; gap:2%; row-gap:15px;">`;

    const unitAssets = (cache.assets || []).filter(
      (a) =>
        a &&
        String(getUnitNumber(a)) === String(targetUnitId) &&
        String(a.status || "") !== "Archived",
    );
    if (unitAssets.length > 0) {
      unitAssets.forEach((asset) => {
        let imgHtml = `<div style="height:120px; background:#eee; display:flex; align-items:center; justify-content:center; font-size:12px; font-weight:bold; color:#aaa; border-bottom:1px solid #ccc;">No Image</div>`;
        if (asset.photos || asset.Photos) {
          const firstPhoto = String(asset.photos || asset.Photos).split(",")[0];
          if (firstPhoto)
            imgHtml = `<div style="height:120px; border-bottom:1px solid #ccc; display:flex; align-items:center; justify-content:center; overflow:hidden; background:#fff;"><img src="${getDirectImageUrl(firstPhoto)}" style="max-width:100%; max-height:100%; object-fit:contain;" alt="${escapeHtml(asset.type || "Asset")}"></div>`;
        }
        html += `<div style="width:32%; border:1px solid #000; border-radius:4px; overflow:hidden; page-break-inside:avoid;">${imgHtml}<div style="padding:10px; font-size:12px; line-height:1.5;"><div style="font-weight:900; font-size:13px; margin-bottom:5px;">${escapeHtml(asset.type || asset.Type || "Asset")}</div><div><strong>Specs:</strong> ${escapeHtml(asset.specs || asset.Specs || "N/A")}</div><div><strong>Tag:</strong> ${escapeHtml(asset.tag || asset.Tag)}</div><div><strong>Status:</strong> ${escapeHtml(asset.status || asset.Status || "N/A")}</div></div></div>`;
      });
    } else {
      html += `<div style="font-style:italic; color:#666; font-size:13px;">No physical assets recorded for this unit.</div>`;
    }
    html += `</div>`;
  }

  // Attachments are the apartment's own uploaded files (inspection
  // photos, lease docs, etc — the "Form Attachments" field on the
  // apartment edit form), distinct from each Asset's own photo shown
  // above. These get appended as extra pages when the PDF is
  // downloaded (see currentReportAttachmentManifest / pdf.js), not
  // rendered inline here — a PDF/Drive attachment can't be embedded as
  // an inline image reliably, so this note plus the page count is
  // what shows in the on-screen preview.
  const aptAttachments = String(apt.photos || apt.Photos || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  if (includeAttachments && aptAttachments.length > 0) {
    window.currentReportAttachmentManifest = aptAttachments;
    html += `<h3 style="font-size:14px; font-weight:bold; margin:20px 0 10px 0; text-decoration:underline;">ATTACHMENTS:</h3>
    <div style="font-size:13px; color:#333;">${aptAttachments.length} file${aptAttachments.length === 1 ? "" : "s"} attached to this unit — appended as additional pages when downloaded as PDF.</div>`;
  } else {
    window.currentReportAttachmentManifest = [];
  }

  html += `</div>`;
  const ref = generateReportRef("RPT");
  const wrapped = wrapReportContent(
    html,
    `Apartment Dossier - Unit ${targetUnitId}`,
    ref,
    false,
  );
  viewport.innerHTML = wrapped;
  const printContainer = document.getElementById("report-print-container");
  if (printContainer) printContainer.innerHTML = wrapped;
  window.currentReportTitle = `Apartment Dossier - Unit ${targetUnitId}`;
  window.currentReportShowTitleLine = false;
  window.currentReportRef = ref;
  window.currentReportRawContent = html;
  setOnscreenPreviewCardDisplay("block");
}
