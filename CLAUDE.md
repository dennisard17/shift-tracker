# Goal
- One dashboard for people with several casual jobs. It shows rostered
  shifts, actual hours and estimated pay across all workplaces.
- I am learning to build apps. We start simple and add a database,
  login, server, APIs and AI in later levels.

# Level 1 (now)

## Workplaces and shifts
- Add workplaces, each with a name and hourly rate the user enters.
- Add, edit and delete shifts. Each has a workplace, date, rostered
  start/end, actual start/end and unpaid break. Actual times can be
  empty.
- Shifts that end after midnight must work. Count them on the date they
  start.

## Dashboard
- Upcoming shifts, hours this week (Monday to Sunday), rostered vs
  actual difference, estimated gross pay per workplace and in total.
- Hours and pay use actual times if filled in, otherwise rostered times.
  Unpaid breaks are not counted.
- Always label pay as an estimate.

## Work hour limit (optional)
- Neutral by default: no limit and no warning. Do not hard-code 48 or
  mention students in the main screens.
- In profile setup, ask: "Do you have a work hour limit, for example
  from a visa?" Default: No. The user can skip it and edit it later in
  Settings.
- If Yes, the user types the maximum hours per 2 weeks. Do not pre-fill
  a number.
- Optional: one or more date ranges when the limit applies. If empty, it
  applies whenever the limit is on.
- The user can turn the limit off and on at any time, with or without
  dates. Off always wins over the dates. Keep the saved hours and dates.
- When a limit is saved but off, show a small "Work hour limit is off"
  note on the dashboard with a link to Settings.
- When it is on, check every 14-day period starting on a Monday that
  overlaps an active date range. Warn if it goes over the user's limit.
- If a period is only partly inside a date range, count all its hours
  and say "partly in your limit dates, please check".
- Show whether the total is "worked" or "includes planned shifts".
- Say it is a guide only, and users should check their own visa rules.

## Not in level 1
Login, server, AI, calendar sync, pasting messages, penalty rates, tax.

# Tech for level 1
- Plain HTML, CSS and JavaScript, no frameworks. Runs on GitHub Pages.
- Save data only in the browser (localStorage).
- Must work well on a phone.

# Limits
- Never put real shifts, pay, employer names or personal data in the
  repo. Use made-up examples.
- Never ask for or store passwords for other apps.
- Never put API keys or secrets in the code.
- Never guess pay or hour rules. Ask me if a calculation is unclear.

# Workflow
- One issue, one branch, one PR. Create them without waiting for me,
  then give me the PR link and a short checklist. Never merge PRs.
- Before pushing to main, ask me to confirm in a new message.
- After I merge, check on GitHub that the PR is merged and all its
  commits are in main, then delete its branch without asking.
- Explain each change in simple Indonesian: what it does, why, and the
  key idea to learn. Write the app and code in English.
