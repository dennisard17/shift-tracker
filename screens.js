// Moving between screens. Only the top screen is shown. Each open screen has
// one step in the browser history, so the phone's back button goes back one
// screen.

const byId = (id) => document.getElementById(id);

// Open screens, from bottom to top. below is what to restore on the way back.
const openScreens = [{ id: "home-screen" }];

// Extra rules for some screens, by id:
// isForm: true if saving leaves this screen
// isChanged(): true if the user would lose something
// onClose(): clean up
const screenRules = {};

const topScreen = () => openScreens.at(-1).id;
const isSheet = (id) => byId(id).tagName === "DIALOG"; // shown over another screen

function showTopScreen() {
  const visible = openScreens.findLast(({ id }) => !isSheet(id)).id;
  for (const screen of document.querySelectorAll(".screen")) screen.hidden = screen.id !== visible;
  if (isSheet(topScreen()) && !byId(topScreen()).open) byId(topScreen()).showModal();
}

const focusTitle = () => byId(topScreen()).querySelector("h1, h2").focus({ preventScroll: true });

function openScreen(id) {
  const below = { scroll: window.scrollY, focus: document.activeElement };
  openScreens.push({ id, below });
  history.pushState({ depth: openScreens.length - 1 }, "");
  byId("saved-note").textContent = ""; // it was about the last visit
  showTopScreen();
  if (isSheet(id)) return;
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
  if (isSheet(id)) byId(id).close();
  screenRules[id]?.onClose?.();
}

// Closes all screens above this depth. The home screen has depth 0.
function closeTo(depth) {
  let below;
  while (openScreens.length - 1 > depth) {
    const closed = openScreens.pop();
    below = closed.below;
    closeScreen(closed.id);
  }
  if (!below) return;
  showTopScreen();
  window.scrollTo(0, below.scroll);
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

const wouldLose = (depth) =>
  openScreens.slice(depth + 1).some(({ id }) => screenRules[id]?.isChanged?.());

// Goes back, but asks first if the user would lose something.
async function goBack(depth = openScreens.length - 2) {
  if (wouldLose(depth)) {
    const leave = await ask({
      title: "Leave without saving?",
      text: "Your changes are not saved yet.",
      yes: "Leave",
      no: "Stay",
    });
    if (!leave) return;
  }
  leaveTo(depth);
}

window.addEventListener("popstate", (event) => {
  const depth = event.state?.depth ?? 0;
  const here = openScreens.length - 1;
  if (depth === here) return;
  const isForward = depth > here; // a closed form cannot be opened again
  if (isForward || cancelQuestion || wouldLose(depth)) {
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

// Esc, or the back button in browsers that close dialogs with it.
for (const sheet of document.querySelectorAll("dialog.sheet")) {
  sheet.addEventListener("cancel", (event) => {
    event.preventDefault();
    goBack();
  });
  sheet.addEventListener("close", () => {
    if (topScreen() === sheet.id && !sheet.open) goBack();
  });
}

// ---------- Questions ----------

let cancelQuestion = null; // answers "no" to the open question

// Shows a question and waits for the answer: true for yes, false for no.
// Without a "no" text it is a simple message with one button.
// With showRateChoice it also shows which shifts should get a new rate.
function ask({ title, text, yes, no, showRateChoice = false }) {
  const dialog = byId("ask-dialog");
  byId("ask-title").textContent = title;
  byId("ask-text").textContent = text;
  byId("ask-yes").textContent = yes;
  byId("ask-no").textContent = no ?? "";
  byId("ask-no").hidden = !no;
  byId("rate-choice").hidden = !showRateChoice;
  byId("rate-later").checked = true;
  dialog.showModal();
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
