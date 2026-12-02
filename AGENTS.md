# Rx Capture Lab: same-day deploy (v1)

Read this whole file before changing anything. Scope is deliberately small: ship today.
Work happens in two separate tasks, each in its own pull request: **Task 1 (backend + Gemini server-side)** and **Task 2 (product UI)**. Only do the task you are asked to do.

## What this is

A personal research prototype: a doctor speaks a Hindi/English/Hinglish consult, the app drafts a structured prescription, and the doctor reviews every line before it is added. The feature inside the app is called **Voice Rx**. Fictional data only. Not for real patients.

The working app is `public/index.html`: one self-contained HTML file (inline CSS and JS). It already works fully in the browser with an on-device engine and a Gemini engine that calls Google directly with a key the user types in.

## Task 1 goal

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

## Task 1 frontend changes in `public/index.html` (only these)

1. Rename the page title and header brand to "Rx Capture Lab". Keep "Voice Rx" as the panel name.
2. Add a slim banner at the top of the page: "Independent research prototype. Synthetic consults. Not for real patients."
3. On load, fetch `/api/config`. If Gemini is available, make Gemini the default engine and show "Server key active" in Settings.
4. Replace the direct Google call in `geminiExtract` with `POST /api/extract`, sending the same audio (base64 16 kHz WAV) or transcript. Feed `result` into the existing `fromGemini()` unchanged. Store `meta` for the Test log.
5. Settings: the Gemini key field becomes optional ("Use your own Gemini key"), stored in `sessionStorage` only and sent as `X-Gemini-Key`. Remove the "Remember key" option and every `localStorage` use for keys. The Test connection button calls `/api/extract` with a short transcript.
6. Remove `gemini-2.5-flash` from the model list; fill the model list from `/api/config`.
7. Audio size: when Gemini is the engine, auto-stop live recording at `limits.max_audio_sec` (show the remaining time near the timer). For uploads, if the 16 kHz WAV would exceed about 3 MB, show a clear message instead of sending.
8. Errors: on `QUOTA_EXHAUSTED` show "The free Gemini quota is used up for now. Used the on-device parser instead." and use the existing on-device fallback. Other errors keep the existing fallback toast.
9. Test log: add columns `engine`, `model`, `key_source`, `latency_ms`, `tokens_in`, `tokens_out`, `repair_attempts` (empty for on-device runs).

## Must not change (behaviour)

These behaviours must keep working exactly as before in both tasks: the docked Voice Rx panel and its views (voice, review, settings), the silent-writing "Your usual" suggestions, sound-alike and no-evidence confirmation gates that block "Add to Rx", evidence quotes, "What was heard" highlighted transcript, the 6 samples, Test log and CSV download, New patient, the Rx preview, Undo, on-device engine.
In Task 1, also do not change layout or styling. In Task 2, visuals and layout may change, but behaviour may not. If a change seems to require breaking a behaviour, stop and explain instead.

## Task 1 done means

- `vercel dev` (or a deploy preview) serves the app; `/api/config` and `/api/extract` work.
- With no key typed in Settings, a sample consult on the Gemini engine returns a draft through `/api/extract`.
- Searching the repo for `AIza` finds nothing.
- A short summary of every change, and a list of the "Must not change" items with how each was checked.

---

# Task 2: Product UI (separate pull request, after Task 1 is merged)

## Why

Rx Capture Lab is an independent mini product. It must not look like any existing clinic software. The current layout was modelled on a specific clinic app, so restyle and restructure it into a clean, focused product of its own, while keeping every behaviour listed under "Must not change".

## Product framing

- Name: **Rx Capture Lab**. Tagline: "Speak the consult. Review every line. Done."
- One-line explainer under the tagline: "An AI scribe experiment for Indian OPDs: captures Hinglish consults, drafts the prescription, and flags anything it isn't sure about."
- Audience: someone evaluating the product in under 2 minutes. The first screen must make it obvious what to click.

## Remove (clinic-app look)

- The left column cards: Vitals & Body Composition, Medical History, Private Notes, Medical Records (and the Voice Rx promo card in that column).
- "Customize", "Add Custom Module", the "(0/15 modules added)" counter, the per-section ⋮ menus and the back arrow.
- The clinic-style patient header ("raj, M, 22y" with the avatar). Replace with a fictional demo patient chip (see below).
Keep the underlying features that those cards fed: vitals still appear (now as chips in the consult header) and are still filled by Voice Rx.

## New layout

