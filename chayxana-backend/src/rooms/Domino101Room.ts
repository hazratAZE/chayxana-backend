import { ServerError } from "colyseus";
import { Domino365Room } from "./Domino365Room.js";
import {
  DOMINO101_RULES,
  DOMINO101_TEAM_RULES,
  type DominoRoomRules,
} from "./DominoRoomRules.js";

/** Seats, stakes, bots, invites and reconnects work as in Domino 365. */
export class Domino101Room extends Domino365Room {
  private roomRules: DominoRoomRules = DOMINO101_RULES;

  protected override get rules(): DominoRoomRules { return this.roomRules; }

  /** The creator chooses `players`: 2 (the default) or 4. */
  override async onCreate(
    options: { stake?: unknown; players?: unknown } = {}
  ): Promise<void> {
    const players = options.players ?? DOMINO101_RULES.seats;
    const rules = [DOMINO101_RULES, DOMINO101_TEAM_RULES]
      .find((item) => item.seats === players);
    if (!rules) throw new ServerError(400, "Invalid Domino 101 player count");
    this.roomRules = rules;
    await super.onCreate(options);
  }
}
