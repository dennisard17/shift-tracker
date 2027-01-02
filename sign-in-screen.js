// The screens for signing in, the line on home and the row in Settings. Uses the
// rules in sign-in.js. start.js loads this file only on localhost and only if
// config.local.js is filled in.

const LIVE_ADDRESS = "https://dennisard17.github.io/shift-tracker/";
const CONTACT_EMAIL = "dennis.ardiansya@gmail.com"; // on the Privacy screen, public

// ---------- supabase-js ----------

// Loads the library the first time it is needed. After a failure the next call
// tries again.
let loadingClient = null;
function getClient() {
  loadingClient ??= loadClient().catch((error) => {
    loadingClient = null;
    throw error;
  });
  return loadingClient;
}
const getAuth = async () => (await getClient()).auth;

async function loadClient() {
  await loadFile(`lib/supabase.js?v=${appVersion}`);
  const { url, key } = readConfig(SUPABASE_CONFIG);
  const client = supabase.createClient(url, key, {
    auth: { storageKey: LOGIN_KEY, detectSessionInUrl: false },
    global: { fetch: carefulFetch((...request) => fetch(...request)) },
  });
  client.auth.onAuthStateChange(showAccount); // for example when the account was removed
  return client;
}

const signIn = createSignIn({
  getAuth,
  storage: { // a browser may block storage, then each of these throws
    getItem: (key) => localStorage.getItem(key),
    setItem: (key, value) => localStorage.setItem(key, value),
    removeItem: (key) => localStorage.removeItem(key),
  },
});

// ---------- Home and Settings ----------

function showAccount() {
  const email = signIn.email();
  byId("sign-in-line").hidden = email !== null; // style.css also hides it below the install card
  byId("account-row").hidden = email !== null;
  byId("profile-card").hidden = email === null;
  byId("sign-out").hidden = email === null;
  byId("delete-account").hidden = email === null;
  if (email) showProfile(email);
  byId("saved-where").textContent = email && isAllOnline()
    ? "Your data is saved on this device and online."
    : "Your data is saved only on this device.";
  renderGreeting();
}

function showProfile(email) {
  const name = data.profile?.name;
  byId("profile-avatar").hidden = !name;
  byId("profile-avatar").textContent = name ? firstLetter(name) : "";
  byId("profile-name").hidden = !name;
  byId("profile-name").textContent = name ?? "";
  byId("profile-email").textContent = email;
  byId("profile-sync").textContent = syncText();
  const button = byId("edit-name");
  button.hidden = !name && data.sync?.hasNames === false; // there is no place to save it online
  button.textContent = name ? "Edit" : "Add your name";
  if (name) button.setAttribute("aria-label", "Edit your name");
  else button.removeAttribute("aria-label");
}

function openSignIn() {
  byId("email-form").reset();
  showMessage("email", "");
  openScreen("email-screen");
  getAuth().catch(() => {}); // a head start, sending tries again if this fails
}

byId("sign-in-link").addEventListener("click", openSignIn);
byId("account-button").addEventListener("click", openSignIn);
byId("sign-out").addEventListener("click", async ({ currentTarget: button }) => {
  let isOnline = true;
  if (canSave) { // data that cannot be read stays where it is
    button.disabled = true;
    const isSure = await askToSignOut();
    button.disabled = false;
    if (!isSure) {
      button.focus();
      return;
    }
    isOnline = isAllOnline();
    removeFromDevice();
  }
  signIn.signOut();
  showAccount();
  byId("settings-note").textContent = isOnline && canSave ? "Signed out. Your shifts are still online." : "Signed out.";
  byId("account-button").focus();
});

// ---------- Privacy ----------

byId("open-privacy").hidden = false;
byId("contact-email").textContent = CONTACT_EMAIL;
byId("contact-email").href = `mailto:${CONTACT_EMAIL}`;
for (const id of ["open-privacy", "read-privacy"]) {
  byId(id).addEventListener("click", () => openScreen("privacy-screen"));
}

// ---------- Name ----------

let afterName = leaveForms; // what comes after saving the name

// isAsked: the app asks for it, so the screen has no "Back". next: see afterName.
function openNameScreen({ isAsked = false, next = leaveForms, show = openScreen } = {}) {
  const isNew = !data.profile;
  afterName = next;
  byId("name-title").textContent = isNew ? "What should we call you?" : "Change your name";
  byId("name-save").textContent = isNew ? "Continue" : "Save";
  byId("name-back").hidden = isAsked;
  byId("name-input").value = data.profile?.name ?? "";
  nameAtStart = byId("name-input").value;
  showNameError("");
  show("name-screen");
  byId("name-input").focus();
}

