// Moving between screens. Only the top screen is shown. Each open screen has
// one step in the browser history, so the phone's back button goes back one
// screen.

const byId = (id) => document.getElementById(id);

// Open screens, from bottom to top. below is what to restore on the way back.
const openScreens = [{ id: "home-screen" }];

// Extra rules for some screens, by id:
// isForm: true if saving leaves this screen
// isChanged(): true if the user would lose something
// isLocked(): true while the user cannot leave
// onClose(): clean up
const screenRules = {};

const topScreen = () => openScreens.at(-1).id;

function showTopScreen() {
  const top = topScreen();
  arrangeParts();
  for (const screen of document.querySelectorAll(".screen")) screen.hidden = screen.id !== top;
  byId("tabs").hidden = !isTab(top);
  byId("add-area").hidden = top === "earnings-screen";
  // The menu of a wide screen stays when another screen is open on a tab.
  const isInSettings = openScreens.some(({ id }) => id === "settings-screen");
  const tab = openScreens.findLast(({ id }) => isTab(id)).id;
  for (const button of [...tabButtons, byId("menu-settings")]) {
    if (isInSettings ? !button.dataset.tab : button.dataset.tab === tab) button.setAttribute("aria-current", "page");
    else button.removeAttribute("aria-current");
  }
}

// ---------- Tabs ----------

// Home is at the bottom. Another tab is one step above it and takes the place of
// the tab that was there, so back always goes to Home.
const tabButtons = [...document.querySelectorAll("[data-tab]")];
const isTab = (id) => tabButtons.some(({ dataset }) => dataset.tab === id);
const tabScroll = {}; // the position of each tab

function openTab(id) {
  const old = topScreen();
  if (id === old) {
    window.scrollTo(0, 0);
    return;
  }
  if (id === "home-screen") {
    leaveTo(0);
    return;
  }
  tabScroll[old] = window.scrollY;
  if (openScreens.length > 1) openScreens.pop();
  else history.pushState({ depth: 1 }, "");
  openScreens.push({ id, below: { scroll: tabScroll["home-screen"] } });
  clearNotes();
  showTopScreen();
  window.scrollTo(0, tabScroll[id] ?? 0);
}

for (const button of tabButtons) button.addEventListener("click", () => openFromMenu(button.dataset.tab));

// ---------- Opening and closing ----------

// The first title that is not in a hidden part of the screen.
const focusTitle = () => [...byId(topScreen()).querySelectorAll("h1, h2")]
  .find((title) => !title.closest("[hidden]")).focus({ preventScroll: true });

// Small messages such as "Shift saved." are about the last visit.
function clearNotes() {
  for (const note of document.querySelectorAll(".saved-note")) note.textContent = "";
}

function openScreen(id) {
  const below = { scroll: window.scrollY, focus: document.activeElement };
  openScreens.push({ id, below });
  history.pushState({ depth: openScreens.length - 1 }, "");
  clearNotes();
  showTopScreen();
  window.scrollTo(0, 0);
  focusTitle();
}

// Opens a screen in place of the top one, so back skips the old one.
function replaceScreen(id) {
  const { id: old, below } = openScreens.pop();
  openScreens.push({ id, below });
  closeScreen(old);
  showTopScreen();
  window.scrollTo(0, 0);
  focusTitle();
}

function closeScreen(id) {
  screenRules[id]?.onClose?.();
}

// Closes all screens above this depth. The home screen has depth 0.
function closeTo(depth) {
  let below;
  if (isTab(topScreen())) tabScroll[topScreen()] = window.scrollY;
  while (openScreens.length - 1 > depth) {
    const closed = openScreens.pop();
    below = closed.below;
    closeScreen(closed.id);
  }
  if (!below) return;
  showTopScreen();
  window.scrollTo(0, below.scroll);
  if (!below.focus) { // from another tab to Home
    clearNotes();
    if (byId("menu").contains(document.activeElement)) tabButtons[0].focus();
    return;
  }
  if (below.focus.isConnected && below.focus !== document.body) below.focus.focus({ preventScroll: true });
  else focusTitle();
}

