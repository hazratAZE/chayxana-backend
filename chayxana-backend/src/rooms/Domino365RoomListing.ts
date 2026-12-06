export const DOMINO365_ROOM_TYPE = "domino365" as const;

// Distinct Domino 365 entryCoins values already present in Flutter's room mocks.
export const DOMINO365_ALLOWED_STAKES = [0, 100, 150, 300, 400] as const;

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
