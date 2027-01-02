// Rules for syncing between the devices of one user. Nothing here touches the
// page: the storage, the clock and Supabase come from outside, so tests can use
// fake ones. sync-screen.js connects it to the app.
//
// How no shift gets lost:
// - The device saves first. The saved data and its "not sent yet" marks are one
//   text in the storage, so they can never get separated.
// - A mark goes away only when the change is read back from the database.
// - An item leaves the device only if its online row has deleted_at. A missing row
//   or a bad answer never removes anything.
//
// 80 days after a deletion the database empties the row. What is left is a marker:
// the ids and the times. It still says "deleted", also to a device that was away.

const COPY_KEY = "shift-tracker-before-sync"; // the data from before the first sync
const ROWS_PER_REQUEST = 500;
const READ_AGAIN = 5 * 60 * 1000; // rows can become visible a little late
const MOST_ROUNDS = 6;
const ONE_DAY = 24 * 60 * 60 * 1000;
const KEEP_COPIES = 30 * ONE_DAY; // the copy and the old backups, see canRemoveCopies
const KEEP_FORMER_PLACES = 90 * ONE_DAY;

// Workplaces come first when sending, because a shift needs its workplace. They
// come last when reading, so a new shift never arrives without its workplace.
const SYNC_TABLES = ["workplaces", "shifts", "settings", "profiles"];
const SHIFT_TABLES = ["workplaces", "shifts", "settings"]; // the shifts never wait for the name
// These have one row per user, so the row has no id. This is the id of the item here.
const ONLY_ITEM = { settings: "limit", profiles: "name" };
const idOf = (table, row) => ONLY_ITEM[table] ?? row.id;

// Why an item waits. No mark: this version was read back from the database.
const NEVER_SENT = 1;
const MAYBE_SENT = 2; // sent, but not read back yet
const CHANGED = 3; // it is online, but with an older version

// ---------- Saved data with the notes for syncing ----------

// data.sync holds, for each table:
// times: when the user made the version on this device, by id
// waiting: why an item is not proven online, by id
// gone: deleted items that the database does not know about yet
// cursors: how far this device has read
// formerPlaces: deleted workplaces, for shifts that still point to them
// hasNames: false if the database has no usable table for names, undefined before
//   this was asked
// copiesSince: when the first sync finished, null before that
// offset: how much the clock of the database is ahead of this device
const perTable = (value) => Object.fromEntries(SYNC_TABLES.map((table) => [table, value()]));
const emptySync = (userId) => ({
  userId,
  times: perTable(() => ({})),
  waiting: perTable(() => ({})),
  gone: perTable(() => ({})),
  cursors: perTable(() => null),
  formerPlaces: {},
  copiesSince: null,
  offset: 0,
  isComplete: false, // true after everything was read once
});

// Devices that synced before names existed have no notes about them yet.
function completeNotes(sync) {
  const empty = emptySync(sync.userId);
  for (const part of ["times", "waiting", "gone", "cursors"]) sync[part] = { ...empty[part], ...sync[part] };
  return sync;
}

function itemsOf(data, table) {
  const only = { settings: data.limit, profiles: data.profile };
  if (table in only) return new Map(only[table] ? [[ONLY_ITEM[table], only[table]]] : []);
  return new Map(data[table].map((item) => [item.id, item]));
}

// Calls change with a copy that is easy to edit, and returns the new data. The
// old data stays as it is.
function editData(data, change) {
  const draft = {
    sync: completeNotes(structuredClone(data.sync)),
    items: Object.fromEntries(SYNC_TABLES.map((table) => [table, itemsOf(data, table)])),
  };
  change(draft);
  return {
    ...data,
    workplaces: [...draft.items.workplaces.values()],
    shifts: [...draft.items.shifts.values()],
    limit: draft.items.settings.get(ONLY_ITEM.settings) ?? null,
    profile: draft.items.profiles.get(ONLY_ITEM.profiles), // undefined is not saved
    sync: draft.sync,
  };
}

