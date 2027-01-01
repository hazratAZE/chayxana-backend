import {
  createDomino365Game,
  findFirstPlayableDomino365Move,
  passDomino365GameTurn,
  playDomino365GameTile,
  startNextDomino365Round,
  type Domino365GameState,
  type Domino365PlayableMove,
  type Domino365PlayerSetup,
} from "../games/domino/domino365/Domino365Game.js";
import { chooseDomino365BotMove } from "../games/domino/domino365/Domino365BotStrategy.js";
import {
  chooseDomino101BotMove,
  createDomino101Game,
  drawDomino101Tile,
  legalDomino101Moves,
  passDomino101Turn,
  playDomino101Tile,
  startNextDomino101Round,
  type Domino101GameState,
} from "../games/domino/domino101/Domino101Game.js";
import {
  DOMINO101_ROOM_TYPE,
  DOMINO365_ROOM_TYPE,
  type DominoRoomType,
} from "./Domino365RoomListing.js";

/** All that differs between the domino games a room can host. */
export interface DominoRoomRules {
  roomType: DominoRoomType;
  seats: number;
  /** Every size a room of this game may have; the lobby lists them all. */
  seatOptions: readonly number[];
  create(setup: Domino365PlayerSetup[]): Domino365GameState;
  play(game: Domino365GameState, playerId: string, tileId: string, endId?: string): Domino365GameState;
  pass(game: Domino365GameState, playerId: string): Domino365GameState;
  nextRound(game: Domino365GameState): Domino365GameState;
  canPlay(game: Domino365GameState, playerIndex: number): boolean;
  /** The move of a bot, and of a player whose time is up. */
  chooseMove(game: Domino365GameState): Domino365PlayableMove | null;
  stockCount(game: Domino365GameState): number;
  /** The tile the first move must be made with, when clients have to be told. */
  openingTileId(game: Domino365GameState): string;
  draw(game: Domino365GameState, playerId: string): Domino365GameState;
}

export const DOMINO365_RULES: DominoRoomRules = {
  roomType: DOMINO365_ROOM_TYPE,
  seats: 4,
  seatOptions: [4],
  create: (setup) => createDomino365Game(setup),
  play: playDomino365GameTile,
  pass: passDomino365GameTurn,
  nextRound: (game) => startNextDomino365Round(game),
  canPlay: (game, playerIndex) => findFirstPlayableDomino365Move(
    game.board,
    game.players[playerIndex].hand,
    game.roundNumber === 1 && game.board.tiles.length === 0
  ) !== null,
  chooseMove: chooseDomino365BotMove,
  stockCount: () => 0,
  openingTileId: () => "",
  draw: () => { throw new Error("This game has no stock"); },
};

// The room only ever passes back the states that `create` made.
const as101 = (game: Domino365GameState) => game as Domino101GameState;

/** Two opponents with a stock. */
export const DOMINO101_RULES: DominoRoomRules = {
  roomType: DOMINO101_ROOM_TYPE,
  seats: 2,
  seatOptions: [2, 4],
  create: (setup) => createDomino101Game(setup),
  play: (game, ...move) => playDomino101Tile(as101(game), ...move),
  pass: (game, playerId) => passDomino101Turn(as101(game), playerId),
  nextRound: (game) => startNextDomino101Round(as101(game)),
  canPlay: (game, playerIndex) =>
    legalDomino101Moves(as101(game), game.players[playerIndex].hand).length > 0,
  chooseMove: (game) => chooseDomino101BotMove(as101(game)),
  stockCount: (game) => as101(game).stock.length,
  openingTileId: (game) =>
    game.board.tiles.length === 0 ? as101(game).openingTileId ?? "" : "",
  draw: (game, playerId) => drawDomino101Tile(as101(game), playerId),
};

/** Two teams of two; all tiles are dealt, so the stock is empty. */
export const DOMINO101_TEAM_RULES: DominoRoomRules = { ...DOMINO101_RULES, seats: 4 };
