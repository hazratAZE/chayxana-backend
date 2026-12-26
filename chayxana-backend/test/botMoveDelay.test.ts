import assert from "assert";
import {
  BOT_MOVE_DELAY_MAX_MS,
  BOT_MOVE_DELAY_MIN_MS,
  SHUFFLE_ANIMATION_MS,
  getBotMoveDelayMs,
} from "../src/rooms/botMoveDelay.js";

describe("bot move delay", () => {
  const previous = process.env.DOMINO365_BOT_MOVE_DELAY_MS;
  beforeEach(() => { delete process.env.DOMINO365_BOT_MOVE_DELAY_MS; });
  afterEach(() => {
    if (previous === undefined) delete process.env.DOMINO365_BOT_MOVE_DELAY_MS;
    else process.env.DOMINO365_BOT_MOVE_DELAY_MS = previous;
  });

  it("varies around two seconds by default", () => {
    assert.strictEqual(getBotMoveDelayMs(false, () => 0), BOT_MOVE_DELAY_MIN_MS);
    assert.strictEqual(getBotMoveDelayMs(false, () => 0.5), 2_250);
    assert.strictEqual(getBotMoveDelayMs(false, () => 1), BOT_MOVE_DELAY_MAX_MS);
  });

  it("waits for the shuffle before the first move of a round", () => {
    assert.strictEqual(
      getBotMoveDelayMs(true, () => 0),
      SHUFFLE_ANIMATION_MS + BOT_MOVE_DELAY_MIN_MS
    );
  });

  it("uses the configured delay and ignores invalid values", () => {
    process.env.DOMINO365_BOT_MOVE_DELAY_MS = "15";
    assert.strictEqual(getBotMoveDelayMs(false), 15);
    assert.strictEqual(getBotMoveDelayMs(true), 15);
    process.env.DOMINO365_BOT_MOVE_DELAY_MS = "90000";
    assert.strictEqual(getBotMoveDelayMs(false), 24_000);
    for (const invalid of ["", "abc"]) {
      process.env.DOMINO365_BOT_MOVE_DELAY_MS = invalid;
      assert.strictEqual(getBotMoveDelayMs(false, () => 0.5), 2_250);
    }
  });
});
