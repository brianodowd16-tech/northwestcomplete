import { describe, expect, it } from "vitest";
import { availability, buildIcs, endFor, getAppointmentType, googleCalendarUrl, isBookable, localParts, slotsForDay, zonedTime } from "@/lib/booking";

const showroom = getAppointmentType("showroom")!;
const survey = getAppointmentType("survey")!;
const NOW = new Date("2027-03-01T08:00:00Z"); // a Monday morning

describe("time zones", () => {
  it("converts Irish local time across daylight saving", () => {
    expect(zonedTime("2027-01-15", "10:00").toISOString()).toBe("2027-01-15T10:00:00.000Z"); // GMT
    expect(zonedTime("2027-07-15", "10:00").toISOString()).toBe("2027-07-15T09:00:00.000Z"); // IST (UTC+1)
    expect(zonedTime("2027-03-28", "10:00").toISOString()).toBe("2027-03-28T09:00:00.000Z"); // day clocks go forward
    expect(localParts(new Date("2027-07-15T09:00:00Z"))).toMatchObject({ date: "2027-07-15", time: "10:00", weekday: 4 });
  });
});

describe("slots", () => {
  it("offers hourly-length visits every 30 minutes within opening hours", () => {
    const s = slotsForDay(showroom, "2027-03-02", [], NOW); // Tuesday, GMT
    expect(s[0]).toBe("2027-03-02T09:30:00.000Z");
    expect(s.at(-1)).toBe("2027-03-02T16:30:00.000Z"); // last 60-min slot before 17:30 close
    expect(s).toHaveLength(15);
  });

  it("is closed on Sundays and bank holidays, and surveys skip Saturdays", () => {
    expect(slotsForDay(showroom, "2027-03-07", [], NOW)).toEqual([]); // Sunday
    expect(slotsForDay(showroom, "2027-03-17", [], NOW)).toEqual([]); // St Patrick's Day
    expect(slotsForDay(survey, "2027-03-06", [], NOW)).toEqual([]); // Saturday
    expect(slotsForDay(showroom, "2027-03-06", [], NOW)[0]).toBe("2027-03-06T10:00:00.000Z");
  });

  it("respects minimum notice", () => {
    const today = slotsForDay(showroom, "2027-03-01", [], NOW); // now 08:00, 3h notice
    expect(today[0]).toBe("2027-03-01T11:00:00.000Z");
    expect(slotsForDay(survey, "2027-03-02", [], NOW)).toEqual([]); // inside 48h
  });

  it("removes a slot only once capacity is used up", () => {
    const b = { type: "showroom", startsAt: "2027-03-02T10:00:00.000Z", endsAt: "2027-03-02T11:00:00.000Z" };
    expect(slotsForDay(showroom, "2027-03-02", [b], NOW)).toContain("2027-03-02T10:00:00.000Z");
    const full = slotsForDay(showroom, "2027-03-02", [b, b], NOW);
    expect(full).not.toContain("2027-03-02T10:00:00.000Z");
    expect(full).not.toContain("2027-03-02T09:30:00.000Z"); // overlaps 10:00–11:00
    expect(full).not.toContain("2027-03-02T10:30:00.000Z");
    expect(full).toContain("2027-03-02T11:00:00.000Z");
  });

  it("validates a requested start", () => {
    expect(isBookable(showroom, "2027-03-02T10:00:00.000Z", [], NOW)).toBe(true);
    expect(isBookable(showroom, "2027-03-02T10:15:00.000Z", [], NOW)).toBe(false);
    expect(isBookable(showroom, "2027-03-02T18:00:00.000Z", [], NOW)).toBe(false);
    expect(availability(showroom, "2027-03-01", 7, [], NOW)).toHaveLength(7);
  });
});

describe("calendar", () => {
  const e = { uid: "abc", startsAt: "2027-03-02T10:00:00.000Z", endsAt: endFor(showroom, "2027-03-02T10:00:00.000Z"), title: "Showroom visit, O'Dowd's", description: "Line 1\nLine, 2", location: "Station Road, Carrick-on-Shannon" };
  it("builds a valid ICS event", () => {
    const ics = buildIcs(e);
    expect(ics).toContain("DTSTART:20270302T100000Z");
    expect(ics).toContain("DTEND:20270302T110000Z");
    expect(ics).toContain("DESCRIPTION:Line 1\\nLine\\, 2");
    expect(ics.split("\r\n")[0]).toBe("BEGIN:VCALENDAR");
  });
  it("builds a Google Calendar link", () => {
    expect(googleCalendarUrl(e)).toContain("dates=20270302T100000Z%2F20270302T110000Z");
  });
});
