// Rules for the Earnings screen: totals, bars, averages and the comparison with
// usual. Nothing here touches the page, so tests.html can test it on its own.
// A period is a month ("2027-01") or a week, named by its Monday ("2027-01-18").

const PERIODS = {
  month: {
    of: (date) => date.slice(0, 7),
    move: moveMonth,
    bars: 6,
    compareWith: 3, // at most this many periods with shifts
    lookBack: 6, // older work is not "usual" anymore
  },
  week: {
    of: mondayOf,
    move: (monday, step) => addDays(monday, step * 7),
    bars: 7,
    compareWith: 4,
    lookBack: 8,
  },
};
// Early in the month one weekend changes a lot, so there is no comparison yet.
const FIRST_COMPARE_DAY = 8;

const shiftsInPeriod = (view, key, shifts) => shifts.filter(({ date }) => PERIODS[view].of(date) === key);

// A shift is earned after it ends. Until then it is planned, also while it runs.
function earnings(shifts, now = new Date()) {
  const { minutes, cents } = addUp(shifts, now);
  const earned = addUp(shifts.filter((shift) => !isPlanned(shift, now)), now);
  return {
    minutes, cents,
    earned: { minutes: earned.minutes, cents: earned.cents },
    planned: { minutes: minutes - earned.minutes, cents: cents - earned.cents },
  };
}

// The periods in the bars, the oldest first. end is the last one.
function barPeriods(view, end) {
  const { bars, move } = PERIODS[view];
  return Array.from({ length: bars }, (_, i) => move(end, i + 1 - bars));
}

// The last bar after opening another period. The bars only move if needed.
function lastBar(view, end, key) {
  const { bars, move } = PERIODS[view];
  if (key > end) return key;
  return key < move(end, 1 - bars) ? move(key, bars - 1) : end;
}

// ---------- Average per hour ----------

// One entry per workplace, the highest average first. Entries that look the same
// are in order of their name. perHour is in cents, or null without paid hours.
function averages(shifts, workplaces) {
  return [...new Set(shifts.map(({ workplaceId }) => workplaceId))]
    .map((id) => {
      const own = shifts.filter(({ workplaceId }) => workplaceId === id);
      const { minutes, cents } = addUp(own);
      return {
        workplace: workplaces.find((workplace) => workplace.id === id) ?? { name: "Unknown workplace" },
        minutes, cents,
        perHour: minutes > 0 ? Math.round((cents * 60) / minutes) : null,
        rates: ratesText(own),
      };
    })
    .sort((a, b) => (b.perHour ?? -1) - (a.perHour ?? -1) || a.workplace.name.localeCompare(b.workplace.name));
}

// "Weekdays $33, Sun $42". Uses the rates saved on the shifts.
function ratesText(shifts) {
  const money = (rate) => formatMoney(rate, 4).replace(/\.00$/, "");
  const range = (rates) => {
    const [low, high] = [Math.min(...rates), Math.max(...rates)];
    return low === high ? money(low) : `${money(low)}-${money(high)}`;
  };
  const groups = [["weekday", "Weekdays"], ["saturday", "Sat"], ["sunday", "Sun"]]
    .map(([type, name]) => ({
      type, name, rates: shifts.filter(({ date }) => dayType(date) === type).map(({ rate }) => rate),
    }))
    .filter(({ rates }) => rates.length > 0);
  if (new Set(groups.flatMap(({ rates }) => rates)).size === 1) {
    if (groups.length > 1) return "Same rate every day";
    return { weekday: "All weekdays", saturday: "All Saturdays", sunday: "All Sundays" }[groups[0].type];
  }
  return groups.map(({ name, rates }) => `${name} ${range(rates)}`).join(", ");
}

// ---------- Compared with usual ----------

// Earlier periods with shifts, the oldest first. The period of the first saved
// shift may be incomplete, so it does not count.
function usualPeriods(view, key, shifts) {
  const { of, move, compareWith, lookBack } = PERIODS[view];
  const withShifts = new Set(shifts.map(({ date }) => of(date)));
  const first = [...withShifts].sort()[0];
  return Array.from({ length: lookBack }, (_, i) => move(key, -1 - i))
    .filter((period) => period > first && withShifts.has(period))
    .slice(0, compareWith)
    .reverse();
}

