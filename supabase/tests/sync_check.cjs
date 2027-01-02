// Runs the real sync.js and supabase-js against a real Supabase that exists only
// during this run on GitHub. tests.html tests the rules, this tests the requests.
//   API_URL=… ANON_KEY=… node supabase/tests/sync_check.cjs
// With "no-names" it expects that the table for names cannot be used. With
// "markers" it also changes the database directly, as if 81 days went by.
const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const root = path.join(__dirname, "../..");
const load = (file) => fs.readFileSync(path.join(root, file), "utf8");
vm.runInThisContext(load("lib/supabase.js")); // makes the global supabase, as in a browser
const { createClient } = globalThis.supabase;
vm.runInThisContext(`${load("deleting.js")}
  globalThis.deleting = { deleteAccount, findDeletedOwner, createDeleteApi, readLogin };`);
const { deleteAccount, findDeletedOwner, createDeleteApi, readLogin } = globalThis.deleting;
vm.runInThisContext(`${load("sync.js")}
  globalThis.rules = { startSync, recordChanges, syncOnce, createSyncApi, countWaiting, isNameless };`);
const { isNameless, startSync, recordChanges, syncOnce, createSyncApi, countWaiting } = globalThis.rules;

const { API_URL, ANON_KEY } = process.env;
if (!/^http:\/\/(127\.0\.0\.1|localhost):/.test(API_URL ?? "")) throw new Error("Only for a local Supabase");

async function signUp(name) {
  const client = createClient(API_URL, ANON_KEY, { auth: { persistSession: false } });
  const { data, error } = await client.auth.signUp({ email: `${name}@example.com`, password: "only-for-this-run" });
  if (error) throw error;
  return { client, userId: data.user.id };
}

function createDevice({ client, userId }, start) {
  const device = {
    client,
    userId,
    data: startSync({ version: 5, workplaces: [], shifts: [], limit: null, ...start }, userId, Date.now()),
    store: {
      read: () => device.data,
      update: (change) => (device.data = change(structuredClone(device.data))),
    },
    save(changes) {
      device.data = recordChanges(device.data, device.data, { ...device.data, ...changes }, Date.now() + device.data.sync.offset);
    },
    asksName: () => isNameless({ api: createSyncApi(client, userId), store: device.store, userId }),
    sync: (options) => syncOnce({ api: createSyncApi(client, userId), store: device.store, userId, ...options }),
  };
  return device;
}

const workplace = {
  id: "w1", name: "Example Cafe", colour: "coral", weekdayRate: 30.55, saturdayRate: null, sundayRate: null,
  usualBreak: 30, usualTime: null,
};
const shifts = Array.from({ length: 1203 }, (_, i) => ({
  id: `s${i}`, workplaceId: "w1", date: new Date(Date.UTC(2020, 0, 1 + i)).toISOString().slice(0, 10),
  rosteredStart: "09:00", rosteredEnd: "15:00", breakMinutes: 30, rate: 30.55,
}));
const sorted = (list) => [...list].sort((a, b) => (a.id < b.id ? -1 : 1));

async function main() {
  const user = await signUp("one");
  const phone = createDevice(user, { workplaces: [workplace], shifts, limit: { isOn: true, hours: 48, ranges: [] } });
  const laptop = createDevice(user);

  assert.deepEqual(await phone.sync(), { refused: 0 });
  assert.equal(countWaiting(phone.data), 0);
  await laptop.sync();
  assert.deepEqual(sorted(laptop.data.shifts), sorted(phone.data.shifts));
  assert.deepEqual(laptop.data.workplaces, phone.data.workplaces);
  assert.deepEqual(laptop.data.limit, phone.data.limit);
  console.log("ok: 1203 shifts, the workplace and the limit arrive");

  const edit = (device, breakMinutes) => device.save({
    shifts: device.data.shifts.map((shift) => (shift.id === "s1" ? { ...shift, breakMinutes } : shift)),
  });
  edit(phone, 10); // older, but sent later
  await new Promise((resolve) => setTimeout(resolve, 50));
  edit(laptop, 20);
  laptop.save({ shifts: laptop.data.shifts.filter(({ id }) => id !== "s2") });
  await laptop.sync();
  await phone.sync();
  await laptop.sync({ isFull: true });
  for (const device of [phone, laptop]) {
    assert.equal(device.data.shifts.length, 1202);
    assert.equal(device.data.shifts.find(({ id }) => id === "s1").breakMinutes, 20);
    assert.equal(countWaiting(device.data), 0);
  }
  console.log("ok: edit and delete, the last change wins");

  assert.equal(await phone.asksName(), true);
  // 40 family emoji, and one letter with as many marks as the app allows
  const family = "\u{1F468}\u200D\u{1F469}\u200D\u{1F467}\u200D\u{1F466}";
  for (const name of ["Ana", family.repeat(40), `a${"\u0301".repeat(1999)}`]) {
    phone.save({ profile: { name } });
    assert.deepEqual(await phone.sync(), { refused: 0 });
    assert.equal(countWaiting(phone.data), 0);
    assert.equal(await laptop.asksName(), false);
    assert.equal(laptop.data.profile.name, name);
  }
  console.log("ok: the name arrives, also 40 family emoji, and the second device is not asked");

  phone.save({ shifts: [...phone.data.shifts, { ...shifts[0], id: "bad", date: "2028-01-01", rate: -5 }] });
  assert.deepEqual(await phone.sync(), { refused: 1 });
  assert.equal(countWaiting(phone.data), 1);
  console.log("ok: a refused shift stays on the device");

  const other = createDevice(await signUp("two"));
  await other.sync();
  assert.equal(other.data.shifts.length + other.data.workplaces.length, 0);
  assert.equal(other.data.profile, undefined);
  console.log("ok: another account sees nothing");

  await checkDeleting(user, phone, laptop, other);
}