1. **Top bar** (sticky, slim): logo mark + "Rx Capture Lab" wordmark on the left; on the right, an "Engine" status pill (On-device / Gemini, from /api/config), a "Test log" button (opens the existing Test log), and a "GitHub" link (placeholder `#`). On mobile, collapse right-side items into a menu.
2. **Live microphone notice**: On the first attempt to start a live mic recording in a session, show a small dialog with "Use synthetic consults only. Don't record real patients." and a "Got it" button. Start recording after "Got it" and remember the acknowledgement in `sessionStorage`. Samples and typed consults skip the notice. The intro follows the top bar directly. Keep the notices in the footer and Rx preview.
3. **Intro band** (only above the fold, compact, max ~160 px tall on desktop): tagline, explainer line, and two buttons: primary "Try a sample consult" (opens the Voice Rx panel with samples visible) and secondary "Record your own" (opens the panel ready to record). Plus three small "how it works" steps inline: Speak → Review → Add to Rx.
4. **Workspace** below, two columns on desktop:
   - Left/main: **Consult card** with a header row: demo patient chip "Demo patient · M, 34 · Synthetic", vitals shown as compact chips (BP, Temp, Pulse, SpO₂, Weight, Sugar; empty ones hidden; "+ Vitals" opens the existing vitals editor), and a "New patient" button. Below it, the Rx sections (Symptoms, Examinations, Diagnosis, Medications, Advice, Investigations, Follow-up, Notes) as one continuous document-like card with section labels, not separate heavy cards. Keep the search/add inputs and chips, but make them lighter (smaller height, subtle borders).
   - Right: the existing **Voice Rx panel**, docked, same views and behaviour, restyled with the new tokens.
   - Bottom of the consult card: primary "Finish & preview Rx" (replaces "End Visit"; opens the existing preview).
5. **Run metrics strip**: after each Voice Rx run, show a small strip at the top of the review view in monospace: `engine · model · 3.1 s · 2,400 → 610 tokens · ₹0.00 (free tier)` (on-device shows `on-device · local parser · 0.9 s · ₹0`). Data comes from the Task 1 `meta`.
6. **Footer**: "Built by Udit as an independent research project · Synthetic data · Not for clinical use · GitHub".
7. Keep the floating "Voice Rx" button on mobile only.

## Visual system

Define everything as CSS custom properties on `:root`, with dark-mode values under `@media (prefers-color-scheme: dark)`. Replace the old teal palette entirely.

| Token | Light | Purpose |
|---|---|---|
| `--bg` | `#F6F6F9` | page |
| `--surface` | `#FFFFFF` | cards |
| `--surface-2` | `#F1F1F6` | inputs, subtle fills |
| `--ink` | `#14141F` | primary text |
| `--muted` | `#5D5D72` | secondary text |
| `--line` | `#E3E3EC` | borders |
| `--brand` | `#3B3BC4` | primary buttons, links, logo |
| `--brand-soft` | `#ECECFB` | brand tint backgrounds |
| `--heard` | `#0B7A75` | items heard from speech (tag + left stripe) |
| `--heard-soft` | `#E3F4F2` | |
| `--usual` | `#8A3FD1` | items from "Your usual" history |
| `--usual-soft` | `#F3EAFB` | |
| `--flag` | `#A15C00` | needs confirmation |
| `--flag-soft` | `#FFF3DC` | |
| `--danger` | `#B42318` | errors, remove |

Dark mode: pick equivalent values with sufficient contrast (light text on `#0F0F17`-ish backgrounds, softened tints).

- Fonts (Google Fonts, with system fallbacks): **Manrope** (400/500/600/700) for UI; **JetBrains Mono** (400/500) only for metrics, timings, token counts and costs.
- Radius 12 px for cards, 8 px for inputs and chips. Shadows very subtle. Spacing scale 4/8/12/16/24/32.
- Logo mark: a simple inline SVG (e.g. a rounded square with a small waveform turning into a check mark). No external images.
- Status colours keep their meaning everywhere: heard = `--heard`, usual = `--usual`, flagged = `--flag`. Add a tiny legend in the review view: "● Heard ● From your usual ● Needs confirmation".
- Accessible: visible focus rings, 4.5:1 text contrast, buttons ≥ 40 px tall, keyboard reachable.
- Responsive: ≥ 1200 px two columns; 768–1199 px the Voice Rx panel overlays from the right; < 768 px single column, panel full-screen.

## Copy tone

Short, plain, confident. Use "Review before adding", "Needs your confirmation", "Not heard. From your usual for Viral fever". No exclamation marks, no emoji in the UI.

## Task 2 done means

- The page no longer resembles a clinic EMR screen; it reads as a standalone product with intro band, consult card, docked Voice Rx panel and footer.
- Every item under "Must not change" was checked by actually running it: list each one and how it was verified.
- Light and dark mode both look correct; the layout works at 1440 px, 1024 px and 390 px widths (attach screenshots to the PR if possible).
- No changes to `api/` files.
