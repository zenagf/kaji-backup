# Kaji model gateway

The desktop calls `/v1/chat/completions` on `https://kaji-gateway.relanta.workers.dev`. The Worker defaults to `deepseek-v4.1-flash` through B.AI. The Gemini 4 Hydrogen (High) selection uses `ag/gemini-4-hydrogen-high` through the AIO 9router. Provider credentials stay in Worker secrets.

## Boundaries

- Every service request requires a runtime bearer credential. The owner's hash remains in `GATEWAY_TOKEN_SHA256`; public installs automatically register separate device hashes. Provider credentials remain in Worker secrets. Neither owner nor provider credentials are compiled into the application, web assets or installer resources. Windows DPAPI protects each installation's device login.
- The endpoint, model allowlist, output limit and function-only tool protocol are enforced on the server. Requests are limited to 2 MiB; output is limited to 4,096 tokens and 2 MiB; the upstream deadline is 60 seconds. Redirects are rejected rather than followed with credentials. Provider error bodies and cookies are not forwarded.
- A SQLite-backed Durable Object serializes reasoning requests globally: one in-flight request, with failed attempts counted toward the daily allowance. The default is 200 acquisitions per UTC day; `REASONING_DAILY_REQUEST_CAP` accepts an integer from 200 to 1,000. This demo deployment uses 500 and preserves existing usage when the allowance changes. A 65-second lease allows recovery if cleanup fails. A separate approximate Cloudflare limit allows 12 reasoning requests per minute per location. The daily limit is a request cap, not a monetary billing guarantee.
- Browser-origin requests are rejected. CORS is not authentication; the bearer check remains mandatory. No arbitrary upstream URL, web search, shell tool, automatic retry, prompt logging or response storage is provided. Chat accepts bounded inline PNG, JPEG, or WebP data URLs only; provider vision remains disabled in capabilities until a live B.AI image-plus-tool check succeeds. The Durable Object stores counters and quota metadata only.
- **Masuk Demo** enrolls a random device credential. `DeviceRegistry` stores its SHA-256 hash, daily usage counters and revocation state. Enrollment allows 20 new devices per source IP per UTC day, 100 new devices globally per day, and six registration attempts per minute per IP. Each device gets 100 chat, 200 transcription, 100 spoken-feedback and 100 title requests per day, plus a 12-request/minute limiter. Aggregate provider budgets still apply. Rust separately authorizes Windows actions.

## Build and deploy

Use the existing Bun lockfile and a genuine Node.js runtime supported by Wrangler. A `node.exe` shim pointing at Bun is not supported by Wrangler.

```powershell
bun install --frozen-lockfile
bun run --cwd gateway check
bun run --cwd gateway test
bun run --cwd gateway test:runtime
bun run --cwd gateway deploy --dry-run
```

`test:runtime` starts actual local workerd and SQLite storage. It checks concurrent acquisitions, forged releases, the daily cap and persistence across restart without making any model requests. Its temporary state is ignored under `gateway/.wrangler/`.

For a new deployment, set `account_id` in `wrangler.jsonc`, authenticate Wrangler, and provision `BAI_API_KEY`, `GROQ_API_KEY`, and `ELEVENLABS_API_KEY` as Worker secrets. Generate a random 32-byte owner credential and store only its SHA-256 hash in `GATEWAY_TOKEN_SHA256`. Do not put provider keys in Wrangler configuration, GitHub source or a frontend environment variable. Deploy using `bun run --cwd gateway deploy`. This work does not provision or deploy provider credentials.

To revoke an owner credential, replace the server's hash and provision a new runtime credential. Rotate each provider key independently. Credentials cannot be retrieved through `/health`, `/v1/capabilities`, or model tools.

For Hydrogen, set `NINE_ROUTER_BASE_URL` to the AIO router's current direct HTTPS `/v1` URL and bind `NINE_ROUTER_API_KEY` as a Worker secret. `wrangler versions upload --keep-vars --var "NINE_ROUTER_BASE_URL:$routerUrl"` updates the origin and retains existing secrets. Supply `--secrets-file` from a private file when provisioning or rotating the key. Verify the gateway after deployment. If the Quick Tunnel changes, confirm the active hostname with the AIO operator before updating the binding. The two old Gemini 3.8 Flash IDs resolve to Hydrogen in saved settings and gateway requests.

Set the Worker variable `DEVICE_CHAT_RESET` to `YYYY-MM-DD:<device-token SHA-256 in lowercase hex>` to restore one device's daily chat allowance on that UTC date. The next authorized chat request applies the reset and spends the first request. Each device can receive one reset per UTC day. The shared reasoning cap and the per-minute throttle still apply.

## Windows runtime credential

The Windows gateway credential lives outside the repository at `%LOCALAPPDATA%/Kaji/gateway-token.dpapi`, encrypted for the current Windows user. The developer wrapper decrypts it only for the child process and restores the prior environment afterward:

```powershell
./app/scripts/run-gateway-agent.ps1 --hwnd $calculatorHandle --mode agent --enable-actions --prompt "Invoke Calculator 7 once, then inspect and verify the display"
```

`--mode agent` explicitly authorizes bounded automatic execution in that window. The default is Assist, which stages a native confirmation and exits without executing it. An embedding or the workflow host can handle confirmation; the model has no confirmation tool.

