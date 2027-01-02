// Rules for where the app runs, installing and updating, and for the name of a
// signed-in user. Nothing here touches the page, so tests.html can test it on its own.

// Signing in works only here for now, see start.js.
const isLocalAddress = (hostname) => hostname === "localhost" || hostname === "127.0.0.1";

const CHECK_EVERY = 60 * 60 * 1000; // one hour

// iPads say that they are a Mac, so they are left out.
const isIphoneBrowser = (userAgent, isInstalled) => /iPhone|iPod/.test(userAgent) && !isInstalled;

// The version in the address of the scripts, such as app.js?v=25. null if there
// is none, for example on the login page of a public Wi-Fi.
function versionIn(html) {
  const found = html.match(/\bsrc="app\.js\?v=(\d+)"/);
  return found ? Number(found[1]) : null;
}

// checkedAt is 0 before the first check. A clock that was set back does not
// stop the checks.
const isCheckDue = (checkedAt, now) => now - checkedAt >= CHECK_EVERY || now < checkedAt;

// tried is the version that "Update" loaded last. If the app is still older, the
// browser kept an old page, and asking again would only go round in circles.
const shouldOffer = (latest, current, tried) => latest > current && latest !== tried;

// ---------- The name of a signed-in user ----------

const LOGIN_KEY = "shift-tracker-login"; // written by supabase-js
const MOST_LETTERS = 40;
const MOST_CHARACTERS = 2000; // the same as in the database, see the profiles table

const NAME_TEXT = { empty: "Enter a name.", long: "Use at most 40 characters." };

// Characters that nobody sees: spaces, joiners, direction marks and fillers.
const canSee = (text) => /[^\p{Z}\p{Cc}\p{Cf}\p{Cs}\p{Default_Ignorable_Code_Point}\u2800]/u.test(text);

// Splits a text the way people see it: a family emoji is one letter.
const lettersOf = (text) => (Intl.Segmenter
  ? [...new Intl.Segmenter().segment(text)].map(({ segment }) => segment)
  : [...text]);

// Without line breaks and broken halves of characters, which a database refuses.
const cleanName = (text) => text.replace(/[\p{Cc}\p{Cs}]+/gu, " ").trim();

// What is wrong with a cleaned name, or "".
function nameProblem(name) {
  if (!canSee(name)) return NAME_TEXT.empty;
  return [...name].length > MOST_CHARACTERS || lettersOf(name).length > MOST_LETTERS ? NAME_TEXT.long : "";
}

// The letter for the avatar.
const firstLetter = (name) => lettersOf(lettersOf(name).find(canSee)?.toLocaleUpperCase() ?? "")[0] ?? "";
