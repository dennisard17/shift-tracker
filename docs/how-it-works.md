# How Rosterin works

This is for an engineer who sees Rosterin for the first time. It explains how the parts work together and where to change them. The rules to follow when you write code are in [CLAUDE.md](../CLAUDE.md). How to open and run the app is in the [README](../README.md).

**In short:** Rosterin is a website made of plain HTML, CSS and JavaScript. It saves everything on the device first. An account is optional, and only adds a copy online so that other devices can show the same shifts.

**Status, January 2027:** everything about accounts works only on `localhost`. The live site does not load those files.

## 1. The system

```mermaid
flowchart TB
  subgraph device["Phone or laptop"]
    app["Rosterin in the browser"]
    store[("localStorage")]
    app <--> store
  end
  pages["GitHub Pages<br/>the files of the app"] --> app
  subgraph supabase["Supabase, Sydney"]
    auth["Login"]
    db[("Postgres database")]
    auth --- db
  end
  app <-. "only after sign-in" .-> supabase
  auth --> brevo["Brevo<br/>sends the code by email"]
```

| Part | What it does | What happens without it |
|---|---|---|
| GitHub Pages | Serves the files of the app | The app does not open. There is no service worker |
| localStorage | Keeps all data on the device | The app shows a message and does not save |
| Supabase | Login and online copy | The app works on, and sends the changes later |
| Brevo | Sends the 6-digit code | Nobody new can sign in. Who is signed in stays signed in |

There is no server of our own. The browser talks to the database directly, so **the database itself must protect the data** (section 6).

## 2. The code

Rules and screens are in separate files. A rule file never touches the page, so the tests can run it alone.

```mermaid
flowchart TB
  page["index.html<br/>all screens, one visible at a time"]
  screens["Screen files<br/>home.js, calendar.js, sync-screen.js ..."]
  rules["Rule files<br/>hours.js, roster.js, sync.js ..."]
  tests["tests.html"]
  page --> screens --> rules
  tests --> rules
  tests -- "layout" --> page
```

| Topic | Rules | Screen |
|---|---|---|
| Hours, pay, saved data | `hours.js` | `app.js`, `shift-form.js` |
| Home and its week | `week.js` | `home.js` |
| Calendar | `month.js` | `calendar.js` |
| Earnings | `earnings.js` | `earnings-screen.js` |
| Paste a roster | `roster.js` | `paste.js` |
| Overlapping shifts | `overlap.js` | `overlap-screen.js` |
| Work hour limit | `limit.js` | `limit-screen.js` |
| Install and update | `install.js` | `install-screen.js` |
| Sign in | `sign-in.js` | `sign-in-screen.js` |
| Sync | `sync.js` | `sync-screen.js` |
| Delete account | `deleting.js` | `deleting-screen.js` |

`screens.js` moves between screens and handles the back button. `wide.js` arranges the same page for a laptop or tablet: a menu on the left, and the chosen day next to the month. `start.js` runs last: it loads the data, draws the page, and loads the account files on localhost.

## 3. Data on the device

All data is one JSON text in localStorage, under the key `shift-tracker`.

| Field | Content |
|---|---|
| `version` | The version of the format, now 5 |
| `workplaces` | Name, colour, rates, usual break, usual time of day |
| `shifts` | Workplace, date, rostered start and end, break, rate |
| `limit` | The work hour limit, or `null` if never set up |
| `profile` | The name of a signed-in user |
| `sync` | Notes for syncing, only after sign-in |

- **Every change the user makes goes through `saveData()`** in `app.js`. Only syncing writes by itself, in `sync-screen.js`. `saveData()` writes the whole text in one go, and then draws the page again.
- **A new format gets a new version.** `migrateData()` in `hours.js` changes old data step by step, and the app keeps a backup of the old version first.
- **A shift keeps its own rate.** So a new rate at a workplace does not change old pay unless the user asks for it.

## 4. The online database

