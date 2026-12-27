export type GameOutcome = "win" | "loss" | "draw";

/** Bitmiş oyuna görə XP. Yarımçıq çıxan oyunçu nəticəyə düşmür və heç nə almır. */
export const GAME_XP: Readonly<Record<GameOutcome, number>> = {
  win: 100,
  loss: 40,
  draw: 40,
};

/** 2-ci səviyyə üçün lazım olan XP; hər növbəti səviyyə bu qədər çox istəyir. */
const FIRST_LEVEL_XP = 100;
const LEVEL_XP_STEP = 50;

/** Səviyyə mükafatı; hər 10-cu səviyyədə adi mükafatın əvəzinə böyüyü verilir. */
export const LEVEL_REWARD_COINS = 50;
export const MILESTONE_REWARD_COINS = 250;
const MILESTONE_LEVELS = 10;

/** previousLevel-dən sonra çatılan bütün səviyyələrin mükafatı. */
export function levelRewardCoins(previousLevel: number, level: number): number {
  let coins = 0;
  for (let reached = previousLevel + 1; reached <= level; reached++) {
    coins += reached % MILESTONE_LEVELS === 0
      ? MILESTONE_REWARD_COINS
      : LEVEL_REWARD_COINS;
  }
  return coins;
}

const DEFAULT_BOT_LEVEL = 4;
const BOT_LEVEL_SPREAD = 3;

/** Botun səviyyəsi masadakı gerçək oyunçuların orta səviyyəsinə yaxın olur. */
export function pickBotLevel(
  realLevels: number[],
  random: () => number = Math.random,
): number {
  const known = realLevels.filter((level) => level > 0);
  const average = known.length === 0
    ? DEFAULT_BOT_LEVEL
    : Math.round(known.reduce((sum, level) => sum + level, 0) / known.length);
  const offset = Math.floor(random() * (2 * BOT_LEVEL_SPREAD + 1)) - BOT_LEVEL_SPREAD;
  return Math.max(1, average + offset);
}

export interface PlayerLevel {
  level: number;
  /** Bu səviyyədə toplanmış XP. */
  xpInLevel: number;
  /** Bu səviyyədən növbətiyə keçmək üçün lazım olan XP. */
  xpForNextLevel: number;
}

/**
 * Oyun başlayanda masada başqa gerçək oyunçu yox idisə, XP yarıdır: botlarla
 * oynayıb asanlıqla səviyyə yığmaq olmasın.
 */
export function xpForGame(outcome: GameOutcome, realPlayers: number): number {
  const xp = GAME_XP[outcome];
  return realPlayers > 1 ? xp : Math.floor(xp / 2);
}

/** XP sistemindən əvvəl oynanmış oyunlara görə başlanğıc XP. */
export function xpFromPastGames(games: {
  wins: number;
  losses: number;
  draws: number;
}): number {
  return games.wins * GAME_XP.win +
    games.losses * GAME_XP.loss +
    games.draws * GAME_XP.draw;
}

/** Verilmiş səviyyəyə çatmaq üçün cəmi lazım olan XP. */
export function xpToReachLevel(level: number): number {
  const steps = level - 1;
  return steps * FIRST_LEVEL_XP + (LEVEL_XP_STEP * steps * (steps - 1)) / 2;
}

export function levelForXp(xp: number): PlayerLevel {
  if (!Number.isSafeInteger(xp) || xp < 0) {
    throw new Error("XP must be a non-negative integer");
  }
  // xpToReachLevel(level) <= xp bərabərsizliyinin kvadrat tənlikdən həlli.
  const half = FIRST_LEVEL_XP - LEVEL_XP_STEP / 2;
  let level = 1 + Math.floor(
    (Math.sqrt(half * half + 2 * LEVEL_XP_STEP * xp) - half) / LEVEL_XP_STEP
  );
  // Kök alarkən yuvarlaqlaşma sərhəddə bir səviyyə yanıla bilər.
  while (xpToReachLevel(level) > xp) level--;
  while (xpToReachLevel(level + 1) <= xp) level++;

  const start = xpToReachLevel(level);
  return {
    level,
    xpInLevel: xp - start,
    xpForNextLevel: xpToReachLevel(level + 1) - start,
  };
}