// Puts a change in the draft and marks it. item is null if it was deleted.
function putItem({ sync, items }, table, id, item, time) {
  const [times, waiting, gone] = [sync.times[table], sync.waiting[table], sync.gone[table]];
  const old = items[table].get(id) ?? gone[id];
  waiting[id] ??= times[id] === undefined ? NEVER_SENT : CHANGED;
  times[id] = time;
  if (item) {
    items[table].set(id, item);
    delete gone[id];
    if (table === "workplaces") delete sync.formerPlaces[id];
    return;
  }
  items[table].delete(id);
  if (table === "workplaces") sync.formerPlaces[id] = { item: old, time };
  // The database refuses a shift without its workplace, also a deleted shift.
  const isNeeded = table === "workplaces" && Object.values(sync.gone.shifts).some((shift) => shift.workplaceId === id);
  if (waiting[id] === NEVER_SENT && !isNeeded) { // nobody else knows about it
    delete waiting[id];
    delete times[id];
  } else {
    gone[id] = old;
  }
}

// What the user does is at least 2 ms newer than the version they saw, also if the
// clock is slow. Combining adds only 1 ms, so the user always wins from that.
const timeOfUser = ({ sync }, table, id, now) => Math.max(now, (sync.times[table][id] ?? 0) + 2);
const timeOfCombining = ({ sync }, table, id) => (sync.times[table][id] ?? 0) + 1;

// Puts what changed between before and after into the saved data. saved can be
// newer than before, because another tab or a sync may have saved in the meantime.
function recordChanges(saved, before, after, now) {
  return editData(saved, (draft) => {
    for (const table of SYNC_TABLES) {
      const [old, changed] = [itemsOf(before, table), itemsOf(after, table)];
      for (const [id, item] of changed) {
        if (JSON.stringify(item) === JSON.stringify(old.get(id))) continue;
        putItem(draft, table, id, item, timeOfUser(draft, table, id, now));
      }
      if (table in ONLY_ITEM) continue; // a limit can be off and a name changed, never deleted
      for (const id of old.keys()) {
        if (changed.has(id) || !draft.items[table].has(id)) continue;
        putItem(draft, table, id, null, timeOfUser(draft, table, id, now));
      }
    }
  });
}

// A name alone does not count: then another account may use this device.
const hasContent = (data) => Boolean(data)
  && (data.workplaces.length > 0 || data.shifts.length > 0 || Boolean(data.limit) || countWaiting(data, SHIFT_TABLES) > 0);

const isOfAnotherUser = (data, userId) =>
  Boolean(data?.sync) && data.sync.userId !== userId && hasContent(data);

// How many changes are not proven online.
const countWaiting = (data, tables = SYNC_TABLES) => (data?.sync
  ? tables.reduce((count, table) => count + Object.keys(data.sync.waiting[table] ?? {}).length, 0)
  : 0);

// The data of a device that signs in for the first time. Everything waits. The
// limit gets a very old time, so one that is already online wins. A name that is
// here belongs to an earlier account.
function startSync(data, userId, now) {
  return editData({ ...data, profile: undefined, sync: emptySync(userId) }, (draft) => {
    for (const table of SYNC_TABLES) {
      for (const [id, item] of draft.items[table]) putItem(draft, table, id, item, table === "settings" ? 1 : now);
    }
  });
}

// Marks items without notes, in case something saved them without these rules.
function addMissingNotes(draft, now) {
  for (const table of SYNC_TABLES) {
    for (const [id, item] of draft.items[table]) {
      if (draft.sync.times[table][id] === undefined) putItem(draft, table, id, item, now);
    }
  }
}

// ---------- Rows of the database ----------

const isText = (value) => typeof value === "string" && value !== "";
const isNumber = (value) => typeof value === "number" && Number.isFinite(value);
const isEmptyOr = (test) => (value) => value === null || test(value);
const isClock = (value) => /^([01]\d|2[0-3]):[0-5]\d$/.test(value);

const COLUMNS = {
  workplaces: {
    name: isText, colour: isText, weekday_rate: isNumber, saturday_rate: isEmptyOr(isNumber),
    sunday_rate: isEmptyOr(isNumber), usual_break: isEmptyOr(isNumber), usual_time: isEmptyOr(isText),
  },
  shifts: {
    workplace_id: isText, date: (value) => /^\d{4}-\d\d-\d\d$/.test(value), rostered_start: isClock,
    rostered_end: isClock, actual_start: isEmptyOr(isClock), actual_end: isEmptyOr(isClock),
    break_minutes: isNumber, rate: isNumber,
  },
  settings: {
    limit_is_on: isEmptyOr((value) => typeof value === "boolean"), limit_hours: isEmptyOr(isNumber),
    limit_ranges: Array.isArray,
  },
  profiles: { name: isText },
};
const columnsToRead = (table) => [
  "user_id", ...(table in ONLY_ITEM ? [] : ["id"]), ...Object.keys(COLUMNS[table]),
  "changed_at", "updated_at", "deleted_at",
].join(",");

