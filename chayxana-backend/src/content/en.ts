import type { AppContent } from "./appContent.js";

export const en: AppContent = {
  privacyPolicy: {
    title: "Privacy policy",
    body: `Çayxana privacy information

Çayxana uses some data to run accounts, friendships, chat, Domino 365 and the balance.

• When you sign in, Firebase Authentication manages your account and a permanent user identifier.
• Profile data such as your name and avatar is stored in Firebase/Firestore. For the player search, only the public profile fields are also kept in a directory.
• Friendships, requests and chat messages are stored in Firestore to provide these features. The content of a chat belongs to the people taking part in it.
• During a game, room and move data is sent to the multiplayer server. Domino 365 statistics and balance data may be stored in the related server services.
• When ads are shown, Google Mobile Ads may process data about the device and the ad under its own terms.

This data is used to run the features of the app, to protect your account and the state of the game, to prevent fraud and to keep the service reliable. Data processing by Firebase, Google Mobile Ads and other services is subject to their own privacy terms.

You can delete your account and your data yourself with "Delete account" in the Profile section. For other requests about your data, contact us through the developer page on the platform where the app is officially published. Never share your password, SMS code or sign-in token.`,
  },
  termsAndPrivacy: {
    title: "Terms and privacy",
    body: `1. General rules

Çayxana is an entertainment game for playing dominoes, chatting and competing with friends. By using the app you accept these rules. If you do not agree, do not use the app.

2. Account

• You can play as a guest or sign in with a Google account.
• If you sign out of a guest account or uninstall the app, it may be impossible to recover that account, its balance and its friends.
• You are responsible for the security of your account. Do not share your password, SMS code or sign-in token with anyone.

3. Coins and diamonds

• Coins and diamonds are virtual units used only inside the game. They have no real money value, cannot be exchanged for money and cannot be sold back.
• A new account receives a starting balance. More Coins can be earned with the daily gift and with rewards for ads, new levels and the weekly ranking. The amounts and conditions of these rewards may change.

4. Game rooms and stakes

• When you create or join a room, the stake of the room is taken from your balance. If your balance is too low, you cannot enter the room.
• If you leave the room before the game starts, the stake is returned.
• The stakes of the four seats form the pot, which is split equally between the two seats of the winning team.
• If you leave after the game has started, or your connection drops and you do not return in time, you lose the stake, a bot plays in your place and you cannot return to that game.
• If the server stops the game, the stake is meant to be returned to the players.

5. Bots

Bots controlled by the computer may take empty seats and the seats of players who leave the game. Bots appear like ordinary players, with a name, an avatar and a level. When a bot wins, its share is not paid to anyone.

6. Rules of conduct

It is forbidden to:
• insult, threaten or harass other players;
• impersonate others or share illegal or harmful content;
• gain an advantage with cheating software or by exploiting errors;
• sell Coins or accounts for real money.
The use of an account that breaks these rules may be restricted.

7. What data is used

• Account: Firebase Authentication gives you a permanent identifier. When you sign in with Google, the name, e-mail address and profile picture of your Google account are also passed to it. If your Google name has a suitable length, it becomes your first player name; you can change it in your profile.
• Data visible to other players: your player name, avatar, level and results in the leaderboard.
• Friend requests, friend list, game invitations and chat messages.
• Game moves, Domino 365 statistics, level, balance and transaction history.
• The notification identifier of your device, for sending notifications. The app tries to delete it when you sign out.
• Choices such as language, sound and vibration are stored on your device.

8. What the data is used for

To run the account and the game, provide friendships and chat, send notifications, protect the balance, prevent cheating and fix errors.

9. Third-party services

The app uses Google Firebase (sign-in, database, notifications), Google sign-in, Google Mobile Ads (advertising) and the hosting service on which the game server runs. When ads are shown, Google may process data about the device and the ad under its own rules.

10. Notifications

You can turn off friend invitations and system notifications in the Settings. All notifications can be turned off in the settings of your phone.

11. Deleting your data

You can delete your account at any time with "Delete account" in the Profile section. Your profile, balance, statistics, friendships and chats (for the other person as well) are deleted permanently and cannot be recovered. Only game results that do not identify you may remain. For other requests, contact us through the developer page on the platform where the app is officially published.

12. Changes and liability

The game, the rewards and these rules may be updated; the current text is always shown here. The service may be interrupted because of technical faults, updates or internet problems.`,
  },
  helpSupport: {
    title: "Help and support",
    body: `Help and support

• The app does not open or cannot join a game room: check your internet connection, reopen the app and try again a little later.
• A problem with your profile, friends or chat: check that you are signed in correctly and that the friend request has been accepted.
• Bots: when a player is missing or leaves the game, a bot may play in their place.
• Balance and ad rewards: refresh the balance page. The server may confirm a reward with a delay; check your balance again before watching the same ad once more.
• If the problem continues, contact us through the developer page on the platform where the app is officially published. Please include the section with the problem, the time it happened and your device model.

For your safety, never send anyone your password, SMS verification code, Firebase sign-in token or payment details.`,
  },
};