// Goes back without asking, for example after saving.
function leaveTo(depth) {
  const steps = openScreens.length - 1 - depth;
  if (steps <= 0) return;
  closeTo(depth);
  history.go(-steps); // the popstate event finds nothing left to do
}

// After saving: back to the screen where the user opened the form.
function leaveForms() {
  leaveTo(openScreens.findLastIndex(({ id }) => !screenRules[id]?.isForm));
}

// After typing a shift from the paste screen: back there if it has a message, so
// the user can go on with it. Otherwise like leaveForms.
function leaveShiftForm() {
  const paste = openScreens.findIndex(({ id }) => id === "paste-screen");
  if (paste !== -1 && byId("paste-form").elements.message.value.trim()) leaveTo(paste);
  else leaveForms();
}

// After saving: opens a screen in place of the forms, so back skips them all.
function replaceForms(id) {
  const first = openScreens.findLastIndex(({ id }) => !screenRules[id]?.isForm) + 1;
  const steps = openScreens.length - 1 - first;
  while (openScreens.length - 1 > first) closeScreen(openScreens.pop().id);
  replaceScreen(id);
  if (steps > 0) history.go(-steps); // the popstate event finds nothing left to do
}

const isLocked = () => Boolean(screenRules[topScreen()]?.isLocked?.());
const wouldLose = (depth) =>
  openScreens.slice(depth + 1).some(({ id }) => screenRules[id]?.isChanged?.());

// Asks first if the user would lose something.
async function mayLeave(depth) {
  return !wouldLose(depth) || ask({
    title: "Leave without saving?",
    text: "Your changes are not saved yet.",
    yes: "Leave",
    no: "Stay",
  });
}

async function goBack(depth = openScreens.length - 2) {
  if (!isLocked() && await mayLeave(depth)) leaveTo(depth);
}

window.addEventListener("popstate", (event) => {
  const depth = event.state?.depth ?? 0;
  const here = openScreens.length - 1;
  if (depth === here) return;
  const isForward = depth > here; // a closed form cannot be opened again
  if (isForward || cancelQuestion || isLocked() || wouldLose(depth)) {
    history.go(here - depth); // stay here
    if (cancelQuestion) cancelQuestion();
    else if (!isForward) goBack(depth);
    return;
  }
  closeTo(depth);
});

// After a reload only the home screen is open.
history.replaceState({ depth: 0 }, "");

for (const button of document.querySelectorAll("[data-back]")) {
  button.addEventListener("click", () => goBack());
}

// ---------- Questions ----------

let cancelQuestion = null; // answers "no" to the open question

// Shows a question and waits for the answer: true for yes, false for no.
// Without a "no" text it is a simple message with one button.
// The yes button is the main one, unless main is "no".
// With showRateChoice it also shows which shifts should get a new rate.
function ask({ title, text, yes, no, main = "yes", showRateChoice = false }) {
  const dialog = byId("ask-dialog");
  byId("ask-title").textContent = title;
  byId("ask-text").textContent = text;
  byId("ask-yes").textContent = yes;
  byId("ask-no").textContent = no ?? "";
  byId("ask-no").hidden = !no;
  byId("rate-choice").hidden = !showRateChoice;
  byId("rate-later").checked = true;
  const [quietButton, mainButton] = main === "no" ? [byId("ask-yes"), byId("ask-no")] : [byId("ask-no"), byId("ask-yes")];
  quietButton.classList.remove("primary");
  mainButton.classList.add("primary");
  quietButton.after(mainButton);
  dialog.showModal();
  if (main === "no") mainButton.focus(); // never the button that loses something
  return new Promise((resolve) => {
    // Answer right away on the click. The dialog's own "close" event can come
    // late and mix up the answers of two questions.
    let isAnswered = false;
    const answer = (value) => {
      if (isAnswered) return;
      isAnswered = true;
      cancelQuestion = null;
      dialog.close();
      resolve(value);
    };
    cancelQuestion = () => answer(false);
    byId("ask-yes").onclick = () => answer(true);
    byId("ask-no").onclick = () => answer(false);
    dialog.oncancel = (event) => { // Esc key or phone back button
      event.preventDefault();
      answer(false);
    };
    dialog.onclose = () => {
      if (!dialog.open) answer(false);
    };
  });
}
