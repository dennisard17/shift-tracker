// Connects the rules in sync.js to the page: when to sync, showing new data, and
// signing out. start.js loads this only where signing in works.

const ASK_EVERY = 60 * 1000;
const QUIET_TIME = 1500; // after the last tap or scroll
const LEAVE_WITHIN = 10 * 1000; // how long signing out waits for the internet

// ---------- Saved data ----------

// Always reads the storage, because another tab may have saved.
const syncStore = {
  read: () => JSON.parse(localStorage.getItem(STORAGE_KEY)),
  update(change) {
    const old = localStorage.getItem(STORAGE_KEY);
    const next = change(JSON.parse(old));
    const text = JSON.stringify(next);
    if (text !== old) {
      localStorage.setItem(STORAGE_KEY, text);
      showWhenQuiet();
    }
    return next;
  },
};

// Every save of the app goes through here, also when the login has ended.
saveHooks.before = (old, changed) => {
  const saved = syncStore.read();
  if (!saved?.sync) {
    if (old.sync) throw new Error("Signed out in another tab");
    return changed;
  }
  // This page still shows the shifts of an account that was here before.
  if (old.sync && old.sync.userId !== saved.sync.userId) throw new Error("Another account");
  return recordChanges(saved, old, changed, Date.now() + saved.sync.offset);
};
saveHooks.after = () => requestSync();

// Another tab saved or signed out.
saveHooks.elsewhere = () => {
  if (localStorage.getItem(STORAGE_KEY) === null) location.reload();
  else showWhenQuiet();
};

// ---------- Showing new data ----------

let lastTouch = 0;
let showTimer = null;
for (const type of ["pointerdown", "pointermove", "keydown", "wheel", "touchmove", "scroll"]) {
  window.addEventListener(type, () => { lastTouch = Date.now(); }, { passive: true, capture: true });
}

const isBusy = () =>
  cancelQuestion !== null || Boolean(screenRules[topScreen()]?.isForm) || Date.now() - lastTouch < QUIET_TIME;

// The storage has newer data than the page. Waits until no form or question is
// open and the user is not scrolling. Saving meanwhile is safe, see recordChanges.
function showWhenQuiet() {
  showTimer ??= setInterval(() => {
    if (isBusy()) return;
    clearInterval(showTimer);
    showTimer = null;
    const saved = syncStore.read();
    if (saved === null) return;
    data = saved;
    renderInPlace();
    showAccount();
  }, 250);
}

// Keeps what the user looks at in the same place, and the focus too.
function renderInPlace() {
  const screen = byId(topScreen());
  // The list and the calendar use the same keys, and one of them is hidden.
  const visible = () => [...screen.querySelectorAll("[data-key]")].filter((node) => node.checkVisibility());
  const find = (key) => visible().find((node) => node.dataset.key === key);
  const focused = document.activeElement?.closest("[data-key]")?.dataset.key;
  const seen = visible()
    .map((node) => ({ key: node.dataset.key, top: node.getBoundingClientRect().top }))
    .filter(({ top }) => top >= 0 && top < innerHeight);
  render();
  const same = seen.find(({ key }) => find(key));
  if (same) window.scrollBy(0, find(same.key).getBoundingClientRect().top - same.top);
  if (focused && document.activeElement === document.body) find(focused)?.focus({ preventScroll: true });
}

// ---------- Syncing ----------

let running = null; // the promise of the sync that runs now
let next = null; // what to do after it: { isFull }
let refusedCount = 0;

// Starts a sync, or one more after the one that runs now. Never throws.
function requestSync({ isFull = false } = {}) {
  if (signIn.userId() === null || !canSave) return Promise.resolve();
  next = { isFull: isFull || Boolean(next?.isFull) };
  running ??= runSyncs().finally(() => {
    running = null;
    if (next) requestSync(next); // asked for at the very last moment
    showAccount();
  });
  showAccount();
  return running;
}

async function runSyncs() {
  while (next) {
    const options = next;
    next = null;
    try {
      const userId = signIn.userId();
      if (!prepareSync(userId) || await isAccountGone()) return;
      const api = createSyncApi(await getClient(), userId);
      const sync = () => syncOnce({ api, store: syncStore, userId, ...options });
      // Only one tab at a time.
      const { refused } = await (navigator.locks ? navigator.locks.request("shift-tracker-sync", sync) : sync());
      refusedCount = refused;
      removeOldCopies();
    } catch {
      next = null; // the marks are still there, the next try comes within a minute
    }
  }
}

// Before the first sync: keeps a copy, and only then adds the notes. Returns false
// if the data belongs to another account. Throws if the copy cannot be saved.
function prepareSync(userId) {
  const text = localStorage.getItem(STORAGE_KEY);
  const saved = text === null ? emptyData() : JSON.parse(text);
  if (isOfAnotherUser(saved, userId)) return false;
  if (saved.sync?.userId === userId) return true;
  if (hasContent(saved)) localStorage.setItem(COPY_KEY, text);
  localStorage.setItem(STORAGE_KEY, JSON.stringify(startSync(saved, userId, Date.now())));
  showWhenQuiet();
  return true;
}

// See canRemoveCopies. Only after a sync, so never without an account.
function removeOldCopies() {
  const saved = syncStore.read();
  if (!canRemoveCopies(saved, Date.now() + saved?.sync?.offset)) return;
  for (const key of Object.keys(localStorage)) {
    if (isOldCopy(key)) localStorage.removeItem(key);
  }
}

// How many things on this device are not proven online for this account.
function countUnsent() {
  const saved = syncStore.read();
  if (saved === null) return 0;
  return saved.sync?.userId === signIn.userId()
    ? countWaiting(saved)
    : saved.workplaces.length + saved.shifts.length + (saved.limit ? 1 : 0);
}

const isAllOnline = () => canSave && countUnsent() === 0 && Boolean(syncStore.read()?.sync?.isComplete);

function syncText() {
  if (isAllOnline()) return "Saved online";
  if (running) return "Saving online";
  if (refusedCount > 0 && refusedCount === countUnsent()) {
    return refusedCount === 1
      ? "1 change could not be saved online. It is still on this device."
      : `${refusedCount} changes could not be saved online. They are still on this device.`;
  }
  return "Saved on this device. Waiting for internet.";
}

// True if it is certain that the account has no name. Never throws.
async function needsName() {
  try {
    const userId = signIn.userId();
    if (!canSave || userId === null || !prepareSync(userId) || await isAccountGone()) return false;
    return await isNameless({ api: createSyncApi(await getClient(), userId), store: syncStore, userId });
  } catch {
    return false;
  }
}

// Without a login there is nothing to sync, but data of an account that was deleted
// on another device still has to go.
const syncOrAsk = () => (signIn.userId() === null ? isAccountGone() : requestSync());

// At most once a minute while the app is visible, and when it comes back.
const syncIfVisible = () => {
  if (!document.hidden) syncOrAsk();
};
setInterval(syncIfVisible, ASK_EVERY);
document.addEventListener("visibilitychange", syncIfVisible);
window.addEventListener("online", syncIfVisible);

// ---------- Signing out ----------

const syncForLeaving = (options) =>
  Promise.race([requestSync(options), new Promise((resolve) => setTimeout(resolve, LEAVE_WITHIN))]);

const askToSignOut = () => askToLeave({ countUnsent, send: syncForLeaving, ask });

// Also the old backups and the copy, so nothing stays on a shared device.
function removeFromDevice() {
  for (const key of Object.keys(localStorage)) {
    if (isShiftData(key)) localStorage.removeItem(key);
  }
  refusedCount = 0;
  data = emptyData();
  render();
}
