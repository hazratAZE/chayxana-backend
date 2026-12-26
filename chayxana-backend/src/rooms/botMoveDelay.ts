/** Bot gerçək oyunçu kimi görünsün deyə hər gedişdə 1,5–3 saniyə "düşünür". */
export const BOT_MOVE_DELAY_MIN_MS = 1_500;
export const BOT_MOVE_DELAY_MAX_MS = 3_000;
/** Raundun ilk gedişi tətbiqdəki daş qarışdırma animasiyasını (2,6 s) gözləyir. */
export const SHUFFLE_ANIMATION_MS = 2_600;

/** DOMINO365_BOT_MOVE_DELAY_MS verilibsə, təsadüfi müddət əvəzinə o işlənir. */
export function getBotMoveDelayMs(
  isRoundStart: boolean,
  random: () => number = Math.random
): number {
  const configured = process.env.DOMINO365_BOT_MOVE_DELAY_MS?.trim();
  const fixed = configured ? Number(configured) : NaN;
  // Üst hədd 25 saniyəlik növbə vaxtından az qalmalıdır.
  if (Number.isFinite(fixed)) return Math.max(0, Math.min(fixed, 24_000));
  return Math.round(
    (isRoundStart ? SHUFFLE_ANIMATION_MS : 0) + BOT_MOVE_DELAY_MIN_MS + random() * (BOT_MOVE_DELAY_MAX_MS - BOT_MOVE_DELAY_MIN_MS)
  );
}
