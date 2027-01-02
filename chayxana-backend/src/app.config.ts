import {
  defineServer,
  defineRoom,
  monitor,
  playground,
  createRouter,
  createEndpoint,
} from "colyseus";
import express from "express";

/**
 * Import your Room files
 */
import { DominoRoom } from "./rooms/DominoRoom.js";
import { Domino365Room } from "./rooms/Domino365Room.js";
import { Domino365BotsRoom } from "./rooms/Domino365BotsRoom.js";
import { Domino365LobbyRoom } from "./rooms/Domino365LobbyRoom.js";
import { Domino101Room } from "./rooms/Domino101Room.js";
import { Domino101LobbyRoom } from "./rooms/Domino101LobbyRoom.js";
import { registerWalletRoutes } from "./routes/wallet.js";
import { registerDailyRewardRoutes } from "./routes/dailyRewards.js";
import { registerRewardedAdRoutes } from "./routes/rewardedAds.js";
import { registerAppContentRoutes } from "./routes/appContent.js";
import { registerSystemAnnouncementRoutes } from "./routes/systemAnnouncements.js";
import { registerLeaderboardRoutes } from "./routes/leaderboard.js";
import { registerFriendRequestRoutes } from "./routes/friendRequests.js";
import { registerChatMessageRoutes } from "./routes/chatMessages.js";
import { registerGameInviteRoutes } from "./routes/gameInvites.js";
import { registerGiftRoutes } from "./routes/gifts.js";
import { registerPlayerReportRoutes } from "./routes/playerReports.js";
import { registerAccountRoutes } from "./routes/account.js";
import { registerPurchaseRoutes } from "./routes/purchases.js";

export function isDomino365BotsDisabled(
  env: NodeJS.ProcessEnv = process.env
): boolean {
  return env.DISABLE_DOMINO365_BOTS === "true";
}

export function areDevToolsEnabled(
  env: NodeJS.ProcessEnv = process.env
): boolean {
  return env.NODE_ENV !== "production" && env.ENABLE_DEV_TOOLS === "true";
}

export function createAppConfig(enableBotRoom = !isDomino365BotsDisabled()) {
  const enableDevTools = areDevToolsEnabled();
  return defineServer({
    /**
     * Define your room handlers:
     */
    rooms: {
      domino: defineRoom(DominoRoom)
        .sortBy({ clients: -1 }),

      domino365: defineRoom(Domino365Room)
        .sortBy({ clients: -1 })
        .enableRealtimeListing(),

      "domino365-lobby": defineRoom(Domino365LobbyRoom),

      domino101: defineRoom(Domino101Room)
        .sortBy({ clients: -1 })
        .enableRealtimeListing(),

      "domino101-lobby": defineRoom(Domino101LobbyRoom),

      ...(enableBotRoom
        ? {
            "domino365-bots": defineRoom(Domino365BotsRoom)
              .sortBy({ clients: -1 }),
          }
        : {}),
    },

    /**
     * Keep the sample API route available only in non-production deployments.
     */
    routes: createRouter(
      enableDevTools
        ? {
            api_hello: createEndpoint(
              "/api/hello",
              { method: "GET" },
              async () => ({ message: "Hello World" })
            ),
          }
        : {}
    ),

    /**
     * Bind custom Express routes here.
     */
    express: (app) => {
      app.use(express.json());
      registerWalletRoutes(app);
      registerDailyRewardRoutes(app);
      registerRewardedAdRoutes(app, { enableDebugGrant: enableDevTools });
      registerAppContentRoutes(app);
      registerSystemAnnouncementRoutes(app);
      registerLeaderboardRoutes(app);
      registerFriendRequestRoutes(app);
      registerChatMessageRoutes(app);
      registerGameInviteRoutes(app);
      registerGiftRoutes(app);
      registerPlayerReportRoutes(app);
      registerAccountRoutes(app);
      registerPurchaseRoutes(app);
      if (enableDevTools) {
        app.get("/hi", (_req, res) => {
          res.send("It's time to kick ass and chew bubblegum!");
        });
      }

      /** Monitor and playground are development-only tools. */
      if (enableDevTools) {
        app.use("/monitor", monitor());
      }

      if (enableDevTools) {
        app.use("/", playground());
      }
    },
  });
}

const server = createAppConfig();

export default server;
