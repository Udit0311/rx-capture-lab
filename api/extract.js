import { geminiConfig, limits } from './config.js';
import GEM_PROMPT from './_prompt.js';

const MAX_BODY = limits.max_body_mb * 1024 ** 2;
const JSON_FIELDS = new Set(['model', 'audio', 'transcript', 'browser_transcript']);
const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);

function readBody(req) {
  // Vercel restores the raw data/end stream after preparing its request helpers.
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('error', reject);
    req.on('aborted', () => reject(new Error('Request aborted')));
    req.on('data', chunk => {
      size += chunk.length;
      if (size <= MAX_BODY) chunks.push(chunk);
      else resolve(null);
    });
    req.on('end', () => resolve(size <= MAX_BODY ? Buffer.concat(chunks) : null));
  });
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  const fail = (status, code, message) => res.status(status).json({ error: { code, message } });
  const tooLarge = () => fail(413, 'AUDIO_TOO_LARGE', 'The request exceeds the 4 MB limit.');
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return fail(405, 'METHOD_NOT_ALLOWED', 'Use POST to extract a draft.');
  }
  if (Number(req.headers['content-length']) > MAX_BODY) return tooLarge();

  let input;
  try {
    const raw = await readBody(req);
    if (!raw) return tooLarge();
    input = JSON.parse(raw.toString('utf8'));
  } catch {
    return fail(400, 'BAD_REQUEST', 'Send a valid JSON request.');
  }
  if (!isObject(input) || Object.keys(input).some(field => !JSON_FIELDS.has(field))) {
    return fail(400, 'BAD_REQUEST', 'Send only the supported extraction fields.');
  }

  const config = geminiConfig();
  const { model = config.model, audio, transcript = '', browser_transcript = '' } = input;
  if (typeof model !== 'string' || !config.models.includes(model)) {
    return fail(400, 'BAD_REQUEST', 'Choose a supported Gemini model.');
  }
  if (typeof transcript !== 'string' || typeof browser_transcript !== 'string') {
    return fail(400, 'BAD_REQUEST', 'Transcripts must be text.');
  }
  if (audio !== undefined && (!isObject(audio) || audio.mime_type !== 'audio/wav' ||
      typeof audio.data !== 'string' || !audio.data || audio.data.length % 4 !== 0 ||
      !/^[A-Za-z0-9+/]+={0,2}$/.test(audio.data))) {
    return fail(400, 'BAD_REQUEST', 'Send audio as base64 WAV data.');
  }
  if (!audio && !transcript.trim()) return fail(400, 'BAD_REQUEST', 'Provide audio or a transcript.');

  const byok = req.headers['x-gemini-key'];
  if (byok !== undefined && (typeof byok !== 'string' || !byok.trim())) {
    return fail(400, 'BAD_REQUEST', 'Provide a non-empty Gemini key or omit the key header.');
  }
  const key = byok?.trim() || process.env.GEMINI_API_KEY?.trim();
  if (!key) return fail(400, 'ENGINE_UNAVAILABLE', 'Gemini is unavailable. Add a key in Settings.');
  const key_source = byok ? 'byok' : 'server';

  const parts = [];
  if (audio) parts.push({ inlineData: { mimeType: audio.mime_type, data: audio.data } });
  const text = transcript.trim() ? 'Consultation transcript:\n' + transcript : 'The consultation audio is attached.';
  const preview = browser_transcript.trim() ? '\nA rough live browser transcript (may contain errors): ' + browser_transcript : '';
  parts.push({ text: text + preview });

  const start = Date.now();
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
  const signal = AbortSignal.timeout(55_000);
  let tokens_in = 0, tokens_out = 0;
  for (let repair_attempts = 0; repair_attempts <= 1; repair_attempts++) {
    const userParts = repair_attempts ? [...parts, { text: 'Return valid JSON only in the requested shape.' }] : parts;
    let response, output;
    try {
      response = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: GEM_PROMPT }] },
          contents: [{ role: 'user', parts: userParts }],
          generationConfig: { temperature: 0, responseMimeType: 'application/json' },
        }),
        signal,
      });
      output = await response.json().catch(() => null);
    } catch {
      return fail(502, 'LLM_FAILED', 'The Gemini request failed.');
    }
    if (response.status === 429 || output?.error?.status === 'RESOURCE_EXHAUSTED') {
      return fail(429, 'QUOTA_EXHAUSTED', 'The free Gemini quota is used up for now.');
    }
    if (!response.ok || output?.error) return fail(502, 'LLM_FAILED', 'The Gemini request failed.');
    tokens_in += output?.usageMetadata?.promptTokenCount ?? 0;
    tokens_out += output?.usageMetadata?.candidatesTokenCount ?? 0;

    let result;
    try {
      const candidate = output?.candidates?.[0]?.content?.parts?.map(part => part.text || '').join('') ?? '';
      result = JSON.parse(candidate.trim().replace(/^```(?:json)?\s*|\s*```$/gi, ''));
    } catch {
      continue;
    }
    if (isObject(result)) {
      return res.json({ result, meta: {
        model, key_source, latency_ms: Date.now() - start, tokens_in, tokens_out, repair_attempts,
      } });
    }
  }
  return fail(502, 'LLM_INVALID_JSON', 'Gemini returned an invalid JSON draft.');
}
