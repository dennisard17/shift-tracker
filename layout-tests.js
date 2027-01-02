// Tests of the whole page in a frame: phone and wide layout, resizing and the menu.
// The page gets its own fake storage, so it never sees real shifts or a login.

async function openPage(data, width, height) {
  const fake = (notes) => `{
    notes: ${JSON.stringify(notes).replaceAll("<", "\\u003c")},
    getItem(key) { return this.notes[key] ?? null; },
    setItem(key, value) { this.notes[key] = String(value); },
    removeItem(key) { delete this.notes[key]; },
  }`;
  const text = await (await fetch("index.html", { cache: "no-store" })).text();
  const setUp = `<base href="${new URL(".", location.href)}"><script>
    Object.defineProperty(window, "localStorage", { value: ${fake({ "shift-tracker": JSON.stringify(data) })} });
    Object.defineProperty(window, "sessionStorage", { value: ${fake({ "shift-tracker-opened": "yes" })} });
  <\/script>`;
  const frame = document.createElement("iframe");
  frame.style.cssText = `width: ${width}px; height: ${height}px; border: 0`;
  frame.srcdoc = text.replace("<head>", `<head>${setUp}`);
  document.body.append(frame);
  await new Promise((resolve) => { frame.onload = resolve; });
  const page = frame.contentWindow;
  await page.document.fonts.ready;
  const settle = async () => {
    await new Promise((resolve) => setTimeout(resolve, 60));
    page.document.body.getBoundingClientRect();
  };
  // The browser reports a new size when it draws. A hidden window does not draw, so
  // only there the test tells the app itself.
  const draws = () => new Promise((resolve) => {
    page.requestAnimationFrame(() => resolve(true));
    setTimeout(() => resolve(false), 1000);
  });
  const isReady = () => (page.document.getElementById("menu").parentElement === page.document.body) === page.eval("isWide()")
    && page.innerWidth === frame.clientWidth && page.innerHeight === frame.clientHeight;
  const ready = async () => {
    await settle();
    for (let i = 0; i < 20 && !isReady(); i += 1) {
      if (!(await draws())) page.eval("changeLayout()");
      await settle();
    }
  };
  await ready();
  return {
    page,
    settle,
    run: (code) => page.eval(code), // also reaches the const and let of the app
    $: (selector) => page.document.querySelector(selector),
    all: (selector) => [...page.document.querySelectorAll(selector)].filter((node) => node.getClientRects().length > 0),
    resize: async (w, h) => {
      frame.style.width = `${w}px`;
      frame.style.height = `${h}px`;
      await ready();
    },
    close: async () => { // not before the browser history is done, or this page goes back
      await new Promise((resolve) => setTimeout(resolve, 200));
      frame.remove();
    },
  };
}

// Made-up. This week has a shift on each of its first and last day, and the last one
// goes past midnight. There are also months with four shifts on a day.
function layoutData() {
  const monday = mondayOf(todayText());
  const shift = (id, workplaceId, date, rosteredStart, rosteredEnd, rate) =>
    ({ id, workplaceId, date, rosteredStart, rosteredEnd, breakMinutes: 0, rate });
  const place = (id, name, colour) =>
    ({ id, name, colour, weekdayRate: 30, saturdayRate: null, sundayRate: null, usualBreak: 0, usualTime: null });
  return {
    version: DATA_VERSION,
    workplaces: [place("w1", "Example Hotel Banquets and Large Events", "coral"), place("w2", "Example Cafe", "aqua")],
    shifts: [
      shift("a", "w1", monday, "08:00", "20:30", 31.5),
      shift("b", "w2", addDays(monday, 6), "20:00", "02:30", 40),
      shift("c", "w1", "2027-05-15", "06:00", "09:00", 30),
      shift("d", "w2", "2027-05-15", "10:00", "12:00", 30),
      shift("e", "w1", "2027-05-15", "13:00", "16:00", 30),
      shift("f", "w2", "2027-05-15", "20:00", "23:00", 30),
      shift("g", "w1", "2027-04-27", "11:00", "19:30", 30),
    ],
    limit: null,
  };
}

