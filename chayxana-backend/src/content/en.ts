import type { AppContent } from "./appContent.js";
import { MINIMUM_AGE, SUPPORT_EMAIL } from "./publisher.js";

export const en: AppContent = {
  privacyPolicy: {
    title: "Privacy policy",
    body: `Çayxana privacy information

Çayxana uses some data to run accounts, friendships, chat, Domino 365, Domino 101 and the balance.

• When you sign in, Firebase Authentication manages your account and a permanent user identifier.
• Profile data such as your name and avatar is stored in Firebase/Firestore. For the player search, only the public profile fields are also kept in a directory.
• Friendships, requests and chat messages are stored in Firestore to provide these features. Only the two people in a chat can see it. If a report has to be looked into, we may read the messages concerned as well.
• During a game, room and move data is sent to the multiplayer server. Domino 365 and Domino 101 statistics and balance data may be stored in the related server services.
• The gifts you send and the diamonds you spend are recorded in your transaction history. The kind, number and diamond value of the gifts you receive are visible to all players on your profile and in the ranking of rich players.
• When you buy a pack of diamonds and Coins, Google Play handles the payment; we never see your card or bank details. We store the name of the pack, the order number, the time and the identifier of your account. Google receives only a scrambled code for your account, not its name.
• When you report a player, your name and identifier and those of that player, the reason, the time and the room or chat concerned are stored. Players cannot see these records.
• The list of players you have blocked is stored. A blocked player is not told about it.
• When ads are shown, Google Mobile Ads may process data about the device and the ad under its own terms.

This data is used to run the features of the app, to protect your account and the state of the game, to prevent fraud, to look into reports and to keep the service reliable. Data processing by Firebase, Google Mobile Ads and other services is subject to their own privacy terms.

Çayxana is not meant for children under ${MINIMUM_AGE}, and we do not knowingly collect data from them. If you believe that a younger child has opened an account, write to ${SUPPORT_EMAIL} and we will delete it.

You can delete your account and your data yourself with "Delete account" in the Profile section. For other requests about your data, write to ${SUPPORT_EMAIL}. Never share your password, SMS code or sign-in token.`,
  },
  termsAndPrivacy: {
    title: "Terms and privacy",
    body: `1. General rules

Çayxana is an entertainment game for playing dominoes, chatting and competing with friends. By using the app you accept these rules. If you do not agree, do not use the app.

2. Account

• You must be at least ${MINIMUM_AGE} years old to use the app. Where the law of your country requires it, you also need the permission of a parent.
• You can play as a guest or sign in with a Google account.
• If you sign out of a guest account or uninstall the app, it may be impossible to recover that account, its balance and its friends.
• You are responsible for the security of your account. Do not share your password, SMS code or sign-in token with anyone.

3. Coins and diamonds

• Coins and diamonds are virtual units used only inside the game. They have no real money value, cannot be exchanged for money and cannot be sold back.
• A new account receives a starting balance. More Coins can be earned with the daily gift and with rewards for ads, new levels and the weekly ranking. The amounts and conditions of these rewards may change.
• Packs of diamonds and Coins can be bought with real money through Google Play. A pack is added to your balance once the payment is confirmed. Refunds follow the rules of Google Play; when the money is returned, the diamonds and Coins of the pack are taken from your balance.
• With diamonds you can send gifts to friends or to players at the game table. A gift cannot be taken back and its diamonds are not refunded. The recipient gains no Coins or diamonds from it.

4. Game rooms and stakes

• When you create or join a room, the stake of the room is taken from your balance. If your balance is too low, you cannot enter the room.
• If you leave the room before the game starts, the stake is returned.
• The stakes of all seats in the room form the pot. In a game for four it is split equally between the two seats of the winning team; in a game for two all of it goes to the winner.
• If your time to move runs out, a suitable tile is played for you at random. The time goes on even if your internet connection drops.
• If you leave after the game has started, or your connection drops and you do not return in time, you lose the stake, a bot plays in your place and you cannot return to that game.
• If the server stops the game, the stake is meant to be returned to the players.

5. Bots

Bots controlled by the computer may take empty seats and the seats of players who leave the game. Bots appear like ordinary players, with a name, an avatar and a level. When a bot wins, its share is not paid to anyone. Gifts cannot be sent to bots.

6. Rules of conduct

It is forbidden to:
• insult, threaten or harass other players;
• impersonate others or share illegal or harmful content;
• gain an advantage with cheating software or by exploiting errors;
• sell Coins or accounts for real money.
You can report and block a player who bothers you in the app. Reports are looked into; the use of an account that breaks these rules may be restricted.

7. What data is used

• Account: Firebase Authentication gives you a permanent identifier. When you sign in with Google, the name, e-mail address and profile picture of your Google account are also passed to it. If your Google name has a suitable length, it becomes your first player name; you can change it in your profile.
• Data visible to other players: your player name, avatar, level, results in the leaderboard and the gifts you received. A gift sent at a game table is seen by everybody at that table.
• Friend requests, friend list, game invitations and chat messages.
• Game moves, Domino 365 and Domino 101 statistics, level, balance and transaction history.
• The packs you buy: the name of the pack, the Google Play order number and the time. We do not receive card details.
• The gifts you send, the players you block, and reports made by you or about you: the people involved, the reason, the time and the room or chat concerned.
• The notification identifier of your device, for sending notifications. The app tries to delete it when you sign out.
• Choices such as language, sound and vibration are stored on your device.

8. What the data is used for

To run the account and the game, provide friendships and chat, send notifications, protect the balance, prevent cheating, look into reports and fix errors.

9. Third-party services

The app uses Google Firebase (sign-in, database, notifications), Google sign-in, Google Mobile Ads (advertising) and the hosting service on which the game server runs. When ads are shown, Google may process data about the device and the ad under its own rules.

10. Notifications

You can turn off friend invitations and system notifications in the Settings. All notifications can be turned off in the settings of your phone.

11. Deleting your data

You can delete your account at any time with "Delete account" in the Profile section. Your profile, balance, statistics, friendships, chats (for the other person as well), received gifts, blocks and reports are deleted permanently and cannot be recovered. Only game results, the number of gifts on the profiles of others and purchase records no longer linked to your account, which do not identify you, may remain. For other requests, write to ${SUPPORT_EMAIL}.

12. Changes and liability

The game, the rewards and these rules may be updated; the current text is always shown here. The service may be interrupted because of technical faults, updates or internet problems.`,
  },
  helpSupport: {
    title: "Help and support",
    body: `Help and support

• The app does not open or cannot join a game room: check your internet connection, reopen the app and try again a little later.
• A problem with your profile, friends or chat: check that you are signed in correctly and that the friend request has been accepted.
• Bots: when a player is missing or leaves the game, a bot may play in their place.
• Your connection dropped during a game: get back online before the time at the top of the screen runs out, and the app rejoins the game by itself.
• A player bothers you: report them from the menu at the top right of the chat, or by tapping them at the game table. To block them, use the chat menu or their player card; to unblock them, use the Settings.
• Balance and ad rewards: refresh the balance page. The server may confirm a reward with a delay; check your balance again before watching the same ad once more.
• If the problem continues, write to ${SUPPORT_EMAIL}. Please include the section with the problem, the time it happened and your device model.

For your safety, never send anyone your password, SMS verification code, Firebase sign-in token or payment details.`,
  },
};
