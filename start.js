// Runs last, when all other files are loaded.

// If the app is open in two tabs, reload this one when the other tab saves.
// Reloading also closes open forms, so an old form cannot undo the change. When
// syncing, a form can stay open, see sync-screen.js.
window.addEventListener("storage", (event) => {
  if (event.key === STORAGE_KEY || event.key === null) saveHooks.elsewhere();
});

// A new week may have started, or a shift may have started or ended.
document.addEventListener("visibilitychange", refreshIfOutdated);
window.addEventListener("focus", refreshIfOutdated);
setInterval(refreshIfOutdated, 60 * 1000);

loadData();
arrangeParts();
render();

// ---------- Signing in ----------

function loadFile(address) {
  return new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = address;
    script.onload = resolve;
    script.onerror = () => {
      script.remove();
      reject(new Error("File not loaded"));
    };
    document.head.append(script);
  });
}

// Only on this computer for now. The live site asks for none of these files.
// Without a filled-in config.local.js there is no sign-in.
async function startSignIn() {
  if (!isLocalAddress(location.hostname)) return;
  try {
    await loadFile(`config.local.js?t=${Date.now()}`); // never an old copy
    await loadFile(`sign-in.js?v=${appVersion}`);
    if (!readConfig(SUPABASE_CONFIG)) return;
    await loadFile(`sync.js?v=${appVersion}`);
    await loadFile(`sync-screen.js?v=${appVersion}`);
    await loadFile(`deleting.js?v=${appVersion}`);
    await loadFile(`deleting-screen.js?v=${appVersion}`);
    await loadFile(`sign-in-screen.js?v=${appVersion}`);
  } catch { /* the app works without it */
  } finally {
    canSignIn = typeof signIn !== "undefined";
    renderGreeting();
  }
}
startSignIn();
