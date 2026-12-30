# Shift Tracker

## Goal
- One dashboard for people with several casual jobs. It shows rostered shifts,
  actual hours and estimated pay across all workplaces.
- I am learning to build apps. We start simple and add a database, login,
  server, APIs and AI in later levels.

## Level 1 (now)
- Add workplaces, each with a name and hourly rate the user enters.
- Add, edit and delete shifts. Each has a workplace, date, rostered start/end,
  actual start/end and unpaid break. Actual times can be empty.
- Dashboard: upcoming shifts, hours this week (Monday to Sunday), rostered vs
  actual difference, estimated gross pay per workplace and in total.
- Pay uses actual hours if filled in, otherwise rostered hours. Always label it
  as an estimate.
- Warn when any 14-day period starting on a Monday goes over 48 hours.
- Shifts that end after midnight must work.
- Not in level 1: login, server, AI, calendar sync, penalty rates, tax.

## Tech for level 1
- Plain HTML, CSS and JavaScript, no frameworks. Runs on GitHub Pages.
- Save data only in the browser (localStorage).
- Must work well on a phone.

## Limits
- Never put real shifts, pay, employer names or personal data in the repo. Use
  made-up examples.
- Never ask for or store passwords for other apps.
- Never put API keys or secrets in the code.
- Never guess pay rules. Ask me if a calculation is unclear.

## Workflow
- One issue, one branch, one PR. Create them without waiting for me, then give
  me the PR link and a short checklist. Never merge PRs.
- Before pushing to main, ask me to confirm in a new message.
- After I merge, check on GitHub that the PR is merged and all its commits are
  in main, then delete its branch without asking.
- Explain each change in simple Indonesian: what it does, why, and the key idea
  to learn. Write the app and code in English.
