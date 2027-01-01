import { Domino365LobbyRoom } from "./Domino365LobbyRoom.js";
import { DOMINO101_RULES, type DominoRoomRules } from "./DominoRoomRules.js";

export class Domino101LobbyRoom extends Domino365LobbyRoom {
  protected override get rules(): DominoRoomRules { return DOMINO101_RULES; }
}
