// Turns the text of a calendar subscription (.ics) into a flat list of events
// between two dates. Recurring events are expanded, cancelled ones dropped.
import ICAL from "ical.js";

const MAX_OCCURRENCES = 2000;

function pad(n) { return String(n).padStart(2, "0"); }
function dateOnly(t) { return t.year + "-" + pad(t.month) + "-" + pad(t.day); }

function registerTimezones(root) {
  for (const tz of root.getAllSubcomponents("vtimezone")) {
    try {
      const zone = new ICAL.Timezone(tz);
      if (zone.tzid && !ICAL.TimezoneService.has(zone.tzid)) ICAL.TimezoneService.register(zone.tzid, zone);
    } catch (e) { /* a broken timezone block should not break the whole feed */ }
  }
}

function toEvent(startTime, endTime, item, feedName) {
  const allDay = startTime.isDate;
  const out = {
    title: String(item.summary || "(no title)").slice(0, 200),
    allDay,
    feed: feedName || "",
    uid: item.uid || ""
  };
  if (allDay) {
    out.date = dateOnly(startTime);
    out.endDate = endTime ? dateOnly(endTime) : out.date; // exclusive, as in the .ics file
  } else {
    out.start = startTime.toJSDate().toISOString();
    out.end = endTime ? endTime.toJSDate().toISOString() : out.start;
  }
  return out;
}

function isCancelled(component) {
  const s = component.getFirstPropertyValue("status");
  return typeof s === "string" && s.toUpperCase() === "CANCELLED";
}

// Does the occurrence touch the range [from, to)? Both are JS Dates.
function overlaps(ev, from, to) {
  if (ev.allDay) {
    const fromD = from.toISOString().slice(0, 10), toD = to.toISOString().slice(0, 10);
    const end = ev.endDate > ev.date ? ev.endDate : ev.date + "￿";
    return ev.date < toD && end > fromD;
  }
  const s = new Date(ev.start), e = new Date(ev.end);
  return s < to && (e > from || +e === +s && s >= from);
}

export function parseIcs(text, { from, to, feedName = "" } = {}) {
  if (typeof text !== "string" || text.indexOf("BEGIN:VCALENDAR") === -1) throw new Error("not_a_calendar");
  const root = new ICAL.Component(ICAL.parse(text));
  registerTimezones(root);

  const vevents = root.getAllSubcomponents("vevent");
  const masters = new Map();
  const exceptions = [];
  for (const v of vevents) {
    if (v.hasProperty("recurrence-id")) exceptions.push(v);
    else {
      const uid = v.getFirstPropertyValue("uid") || Math.random().toString(36);
      masters.set(uid, new ICAL.Event(v));
    }
  }
  for (const x of exceptions) {
    const ev = new ICAL.Event(x);
    const m = masters.get(ev.uid);
    if (m) m.relateException(ev);
    else masters.set(ev.uid + "#" + x.getFirstPropertyValue("recurrence-id"), ev); // orphan override: show as a single event
  }

  const out = [];
  for (const ev of masters.values()) {
    if (!ev.startDate) continue;
    if (!ev.isRecurring()) {
      if (isCancelled(ev.component)) continue;
      const e = toEvent(ev.startDate, ev.endDate, ev, feedName);
      if (overlaps(e, from, to)) out.push(e);
      continue;
    }
    if (isCancelled(ev.component)) continue;
    const it = ev.iterator();
    let next, n = 0;
    while ((next = it.next()) && n++ < MAX_OCCURRENCES) {
      if (next.toJSDate() >= to) break;
      const d = ev.getOccurrenceDetails(next);
      if (isCancelled(d.item.component)) continue;
      const e = toEvent(d.startDate, d.endDate, d.item, feedName);
      if (overlaps(e, from, to)) out.push(e);
    }
  }

  // Same title at the same moment is shown once.
  const seen = new Set();
  const unique = out.filter((e) => {
    const k = e.title.toLowerCase() + "|" + (e.allDay ? e.date : e.start);
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
  unique.sort((a, b) => (a.allDay ? a.date + "T00" : a.start) < (b.allDay ? b.date + "T00" : b.start) ? -1 : 1);
  return unique;
}
