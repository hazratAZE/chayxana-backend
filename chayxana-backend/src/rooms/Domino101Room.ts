import { Domino365Room } from "./Domino365Room.js";
import { DOMINO101_RULES, type DominoRoomRules } from "./DominoRoomRules.js";

/** Seats, stakes, bots, invites and reconnects work as in Domino 365. */
export class Domino101Room extends Domino365Room {
  protected override get rules(): DominoRoomRules { return DOMINO101_RULES; }
}
