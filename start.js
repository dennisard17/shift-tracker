// Runs last, when all other files are loaded.

// If the app is open in two tabs, reload this one when the other tab saves.
// Reloading also closes open forms, so an old form cannot undo the change.
window.addEventListener("storage", (event) => {
  if (event.key === STORAGE_KEY || event.key === null) location.reload();
});

// A new week may have started, or a shift may have started or ended.
document.addEventListener("visibilitychange", refreshIfOutdated);
window.addEventListener("focus", refreshIfOutdated);
setInterval(refreshIfOutdated, 60 * 1000);

loadData();
render();