async function checkDeleting(user, phone, laptop, other) {
  const api = createDeleteApi(user.client);
  const signedOut = createDeleteApi(createClient(API_URL, ANON_KEY, { auth: { persistSession: false } }));
  const tryDelete = (client) =>
    deleteAccount({ userId: user.userId, getLogin: () => readLogin(client), api: createDeleteApi(client) });

  other.save({ workplaces: [workplace], shifts: shifts.slice(0, 2), profile: { name: "Ben" } });
  assert.deepEqual(await other.sync(), { refused: 0 });
  await phone.sync();
  laptop.save({ shifts: [...laptop.data.shifts, { ...shifts[0], id: "unsent", date: "2019-12-01" }] });
  const laptopBefore = structuredClone(laptop.data);

  assert.equal(await findDeletedOwner(laptop.data, signedOut), null);
  await assert.rejects(signedOut.deleteAccount(ANON_KEY));
  assert.equal(await findDeletedOwner(laptop.data, signedOut), null);

  assert.equal(await tryDelete(user.client), true);
  assert.equal(await tryDelete(user.client), true); // as after a lost answer
  assert.equal(await api.isAccountDeleted(user.userId), true);
  assert.equal((await user.client.from("deleted_accounts").select()).data, null);
  for (const table of ["workplaces", "shifts", "settings", "profiles"]) {
    assert.deepEqual((await user.client.from(table).select()).data, []);
  }
  console.log("ok: the account and all its rows are gone");

  // The old login still works for a while, but it cannot bring anything back.
  await laptop.sync().catch(() => {});
  assert.deepEqual((await user.client.from("shifts").select()).data, []);
  assert.equal(laptop.data.shifts.length, laptopBefore.shifts.length);
  assert.equal(await findDeletedOwner(laptop.data, signedOut), user.userId); // also without a login
  console.log("ok: the other device learns it, until then it keeps its shifts");

  const again = await signUp("one"); // the same email
  assert.notEqual(again.userId, user.userId);
  const fresh = createDevice(again);
  await fresh.sync();
  assert.equal(fresh.data.shifts.length + fresh.data.workplaces.length, 0);
  fresh.save({ workplaces: [workplace] });
  await fresh.sync();
  assert.equal(await tryDelete(again.client), true); // a second try, with the newer login
  assert.equal(await tryDelete(user.client), true); // and with the old one
  assert.equal(await findDeletedOwner(fresh.data, signedOut), null);
  assert.equal((await again.client.from("workplaces").select()).data.length, 1);
  console.log("ok: a new account with the same email is empty, and a second try does not touch it");

  const copy = createDevice({ client: other.client, userId: other.userId });
  await copy.sync();
  assert.deepEqual(sorted(copy.data.shifts), sorted(shifts.slice(0, 2)));
  assert.equal(copy.data.profile.name, "Ben");
  console.log("ok: the other user keeps everything");
}

async function withoutNames() {
  const user = await signUp(`no-names-${Date.now()}`);
  const phone = createDevice(user, { workplaces: [workplace], shifts: shifts.slice(0, 3) });
  const laptop = createDevice(user);
  assert.equal(await phone.asksName(), false);
  phone.save({ profile: { name: "Ana" } });
  assert.deepEqual(await phone.sync(), { refused: 1 });
  await laptop.sync();
  assert.equal(laptop.data.shifts.length, 3);
  assert.equal(laptop.data.sync.hasNames, false);
  console.log("ok: the shifts sync without names");
}

// Runs SQL as the owner of the tables, in the database of this run.
function database(sql) {
  const container = execFileSync("docker", ["ps", "--quiet", "--filter", "name=supabase_db_"]).toString().trim();
  return execFileSync("docker", ["exec", container, "psql", "-U", "postgres", "-v", "ON_ERROR_STOP=1", "-qtA", "-c", sql]).toString().trim();
}

