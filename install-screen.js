// The install card on home, the version in Settings and the "New version ready"
// bar. Uses the rules in install.js. There is no service worker.

// Not part of the saved shifts, so these have their own names.
const HIDE_CARD_KEY = "shift-tracker-install-hidden";
const CHECKED_KEY = "shift-tracker-checked-at"; // these two until the app is closed
const TRIED_KEY = "shift-tracker-tried-version";

// A browser may block storage. Then the app only forgets these small things.
function readNote(storage, key) {
  try {
    return window[storage].getItem(key);
  } catch {
    return null;
  }
}

function writeNote(storage, key, value) {
  try {
    window[storage].setItem(key, value);
  } catch { /* see above */ }
}

// ---------- Install card ----------

const isInstalled = () => navigator.standalone === true || matchMedia("(display-mode: standalone)").matches;

byId("install-card").hidden =
  !isIphoneBrowser(navigator.userAgent, isInstalled()) || readNote("localStorage", HIDE_CARD_KEY) !== null;

byId("install-hide").addEventListener("click", () => {
  writeNote("localStorage", HIDE_CARD_KEY, "yes");
  byId("install-card").hidden = true;
  focusTitle();
});

// ---------- Versions ----------

const appVersion = versionIn(document.querySelector('script[src^="app.js"]').outerHTML);
let latestVersion = appVersion;

byId("app-version").textContent = `Version ${appVersion}`;

// Reads the live page again. "no-store" skips the browser's cache, "reload" also
// puts the new page in it. Throws without internet.
async function fetchVersion(cache) {
  const page = location.href.split("#")[0];
  const response = await fetch(page, { cache, signal: AbortSignal.timeout(10000) });
  const version = response.ok ? versionIn(await response.text()) : null;
  if (version === null) throw new Error("No version found");
  return version;
}

// The bar is inside #tabs, so forms never show it.
function showUpdateBar() {
  const tried = Number(readNote("sessionStorage", TRIED_KEY));
  const isOffered = shouldOffer(latestVersion, appVersion, tried);
  byId("update-text").textContent = "New version ready";
  byId("update-bar").hidden = !isOffered;
  document.body.classList.toggle("has-update", isOffered);
}

// When the app comes back to the foreground. Says nothing if it fails.
async function checkInBackground() {
  if (document.visibilityState !== "visible") return;
  if (!isCheckDue(Number(readNote("sessionStorage", CHECKED_KEY)), Date.now())) return;
  writeNote("sessionStorage", CHECKED_KEY, String(Date.now()));
  try {
    latestVersion = await fetchVersion("no-store");
    showUpdateBar();
  } catch { /* no internet, the next check comes later */ }
}

// Only after a tap on "Update". The new page goes into the cache first, so
// reloading cannot bring the old one back. Returns false if that failed: without
// internet a reload would leave an empty screen.
async function loadUpdate() {
  try {
    const version = await fetchVersion("reload");
    writeNote("sessionStorage", TRIED_KEY, String(version));
    location.reload();
    return true;
  } catch {
    return false;
  }
}

document.addEventListener("visibilitychange", checkInBackground);

byId("update-now").addEventListener("click", async ({ currentTarget: button }) => {
  button.disabled = true;
  byId("update-text").textContent = "Updating";
  if (await loadUpdate()) return;
  button.disabled = false;
  byId("update-text").textContent = "Could not update. Check your internet.";
});

byId("check-updates").addEventListener("click", async ({ currentTarget: button }) => {
  const status = byId("update-status");
  button.disabled = true;
  if (latestVersion > appVersion) { // the button says "Update"
    status.textContent = "Updating";
    if (await loadUpdate()) return;
    status.textContent = "Could not update. Check your internet and try again.";
  } else {
    status.textContent = "Checking";
    try {
      latestVersion = await fetchVersion("no-store");
      const isNew = latestVersion > appVersion;
      status.textContent = isNew ? `Version ${latestVersion} is ready` : "You have the latest version";
      showUpdateBar();
      if (isNew && Number(readNote("sessionStorage", TRIED_KEY)) === latestVersion) {
        status.textContent += ", but it did not load. Close the app and open it again.";
      }
    } catch {
      status.textContent = "Could not check for updates. Check your internet and try again.";
    }
  }
  button.disabled = false;
  showUpdateButton();
});

function showUpdateButton() {
  byId("check-updates").textContent = latestVersion > appVersion ? "Update" : "Check for updates";
}

// Settings may open after a check in the background found something.
byId("open-settings").addEventListener("click", () => {
  showUpdateButton();
  if (latestVersion > appVersion) byId("update-status").textContent = `Version ${latestVersion} is ready`;
});
