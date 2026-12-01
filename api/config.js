export const limits = { max_audio_sec: 100, max_body_mb: 4 };

export function geminiConfig() {
  const model = process.env.GEMINI_MODEL?.trim() || 'gemini-3.8-flash';
  const allowed = process.env.GEMINI_MODELS?.split(',').map(value => value.trim()).filter(Boolean);
  const available = Boolean(process.env.GEMINI_API_KEY?.trim());
  return {
    available,
    key_source: available ? 'server' : null,
    model,
    models: allowed?.length ? [...new Set(allowed)] : [model],
  };
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return res.status(405).json({ error: { code: 'METHOD_NOT_ALLOWED', message: 'Use GET to read the configuration.' } });
  }
  return res.json({ gemini: geminiConfig(), limits });
}
