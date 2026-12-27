import assert from "node:assert/strict";
import { describe, it } from "mocha";
import { gameWeekId } from "../src/services/gameWeek.js";

describe("game week", () => {
  it("runs from Monday to Sunday in Baku", () => {
    for (const [moment, week] of [
      // Sunday 23:59 and Monday 00:00 in Baku, four hours ahead of UTC.
      ["2026-12-27T19:59:59.999Z", "2026-12-21"],
      ["2026-12-27T20:00:00.000Z", "2026-12-28"],
      ["2026-12-30T12:00:00.000Z", "2026-12-28"],
      // The week goes on over the new year.
      ["2027-01-03T19:59:59.000Z", "2026-12-28"],
      ["2027-01-03T20:00:00.000Z", "2027-01-04"],
      ["2028-02-29T10:00:00.000Z", "2028-02-28"],
    ]) {
      assert.equal(gameWeekId(new Date(moment)), week, moment);
    }
  });
});
