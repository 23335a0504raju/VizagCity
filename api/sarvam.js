/**
 * Proxy for Sarvam AI as a Vercel Function, also run by the Vite dev server (see vite.config.ts). It keeps the Sarvam
 * key off the browser and forwards only the three calls Vizag 3D makes:
 *
 *   POST /api/sarvam/tts        JSON { text, lang }          -> audio/mpeg   (Bulbul text-to-speech)
 *   POST /api/sarvam/translate  JSON { text, to }            -> { text }     (Sarvam Translate, from English)
 *   POST /api/sarvam/stt        raw audio body (webm/mp4/…)  -> { transcript, english, language }
 *                               ?keyterms=["Simhachalam",…]     (Saaras speech-to-text: as spoken, and in English)
 *
 * vercel.json rewrites /api/sarvam/<path> to /api/sarvam?path=<path>.
 *
 * Environment (server-side only, no VITE_ prefix):
 *   SARVAM_API_KEY      from https://dashboard.sarvam.ai (required)
 *   SARVAM_SPEAKER      optional Bulbul v3 voice, e.g. kavya, shubh (default: Sarvam's default voice)
 *   ALLOWED_ORIGIN      optional, e.g. https://vizag-city.vercel.app (default: same host only)
 *   SARVAM_DAILY_LIMIT_TTS / _TRANSLATE / _STT   optional caps per instance (default 400 / 400 / 300)
 *
 * The caps are counted per function instance, so they are approximate: a courtesy that stops a bug or a busy demo
 * from spending the whole credit, not a billing guarantee.
 */
const UPSTREAM = 'https://api.sarvam.ai';
const LANGS = new Set(['te-IN', 'hi-IN', 'en-IN', 'ta-IN', 'kn-IN', 'ml-IN', 'bn-IN', 'mr-IN', 'gu-IN', 'od-IN', 'pa-IN']);
const MAX_TTS_CHARS = 2500; // Bulbul's own limit per request
const MAX_TRANSLATE_CHARS = 2000; // sarvam-translate:v1's limit
const MAX_AUDIO_BYTES = 2_000_000; // ~30 s of browser opus is well under 1 MB; Saaras REST takes 30 s at most
const DEFAULT_LIMITS = { tts: 400, translate: 400, stt: 300 };
const used = { day: '', tts: 0, translate: 0, stt: 0 };

const json = (status, body) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });

function originAllowed(request) {
  const origin = request.headers.get('origin');
  if (!origin) return true;
  const allowed = (process.env.ALLOWED_ORIGIN || '').trim();
  if (allowed) return origin === allowed;
  return new URL(origin).host === new URL(request.url).host;
}

function spend(kind) {
  const day = new Date().toISOString().slice(0, 10);
  if (used.day !== day) Object.assign(used, { day, tts: 0, translate: 0, stt: 0 });
  const limit = Number(process.env[`SARVAM_DAILY_LIMIT_${kind.toUpperCase()}`]) || DEFAULT_LIMITS[kind];
  if (used[kind] >= limit) return false;
  used[kind] += 1;
  return true;
}

/** Sarvam's error body is { error: { code, message } }; pass its message on, never the key. */
async function upstreamError(res, what) {
  let message = `${what} failed (${res.status}).`;
  try {
    const body = await res.json();
    if (body?.error?.message) message = `${what}: ${body.error.message}`;
  } catch {
    /* not JSON */
  }
  return json(res.status === 429 ? 429 : 502, { error: message });
}

async function readJson(request) {
  try {
    return await request.json();
  } catch {
    return null;
  }
}

async function tts(request, key) {
  const body = await readJson(request);
  const text = typeof body?.text === 'string' ? body.text.trim() : '';
  const lang = body?.lang;
  if (!text || text.length > MAX_TTS_CHARS) return json(400, { error: `Text must be 1-${MAX_TTS_CHARS} characters.` });
  if (!LANGS.has(lang)) return json(400, { error: 'Unsupported language.' });
  if (!spend('tts')) return json(429, { error: 'Daily narration cap of this server reached.' });

  const speaker = (process.env.SARVAM_SPEAKER || '').trim();
  const res = await fetch(`${UPSTREAM}/text-to-speech`, {
    method: 'POST',
    headers: { 'api-subscription-key': key, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      text,
      language_code: lang,
      model: 'bulbul:v3',
      ...(speaker ? { speaker } : {}),
      pace: 0.95,
      speech_sample_rate: 24000,
      output_audio_codec: 'mp3',
    }),
  });
  if (!res.ok) return upstreamError(res, 'Text-to-speech');
  const data = await res.json();
  const audio = data?.audios?.[0];
  if (!audio) return json(502, { error: 'Text-to-speech returned no audio.' });
  return new Response(Buffer.from(audio, 'base64'), { headers: { 'Content-Type': 'audio/mpeg', 'Cache-Control': 'no-store' } });
}

