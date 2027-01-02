// Opens tests.html in a real Chrome, waits for all tests, and then runs random sync
// tests. The job "app" runs it on every PR. It needs no packages, only Node and Chrome.
//   CHROME=/path/to/chrome node .github/app_tests.mjs
// To repeat a run: DATE=2027-05-12T12:00 (time in Sydney) and FIRST_SEED=4000.
import { spawn } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { extname, join, normalize } from "node:path";

// Every place with check(...) must run at least once, or a test was silently skipped.
// These are the only exceptions. Adding one is a choice to explain in the PR.
const MAY_NOT_RUN = {
  "The sign-in tests can run": "only runs when the sign-in tests stop with an error",
  "The sync tests can run": "only runs when the sync tests stop with an error",
  "The layout tests can run": "only runs when the layout tests stop with an error",
  "The file versions can be checked": "only runs when the versions cannot be read",
};

const ZONE = "Australia/Sydney";
const SEEDS = 3000;
const TESTS_MAX_SECONDS = 120;
const SEEDS_MAX_SECONDS = 120;
process.env.TZ = ZONE; // also for Chrome, which starts from here

const root = join(import.meta.dirname, "..");
const { CHROME, DATE, FIRST_SEED, GITHUB_RUN_NUMBER, CI } = process.env;
const problems = [];
const report = (text) => {
  problems.push(text);
  // GitHub shows a line with ::error:: in red, and %0A is a new line in it.
  console.log(CI ? `::error::${text.replaceAll("%", "%25").replaceAll("\n", "%0A")}` : `ERROR: ${text}`);
};
const wait = (seconds) => new Promise((resolve) => setTimeout(resolve, seconds * 1000));
const within = (seconds, promise, message) => Promise.race([
  promise,
  wait(seconds).then(() => { throw new Error(message); }),
]);

// ---------- The files of the app, only on this computer ----------

const TYPES = {
  ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml",
  ".png": "image/png", ".woff2": "font/woff2", ".webmanifest": "application/manifest+json",
};

function serveFiles() {
  const server = createServer((request, response) => {
    const path = decodeURIComponent(new URL(request.url, "http://localhost").pathname);
    if (path === "/favicon.ico") return response.writeHead(204).end(); // Chrome always asks for it
    try {
      const file = readFileSync(join(root, normalize(path)));
      response.writeHead(200, { "Content-Type": TYPES[extname(path)] ?? "application/octet-stream" }).end(file);
    } catch {
      report(`File not found: ${path}`);
      response.writeHead(404).end();
    }
  });
  return new Promise((resolve) => { server.listen(0, "127.0.0.1", () => resolve(server)); });
}

// ---------- Chrome ----------

async function startChrome(profile) {
  const chrome = spawn(CHROME, [
    "--headless=new", "--no-first-run", "--disable-gpu", "--window-size=1400,900",
    `--user-data-dir=${profile}`, "--remote-debugging-port=0",
    "--hide-scrollbars", // on Linux they take 15px of the page, on a phone and a Mac they do not
    "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1", // no internet
    ...(CI ? ["--no-sandbox"] : []), // GitHub's computer does not allow it, and we only open our own page
    "about:blank",
  ], { stdio: ["ignore", "ignore", "pipe"] });
  let log = "";
  const port = await within(30, new Promise((resolve, reject) => {
    chrome.stderr.on("data", (data) => {
      log += data;
      const found = log.match(/DevTools listening on ws:\/\/127\.0\.0\.1:(\d+)/);
      if (found) resolve(found[1]);
    });
    chrome.on("error", reject);
    chrome.on("exit", (code) => reject(new Error(`Chrome stopped with code ${code}`)));
  }), "Chrome did not answer").catch((error) => {
    chrome.kill();
    throw new Error(`Chrome did not start. This is a problem with Chrome, not with the app.\n${error.message}\n${log.slice(-1500)}`);
  });
  return { chrome, port };
}

