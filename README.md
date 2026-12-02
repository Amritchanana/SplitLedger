# SplitLedger
WhatsApp expense splitting and a private web dashboard. Requires Node.js 22.12+ (or a newer supported LTS), PostgreSQL 15+, and Redis 7+.

## Local setup
1. Run `npm install` from the repository root. The root pins the browser-driver dependency used by WhatsApp so its vulnerable archive-extraction chain is replaced consistently.
2. Copy the root `.env.example` to `.env`, generate different random PostgreSQL and Redis passwords, and run `docker compose up -d`.
3. Copy `backend/.env.example` to `backend/.env`. Set DATABASE_URL and REDIS_URL to the matching credentials, and generate a random SESSION_SECRET of at least 32 characters. Existing JWT_SECRET is accepted as a migration fallback; legacy Bearer JWTs are no longer accepted.
4. Run `npm run db:generate --workspace=backend` and `npm run db:deploy --workspace=backend`. These additive migrations preserve ledger rows and add membership, verification, guest, idempotency, and monetary constraints. Use migrations rather than db push for an existing database.
5. Run `npx puppeteer browsers install chrome` if Chrome was not downloaded during installation.
6. Start `npm run start:backend` and `npm run start:frontend` in separate terminals. For backend watching use `npm run dev --workspace=backend`. Vite proxies /api to the local backend; browser cookies remain on the frontend origin.

Never reuse the example secrets. Changing POSTGRES_PASSWORD in Compose does not change a password already stored in an existing PostgreSQL volume: rotate that database role explicitly and update DATABASE_URL together. Take a database backup before any credential or deployment changes. Do not delete the data volume to rotate credentials.

## WhatsApp bootstrap and ownership
The current design has one shared bot and one operator. Set WHATSAPP_OPERATOR_PHONE to the operator's international phone digits (no +). In loopback-only local development, when it is omitted, verified accounts can open the WhatsApp dashboard and link the bot; once connected, the linked phone is used as the operator for that backend run. Set the variable to persist the operator identity across restarts. Production requires an explicit configured operator phone.

WhatsApp does not start when the backend or dashboard starts. Sign in as the operator and choose **Connect WhatsApp** to launch the browser and request a QR; scan it from WhatsApp > Linked Devices within two minutes. An unscanned request is stopped and its local session profile removed. Once linked, the bot stays online while active. After 72 hours without a successfully processed bot interaction, it logs out and removes the local WhatsApp profile; the next connection requires a fresh QR. The inactivity timestamp is stored in Redis so a backend restart does not reset the countdown. The controls require a verified account; production access is limited to the configured operator.

The WhatsApp client is pinned to upstream commit `38eb45b` because current WhatsApp Web login sessions expose socket state through `WAWebBackendEventBus`; npm's latest stable release still expects the removed socket model. The root install hook applies a guarded compatibility patch so the client listens to that event bus regardless of WhatsApp Web's route.

`WHATSAPP_AUTO_CONNECT` defaults to `false`; set it to `true` only if you explicitly want the backend to resume WhatsApp automatically at startup. `WHATSAPP_QR_TIMEOUT_MS` and `WHATSAPP_IDLE_LOGOUT_MS` can be shortened for a demo; their defaults are 120000 and 259200000 milliseconds. Keep Redis persistence enabled so the idle countdown survives restarts.

Registration and login require a six-digit code delivered through the linked WhatsApp bot. Codes expire after five minutes, are phone-bound, single-use, limited to five guesses, and subject to rate limits. The bot must be connected to deliver them. Existing unverified web/bot identities must prove phone ownership before being used. A verified phone owner can reclaim a legacy account that was never phone-verified.

For a fresh production database, set `OPERATOR_BOOTSTRAP_SECRET` to a random secret of at least 32 characters in the backend environment, then visit `/setup-operator` on the frontend. The setup creates only the account for `WHATSAPP_OPERATOR_PHONE` and signs it in. If that account already exists, the same secret plus its password restores the operator session without WhatsApp OTP; the secret is rate-limited and should be removed after use. Keep `WHATSAPP_AUTO_CONNECT=false`: the signed-in operator generates and scans the QR from the dashboard's **Connect WhatsApp** page. Terminal QR output is off by default; set `WHATSAPP_TERMINAL_QR=true` only for local debugging.

