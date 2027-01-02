import { Room, ServerError, type Client, Delayed } from "colyseus";

import { verifyToken, type AuthUser } from "../services/firebase.js";

import {
  Domino365RoomState,
  Domino365RoomPlayer,
  Domino365PublicTile,
  Domino365PublicAttachment,
  Domino365PublicOpenEnd,
} from "./schema/Domino365RoomState.js";

import {
  type Domino365GameState,
} from "../games/domino/domino365/Domino365Game.js";
import { getDomino365LayoutOrder } from "../games/domino/domino365/Domino365Board.js";
import {
  loadPlayerLevel,
  recordDomino365CompletedGame,
  type Domino365PlayerProgress,
} from "../services/domino365Stats.js";
import { pickBotLevel } from "../services/playerLevel.js";
import {
  getStakeLedger,
  INSUFFICIENT_BALANCE,
  InsufficientBalanceError,
  prizePerWinner,
  type RoomStake,
} from "../services/roomStakes.js";
import {
  DOMINO365_ALLOWED_STAKES,
  DOMINO_GAME_TITLES,
  type Domino365ListingMetadata,
  type InviteSeatResult,
} from "./Domino365RoomListing.js";
import { DOMINO365_RULES, type DominoRoomRules } from "./DominoRoomRules.js";
import { dominoHandPoints } from "../games/domino/shared/DominoTile.js";
import { pickBotAvatar } from "./botAvatar.js";
import { pickBotName } from "./botName.js";
import { getBotMoveDelayMs, SHUFFLE_ANIMATION_MS } from "./botMoveDelay.js";

function maskUid(uid: string | undefined): string {
  if (!uid) return "unknown";
  if (uid.length <= 8) return uid.slice(0, 2) + "***" + uid.slice(-2);
  return uid.slice(0, 4) + "..." + uid.slice(-4);
}

/** Mühit dəyişənindən müddət; yoxdursa və ya səhvdirsə defaultMs. */
function getDurationMs(value: string | undefined, defaultMs: number): number {
  const parsed = Number(value ?? defaultMs);
  return Number.isFinite(parsed) ? Math.max(0, Math.min(parsed, 120_000)) : defaultMs;
}

const INVITE_SEAT_HOLD_MS = 30_000;

/** Bazardan götürülən hər daşdan sonra düşünməyə ən azı bu qədər vaxt qalır. */
const MIN_TURN_AFTER_DRAW_MS = 10_000;
/** Botun bazardan ardıcıl götürdüyü daşların arası. */
const BOT_DRAW_DELAY_MS = 800;

