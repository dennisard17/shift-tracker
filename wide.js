// The layout of a wide screen: a menu on the left, and in Calendar the chosen day
// in a panel. It is the same page as on a phone. Here only some parts move, so the
// reading order is the order people see. style.css does the rest.

// The same sizes are in style.css. In em, so large browser text counts too. A phone
// on its side is not high enough, so it keeps the phone layout.
const wideScreen = matchMedia("(min-width: 48em) and (min-height: 30em)");
const roomForPanel = matchMedia("(min-width: 64em) and (min-height: 30em)");
const isWide = () => wideScreen.matches;

// Moves a part without losing the keyboard position.
function movePart(id, parent, before = null) {
  const part = byId(id);
  if (part.parentElement === parent && part.nextElementSibling === before) return;
  const focused = part.contains(document.activeElement) ? document.activeElement : null;
  parent.insertBefore(part, before);
  focused?.focus({ preventScroll: true });
}

function arrangeParts() {
  const isMonth = isWide() && !byId("month-view").hidden;
  const tab = openScreens.findLast(({ id }) => isTab(id)).id;
  const inPanel = isMonth && roomForPanel.matches && tab === "shifts-screen";
  if (isWide()) movePart("menu", document.body, byId("home-screen"));
  else movePart("menu", byId("tabs"));
  movePart("name-picture", byId(isWide() ? "menu-name" : "app-name"), isWide() ? null : byId("home-title"));
  movePart("view-switch", isMonth ? byId("month-head") : byId("calendar-head"));
  if (inPanel) movePart("add-area", byId("day-panel"));
  else movePart("add-area", byId("tabs"), byId("update-bar"));
}

// Only the layout changes. The screen, month, day and an open form stay.
function changeLayout() {
  const date = document.activeElement.dataset?.date;
  arrangeParts();
  renderGreeting();
  renderMonth();
  if (date) (byId("month-days").querySelector(`button[data-date="${date}"]`) ?? dayEntry()).focus({ preventScroll: true });
}
wideScreen.addEventListener("change", changeLayout);
roomForPanel.addEventListener("change", changeLayout);

// The menu stays when a form is open. Then it takes the place of the form, and asks
// first if the user would lose something. id is a tab or the settings screen.
async function openFromMenu(id) {
  const onTop = topScreen();
  if (id === onTop || (isTab(id) && isTab(onTop))) {
    openTab(id);
    return;
  }
  const tab = openScreens.findLastIndex((screen) => isTab(screen.id));
  if (isLocked() || (!isTab(onTop) && !(await mayLeave(tab)))) return;
  if (id === "home-screen") leaveTo(0);
  else if (isTab(onTop)) openScreen(id);
  else {
    // One step above Home for a tab, one step above the tab for Settings. Going
    // back and then forward would mix up the browser history, so this only goes back.
    const depth = isTab(id) ? 1 : tab + 1;
    const steps = openScreens.length - 1 - depth;
    closeTo(depth);
    if (topScreen() !== id) {
      if (isTab(topScreen())) openTab(id);
      else replaceScreen(id);
    }
    if (steps > 0) history.go(-steps);
  }
}