// Sends commands to the page and passes its events to onEvent.
async function connect(port, onEvent) {
  const pages = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
  const socket = new WebSocket(pages.find((page) => page.type === "page").webSocketDebuggerUrl);
  const waiting = new Map();
  let lost;
  const stopped = new Promise((resolve, reject) => { lost = reject; });
  stopped.catch(() => {});
  socket.onclose = () => lost(new Error("Chrome stopped before the tests were done."));
  await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject; });
  socket.onmessage = ({ data }) => {
    const message = JSON.parse(data);
    if (!message.id) {
      if (message.method === "Inspector.targetCrashed") lost(new Error("The page crashed."));
      return onEvent(message);
    }
    const { resolve, reject } = waiting.get(message.id);
    waiting.delete(message.id);
    if (message.error) reject(new Error(message.error.message));
    else resolve(message.result);
  };
  let id = 0;
  const send = (method, params = {}) => Promise.race([stopped, new Promise((resolve, reject) => {
    id += 1;
    waiting.set(id, { resolve, reject });
    socket.send(JSON.stringify({ id, method, params }));
  })]);
  const run = async (expression) => {
    const { result, exceptionDetails } = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
    if (exceptionDetails) throw new Error(describe(exceptionDetails));
    return result.value;
  };
  return { send, run };
}

const describe = (details) => details.exception?.description ?? `${details.text} ${details.exception?.value ?? ""}`;

// Makes the page believe that it is another moment. The clock keeps running.
const otherDate = (time) => `{
  const Real = Date;
  const shift = ${time} - Real.now();
  class Moved extends Real {
    constructor(...parts) { if (parts.length) super(...parts); else super(Real.now() + shift); }
    static now() { return Real.now() + shift; }
  }
  globalThis.Date = new Proxy(Moved, { apply: () => new Moved().toString() });
}`;

// ---------- Tests that silently did not run ----------

