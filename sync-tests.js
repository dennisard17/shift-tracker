// Tests for sync.js with a fake Supabase and two fake devices. tests.html runs
// them. Nothing is sent and nothing is saved. Made-up examples only.

const SYNC_START = Date.parse("2027-01-22T12:00Z");
const isoTime = (time) => new Date(time).toISOString();

// Follows the same rules as supabase/migrations. All times come from world.time.
function fakeDatabase(world) {
  const tables = { workplaces: new Map(), shifts: new Map(), settings: new Map() };
  const keyOf = (row) => `${row.user_id} ${row.id ?? ""}`;
  const db = {
    tables,
    pageSize: 1000,
    reads: 0,
    writes: [],
    live: (table) => [...tables[table].values()].filter((row) => row.deleted_at === null),
    async read(table, userId, after) {
      db.reads += 1;
      return structuredClone([...tables[table].values()]
        .filter((row) => row.user_id === userId)
        .filter((row) => !after || row.updated_at > after.at || (row.updated_at === after.at && row.id > after.id))
        .sort((a, b) => (a.updated_at + a.id < b.updated_at + b.id ? -1 : 1))
        .slice(0, db.pageSize));
    },
    async write(table, rows) {
      db.writes.push([table, rows.length]);
      const refuse = () => { throw Object.assign(new Error("Refused"), { isRefused: true }); };
      for (const row of rows) { // all or nothing
        if (table === "workplaces" && row.name.length > 200) refuse();
        if (table === "shifts" && !tables.workplaces.has(`${row.user_id} ${row.workplace_id}`)) refuse();
      }
      for (const row of structuredClone(rows)) {
        const old = tables[table].get(keyOf(row));
        const changedAt = isoTime(Math.min(Date.parse(row.changed_at), world.time));
        if (old && changedAt <= old.changed_at) continue;
        tables[table].set(keyOf(row), {
          ...row, changed_at: changedAt, updated_at: isoTime(world.time),
          deleted_at: row.deleted_at && isoTime(world.time),
        });
      }
    },
  };
  return db;
}

// One device. data is what the user made before signing in. trouble(step) can
// break a request: step is "before" or "after" it reached the database.
function fakeDevice(world, db, data, { userId = "user-a", skew = 0 } = {}) {
  const device = {
    text: JSON.stringify(data ?? { version: 5, workplaces: [], shifts: [], limit: null }),
    isOnline: true,
    trouble: async () => {},
    now: () => world.time + skew,
    get data() { return JSON.parse(device.text); },
    store: {
      read: () => device.data,
      update(change) {
        const next = change(device.data);
        device.text = JSON.stringify(next);
        return next;
      },
    },
    start: () => device.store.update((old) => startSync(old, userId, device.now())),
    // What the app does when the user saves. before is what the page knows.
    save(change, before = device.data) {
      const after = change(structuredClone(before));
      device.store.update((saved) => recordChanges(saved, before, after, device.now() + saved.sync.offset));
    },
    add: (table, ...items) => device.save((old) => ({ ...old, [table]: [...old[table], ...items] })),
    edit: (table, id, changes) => device.save((old) => ({
      ...old, [table]: old[table].map((item) => (item.id === id ? { ...item, ...changes } : item)),
    })),
    remove: (table, id) => device.save((old) => ({ ...old, [table]: old[table].filter((item) => item.id !== id) })),
    sync(options) {
      const request = (run) => async (...values) => {
        if (!device.isOnline) throw new Error("No internet");
        await device.trouble("before", ...values);
        const result = await run(...values);
        await device.trouble("after", ...values);
        return result;
      };
      const api = {
        serverTime: request(async () => isoTime(world.time)),
        read: request((table, after) => db.read(table, userId, after)),
        write: request((table, rows) => db.write(table, rows)),
      };
      return syncOnce({ api, store: device.store, userId, now: device.now, ...options });
    },
    trySync: (options) => device.sync(options).then(() => true, () => false),
    shiftIds: () => device.data.shifts.map(({ id }) => id).sort(),
  };
  return device;
}