const PHONES = [[320, 568], [360, 740], [390, 844], [430, 932], [600, 900], [767, 900], [844, 390], [932, 430]];
const WIDE = [[768, 1024], [820, 1180], [960, 700], [1023, 700], [1024, 768], [1279, 720], [1280, 640], [1280, 800], [1366, 768], [1440, 900], [1470, 830], [1920, 1080]];

async function checkLayout(check) {
  return;
  const data = layoutData();
  const open = (size) => openPage(data, ...size);
  const tooWide = ({ page }) => page.document.documentElement.scrollWidth > page.document.documentElement.clientWidth;
  const inView = ({ page }, node) => {
    const box = node.getBoundingClientRect();
    return box.top >= 0 && box.bottom <= page.innerHeight + 0.5 && box.left >= 0 && box.right <= page.innerWidth;
  };

  { // Every size, in one page that only changes its size
    const view = await open(PHONES[0]);
    const { run, $, all, resize, settle } = view;
    for (const isLarge of [false, true]) {
      view.page.document.documentElement.style.fontSize = isLarge ? "200%" : "";
      for (const size of isLarge ? [...PHONES.slice(0, 4), [1440, 900]] : [...PHONES, ...WIDE]) {
        await resize(...size);
        const isWideSize = WIDE.includes(size) || size[0] === 1440;
        const problems = [];
        for (const step of ["openTab('home-screen')", "openTab('earnings-screen')", "showView('list'); openTab('shifts-screen')", "openDay('2027-05-15')"]) {
          run(step);
          await settle();
          if (tooWide(view)) problems.push(`too wide after ${step}`);
          const isInPlace = () => {
            const menu = $("#menu").getBoundingClientRect();
            return isWideSize ? menu.left === 0 && menu.top === 0 && menu.height === size[1] : Math.abs(menu.bottom - size[1]) <= 1;
          };
          for (let i = 0; i < 20 && !isInPlace(); i += 1) await settle();
          if (!isInPlace()) problems.push(`menu in the wrong place after ${step}: ${JSON.stringify($("#menu").getBoundingClientRect())}`);
        }
        if (!isWideSize && all(".only-wide").length > 0) problems.push("something of the wide layout shows");
        for (const bar of all("#month-days .bar")) {
          const end = bar.querySelector(".bar-end");
          const text = view.page.document.createRange();
          text.setStart(bar, 0);
          if (end?.getClientRects().length) text.setEndAfter(end);
          else text.setEnd(bar, 1);
          if (!isLarge && text.getBoundingClientRect().right > bar.getBoundingClientRect().right) problems.push("a time is cut off");
        }
        if (!isLarge && size[0] >= 1280 && all("#month-days .bar-end").length === 0) problems.push("only start times");
        check(`Layout: ${size.join(" x ")}${isLarge ? ", 200% text" : ""}`, problems, []);
        run("openTab('home-screen')");
      }
    }
    await view.close();
  }

  for (const [name, size] of [["phone", [390, 844]], ["wide", [1440, 900]]]) { // As it opens, before any click
    const view = await open(size);
    check(`Layout: at the start, ${name}`,
      ["name-picture", "menu", "view-switch", "add-area"].map((id) => view.page.document.getElementById(id).parentElement.id || "body"),
      name === "phone" ? ["app-name", "tabs", "calendar-head", "tabs"] : ["menu-name", "body", "month-head", "tabs"]);
    await view.close();
  }

  { // The same total for a week everywhere. Only the shifts of this week, because the
    // other ones have a fixed date and can also be in this week.
    const now = layoutData();
    const view = await openPage({ ...now, shifts: now.shifts.slice(0, 2) }, 1440, 900);
    view.run("openDay(todayText())");
    const cells = [...view.$("#month-days").children];
    const today = cells.findIndex((cell) => cell.dataset.date === todayText());
    const column = cells[Math.floor(today / 8) * 8 + 7];
    const list = view.$('[data-key^="this-week"] .totals').textContent;
    const [hours, pay] = [column.querySelector("strong").textContent, column.querySelector(".soft").textContent];
    check("Layout: the week has the same total in Calendar, on home and in List",
      [hours, pay, list.startsWith("19 hours, $653.75")],
      [view.$("#week-hours").textContent, view.$("#week-pay").textContent, true]);
    await view.close();
  }

  { // The size of the text follows the width of the day. Every time fits, also the
    // widest digits, and a day is high enough for two shifts and "+2 more".
    const view = await open([1280, 640]);
    const { run, all, resize, settle } = view;
    run(`data.shifts.push(...["00:00", "20:00"].map((start, i) => ({ id: "wide" + i, workplaceId: "w1", date: "2027-05-13",
      rosteredStart: start, rosteredEnd: start === "00:00" ? "08:00" : "00:00", breakMinutes: 0, rate: 30 }))); openDay("2027-05-15")`);
    const sizes = [];
    const problems = [];
    for (const size of [[1024, 768], [1280, 640], [1366, 768], [1470, 830], [1920, 1080]]) {
      await resize(...size);
      await settle();
      const fonts = new Set();
      for (const bar of all("#month-days .bar")) {
        const [end, place] = [bar.querySelector(".bar-end"), bar.querySelector(".bar-place")];
        fonts.add([bar, place].map((node) => parseFloat(view.page.getComputedStyle(node).fontSize)).join(" and "));
        const inside = bar.getBoundingClientRect().right - 2;
        if (end.getClientRects().length > 0 && end.getBoundingClientRect().right > inside) problems.push(`${size}: cut off`);
      }
      for (const date of ["2027-05-13", "2027-05-15"]) {
        const cell = view.$(`[data-date="${date}"]`);
        if (cell.lastElementChild.getBoundingClientRect().bottom > cell.getBoundingClientRect().bottom - 2) problems.push(`${size}: no room on ${date}`);
      }
      sizes.push([size[0], ...fonts]);
    }
    check("Layout: the text of a shift is larger on a wide day", sizes,
      [[1024, "11 and 11"], [1280, "11 and 11"], [1366, "13 and 12"], [1470, "13 and 12"], [1920, "13 and 12"]]);
    check("Layout: every time fits, and a day has room for 2 and 4 shifts", problems, []);
    await view.close();
  }

  { // A month with six weeks and a day with four shifts on a low screen
    const view = await open([1280, 640]);
    const { run, $, all, settle } = view;
    run("openDay('2027-05-15')");
    await settle();
    const day = $('[data-date="2027-05-15"]');
    check("Layout: six weeks", all(".week-total").length, 6);
    check("Layout: four shifts on a day, for the eyes and for a screen reader",
      [day.querySelectorAll(".bar").length, day.querySelector(".more").textContent,
        ["4 shifts", "06:00-09:00", "10:00-12:00", "13:00-16:00", "20:00-23:00"].every((text) => day.getAttribute("aria-label").includes(text)),
        all("#day-shifts .later-row").length],
      [2, "+2 more", true, 4]);
    check("Layout: on a low screen the day, its title and Add shifts are in view",
      [day, $("#day-title"), $("#add-shifts")].map((node) => inView(view, node)), [true, true, true]);
    run("selectDay('2027-05-31')");
    await settle();
    check("Layout: also for the last day of six weeks",
      [$('[data-date="2027-05-31"]'), $("#day-title"), $("#add-on-day"), $("#add-shifts")].map((node) => inView(view, node)), [true, true, true, true]);

    const other = $('[data-date="2027-04-27"]');
    check("Layout: a day of another month shows its shifts", [other.className.includes("other"), other.querySelector(".bar").textContent.slice(0, 5)], [true, "11:00"]);
    other.click();
    check("Layout: a click opens that month with that day",
      [run("calendar"), view.page.document.activeElement.dataset.date, $("#day-title").textContent],
      [{ month: "2027-04", day: "2027-04-27" }, "2027-04-27", "Tue 27 April"]);

    // The order for the keyboard is the order on the screen
    const order = all("button").filter((node) => node.tabIndex === 0).map((node) => node.id || node.dataset.tab || node.dataset.date || "shift");
    check("Layout: keyboard order", order, ["home-screen", "shifts-screen", "earnings-screen", "menu-settings",
      "previous-month", "next-month", "show-month", "show-list", "2027-04-27", "shift", "add-on-day", "add-shifts"]);
    await view.close();
  }

  { // Resizing with a form that is not saved, and the menu next to a form
    const view = await open([1440, 900]);
    const { run, $, resize, settle } = view;
    const asks = () => $("#ask-dialog").open;
    run("openDay('2027-05-15'); byId('add-on-day').click()");
    const form = $("#shift-form");
    form.elements.breakMinutes.value = "47";
    form.elements.breakMinutes.dispatchEvent(new view.page.Event("input", { bubbles: true }));
    form.elements.breakMinutes.focus();
    const state = () => JSON.stringify([run("openScreens.map(({ id }) => id)"), run("calendar"),
      [...new view.page.FormData(form)], view.page.document.activeElement.name]);
    const before = state();
    const same = [];
    for (const size of [[390, 844], [800, 900], [1100, 700], [1920, 1080], [1280, 640], [932, 430], [1440, 900]]) {
      await resize(...size);
      same.push(state() === before);
    }
    check("Layout: resizing keeps the screen, month, day, form and keyboard position", same, Array(7).fill(true));
    const marked = () => [...view.page.document.querySelectorAll("#menu [aria-current]")].map((node) => node.dataset.tab ?? node.id);
    check("Layout: the menu stays with a form", [$("#menu").getClientRects().length > 0, marked()], [true, ["shifts-screen"]]);

    $('[data-tab="earnings-screen"]').click();
    await settle();
    const first = asks();
    $("#ask-no").click();
    await settle();
    check("Layout: the menu asks before it closes a changed form", [first, asks(), state() === before], [true, false, true]);
    $('[data-tab="earnings-screen"]').click();
    await settle();
    $("#ask-yes").click();
    await settle();
    check("Layout: after Leave the chosen tab opens", [run("openScreens.map(({ id }) => id)"), marked()], [["home-screen", "earnings-screen"], ["earnings-screen"]]);

    const ids = () => run("openScreens.map(({ id }) => id)").map((id) => id.replace("-screen", "")).join(" ");
    const seen = [];
    for (const step of ["byId('menu-settings').click()", "byId('open-workplaces').click()", "byId('menu-settings').click()",
      "document.querySelector('[data-tab=shifts-screen]').click()", "byId('menu-settings').click()", "goBack()",
      "addShifts()", "byId('menu-settings').click()", "document.querySelector('[data-tab=home-screen]').click()",
      "addShifts()", "document.querySelector('[data-tab=earnings-screen]').click()", "goBack()"]) {
      run(step);
      await new Promise((resolve) => setTimeout(resolve, 150)); // the browser history is slower
      seen.push(`${ids()} ${view.page.history.state.depth}`);
    }
    check("Layout: moving around with the menu, the browser history stays the same", seen,
      ["home earnings settings 2", "home earnings settings workplaces 3", "home earnings settings 2",
        "home shifts 1", "home shifts settings 2", "home shifts 1",
        "home shifts paste 2", "home shifts settings 2", "home 0",
        "home paste 1", "home earnings 1", "home 0"]);

    run("openDay('2027-05-15')");
    $("#previous-month").focus();
    $("#show-month").focus();
    await resize(390, 844);
    const onPhone = view.page.document.activeElement.id;
    $('[data-date="2027-05-15"]').focus();
    await resize(1440, 900);
    check("Layout: moved parts keep the keyboard position", [onPhone, view.page.document.activeElement.dataset.date], ["show-month", "2027-05-15"]);
    await view.close();
  }
}
