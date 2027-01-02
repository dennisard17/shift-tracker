# Name
- The app is called Rosterin everywhere the user sees it. The repo, the web
  address and the names of saved data stay "shift-tracker". Never change
  STORAGE_KEY or the backup names, or users lose their shifts.

# Goal
- One dashboard for people with several casual jobs. It shows rostered
  shifts, actual hours and estimated pay across all workplaces.
- I am learning to build apps. We start simple and add a database,
  login, server, APIs and AI in later levels.

# Level 1 (now)

## Workplaces and shifts
- Add workplaces, each with a name and hourly rates the user enters:
  weekday (required), Saturday and Sunday (optional). An empty Saturday
  or Sunday rate follows the weekday rate, also when it changes later.
- Add, edit and delete shifts. Each has a workplace, date, rostered
  start/end and unpaid break. If a shift finished at a different time,
  the user edits the shift.
- The user picks an hour directly from a list. Steps of 15 minutes are for
  small changes. A saved shift with other minutes, date or break shows them
  exactly and keeps them unless the user changes them.
- Shifts that end after midnight must work. Count them on the date they
  start.

## Rates and pay
- Use the rate for the day the shift starts, even if it passes midnight.
- Hours and pay use rostered times. Unpaid breaks are not counted.
- Round each shift to cents, then add them up.
- Always call pay "Estimated pay before tax". Say that evening rates,
  allowances and public holidays are not included yet.
- Save the rate on each shift. Past shifts keep it, unless their
  workplace changes or they move between weekday, Saturday and Sunday.
- When a rate changes, the user chooses "Today and later only" (default)
  or "All shifts, I typed it wrong". Only day types whose rate changed
  are updated.
- Show "includes planned shifts" only when a total includes shifts that
  have not happened yet.

## Saved data
- Saved data has a version number. When its shape changes, add a
  migration that runs once, and keep an untouched backup of the old data
  first. Never lose a shift.
- Older shifts may have actual times saved. Keep them in the data, but do
  not show or count them.

## Dashboard
- Upcoming shifts, hours this week (Monday to Sunday), estimated pay
  before tax per workplace and in total.
- Shifts are grouped in this week, upcoming weeks and past weeks. Past
  weeks are grouped by month. A week belongs to the month of its Monday.
- Every week and month shows its total hours and estimated pay. Titles
  show the year.

- Three tabs at the bottom (on a phone): Home, Calendar and Earnings. They and the
  floating "Add shifts" button (Home and Calendar) show only there.
- Changing tabs is not a back step. Back from Calendar or Earnings goes to
  Home. Each tab remembers its position (see openTab in screens.js).
- Home shows, from top to bottom: next shift, this week in seven columns,
  pay and hours, later this week, and the work hour limit.
- "Settings" on home has Workplaces and Work hour limit, and on localhost the
  account above them and Privacy below them. Signed in, "Sign out" and "Delete
  account" come last.
- Calendar has a Month / List switch. Month opens first. Saving, deleting
  and going back keep the same month and day.
- Month counts a shift on its start date. List groups whole weeks, so its
  month titles say "Weeks starting in December 2026". Never show two
  different totals with the same name.
- In Month, an empty day means "No shifts", never "Free" or "Available".
- If a shift ends the next day after 00:00, the next day only says
  "Saturday's shift ends at 06:00".
- The week view shows at least 07:00 to 23:00 and gets longer only when a
  shift needs it. A shift past midnight stays on the day it starts.

## Wide screens
- One app that adapts, never a second one. The phone layout comes first. The
  styles are at the end of style.css, and wide.js moves the few parts that need
  another place in the reading order. Never show the same button twice.
- From 768 px wide and 480 px high: a menu on the left instead of the tabs at the
  bottom. From 1024 px the chosen day is next to the month, from 1280 px the menu
  is wider. A phone on its side is too low, so it stays a phone.
- Below 768 px nothing may change. Compare old and new before a PR.
- The menu stays when a form is open. It asks first if something would be lost.
- All screens except Calendar (Month) keep one readable column in the middle.
- The Week column counts Monday to Sunday, also days of another month, so it is
  the same number as on home and in List. The total at the top is only the month.
  Both come from addUp. Never calculate a total in a second way.