async function translate(request, key) {
  const body = await readJson(request);
  const text = typeof body?.text === 'string' ? body.text.trim() : '';
  const to = body?.to;
  if (!text || text.length > MAX_TRANSLATE_CHARS) return json(400, { error: `Text must be 1-${MAX_TRANSLATE_CHARS} characters.` });
  if (!LANGS.has(to) || to === 'en-IN') return json(400, { error: 'Unsupported target language.' });
  if (!spend('translate')) return json(429, { error: 'Daily translation cap of this server reached.' });

  const res = await fetch(`${UPSTREAM}/translate`, {
    method: 'POST',
    headers: { 'api-subscription-key': key, 'Content-Type': 'application/json' },
    body: JSON.stringify({ input: text, source_language_code: 'en-IN', target_language_code: to, model: 'sarvam-translate:v1' }),
  });
  if (!res.ok) return upstreamError(res, 'Translation');
  const data = await res.json();
  return json(200, { text: data?.translated_text ?? '' });
}

/** Keyterms bias Saaras towards local names ("Simhachalam", "Rushikonda"); at most 50, 64 characters each. */
function parseKeyterms(raw) {
  if (!raw) return [];
  try {
    const list = JSON.parse(raw);
    if (!Array.isArray(list)) return [];
    return list.filter((t) => typeof t === 'string' && t.trim() && t.length <= 64).slice(0, 50);
  } catch {
    return [];
  }
}

async function saaras(key, audio, type, mode, keyterms) {
  const call = async (withTerms) => {
    const form = new FormData();
    const ext = type.includes('mp4') ? 'm4a' : type.includes('ogg') ? 'ogg' : type.includes('wav') ? 'wav' : 'webm';
    form.append('file', new Blob([audio], { type }), `speech.${ext}`);
    form.append('model', 'saaras:v4');
    form.append('mode', mode);
    form.append('language_code', 'unknown');
    if (withTerms && keyterms.length) form.append('keyterms', JSON.stringify(keyterms));
    return fetch(`${UPSTREAM}/speech-to-text`, { method: 'POST', headers: { 'api-subscription-key': key }, body: form });
  };
  let res = await call(true);
  // If a mode does not take keyterms, ask again without them rather than fail the search.
  if (res.status === 400 && keyterms.length) res = await call(false);
  return res;
}

async function stt(request, key, url) {
  const type = (request.headers.get('content-type') || '').split(';')[0].trim();
  if (!type.startsWith('audio/') && type !== 'video/webm') return json(415, { error: 'Send the recording as an audio/* body.' });
  const audio = await request.arrayBuffer();
  if (!audio.byteLength) return json(400, { error: 'Empty recording.' });
  if (audio.byteLength > MAX_AUDIO_BYTES) return json(413, { error: 'Recording too long.' });
  if (!spend('stt')) return json(429, { error: 'Daily voice search cap of this server reached.' });

  const keyterms = parseKeyterms(url.searchParams.get('keyterms'));
  // Two passes at once: the words as spoken (shown back to the user) and an English version (what the map searches).
  const [spoken, english] = await Promise.all([
    saaras(key, audio, type, 'transcribe', keyterms),
    saaras(key, audio, type, 'translate', keyterms),
  ]);
  if (!english.ok) return upstreamError(english, 'Speech-to-text');
  const en = await english.json();
  const native = spoken.ok ? await spoken.json() : null;
  return json(200, {
    transcript: native?.transcript ?? en?.transcript ?? '',
    english: en?.transcript ?? '',
    language: native?.language_code ?? en?.language_code ?? null,
  });
}

async function handle(request) {
  const key = (process.env.SARVAM_API_KEY || '').trim();
  if (!key) return json(503, { error: 'Voice features are not configured on this server (SARVAM_API_KEY is missing).' });
  if (!originAllowed(request)) return json(403, { error: 'Origin not allowed.' });
  if (request.method !== 'POST') return json(405, { error: 'POST only.' });

  const url = new URL(request.url);
  // Vercel passes the sub-path as ?path= (see vercel.json); the Vite dev server passes the real path.
  const path = (url.searchParams.get('path') || url.pathname.replace(/^\/api\/sarvam\/?/, '')).replace(/^\/+|\/+$/g, '');
  try {
    if (path === 'tts') return await tts(request, key);
    if (path === 'translate') return await translate(request, key);
    if (path === 'stt') return await stt(request, key, url);
    return json(404, { error: 'Not an allowed Sarvam call.' });
  } catch (e) {
    return json(502, { error: `Sarvam unreachable: ${e instanceof Error ? e.message : String(e)}` });
  }
}

export const POST = handle;
