// Overlapping shifts on home, and the warning before saving, which also has the
// work hour limit. Uses the rules in overlap.js and limit.js.

function renderOverlaps() {
  const overlaps = openOverlaps(data.shifts);
  byId("overlap-now").replaceChildren(...(overlaps.length > 0 ? [overlapCard(overlaps)] : []));
}

function overlapCard([first, ...others]) {
  const card = element("section", "", "card limit-card over");
  card.setAttribute("aria-label", "Overlapping shifts");
  const title = element("h2");
  const button = element("button", overlapTitle(first, placeName), "card-link");
  button.type = "button";
  button.addEventListener("click", () => openDay(first.date));
  title.append(button);
  card.append(title);
  if (others.length > 0) card.append(element("p", `and ${others.length} more`, "soft"));
  return card;
}

// ---------- Before saving ----------

function shortPlaceName(shift) {
  const name = placeName(shift);
  return name.length > 16 ? `${name.slice(0, 15).trim()}…` : name;
}

// Shows the new overlaps and which periods go over the limit with these shifts.
// Returns true if there is something to show. isChosen(pair) leaves out overlaps
// that the user already decided about.
function showSaveWarning(id, newShifts, isChosen = () => false) {
  const overlaps = groupOverlaps(newOverlaps(data.shifts, newShifts).filter((pair) => !isChosen(pair)));
  const periods = newlyOver(data.shifts, newShifts, data.limit);
  // With both warnings each one is a single short text, so the shifts stay in
  // view on a small phone.
  const isShort = overlaps.length > 0 && periods.length > 0;
  const list = (texts) => isShort
    ? element("p", texts[0] + (texts.length > 1 ? `, and ${texts.length - 1} more` : ""), "soft")
    : shortList(texts);
  const overlapText = (group) => {
    if (!isShort) return overlapLine(group, placeName);
    return group.shifts.length > 2 ? overlapTitle(group, placeName) : overlapLine(group, shortPlaceName);
  };
  const parts = [];
  if (overlaps.length > 0) {
    parts.push(
      element("strong", "Overlapping shifts"),
      list(overlaps.map(overlapText))
    );
  }
  if (periods.length > 0) {
    const has = (field) => periods.some((period) => period[field]);
    const kinds = [has("includesPlanned") && "planned", has("includesOverlap") && "overlapping"].filter(Boolean);
    const included = kinds.length > 0 ? `Includes ${kinds.join(" and ")} shifts. ` : "";
    parts.push(
      element("strong", "Over your work hour limit"),
      list(periods.map(periodLine)),
      element("p", included + ROSTERED_ONLY, "hint")
    );
  }
  const node = byId(id);
  const box = element("div");
  box.append(...parts);
  // Only update on a change, so screen readers do not repeat it.
  if (node.innerHTML !== box.innerHTML) node.replaceChildren(...box.childNodes);
  return parts.length > 0;
}