- Days of another month are dim but readable, with their shifts. A click opens
  that month.
- Never cut off a time. If start and end do not fit in the width of the day, show
  only the start. A wide day has 13px for the time and 12px for the workplace, a
  narrow day 11px. Both follow the width of the day, not of the screen.
- With more than two shifts a day shows two and "+1 more".
- Changing the size of the window keeps the screen, month, day and open form.
- layout-tests.js tests the whole page in a frame with fake storage.

## Overlapping shifts
- Two shifts overlap if they share at least 1 minute of rostered time, also
  across midnight. One ending at 17:00 and one starting at 17:00 is fine.
- The same workplace, date and times are never saved twice. Other times that
  overlap at the same workplace: replace or keep both, the user chooses.
- Different workplaces: show both shifts and the overlap above Save. The
  button says "anyway". Never block. The hour limit goes in the same box,
  below the overlap. When editing, only warn if an overlap is new or longer.
- Home shows overlaps that have not ended, above the hour limit. The card
  opens that day in Calendar.
- Shifts that overlap each other are one problem, also in a chain (A with B,
  B with C): "Fri 22 Jan: 3 shifts overlap". Home counts problems.
- Overlapping shifts count in full. If both are in a total, it says
  "Includes overlapping shifts".
- Small gaps give no warning. Calendar only shows the gap.

## Earnings
- Month or week: total pay and hours, then earned and planned. A shift is
  earned only after it ends. A month has the same total as Calendar.
- Average per hour is pay divided by paid hours, planned shifts included,
  with the rates saved on the shifts.
- Always say "Estimated pay before tax, from rostered hours".
- This month is compared by the same day and time in earlier months, and
  only from the 8th. Never compare an unfinished month with full months.
- Finished months use up to 3 earlier months. Weeks use up to 4 earlier
  weeks and include planned shifts.
- Skip the period of the first saved shift and periods without shifts.
  Look back at most 6 months or 8 weeks. With fewer than 2 periods, show no
  comparison. Always name the periods that were used.
- No yearly total, targets, payslips or tax yet.

## Look
- Dark only. All colours are at the top of style.css. Text contrast at
  least 4.5 to 1, input borders 3 to 1, buttons at least 44px.
- One off-white main button per screen. In "Sign out?" with unsent changes that
  is "Stay signed in".
- One colour alone only means a workplace, always with its name. The four brand
  colours together mean Rosterin. Errors and being over the work hour limit are
  red, always with text.
- Fonts are in the repo. The app makes no requests to other sites, except to
  Supabase for signing in and syncing.
- The phone's back button goes back one screen (see screens.js). A form
  with unsaved changes asks first. Saving returns to the screen the user
  came from.

## Work hour limit (optional)
- Based on rostered hours. Tell the user so.
- Neutral by default: no limit and no warning. Do not hard-code 48 or
  mention students in the main screens.
- It has its own screen, opened from Settings or from the limit card on
  home. Off by default.
- The user types the maximum hours per 2 weeks. Do not pre-fill
  a number.
- Optional: one or more date ranges when the limit applies. If empty, it
  applies whenever the limit is on.
- The user can turn the limit off and on at any time, with or without
  dates. Off always wins over the dates. Keep the saved hours and dates.
- When a limit is saved but off, home says "Work hour limit is off". If it
  was never set up, home says nothing about it.
- When it is on, check every 14-day period starting on a Monday that
  overlaps an active date range. Warn if it goes over the user's limit.
- If a period is only partly inside a date range, count all its hours
  and say "partly in your limit dates, please check".
- Show whether the total is "worked" or "includes planned shifts".
- Periods overlap, because one starts every Monday. Exactly at the limit
  is not over. Compare minutes, not rounded hours.
- Home shows the fullest period that includes this week. If a period that
  is not finished is over the limit, that comes first, at the top of home.
- Before saving (paste and type), show the periods that the change puts
  over the limit or more over. The button says "anyway". Never block.
