export const DOMINO365_ROOM_TYPE = "domino365" as const;

// Keep in sync with Domino365RoomListing.stakeOptions in the Flutter app.
// 0 is not selectable in the app: it is the value of a room created without a
// stake option.
export const DOMINO365_ALLOWED_STAKES = [
  0, 50, 100, 250, 500, 1000, 2500, 5000, 10000, 15000, 30000, 50000,
] as const;

export interface Domino365ListingMetadata {
  roomType: typeof DOMINO365_ROOM_TYPE;
  players: number;
  maxPlayers: 4;
  stake: number;
  status: string;
  joinable: boolean;
}

export interface Domino365PublicRoomListing extends Domino365ListingMetadata {
  roomId: string;
}

/** Answer of Domino365Room.holdSeatForInvite; crosses processes as JSON. */
export type InviteSeatResult =
  | { ok: true; stake: number }
  | { ok: false; reason: "room_closed" | "room_full" | "already_in_room" };
