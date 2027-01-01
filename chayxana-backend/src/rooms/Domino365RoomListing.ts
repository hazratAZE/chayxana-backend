export const DOMINO365_ROOM_TYPE = "domino365" as const;
export const DOMINO101_ROOM_TYPE = "domino101" as const;

export type DominoRoomType =
  | typeof DOMINO365_ROOM_TYPE
  | typeof DOMINO101_ROOM_TYPE;

/** The names players see. */
export const DOMINO_GAME_TITLES: Readonly<Record<DominoRoomType, string>> = {
  [DOMINO365_ROOM_TYPE]: "Domino 365",
  [DOMINO101_ROOM_TYPE]: "Domino 101",
};

/** Real games: with listings, stakes, invites and gifts. */
export function isDominoRoomType(name: unknown): name is DominoRoomType {
  return name === DOMINO365_ROOM_TYPE || name === DOMINO101_ROOM_TYPE;
}

// Keep in sync with Domino365RoomListing.stakeOptions in the Flutter app.
// 0 is not selectable in the app: it is the value of a room created without a
// stake option.
export const DOMINO365_ALLOWED_STAKES = [
  0, 50, 100, 250, 500, 1000, 2500, 5000, 10000, 15000, 30000, 50000,
] as const;

export interface Domino365ListingMetadata {
  roomType: DominoRoomType;
  players: number;
  maxPlayers: number;
  stake: number;
  status: string;
  joinable: boolean;
}

export interface Domino365PublicRoomListing extends Domino365ListingMetadata {
  roomId: string;
}

/** Answer of Domino365Room.holdSeatForInvite; crosses processes as JSON. */
export type InviteSeatResult =
  | { ok: true; stake: number; game?: DominoRoomType; seats?: number }
  | { ok: false; reason: "room_closed" | "room_full" | "already_in_room" };