function toColumns(table, item) {
  if (table === "workplaces") {
    return {
      name: item.name, colour: item.colour, weekday_rate: item.weekdayRate,
      saturday_rate: item.saturdayRate ?? null, sunday_rate: item.sundayRate ?? null,
      usual_break: item.usualBreak ?? null, usual_time: item.usualTime || null,
    };
  }
  if (table === "shifts") {
    return {
      workplace_id: item.workplaceId, date: item.date, rostered_start: item.rosteredStart,
      rostered_end: item.rosteredEnd, actual_start: item.actualStart || null,
      actual_end: item.actualEnd || null, break_minutes: item.breakMinutes, rate: item.rate,
    };
  }
  if (table === "profiles") return { name: item.name };
  return { limit_is_on: item.isOn, limit_hours: item.hours ?? null, limit_ranges: item.ranges ?? [] };
}

function fromRow(table, row) {
  if (table === "workplaces") {
    return {
      id: row.id, name: row.name, colour: row.colour, weekdayRate: row.weekday_rate,
      saturdayRate: row.saturday_rate, sundayRate: row.sunday_rate,
      usualBreak: row.usual_break, usualTime: row.usual_time,
    };
  }
  if (table === "shifts") {
    return {
      id: row.id, workplaceId: row.workplace_id, date: row.date,
      rosteredStart: row.rostered_start, rosteredEnd: row.rostered_end,
      breakMinutes: row.break_minutes, rate: row.rate,
      ...(row.actual_start && { actualStart: row.actual_start }), // only older shifts have these
      ...(row.actual_end && { actualEnd: row.actual_end }),
    };
  }
  if (table === "profiles") return { name: row.name };
  return { isOn: row.limit_is_on, hours: row.limit_hours, ranges: row.limit_ranges };
}

// True if only the marker of something deleted is left. Never for an active row.
const isMarker = (table, row) => !(table in ONLY_ITEM) && isText(row.deleted_at)
  && Object.keys(COLUMNS[table]).every((name) => row[name] === null);

// Throws if one row is not as expected. Then nothing of the answer is used.
function checkRows(rows, table, userId) {
  const isFine = (row) => row?.user_id === userId
    && (table in ONLY_ITEM || isText(row.id))
    && (isMarker(table, row) || Object.entries(COLUMNS[table]).every(([name, test]) => test(row[name])))
    && Number.isFinite(Date.parse(row.changed_at)) && Number.isFinite(Date.parse(row.updated_at))
    && (row.deleted_at === null || isText(row.deleted_at));
  if (!Array.isArray(rows) || !rows.every(isFine)) {
    throw Object.assign(new Error("Unexpected answer"), { isBadAnswer: true });
  }
  return rows;
}

// The rows of everything that waits, also of deleted items.
function rowsToSend({ sync, ...data }, table) {
  const items = itemsOf(data, table);
  return Object.keys(sync.waiting[table]).map((id) => {
    const item = items.get(id);
    const changedAt = new Date(sync.times[table][id]).toISOString();
    return {
      user_id: sync.userId,
      ...(!(table in ONLY_ITEM) && { id }),
      ...toColumns(table, item ?? sync.gone[table][id]),
      changed_at: changedAt,
      deleted_at: item ? null : changedAt,
    };
  });
}

// Just before sending. A time in the future becomes the time of the database here
// too, so sending the same change twice gives the same result.
function markSending({ sync }, now) {
  for (const table of SYNC_TABLES) {
    for (const [id, why] of Object.entries(sync.waiting[table])) {
      sync.times[table][id] = Math.min(sync.times[table][id], now);
      if (why === NEVER_SENT) sync.waiting[table][id] = MAYBE_SENT;
    }
  }
}

// ---------- Reading ----------