```mermaid
erDiagram
  USERS ||--o{ WORKPLACES : owns
  USERS ||--o{ SHIFTS : owns
  USERS ||--o| SETTINGS : has
  USERS ||--o| PROFILES : has
  WORKPLACES ||--o{ SHIFTS : "is the place of"
  USERS {
    uuid id
    text email
  }
  WORKPLACES {
    uuid user_id
    text id
    text name
    numeric weekday_rate
  }
  SHIFTS {
    uuid user_id
    text id
    text workplace_id
    date date
    text rostered_start
    text rostered_end
    numeric rate
  }
  SETTINGS {
    uuid user_id
    numeric limit_hours
  }
  PROFILES {
    uuid user_id
    text name
  }
```

The diagram shows the most important columns. `USERS` belongs to Supabase (`auth.users`). Our own four tables also have three times:

| Column | Set by | Meaning |
|---|---|---|
| `changed_at` | The app | When the user made the change |
| `updated_at` | The database | When the change arrived |
| `deleted_at` | The app asks, the database sets the time | When the deletion arrived. Empty means active |

A separate table, `deleted_accounts`, has only the random number of a deleted account and the time. All definitions are in [`supabase/migrations`](../supabase/migrations).

## 5. The main flows

### Sign in

There is no password. A new email makes a new account.

```mermaid
sequenceDiagram
  actor U as User
  participant A as App
  participant S as Supabase
  participant B as Brevo
  U->>A: Types the email
  A->>S: Asks for a code
  S->>B: Sends the email
  B-->>U: 6-digit code, works for 1 hour
  U->>A: Types the code
  A->>S: Checks the code
  S-->>A: Login
  A->>S: First sync
```

### Sync

The device saves first and never waits for the internet. Each change gets a mark, "not proven online". The mark goes away only when the app has read the change back from the database.

```mermaid
flowchart LR
  save["User saves"] --> mark["Saved here,<br/>marked as waiting"]
  mark --> read["Read what<br/>is new online"]
  read --> combine["Combine.<br/>Last change wins"]
  combine --> q{"Anything<br/>waiting?"}
  q -- "yes" --> send["Send it"]
  send --> read
  q -- "no" --> done["All online"]
```

- **The last change the user made wins**, by `changed_at`. The database ignores older changes, and a time in the future becomes its own time.
- **Duplicates become one**: workplaces with the same name, and shifts with the same workplace, date and times.
- **A missing row never deletes anything.** The app sends it again. Only a row with `deleted_at` removes an item from a device.
- **If something fails**, the marks stay, and the app tries again within a minute while it is open.

### The life of a deleted shift

A deleted shift cannot simply disappear from the database, because other devices would send it again.

```mermaid
flowchart LR
  active(["Active"]) -- "user deletes it" --> hidden(["Hidden"])
  hidden -- "80 days" --> marker(["Marker"])
  active & hidden & marker -- "account deleted" --> gone(["Gone"])
  hidden -. "newer edit" .-> active
  marker -. "newer edit" .-> active
```

- **Newer edit:** another device changed the shift after it was deleted. The last change wins, so it comes back.
- **Hidden:** `deleted_at` is set, and the details are still there.
- **Marker:** only the ids and times are left. The Privacy screen promises this within 90 days, so there are 10 days to fix a job that failed.
- **See if the job ran:** `select * from private.deletion_status();` in the SQL Editor. `oldest_days` is normally at most 81.

### Delete an account

```mermaid
sequenceDiagram
  actor U as User
  participant A as This device
  participant S as Supabase
  participant O as Other device
  U->>A: Types DELETE
  A->>S: delete_account()
  S->>S: Removes the account and all its rows
  S-->>A: Yes, it is gone
  A->>A: Clears this device
  O->>S: Is this account deleted?
  S-->>O: Yes
  O->>O: Clears that device
```

Only a clear "yes" clears a device. No internet, an error or a strange answer never does.

