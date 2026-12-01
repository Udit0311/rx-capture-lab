# Rx Capture Lab: same-day deploy (v1)

Read this whole file before changing anything. Scope is deliberately small: ship today.

## What this is

A personal research prototype: a doctor speaks a Hindi/English/Hinglish consult, the app drafts a structured prescription, and the doctor reviews every line before it is added. The feature inside the app is called **Voice Rx**. Fictional data only. Not for real patients.

The working app is `public/index.html`: one self-contained HTML file (inline CSS and JS). It already works fully in the browser with an on-device engine and a Gemini engine that calls Google directly with a key the user types in.

## Goal for today

Deploy on **Vercel** with Gemini running **server-side** using the owner's key, so visitors can use Gemini without a key.

## Target structure

```
public/index.html      the app (edited, still one file)
api/config.js          Vercel Node function
api/extract.js         Vercel Node function
api/_prompt.js         the extraction prompt (moved from the frontend's GEM_PROMPT), not a route
vercel.json            function settings (maxDuration 60 for api/extract.js)
package.json           minimal; no dependencies unless truly needed
docs/                  any other spec files live here and are NOT part of today's work
```

Use Vercel's Node.js runtime with the `export default async function handler(req, res)` style. No framework. Use built-in `fetch`.

## API

### `GET /api/config`
```json
{
  "gemini": {"available": true, "key_source": "server", "model": "gemini-3.8-flash", "models": ["gemini-3.8-flash"]},
  "limits": {"max_audio_sec": 100, "max_body_mb": 4}
}
```
`available` is true if `GEMINI_API_KEY` is set. `models` comes from env `GEMINI_MODELS` (comma-separated), default `[GEMINI_MODEL]`.

### `POST /api/extract` (JSON body)
Request:
```json
{
  "model": "gemini-3.8-flash",
  "audio": {"mime_type": "audio/wav", "data": "<base64>"},
  "transcript": "optional text",
  "browser_transcript": "optional live preview text"
}
```
Rules:
- POST only (405 otherwise). Reject bodies over 4 MB with 413 `AUDIO_TOO_LARGE`.
- Need `audio` or `transcript` (400 `BAD_REQUEST` if neither).
- `model` must be in the allowed list (400 `BAD_REQUEST`); default `GEMINI_MODEL`.
- Key: `X-Gemini-Key` request header if present (key_source `byok`), else env `GEMINI_API_KEY` (key_source `server`). If neither, 400 `ENGINE_UNAVAILABLE`.
- Build the Gemini request **on the server**: system instruction from `api/_prompt.js`, user parts = inline audio (if any) + text (transcript or "The consultation audio is attached" + optional browser transcript), `generationConfig: {temperature: 0, responseMimeType: "application/json"}`. The client never sends prompts or arbitrary Gemini fields; this endpoint must not work as a general Gemini proxy.
- Call `https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent` with the key in the `x-goog-api-key` header (never in the URL).
- Parse the JSON text from the first candidate (strip ``` fences). If parsing fails, retry once with a note asking for valid JSON only. If it still fails, 502 `LLM_INVALID_JSON`.
- Map Gemini 429 / RESOURCE_EXHAUSTED to 429 `QUOTA_EXHAUSTED`; other Gemini errors to 502 `LLM_FAILED`.
Success (200):
```json
{
  "result": { "...the parsed JSON exactly as the prompt defines it..." },
  "meta": {"model": "gemini-3.8-flash", "key_source": "server", "latency_ms": 3120,
           "tokens_in": 2400, "tokens_out": 610, "repair_attempts": 0}
}
```
Errors: `{"error": {"code": "QUOTA_EXHAUSTED", "message": "human readable"}}` with the matching status.

Never log request bodies, transcripts, audio or keys. Log only model, status, latency, token counts.

## Frontend changes in `public/index.html` (only these)

1. Rename the page title and header brand to "Rx Capture Lab". Keep "Voice Rx" as the panel name.
2. Add a slim banner at the top of the page: "Independent research prototype. Synthetic consults. Not for real patients."
3. On load, fetch `/api/config`. If Gemini is available, make Gemini the default engine and show "Server key active" in Settings.
4. Replace the direct Google call in `geminiExtract` with `POST /api/extract`, sending the same audio (base64 16 kHz WAV) or transcript. Feed `result` into the existing `fromGemini()` unchanged. Store `meta` for the Test log.
5. Settings: the Gemini key field becomes optional ("Use your own Gemini key"), stored in `sessionStorage` only and sent as `X-Gemini-Key`. Remove the "Remember key" option and every `localStorage` use for keys. The Test connection button calls `/api/extract` with a short transcript.
6. Remove `gemini-2.5-flash` from the model list; fill the model list from `/api/config`.
7. Audio size: when Gemini is the engine, auto-stop live recording at `limits.max_audio_sec` (show the remaining time near the timer). For uploads, if the 16 kHz WAV would exceed about 3 MB, show a clear message instead of sending.
8. Errors: on `QUOTA_EXHAUSTED` show "The free Gemini quota is used up for now. Used the on-device parser instead." and use the existing on-device fallback. Other errors keep the existing fallback toast.
9. Test log: add columns `engine`, `model`, `key_source`, `latency_ms`, `tokens_in`, `tokens_out`, `repair_attempts` (empty for on-device runs).

## Must not change

The docked Voice Rx panel and its views, the silent-writing "Your usual" suggestions, sound-alike and no-evidence confirmation gates, evidence quotes, "What was heard", samples, Test log CSV, New patient, End Visit preview, Undo, layout and styling. If a change seems to require touching these, stop and explain instead.

## Done means

- `vercel dev` (or a deploy preview) serves the app; `/api/config` and `/api/extract` work.
- With no key typed in Settings, a sample consult on the Gemini engine returns a draft through `/api/extract`.
- Searching the repo for `AIza` finds nothing.
- A short summary of every change, and a list of the "Must not change" items with how each was checked.
