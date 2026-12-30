# shift-tracker
One dashboard for casual shifts, hours and estimated pay

## What works now
- Add, edit and delete workplaces and shifts.
- Set a weekday rate for each workplace, and Saturday and Sunday rates if they are different.
- See shifts grouped by week. Past weeks are grouped by month.
- See the hours and estimated pay before tax for each shift, week and month. They use rostered times.
- When a rate changes, choose if it is for today and later only, or for all shifts.

The rest of the dashboard and the optional work hour limit come next.

## How to open it
Download or clone the repo, then open `index.html` in a browser. There is nothing to install.
Open `tests.html` to run the tests for the hour rules.

## Your data
Data is saved only in the browser you use. It is not sent anywhere. Clearing the browser's site data deletes it.

## Known limitations
- Evening rates, allowances and public holidays are not included in the estimated pay.
- Daylight saving is not counted. A shift that runs through a clock change can be 1 hour too long or too short.
