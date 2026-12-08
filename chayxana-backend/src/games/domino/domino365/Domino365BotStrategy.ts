import { randomInt } from "node:crypto";
import { canPlaceDomino365Tile } from "./Domino365Board.js";
import {
  isDomino365OpeningTile,
  type Domino365GameState,
  type Domino365PlayableMove,
} from "./Domino365Game.js";

/** Returns a legal tile/end choice, or null when the game engine must process a pass. */
export function chooseDomino365BotMove(
  game: Domino365GameState
): Domino365PlayableMove | null {
  const player = game.players[game.currentPlayerIndex];
  if (!player) return null;

  const moves: Domino365PlayableMove[] = [];
  if (game.board.tiles.length === 0) {
    if (game.roundNumber === 1) {
      const openingTile = player.hand.find(isDomino365OpeningTile);
      return openingTile ? { tileId: openingTile.id } : null;
    }
    for (const tile of player.hand) moves.push({ tileId: tile.id });
  } else {
    for (const tile of player.hand) {
      for (const end of game.board.openEnds) {
        if (canPlaceDomino365Tile(game.board, tile, end.id)) {
          moves.push({ tileId: tile.id, endId: end.id });
        }
      }
    }
  }
  if (moves.length === 0) return null;
  return moves[randomInt(moves.length)];
}