let nameAtStart = "";
screenRules["name-screen"] = { isForm: true, isChanged: () => byId("name-input").value.trim() !== nameAtStart };

function showNameError(error) {
  byId("name-error").textContent = error;
  if (error) byId("name-input").setAttribute("aria-invalid", "true");
  else byId("name-input").removeAttribute("aria-invalid");
}

byId("edit-name").addEventListener("click", () => openNameScreen());
byId("name-input").addEventListener("input", () => showNameError(""));

byId("name-form").addEventListener("submit", (event) => {
  event.preventDefault();
  const name = cleanName(byId("name-input").value);
  let error = nameProblem(name);
  if (!error && name !== data.profile?.name && !saveData({ ...data, profile: { name } })) error = "Could not save. Try again.";
  if (error) {
    showNameError(error);
    byId("name-input").focus();
    return;
  }
  showAccount();
  afterName();
});

// When the app opens: asks for the name if the account has none. Waits for a quiet
// moment on Home, so never over a form.
async function askNameAtStart() {
  if (!await needsName()) return;
  const timer = setInterval(() => {
    const isSettled = signIn.userId() === null || data.profile || syncStore.read()?.profile;
    if (isSettled) clearInterval(timer);
    if (isSettled || document.hidden || topScreen() !== "home-screen" || isBusy()) return;
    if (document.documentElement.classList.contains("opening")) return;
    clearInterval(timer);
    openNameScreen({ isAsked: true });
  }, 250);
}

// ---------- Email ----------

// name is "email" or "code". The status is for things that take a moment.
function showMessage(name, error, status = "") {
  byId(`${name}-error`).textContent = error;
  byId(`${name}-status`).textContent = status;
  if (error) byId(`${name}-input`).setAttribute("aria-invalid", "true");
  else byId(`${name}-input`).removeAttribute("aria-invalid");
}

// Going back from here ends signing in, so a restart does not open it again.
screenRules["email-screen"] = { isForm: true, onClose: signIn.stopWaiting };
screenRules["code-screen"] = { isForm: true, onClose: () => clearInterval(countdown) };

byId("email-input").addEventListener("input", () => showMessage("email", ""));

byId("email-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const button = byId("send-code");
  if (button.disabled) return;
  button.disabled = true;
  showMessage("email", "", "Sending");
  const result = await signIn.send(byId("email-input").value);
  button.disabled = false;
  if (topScreen() !== "email-screen") { // the user went back in the meantime
    signIn.stopWaiting();
    return;
  }
  showMessage("email", result?.error ?? "");
  if (result?.email) openCodeScreen(result.email);
  else byId("email-input").focus();
});

// ---------- Code ----------

const NAME_WITHIN = 5000; // how long to wait for the name after the code
let codeEmail = null; // who the open code screen is for
let countdown;

function openCodeScreen(email) {
  codeEmail = email;
  byId("code-sent-to").textContent = `We sent it to ${email}.`;
  showMessage("code", "");
  setCode("");
  openScreen("code-screen");
  startCountdown();
  byId("code-input").focus();
}

function startCountdown() {
  clearInterval(countdown);
  countdown = setInterval(showCountdown, 1000);
  showCountdown();
}

// Reads the clock each time, because a phone stops timers in the background.
function showCountdown() {
  const seconds = signIn.secondsLeft(codeEmail);
  byId("code-wait").textContent = seconds > 0
    ? `No email yet? Check your spam folder, or send a new code in ${seconds} ${seconds === 1 ? "second" : "seconds"}.`
    : "No email yet? Check your spam folder, or send a new code.";
  byId("code-again").hidden = seconds > 0;
  if (seconds === 0) clearInterval(countdown);
}

// One real field, drawn as 6 boxes. So typing, pasting and filling in the code
// from an email work as in any other field.
function setCode(code) {
  byId("code-input").value = code;
  [...byId("code-boxes").children].forEach((box, i) => {
    box.textContent = code[i] ?? "";
    box.classList.toggle("next", i === Math.min(code.length, CODE_LENGTH - 1));
  });
}

byId("code-boxes").append(...Array.from({ length: CODE_LENGTH }, () => element("span")));

