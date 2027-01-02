# Rosterin
One dashboard for casual shifts, hours and estimated pay

## What works now
- See your next shift, this week in seven columns, and your estimated pay and hours.
- Add, edit and delete workplaces and shifts. Each workplace has its own colour.
- Set a weekday rate for each workplace, and Saturday and Sunday rates if they are different.
- Paste a roster message, check the shifts found, then save them. Or type a shift yourself.
- See a whole month in a calendar, and tap a day to see or add shifts.
- On a laptop or tablet: a menu on the left, and a month with times, workplaces, the total of each week, and the chosen day next to it.
- See all shifts grouped by week. Past weeks are grouped by month.
- See the hours and estimated pay before tax for each shift, week and month. They use rostered times.
- See your earnings per month or week, what is earned and planned, your average per hour at each workplace, and how it compares with your usual.
- Get a warning when two shifts overlap, also at different workplaces and past midnight.
- Add the app to your iPhone Home Screen. It tells you when a new version is ready.
- Set an optional work hour limit per 2 weeks. The app warns before you save a shift that goes over it. It counts rostered hours in this app only and is a guide.
- When a rate changes, choose if it is for today and later only, or for all shifts.

## How to open it
Download or clone the repo, then open `index.html` in a browser. There is nothing to install.
Open `tests.html` to run the tests for the rules. The tests of the layout only run from a web address, for example with `python3 -m http.server 8000 --bind 127.0.0.1`.

GitHub runs the same tests in Chrome on every pull request, in the job `app`. It also runs 3000 random sync tests. The log shows the date, time zone and seeds of the run. To repeat a run with the same ones, use Actions, App tests, Run workflow. Safari and real phones are not tested there.

## How it works
[docs/how-it-works.md](docs/how-it-works.md) explains the parts, the data, syncing and security, with diagrams.

## Your data
Data is saved only in the browser you use. Pasted roster messages are not saved. The live app sends it nowhere. Clearing the browser's site data deletes it.

## Fonts
Inter and Space Grotesk are in the `fonts` folder with their licences (SIL Open Font License 1.1). The app makes no requests to other sites.

## Signing in and syncing (not ready yet)
Signing in syncs your shifts, workplaces, work hour limit and name between your devices. It works only on your own computer for now. The live app does not have it.
1. Copy `config.example.js` to `config.local.js` and fill in your own Supabase project address and publishable key. Never use a secret key.
2. Run the files in `supabase/migrations` in your project, from old to new.
3. Run `python3 -m http.server 8000 --bind 127.0.0.1` in the repo folder.
4. Open http://127.0.0.1:8000.

Then the app contacts your Supabase project, only for signing in, syncing and deleting your account. Signing out removes the shifts from that browser, they stay online. `lib/supabase.js` is supabase-js 2.121.0 (MIT License).

## Known limitations
- Pasted rosters are read with fixed rules, so some message formats are not found. Always check the review.
- Evening rates, allowances and public holidays are not included in the estimated pay.
- Daylight saving is not counted. A shift that runs through a clock change can be 1 hour too long or too short.
