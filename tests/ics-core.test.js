import { test } from "node:test";
import assert from "node:assert/strict";
import { parseIcs } from "../lib/ics-core.js";

const SYD = `BEGIN:VTIMEZONE
TZID:Australia/Sydney
BEGIN:STANDARD
DTSTART:19700405T030000
RRULE:FREQ=YEARLY;BYMONTH=4;BYDAY=1SU
TZOFFSETFROM:+1100
TZOFFSETTO:+1000
END:STANDARD
BEGIN:DAYLIGHT
DTSTART:19701004T020000
RRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=1SU
TZOFFSETFROM:+1000
TZOFFSETTO:+1100
END:DAYLIGHT
END:VTIMEZONE`;

const ICS = `BEGIN:VCALENDAR
VERSION:2.0
PRODID:-//test//EN
${SYD}
BEGIN:VEVENT
UID:timed-1
DTSTART;TZID=Australia/Sydney:20261209T160000
DTEND;TZID=Australia/Sydney:20261209T170000
SUMMARY:Swimming
END:VEVENT
BEGIN:VEVENT
UID:allday-1
DTSTART;VALUE=DATE:20261210
DTEND;VALUE=DATE:20261211
SUMMARY:School concert
END:VEVENT
BEGIN:VEVENT
UID:weekly-1
DTSTART;TZID=Australia/Sydney:20261201T073000
DTEND;TZID=Australia/Sydney:20261201T083000
RRULE:FREQ=WEEKLY
EXDATE;TZID=Australia/Sydney:20261208T073000
SUMMARY:Soccer training
END:VEVENT
BEGIN:VEVENT
UID:weekly-1
RECURRENCE-ID;TZID=Australia/Sydney:20261215T073000
DTSTART;TZID=Australia/Sydney:20261215T090000
DTEND;TZID=Australia/Sydney:20261215T100000
SUMMARY:Soccer training (moved)
END:VEVENT
BEGIN:VEVENT
UID:cancel-1
DTSTART;TZID=Australia/Sydney:20261211T120000
DTEND;TZID=Australia/Sydney:20261211T130000
STATUS:CANCELLED
SUMMARY:Cancelled lunch
END:VEVENT
BEGIN:VEVENT
UID:utc-1
DTSTART:20261211T220000Z
DTEND:20261211T230000Z
SUMMARY:Call with US
END:VEVENT
END:VCALENDAR`;

const from = new Date("2026-12-07T00:00:00Z"), to = new Date("2026-12-21T00:00:00Z");
const evs = parseIcs(ICS, { from, to, feedName: "Family" });
const byTitle = (t) => evs.filter((e) => e.title === t);

test("timed event keeps its Sydney time", () => {
  const [e] = byTitle("Swimming");
  assert.equal(e.start, "2026-12-09T05:00:00.000Z"); // 16:00 AEDT
  assert.equal(e.feed, "Family");
});
test("all-day event is a date, not a time", () => {
  const [e] = byTitle("School concert");
  assert.equal(e.allDay, true);
  assert.equal(e.date, "2026-12-10");
});
test("weekly event expands, skips the excluded date and uses the override", () => {
  const plain = byTitle("Soccer training").map((e) => e.start);
  assert.deepEqual(plain, []); // 1 Dec is before the range, 8 Dec excluded, 15 Dec moved
  const moved = byTitle("Soccer training (moved)");
  assert.equal(moved.length, 1);
  assert.equal(moved[0].start, "2026-12-14T22:00:00.000Z"); // 09:00 AEDT on 15 Dec
});
test("weekly event shows the following week again", () => {
  const wide = parseIcs(ICS, { from, to: new Date("2026-12-28T00:00:00Z") });
  assert.ok(wide.some((e) => e.title === "Soccer training" && e.start === "2026-12-21T20:30:00.000Z"));
});
test("cancelled event is dropped", () => {
  assert.equal(byTitle("Cancelled lunch").length, 0);
});
test("UTC event is kept as UTC", () => {
  assert.equal(byTitle("Call with US")[0].start, "2026-12-11T22:00:00.000Z");
});
test("rejects text that is not a calendar", () => {
  assert.throws(() => parseIcs("<html>nope</html>", { from, to }));
});