// Puts online rows in the draft. rows has a list for each table that was read.
// isFull means that rows holds everything that is online.
function applyRows(draft, rows, isFull) {
  const { sync, items } = draft;
  for (const table of Object.keys(rows)) {
    const [times, waiting, gone] = [sync.times[table], sync.waiting[table], sync.gone[table]];
    for (const row of rows[table]) {
      const id = idOf(table, row);
      const time = Date.parse(row.changed_at);
      if (table === "settings" && row.limit_is_on === null) continue; // never set up
      if (time < times[id]) { // this device has a newer version, and keeps its mark
        waiting[id] = CHANGED;
        continue;
      }
      delete waiting[id];
      delete gone[id];
      if (row.deleted_at !== null) {
        if (table === "workplaces") {
          // A marker has no content. What this device still knows is better.
          const former = isMarker(table, row) ? items[table].get(id) ?? sync.formerPlaces[id]?.item : fromRow(table, row);
          if (former) sync.formerPlaces[id] = { item: former, time };
        }
        items[table].delete(id);
        delete times[id];
      } else {
        items[table].set(id, { ...items[table].get(id), ...fromRow(table, row) });
        times[id] = time;
        if (table === "workplaces") delete sync.formerPlaces[id];
      }
    }
    if (!isFull) continue;
    // Something on this device is not online after all: send it again, never remove it.
    const online = new Set(rows[table].map((row) => idOf(table, row)));
    for (const id of items[table].keys()) {
      if (!online.has(id)) waiting[id] ??= MAYBE_SENT;
    }
  }
}

// Reads all rows of a table after the cursor, page by page until an empty one. The
// database decides how long a page is.
async function readTable(api, table, cursor, userId) {
  const rows = [];
  let after = cursor && !(table in ONLY_ITEM) && { at: new Date(Date.parse(cursor) - READ_AGAIN).toISOString(), id: "" };
  while (true) {
    const page = checkRows(await api.read(table, after), table, userId);
    rows.push(...page);
    if (page.length === 0 || table in ONLY_ITEM) break;
    const last = { at: page.at(-1).updated_at, id: page.at(-1).id };
    if (last.at === after?.at && last.id === after?.id) throw new Error("Unexpected answer");
    after = last;
  }
  return rows;
}

// The table for names is allowed to fail, because shifts are more important. rows
// is null if it cannot be used now. hasNames is false if there is no such table or
// if it refuses this user. Throws if there is no answer.
async function readNames(api, userId) {
  try {
    return { rows: await readTable(api, "profiles", null, userId), hasNames: true };
  } catch (error) {
    if (error.isNotAllowed) return { rows: null, hasNames: false };
    if (error.isBadAnswer) return { rows: null, hasNames: undefined };
    throw error;
  }
}

function applyNames(draft, { rows, hasNames }) {
  if (hasNames !== undefined) draft.sync.hasNames = hasNames;
  if (rows) applyRows(draft, { profiles: rows }, true);
}

// Asks only for the name. Returns true if it is certain that the account has none.
async function isNameless({ api, store, userId }) {
  const names = await readNames(api, userId);
  const data = store.update((old) => {
    if (old?.sync?.userId !== userId) throw new Error("Signed out");
    return editData(old, (draft) => applyNames(draft, names));
  });
  return names.rows !== null && !data.profile;
}

// ---------- Combining ----------

const nameKey = ({ name }) => name.trim().toLowerCase();
const shiftKey = ({ workplaceId, date, rosteredStart, rosteredEnd }) =>
  [workplaceId, date, rosteredStart, rosteredEnd].join("|");

// Finds duplicates and calls merge(keep, other) for each one that can go.
//
// Every device has to keep the same one, or both could be deleted. So the choice
// uses only what all devices can see: items that are proven online, and of those
// the one with the smallest id. If one of the group is still on its way, all of
// them wait for the next round. An item that was never sent can go without
// telling anybody. Deleted items are not in draft.items, so they never count.
function mergeDuplicates({ sync, items }, table, keyOf, merge) {
  const groups = new Map();
  for (const [id, item] of items[table]) groups.set(keyOf(item), [...(groups.get(keyOf(item)) ?? []), id]);
  for (const ids of groups.values()) {
    if (ids.length === 1) continue;
    ids.sort();
    const why = (id) => sync.waiting[table][id];
    const online = ids.filter((id) => why(id) === undefined);
    if (online.length === 0 || ids.some((id) => why(id) === MAYBE_SENT || why(id) === CHANGED)) continue;
    for (const id of ids) {
      if (id !== online[0]) merge(online[0], id);
    }
  }
}