const samplePlace = (id, name = "Example Cafe", changes = {}) => ({
  id, name, colour: "coral", weekdayRate: 30, saturdayRate: null, sundayRate: null,
  usualBreak: 30, usualTime: null, ...changes,
});
const sampleShift = (id, workplaceId = "w1", changes = {}) => ({
  id, workplaceId, date: "2027-01-25", rosteredStart: "09:00", rosteredEnd: "15:00",
  breakMinutes: 30, rate: 30, ...changes,
});
const sampleData = (workplaces, shifts, limit = null) => ({ version: 5, workplaces, shifts, limit });
const sampleLimit = (hours) => ({ isOn: true, hours, ranges: [] });

// What a user sees, in a fixed order.
const shownData = ({ workplaces, shifts, limit }) => JSON.stringify([
  [...workplaces].sort((a, b) => (a.id < b.id ? -1 : 1)).map((item) => Object.values(toColumns("workplaces", item))),
  [...shifts].sort((a, b) => (a.id < b.id ? -1 : 1)).map((item) => [item.id, ...Object.values(toColumns("shifts", item))]),
  limit,
]);

// Two devices that are in sync with w1 and s1.
async function twoDevices(options = {}) {
  const world = { time: SYNC_START };
  const db = fakeDatabase(world);
  const phone = fakeDevice(world, db, sampleData([samplePlace("w1")], [sampleShift("s1")]), options.phone);
  const laptop = fakeDevice(world, db, null, options.laptop);
  const later = (minutes = 1) => { world.time += minutes * 60000; };
  const syncAll = async () => {
    for (const device of [phone, laptop, phone, laptop]) {
      later();
      await device.sync();
    }
  };
  phone.start();
  laptop.start();
  await syncAll();
  return { world, db, phone, laptop, later, syncAll };
}

