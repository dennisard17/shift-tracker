// The screens for signing in, the line on home and the row in Settings. Uses the
// rules in sign-in.js. start.js loads this file only on localhost and only if
// config.local.js is filled in.

const LIVE_ADDRESS = "https://dennisard17.github.io/shift-tracker/";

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
  byId("account-row").hidden = false;
  byId("account-title").textContent = email ? `Signed in as ${email}` : "Use on your laptop";
  byId("account-hint").textContent = email ? syncText() : "Saved only on this device for now";
  byId("saved-where").textContent = email && isAllOnline()
    ? "Your data is saved on this device and online."
    : "Your data is saved only on this device.";
  byId("account-button").textContent = email ? "Sign out" : "Sign in";
}

function openSignIn() {
  byId("email-form").reset();
  showMessage("email", "");
  openScreen("email-screen");
  getAuth().catch(() => {}); // a head start, sending tries again if this fails
}

byId("sign-in-link").addEventListener("click", openSignIn);
byId("account-button").addEventListener("click", async ({ currentTarget: button }) => {
  if (signIn.email() === null) {
    openSignIn();
    return;
  }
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
  button.focus();
});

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
  input.readOnly = false;
  byId("code-again").disabled = false;
  if (canSave && signIn.userId() !== null && isOfAnotherUser(syncStore.read(), signIn.userId())) {
    signIn.signOut();
    showAccount();
    if (topScreen() !== "code-screen") return;
    leaveTo(openScreens.length - 2);
    showMessage("email", SIGN_IN_TEXT.otherAccount);
    byId("email-input").focus();
    return;
  }
  requestSync();
  showAccount();
  if (topScreen() !== "code-screen" || codeEmail !== email) return;
  if (result && !result.error) {
    byId("live-address").textContent = LIVE_ADDRESS;
    byId("copy-status").textContent = "";
    replaceForms("signed-in-screen");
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

// Signing in or out in another tab.
window.addEventListener("storage", ({ key }) => {
  if (key === LOGIN_KEY) showAccount();
});

showAccount();
if (signIn.email() !== null) {
  signIn.stopWaiting();
  requestSync(); // in the background, home never waits
} else {
  // The phone may have closed the app while the user was reading the email.
  const email = signIn.waitingFor();
  if (email !== null && openScreens.length === 1) {
    byId("email-input").value = email;
    openScreen("email-screen");
    openCodeScreen(email);
  }
}
