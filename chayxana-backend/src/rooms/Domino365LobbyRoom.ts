import {
  matchMaker,
  Room,
  subscribeLobby,
  type Client,
  type IRoomCache,
} from "colyseus";
import {
  DOMINO365_ALLOWED_STAKES,
  type Domino365ListingMetadata,
  type Domino365PublicRoomListing,
} from "./Domino365RoomListing.js";
import { DOMINO365_RULES, type DominoRoomRules } from "./DominoRoomRules.js";

type RoomListingRecord = IRoomCache & {
  metadata?: Partial<Domino365ListingMetadata>;
};

/** Publishes a sanitized real-time list containing only joinable Domino 365 rooms. */
export class Domino365LobbyRoom extends Room {
  protected get rules(): DominoRoomRules { return DOMINO365_RULES; }

  private readonly listings = new Map<string, Domino365PublicRoomListing>();
  private readonly changedDuringInitialLoad = new Set<string>();
  private unsubscribeLobby?: () => void;
  private initialized = false;

  async onCreate(): Promise<void> {
    await this.setMatchmaking({ unlisted: true });

    this.onMessage("get_rooms", (client: Client) => {
      void this.sendCurrentSnapshot(client);
    });

    this.unsubscribeLobby = await subscribeLobby((roomId, listing) => {
      if (!this.initialized) this.changedDuringInitialLoad.add(roomId);
      this.applyListing(roomId, listing as RoomListingRecord | null);
    });

    const initialRooms = await matchMaker.query({
      name: this.rules.roomType,
      private: false,
      unlisted: false,
      locked: false,
    });

    for (const room of initialRooms) {
      if (!this.changedDuringInitialLoad.has(room.roomId)) {
        this.applyListing(room.roomId, room as RoomListingRecord);
      }
    }
    this.initialized = true;
  }

  onJoin(client: Client): void {
    client.send("rooms", this.snapshot());
  }

  private async sendCurrentSnapshot(client: Client): Promise<void> {
    try {
      const rooms = await matchMaker.query({
        name: this.rules.roomType,
        private: false,
        unlisted: false,
        locked: false,
      });
      const snapshot = rooms
        .filter((room) => this.isJoinableDominoRoom(room as RoomListingRecord))
        .map((room) => this.toPublicListing(room as RoomListingRecord));
      client.send("rooms", snapshot);
    } catch (error) {
      console.error("Failed to query current Domino 365 rooms:", error);
      client.send("rooms", this.snapshot());
    }
  }

  onDispose(): void {
    this.unsubscribeLobby?.();
    this.unsubscribeLobby = undefined;
    this.listings.clear();
  }

  private applyListing(roomId: string, room: RoomListingRecord | null): void {
    if (!this.isJoinableDominoRoom(room)) {
      if (this.listings.delete(roomId) && this.initialized) {
        this.broadcast("rooms", this.snapshot());
      }
      return;
    }

    const safeListing = this.toPublicListing({ ...room, roomId });
    const previous = this.listings.get(roomId);
    if (JSON.stringify(previous) === JSON.stringify(safeListing)) return;

    this.listings.set(roomId, safeListing);
    if (this.initialized) this.broadcast("rooms", this.snapshot());
  }

  private isJoinableDominoRoom(
    room: RoomListingRecord | null
  ): room is RoomListingRecord & {
    roomId: string;
    metadata: Domino365ListingMetadata;
  } {
    if (
      !room ||
      room.name !== this.rules.roomType ||
      room.private !== false ||
      room.unlisted === true ||
      room.locked === true
    ) {
      return false;
    }

    const metadata = room.metadata;
    return Boolean(
      metadata &&
        metadata.roomType === this.rules.roomType &&
        metadata.status === "waiting" &&
        metadata.joinable === true &&
        this.rules.seatOptions.includes(metadata.maxPlayers!) &&
        Number.isInteger(metadata.players) &&
        metadata.players! >= 0 &&
        metadata.players! < metadata.maxPlayers! &&
        Number.isInteger(metadata.stake) &&
        DOMINO365_ALLOWED_STAKES.includes(
          metadata.stake as (typeof DOMINO365_ALLOWED_STAKES)[number]
        )
    );
  }

  private toPublicListing(
    room: RoomListingRecord & { roomId: string }
  ): Domino365PublicRoomListing {
    const metadata = room.metadata!;
    return {
      roomId: room.roomId,
      roomType: this.rules.roomType,
      players: metadata.players!,
      maxPlayers: metadata.maxPlayers!,
      stake: metadata.stake!,
      status: metadata.status!,
      joinable: true,
    };
  }

  private snapshot(): Domino365PublicRoomListing[] {
    return [...this.listings.values()].map((listing) => ({ ...listing }));
  }
}