## 6. Security

| Risk | Protection |
|---|---|
| A user reads the data of someone else | Row Level Security: each table only gives rows where `user_id` is the signed-in user |
| A user deletes the account of someone else | `delete_account()` takes no input. It uses the checked login |
| A key leaks from the browser | The browser only has the publishable key. Without a login it gives no rows |
| Someone guesses a code | 6 digits, 1 hour, and Supabase limits the number of tries |
| A roster message contains code | All user text is shown with `textContent`, never as HTML |
| A library on another site changes | `supabase-js` is in the repo with a fixed version |
| Real data ends up in the public repo | Only made-up examples. The address of the project is in `config.local.js`, which Git ignores |

We can open the database as its owner. The Privacy screen says so.

## 7. Tests

| Where | What it checks | When |
|---|---|---|
| `tests.html` | All rules, the layout in 20 sizes, and two fake devices that sync in random order | GitHub, on every PR, and by hand while building |
| `supabase/tests/access_rules_test.sql` | Who may read and change what, and the daily job | GitHub, on every PR |
| `supabase/tests/sync_check.cjs` | The real requests of the app, to a temporary Supabase | GitHub, on every PR |

GitHub shows three checks: `app` for the first row, `test` for the second and `sync` for the third. **All three must be green before a merge**, and nobody can push to `main` directly.

- `app` opens the page in a real Chrome with a fixed version. It also runs 3000 random sync tests, with new numbers for every run. "Re-run" on GitHub uses the same ones.
- `app` is red too if a test silently did not run. So "all tests passed" really means all tests.
- To repeat a run with the same date and numbers: Actions, App tests, Run workflow. The log shows them.
- Not tested: Safari, real phones, real emails and the live site.

## 8. From an idea to users

```mermaid
flowchart LR
  issue["Issue"] --> branch["Branch"]
  branch --> pr["Pull request"]
  pr --> checks["3 green checks"]
  checks --> review["Review"]
  review --> main["Merge to main"]
  main --> live["Live on<br/>GitHub Pages"]
  live --> bar["Users see<br/>New version ready"]
```

- **Merge means live**, except for what works only on localhost.
- **Raise `?v=` in `index.html` and `tests.html`** in every PR that changes a file of the app. So browsers never mix old and new files, and the app knows that there is a new version.
- **A migration does not run by itself.** Somebody runs the new file in the SQL Editor of Supabase, after the merge. The app goes first, then the migration, because the app must be able to read new kinds of rows.
- **Never edit an old migration.** Make a new file.

## 9. When something goes wrong

| What you see | Look here first |
|---|---|
| Code emails do not arrive | The logs of Brevo, then the SMTP key in Supabase. The key has an end date |
| "We could not send the email" | The same, and the sending limits of Supabase and Brevo |
| "1 change could not be saved online" | The browser console for a refused request, then the rules of that table |
| Two devices show different shifts | Is it the same account on both? Then `changed_at` of that row |
| Deleted details are older than 81 days | `private.deletion_status()`, and whether the Supabase project was paused |
| The check `app` is red | Its log names the test. "Download of Chrome failed" is not a problem in the app |
| Old and new parts are mixed after a release | The `?v=` numbers in `index.html` |

## 10. Known limits

- The app needs internet to open.
- Pay is an estimate: no evening rates, allowances or public holidays.
- A shift that runs through a daylight saving change can be 1 hour too long or too short.
- Free Supabase projects pause after a week without use. Then sync and the daily job stop.
- Nothing warns us yet if the daily job fails. This must be there before accounts go live.

## Words

| Word | Meaning |
|---|---|
| Migration | A file that changes the database, or the saved data, from one version to the next |
| Row Level Security | Rules in the database that decide which rows a user can see |
| Trigger | Code that the database runs by itself when a row changes |
| Soft delete | Marking a row as deleted, and not removing it |
| Marker | What is left of a deleted shift or workplace: ids and times |
