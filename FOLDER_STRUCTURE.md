# Project files

Run commands from the directory containing `package.json`.

| Path | Purpose |
| --- | --- |
| `server/index.js` | Loads environment settings, connects to MongoDB and starts the HTTP server |
| `server/app.js` | Configures Express, EJS, sessions, sign-in, member pages and settings |
| `server/store.js` | Manages indexes, numeric IDs, transactions and shared MongoDB queries |
| `server/common.js` | Validates input and formats data for the views |
| `server/community.js` | Handles posts, places, likes, comments, reports and friendships |
| `server/notifications.js` | Builds the activity list with post previews, live friend requests and read status |
| `server/files.js` | Checks upload size and format, saves files and cleans up failed writes |
| `server/chat.js` | Provides message history, chat participants and real-time WebSocket events |
| `server/maas.js` | Handles greetings, AI providers and factual lookups |
| `server/admin.js` | Handles admin authorization, dashboard, users and posts |
| `server/banned-words.txt` | Lists blocked post terms |
| `views/` | EJS pages, shared fragments and admin templates |
| `public/` | Browser JavaScript, compiled styles, fonts and artwork |
| `uploads/` | Locally stored post media and profile pictures |
| `test/` | Node integration and MAAS tests |
| `docs/design/` | Current landing page previews and original artwork |
| `docs/API.md` | Browser examples for posts, reactions and live messages |
| `.github/workflows/tests.yml` | GitHub Actions test workflow |
| `CONTRIBUTING.md` | Local checks and pull request guide |
| `.env.example` | Blank settings to copy on a fresh installation |
| `.env` | Private runtime settings, excluded from source control |
