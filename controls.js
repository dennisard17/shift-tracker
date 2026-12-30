// Controls that more than one screen uses: large choice buttons and the time
// picker. Uses the helpers in app.js.

// ---------- Choice buttons ----------

// Radio buttons that look like large buttons. As real radio buttons they work
// with the keyboard and screen readers.
// choices: [{ value, content, colour }], content is a text or a list of elements
function fillChoices(box, name, choices, chosen) {
  box.replaceChildren(...choices.map(({ value, content, colour }) => {
    const label = element("label", "", "pick");
    const radio = element("input", "", "only-read");
    const face = element("span", "", "face");
    radio.type = "radio";
    radio.name = name;
    radio.value = value;
    radio.checked = value === chosen;
    if (colour) label.style.setProperty("--pick", colour);
    face.append(...[content].flat());
    label.append(radio, face);
    return label;
  }));
}

// The value of the chosen button, or "" if none is chosen.
const readChoice = (form, name) => form.querySelector(`[name="${name}"]:checked`)?.value ?? "";

function setChoice(form, name, value) {
  for (const radio of form.querySelectorAll(`[name="${name}"]`)) radio.checked = radio.value === value;
}

// Workplace buttons, most recently used first. A single workplace is chosen.
function fillWorkplaces(form, chosen = "") {
  const workplaces = recentWorkplaces(data.workplaces, data.shifts);
  const only = workplaces.length === 1 ? workplaces[0].id : "";
  fillChoices(form.querySelector(".places"), "workplaceId", workplaces.map((workplace) => ({
    value: workplace.id,
    content: nameWithColour(workplace, "span"),
    colour: colourHex(workplace),
  })), chosen || only);
}

// ---------- Time picker ----------

// A list with all hours, and two buttons for steps of 15 minutes. The list has
// the time as its value, such as "17:30", or "" if nothing is chosen.
// startSelect is given for the finish time, to show when it is the next day.
function timePicker(label, name = "", startSelect = null) {
  const node = element("div", "", "time-picker");
  const select = element("select");
  const text = element("span", "", "hint");
  const steps = element("div", "", "steps");
  let saved = ""; // stays in the list, so the user can go back to it
  if (name) select.name = name;

  const setTime = (time) => {
    select.replaceChildren(
      new Option("Hour", ""), ...timeChoices(saved, time).map((choice) => new Option(choice, choice))
    );
    select.value = time;
    update();
  };
  const buttons = [["earlier", -1], ["later", 1]].map(([word, direction]) => {
    const button = element("button", direction < 0 ? "\u2212 15" : "+ 15");
    button.type = "button";
    button.setAttribute("aria-label", `${label} 15 minutes ${word}`);
    button.addEventListener("click", () => {
      setTime(stepTime(select.value, direction));
      select.dispatchEvent(new Event("input", { bubbles: true })); // like choosing it
    });
    return button;
  });
  function update() {
    const time = select.value;
    const isNextDay = startSelect?.value && time && endsNextDay(startSelect.value, time);
    text.textContent = time ? clockText(time) + (isNextDay ? ", next day" : "") : "Pick an hour";
    for (const button of buttons) button.disabled = !time;
  }

  select.addEventListener("input", update);
  startSelect?.addEventListener("input", update);
  steps.append(...buttons);
  node.append(labelled(label, select), text, steps);
  setTime("");
  return { node, select, fill: (time) => { saved = time; setTime(time); } };
}

// Creates a label with a field in it.
function labelled(text, field) {
  const label = element("label", text);
  label.append(field);
  return label;
}
