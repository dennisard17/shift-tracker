// The screens for deleting an account, and clearing a device whose account was
// deleted somewhere else. start.js loads this only where signing in works.

const deleteApi = async () => createDeleteApi(await getClient());

// ---------- Clearing this device ----------

// Removes only what belongs to this account. A newer login or newer data stays.
// Returns true if there was something to remove.
function clearAccount(userId) {
  const hasData = canSave && ownerOf(syncStore.read()) === userId; // never data that cannot be read
  const hasLogin = signIn.userId() === userId;
  if (hasData) removeFromDevice();
  if (hasLogin) signIn.signOut();
  showAccount();
  return hasData || hasLogin;
}

let clearTimer = null;

// Asks whether the account of the data here was deleted. If so, it is cleared at the
// next quiet moment. Never throws.
async function isAccountGone() {
  if (!canSave) return false;
  const saved = syncStore.read();
  if (ownerOf(saved) === null) return false;
  let api;
  try {
    api = await deleteApi();
  } catch {
    return false;
  }
  const owner = await findDeletedOwner(saved, api);
  if (owner === null) return false;
  clearWhenQuiet(owner);
  return true;
}

// Home and Calendar can show the message. Never while a form is open.
function clearWhenQuiet(userId) {
  clearTimer ??= setInterval(() => {
    const canTell = ["home-screen", "shifts-screen"].includes(topScreen());
    if (document.hidden || !canTell || isBusy() || document.documentElement.classList.contains("opening")) return;
    clearInterval(clearTimer);
    clearTimer = null;
    if (clearAccount(userId)) tellCleared();
  }, 250);
}

function tellCleared() {
  clearTimeout(noteTimer); // this one stays until the user goes to another screen
  byId("tab-note").textContent = "This account was deleted. Its shifts are removed from this device.";
}

// For signing in with another account on a device that still has old data. Returns
// true if the old account was deleted, and then its data is gone.
async function clearIfDeleted() {
  const saved = syncStore.read();
  const owner = await findDeletedOwner(saved, await deleteApi().catch(() => null));
  if (owner === null) return false;
  clearAccount(owner);
  return true;
}

// ---------- Delete your account? ----------

let deleting = null; // the account this screen is about, also for a second try
let isDeleting = false;

screenRules["delete-screen"] = { isForm: true, isLocked: () => isDeleting, onClose: () => { deleting = null; } };

byId("delete-account").addEventListener("click", () => {
  deleting = signIn.userId();
  if (deleting === null) { // the login ended just now
    showAccount();
    return;
  }
  byId("delete-form").reset();
  byId("delete-error").textContent = "";
  showDeleteButton();
  openScreen("delete-screen");
});

function showDeleteButton() {
  byId("delete-yes").disabled = isDeleting || !isDeleteWord(byId("delete-word").value);
  byId("delete-no").disabled = isDeleting;
  byId("delete-word").readOnly = isDeleting;
  byId("delete-status").textContent = isDeleting ? "Deleting" : "";
}

byId("delete-word").addEventListener("input", showDeleteButton);

byId("delete-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  if (isDeleting || !isDeleteWord(byId("delete-word").value)) return;
  const userId = deleting;
  isDeleting = true;
  byId("delete-error").textContent = "";
  showDeleteButton();
  let isGone = false;
  try {
    const client = await getClient();
    isGone = await deleteAccount({ userId, getLogin: () => readLogin(client), api: createDeleteApi(client) });
  } catch { /* the library could not be loaded */ }
  isDeleting = false;
  showDeleteButton();
  if (!isGone) {
    byId("delete-error").textContent = "We could not finish. Check your internet and try again.";
    return;
  }
  clearAccount(userId);
  replaceScreen("deleted-screen");
});

byId("delete-done").addEventListener("click", () => leaveTo(0));
