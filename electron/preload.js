const { contextBridge, ipcRenderer } = require("electron");

// Minimal, safe surface exposed to the renderer for multi-window support.
// The renderer never gets direct access to BrowserWindow/ipcRenderer —
// only this one function, which just asks the main process to open a
// small read-only snapshot window.
contextBridge.exposeInMainWorld("desktopBridge", {
  openRecordWindow: (title, rowsHtml) =>
    ipcRenderer.invoke("open-record-window", { title, rowsHtml }),
});

// [FEATURE] Local data bridge — replaces network calls to Apps Script
// with an IPC call to the local JSON store (see db.js/local-api.js).
// Deliberately the same (action, data, sessionToken) -> Promise<result>
// shape as the old fetch(GAS_URL, ...) call it replaces, so Core.js's
// callApi only needs to switch which transport it uses, not how any
// of its hundreds of callers throughout the app work.
contextBridge.exposeInMainWorld("localApi", {
  call: (action, data, sessionToken) =>
    ipcRenderer.invoke("local-api-call", { action, data, sessionToken }),
  // [REMOVED] runMigration() — the one-time Apps Script import is
  // retired; see desktop.js for why.
  // [FEATURE] Opens the native folder picker so the person can choose
  // where attachments (photos, PDFs) are saved locally — see
  // main.js's select-attachments-folder handler.
  selectAttachmentsFolder: () => ipcRenderer.invoke("select-attachments-folder"),
  // [FEATURE] Pushes a read-only snapshot to the mobile relay — see
  // mobile-sync.js. Also happens automatically on app exit; this is
  // for the "Sync Now" button so it doesn't require closing the app
  // to get mobile caught up.
  syncMobileSnapshot: () => ipcRenderer.invoke("sync-mobile-snapshot"),
  // [BUG FIX] Opens the native folder picker for Settings' Mobile Sync
  // card — see main.js's select-drive-sync-folder handler. There was
  // previously no way to set this at all; mobile-sync.js just guessed
  // a path that only existed on one specific machine.
  selectDriveSyncFolder: () => ipcRenderer.invoke("select-drive-sync-folder"),
  // [FEATURE] One-time pull of an existing Drive-synced snapshot into
  // this machine's local database — see main.js's
  // import-drive-sync-snapshot handler / mobile-sync.js's
  // importFromSyncFolder().
  importDriveSyncSnapshot: () => ipcRenderer.invoke("import-drive-sync-snapshot"),
  // [FEATURE] Saves whatever is in #report-print-container straight to
  // a PDF file, no print dialog — see main.js's save-report-pdf handler.
  saveReportPdf: (filename) => ipcRenderer.invoke("save-report-pdf", { filename }),
});
