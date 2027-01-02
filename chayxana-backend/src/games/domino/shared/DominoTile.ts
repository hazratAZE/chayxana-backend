export interface DominoTile {
  id: string;
  left: number;
  right: number;
}

/** What 0-0 costs a player who has nothing else left. */
const LONE_DOUBLE_ZERO_POINTS = 10;

/**
 * The points left in a hand at the end of a round, in every game: the pips, but
 * 10 for a 0-0 that is all alone.
 */
export function dominoHandPoints(hand: readonly DominoTile[]): number {
  return hand.length === 1 && hand[0].left === 0 && hand[0].right === 0
    ? LONE_DOUBLE_ZERO_POINTS
    : hand.reduce((sum, tile) => sum + tile.left + tile.right, 0);
}

export function createDominoTile(
  left: number,
  right: number
): DominoTile {
  if (
    !Number.isInteger(left) ||
    !Number.isInteger(right) ||
    left < 0 ||
    right > 6 ||
    left > right
  ) {
    throw new Error("Invalid domino tile values");
  }

  return {
    id: `${left}-${right}`,
    left,
    right,
  };
}
