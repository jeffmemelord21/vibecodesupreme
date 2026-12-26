import type { VercelRequest, VercelResponse } from "@vercel/node";
import { GoogleGenAI } from "@google/genai";

const MAX_CLIP_SECONDS = Number(process.env.MAX_CLIP_SECONDS || 10);
const MAX_AUDIO_BYTES = Number(process.env.MAX_AUDIO_BYTES || 1572864);
const MAX_PER_USER_PER_DAY = Number(process.env.MAX_ATTEMPTS_PER_USER_PER_DAY || 6);
const MAX_GLOBAL_PER_DAY = Number(process.env.MAX_DAILY_GLOBAL_ATTEMPTS || 100);

const DEFAULT_ACCENTS = [
  {
    id: "british",
    country: "United Kingdom",
    code: "GB",
    label: "Posh British (RP)",
    hint: "Non-rhotic vowels, clipped T sounds, exaggerated tea-and-royalty cadence.",
  },
  {
    id: "french",
    country: "France",
    code: "FR",
    label: "Exaggerated French",
    hint: "Uvular R sounds, nasal vowels, dropped initial H, rising phrase endings.",
  },
  {
    id: "spanish",
    country: "Spain",
    code: "ES",
    label: "Theatrical Spanish",
    hint: "Rolled or tapped R, crisp five pure vowels, syllable-timed rhythm.",
  },
  {
    id: "indian",
    country: "India",
    code: "IN",
    label: "Exaggerated Indian",
    hint: "Retroflex T/D consonants, V/W blend, lilting melodic stress and cadence.",
  },
  {
    id: "chinese",
    country: "China",
    code: "CN",
    label: "Exaggerated Chinese",
    hint: "Syllable-timed clipped cadence, softened final consonants, strong pitch shifts.",
  },
  {
    id: "american",
    country: "United States",
    code: "US",
    label: "Exaggerated American",
    hint: "Hard rhotic R, flapped T/D, wide stretched vowels, drawled cadence.",
  },
];

const MIME_MAP: Record<string, string> = {
  "audio/webm": "audio/webm",
  "audio/mp4": "audio/mp4",
  "audio/m4a": "audio/mp4",
  "audio/x-m4a": "audio/mp4",
  "audio/mpeg": "audio/mpeg",
  "audio/wav": "audio/wav",
  "audio/ogg": "audio/ogg",
};

// Note: for multi-instance production persistence, back counters with Vercel KV or Upstash Redis.
let dayKey = new Date().toISOString().slice(0, 10);
let globalCount = 0;
const userCounts = new Map<string, number>();

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method not allowed" });
  }

  const today = new Date().toISOString().slice(0, 10);
  if (dayKey !== today) {
    dayKey = today;
    globalCount = 0;
    userCounts.clear();
  }

  const { audioBase64, mimeType: rawMime, durationSeconds, accents: customAccents } = req.body || {};
  const mimeType = MIME_MAP[String(rawMime || "").split(";")[0].trim().toLowerCase()];
  if (!mimeType) {
    return res.status(400).json({ error: "Unsupported audio format." });
  }

  const duration = Number(durationSeconds);
  if (Number.isFinite(duration) && duration > MAX_CLIP_SECONDS + 0.75) {
    return res.status(413).json({ error: `Keep clips under ${MAX_CLIP_SECONDS}s.` });
  }

  const cleanBase64 = String(audioBase64 || "").replace(/^data:[^;]+;base64,/, "").trim();
  const approxBytes = Math.floor((cleanBase64.length * 3) / 4);
  if (!cleanBase64 || approxBytes > MAX_AUDIO_BYTES) {
    return res.status(413).json({ error: "Audio clip is empty or exceeds size limit." });
  }

  const ip = String(req.headers["x-forwarded-for"] || "unknown").split(",")[0].trim();
  const userUsed = userCounts.get(ip) || 0;
  if (userUsed >= MAX_PER_USER_PER_DAY || globalCount >= MAX_GLOBAL_PER_DAY) {
    return res.status(429).json({ error: "Daily limit reached." });
  }

  const apiKey = (process.env.GEMINI_API_KEY || "").trim();
  if (!apiKey) {
    return res.status(503).json({ error: "GEMINI_API_KEY is not set in Vercel Environment Variables." });
  }

  const ai = new GoogleGenAI({ apiKey });
  const accents = Array.isArray(customAccents) && customAccents.length === 6 ? customAccents : DEFAULT_ACCENTS;
  const ids = accents.map((a: { id: string }) => a.id);

  try {
    const interaction = await ai.interactions.create({
      model: "gemini-3.5-flash-lite",
      input: [
        { type: "audio", mime_type: mimeType, data: cleanBase64 },
        {
          type: "text",
          text:
            "Classify into one of:\n" +
            accents
              .map(
                (a: { id: string; country: string; label: string; hint?: string }, i: number) =>
                  `${i + 1}. ${a.id} (${a.country} - ${a.label})${a.hint ? ": " + a.hint : ""}`,
              )
              .join("\n"),
        },
      ],
      system_instruction:
        "Accent judge for a voice-impression game. Pick 1 accentId by pronunciation/cadence (ignore literal words). Keep note under 8 words.",
      generation_config: { thinking_level: "minimal" },
      response_format: {
        type: "text",
        mime_type: "application/json",
        schema: {
          type: "object",
          properties: {
            accentId: { type: "string", enum: ids },
            confidence: { type: "integer" },
            note: { type: "string" },
            scores: {
              type: "array",
              items: {
                type: "object",
                properties: { id: { type: "string", enum: ids }, score: { type: "integer" } },
                required: ["id", "score"],
              },
            },
          },
          required: ["accentId", "confidence", "note", "scores"],
        },
      },
      store: false,
    });

    userCounts.set(ip, userUsed + 1);
    globalCount += 1;

    const result = JSON.parse(interaction.output_text || "{}");
    const winner = accents.find((a: { id: string }) => a.id === result.accentId) || accents[0];
    return res.status(200).json({ ...result, country: winner.country, label: winner.label, code: winner.code });
  } catch (err) {
    console.error("Judge error:", err);
    return res.status(502).json({ error: "Could not judge that clip right now. Please try again." });
  }
}