// The job really runs here, by the schedule of the database.
async function checkMarkers() {
  const user = await signUp(`markers-${Date.now()}`);
  const place = { ...workplace, id: "w2", name: "Example Bar" };
  const some = [...shifts.slice(0, 2), { ...shifts[2], workplaceId: "w2" }, { ...shifts[3], workplaceId: "w2" }];
  const phone = createDevice(user, { workplaces: [workplace, place], shifts: some });
  const [laptop, late, editor] = [1, 2, 3].map(() => createDevice(user));
  await phone.sync();
  for (const device of [laptop, late, editor]) await device.sync();

  phone.save({ shifts: some.slice(0, 2) });
  phone.save({ workplaces: [workplace] });
  await new Promise((resolve) => setTimeout(resolve, 10)); // so the next changes are newer
  late.save({ shifts: some.filter(({ id }) => id !== "s2") }); // deleted there too, a little later
  editor.save({ shifts: some.map((shift) => (shift.id === "s3" ? { ...shift, rate: 44 } : shift)) });
  assert.deepEqual(await phone.sync(), { refused: 0 });

  database(`alter table public.shifts disable trigger set_updated_at;
    alter table public.workplaces disable trigger set_updated_at;
    update public.shifts set deleted_at = deleted_at - interval '81 days' where deleted_at is not null;
    update public.workplaces set deleted_at = deleted_at - interval '81 days' where deleted_at is not null;
    alter table public.shifts enable trigger set_updated_at;
    alter table public.workplaces enable trigger set_updated_at;`);
  assert.equal(database("select oldest_days from private.deletion_status()"), "81");
  database("select cron.alter_job(jobid, schedule := '1 seconds') from cron.job where jobname = 'empty-old-deletions'");
  let status = "";
  for (let i = 0; i < 20 && !status.startsWith("succeeded"); i += 1) {
    await new Promise((resolve) => setTimeout(resolve, 1000));
    status = database("select status || ' ' || coalesce(oldest_days, 0) from private.deletion_status() where status = 'succeeded'");
  }
  assert.equal(status, "succeeded 0");
  database("select cron.alter_job(jobid, schedule := '17 16 * * *') from cron.job where jobname = 'empty-old-deletions'");
  const rowOf = async (table, id) => (await user.client.from(table).select().eq("id", id)).data[0];
  const isEmpty = async (table, id) => Object.entries(await rowOf(table, id))
    .every(([name, value]) => (["user_id", "id", "changed_at", "updated_at", "deleted_at"].includes(name) ? value !== null : value === null));
  assert.deepEqual([await isEmpty("shifts", "s2"), await isEmpty("shifts", "s3"), await isEmpty("workplaces", "w2")], [true, true, true]);
  console.log("ok: the daily job ran by itself and emptied what was deleted 81 days ago");

  assert.notEqual((await user.client.rpc("empty_old_deletions")).error, null);
  assert.notEqual((await user.client.schema("private").rpc("empty_old_deletions")).error, null);
  const { changed_at, updated_at, deleted_at } = await rowOf("shifts", "s2");
  const empty = { workplace_id: null, date: null, rostered_start: null, rostered_end: null, break_minutes: null, rate: null };
  const active = await user.client.from("shifts").update({ ...empty }).eq("id", "s0").select();
  assert.equal(active.error?.code, "23514");
  console.log("ok: the app cannot run the job or empty a shift");

  await laptop.sync();
  assert.deepEqual(sorted(laptop.data.shifts), sorted(some.slice(0, 2)));
  assert.deepEqual(laptop.data.workplaces, [workplace]);
  assert.equal(laptop.data.sync.formerPlaces.w2.item.name, "Example Bar");
  console.log("ok: a device that was away removes what was deleted, and nothing else");

  assert.deepEqual(await late.sync(), { refused: 0 });
  assert.equal(countWaiting(late.data), 0);
  const marker = await rowOf("shifts", "s2");
  assert.equal(await isEmpty("shifts", "s2"), true);
  assert.equal(marker.deleted_at, deleted_at);
  assert.ok(marker.changed_at > changed_at && marker.updated_at > updated_at);
  console.log("ok: a late deletion leaves the marker empty");

  assert.deepEqual(await editor.sync(), { refused: 0 });
  for (const device of [phone, laptop]) await device.sync();
  for (const device of [editor, phone, laptop]) {
    assert.deepEqual(sorted(device.data.shifts), sorted([...some.slice(0, 2), { ...some[3], rate: 44 }]));
    assert.deepEqual(sorted(device.data.workplaces), sorted([workplace, place]));
  }
  console.log("ok: a newer edit brings the shift and its workplace back, complete");
}

const checks = { "no-names": withoutNames, markers: checkMarkers };
(checks[process.argv[2]] ?? main)().catch((error) => {
  console.error(error);
  process.exit(1);
});