- Always show "Rostered hours only. Actual hours can be higher." with it.
- If all limit dates ended or the next ones start later, home says so.
- Say it is a guide only, and users should check their own rules.

## Not in level 1
Actual times, login, server, AI, calendar sync, evening rates,
allowances, public holiday rates, tax.

# Level 2: Paste a roster message
- "Add shifts" opens Step 1: pick a workplace (most recently used first)
  and paste. Step 2: check the shifts, then save. Never save without this
  review. Then "Done" shows the week with the new shifts outlined.
- Without a workplace, the user adds one first and goes straight to Step 1.
- "Type a shift" from Step 1 keeps the workplace. Going back
  or saving keeps the text.
- If some shifts still need AM or PM, the save button says how many are
  saved and the app asks first. Done lists the shifts that were not saved.
- After saving, back never returns to the old review.
- No AI and no server. Do not save the pasted text.
- Never guess silently. If a date, time or am/pm is unclear, warn and
  leave the shift unticked. Show what could not be read.
- If am/pm is missing, fill in the times from the message and let the user
  choose only AM or PM. Learn it from saved shifts at the same workplace,
  then from its usual time (see learnHalf in roster.js). Otherwise ask
  once for all shifts. Always say why AM or PM was chosen.
- If a guessed PM shift starts at 22:00 or later, or ends after midnight,
  warn and leave it unticked, unless saved shifts start at the same hour.
- Read numeric dates as day/month. Without a year, use the closest date.
- A date range is never a shift. Lines below it with only a weekday get
  their date from the range.
- Open shifts are listed but never added. Removed shifts are never added.
- The hours in a message decide the unpaid break if the difference is 60
  minutes or less. Otherwise use the workplace's usual break.
- The rules and all examples are in roster.js and tests.html.

# Tech for level 1
- Plain HTML, CSS and JavaScript, no frameworks. Runs on GitHub Pages.
- Save data only in the browser (localStorage).
- Must work well on a phone first, and on a tablet and laptop.
- index.html and tests.html load every css and js file with the same
  version, such as app.js?v=21, so browsers never mix old and new files.
  Every PR that changes a css or js file raises this version in both
  pages. Fonts get a version only if their files change. tests.html
  checks this, but only when it is opened from a web address.

# Install and updates
- The app can be added to the iPhone Home Screen (manifest.webmanifest and
  icons/). No service worker, so it needs internet to open.
- Only an iPhone browser shows the install card. "Not now" hides it for good.
- Every screen without tabs has its own way back. An installed app has no
  browser back button.
- Keep content clear of the notch and home bar: --safe-top and --safe-bottom
  in style.css.
- When the app comes back to the foreground it reads the live index.html, at
  most once per hour. A newer ?v= shows "New version ready" on tab screens.
  Never reload without a tap, and never show it on a form.
- A PR that changes only index.html also raises the ?v= version, or phones do
  not hear about it.

# Opening animation
- The idea: shifts lie scattered, get tidied into one R, and once tidy they
  work, so the R lights up like a lamp. Then it moves into the header as the
  first letter of the name.
- It plays only when the app starts after it was fully closed. Never after a
  reload, "Update" or coming back from the background, and never with Reduce
  Motion or blocked storage. The script in the head of index.html decides.
- About 1.4 seconds. The app loads underneath and never waits. A tap skips it,
  and style.css ends it within 3 seconds if splash.js fails.
- Every copy of the logo needs its own mask id.

# Signing in (localhost only for now)
- Optional. A 6-digit code by email through Supabase, no password. A new email
  makes a new account. Without signing in the app works as before.
- Only on localhost and 127.0.0.1 (isLocalAddress in install.js). The live site
  shows no buttons and loads no extra files.
- The project address and the publishable key are in config.local.js, which is
  in .gitignore. Never use a secret key. Without this file there is no sign-in.
- The app contacts only Supabase, and only for signing in, renewing the login,
  signing out, syncing and deleting the account.
- supabase-js 2.121.0 is in lib/ with its license. No CDN. It loads only when
  the user opens sign-in, is signed in, or has shifts of an account. Never edit it, only replace it with
  another fixed version.