async function checkSync(check) {
  const isSame = (a, b) => shownData(a.data) === shownData(b.data);
  const shiftOn = (device, id) => device.data.shifts.find((shift) => shift.id === id);

  { // Everyday changes
    const { db, phone, laptop, later, syncAll } = await twoDevices();
    check("Sync: a shift arrives on the other device", [laptop.shiftIds(), isSame(phone, laptop), countWaiting(phone.data)], [["s1"], true, 0]);
    later();
    phone.add("shifts", sampleShift("s2", "w1", { date: "2027-01-26", rate: 28.1234567, actualStart: "09:05", actualEnd: "15:10" }));
    check("Sync: a new change waits", countWaiting(phone.data), 1);
    await syncAll();
    check("Sync: add, with all decimals and old actual times", shiftOn(laptop, "s2"), shiftOn(phone, "s2"));
    later();
    laptop.edit("shifts", "s2", { rosteredEnd: "16:00" });
    await syncAll();
    check("Sync: edit", [shiftOn(phone, "s2").rosteredEnd, shiftOn(phone, "s2").actualStart], ["16:00", "09:05"]);
    later();
    laptop.remove("shifts", "s1");
    await syncAll();
    check("Sync: delete", [phone.shiftIds(), laptop.shiftIds(), db.live("shifts").length, db.tables.shifts.size], [["s2"], ["s2"], 1, 2]);
    later();
    phone.save((old) => ({ ...old, limit: sampleLimit(48) }));
    await syncAll();
    check("Sync: the work hour limit", laptop.data.limit, sampleLimit(48));
    const writes = db.writes.length;
    await syncAll();
    check("Sync: nothing new, nothing sent", db.writes.length, writes);
  }

  { // Offline on both sides
    const { phone, laptop, later, syncAll } = await twoDevices();
    phone.isOnline = false;
    laptop.isOnline = false;
    later();
    phone.add("shifts", sampleShift("s2", "w1", { date: "2027-01-26" }));
    phone.edit("shifts", "s1", { breakMinutes: 10 });
    later();
    laptop.add("shifts", sampleShift("s3", "w1", { date: "2027-01-27" }));
    laptop.edit("shifts", "s1", { breakMinutes: 20 });
    check("Offline: sync fails and the changes keep waiting", [await phone.trySync(), countWaiting(phone.data), phone.shiftIds()], [false, 2, ["s1", "s2"]]);
    phone.isOnline = true;
    laptop.isOnline = true;
    later();
    await laptop.sync(); // the newer change arrives first
    await syncAll();
    check("Offline on both sides: everything arrives, the last change wins", [phone.shiftIds(), isSame(phone, laptop), shiftOn(phone, "s1").breakMinutes], [["s1", "s2", "s3"], true, 20]);
  }

  // Deleting and editing the same shift, in both orders, and both orders of arriving
  for (const first of ["edit", "remove"]) {
    for (const arrivesFirst of ["phone", "laptop"]) {
      const devices = await twoDevices();
      const { phone, laptop, later, syncAll } = devices;
      const acts = { edit: () => phone.edit("shifts", "s1", { breakMinutes: 5 }), remove: () => laptop.remove("shifts", "s1") };
      later();
      acts[first]();
      later();
      acts[first === "edit" ? "remove" : "edit"]();
      later();
      await devices[arrivesFirst].sync();
      await syncAll();
      const expected = first === "edit" ? [] : ["s1"];
      check(`${first === "edit" ? "Edited, then deleted: gone" : "Deleted, then edited: stays"} (${arrivesFirst} syncs first)`,
        [phone.shiftIds(), laptop.shiftIds(), countWaiting(phone.data) + countWaiting(laptop.data)], [expected, expected, 0]);
    }
  }

  { // Internet lost halfway: before or after the database got the change
    for (const step of ["before", "after"]) {
      const { db, phone, laptop, later, syncAll } = await twoDevices();
      later();
      phone.add("workplaces", samplePlace("w2", "Example Bar"));
      phone.add("shifts", sampleShift("s2", "w2"));
      phone.trouble = async (now, table, rows) => {
        if (now === step && Array.isArray(rows) && table === "shifts") throw new Error("No internet");
      };
      const isDone = await phone.trySync();
      const waiting = countWaiting(phone.data);
      phone.trouble = async () => {};
      await syncAll();
      check(`Internet lost ${step} a change arrived: it waits, and arrives once`,
        [isDone, waiting, laptop.shiftIds(), db.live("shifts").length, countWaiting(phone.data)], [false, 2, ["s1", "s2"], 2, 0]);
    }
  }

  { // Changed again while it is being sent
    const { phone, laptop, later, syncAll } = await twoDevices();
    later();
    phone.edit("shifts", "s1", { breakMinutes: 1 });
    let waitingAfterAnswer;
    let count = 0;
    phone.trouble = async (step, table, rows) => {
      if (!Array.isArray(rows)) return;
      count += 1;
      if (step === "before" && count === 1) {
        later();
        phone.edit("shifts", "s1", { breakMinutes: 2 });
      }
      if (step === "after") waitingAfterAnswer ??= countWaiting(phone.data);
    };
    await phone.sync();
    const sent = shiftOn(phone, "s1").breakMinutes;
    phone.trouble = async (step, table, rows) => { // and now it cannot be proven
      if (step === "before" && !Array.isArray(rows) && count === 0) throw new Error("No internet");
      if (step === "after" && Array.isArray(rows)) count = 0;
    };
    count = 1;
    later();
    phone.edit("shifts", "s1", { breakMinutes: 3 });
    const isDone = await phone.trySync();
    const waiting = countWaiting(phone.data);
    phone.trouble = async () => {};
    await syncAll();
    check("Changed while sending: waits until the newest change is proven", [waitingAfterAnswer, sent, isDone, waiting, shiftOn(laptop, "s1").breakMinutes, countWaiting(phone.data)], [1, 2, false, 1, 3, 0]);
  }

  { // Answers that are empty, broken or partial
    const { db, phone, later } = await twoDevices();
    const before = shownData(phone.data);
    const { read } = db;
    const rowOf = (table) => [...db.tables[table].values()][0];
    const answers = {
      empty: () => [],
      nothing: () => null,
      "a web page": () => "<h1>Welcome to the Wi-Fi</h1>",
      "an object": () => ({ message: "error" }),
      "a broken row": (table) => [{ ...rowOf(table), updated_at: "soon" }],
      "a row without deleted_at": (table) => [{ ...rowOf(table), deleted_at: undefined }],
      "another user": (table) => [{ ...rowOf(table), user_id: "user-b", deleted_at: isoTime(SYNC_START) }],
    };
    for (const [name, answer] of Object.entries(answers)) {
      for (const isFull of [false, true]) {
        later();
        db.read = async (table) => answer(table);
        await phone.trySync({ isFull });
        check(`Answer with ${name}${isFull ? ", reading everything" : ""}: nothing is removed`, shownData(phone.data), before);
      }
    }
    db.read = read;
    later();
    db.tables.shifts.clear(); // the database lost a row
    await phone.sync({ isFull: true });
    check("Reading everything finds what is missing online and sends it again", [db.live("shifts").length, countWaiting(phone.data), shownData(phone.data)], [1, 0, before]);
  }

  { // More than 1000
    const world = { time: SYNC_START };
    const db = fakeDatabase(world);
    const many = Array.from({ length: 2345 }, (_, i) => sampleShift(`s${String(i).padStart(5, "0")}`, "w1", { date: isoTime(Date.UTC(2020, 0, 1 + i)).slice(0, 10) }));
    const phone = fakeDevice(world, db, sampleData([samplePlace("w1")], many));
    const laptop = fakeDevice(world, db, null);
    phone.start();
    laptop.start();
    await phone.sync();
    await laptop.sync();
    check("2345 shifts arrive, also with the same time of arriving", [laptop.data.shifts.length, isSame(phone, laptop), db.writes.slice(0, 2)], [2345, true, [["workplaces", 1], ["shifts", 500]]]);
    db.pageSize = 300; // a project can have smaller pages
    const tablet = fakeDevice(world, db, null);
    tablet.start();
    await tablet.sync();
    let pages = 0;
    const cut = fakeDevice(world, db, null);
    cut.start();
    cut.trouble = async (step, table, after) => {
      if (step === "before" && table === "shifts") pages += 1;
      if (pages === 4) throw new Error("No internet");
    };
    const isDone = await cut.trySync();
    const shown = cut.data.shifts.length;
    cut.trouble = async () => {};
    await cut.sync();
    check("Smaller pages, and stopping halfway", [tablet.data.shifts.length, isDone, shown, cut.data.shifts.length], [2345, false, 0, 2345]);
  }

  { // First sign-in on both devices
    const setUp = () => {
      const world = { time: SYNC_START };
      const db = fakeDatabase(world);
      const phone = fakeDevice(world, db, sampleData(
        [samplePlace("w1", "Example Cafe", { weekdayRate: 30 }), samplePlace("w2", "Example Bar")],
        [sampleShift("s1", "w1", { rate: 30, breakMinutes: 30 }), sampleShift("s2", "w2", { date: "2027-01-26" })], sampleLimit(48)));
      const laptop = fakeDevice(world, db, sampleData(
        [samplePlace("w3", " example CAFE ", { weekdayRate: 99 }), samplePlace("w4", "Example Hotel")],
        [sampleShift("s3", "w3", { rate: 25, breakMinutes: 0 }), sampleShift("s4", "w3", { date: "2027-01-28", rate: 26 }), sampleShift("s5", "w4")], sampleLimit(60)));
      phone.start();
      laptop.start();
      return { world, db, phone, laptop };
    };
    const summary = ({ data }) => [
      data.workplaces.map(({ id, weekdayRate }) => [id, weekdayRate]).sort(),
      data.shifts.map(({ id, workplaceId, rate, breakMinutes }) => [id, workplaceId, rate, breakMinutes]).sort(), data.limit?.hours,
    ];
    const expected = [
      [["w1", 30], ["w2", 30], ["w4", 30]],
      [["s1", "w1", 30, 30], ["s2", "w2", 30, 30], ["s4", "w1", 26, 30], ["s5", "w4", 30, 30]], 48,
    ];
    {
      const { world, db, phone, laptop } = setUp();
      await phone.sync();
      world.time += 60000;
      await laptop.sync();
      world.time += 60000;
      await phone.sync();
      check("First sign-in: same names and same shifts become one, rates on shifts stay", [summary(phone), summary(laptop)], [expected, expected]);
      check("First sign-in: a duplicate that was never sent leaves no trace", [db.tables.workplaces.size, db.tables.shifts.size], [3, 4]);
    }
    // Both at the same time, in different orders
    const results = new Set();
    for (let seed = 1; seed <= 60; seed += 1) {
      const { world, phone, laptop } = setUp();
      const random = seededRandom(seed);
      for (const device of [phone, laptop]) {
        device.trouble = async () => {
          for (let i = Math.floor(random() * 6); i > 0; i -= 1) await null;
          world.time += 1;
        };
      }
      await Promise.all([phone.sync(), laptop.sync()]);
      for (const device of [phone, laptop, phone, laptop]) await device.sync();
      const [places, shifts] = summary(phone);
      results.add(JSON.stringify([isSame(phone, laptop), places.map(([id]) => id), shifts.map(([id, place]) => `${id} ${place}`), countWaiting(phone.data)]));
    }
    check("First sign-in on both at the same time, in 60 orders: always the same one is kept", [...results].map((text) => JSON.parse(text)),
      [[true, ["w1", "w2", "w4"], ["s1 w1", "s2 w2", "s4 w1", "s5 w4"], 0]]);
  }

  { // The same new shift on both devices, offline
    const { phone, laptop, later, syncAll } = await twoDevices();
    later();
    phone.add("shifts", sampleShift("s8", "w1", { date: "2027-02-01" }));
    laptop.add("shifts", sampleShift("s7", "w1", { date: "2027-02-01" }));
    await syncAll();
    check("The same new shift on two devices becomes one", [phone.shiftIds().length, isSame(phone, laptop)], [2, true]);
    later();
    for (const id of phone.shiftIds().filter((id) => id !== "s1")) phone.remove("shifts", id);
    later();
    phone.add("shifts", sampleShift("s9", "w1", { date: "2027-02-01" }));
    await syncAll();
    check("Deleted and added again: it stays", [phone.shiftIds(), laptop.shiftIds()], [["s1", "s9"], ["s1", "s9"]]);
  }
  { // Deleted online, and still to be added on a device that signs in now
    const { world, db, phone, later, syncAll } = await twoDevices();
    later();
    phone.remove("shifts", "s1");
    await syncAll();
    const tablet = fakeDevice(world, db, sampleData([samplePlace("w9")], [sampleShift("s9", "w9")]));
    tablet.start();
    await tablet.sync();
    await syncAll();
    check("A deleted shift online does not count as a duplicate", [tablet.shiftIds(), phone.shiftIds(), tablet.data.shifts[0].workplaceId], [["s9"], ["s9"], "w1"]);
  }

  { // Workplaces
    const { phone, laptop, later, syncAll } = await twoDevices();
    later();
    phone.add("workplaces", samplePlace("w2", "Example Bar"));
    await syncAll();
    later();
    phone.add("shifts", sampleShift("s2", "w2"));
    later();
    laptop.remove("workplaces", "w2");
    await laptop.sync();
    await syncAll();
    check("A workplace returns if another device has a shift there", [phone, laptop].map(({ data }) => [data.workplaces.map(({ id }) => id).sort(), data.shifts.length]), [[["w1", "w2"], 2], [["w1", "w2"], 2]]);
  }

  { // Moved to a new workplace, then both deleted before anything was sent
    const { phone, laptop, later, syncAll } = await twoDevices();
    later();
    phone.add("workplaces", samplePlace("w2", "Example Bar"));
    phone.edit("shifts", "s1", { workplaceId: "w2" });
    phone.remove("shifts", "s1");
    phone.remove("workplaces", "w2");
    await syncAll();
    check("A shift and its new workplace deleted before sending", [laptop.shiftIds(), laptop.data.workplaces.length, countWaiting(phone.data)], [[], 1, 0]);
  }

  { // A clock that is wrong
    check("Clock: fine, slow answer, behind, ahead", [[5, 5, 5], [7, 5, 90], [100, 5, 10], [5, 100, 110]].map((times) => clockOffset(...times)), [0, 0, 90, -95]);
    for (const skew of [3 * 3600000, -3 * 3600000]) {
      const { phone, laptop, later, syncAll } = await twoDevices({ phone: { skew } });
      later();
      laptop.edit("shifts", "s1", { breakMinutes: 11 });
      await syncAll();
      later();
      phone.edit("shifts", "s1", { breakMinutes: 12 });
      later();
      await syncAll();
      const first = shiftOn(laptop, "s1").breakMinutes;
      later();
      laptop.edit("shifts", "s1", { breakMinutes: 13 });
      await syncAll();
      check(`A phone clock that is 3 hours ${skew > 0 ? "ahead" : "behind"}: the last change still wins`, [first, shiftOn(phone, "s1").breakMinutes], [12, 13]);
    }
  }

  { // A row that the database refuses
    const { phone, laptop, later, syncAll } = await twoDevices();
    later();
    phone.add("workplaces", samplePlace("w2", "x".repeat(201)), samplePlace("w3", "Example Bar"));
    phone.add("shifts", sampleShift("s2", "w2"), sampleShift("s3", "w3"));
    const { refused } = await phone.sync();
    await syncAll();
    check("A refused change stays on the device and does not stop the others", [refused, countWaiting(phone.data), phone.shiftIds(), laptop.shiftIds()], [2, 2, ["s1", "s2", "s3"], ["s1", "s3"]]);
    later();
    phone.remove("shifts", "s2");
    phone.remove("workplaces", "w2");
    await syncAll();
    check("Deleting a refused item: nothing waits any more", [countWaiting(phone.data), phone.shiftIds(), isSame(phone, laptop)], [0, ["s1", "s3"], true]);
  }

  { // Accounts
    const { world, db, phone } = await twoDevices();
    const other = { ...phone.data };
    check("Data of another account", [isOfAnotherUser(other, "user-b"), isOfAnotherUser(other, "user-a"), isOfAnotherUser(sampleData([], []), "user-b"), isOfAnotherUser(null, "user-b")], [true, false, false, false]);
    const empty = editData(other, ({ items }) => { for (const table of SYNC_TABLES) items[table].clear(); });
    check("An empty device can go to another account", isOfAnotherUser(empty, "user-b"), false);
    const requests = db.reads;
    const wrong = fakeDevice(world, db, phone.data, { userId: "user-b" });
    check("Nothing is sent to another account", [await wrong.trySync(), db.reads - requests, [...db.tables.shifts.values()].every((row) => row.user_id === "user-a")], [false, 0, true]);
    const gone = fakeDevice(world, db, phone.data);
    gone.trouble = async (step, table) => { if (table === "workplaces") gone.text = "null"; }; // signed out meanwhile
    check("Signing out during a sync: nothing comes back", [await gone.trySync(), gone.text], [false, "null"]);
  }

  { // Signing out. answers are the buttons the user taps, questions what the app asked.
    const leave = async (device, ...answers) => {
      const questions = [];
      const mayGo = await askToLeave({
        countUnsent: () => countWaiting(device.data),
        send: (options) => device.trySync(options),
        ask: async ({ text, yes }) => {
          questions.push(`${text} [${yes}]`);
          return answers.shift();
        },
      });
      return [mayGo, questions];
    };
    const normal = "Your shifts stay online. They will be removed from this device. [Sign out]";
    const one = "1 change is not online yet. If you sign out now, you lose it. [Sign out anyway]";
    const two = "2 changes are not online yet. If you sign out now, you lose them. [Sign out anyway]";
    const { db, phone, laptop, later, syncAll } = await twoDevices();
    check("Sign out: stay signed in", await leave(phone, false), [false, [normal]]);
    later();
    phone.add("shifts", sampleShift("s2", "w1", { date: "2027-01-26" }));
    check("Sign out: a waiting change is sent first", [await leave(phone, true), db.live("shifts").length], [[true, [normal]], 2]);
    later();
    phone.isOnline = false;
    phone.edit("shifts", "s1", { breakMinutes: 5 });
    check("Sign out without internet: 1 change", await leave(phone, false), [false, [one]]);
    phone.remove("shifts", "s2");
    check("Sign out without internet: 2 changes, also a deleted shift", [await leave(phone, false), await leave(phone, true)], [[false, [two]], [true, [two]]]);
    phone.isOnline = true;
    await syncAll();
    check("Stayed signed in: nothing was lost", [laptop.shiftIds(), shiftOn(laptop, "s1").breakMinutes], [["s1"], 5]);
    later();
    db.tables.shifts.clear(); // the database lost a row
    check("Sign out: what is missing online is sent again first", [await leave(phone, true), db.live("shifts").length], [[true, [normal]], 1]);
    db.tables.shifts.clear();
    const { write } = db;
    db.write = async () => { throw new Error("Broken"); };
    check("Sign out: missing online and it cannot be sent", await leave(phone, true, false), [false, [normal, one]]);
    db.write = write;
    check("Sign out removes the shifts, the copy and old backups, nothing else",
      ["shift-tracker", COPY_KEY, "shift-tracker-backup-v3", "shift-tracker-login", "other"].map(isShiftData), [true, true, true, false, false]);
  }

  { // Another tab or a sync saved in the meantime
    const { phone, laptop, later, syncAll } = await twoDevices();
    const old = phone.data;
    later();
    laptop.add("shifts", sampleShift("s2", "w1", { date: "2027-01-26" }));
    await syncAll();
    phone.save((data) => ({ ...data, shifts: [...data.shifts, sampleShift("s3", "w1", { date: "2027-01-27" })] }), old);
    check("Saving on an old page does not undo newer data", phone.shiftIds(), ["s1", "s2", "s3"]);
    later();
    laptop.remove("shifts", "s1");
    await syncAll();
    later();
    phone.save((data) => ({ ...data, shifts: data.shifts.map((shift) => ({ ...shift, breakMinutes: 7 })) }), old);
    await syncAll();
    check("Saving an open form for a shift that was deleted brings it back", laptop.shiftIds(), ["s1", "s2", "s3"]);
  }

  const problem = await findRandomProblem(1, 150);
  check("Random changes on two devices, 150 times", problem, null);
}

