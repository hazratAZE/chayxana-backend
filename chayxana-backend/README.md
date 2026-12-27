# Welcome to Colyseus!

This project was created with [⚔️ `create-colyseus-app`](https://github.com/colyseus/create-colyseus-app/).

[Documentation](https://docs.colyseus.io/)

## :crossed_swords: Usage

```
npm start
```

Then open http://localhost:2567 for the playground, or /monitor for the monitor.

## Structure

- `src/index.ts`: entry point — leave it alone if you plan to deploy to Colyseus Cloud
- `src/app.config.ts`: server configuration — rooms, HTTP routes, express middleware
- `src/rooms/MyRoom.ts`: your room handler
- `src/rooms/schema/MyRoomState.ts`: the state synchronized to every client in the room
- `test/MyRoom.test.ts`: boots the real server and connects a real client
- `loadtest/example.ts`: scriptable client for `npm run loadtest`
- `ecosystem.config.cjs`: pm2 configuration, used when deploying to Colyseus Cloud

## Scripts

- `npm start`: run the server in watch mode (`tsx watch src/index.ts`)
- `npm test`: run the mocha test suite
- `npm run build`: compile to `build/`
- `npm run loadtest`: connect N simulated clients with [`@colyseus/loadtest`](https://github.com/colyseus/colyseus-loadtest/)

## Hesap silme talepleri

E-postayla gelen talepler için (uygulamadan silenler için gerekmez):

1. Firebase Console → Proje ayarları → Hizmet hesapları → "Yeni özel anahtar oluştur". Dosyayı bu klasörün dışında saklayın, kimseyle paylaşmayın, git'e eklemeyin.
2. PowerShell'de anahtarın yolunu verip komutu çalıştırın:

   ```powershell
   $env:GOOGLE_APPLICATION_CREDENTIALS = "C:\yol\anahtar.json"
   npm run delete-account -- oyuncu@example.com
   ```

E-posta yerine UID ya da oyuncu adı da yazılabilir. Komut önce hesabı gösterir; oyuncu adını aynen yazmadan hiçbir şey silinmez. Silinen hesap geri getirilemez.
