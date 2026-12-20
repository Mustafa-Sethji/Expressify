# Expressify request flow

```mermaid
flowchart TD
    Browser[Browser] -->|HTTP| Express[Express 5]
    Express -->|Public files| Static[CSS, JavaScript and artwork]
    Express -->|File URLs| Uploads[Local uploads]
    Express --> Sessions[Mongo-backed sessions and CSRF checks]
    Sessions --> Routes[Member and admin routes]
    Routes -->|HTML| Views[EJS views]
    Views --> Browser
    Routes -->|JSON| Browser
    Routes -->|Validated files| Uploads
    Routes --> Store[MongoDB driver]
    Browser <-->|WebSocket /ws| Chat[Session-authenticated chat]
    Chat --> Store
    Chat --> MAAS[MAAS]
    MAAS -->|Selected provider| AI[Gemini or OpenAI]
    MAAS -->|Factual fallback| Wiki[Wikipedia]
    Store --> DB[(NEW_EXPRESSIFY)]
    Sessions --> DB
```

Express serves the application pages and JSON endpoints on one HTTP server. The WebSocket upgrade checks the browser origin and uses the same session as the page. The server checks friendships before forwarding direct messages and typing events.

The database stores accounts, posts, reactions, chat messages, reports, sessions and media paths. Separate files under `uploads/` contain the images and videos. MongoDB counters allocate numeric IDs. Related document changes use transactions.