Normal Windows installations require no credential provisioning. The native client generates a random 256-bit device secret, encrypts it with Windows DPAPI, enrolls it over the pinned HTTPS gateway connection, and reuses it across restarts and upgrades. An interrupted enrollment is idempotent. An outdated owner credential can migrate to a device credential after a rejected session check. Revoked credentials fail closed.

The following manual procedure is only for an operator who explicitly needs the owner credential in a development harness:

```powershell
$credentialDirectory = Join-Path $env:LOCALAPPDATA 'Kaji'
New-Item -ItemType Directory -Path $credentialDirectory -Force | Out-Null
Read-Host 'Kaji owner runtime credential' -AsSecureString |
    ConvertFrom-SecureString |
    Set-Content -LiteralPath (Join-Path $credentialDirectory 'gateway-token.dpapi')
```

For explicit developer runs without the wrapper, provide `KAJI_GATEWAY_TOKEN` at runtime. `KAJI_GATEWAY_URL` can override the HTTPS `/v1` endpoint. No environment file is loaded by application code.

```powershell
bun app/scripts/verify-model.ts --hwnd $calculatorHandle
bun gateway/scripts/verify-live.ts
bun gateway/scripts/verify-live.ts --hydrogen
```

These commands make paid model requests. The first independently verifies the native action count and actual Calculator display instead of trusting the model's answer.

## Speech, title, and capability routes

All `/v1` routes require the same runtime bearer credential and reject browser origins. Provider keys stay in Worker secrets. Speech and title quotas use a separate SQLite Durable Object record and never acquire the B.AI reasoning lease.

| Route | Request | Response |
| --- | --- | --- |
| `POST /v1/audio/transcriptions` | JSON `{ "wavBase64": "...", "language": "en" }`; `language` is optional or `en`, `id`, `auto` | JSON `{ "text": "...", "language": "..." }` |
| `POST /v1/audio/speech` | JSON `{ "text": "...", "voiceId": "..." }`; voice ID is optional and restricted to the account's free compatible default voices | MP3 bytes (`audio/mpeg`) |
| `POST /v1/chat/titles` | JSON `{ "request": "...", "response": "..." }` | JSON `{ "title": "..." }` |
| `GET /v1/capabilities` | No body | `ServiceCapabilities` fields from the shared desktop runtime contract |

Groq STT pins `whisper-large-v3-turbo`. Input must be a valid, 16 kHz mono, 16-bit PCM WAV of at most 30 seconds. The gateway caps use at 20 requests/minute, 2,000/day, 7,200 billable audio seconds/hour, and 28,800/day. Requests shorter than Groq's 10-second minimum are reserved as 10 seconds. Provider `429` responses are returned without retry.

Titles pin `qwen/qwen3.8-27b` with temperature `0.2`, `max_completion_tokens: 80`, and `reasoning_effort: "none"`. Local quotas cap requests at 30/minute and 1,000/day, plus a conservative UTF-8 byte upper bound of 8,000 units/minute and 200,000/day. The route accepts only the first user request and first assistant reply, validates 3–6 words, and returns an error for fallback handling when output is invalid. It stores no title state, so request ordering cannot overwrite another session; the native history owner must guard delayed results against manual rename or deletion.

ElevenLabs synthesis pins `eleven_v4_turbo` and uses its Text-to-Dialogue WebSocket. It requires a Free subscription with status `free` or `active`, an unrestricted or explicitly free-compatible default voice, disabled credit overage, and an available subscription quota. The monthly ceiling is 10,000 credits, reduced when the account's remaining Free allowance is lower. Credit reservations are atomic per gateway before synthesis. No paid model, voice, fallback, or retry is used. [ElevenLabs documents the v4 Turbo WebSocket path](https://elevenlabs.io/docs/api-reference/text-to-dialogue/ttd-websocket) and [subscription status and overage fields](https://elevenlabs.io/docs/api-reference/user/subscription/get).

The chat routes accept up to 3 inline image data URLs, each at most 384 KiB decoded, in a 2 MiB request. Remote image URLs are rejected. `/v1/capabilities` lists verified models in `vision.models`. `BAI_VISION_VERIFIED=deepseek-v4.1-flash` and `NINE_ROUTER_VISION_VERIFIED=ag/gemini-4-hydrogen-high` record the successful live image-and-tool checks for each provider. Desktop clients use the selected screen understanding model on turns that contain screen images.

## Website and GitHub

The unchanged Astro website is deployed separately on Vercel at `https://kaji.henix.my.id`. The Vercel project `justhenixs-projects/kaji` is connected to `justhenix/kaji`; production tracks `main`, with branch previews handled by Vercel. Root `vercel.json` builds only `web/dist`. `.vercelignore` excludes credentials, native sources, generated assets and scratch evidence from uploads.

GitHub Actions runs TypeScript, gateway, workerd, website and Windows Rust checks without model keys. Worker deployments currently use the authenticated operator's Wrangler CLI; a persistent GitHub Cloudflare deployment credential has not been created. This avoids silently copying the local OAuth credential into CI.

References: [B.AI API](https://docs.b.ai/llmservice/api/), [B.AI pricing](https://docs.b.ai/llmservice/pricing-and-usage/), [Workers secrets](https://developers.cloudflare.com/workers/configuration/secrets/), [Durable Objects storage](https://developers.cloudflare.com/durable-objects/api/sqlite-storage-api/).
