# Expressify

![Expressify — Your world, your way](docs/design/hero.svg)

[![Node.js 22+, Express 5, MongoDB, WebSockets and EJS](docs/design/stack.svg)](#technologies-and-middleware)

Share a photo, find friends and chat in real time. Ask MAAS a question from the same inbox you use for friends. Administrators can review reports, feature posts and manage accounts.

[![Tests](https://github.com/Mustafa-Sethji/Expressify/actions/workflows/tests.yml/badge.svg?branch=main)](https://github.com/Mustafa-Sethji/Expressify/actions/workflows/tests.yml)
**[Run locally](#run-your-own-instance)** · [Feature gallery](#feature-gallery) · [Architecture](#application-pipeline) · [Database](#mongodb-database-design) · [API examples](docs/API.md) · [Contribute](CONTRIBUTING.md)

## Feature gallery

<details open>
<summary><strong>Publish a post, add a place and join the conversation</strong></summary>

![Sky publishes a post tagged Marine Drive, likes it and adds a comment](docs/design/feed.gif)

[View the feed demo at full size](docs/design/feed.gif) · [See how posts are saved](server/community.js)

</details>

<details>
<summary><strong>Say hello to MAAS in a live chat</strong></summary>

<img align="right" width="104" src="docs/design/maas.png" alt="MAAS, a chrome chat bubble wearing blue headphones">

Open **Messages**, select **MAAS AI** and type **Hello**. Expressify handles this greeting locally. The message and reply travel over the same WebSocket connection.

[Open the chat demo](docs/design/chat.gif) · [Follow the message handler](server/chat.js)

<br clear="right">

![Sky opens the MAAS conversation and receives a personalized greeting](docs/design/chat.gif)

</details>

<details>
<summary><strong>Compare the desktop and mobile landing pages</strong></summary>

| Desktop | Mobile |
| --- | --- |
| ![Desktop landing page with sign-up and login](docs/design/desktop.jpg) | ![Mobile landing page](docs/design/mobile.jpg) |

</details>

![](docs/design/divider.svg)

## How Expressify works

The same Node.js server handles page requests, API calls and live messages. Follow the highlighted paths through **12 chapters** in this 58-second loop. The header explains each action. The bottom strip shows the command or endpoint and the data it touches.

![Animated Expressify system map tracing startup, login, profile uploads, posts, friends, notifications, reports, moderation, message history, live chat and MAAS replies](docs/design/system-tour.gif)

[Open the full-size animation](docs/design/system-tour.gif) · [Jump to the still map](#application-pipeline) · [Watch the shorter three-example walkthrough](docs/design/architecture.gif)

- **Publish a photo.** The [post route](server/community.js) saves the image [on disk](server/files.js). MongoDB links the post to its media record in one transaction.
- **Ask MAAS.** The [chat server](server/chat.js) saves the question, calls [MAAS](server/maas.js) and sends the saved answer back over the same WebSocket. This example follows a Gemini reply.
- **Review reports.** The [admin route](server/admin.js) marks the reports the moderator saw as reviewed. New reports that arrived while the post was open stay in the queue.

## Run your own instance

Every installation needs **your own MongoDB connection, Gemini API key and session secret**. Start with an empty MongoDB Atlas cluster or a local replica set that supports transactions. Use Node.js 22 or newer and npm.

From the folder containing `package.json`, run the following on macOS or Linux.

```sh
npm ci
cp -n .env.example .env
chmod 600 .env
openssl rand -hex 32
```

Edit the local `.env` file. On Windows, copy the template manually and generate a secret with `node -p "require('node:crypto').randomBytes(32).toString('hex')"`.

| Required variable | What to supply |
| --- | --- |
| `MONGODB_URI` | Your MongoDB Drivers URI. For Atlas, allow your IP, percent-encode credentials and grant the database user read/write access to `NEW_EXPRESSIFY`. The app selects that database by name. |
| `MAAS_GEMINI_API_KEY` | Your own key from [Google AI Studio](https://aistudio.google.com/apikey). Set `MAAS_GEMINI_MODEL` to a model available to your key. |
| `SESSION_SECRET` | Paste the random output generated above. This signs the session cookie. Keep it stable across restarts. |

Run `npm start`, open [Expressify](http://127.0.0.1:8080/) and register a new account. Startup checks for missing values before connecting. Restart after editing configuration. Override `HOST` and `PORT` as needed. Use `SECURE_COOKIES=true` when serving over HTTPS.

For [admin access](http://127.0.0.1:8080/admin/login), set both `ADMIN_EMAIL` and `ADMIN_PASSWORD` before startup. Remove the bootstrap password after creation. Changing it later does not reset an existing administrator's password.

### Keep local data private

Commit only the blank credential template. Git ignores local environment files, uploaded media, local creator details and database dumps in `dump/`. Member profiles, sessions and conversations live in MongoDB. Anyone connecting to the same database can share its data, so use a separate cluster for an independent installation. Upload URLs are publicly accessible on a running server.

Use Git to publish the project. Dragging the entire working folder into a browser can bypass ignore rules. Review `git status --short` and `git diff --cached --name-only` before committing. If credentials were previously published, rotate them. Ignore rules cannot erase earlier commits.

### Optional About sticker

Fresh checkouts display the Expressify logo. To use your own WebP, run this command from the project root with a local image outside the repository.

```sh
node -e "const fs = require('node:fs'); fs.writeFileSync('.env.sticker', 'CREATOR_STICKER_WEBP=' + fs.readFileSync(process.argv[1]).toString('base64'), {flag:'wx', mode:0o600})" /path/to/portrait.webp
```

Restart the server. The app reads this optional file separately from credentials. Git ignores it. Anyone who can open the running site can view and save the sticker. Base64 is an encoding, not encryption. Keep personal details in the optional ignored `views/creator.local.ejs` partial only if you want them visible on that instance.

![](docs/design/divider.svg)

## Application pipeline

[![Expressify architecture. Member and admin browsers use Express routes. Live messages use WebSockets. Feature modules share MongoDB, uploads go to local disk, and MAAS can call Gemini and Wikipedia.](docs/design/system-map.png)](docs/design/system-map.png)

[Zoom into the 2880 × 3000 PNG](docs/design/system-map.png) · [Browse the source tree](FOLDER_STRUCTURE.md)

Read the map from top to bottom. The arrows show which components a request uses. Responses travel back to the browser. See the [MongoDB database design](#mongodb-database-design) for all 16 collections and their relationships.

| Follow a path | Where to look in the code |
| --- | --- |
| Startup and sign-in | [index.js](server/index.js) opens the database connection. [app.js](server/app.js) sets up HTTP, sessions, authentication and CSRF checks. |
| Profiles and posts | [files.js](server/files.js) writes validated uploads. [community.js](server/community.js) links media to posts through [store.js](server/store.js). |
| Friends and activity | [community.js](server/community.js) records requests and notifications. [notifications.js](server/notifications.js) loads related records and marks the displayed items as read. |
| Reports and moderation | Members submit reports through [community.js](server/community.js). [admin.js](server/admin.js) handles review, account controls and admin preferences. |
| Conversations and AI | [chat.js](server/chat.js) serves history over HTTP and sends live messages over WebSockets. [maas.js](server/maas.js) handles local greetings, provider requests and factual lookups. |

### Request and response flow

![Server startup and request flow through Express middleware, routes, storage, WebSocket messaging and MAAS replies](docs/design/expressify-request-flow.png)

[Open the full-size flowchart](docs/design/expressify-request-flow.png) · [View the Graphviz source](docs/design/request-flow.dot) · [Component diagram](COMPONENT_DIAGRAM.md) · [Source tree](FOLDER_STRUCTURE.md)

## Technologies and middleware

| Layer | Implementation |
| --- | --- |
| Interface | EJS templates, browser JavaScript, CSS, Tailwind CSS, PostCSS, Autoprefixer, Font Awesome and OGL for WebGL |
| Runtime | Node.js HTTP server, Express 5 routers, dotenv and native fetch |
| Request handling | Custom response headers, express.static, express.urlencoded (64 KB), Multer for single-file multipart uploads (10 MB) and centralized error handling |
| Authentication | bcryptjs password hashes, express-session, connect-mongo, HTTP-only SameSite=Lax cookie, member and admin access checks |
| POST protection | Session CSRF token supplied as `_csrf` or `X-XSRF-TOKEN` |
| Storage and messaging | MongoDB Node.js driver, replica-set transactions, filesystem media and ws WebSockets |
| Tests | Node test runner, mongodb-memory-server and simulated provider responses |

<a id="mongodb-structure"></a>

## MongoDB database design

Expressify stores related documents in separate collections in `NEW_EXPRESSIFY`. For example, a photo post stores its author's ID in `posts.user` and its attachment's ID in `posts.media`. The [post route](server/community.js) creates the media and post documents in one transaction. The image itself stays on disk.

[![MongoDB design showing how users, posts, media, comments, messaging and moderation records connect in NEW_EXPRESSIFY](docs/design/expressify-mongodb.png)](docs/design/expressify-mongodb.png)

[Open the full-size diagram](docs/design/expressify-mongodb.png) · [Edit the Graphviz source](docs/design/mongodb.dot)

Arrows show the main references. An asterisk marks a field that holds a `users._id`. The [store](server/store.js) assigns numeric IDs from a separate counter for each collection and adds `createdAt` on insert. Application code resolves references and cleans up related records when a member deletes a post.

### Collections and indexes

| Collection | Purpose and relationships |
| --- | --- |
| users | Unique email and username, password hash, profilePicture, status, theme and privacy flags. Includes MAAS. |
| admins | Unique email, password hash, name, role, theme and passwordVersion |
| posts | user → users, optional media → media, content, location and scheduling |
| media | user → users, file path and metadata. Files live in `uploads/posts/`. Avatars live in `uploads/profiles/`. |
| likes | Unique post and user pair |
| comments | post → posts, user → users, comment text and creation time |
| comment_likes | Unique comment and user pair |
| post_hashtags | Post reference for hashtag associations |
| friend_requests | sender and receiver → users, status. Unique ordered pair |
| chat_messages | sender and receiver → users, message history indexed by creation time |
| notifications | `user` identifies the recipient and `relatedUserId` identifies the actor. Depending on the event, `postId`, `commentId` or `requestId` links to the activity. Indexed by recipient and creation time. |
| settings | Unique user reference for settings records |
| report | The post reporting route sets `contentType` to `post` and `contentId` to the post ID. A unique index on `(contentType, contentId, reporterId)` prevents duplicate reports by the same member. |
| admin_notifications | `admin` references the recipient in `admins`. `postId` references the reported post and is indexed. |
| counters | Collection name as _id and incrementing value |
| sessions | Session data and expiry managed by connect-mongo |

Back up MongoDB and both upload directories together. Signing out clears MAAS conversation history.

## First-party routes and APIs

Try the [browser examples for posts, likes, comments and live chat](docs/API.md). Page routes return HTML or redirects. Member actions require a signed-in session. All POST requests require a CSRF token.

| Method | Path | Purpose or input |
| --- | --- | --- |
| GET | `/`, `/auth`, `/admin/login` | Landing and authentication pages |
| GET | `/creator.webp` | Public About sticker when configured |
| POST | `/auth/register`, `/auth/login`, `/logout` | Member account and session actions |
| POST | `/admin/login`, `/admin/logout` | Admin session actions |
| GET | `/home`, `/profile?id=…`, `/posts` | Home, member profile and posts page |
| GET | `/feed`, `/friends`, `/explore` | Search with q. Explore redirects to feed |
| GET | `/notifications`, `/dm`, `/settings` | Activity, chat and preferences |
| POST | `/settings/:option` | account, password, theme, privacy or profile-picture. Upload field is profile_picture |
| POST | `/posts` | Create a post with content, place and optional media |
| POST | `/api/likes?post_id=…` | Toggle a like |
| GET | `/api/get_comments?post_id=…` | Read comments |
| POST | `/api/comments` | Add with action=add, post_id and comment, or delete with action=delete and comment_id |
| POST | `/api/delete_post`, `/api/report_post` | Send post_id and include reason for a report |
| POST | `/api/friend_request` | Query parameters user_id, action and optional request_id. Actions include send, accept, reject, cancel and unfriend |
| GET | `/api/dm/friends`, `/api/dm/history?friendId=…` | Chat contacts and conversation history |
| WebSocket | `/ws` | Send type, receiverId and either content or typing. Receive message, typing or error events |
| GET | `/admin/`, `/admin/dashboard` | Moderation overview |
| GET | `/admin/settings` | Current admin appearance and password settings |
| POST | `/admin/settings/theme` | Save light or dark theme for the current admin |
| POST | `/admin/settings/password` | Verify current password, update hash and revoke other admin sessions |
| GET | `/admin/users`, `/admin/users/:id`, `/admin/posts`, `/admin/posts/:id` | Admin lists and details |
| POST | `/admin/users/ban`, `/admin/users/delete` | Account moderation |
| POST | `/admin/posts/review`, `/admin/posts/feature`, `/admin/posts/delete` | Report review, featuring and removal |

## External services

[MAAS](server/maas.js) handles greetings locally. For other questions it can send the current message to a provider. Keep sensitive information out of assistant prompts.

| Provider | Method and endpoint | Usage |
| --- | --- | --- |
| Google Gemini | POST `generativelanguage.googleapis.com/v1beta/models/{model}:generateContent` | Default assistant replies using the server's Gemini key |
| Wikipedia | GET `en.wikipedia.org/w/api.php` | Fallback lookup for explicit factual questions when no answer is available |
| OpenAI | POST `api.openai.com/v1/responses` | Alternate adapter in the MAAS module when only OPENAI_API_KEY is supplied. Normal startup requires Gemini, so this branch is inactive by default |
| UNPKG | GET `unpkg.com/ogl` | Browser import of the OGL graphics library |

![](docs/design/divider.svg)

## Development and tests

[GitHub Actions](.github/workflows/tests.yml) runs the test suite on pushes and pull requests with Node.js 22. Tests use temporary storage and simulated provider responses. See the [contributing guide](CONTRIBUTING.md) to get started.

| Command | Purpose |
| --- | --- |
| `npm run dev` | Restart automatically when server files change |
| `npm run tailwind:build` | Regenerate the included CSS after changing utility classes |
| `npm run tailwind:watch` | Rebuild styles during development |
| `npm test` | Run integration and provider tests with a temporary replica set and upload directory. The first run may download a MongoDB binary |
| `node --test test/maas.test.js` | Run only the provider tests |

## Roadmap

- [x] Publish posts with media and locations, then react and comment.
- [x] Deliver live messages and typing indicators over WebSockets.
- [x] Review reported posts and manage member accounts.
- [x] Run integration and MAAS tests in GitHub Actions.

### Ideas for future contributions

- [ ] Add pagination to long conversations while keeping the scroll position stable.
- [ ] Add browser tests for the mobile composer and chat.

[Back to the top](#expressify) · [Report a bug](https://github.com/Mustafa-Sethji/Expressify/issues/new) · [Browse the source tree](FOLDER_STRUCTURE.md)

[![Paper plane flying over the Expressify skyline. Back to the top.](docs/design/skyline.svg)](#expressify)
