/** Tətbiqdə profil üçün seçilə bilən avatarlar (`_kAvatars`). */
export const BOT_AVATARS: readonly string[] = [
  "🧑🏻‍💼", "👨🏻‍💻", "🧔🏻", "👱🏻‍♂️", "🧑🏻‍🎤",
  "🧑🏽‍💼", "👨🏽‍💻", "🧔🏽", "👱🏽‍♂️", "🧑🏽‍🎤",
  "👩🏻‍💼", "👩🏻‍💻", "👩🏻‍🎤", "👱🏻‍♀️", "🧕🏻",
  "👩🏽‍💼", "👩🏽‍💻", "👩🏽‍🎤", "👱🏽‍♀️", "🧕🏽",
  "🧙🏻‍♂️", "🦸🏻‍♂️", "🦹🏻‍♂️", "🧙🏻‍♀️", "🦸🏻‍♀️",
  "🐱", "🐶", "🦊", "🐺", "🐻",
];

/** Bir otaqda iki bot eyni avatarla görünmür. */
export function pickBotAvatar(
  used: readonly string[],
  random: () => number = Math.random,
): string {
  const free = BOT_AVATARS.filter((avatar) => !used.includes(avatar));
  return free[Math.floor(random() * free.length)];
}