// Chrome counts how often each piece of code ran. Returns the checks that never ran.
async function findSkipped({ send }) {
  const { result } = await send("Profiler.takePreciseCoverage");
  const files = ["tests.html", ...readdirSync(root).filter((name) => name.endsWith("-tests.js"))];
  const exceptions = new Set(Object.keys(MAY_NOT_RUN));
  const skipped = [];
  let places = 0;
  for (const file of files) {
    const scripts = result.filter((script) => script.url.split("?")[0].endsWith(`/${file}`));
    if (scripts.length === 0) skipped.push(`everything in ${file}, because the page did not load it`);
    for (const { scriptId, functions } of scripts) {
      const { scriptSource } = await send("Debugger.getScriptSource", { scriptId });
      const ranges = functions.flatMap((part) => part.ranges);
      for (const { index } of scriptSource.matchAll(/(?<![\w.]|function )check\(/g)) {
        places += 1;
        // The smallest piece around this place says if it ran.
        const around = ranges.filter((range) => range.startOffset <= index && index < range.endOffset)
          .sort((a, b) => (a.endOffset - a.startOffset) - (b.endOffset - b.startOffset));
        if (around[0]?.count > 0) continue;
        const text = scriptSource.slice(index, index + 110).split("\n")[0];
        const name = text.match(/^check\("([^"]*)"/)?.[1];
        if (!exceptions.delete(name)) skipped.push(`${file}: ${text}`);
      }
    }
  }
  return { places, skipped, unused: [...exceptions] };
}

// ---------- The run ----------

async function runTests(address, page, events) {
  const { send, run } = page;
  await send("Runtime.enable");
  await send("Network.enable");
  await send("Inspector.enable");
  await send("Page.enable");
  await send("Debugger.enable");
  await send("Profiler.enable");
  await send("Profiler.startPreciseCoverage", { callCount: true, detailed: true });
  if (DATE) {
    const time = new Date(DATE).getTime();
    if (Number.isNaN(time)) throw new Error("DATE must look like 2027-05-12T12:00");
    await send("Page.addScriptToEvaluateOnNewDocument", { source: otherDate(time) });
  }
  events.watch = true;
  await send("Page.navigate", { url: `${address}/tests.html` });
  await within(20, (async () => {
    while (!(await run("location.pathname === '/tests.html' && document.readyState === 'complete'"))) await wait(0.1);
  })(), "tests.html did not open.");

  const now = await run(`(() => {
    const now = new Date();
    const two = (number) => String(number).padStart(2, "0");
    return { text: String(now), zone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      date: \`\${now.getFullYear()}-\${two(now.getMonth() + 1)}-\${two(now.getDate())}T\${two(now.getHours())}:\${two(now.getMinutes())}\` };
  })()`);
  console.log(`Date of this run: ${now.date}, time zone ${now.zone} (${now.text})`);
  if (now.zone !== ZONE) report(`The time zone must be ${ZONE}.`);

  // Without drawing, the layout tests would not see what a user sees.
  const draws = await run(`new Promise((resolve) => {
    requestAnimationFrame(() => requestAnimationFrame(() => resolve(true)));
    setTimeout(() => resolve(false), 10000);
  })`);
  if (!draws) report("Chrome does not draw the page, so the layout tests mean nothing. This is a problem with Chrome, not with the app.");

  const read = () => run(`({
    summary: document.getElementById("summary").textContent,
    names: [...document.querySelectorAll("#results li")].map((item) => item.textContent),
  })`);
  const end = Date.now() + TESTS_MAX_SECONDS * 1000;
  let state = await read();
  while (!/ of \d+ tests passed/.test(state.summary) && Date.now() < end) {
    await wait(0.5);
    state = await read();
  }
  const failed = state.names.filter((name) => !name.startsWith("PASS: "));
  failed.forEach(report);
  if (!/ of \d+ tests passed/.test(state.summary)) {
    report(`The tests did not finish in ${TESTS_MAX_SECONDS} seconds. The last one that finished: ${state.names.at(-1) ?? "none"}`);
    return;
  }
  console.log(`tests.html: ${state.summary}`);
  const [passed, total] = state.summary.match(/^(\d+) of (\d+)/).slice(1).map(Number);
  if (total === 0 || state.names.length === 0) report("No tests ran at all.");
  if (total !== state.names.length || passed !== total - failed.length) report("The summary does not match the list of tests.");

  const { places, skipped, unused } = await findSkipped(page);
  console.log(`Places with check(...): ${places}. Never ran: ${skipped.length}, and ${Object.keys(MAY_NOT_RUN).length - unused.length} exceptions.`);
  if (places === 0) report("No check(...) was found in the tests.");
  skipped.forEach((text) => report(`This test silently did not run: ${text}`));
  // If one of them ran, its own test already failed above.
  unused.filter((name) => !failed.some((text) => text.includes(name)))
    .forEach((name) => report(`Remove this exception from MAY_NOT_RUN, it is not needed: ${name}`));

  await runSeeds(run);
}

// The same run number gives the same seeds, also with "Re-run" on GitHub.
async function runSeeds(run) {
  const first = Number(FIRST_SEED || 1000 + Number(GITHUB_RUN_NUMBER || 0) * SEEDS);
  if (!Number.isInteger(first)) throw new Error("FIRST_SEED must be a whole number");
  const last = first + SEEDS - 1;
  console.log(`Random sync tests: seeds ${first} to ${last}`);
  const started = Date.now();
  // In small parts. In one long call Chrome cannot clean its memory, and the page crashes.
  for (let seed = first; seed <= last; seed += 100) {
    const end = Math.min(seed + 99, last);
    const left = SEEDS_MAX_SECONDS - (Date.now() - started) / 1000;
    const problem = await within(left, run(`findRandomProblem(${seed}, ${end})`),
      `The random sync tests did not finish in ${SEEDS_MAX_SECONDS} seconds. They stopped between seed ${seed} and ${end}.`);
    if (problem !== null) {
      report(`Random sync test. ${problem}\nTo repeat it, open tests.html and run findRandomProblem(seed, seed) in the console.`);
      return;
    }
  }
  console.log(`All ${SEEDS} seeds are fine, in ${Math.round((Date.now() - started) / 1000)} seconds.`);
}

const profile = mkdtempSync(join(tmpdir(), "app-tests-"));
const server = await serveFiles();
let chrome;
try {
  if (!CHROME) throw new Error("Set CHROME to the path of Chrome.");
  const address = `http://127.0.0.1:${server.address().port}`;
  const started = await startChrome(profile);
  chrome = started.chrome;
  const events = { watch: false };
  const page = await connect(started.port, ({ method, params }) => {
    if (!events.watch) return;
    if (method === "Runtime.exceptionThrown") report(`Error in the page: ${describe(params.exceptionDetails)}`);
    if (method === "Network.requestWillBeSent" && /^(https?|wss?):/.test(params.request.url)
      && !params.request.url.startsWith(`${address}/`)) report(`The page asked another address: ${new URL(params.request.url).origin}`);
  });
  console.log((await page.send("Browser.getVersion")).product);
  await runTests(address, page, events);
} catch (error) {
  report(error.message);
}
chrome?.kill();
server.close();
server.closeAllConnections();
await wait(0.5);
rmSync(profile, { recursive: true, force: true, maxRetries: 5 });
console.log(problems.length === 0 ? "Everything passed." : `${problems.length} problem(s), see above.`);
process.exit(problems.length === 0 ? 0 : 1);