Sessions use opaque, revocable, HttpOnly, SameSite=Strict cookies with a one-hour lifetime. Production cookies require HTTPS. Logout revokes the server session; tokens and user profiles are no longer saved in localStorage. Redis is required, and session/verification operations fail closed if it is unavailable.

Normal shutdown closes Chrome while retaining the linked session. The operator's Disconnect action explicitly logs out. Chromium's sandbox is enabled; CHROMIUM_NO_SANDBOX=true is only an opt-in for an appropriately isolated environment that cannot support it.

## Splitting a bill
In a group or one-to-one chat:
```text
@bot split 520 for breakfast
yes
2
Amrit 2 Rohan 1 Vatsal 1
confirm
```
The preview shows Amrit ₹260, Rohan ₹130, and Vatsal ₹130. No expense is committed until confirm. The per-expense shares are distinct from cumulative group debts. Use cancel to stop, /balance to see debts, and /settle Name 130 to preview recording a payment. This is bookkeeping; it does not transfer money.

Actual WhatsApp groups always use the verified participant list and real phone mappings. An unavailable list, an unresolved LID, or an ambiguous name stops the operation rather than silently omitting people.

In one-to-one chats, a missing named participant becomes a chat-scoped **unverified guest** with a non-routable guest:UUID identifier. Guests cannot register, receive verification codes, or accidentally become a real person's phone account. Their status appears in previews, balances, the dashboard, and statements. The group owner can manually record a guest's payment; a registered real user records their own. Guest payments record the actor responsible. Personal chats can also receive named real-phone participants through the owner's dashboard. Matching a name is never proof of phone ownership.

Departed group members are marked inactive, with historical balances retained. Web joining cannot bypass actual WhatsApp membership. Web-created group invite codes differ from internal IDs and are only exposed to their owner.

## Validation and recovery
All new monetary inputs have at most two decimal places and are bounded. Calculations use integer cents, allocate remainders without losing money, and use a bounded debt-simplification search. Serializable transactions, stable request keys, and per-chat processing protect against duplicate and concurrent writes.

Expenses cannot be rewritten after payments are recorded for their group. Review a correcting entry instead. For a specific unpaid personal-chat expense that needs maintenance, `backend/scripts/repair-dish-count.cjs` previews a correction by default and requires --apply to commit. It saves a private backup first, refuses real-group identity guesses, and refuses paid groups. Supply an expense ID plus a JSON file of named units. Never edit someone else's financial data without their authorization.

This workspace's original ₹520 breakfast record was corrected to 260/130/130 using Rohan and Vatsal as unverified guests, with the original saved under the gitignored backups directory.

## Verification
- `npm test`: shared accounting, backend units/conversations, frontend API/session tests.
- `npm run test:integration`: real PostgreSQL/Redis/HTTP tests. Creates uniquely named fixture users/groups, cleans only those fixture IDs, and never sends WhatsApp messages.
- `npm run build`: all production builds.
- `npm run test:browser`: production browser smoke with synthetic intercepted API responses. Requires the frontend build and Chrome; creates desktop/mobile screenshots under test-results. It does not log into your real account or send messages.
- `npm audit`: current dependency advisories.

## Production
Use HTTPS and serve the frontend and /api on the same origin; a reverse-proxy example is in deploy/nginx.conf.example. Configure NODE_ENV=production, APP_ORIGINS with the HTTPS frontend origin, a random secret, explicit operator phone, and private database/Redis credentials. For the supplied same-host Nginx example, set TRUST_PROXY=loopback so rate limiting uses the actual client IP. Do not trust arbitrary forwarded headers.

Keep PostgreSQL and Redis on private networking; the Compose example binds their development ports to loopback, enables Redis authentication and persistence, and requires explicit passwords. Existing running containers need an intentional restart/configuration change to adopt new port and authentication settings. Keep verified backups and test restores. Backend health is /api/health; service startup requires both database and Redis readiness. The root `vercel.json` proxies `/api/*` to Render and rewrites frontend deep links to the SPA entry point.

The backend defaults to loopback and rejects oversized requests, cross-origin writes, missing request-protection headers, and unauthorized operations. For Render, set TRUST_PROXY=1 to trust its single ingress proxy hop; for same-host Nginx, use TRUST_PROXY=loopback. Never trust all forwarded proxies indiscriminately. The frontend uses relative /api unless VITE_API_BASE_URL is explicitly configured. Use the supplied proxy headers/CSP for the static frontend, and avoid exposing Vite development/preview servers publicly.

See HARDENING.md for the audit resolution and remaining operational limits.
