import assert from "node:assert/strict";
import { describe, it } from "mocha";
import { BOT_AVATARS, pickBotAvatar } from "../src/rooms/botAvatar.js";
import { pickBotName } from "../src/rooms/botName.js";

/** Picks a real name instead of a guest name first, then the one at [position]. */
const realName = (position: number) => {
  let calls = 0;
  return () => (calls++ === 0 ? 0.99 : position);
};

/** Every real name that can come up for the avatar. */
function namesFor(avatar: string): Set<string> {
  const names = new Set<string>();
  for (let step = 0; step < 1_000; step++) {
    names.add(pickBotName(avatar, [], realName(step / 1_000)));
  }
  return names;
}

describe("bot names", () => {
  it("fit the picture", () => {
    for (const avatar of ["🧔🏻", "👨🏽‍💻", "👱🏻‍♂️", "🧙🏻‍♂️", "🧑🏻‍💼"]) {
      assert.ok(namesFor(avatar).has("Murad"), avatar);
      assert.ok(!namesFor(avatar).has("Aysel"), avatar);
    }
    for (const avatar of ["👩🏻‍💼", "🧕🏽", "👱🏽‍♀️", "🦸🏻‍♀️"]) {
      assert.ok(namesFor(avatar).has("Aysel"), avatar);
      assert.ok(!namesFor(avatar).has("Murad"), avatar);
    }
    assert.ok(namesFor("🦊").has("Aysel") && namesFor("🦊").has("Murad"));
  });

  it("are valid nicknames without duplicates", () => {
    const all = [...namesFor("🦊")];
    assert.equal(all.length, 128);
    assert.ok(all.every((name) => name.length >= 2 && name.length <= 20));
  });

  it("never repeat a name of the room, whatever its spelling", () => {
    for (let step = 0; step < 1_000; step++) {
      const name = pickBotName("🧔🏻", ["MURAD Quliyev", "иван", " Can "], realName(step / 1_000));
      assert.ok(!["Murad", "Иван", "Can"].includes(name), name);
    }
  });

  it("about every third bot looks like a guest", () => {
    let guests = 0;
    for (let bot = 0; bot < 10_000; bot++) {
      const name = pickBotName("🧔🏻", []);
      if (name.startsWith("Player ")) {
        guests++;
        assert.match(name, /^Player [0-9A-Za-z]{8}$/);
      }
    }
    assert.ok(guests > 3_000 && guests < 4_000, `${guests} guests`);
  });

  it("no two bots of a room look the same", () => {
    const used: string[] = [];
    while (used.length < BOT_AVATARS.length) used.push(pickBotAvatar(used));
    assert.equal(new Set(used).size, BOT_AVATARS.length);
  });
});