function combine(draft) {
  const { sync, items } = draft;
  const moveShift = (id, shift, workplaceId) =>
    putItem(draft, "shifts", id, { ...shift, workplaceId }, timeOfCombining(draft, "shifts", id));

  mergeDuplicates(draft, "workplaces", nameKey, (keep, other) => {
    for (const [id, shift] of items.shifts) {
      if (shift.workplaceId === other) moveShift(id, shift, keep);
    }
    for (const shift of Object.values(sync.gone.shifts)) {
      if (shift.workplaceId === other) shift.workplaceId = keep;
    }
    putItem(draft, "workplaces", other, null, timeOfCombining(draft, "workplaces", other));
  });

  // A shift from another device can point to a workplace that was deleted or
  // combined here. It goes to the one with the same name, or its workplace returns.
  for (const [id, shift] of items.shifts) {
    const former = sync.formerPlaces[shift.workplaceId];
    if (items.workplaces.has(shift.workplaceId) || !former) continue;
    const same = [...items.workplaces.values()]
      .filter((place) => nameKey(place) === nameKey(former.item))
      .map((place) => place.id).sort()[0];
    if (same) moveShift(id, shift, same);
    else putItem(draft, "workplaces", shift.workplaceId, former.item, former.time + 1);
  }

  mergeDuplicates(draft, "shifts", shiftKey, (keep, other) =>
    putItem(draft, "shifts", other, null, timeOfCombining(draft, "shifts", other)));
}

// ---------- Old copies on this device ----------

// A deleted workplace is only kept for shifts that still point to it. A device that
// was away has its own copy, and sends it together with such a shift.
function forgetFormerPlaces({ sync, items }, now) {
  const needed = new Set([...items.shifts.values(), ...Object.values(sync.gone.shifts)].map((shift) => shift.workplaceId));
  for (const [id, { time }] of Object.entries(sync.formerPlaces)) {
    if (!needed.has(id) && now - time > KEEP_FORMER_PLACES) delete sync.formerPlaces[id];
  }
}

// The copy from before the first sync and the old backups can have shifts that were
// deleted later. They can go 30 days after the first sync finished, if every shift
// is proven online. Never without an account. now is the time of the database.
const canRemoveCopies = (data, now) => Boolean(data?.sync?.isComplete)
  && Number.isFinite(data.sync.copiesSince) && now - data.sync.copiesSince > KEEP_COPIES
  && countWaiting(data, SHIFT_TABLES) === 0;

// ---------- Syncing ----------

// A deleted item that was refused and never seen online is not there, so there is
// nothing to delete.
function forgetRefusedDeletions({ sync }, table, rows) {
  for (const { id, changed_at: changedAt } of rows) {
    const isSame = sync.times[table][id] === Date.parse(changedAt);
    if (!isSame || !sync.gone[table][id] || sync.waiting[table][id] !== MAYBE_SENT) continue;
    delete sync.gone[table][id];
    delete sync.waiting[table][id];
    delete sync.times[table][id];
  }
}

// How much the clock of the database is ahead. It was read at some moment between
// asking and getting the answer. If the clock of the device fits in there, it is
// fine: a slow answer must not change the order of what the user did.
function clockOffset(online, asked, answered) {
  if (online < asked) return online - asked;
  return Math.max(0, online - answered);
}

// Sends rows in parts. If the database refuses a part, it is sent again in halves,
// so one bad row does not stop the others. Returns the rows that were refused.
async function sendRows(api, table, rows) {
  const refused = [];
  for (let start = 0; start < rows.length; start += ROWS_PER_REQUEST) {
    const part = rows.slice(start, start + ROWS_PER_REQUEST);
    try {
      await api.write(table, part);
    } catch (error) {
      if (table === "profiles" && error.isNotAllowed) return rows;
      if (!error.isRefused) throw error;
      const half = Math.ceil(part.length / 2);
      if (part.length === 1) refused.push(part[0]);
      else refused.push(...await sendRows(api, table, part.slice(0, half)), ...await sendRows(api, table, part.slice(half)));
    }
  }
  return refused;
}

