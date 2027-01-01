import { randomInt } from "node:crypto";
import { createDominoTile, type DominoTile } from "./DominoTile.js";

export function createDominoSet(): DominoTile[] {
  const tiles: DominoTile[] = [];

  for (let left = 0; left <= 6; left++) {
    for (let right = left; right <= 6; right++) {
      tiles.push(createDominoTile(left, right));
    }
  }

  return tiles;
}

export function shuffleDominoSet(
  tiles: DominoTile[],
  random?: () => number
): DominoTile[] {
  const shuffled = [...tiles];

  for (let i = shuffled.length - 1; i > 0; i--) {
    let j: number;
    if (random) {
      const value = random();
      if (!Number.isFinite(value) || value < 0 || value >= 1) {
        throw new Error("Random number generator must return a value in [0, 1)");
      }
      j = Math.floor(value * (i + 1));
    } else {
      j = randomInt(i + 1);
    }

    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
  }

  return shuffled;
}

export interface DominoDeal {
  hands: DominoTile[][];
  remaining: DominoTile[];
}

export function dealDominoTiles(
  tiles: DominoTile[],
  playerCount: number,
  tilesPerPlayer: number
): DominoDeal {
  if (!Number.isInteger(playerCount) || playerCount < 1) {
    throw new Error("Player count must be a positive integer");
  }

  if (!Number.isInteger(tilesPerPlayer) || tilesPerPlayer < 1) {
    throw new Error("Tiles per player must be a positive integer");
  }

  if (playerCount * tilesPerPlayer > tiles.length) {
    throw new Error("Not enough domino tiles to deal");
  }

  const hands: DominoTile[][] = Array.from(
    { length: playerCount },
    (): DominoTile[] => []
  );

  let index = 0;

  for (let round = 0; round < tilesPerPlayer; round++) {
    for (let player = 0; player < playerCount; player++) {
      hands[player].push(tiles[index++]);
    }
  }

  return {
    hands,
    remaining: tiles.slice(index),
  };
}

/** Bir əldə eyni rəqəmdən ən çox neçə qoşa olmayan daş ola bilər. */
export const MAX_SAME_NUMBER_NON_DOUBLES = 4;

/**
 * Əldə eyni rəqəmdən həddən çox daş yoxdursa true qaytarır: qoşa olmayan ən çox
 * 4, qoşa ilə birlikdə 5 daş. Beləliklə 6 eyni daş heç vaxt bir əldə olmur.
 */
export function isBalancedDominoHand(hand: DominoTile[]): boolean {
  const counts = new Array<number>(7).fill(0);
  for (const { left, right } of hand) {
    if (left === right) continue;
    counts[left]++;
    counts[right]++;
  }
  return counts.every((count) => count <= MAX_SAME_NUMBER_NON_DOUBLES);
}

/** Verilmiş təsadüfi mənbə (testlərdə) uyğun paylama vermirsə, ondan imtina edilir. */
const MAX_CUSTOM_RANDOM_ATTEMPTS = 100;

/**
 * Hər oyunçuya 7 daş paylayır, qalanı bazara düşür. Hansısa əl balanslı deyilsə, bütün daşlar
 * yenidən qarışdırılır: ayrı-ayrı daşları dəyişmək paylamanı təxmin edilən edərdi.
 */
export function dealBalancedDominoes(
  playerCount: number,
  random?: () => number
): DominoDeal {
  for (let attempt = 1; ; attempt++) {
    const tiles = shuffleDominoSet(
      createDominoSet(),
      attempt <= MAX_CUSTOM_RANDOM_ATTEMPTS ? random : undefined
    );
    const deal = dealDominoTiles(tiles, playerCount, 7);
    if (deal.hands.every(isBalancedDominoHand)) return deal;
  }
}

/** Dörd oyunçu üçün: bütün daşlar paylanır. */
export function dealBalancedDominoHands(random?: () => number): DominoTile[][] {
  return dealBalancedDominoes(4, random).hands;
}
