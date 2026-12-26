/** Bot gerçək oyunçu kimi görünsün deyə hər gedişdə 3,5–6,5 saniyə "düşünür". */
export const BOT_MOVE_DELAY_MIN_MS = 3_500;
export const BOT_MOVE_DELAY_MAX_MS = 6_500;

/** DOMINO365_BOT_MOVE_DELAY_MS verilibsə, təsadüfi müddət əvəzinə o işlənir. */
export function getBotMoveDelayMs(random: () => number = Math.random): number {
  const configured = process.env.DOMINO365_BOT_MOVE_DELAY_MS?.trim();
  const fixed = configured ? Number(configured) : NaN;
  // Üst hədd 25 saniyəlik növbə vaxtından az qalmalıdır.
  if (Number.isFinite(fixed)) return Math.max(0, Math.min(fixed, 24_000));
  return Math.round(
    BOT_MOVE_DELAY_MIN_MS + random() * (BOT_MOVE_DELAY_MAX_MS - BOT_MOVE_DELAY_MIN_MS)
  );
}
