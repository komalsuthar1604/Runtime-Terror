'use strict';

// Date helpers for YYYY-MM-DD strings. All calendar maths is done on plain dates (UTC), no time zones.

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function isRealDate(value) {
  if (typeof value !== 'string' || !DATE_RE.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

/** The calendar date of `now` as YYYY-MM-DD (UTC). */
function toDateString(now) {
  return now.toISOString().slice(0, 10);
}

function parts(dateString) {
  const [y, m, d] = dateString.split('-').map(Number);
  return { y, m, d };
}

const daysInMonth = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate();

/** Full years between `dob` and `onDate` (both YYYY-MM-DD). */
function ageOn(dob, onDate) {
  const b = parts(dob);
  const t = parts(onDate);
  let age = t.y - b.y;
  if (t.m < b.m || (t.m === b.m && t.d < b.d)) age -= 1;
  return age;
}

/** `dateString` minus `months` calendar months, clamped to the end of the month (e.g. 04-30 -> 02-28). */
function subtractMonths(dateString, months) {
  const { y, m, d } = parts(dateString);
  const total = y * 12 + (m - 1) - months;
  const ny = Math.floor(total / 12);
  const nm = (total % 12) + 1;
  const nd = Math.min(d, daysInMonth(ny, nm));
  return `${String(ny).padStart(4, '0')}-${String(nm).padStart(2, '0')}-${String(nd).padStart(2, '0')}`;
}

module.exports = { DATE_RE, isRealDate, toDateString, ageOn, subtractMonths };
