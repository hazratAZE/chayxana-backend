import { schema, t, type SchemaType } from "@colyseus/schema";

export const Domino365RoomPlayer = schema({
  sessionId: t.string(),
  playerId: t.string().default(""),
  uid: t.string().default(""),
  name: t.string(),
  teamId: t.string(),
  isBot: t.boolean().default(false),
  seatIndex: t.number().default(0),
  ready: t.boolean().default(false),
  connected: t.boolean().default(true),
  handCount: t.number().default(7),
  /** 0: hələ yüklənməyib. */
  level: t.number().default(0),
  /** Yalnız botlarda: gerçək oyunçunun avatarı profilindən oxunur. */
  avatar: t.string().default(""),
});

export type Domino365RoomPlayer =
  SchemaType<typeof Domino365RoomPlayer>;

export const Domino365PublicAttachment = schema({
  parentTileId: t.string(),
  parentPortId: t.string(),
  tilePortId: t.string(),
});

export type Domino365PublicAttachment =
  SchemaType<typeof Domino365PublicAttachment>;

export const Domino365PublicTile = schema({
  id: t.string(),
  left: t.number(),
  right: t.number(),
  connectedEndId: t.string().default(""),
  matchedValue: t.number().default(-1),
  freeValue: t.number().default(-1),
  attachment: t.ref(Domino365PublicAttachment).optional(),
});

export type Domino365PublicTile =
  SchemaType<typeof Domino365PublicTile>;

export const Domino365PublicOpenEnd = schema({
  id: t.string(),
  value: t.number(),
  sourceTileId: t.string(),
  countsForSpinnerActivation: t.boolean(),
  portId: t.string().default(""),
});

export type Domino365PublicOpenEnd =
  SchemaType<typeof Domino365PublicOpenEnd>;

export const Domino365RoomState = schema({
  status: t.string().default("waiting"),

  players: t.array(Domino365RoomPlayer),

  boardTiles: t.array(Domino365PublicTile),
  openEnds: t.array(Domino365PublicOpenEnd),
  layoutOrder: t.string().default(""),

  scoreA: t.number().default(0),
  scoreB: t.number().default(0),

  currentPlayerId: t.string().default(""),

  roundNumber: t.number().default(1),
  consecutivePasses: t.number().default(0),

  endgameMode: t.boolean().default(false),

  spinnerActive: t.boolean().default(false),
  spinnerTileId: t.string().default(""),
  spinnerValue: t.number().default(-1),

  winnerTeamId: t.string().default(""),

  turnExpiresAt: t.number().default(0),

  /** Növbə elan olunanda qalan vaxt; telefon öz saatını bununla uyğunlaşdırır. */
  turnDurationMs: t.number().default(0),

  /** Domino 101: bazarda qalan daşlar. */
  stockCount: t.number().default(0),

  /** Domino 101: ilk gedişin daşı; boşdursa, məcburi daş yoxdur. */
  openingTileId: t.string().default(""),

  /** Bərabər bağlanan raundlardan növbəti raundun qalibi üçün saxlanılan xal. */
  carriedPoints: t.number().default(0),
});

export type Domino365RoomState =
  SchemaType<typeof Domino365RoomState>;