- Home never waits for the library or the internet. If Supabase cannot be
  reached, the user stays signed in and home shows no error.
- The login has its own key, shift-tracker-login. shift-tracker-sign-in
  remembers an open code screen, for at most 1 hour.
- Signing out first sends what waits, then asks, then removes the shifts, the
  old backups and the copy from this device. They stay online. If the login
  ends by itself, the shifts stay on the device.
- One code per 60 seconds. The same email again within that time goes back to
  the code screen without sending.
- Never log an email, code or session, and never show raw error text.
- tests.html uses a fake Supabase and fake storage. It never sends an email and
  never touches a real login or real shifts.
- Before this goes live: the launch checks below.

# Deleting your account (localhost only for now)
- At once and for good, after typing DELETE. The rules are in deleting.js,
  deleting-screen.js connects them to the page.
- The database function delete_account() takes no input. It finds the account
  from the login, so nobody can name another one. Never add an input to it.
- Every table with user data needs user_id not null, with "on delete cascade" to
  auth.users. The database tests fail if a new table has no such link, or if its
  rows are still there after deleting. Give user A a row in it there.
- Only the random account number and the time are kept, in deleted_accounts. The
  app can ask about one exact number and gets only yes or no.
- Only a clear yes clears a device, the own one and the others. A login that
  ended, no internet or a strange answer never does. Without a yes, never say
  that nothing was deleted, because we do not know.
- Other devices ask with the account number of their data, also without a login.
  After a yes everything of that account goes, also changes that were not sent.
  Never while a form is open. Data made without an account is never asked about.
- The same email again is a new account with another number. A second try never
  deletes it, and old data never goes into it.

# Launch checks (before sign-in goes live)
- "Write audit logs to the database" must be off in every Supabase project we
  use. Those logs contain emails and stay after an account is deleted.
- An automatic check of the daily job that empties old deletions, with a warning
  if it failed or did not run. The Privacy screen promises 90 days.
- A paused Supabase project runs no jobs. Free projects pause after a week
  without use, so check the plan of the live project.
- Check the region and the backups of the live Supabase project. The Privacy
  screen says Sydney and "removed online at once". Update it if that is wrong.

# Privacy
- The Privacy screen is in index.html, opened from Settings and from the sign-in
  screen. Localhost only for now.
- The contact address is only in CONTACT_EMAIL in sign-in-screen.js. It is public
  on purpose, the only personal detail allowed in the repo.
- Never save health information or tax file numbers.
- When we save a new kind of data, or send data to a new company, update the
  Privacy screen and its date in the same PR.
- The logs in the Supabase dashboard are outside the app, so the screen must keep
  mentioning them.

# Name of the user (localhost only for now)
- Signed in with a name, home shows "Hello, [name]" after the R, and an avatar
  that opens Settings. On a wide screen the avatar is in the menu. Without a name
  or signed out, the header is as always.
- The R never moves, so the opening animation lands on it. The name comes from
  the device, so "osterin" never shows first (greeting-soon in index.html).
- Ask for a name once per account, and only when the database answered that
  there is none. An error, no answer or no table never asks.
- Ask after the code, or at the next opening on a quiet Home. Never over a form.
- At most 40 characters as people see them: a family emoji is one. The database
  counts differently and allows 2000, and the app checks that too. Only
  invisible characters is an empty name. The rules are in install.js.
- The name syncs like the rest (data.profile, table profiles), but a problem with
  it never stops the shifts.
- Signing out removes the name. A name without shifts does not keep another
  account away.

# Syncing (localhost only for now)
- The rules are in sync.js and know nothing about the page. sync-screen.js
  connects them to the page. Test rules in sync-tests.js with fake devices.
- No shift may ever get lost. Only a deleted_at online, or a clear yes that the
  account was deleted, removes an item from a device, never a missing row or an empty, partial or broken answer.
- A row that is missing online is sent again, also after a very long absence.
  Never add an exception based on how long a device was away.
- 80 days after a deletion arrived, the database empties the row and keeps a
  marker: the ids and the times. The app accepts empty content only together with
  deleted_at, and never half of it. An active row without content is refused.