export class Domino365Room extends Room<{
  state: Domino365RoomState;
  metadata: Domino365ListingMetadata;
}> {
  /** Başqa domino oyunları yalnız bununla fərqlənir (bax: Domino101Room). */
  protected get rules(): DominoRoomRules { return DOMINO365_RULES; }

  /** Siyahıda görünən əsl otaq; debug bot otağı deyil. */
  private get isPublicRoom(): boolean {
    return this.roomName === this.rules.roomType;
  }

  private game: Domino365GameState | null = null;
  private turnTimer: Delayed | null = null;
  // Daşı olmayan oyunçunun pası hamıya göstərilərkən növbə onda qalır.
  private passTimer: Delayed | null = null;
  private startCountdownTimer: Delayed | null = null;
  private startCountdownEndsAt = 0;
  private readyDeadlineTimer: Delayed | null = null;
  private readyDeadlineEndsAt = 0;
  private roundBreakTimer: Delayed | null = null;
  private readonly turnTimeoutMs = 25000;
  private stake = 0;
  private listingUpdate: Promise<void> = Promise.resolve();
  private roomCleanupTimer: Delayed | null = null;
  private botFillTimer: Delayed | null = null;
  private botTurnTimer: Delayed | null = null;
  private isDisposed = false;
  private readonly botFillIntervalMs = 5000;
  private statsRecordingStarted = false;
  // XP hesabı üçün: sonradan çıxanlar da sayılır.
  private realPlayersAtStart = 0;
  // Testlər Firestore əvəzinə öz funksiyasını verir.
  private recordCompletedGame = recordDomino365CompletedGame;
  private botFillEpoch = 0;
  private autoBotIdSequence = 0;
  private turnEpoch = 0;
  /** Növbədəki oyunçu bu növbədə bazardan daş götürüb. */
  private hasJustDrawn = false;
  // Server-daxili UID xəritəsi: sessionId -> firebase uid (Public Schema-ya çıxarılmır)
  private playerUids = new Map<string, string>();
  // Mərci hazırda balansdan çıxılan, hələ yer tutmamış oyunçular: sessionId -> uid
  private pendingJoins = new Map<string, string>();
  // Balansdan çıxılmış, hələ nə qaytarılmış, nə də uduşa çevrilmiş mərclər.
  private openStakes = new Map<string, RoomStake>();
  private settlements = new Set<Promise<void>>();
  // Dəvət olunmuş dostlar üçün saxlanılan yerlər: uid -> bitmə timer-i
  private heldInvites = new Map<string, Delayed>();

  async onCreate(options: { stake?: unknown } = {}): Promise<void> {
    console.log("Domino365 Room created:", this.roomId);

    this.setState(new Domino365RoomState());
    this.maxClients = this.rules.seats;

    if (this.isPublicRoom) {
      this.stake = this.validateStake(options.stake);
      await this.setMatchmaking({
        metadata: this.getListingMetadata(),
        private: false,
        unlisted: false,
      });
    } else {
      // The debug bot room remains matchable, but is not a public listing.
      await this.setMatchmaking({ unlisted: true });
    }

    this.onMessage(
      "set_name",
      (client: Client, message: { name?: string }) => {
        if (this.state.status !== "waiting") return;
        if (typeof message?.name !== "string") return;

        const player = this.state.players.find(
          (item) => item.sessionId === client.sessionId
        );

        if (!player) return;

        const name = message.name.trim().slice(0, 20);

        if (name.length > 0) {
          player.name = name;
          this.broadcastWaitingRoomUpdated();
        }
      }
    );

    // Oyunçu şəxsi daşlarını istədikdə.
    this.onMessage("get_hand", (client: Client) => {
      this.sendPrivateHand(client);
    });

    // Klient qoşulduqda aktual gözləmə otağı siyahısını birbaşa istəyə bilər.
    this.onMessage("get_waiting_room", (client: Client) => {
      client.send("waiting_room_updated", this.getWaitingRoomPayload());
    });

    // Müvəqqəti real-time mesajlaşma testi.
    this.onMessage(
      "play_tile",
      (
        client: Client,
        message: { tileId?: string; endId?: string }
      ) => {
        if (!this.game || this.state.status === "abandoned") return;

        try {
          if (typeof message?.tileId !== "string") {
            throw new Error("Invalid tile ID");
          }

          if (
            message.endId !== undefined &&
            typeof message.endId !== "string"
          ) {
            throw new Error("Invalid end ID");
          }

          this.executePlay(client.sessionId, message.tileId, message.endId);
        } catch (error) {
          this.sendGameError(client, error);
        }
      }
    );

    // Domino 101: oynaya bilməyən oyunçu bazardan bir daş götürür.
    this.onMessage("draw_tile", (client: Client) => {
      if (!this.game || this.state.status === "abandoned") return;

      try {
        this.executeDraw(client.sessionId);
      } catch (error) {
        this.sendGameError(client, error);
      }
    });

    // Oyunçu yalnız oynana bilən daşı yoxdursa pass edə bilər.
    this.onMessage("pass_turn", (client: Client) => {
      if (!this.game || this.state.status === "abandoned") return;

      try {
        this.executePass(client.sessionId);
      } catch (error) {
        this.sendGameError(client, error);
      }
    });

    // Oyunçu gözləmə otağında oyuna, sonra isə növbəti raunda hazır olduğunu bildirir.
    this.onMessage("ready", (client: Client) => {
      if (this.state.status === "waiting") {
        this.markReadyInWaitingRoom(client);
        return;
      }

      if (!this.game || this.state.status === "abandoned") return;

      try {
        // Oyunçu otaqda olmalıdır.
        const player = this.state.players.find(
          (item) => item.sessionId === client.sessionId
        );

        if (!player) {
          throw new Error("Player is not in this room");
        }

        // Oyun artıq bitibsə yeni raund başlaya bilməz.
        if (this.game.status === "finished") {
          throw new Error("Game has already finished");
        }

        // Raund arası vaxtı bitibsə, gecikmiş Ready artıq lazım deyil.
        if (this.game.status === "playing") return;

        // Ready yalnız raund bitdikdən sonra mümkündür.
        if (this.game.status !== "round_ended") {
          throw new Error("Cannot ready up before round ends");
        }

        // Eyni oyunçu ikinci dəfə Ready göndərməsin.
        if (player.ready) return;

        player.ready = true;

        const readyCount = this.state.players.filter(
          (item) => item.ready
        ).length;

        // Digər oyunçulara Ready məlumatı göndərilir.
        this.broadcast("player_ready", {
          playerId: client.sessionId,
          readyCount,
          totalPlayers: this.rules.seats,
        });

        console.log(
          `Player ready: ${player.name} (${readyCount}/${this.rules.seats})`
        );

        this.startNextRoundIfReady();
      } catch (error) {
        this.sendGameError(client, error);
      }
    });
  }

  /**
   * Növbəti raund hazır olmayanı sonsuz gözləmir. Tətbiq özü 10 saniyədən
   * sonra Ready göndərir, ona görə hədd ondan bir az uzundur.
   */
  private startRoundBreak(): void {
    this.clearRoundBreak();
    this.roundBreakTimer = this.clock.setTimeout(() => {
      this.roundBreakTimer = null;
      if (this.game?.status !== "round_ended" ||
          this.state.status === "abandoned") return;
      for (const player of this.state.players) player.ready = true;
      try {
        this.startNextRoundIfReady();
      } catch (error) {
        console.error("Starting the next round failed:", error);
      }
    }, getDurationMs(process.env.DOMINO365_ROUND_BREAK_MS, 15_000));
  }

  private clearRoundBreak(): void {
    this.roundBreakTimer?.clear();
    this.roundBreakTimer = null;
  }

  private startNextRoundIfReady(): void {
    if (this.game?.status !== "round_ended") return;

    // Bütün oyunçular hazır olmayıbsa gözləyirik.
    if (!this.state.players.every((item) => item.ready)) return;

    this.clearRoundBreak();

    // Hamı hazırdırsa növbəti raund başlayır.
    this.game = this.rules.nextRound(this.game);

    // Ready vəziyyətləri sıfırlanır.
    for (const roomPlayer of this.state.players) {
      roomPlayer.ready = roomPlayer.isBot;
    }

    this.syncPublicState();

    // Hər oyunçuya yeni əl göndərilir.
    this.sendAllPrivateHands();

    this.broadcast("round_started", {
      roundNumber: this.game.roundNumber,
      currentPlayerId:
        this.game.players[this.game.currentPlayerIndex].playerId,
      scoreA: this.game.scores.A,
      scoreB: this.game.scores.B,
      endgameMode: this.game.endgameMode,
    });

    this.startFirstTurnTimer();

    console.log(
      `Domino365 Round ${this.game.roundNumber} started!`
    );
  }

  async onAuth(
    client: Client,
    options: { token?: string; name?: string }
  ): Promise<AuthUser> {
    try {
      const user = await verifyToken(options?.token, options);
      if (!user || !user.uid) {
        throw new Error("Token does not contain a valid UID");
      }
      return user;
    } catch (error) {
      throw new ServerError(
        401,
        error instanceof Error ? error.message : "Authentication failed"
      );
    }
  }

  async onJoin(
    client: Client,
    options: { name?: string },
    auth?: AuthUser
  ): Promise<void> {
    console.log(
      "Domino365 Player joined:",
      client.sessionId,
      options?.name
    );

    const uid = auth?.uid;
    const isInvited = this.releaseInvite(uid);
    this.assertCanJoin(uid, isInvited);

    if (this.stake > 0) {
      // Yer balans yoxlanarkən saxlanılır ki, onu bot və ya başqası tutmasın.
      this.pendingJoins.set(client.sessionId, uid);
      try {
        await this.chargeStake(client.sessionId, uid);
      } finally {
        this.pendingJoins.delete(client.sessionId);
        this.scheduleBotFill();
      }
      try {
        this.assertCanJoin(uid, isInvited);
      } catch (error) {
        await this.refundStake(client.sessionId);
        throw error;
      }
    }

    const slot = this.state.players.length;
    this.playerUids.set(client.sessionId, uid);

    const teamId = slot % 2 === 0 ? "A" : "B";

    const name =
      typeof options?.name === "string" &&
      options.name.trim().length > 0
        ? options.name.trim().slice(0, 20)
        : (auth?.name || `Player ${slot + 1}`);

    const player = new Domino365RoomPlayer();

    player.sessionId = client.sessionId;
    player.playerId = client.sessionId;
    player.uid = uid;
    player.name = name;
    player.teamId = teamId;
    player.isBot = false;
    player.seatIndex = slot;
    player.ready = false;
    player.connected = true;
    player.handCount = 7;

    this.state.players.push(player);
    void this.showLevel(player, uid);

    console.log(
      `[Room ${this.roomId}] onJoin: sessionId=${client.sessionId}, uid=${maskUid(uid)}, name="${name}", seat=${slot}, clients=${this.clients.length}, statePlayers=${this.state.players.length}`
    );

    this.broadcast("player_joined", {
      playerId: client.sessionId,
      uid,
      name,
      teamId,
      seatIndex: slot,
      playerCount: this.state.players.length,
    });

    this.broadcastWaitingRoomUpdated();

    this.syncSeatLock();
    this.updateWaitingTimers();
    if (this.isPublicRoom) {
      this.scheduleBotFill();
    }
    await this.syncPublicListing();
  }

  /**
   * Dostu dəvət edən oyunçunun sorğusu (services/gameInvites.ts çağırır).
   * Botlar otağı saniyələr içində doldurduğu üçün dostun yeri bir müddət
   * saxlanılır; otaq doludursa, bot yerini boşaldır.
   */
  holdSeatForInvite(senderUid: string, recipientUid: string): InviteSeatResult {
    if (!this.isPublicRoom || this.state.status !== "waiting") {
      return { ok: false, reason: "room_closed" };
    }
    if (!this.playerOf(senderUid)) return { ok: false, reason: "room_closed" };
    if (this.playerOf(recipientUid)) return { ok: false, reason: "already_in_room" };
    if (this.state.players.filter((player) => !player.isBot).length +
        this.pendingJoins.size >= this.rules.seats) {
      return { ok: false, reason: "room_full" };
    }

    this.heldInvites.get(recipientUid)?.clear();
    this.heldInvites.set(recipientUid, this.clock.setTimeout(() => {
      this.heldInvites.delete(recipientUid);
      this.scheduleBotFill();
      void this.syncPublicListing();
    }, INVITE_SEAT_HOLD_MS));

    while (this.state.players.length + this.pendingJoins.size + this.heldInvites.size > this.rules.seats) {
      const botIndex = this.state.players.map((player) => player.isBot).lastIndexOf(true);
      if (botIndex === -1) break;
      this.removeWaitingSeat(botIndex);
    }
    void this.syncPublicListing();
    return {
      ok: true,
      stake: this.stake,
      game: this.rules.roomType,
      seats: this.rules.seats,
    };
  }

  private playerOf(uid: string): Domino365RoomPlayer | undefined {
    return this.state.players.find(
      (player) => !player.isBot && this.playerUids.get(player.sessionId) === uid
    );
  }

  /** Hədiyyə yalnız bu masadakı iki gerçək oyunçu arasında ola bilər. */
  seatsBoth(firstUid: string, secondUid: string): boolean {
    return Boolean(this.playerOf(firstUid) && this.playerOf(secondUid));
  }

  /** Ödənilmiş hədiyyəni masadakılara göstərir (services/gifts.ts çağırır). */
  showGift(senderUid: string, recipientUid: string, giftId: string): void {
    const sender = this.playerOf(senderUid);
    const recipient = this.playerOf(recipientUid);
    if (!sender || !recipient) return;
    this.broadcast("gift_sent", {
      fromPlayerId: sender.playerId,
      toPlayerId: recipient.playerId,
      giftId,
    });
  }

  private releaseInvite(uid: string | undefined): boolean {
    const hold = uid === undefined ? undefined : this.heldInvites.get(uid);
    if (!hold) return false;
    hold.clear();
    return this.heldInvites.delete(uid!);
  }

  private releaseAllInvites(): void {
    for (const uid of [...this.heldInvites.keys()]) this.releaseInvite(uid);
  }

  private assertCanJoin(
    uid: string | undefined,
    isInvited: boolean
  ): asserts uid is string {
    if (this.state.status !== "waiting") {
      throw new ServerError(403, "Game has already started");
    }
    // Dəvət olunmuş dostların yeri kənar oyunçulara verilmir.
    const heldSeats = isInvited ? 0 : this.heldInvites.size;
    if (this.state.players.length + this.pendingJoins.size + heldSeats >= this.rules.seats) {
      throw new ServerError(403, "Room is full");
    }
    if (!uid) {
      throw new ServerError(401, "Unauthorized player");
    }

    // Eyni otaqda eyni UID ilə artıq oyunçu varsa (qoşulu, qoşulan və ya reconnect gözləyən), yeni join-i blokla
    const alreadyInRoom =
      [...this.pendingJoins.values()].includes(uid) ||
      this.state.players.some(
        (player) => this.playerUids.get(player.sessionId) === uid
      );
    if (alreadyInRoom) {
      throw new ServerError(409, "User is already in this room");
    }
  }

  private async chargeStake(sessionId: string, uid: string): Promise<void> {
    const stake = {
      uid, sessionId, roomId: this.roomId, amount: this.stake, game: this.rules.roomType,
    };
    this.openStakes.set(sessionId, stake);
    try {
      await getStakeLedger().charge(stake);
    } catch (error) {
      if (error instanceof InsufficientBalanceError) {
        this.openStakes.delete(sessionId);
        throw new ServerError(402, INSUFFICIENT_BALANCE);
      }
      console.error(`[Room ${this.roomId}] stake charge failed:`, error);
      // Cavab itibsə, məbləğ çıxılmış ola bilər; çıxılmayıbsa refund heç nə etmir.
      await this.refundStake(sessionId);
      throw new ServerError(503, "Stake could not be charged");
    }
  }

  private refundStake(sessionId: string): Promise<void> {
    return this.settleStake(sessionId, "refund");
  }

  /** Mərc yalnız bir dəfə bağlanır: geri qaytarılır, uduşu ödənilir və ya itirilir. */
  private settleStake(
    sessionId: string,
    action: "refund" | "payPrize" | "forfeit"
  ): Promise<void> {
    const stake = this.openStakes.get(sessionId);
    if (!stake) return Promise.resolve();
    this.openStakes.delete(sessionId);

    const settlement = this.runSettlement(stake, action);
    this.settlements.add(settlement);
    return settlement.finally(() => this.settlements.delete(settlement));
  }

  private async runSettlement(
    stake: RoomStake,
    action: "refund" | "payPrize" | "forfeit"
  ): Promise<void> {
    for (let attempt = 1; attempt <= 3; attempt++) {
      try {
        await getStakeLedger()[action](stake);
        return;
      } catch (error) {
        if (attempt === 3) {
          console.error(
            `[Room ${this.roomId}] stake ${action} failed: sessionId=${stake.sessionId}, uid=${maskUid(stake.uid)}, stake=${stake.amount}`,
            error
          );
          return;
        }
        await new Promise((resolve) => setTimeout(resolve, attempt * 500));
      }
    }
  }

  /** Bank (botlar daxil hər yerin mərci) qaliblər arasında bölünür. */
  private payWinners(winnerTeamId: string | null): void {
    for (const player of this.game?.players ?? []) {
      if (player.teamId === winnerTeamId) {
        void this.settleStake(player.playerId, "payPrize");
      }
    }
    for (const sessionId of [...this.openStakes.keys()]) {
      void this.settleStake(sessionId, "forfeit");
    }
  }

  // Server yenilənəndə yarımçıq qalan oyuna görə heç kim pul itirməsin.
  onBeforeShutdown(): void {
    if (this.game) this.abandonGame();
    super.onBeforeShutdown();
  }

  // İnternet bağlantısı gözlənilmədən kəsildikdə.
  async onDrop(client: Client, code: number): Promise<void> {
    const player = this.state.players.find(
      (item) => item.sessionId === client.sessionId
    );

    if (!player) return;

    player.connected = false;

    const uid = this.playerUids.get(client.sessionId);
    console.log(
      `[Room ${this.roomId}] onDrop: sessionId=${client.sessionId}, uid=${maskUid(uid)}, name="${player.name}", code=${code}, clients=${this.clients.length}, statePlayers=${this.state.players.length}`
    );

    // Oyunda boş yer heç kimi gözlətmir, ona görə daha uzun saxlanılır.
    const secondsKept =
      this.state.status === "playing" || this.state.status === "round_ended"
        ? 60
        : 30;

    // Növbənin vaxtı dayanmır: yoxsa bağlantını təkrar-təkrar kəsən oyunçu
    // masanı istədiyi qədər gözlədə bilərdi. Vaxt bitəndə onun yerinə oynanılır.
    this.broadcast("player_disconnected", {
      playerId: client.sessionId,
      playerName: player.name,
      reconnectTimeout: secondsKept,
    });

    if (this.state.status === "waiting") {
      this.broadcastWaitingRoomUpdated();
      this.updateWaitingTimers();
    }

    try {
      await this.allowReconnection(client, secondsKept);

      console.log(
        `Domino365 Reconnection successful: ${player.name}`
      );

    } catch (error) {
      console.log(
        `Domino365 Reconnection failed: ${player.name}`
      );
      // Colyseus bundan sonra onLeave çağırır; yeri orada bot tutur.
    }
  }

  // Oyunçu yenidən qoşulduqda.
  onReconnect(client: Client): void {
    const player = this.state.players.find(
      (item) => item.sessionId === client.sessionId
    );

    if (!player) return;

    player.connected = true;

    const uid = this.playerUids.get(client.sessionId);
    console.log(
      `[Room ${this.roomId}] onReconnect: sessionId=${client.sessionId}, uid=${maskUid(uid)}, name="${player.name}", clients=${this.clients.length}, statePlayers=${this.state.players.length}`
    );

    // Oyunçunun şəxsi daşlarını yenidən göndər.
    this.sendPrivateHand(client);

    this.broadcast("player_reconnected", {
      playerId: client.sessionId,
      playerName: player.name,
    });

    if (this.state.status === "waiting") {
      this.broadcastWaitingRoomUpdated();
      this.updateWaitingTimers();
    }
  }

  async onLeave(client: Client): Promise<void> {
    const playerIndex = this.state.players.findIndex(
      (player) => player.sessionId === client.sessionId
    );

    if (playerIndex === -1) return;

    const player = this.state.players[playerIndex];

    player.connected = false;

    const uid = this.playerUids.get(client.sessionId);
    console.log(
      `[Room ${this.roomId}] onLeave: sessionId=${client.sessionId}, uid=${maskUid(uid)}, name="${player.name}", status=${this.state.status}, clients=${this.clients.length}, statePlayers=${this.state.players.length}`
    );

    // Oyun hələ başlamayıbsa, oyunçunu otaqdan çıxar.
    if (this.state.status === "waiting") {
      this.playerUids.delete(client.sessionId);
      this.removeWaitingSeat(playerIndex);
      if (this.isPublicRoom) {
        // Dəvət edən qalmayıbsa, dəvətlilərin yeri də saxlanılmır.
        if (!this.hasRealPlayers()) this.releaseAllInvites();
        // Son oyunçu çıxsa da, botlar otağı doldurur (bax: addOneAutoBot).
        this.scheduleBotFill();
      }
      // Oyun başlamadan çıxan oyunçunun mərci geri qaytarılır.
      await Promise.all([
        this.refundStake(client.sessionId),
        this.syncPublicListing(),
      ]);

      return;
    }

    // Oyun zamanı oyunçu çıxarsa, yerinə bot davam edir.
    this.replaceWithBot(player);
    await this.syncPublicListing();
  }

  /**
   * Çıxan oyunçunun əli, komandası və növbəsi bota keçir. Oyunçu mərcini
   * itirir; otaqda gerçək oyunçu qalmayıbsa, otaq bağlanır.
   */
  private replaceWithBot(player: Domino365RoomPlayer): void {
    if (!this.game || this.state.status === "finished" ||
        this.state.status === "abandoned") return;

    const leftName = player.name;
    // Mərc bankda qalır, amma uduş artıq bu oyunçuya ödənilmir.
    void this.settleStake(player.sessionId, "forfeit");
    this.playerUids.delete(player.sessionId);

    // playerId dəyişmir: oyunun daxili vəziyyəti oyunçunu onunla tanıyır.
    player.sessionId = "";
    player.uid = "";
    player.isBot = true;
    // Artıq bot sayılır, ona görə öz köhnə səviyyəsi ortalamaya düşmür.
    this.dressAsBot(player);
    player.ready = true;
    player.connected = true;

    if (!this.hasRealPlayers()) {
      this.abandonGame();
      return;
    }

    this.broadcast("player_replaced_by_bot", {
      playerId: player.playerId,
      playerName: leftName,
      botName: player.name,
    });

    if (this.game.status === "round_ended") {
      this.startNextRoundIfReady();
    } else if (this.state.currentPlayerId === player.playerId && !this.passTimer) {
      this.startTurnTimer();
    }
  }

  private removeWaitingSeat(index: number): void {
    const [removed] = this.state.players.splice(index, 1);

    for (let i = 0; i < this.state.players.length; i++) {
      this.state.players[i].seatIndex = i;
      this.state.players[i].teamId = i % 2 === 0 ? "A" : "B";
    }

    this.broadcast("player_left", {
      playerId: removed.playerId,
      playerCount: this.state.players.length,
    });

    this.broadcastWaitingRoomUpdated();
    this.syncSeatLock();
    this.updateWaitingTimers();
  }

  private getWaitingRoomPayload() {
    return {
      players: this.state.players.map((roomPlayer) => ({
        sessionId: roomPlayer.sessionId,
        playerId: roomPlayer.playerId,
        uid: roomPlayer.uid,
        isBot: roomPlayer.isBot,
        name: roomPlayer.name,
        teamId: roomPlayer.teamId,
        seatIndex: roomPlayer.seatIndex,
        connected: roomPlayer.connected,
        ready: roomPlayer.ready,
        level: roomPlayer.level,
        avatar: roomPlayer.avatar,
      })),
      playerCount: this.state.players.length,
      // Geri sayım getmirsə null. Saat fərqinə görə vaxt yox, qalan müddət göndərilir.
      startsInMs: this.startCountdownTimer
        ? Math.max(0, this.startCountdownEndsAt - Date.now())
        : null,
      readyDeadlineInMs: this.readyDeadlineTimer
        ? Math.max(0, this.readyDeadlineEndsAt - Date.now())
        : null,
    };
  }

  private broadcastWaitingRoomUpdated(): void {
    this.broadcast("waiting_room_updated", this.getWaitingRoomPayload());
  }

  private markReadyInWaitingRoom(client: Client): void {
    const player = this.state.players.find(
      (item) => item.sessionId === client.sessionId
    );
    if (!player || player.ready) return;

    player.ready = true;
    this.broadcast("player_ready", {
      playerId: client.sessionId,
      readyCount: this.state.players.filter((item) => item.ready).length,
      totalPlayers: this.rules.seats,
    });
    this.broadcastWaitingRoomUpdated();
    this.updateWaitingTimers();
  }

  // Botlar yer tutur, amma maxClients-ə sayılmır: dolu gözləmə otağını özümüz
  // kilidləyirik ki, matchmaking bura beşinci oyunçu göndərməsin.
  private syncSeatLock(): void {
    if (this.state.status !== "waiting") return;
    const isFull = this.state.players.length >= this.rules.seats;
    if (isFull && !this.locked) void this.lock();
    else if (!isFull && this.locked) void this.unlock();
  }

  private canStartGame(): boolean {
    // 1. Otaq statusu waiting olmalıdır
    // 2. Oyun artıq başladılıbsa (this.game !== null) təkrar başlaya bilməz
    // 3. Bütün yerlər tutulmalıdır
    // 4. Bütün oyunçular qoşulu və hazır olmalıdır (botlar həmişə hazırdır)
    return this.state.status === "waiting" &&
      this.game === null &&
      this.state.players.length === this.rules.seats &&
      this.state.players.every((p) => p.connected && p.ready);
  }

  // Gözləmə otağında oyunçularla bağlı hər dəyişiklikdən sonra çağırılır.
  private updateWaitingTimers(): void {
    const deadlineChanged = this.updateReadyDeadline();
    const countdownChanged = this.updateStartCountdown();
    if ((deadlineChanged || countdownChanged) && this.state.status === "waiting") {
      this.broadcastWaitingRoomUpdated();
    }
  }

  private playersHoldingUpStart(): Domino365RoomPlayer[] {
    if (this.state.status !== "waiting" || this.state.players.length < this.rules.seats) return [];
    return this.state.players.filter((p) => !p.isBot && p.connected && !p.ready);
  }

  // Otaq dolduqdan sonra hazır olmayanlar digərlərini sonsuz gözlətməsin.
  // Bağlantısı kəsilənlər üçün ayrıca 30 saniyəlik reconnect müddəti var.
  private updateReadyDeadline(): boolean {
    if (this.playersHoldingUpStart().length === 0) {
      if (!this.readyDeadlineTimer) return false;
      this.clearReadyDeadline();
      return true;
    }
    if (this.readyDeadlineTimer) return false;

    const durationMs = getDurationMs(process.env.DOMINO365_READY_TIMEOUT_MS, 15_000);
    this.readyDeadlineEndsAt = Date.now() + durationMs;
    this.readyDeadlineTimer = this.clock.setTimeout(() => {
      this.readyDeadlineTimer = null;
      for (const player of this.playersHoldingUpStart()) {
        this.clients.getById(player.sessionId)?.send("removed_not_ready", {});
        // CONSENTED kodu ilə bağlanır: klient yenidən qoşulmağa çalışmır.
        this.kickClient(player.sessionId);
      }
    }, durationMs);
    return true;
  }

  private clearReadyDeadline(): void {
    this.readyDeadlineTimer?.clear();
    this.readyDeadlineTimer = null;
  }

  // Hamı hazırdırsa geri sayımı başladır, kimsə çıxıbsa və ya bağlantısı
  // kəsilibsə onu ləğv edir.
  private updateStartCountdown(): boolean {
    if (!this.canStartGame()) {
      if (!this.startCountdownTimer) return false;
      this.clearStartCountdown();
      return true;
    }
    if (this.startCountdownTimer) return false;

    const durationMs = getDurationMs(process.env.DOMINO365_START_COUNTDOWN_MS, 5000);
    if (durationMs === 0) {
      this.startGame();
      return false;
    }
    this.startCountdownEndsAt = Date.now() + durationMs;
    this.startCountdownTimer = this.clock.setTimeout(() => {
      this.startCountdownTimer = null;
      this.startGame();
    }, durationMs);
    return true;
  }

  private clearStartCountdown(): void {
    this.startCountdownTimer?.clear();
    this.startCountdownTimer = null;
  }

  private startGame(): void {
    if (!this.canStartGame()) return;
    this.clearStartCountdown();

    // Oyun başladıqdan sonra yeni oyunçu qəbul etmə.
    this.clearBotFillTimer();
    this.autoDispose = true;
    this.lock();

    const playerSetup = this.state.players.map((player) => ({
      playerId: player.playerId,
      teamId: player.teamId as "A" | "B",
      seatIndex: player.seatIndex,
    }));

    this.game = this.rules.create(playerSetup);
    this.realPlayersAtStart = this.state.players.filter((player) => !player.isBot).length;
    this.releaseAllInvites();

    // Növbəti raund üçün hər oyunçu yenidən hazır olduğunu bildirməlidir.
    for (const player of this.state.players) player.ready = player.isBot;

    this.syncPublicState();
    this.sendAllPrivateHands();

    console.log("Domino365 Game started!");

    console.log(
      "Players:",
      this.state.players.map((player) => ({
        name: player.name,
        team: player.teamId,
      }))
    );

    this.broadcast("game_started", {
      roundNumber: this.game.roundNumber,
      currentPlayerId:
        this.game.players[this.game.currentPlayerIndex].playerId,
    });

    void this.syncPublicListing();
    this.startFirstTurnTimer();
  }

  private sendPrivateHand(client: Client): void {
    if (!this.game) return;

    const player = this.game.players.find(
      (item) => item.playerId === client.sessionId
    );

    if (!player) return;

    client.send("your_hand", {
      tiles: player.hand.map((tile) => ({
        id: tile.id,
        left: tile.left,
        right: tile.right,
      })),
    });

    console.log(
      `Private hand sent to ${player.playerId}:`,
      player.hand.length,
      "tiles"
    );
  }

  private sendAllPrivateHands(): void {
    if (!this.game) return;

    for (const player of this.game.players) {
      const client = this.clients.find(
        (item) => item.sessionId === player.playerId
      );

      if (client) {
        this.sendPrivateHand(client);
      }
    }
  }

  private syncPublicState(): void {
    if (!this.game) return;

    const game = this.game;

    this.state.status = game.status;

    if (game.status === "finished") {
      this.scheduleRoomDisposal(30000);
    }

    this.state.scoreA = game.scores.A;
    this.state.scoreB = game.scores.B;

    this.state.roundNumber = game.roundNumber;
    this.state.consecutivePasses = game.consecutivePasses;
    this.state.endgameMode = game.endgameMode;

    this.state.currentPlayerId =
      game.status === "playing"
        ? game.players[game.currentPlayerIndex].playerId
        : "";

    // Yalnız açıq oyunçu məlumatları.
    for (const publicPlayer of this.state.players) {
      const gamePlayer = game.players.find(
        (player) => player.playerId === publicPlayer.playerId
      );

      if (gamePlayer) {
        publicPlayer.handCount = gamePlayer.hand.length;
      }
    }

    // Masadakı daşlar.
    this.state.boardTiles.splice(
      0,
      this.state.boardTiles.length
    );

    for (const placed of game.board.tiles) {
      const publicTile = new Domino365PublicTile();

      publicTile.id = placed.tile.id;
      publicTile.left = placed.tile.left;
      publicTile.right = placed.tile.right;
      publicTile.connectedEndId = placed.connectedEndId ?? "";
      publicTile.matchedValue = placed.matchedValue ?? -1;
      publicTile.freeValue = placed.freeValue ?? -1;

      if (placed.attachment) {
        const attachment = new Domino365PublicAttachment();

        attachment.parentTileId =
          placed.attachment.parentTileId;

        attachment.parentPortId =
          placed.attachment.parentPortId;

        attachment.tilePortId =
          placed.attachment.tilePortId;

        publicTile.attachment = attachment;
      }

      this.state.boardTiles.push(publicTile);
    }

    // Masanın açıq ucları.
    this.state.openEnds.splice(
      0,
      this.state.openEnds.length
    );

    for (const end of game.board.openEnds) {
      const publicEnd = new Domino365PublicOpenEnd();

      publicEnd.id = end.id;
      publicEnd.value = end.value;
      publicEnd.sourceTileId = end.sourceTileId;
      publicEnd.countsForSpinnerActivation =
        end.countsForSpinnerActivation;
      publicEnd.portId = end.portId;

      this.state.openEnds.push(publicEnd);
    }

    const layoutOrder = getDomino365LayoutOrder(game.board);
    this.state.layoutOrder =
      layoutOrder.length > 0 ? JSON.stringify(layoutOrder) : "";

    // Spinner.
    this.state.spinnerActive = game.board.spinner !== null;
    this.state.spinnerTileId =
      game.board.spinner?.tileId ?? "";
    this.state.spinnerValue =
      game.board.spinner?.value ?? -1;

    this.state.stockCount = this.rules.stockCount(game);
    this.state.openingTileId = this.rules.openingTileId(game);
    this.state.carriedPoints = game.carriedPoints;

    this.state.winnerTeamId =
      game.roundResult?.sessionWinnerTeamId ?? "";
  }

  private broadcastRoundResultIfNeeded(): void {
    if (!this.game || !this.game.roundResult) return;

    const result = this.game.roundResult;

    this.broadcast("round_ended", {
      roundNumber: this.game.roundNumber,
      scores: result.scores,
      bonusPoints: result.bonusPoints,
      remainingPips: result.remainingPips,
      // The round is over, so the hands are no longer secret.
      remainingHands: Object.fromEntries(
        this.game.players.map((player) => [
          player.playerId,
          player.hand.map(({ id, left, right }) => ({ id, left, right })),
        ])
      ),
      // The app shows these instead of adding the tiles up by rules of its own.
      handPoints: Object.fromEntries(
        this.game.players.map((player) => [
          player.playerId,
          dominoHandPoints(player.hand),
        ])
      ),
      bonusReason: result.bonusReason,
      carriedPoints: result.carriedPoints,
      carriedPointsWon: result.carriedPointsWon,
      endgameMode: result.endgameMode,
      sessionEnded: result.sessionEnded,
      sessionWinnerTeamId: result.sessionWinnerTeamId,
      bothTeamsReachedTarget: result.bothTeamsReachedTarget,
      knockout: result.knockout ?? false,
    });

    if (result.sessionEnded) {
      this.broadcast("game_finished", {
        winnerTeamId: result.sessionWinnerTeamId,
        bothTeamsReachedTarget: result.bothTeamsReachedTarget,
        knockout: result.knockout ?? false,
        scores: result.scores,
        prizePerPlayer: prizePerWinner(this.stake),
      });
      this.payWinners(result.sessionWinnerTeamId);
      void this.persistCompletedGameStats();
    } else {
      this.startRoundBreak();
    }
  }

  /** Hər oyunçuya yalnız öz XP-sini və səviyyə mükafatını göndərir. */
  private sendProgress(progress: Domino365PlayerProgress[]): void {
    for (const { uid, ...own } of progress) {
      this.clients
        .find((client) => this.playerUids.get(client.sessionId) === uid)
        ?.send("player_progress", own);
    }
  }

  private async persistCompletedGameStats(): Promise<void> {
    if (!this.isPublicRoom || this.statsRecordingStarted ||
        !this.game?.roundResult?.sessionEnded) return;
    this.statsRecordingStarted = true;
    const completedGame = this.game;
    const participants = completedGame.players.flatMap((player) => {
      if (player.playerId.startsWith("bot:")) return [];
      const uid = this.playerUids.get(player.playerId);
      return uid ? [{ uid, teamId: player.teamId }] : [];
    });
    if (participants.length === 0) return;

    for (let attempt = 1; attempt <= 3; attempt++) {
      try {
        const result = await this.recordCompletedGame({
          game: this.rules.roomType,
          gameId: this.roomId,
          winnerTeamId: completedGame.roundResult.sessionWinnerTeamId,
          scores: completedGame.scores,
          roundsPlayed: completedGame.roundNumber,
          participants,
          realPlayersAtStart: this.realPlayersAtStart,
        });
        console.log(
          `[Domino365 ${this.roomId}] profile stats persisted=${result.recorded} players=${result.playersRecorded}`,
        );
        this.sendProgress(result.progress);
        return;
      } catch (error) {
        if (attempt === 3) {
          console.error(
            `[Domino365 ${this.roomId}] failed to persist completed-game stats after ${attempt} attempts`,
            error,
          );
          return;
        }
        await new Promise((resolve) => setTimeout(resolve, attempt * 500));
      }
    }
  }

  private sendGameError(client: Client, error: unknown): void {
    const message =
      error instanceof Error
        ? error.message
        : "An unexpected game error occurred";

    client.send("game_error", { message });
  }

  protected executePlay(playerId: string, tileId: string, endId?: string, autoPlayed = false): void {
    if (!this.game || this.state.status === "abandoned") return;
    this.game = this.rules.play(this.game, playerId, tileId, endId);
    this.hasJustDrawn = false;
    this.syncPublicState();
    const client = this.clients.find((item) => item.sessionId === playerId);
    if (client) this.sendPrivateHand(client);
    this.broadcast("move_played", {
      playerId, tileId,
      points: this.game.lastMoveScore?.points ?? 0,
      currentPlayerId: this.state.currentPlayerId,
      status: this.game.status,
      ...(autoPlayed ? { autoPlayed: true } : {}),
    });
    this.broadcastRoundResultIfNeeded();
    if (this.game.status === "playing") this.startTurnTimer();
    else this.stopTurnTimer();
  }

  /** Daş oyunçunun əlinə keçir, növbə onda qalır. */
  protected executeDraw(playerId: string): void {
    if (!this.game || this.state.status === "abandoned") return;
    const remainingMs = this.state.turnExpiresAt - Date.now();
    this.game = this.rules.draw(this.game, playerId);
    this.announceDraw(playerId, 1);
    this.hasJustDrawn = true;
    this.startTurnTimer(
      Math.min(this.turnTimeoutMs, Math.max(remainingMs, MIN_TURN_AFTER_DRAW_MS))
    );
  }

  private announceDraw(playerId: string, count: number): void {
    this.syncPublicState();
    const client = this.clients.find((item) => item.sessionId === playerId);
    if (client) this.sendPrivateHand(client);
    this.broadcast("tile_drawn", {
      playerId,
      count,
      stockCount: this.state.stockCount,
    });
  }

  protected executePass(playerId: string, autoPassed = false): void {
    if (!this.game || this.state.status === "abandoned") return;
    this.game = this.rules.pass(this.game, playerId);
    this.hasJustDrawn = false;
    this.syncPublicState();
    this.broadcast("turn_passed", {
      playerId,
      currentPlayerId: this.state.currentPlayerId,
      consecutivePasses: this.game.consecutivePasses,
      status: this.game.status,
      ...(autoPassed ? { autoPassed: true } : {}),
    });
    this.broadcastRoundResultIfNeeded();
    if (this.game.status === "playing") this.startTurnTimer();
    else this.stopTurnTimer();
  }

  protected get gameState(): Domino365GameState | null { return this.game; }
  protected get roomState(): Domino365RoomState { return this.state; }

  protected onTurnTimerScheduled(playerId: string, epoch: number): void {
    this.clearBotTurnTimer();
    const bot = this.state.players.find(
      (player) => player.playerId === playerId && player.isBot
    );
    if (!bot) return;

    this.botTurnTimer = this.clock.setTimeout(() => {
      this.botTurnTimer = null;
      if (!this.isTurnCurrent(playerId, epoch)) return;
      const game = this.game;
      if (!game) return;
      const move = this.rules.chooseMove(game);
      try {
        if (move) this.executePlay(playerId, move.tileId, move.endId, true);
        else if (this.rules.stockCount(game) > 0) this.executeDraw(playerId);
        else this.executePass(playerId, true);
      } catch (error) {
        console.error("Domino365 bot action failed:", error);
      }
    }, this.hasJustDrawn
      ? Math.min(BOT_DRAW_DELAY_MS, getBotMoveDelayMs(false))
      : getBotMoveDelayMs(this.game?.board.tiles.length === 0));
  }
  protected onTurnTimerStopped(): void {
    this.clearBotTurnTimer();
  }
  protected isTurnCurrent(playerId: string, epoch: number): boolean {
    return this.turnEpoch === epoch &&
      this.game?.status === "playing" &&
      this.game.players[this.game.currentPlayerIndex]?.playerId === playerId;
  }

  protected addBotPlayers(): void {
    while (this.state.players.length < this.rules.seats) {
      const seatIndex = this.state.players.length;
      const bot = new Domino365RoomPlayer();
      bot.sessionId = "";
      bot.playerId = `bot:${this.roomId}:${seatIndex}`;
      bot.teamId = seatIndex % 2 === 0 ? "A" : "B";
      bot.isBot = true;
      bot.seatIndex = seatIndex;
      bot.ready = true;
      bot.connected = true;
      bot.handCount = 7;
      this.dressAsBot(bot);
      this.state.players.push(bot);
    }
    this.broadcastWaitingRoomUpdated();
    this.syncSeatLock();
    this.updateWaitingTimers();
  }

  /** Bota otaqda təkrarlanmayan avatar, ona uyğun ad və səviyyə verir. */
  private dressAsBot(bot: Domino365RoomPlayer): void {
    const players = [...this.state.players];
    bot.avatar = pickBotAvatar(players.map((player) => player.avatar));
    bot.name = pickBotName(bot.avatar, players.map((player) => player.name));
    bot.level = this.nextBotLevel();
  }

  /** Səviyyə arxa planda yüklənir: otağa giriş onu gözləmir. */
  private async showLevel(player: Domino365RoomPlayer, uid: string): Promise<void> {
    try {
      const level = await loadPlayerLevel(uid);
      // Bu vaxt ərzində yer başqasına və ya bota keçmiş ola bilər.
      if (player.uid !== uid || !this.state.players.includes(player)) return;
      player.level = level;
      if (this.state.status === "waiting") this.broadcastWaitingRoomUpdated();
    } catch (error) {
      console.error(`[Domino365 ${this.roomId}] loading a level failed:`, error);
    }
  }

  private nextBotLevel(): number {
    return pickBotLevel(
      this.state.players.filter((player) => !player.isBot).map((player) => player.level)
    );
  }

  private hasRealPlayers(): boolean {
    return this.state.players.some((player) => !player.isBot);
  }

  private canAutoFillBot(): boolean {
    return this.isPublicRoom &&
      this.state.status === "waiting" &&
      this.game === null &&
      this.state.players.length > 0 &&
      this.state.players.length + this.pendingJoins.size + this.heldInvites.size < this.rules.seats;
  }

  private scheduleBotFill(): void {
    if (!this.canAutoFillBot() || this.botFillTimer) return;
    const epoch = ++this.botFillEpoch;
    this.botFillTimer = this.clock.setTimeout(() => {
      if (epoch !== this.botFillEpoch) return;
      this.botFillTimer = null;
      this.addOneAutoBot();
    }, this.botFillIntervalMs);
  }

  private addOneAutoBot(): void {
    if (!this.canAutoFillBot()) return;

    const seatIndex = this.state.players.length;
    const bot = new Domino365RoomPlayer();
    bot.sessionId = "";
    this.autoBotIdSequence++;
    bot.playerId = `bot:${this.roomId}:auto:${this.autoBotIdSequence}`;
    bot.teamId = seatIndex % 2 === 0 ? "A" : "B";
    bot.isBot = true;
    bot.seatIndex = seatIndex;
    bot.ready = true;
    bot.connected = true;
    bot.handCount = 7;
    this.dressAsBot(bot);
    this.state.players.push(bot);
    this.autoDispose = false;

    this.broadcast("player_joined", {
      playerId: bot.playerId,
      name: bot.name,
      teamId: bot.teamId,
      seatIndex: bot.seatIndex,
      isBot: true,
      playerCount: this.state.players.length,
    });
    this.broadcastWaitingRoomUpdated();
    this.syncSeatLock();

    // Oyun başlayardı, amma yalnız botların oynadığı otaq saxlanılmır.
    if (this.state.players.length === this.rules.seats && !this.hasRealPlayers()) {
      this.disconnect().catch((error) => {
        console.error("Error disposing bot-only Domino365 room:", error);
      });
      return;
    }
    void this.syncPublicListing();

    this.updateWaitingTimers();
    if (this.state.status === "waiting") {
      this.scheduleBotFill();
    }
  }

  private clearBotFillTimer(): void {
    this.botFillEpoch++;
    this.botFillTimer?.clear();
    this.botFillTimer = null;
  }

  private clearBotTurnTimer(): void {
    this.botTurnTimer?.clear();
    this.botTurnTimer = null;
  }

  /** Daşlar qarışdırılarkən heç kim oynaya bilmir: bu vaxt növbədən getmir. */
  private startFirstTurnTimer(): void {
    this.startTurnTimer(SHUFFLE_ANIMATION_MS + this.turnTimeoutMs);
  }

  private startTurnTimer(
    durationMs: number = this.turnTimeoutMs
  ): void {
    this.stopTurnTimer();
    const epoch = this.turnEpoch;

    if (!this.game || this.game.status !== "playing") {
      this.state.turnExpiresAt = 0;
      return;
    }

    const currentPlayer =
      this.game.players[this.game.currentPlayerIndex];
    if (currentPlayer) {
      // Bazarda daş varsa pas yoxdur: oyunçu götürməlidir.
      if (!this.rules.canPlay(this.game, this.game.currentPlayerIndex) &&
          this.rules.stockCount(this.game) === 0) {
        this.state.turnExpiresAt = 0;
        this.showPass(currentPlayer.playerId, epoch);
        return;
      }
    }

    const safeDuration = Math.max(1, durationMs);

    this.state.turnDurationMs = safeDuration;
    this.state.turnExpiresAt = Date.now() + safeDuration;

    this.turnTimer = this.clock.setTimeout(() => {
      this.handleTurnTimeout(epoch);
    }, safeDuration);
    this.onTurnTimerScheduled(
      this.game.players[this.game.currentPlayerIndex].playerId,
      epoch
    );
  }

  /** Pası elan edir; növbə yalnız pas göstərildikdən sonra keçir. */
  private showPass(playerId: string, epoch: number): void {
    const pass = () => {
      this.passTimer = null;
      if (!this.isTurnCurrent(playerId, epoch)) return;
      try {
        this.executePass(playerId, true);
      } catch (error) {
        console.error("Automatic pass failed:", error);
      }
    };

    const shownMs = getDurationMs(process.env.DOMINO365_PASS_SHOWN_MS, 2_000);
    if (shownMs === 0) {
      pass();
      return;
    }
    this.broadcast("pass_started", { playerId });
    // Oyun bağlanıbsa hamı ardıcıl pas deyir: orada hərəsi yarısı qədər çəkir.
    this.passTimer = this.clock.setTimeout(
      pass,
      this.canAnybodyPlay() ? shownMs : shownMs / 2
    );
  }

  private canAnybodyPlay(): boolean {
    const game = this.game;
    return game !== null &&
      game.players.some((_, index) => this.rules.canPlay(game, index));
  }

  /** Oyunu yarımçıq dayandırır və açıq qalan bütün mərcləri qaytarır. */
  private abandonGame(): void {
    // Eyni abandon hadisəsi iki dəfə işləməsin.
    if (
      this.state.status === "abandoned" ||
      this.state.status === "finished"
    ) {
      return;
    }

    console.log(`Domino365 Game abandoned: ${this.roomId}`);

    this.stopTurnTimer();
    this.clearRoundBreak();

    this.state.status = "abandoned";

    this.broadcast("game_abandoned", {
      message: "The game was stopped.",
      refundAmount: this.stake,
    });
    for (const sessionId of [...this.openStakes.keys()]) {
      void this.refundStake(sessionId);
    }

    this.scheduleRoomDisposal(5000);
  }

  private stopTurnTimer(): void {
    this.turnEpoch++;
    this.onTurnTimerStopped();
    this.passTimer?.clear();
    this.passTimer = null;
    if (this.turnTimer) {
      this.turnTimer.clear();
      this.turnTimer = null;
    }
    this.state.turnExpiresAt = 0;
  }

  private handleTurnTimeout(expectedEpoch = this.turnEpoch): void {
    if (expectedEpoch !== this.turnEpoch) return;
    if (
      !this.game ||
      this.game.status !== "playing" ||
      this.state.status === "abandoned"
    ) {
      this.stopTurnTimer();
      return;
    }

    const currentPlayer = this.game.players[this.game.currentPlayerIndex];
    if (!currentPlayer) return;

    // Vaxtı bitən oyunçunun yerinə lazımi qədər daş götürülür və təsadüfi
    // uyğun daş oynanılır.
    let playableMove = this.rules.chooseMove(this.game);
    let drawn = 0;
    while (!playableMove && this.rules.stockCount(this.game) > 0) {
      this.game = this.rules.draw(this.game, currentPlayer.playerId);
      playableMove = this.rules.chooseMove(this.game);
      drawn++;
    }
    if (drawn > 0) this.announceDraw(currentPlayer.playerId, drawn);

    if (playableMove) {
      try {
        this.executePlay(currentPlayer.playerId, playableMove.tileId, playableMove.endId, true);
      } catch (error) {
        console.error("Auto play error:", error);
      }
    } else {
      try {
        this.executePass(currentPlayer.playerId, true);
      } catch (error) {
        console.error("Auto pass error:", error);
      }
    }

  }

  private validateStake(value: unknown): number {
    // Keep old clients working: omitted stake uses the existing free-room option.
    const stake = value === undefined ? 0 : value;
    if (
      typeof stake !== "number" ||
      !Number.isInteger(stake) ||
      !DOMINO365_ALLOWED_STAKES.includes(
        stake as (typeof DOMINO365_ALLOWED_STAKES)[number]
      )
    ) {
      throw new ServerError(400, `Invalid ${DOMINO_GAME_TITLES[this.rules.roomType]} stake`);
    }
    return stake;
  }

  private getListingMetadata(): Domino365ListingMetadata {
    const players = this.state.players.length;
    const status = this.state.status;
    return {
      roomType: this.rules.roomType,
      players,
      maxPlayers: this.rules.seats,
      stake: this.stake,
      status,
      joinable: status === "waiting" && players + this.heldInvites.size < this.rules.seats,
    };
  }

  private syncPublicListing(): Promise<void> {
    if (!this.isPublicRoom) return Promise.resolve();

    const update = this.listingUpdate
      .catch(() => {})
      .then(async () => {
        const metadata = this.getListingMetadata();
        await this.setMatchmaking({
          metadata,
          private: !metadata.joinable,
        });
      });

    this.listingUpdate = update.catch((error) => {
      console.error(
        `[Room ${this.roomId}] Domino 365 listing update failed:`,
        error
      );
    });
    return this.listingUpdate;
  }

  private scheduleRoomDisposal(delayMs: number): void {
    if (this.roomCleanupTimer) return;

    this.roomCleanupTimer = this.clock.setTimeout(async () => {
      try {
        await this.disconnect();
      } catch (error) {
        console.error("Error disposing room:", error);
      }
    }, delayMs);
  }

  async onDispose(): Promise<void> {
    this.isDisposed = true;
    this.clearStartCountdown();
    this.clearReadyDeadline();
    this.clearRoundBreak();
    this.clearBotFillTimer();
    this.stopTurnTimer();

    if (this.roomCleanupTimer) {
      this.roomCleanupTimer.clear();
      this.roomCleanupTimer = null;
    }

    this.playerUids.clear();

    // Ödənişlər bitməmiş proses bağlanmasın.
    await Promise.all(this.settlements);

    console.log("Domino365 Room disposed:", this.roomId);
  }
}