// Reads, combines, sends, and reads again to prove it. Throws if it could not
// finish; then the marks are still there for the next time.
// store.update(change) reads the saved data, calls change with it and saves the
// result in one go. isFull reads everything again. Returns { refused }, a number.
async function syncOnce({ api, store, userId, now = Date.now, isFull = false }) {
  // The user may have signed out while this was waiting for an answer.
  const update = (change) => store.update((data) => {
    if (data?.sync?.userId !== userId) throw new Error("Signed out");
    return editData(data, change);
  });
  const asked = now();
  const offset = clockOffset(Date.parse(await api.serverTime()), asked, now());
  if (!Number.isFinite(offset)) throw new Error("Unexpected answer");
  const onlineNow = () => now() + offset;
  update((draft) => {
    draft.sync.offset = offset;
    addMissingNotes(draft, onlineNow());
  });

  const refused = new Map(); // table and id: the refused version
  const isRefused = (table, row) => refused.get(`${table} ${idOf(table, row)}`) === row.changed_at;
  const waitingRows = (data, table) => rowsToSend(data, table).filter((row) => !isRefused(table, row));

  for (let round = 1; ; round += 1) {
    const { cursors, isComplete } = store.read().sync;
    const readsAll = !isComplete || (isFull && round === 1);
    const rows = {};
    const names = await readNames(api, userId);
    for (const table of ["shifts", "workplaces", "settings"]) {
      rows[table] = await readTable(api, table, readsAll ? null : cursors[table], userId);
    }
    const data = update((draft) => {
      applyRows(draft, rows, readsAll);
      applyNames(draft, names);
      for (const table of SHIFT_TABLES) draft.sync.cursors[table] = rows[table].at(-1)?.updated_at ?? draft.sync.cursors[table];
      draft.sync.isComplete = true;
      combine(draft);
    });
    const tables = names.rows ? SYNC_TABLES : SHIFT_TABLES;
    if (round === MOST_ROUNDS || tables.every((table) => waitingRows(data, table).length === 0)) {
      if (names.hasNames === false) for (const row of waitingRows(data, "profiles")) refused.set("profiles", row.changed_at);
      break;
    }

    const sending = update((draft) => markSending(draft, onlineNow()));
    for (const table of tables) {
      const rows = await sendRows(api, table, waitingRows(sending, table));
      if (rows.length === 0) continue;
      for (const row of rows) refused.set(`${table} ${idOf(table, row)}`, row.changed_at);
      update((draft) => forgetRefusedDeletions(draft, table, rows));
    }
  }
  update((draft) => {
    draft.sync.copiesSince ??= onlineNow();
    forgetFormerPlaces(draft, onlineNow());
  });
  return { refused: refused.size };
}

// ---------- Signing out ----------

// Everything about shifts on this device, also the old backups and the copy.
const isShiftData = (key) =>
  key === "shift-tracker" || key === COPY_KEY || key.startsWith("shift-tracker-backup-v");

const isOldCopy = (key) => isShiftData(key) && key !== "shift-tracker";

// Sends what waits, then asks. Returns true if the data can go from this device.
async function askToLeave({ countUnsent, send, ask }) {
  const question = { title: "Sign out?", no: "Stay signed in" };
  if (countUnsent() > 0) await send();
  if (countUnsent() === 0) {
    const text = "Your shifts stay online. They will be removed from this device.";
    if (!await ask({ ...question, text, yes: "Sign out" })) return false;
    await send({ isFull: true }); // compares everything once more
    if (countUnsent() === 0) return true;
  }
  const count = countUnsent();
  return ask({
    ...question,
    text: count === 1
      ? "1 change is not online yet. If you sign out now, you lose it."
      : `${count} changes are not online yet. If you sign out now, you lose them.`,
    yes: "Sign out anyway",
    main: "no",
  });
}

// ---------- Supabase ----------

// The requests that syncOnce needs, made with supabase-js.
function createSyncApi(client, userId) {
  const answer = ({ data, error, status }) => {
    if (!error) return data;
    // 22 and 23: a value or a rule of a table. Any other error is about everything.
    throw Object.assign(new Error("Request failed"), {
      isRefused: status >= 400 && status < 500 && /^2[23]/.test(error.code ?? ""),
      // PGRST20 and 42: the table or a column is not there, or no right to use it
      isNotAllowed: status >= 400 && status < 500 && /^(PGRST20|42)/.test(error.code ?? ""),
    });
  };
  return {
    serverTime: async () => answer(await client.rpc("server_time")),
    async read(table, after) {
      let request = client.from(table).select(columnsToRead(table)).eq("user_id", userId);
      if (table in ONLY_ITEM) return answer(await request);
      if (after) request = request.or(`updated_at.gt."${after.at}",and(updated_at.eq."${after.at}",id.gt."${after.id}")`);
      return answer(await request.order("updated_at").order("id"));
    },
    async write(table, rows) {
      const onConflict = table in ONLY_ITEM ? "user_id" : "user_id,id";
      answer(await client.from(table).upsert(rows, { onConflict }));
    },
  };
}
