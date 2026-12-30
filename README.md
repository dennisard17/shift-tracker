# shift-tracker
One dashboard for casual shifts, hours and estimated pay

## What works now
- Add, edit and delete workplaces and shifts.
- See the hours for each shift. Actual times are used if filled in, otherwise rostered times.
- When a workplace rate changes, shifts dated today or later use the new rate. Past shifts keep the old rate.

The dashboard and the optional work hour limit come next.

## How to open it
Download or clone the repo, then open `index.html` in a browser. There is nothing to install.
Open `tests.html` to run the tests for the hour rules.

## Your data
Data is saved only in the browser you use. It is not sent anywhere. Clearing the browser's site data deletes it.

## Known limitations
- Daylight saving is not counted. A shift that runs through a clock change can be 1 hour too long or too short.
