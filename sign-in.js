// Rules for signing in with a code by email. Nothing here touches the page or a
// real account on its own: the storage, the clock and Supabase come from outside,
// so tests.html can test it with fake ones.
//
// Never log or show an email, a code, a session or the text of an error.

const LOGIN_KEY = "shift-tracker-login"; // written by supabase-js
const WAITING_KEY = "shift-tracker-sign-in"; // the code screen is open: { email, sentAt }
const SEND_EVERY = 60 * 1000;
const CODE_LASTS = 60 * 60 * 1000;
const CODE_LENGTH = 6;

const SIGN_IN_TEXT = {
  badEmail: "Enter a valid email address.",
  noInternet: "No internet. Check your connection and try again.",
  tooMany: "Too many tries. Wait a few minutes and try again.",
  notSent: "We could not send the email. Try again later.",
  wrongCode: "That code did not work. Use the newest email, or send a new code.",
  other: "Something went wrong. Try again.",
  otherAccount: "This device still has shifts from another account. Sign in with that account first.",
};

// What config.local.js says, or null if it cannot be used. A secret key must
// never be in a browser, so only a publishable key is accepted.
function readConfig(config) {
  try {
    const { protocol, hostname, origin } = new URL(config.url.trim());
    const key = config.key.trim();
    const isSafe = protocol === "https:" || (protocol === "http:" && isLocalAddress(hostname));
    return isSafe && key.startsWith("sb_publishable_") ? { url: origin, key } : null;
  } catch {
    return null;
  }
}

const cleanEmail = (text) => text.trim().toLowerCase();
const isEmail = (text) => text.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(text);
const readCode = (text) => text.replace(/\D/g, "").slice(0, CODE_LENGTH);

// A clock that was set back does not make the user wait longer.
function secondsToWait(sentAt, now) {
  const age = now - sentAt;
  return age >= 0 && age < SEND_EVERY ? Math.ceil((SEND_EVERY - age) / 1000) : 0;
}

// step is "send" or "check". Supabase gives errors a status and often a code. No
// answer at all has status 0 or none.
function errorText(error, step) {
  const { status, code } = error;
  if (status === 429) return SIGN_IN_TEXT.tooMany;
  if (error.name === "AuthRetryableFetchError" && !status) return SIGN_IN_TEXT.noInternet;
  if (step === "send") {
    if (code === "email_address_invalid" || code === "validation_failed") return SIGN_IN_TEXT.badEmail;
    if (status >= 500 || code === "email_address_not_authorized") return SIGN_IN_TEXT.notSent;
  } else if (status === 403 || code === "otp_expired" || code === "validation_failed") {
    return SIGN_IN_TEXT.wrongCode;
  }
  return SIGN_IN_TEXT.other;
}

// Used for every request to Supabase. supabase-js signs the user out when renewing
// the login fails, except when there is no answer. So trouble at Supabase, or the
// login page of a public Wi-Fi, has to look like no answer.
function carefulFetch(realFetch) {
  return async (address, options) => {
    const response = await realFetch(address, { ...options, signal: AbortSignal.timeout(15000) });
    const isRenewing = String(address).includes("grant_type=refresh_token");
    const isAnswer = response.headers.get("content-type")?.includes("json");
    if (isRenewing && (response.status >= 500 || response.status === 429 || !isAnswer)) {
      throw new TypeError("No usable answer");
    }
    return response;
  };
}

// getAuth() gives the auth part of supabase-js, and loads it first if needed.
function createSignIn({ getAuth, storage, now = Date.now }) {
  const sentTimes = new Map(); // email: when the last code was sent
  let isBusy = false;

  const readSaved = (key) => {
    try {
      return JSON.parse(storage.getItem(key));
    } catch {
      return null;
    }
  };
  const remove = (key) => {
    try {
      storage.removeItem(key);
    } catch { /* blocked storage has nothing to remove */ }
  };
  const wait = (email) => {
    try {
      storage.setItem(WAITING_KEY, JSON.stringify({ email, sentAt: sentTimes.get(email) }));
    } catch { /* then a restart does not reopen the code screen */ }
  };
  // Never two requests at the same time. Returns null if one is still running.
  const once = async (step, request) => {
    if (isBusy) return null;
    isBusy = true;
    try {
      const { error } = await request(await getAuth());
      return error ? { error: errorText(error, step) } : {};
    } catch {
      return { error: SIGN_IN_TEXT.other };
    } finally {
      isBusy = false;
    }
  };

  return {
    // Reads only what is saved, so it needs no library and no internet.
    email: () => readSaved(LOGIN_KEY)?.user?.email ?? null,
    userId: () => readSaved(LOGIN_KEY)?.user?.id ?? null,

    // The email of an open code screen, for at most 1 hour. Otherwise null.
    waitingFor() {
      const saved = readSaved(WAITING_KEY);
      const age = now() - saved?.sentAt;
      if (typeof saved?.email !== "string" || !(age >= 0 && age < CODE_LASTS)) {
        remove(WAITING_KEY);
        return null;
      }
      sentTimes.set(saved.email, saved.sentAt);
      return saved.email;
    },
    stopWaiting: () => remove(WAITING_KEY),
    secondsLeft: (email) => secondsToWait(sentTimes.get(email) ?? 0, now()),

    // Returns { email } if the code screen can open, { error } with a text to show,
    // or null if a request is still running. Within 60 seconds the last code is
    // still good, so nothing is sent.
    async send(text) {
      const email = cleanEmail(text);
      if (!isEmail(email)) return { error: SIGN_IN_TEXT.badEmail };
      if (this.secondsLeft(email) === 0) {
        const result = await once("send", (auth) => auth.signInWithOtp({ email }));
        if (!result || result.error) return result;
        sentTimes.set(email, now());
      }
      wait(email);
      return { email };
    },

    // Returns {} if the user is signed in now, { error }, or null as above.
    async check(email, code) {
      const result = await once("check", (auth) => auth.verifyOtp({ email, token: code, type: "email" }));
      if (result && !result.error) remove(WAITING_KEY);
      return result;
    },

    // Only on this device, and it works without internet. Supabase hears about it
    // if it can. Touches nothing but the login. The shifts are for sync-screen.js.
    async signOut() {
      const token = readSaved(LOGIN_KEY)?.access_token;
      remove(LOGIN_KEY);
      try {
        await (await getAuth()).admin.signOut(token, "local");
      } catch { /* the user is signed out here anyway */ }
    },
  };
}