// ---------- Random changes ----------

function seededRandom(seed) { // the same numbers for the same seed (mulberry32)
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let value = Math.imul(state ^ (state >>> 15), 1 | state);
    value = (value + Math.imul(value ^ (value >>> 7), 61 | value)) ^ value;
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

// Returns null, or a text with the seed of the first run that went wrong.
async function findRandomProblem(first, last) {
  for (let seed = first; seed <= last; seed += 1) {
    try {
      const problem = await randomRun(seed);
      if (problem) return `Seed ${seed}: ${problem}`;
    } catch (error) {
      return `Seed ${seed}: ${error.stack ?? error}`;
    }
  }
  return null;
}

// Many adds, edits, deletes and offline moments, also while a sync is running.
// Keeps its own list of what the user did, without looking at the sync rules.
async function randomRun(seed) {
  const random = seededRandom(seed);
  const below = (count) => Math.floor(random() * count);
  const pick = (list) => list[below(list.length)];
  const world = { time: SYNC_START };
  const db = fakeDatabase(world);
  db.pageSize = pick([2, 5, 1000]);
  const NAMES = ["Example Cafe", "Example Bar", "Example Hotel", "Example Shop"];
  const lastAct = new Map(); // shift id: { time, slot } or { time, slot: null } if deleted
  const allSlots = new Map(); // slot: ids of all shifts that ever had it
  let count = 0;
  const newIdFor = (letter) => { count += 1; return `${letter}${below(1000)}-${count}`; };

  const devices = [0, 1].map(() => fakeDevice(world, db, sampleData([], [])));
  const nameOf = (data, id) => data.workplaces.find((place) => place.id === id)?.name.trim().toLowerCase();
  const slotOf = (data, shift) => [nameOf(data, shift.workplaceId), shift.date, shift.rosteredStart].join("|");
  const note = (data, shift) => {
    const slot = slotOf(data, shift);
    lastAct.set(shift.id, { time: world.time, slot });
    allSlots.set(slot, (allSlots.get(slot) ?? new Set()).add(shift.id));
  };
  // Before signing in there are no notes, so the data is saved as it is.
  const saveOn = (device, change) => {
    if (device.data.sync) device.save(change);
    else device.text = JSON.stringify(change(device.data));
  };
  const randomSlot = () => ({ date: `2027-02-0${1 + below(4)}`, rosteredStart: pick(["09:00", "13:00"]) });

  // One thing a user does. It follows the rules of the app: no two workplaces with
  // one name, no workplace deleted with shifts, never the same shift twice.
  const act = (device) => {
    world.time += 1 + below(90000);
    const { data } = device;
    const shift = pick(data.shifts);
    const place = pick(data.workplaces);
    const isFree = (candidate) => !data.shifts.some((other) => other.id !== candidate.id && slotOf(data, other) === slotOf(data, candidate));
    const kind = random();
    if (!place || kind < 0.08) {
      const name = pick(NAMES);
      if (data.workplaces.some((other) => nameKey(other) === nameKey({ name }))) return;
      const added = samplePlace(newIdFor("w"), random() < 0.3 ? ` ${name.toUpperCase()}` : name, { weekdayRate: 20 + below(20) });
      saveOn(device, (old) => ({ ...old, workplaces: [...old.workplaces, added] }));
    } else if (kind < 0.13) {
      if (!data.shifts.some(({ workplaceId }) => workplaceId === place.id)) saveOn(device, (old) => ({ ...old, workplaces: old.workplaces.filter(({ id }) => id !== place.id) }));
    } else if (kind < 0.18) {
      saveOn(device, (old) => ({ ...old, workplaces: old.workplaces.map((other) => (other.id === place.id ? { ...other, weekdayRate: 20 + below(20) } : other)) }));
    } else if (kind < 0.55 || !shift) {
      const added = sampleShift(newIdFor("s"), place.id, { ...randomSlot(), breakMinutes: below(60) });
      if (!isFree(added)) return;
      saveOn(device, (old) => ({ ...old, shifts: [...old.shifts, added] }));
      note(data, added);
    } else if (kind < 0.8) {
      const edited = { ...shift, breakMinutes: below(60), ...(random() < 0.5 && { ...randomSlot(), workplaceId: place.id }) };
      if (!isFree(edited) || JSON.stringify(edited) === JSON.stringify(shift)) return; // nothing changed
      saveOn(device, (old) => ({ ...old, shifts: old.shifts.map((other) => (other.id === shift.id ? edited : other)) }));
      note(data, edited);
    } else if (kind < 0.95) {
      saveOn(device, (old) => ({ ...old, shifts: old.shifts.filter(({ id }) => id !== shift.id) }));
      lastAct.set(shift.id, { time: world.time, slot: null });
    } else {
      saveOn(device, (old) => ({ ...old, limit: sampleLimit(below(100)) }));
    }
  };

  let isCalm = false; // at the end nothing goes wrong any more
  for (const device of devices) {
    device.trouble = async () => {
      for (let i = below(4); i > 0; i -= 1) await null; // mixes the two devices
      if (isCalm) return;
      if (random() < 0.08) act(pick(devices));
      if (random() < 0.06) throw new Error("No internet");
    };
  }
  const startIfNeeded = (device) => { if (!device.data.sync) device.start(); };

  for (let i = below(8); i > 0; i -= 1) act(pick(devices)); // before signing in
  for (let step = 0; step < 50; step += 1) {
    const device = pick(devices);
    const kind = random();
    if (kind < 0.6) act(device);
    else if (kind < 0.7) device.isOnline = !device.isOnline;
    else if (kind < 0.85) {
      startIfNeeded(device);
      await device.trySync({ isFull: random() < 0.2 });
    } else {
      devices.forEach(startIfNeeded);
      await Promise.all(devices.map((each) => each.trySync()));
    }
  }

  isCalm = true;
  for (const device of devices) {
    device.isOnline = true;
    startIfNeeded(device);
  }
  for (let round = 0; round < 4; round += 1) {
    for (const device of devices) {
      world.time += 1000;
      await device.sync();
    }
  }

  const [a, b] = devices.map(({ data }) => data);
  if (shownData(a) !== shownData(b)) return `the devices are different: ${shownData(a)} and ${shownData(b)}`;
  if (countWaiting(a) + countWaiting(b) > 0) return "something still waits";
  const live = new Map(a.shifts.map((shift) => [shift.id, shift]));
  if (new Set(a.shifts.map((shift) => slotOf(a, shift))).size !== live.size) return "a duplicate is left";
  if (new Set(a.workplaces.map(nameKey)).size !== a.workplaces.length) return "a workplace is there twice";
  for (const shift of live.values()) {
    if (!nameOf(a, shift.workplaceId)) return `shift ${shift.id} has no workplace`;
  }
  for (const [id, { slot }] of lastAct) {
    if (slot === null) {
      if (live.has(id)) return `shift ${id} was deleted but is there`;
    } else if (live.has(id)) {
      if (slotOf(a, live.get(id)) !== slot) return `shift ${id} is not as the user left it`;
    } else if (!a.shifts.some((shift) => slotOf(a, shift) === slot)) {
      // Gone without a twin: only fine if the user deleted or moved that twin.
      const wasMoved = [...allSlots.get(slot)].some((other) => other !== id && lastAct.get(other).slot !== slot);
      if (!wasMoved) return `shift ${id} (${slot}) disappeared`;
    }
  }
  return null;
}
