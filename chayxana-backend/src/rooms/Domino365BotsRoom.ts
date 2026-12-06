import { Delayed, type Client } from "colyseus";
import { chooseDomino365BotMove } from "../games/domino/domino365/Domino365BotStrategy.js";
import { Domino365Room } from "./Domino365Room.js";

function getBotMoveDelayMs(): number {
  const parsed = Number(process.env.DOMINO365_BOT_MOVE_DELAY_MS ?? 800);
  return Number.isFinite(parsed) ? Math.max(0, Math.min(parsed, 24_000)) : 800;
}

export class Domino365BotsRoom extends Domino365Room {
  private botTimer: Delayed | null = null;

  async onJoin(client: Client, options: { name?: string }, auth?: any): Promise<void> {
    await super.onJoin(client, options, auth);
    const humans = this.roomState.players.filter((player) => !player.isBot);
    if (humans.length === 2 && this.roomState.players.length === 2) {
      this.addBotPlayers();
    }
  }

  protected override onTurnTimerScheduled(playerId: string, epoch: number): void {
    this.clearBotTimer();
    const bot = this.roomState.players.find(
      (player) => player.playerId === playerId && player.isBot
    );
    if (!bot) return;

    this.botTimer = this.clock.setTimeout(() => {
      this.botTimer = null;
      if (!this.isTurnCurrent(playerId, epoch)) return;
      const game = this.gameState;
      if (!game) return;
      const move = chooseDomino365BotMove(game);
      try {
        if (move) this.executePlay(playerId, move.tileId, move.endId, true);
        else this.executePass(playerId, true);
      } catch (error) {
        // The turn timer remains the fallback if a bot action is rejected.
        console.error("Domino365 bot action failed:", error);
      }
    }, getBotMoveDelayMs());
  }

  protected override onTurnTimerStopped(): void {
    this.clearBotTimer();
  }

  private clearBotTimer(): void {
    if (!this.botTimer) return;
    this.botTimer.clear();
    this.botTimer = null;
  }
}