- A marker never replaces what the device still knows about a former workplace.
  Those go after 90 days, if no shift needs them.
- The copy in shift-tracker-before-sync and the old backups go 30 days after the
  first sync finished (data.sync.copiesSince), if every shift is proven online.
  Never without an account. A new data version makes a new backup, so it must set
  copiesSince to null.
- The app saves on the device first and never waits for the internet. Every save
  goes through saveData, which also notes what is not online yet.
- The notes are in data.sync, saved together with the shifts in one go. A
  change waits until it is read back from the database.
- The last change the user made wins, by changed_at, also for deleting. The
  database ignores older changes and replaces a future time with its own.
- Order: read everything new, combine, send workplaces before shifts, read again.
- Workplaces with the same name become one, and so do shifts with the same
  workplace, date and times. The smallest id is kept, so every device picks the
  same one. Only items that are proven online and not deleted are compared.
- Data belongs to one account (data.sync.userId) and never goes to another.
- Before the first sync the app keeps a copy in shift-tracker-before-sync. If
  that fails, it does not sync.
- New data never changes an open form or moves the screen.
- After changing sync.js, also run many other seeds of findRandomProblem in the
  console of tests.html, not only the 150 in the tests.

# Tests on GitHub
- Three jobs run on every PR: app (tests.html in a real Chrome, with a fixed
  version), test (the rules of the database) and sync (real requests). Never
  rename a job without telling me, a merge can depend on its name.
- The app job is .github/app_tests.mjs. It has no packages, and the app never
  loads it. It fails if a test fails, the page has an error, a file is missing,
  the tests do not finish, or a check(...) never ran.
- New tests go in tests.html or in a file named *-tests.js that it loads.
- A check that may stay silent goes in MAY_NOT_RUN in that file, with the reason.
  Tell me about a new one in the PR. Never add one to make the job pass.
- Never run a failed test again until it passes. Find out why it failed.
- It also runs 3000 random sync tests with new seeds. If a seed fails, it is a
  real problem, also if the PR did not cause it.
- Tests must pass on any date. Use fixed dates, or dates counted from today, but
  never mix them in one total.
- The log shows the date, time zone and seeds. To repeat a run: Actions, App
  tests, Run workflow.
- It does not test Safari, a real phone, real emails or the live site.

# Database
- For optional accounts, with Supabase. Nobody may see another user's data.
- Changes only through a new file in supabase/migrations. Never edit an old
  one.
- Every new table needs Row Level Security, rights, policies, and tests in
  supabase/tests. GitHub runs the tests on every PR.
- The app never really deletes a row, it sets deleted_at. Only deleting the
  account removes rows. The database sets
  updated_at, when a change arrived. The app sets changed_at, when the user made
  it.
- pg_cron runs private.empty_old_deletions() every day. To see how it went, run
  this in the SQL Editor: select * from private.deletion_status();
  oldest_days is normally at most 81.
- The schema private is for what the app must never reach.
- A new table with something a user can delete needs the same: a rule that active
  rows have their content, and a place in the daily job.
- A device must be able to read a new kind of row before the database makes one.
  So the app goes first, then the migration.
- supabase/tests/sync_check.cjs runs the real requests of the app on GitHub,
  against a Supabase that exists only during that run.
- The repo is public: no keys, passwords or project address.

# Limits
- Never put real shifts, pay, employer names or personal data in the
  repo. Use made-up examples.
- Never ask for or store passwords for other apps.
- Never put API keys or secrets in the code.
- Never guess pay or hour rules. Ask me if a calculation is unclear.

# Workflow
- One issue, one branch, one PR. Create them without waiting for me,
  then give me the PR link and a short checklist. Never merge PRs.
- A PR that changes how something works also updates docs/how-it-works.md.
- The rule "Protect main" on GitHub: app, test and sync must be green before a
  merge. Nobody can bypass it, force push to main or delete it.
- Before pushing to main, ask me to confirm in a new message.
- After I merge, check on GitHub that the PR is merged and all its
  commits are in main, then delete its branch without asking.
- Explain each change in simple Indonesian: what it does, why, and the
  key idea to learn. Write the app and code in English.