byId("code-input").addEventListener("input", ({ target }) => {
  const code = readCode(target.value);
  setCode(code);
  showMessage("code", ""); // the message of the last code stays until here
  if (code.length === CODE_LENGTH) checkCode(code);
});

// A whole code takes the place of digits that were there already.
byId("code-input").addEventListener("paste", (event) => {
  const code = readCode(event.clipboardData.getData("text"));
  if (code.length < CODE_LENGTH || event.target.readOnly) return;
  event.preventDefault();
  event.target.value = code;
  event.target.dispatchEvent(new Event("input"));
});

async function checkCode(code) {
  const input = byId("code-input");
  const email = codeEmail;
  input.readOnly = true; // keeps the keyboard open
  byId("code-again").disabled = true;
  showMessage("code", "", "Checking");
  const result = await signIn.check(email, code);
  const isOthers = canSave && signIn.userId() !== null && isOfAnotherUser(syncStore.read(), signIn.userId());
  // That other account may be deleted. Then nobody can sign in with it first.
  const wasDeleted = isOthers && await clearIfDeleted();
  if (wasDeleted) tellWhenHome();
  if (isOthers && !wasDeleted) {
    input.readOnly = false;
    byId("code-again").disabled = false;
    signIn.signOut();
    showAccount();
    if (topScreen() !== "code-screen") return;
    leaveTo(openScreens.length - 2);
    showMessage("email", SIGN_IN_TEXT.otherAccount);
    byId("email-input").focus();
    return;
  }
  const isSignedInNow = Boolean(result) && !result.error;
  // Before the shifts, so a second device hears about the name first.
  const asksName = isSignedInNow && await Promise.race([
    needsName(), new Promise((resolve) => setTimeout(resolve, NAME_WITHIN, false)),
  ]);
  input.readOnly = false;
  byId("code-again").disabled = false;
  requestSync();
  showAccount();
  if (topScreen() !== "code-screen" || codeEmail !== email) return;
  if (isSignedInNow) {
    if (asksName) openNameScreen({ isAsked: true, next: showAllSet, show: replaceForms });
    else showAllSet();
    return;
  }
  setCode("");
  showMessage("code", result?.error ?? SIGN_IN_TEXT.other);
  input.focus();
}

byId("code-again").addEventListener("click", async ({ currentTarget: button }) => {
  const email = codeEmail;
  const input = byId("code-input");
  const old = byId("code-error").textContent;
  button.disabled = true;
  input.readOnly = true;
  byId("code-status").textContent = "Sending";
  const result = await signIn.send(email);
  button.disabled = false;
  input.readOnly = false;
  if (topScreen() !== "code-screen" || codeEmail !== email) {
    signIn.stopWaiting();
    return;
  }
  setCode("");
  // "That code did not work" stays until the user types again.
  showMessage("code", result?.error ?? (old === SIGN_IN_TEXT.wrongCode ? old : ""));
  startCountdown();
  input.focus();
});

byId("other-email").addEventListener("click", () => {
  signIn.stopWaiting();
  leaveTo(openScreens.length - 2);
  byId("email-form").reset();
  byId("email-input").focus();
});

// ---------- Done ----------

function showAllSet() {
  byId("live-address").textContent = LIVE_ADDRESS;
  byId("copy-status").textContent = "";
  replaceForms("signed-in-screen");
}

byId("copy-address").addEventListener("click", async () => {
  const status = byId("copy-status");
  try {
    await navigator.clipboard.writeText(LIVE_ADDRESS);
    status.textContent = "Copied";
  } catch {
    getSelection().selectAllChildren(byId("live-address"));
    status.textContent = "Could not copy. Copy the selected address yourself.";
  }
});

// ---------- Start ----------

// On the way through signing in there is no place for the message yet.
function tellWhenHome() {
  const timer = setInterval(() => {
    if (topScreen() !== "home-screen" || isBusy()) return;
    clearInterval(timer);
    tellCleared();
  }, 250);
}

// Signing in or out in another tab.
window.addEventListener("storage", ({ key }) => {
  if (key === LOGIN_KEY) showAccount();
});

showAccount();
if (signIn.email() !== null) {
  signIn.stopWaiting();
  requestSync(); // in the background, home never waits
  askNameAtStart();
} else {
  syncOrAsk();
  // The phone may have closed the app while the user was reading the email.
  const email = signIn.waitingFor();
  if (email !== null && openScreens.length === 1) {
    byId("email-input").value = email;
    openScreen("email-screen");
    openCodeScreen(email);
  }
}
