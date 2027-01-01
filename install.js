// Rules for where the app runs, installing and updating. Nothing here touches the page, so
// tests.html can test it on its own.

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