// What was earned in this month by the same day and time as now. In a shorter
// month, such as February on the 31st, everything counts.
function earnedByNow(month, shifts, now) {
  const own = shiftsInPeriod("month", month, shifts);
  const [year, number] = month.split("-").map(Number);
  const moment = new Date(year, number - 1, now.getDate(), now.getHours(), now.getMinutes());
  return moment.getMonth() === number - 1 ? earnings(own, moment).earned : addUp(own);
}

// The difference with the average of earlier periods, or null if that would say
// little: { cents, minutes, periods, byDay, includesPlanned }
// This month: only what is earned, by the same day. byDay is that day.
// Finished months and weeks, and this week: everything, also planned shifts.
function compareWithUsual(view, key, shifts, now = new Date()) {
  const current = PERIODS[view].of(todayText(now));
  const own = shiftsInPeriod(view, key, shifts);
  const isThisMonth = view === "month" && key === current;
  if (key > current || own.length === 0) return null;
  if (key === PERIODS[view].of(shifts.map(({ date }) => date).sort()[0])) return null;
  if (isThisMonth && now.getDate() < FIRST_COMPARE_DAY) return null;
  const periods = usualPeriods(view, key, shifts);
  if (periods.length < 2) return null;

  const total = (period) => (isThisMonth
    ? earnedByNow(period, shifts, now)
    : addUp(shiftsInPeriod(view, period, shifts)));
  const usual = periods.map(total);
  const average = (field) => usual.reduce((sum, one) => sum + one[field], 0) / usual.length;
  const mine = total(key);
  return {
    cents: Math.round(mine.cents - average("cents")),
    minutes: Math.round(mine.minutes - average("minutes")),
    periods,
    byDay: isThisMonth ? now.getDate() : null,
    includesPlanned: !isThisMonth && addUp(own, now).includesPlanned,
  };
}

// ---------- Text ----------

// 21 -> "21st"
function ordinal(day) {
  const isTeen = day >= 11 && day <= 13;
  return day + ((!isTeen && ["th", "st", "nd", "rd"][day % 10]) || "th");
}

const oneDecimal = (number) => Math.round(number * 10) / 10;

// "$300 more and 9 hours more than usual by the 20th"
function compareText(view, { cents, minutes, byDay }) {
  const usual = byDay ? `usual by the ${ordinal(byDay)}` : `your usual ${view}`;
  const dollars = Math.round(Math.abs(cents) / 100);
  const hours = oneDecimal(Math.abs(minutes) / 60);
  const way = (value) => (value > 0 ? "more" : "less");
  const pay = `${shortMoney(dollars * 100)} ${way(cents)}`;
  const time = `${hours} ${hours === 1 ? "hour" : "hours"} ${way(minutes)}`;
  if (dollars === 0 && hours === 0) return `About the same as ${usual}`;
  if (hours === 0) return `${pay} than ${usual}, with the same hours`;
  if (dollars === 0) return `${time} than ${usual}, with the same pay`;
  return `${pay} ${way(cents) === way(minutes) ? "and" : "but"} ${time} than ${usual}`;
}

// "Compared with Oct, Nov and Dec" or "Compared with 4 earlier weeks"
function comparedWith(view, periods) {
  if (view === "week") return `Compared with ${periods.length} earlier weeks`;
  const names = periods.map((month) => formatDay(`${month}-01`, { month: "short" }));
  const last = names.pop();
  return `Compared with ${names.join(", ")} and ${last}`;
}

// Short, to fit above a bar: "$710", "$2.3k" or "$12k"
function barMoney(cents) {
  const dollars = Math.round(cents / 100);
  if (dollars < 1000) return `$${dollars}`;
  const thousands = dollars / 1000;
  return `$${thousands < 9.95 ? oneDecimal(thousands) : Math.round(thousands)}k`;
}
