// Save as: api/judge-accent.ts
// Install: npm install @google/genai
// In Vercel -> Project Settings -> Environment Variables, add GEMINI_API_KEY.

import type { VercelRequest, VercelResponse } from "@vercel/node";
import { GoogleGenAI } from "@google/genai";

const MAX_CLIP_SECONDS = 10;
const MAX_AUDIO_BYTES = 1572864;
const MAX_PER_USER_PER_DAY = 5;
const MAX_GLOBAL_PER_DAY = 100;

const DEFAULT_ACCENTS = [
  {
    "id": "british",
    "country": "United Kingdom",
    "code": "GB",
    "label": "Posh British (RP)",
    "hint": "Non-rhotic vowels, clipped T sounds, exaggerated tea-and-royalty cadence."
  },
  {
    "id": "french",
    "country": "France",
    "code": "FR",
    "label": "Exaggerated French",
    "hint": "Uvular R sounds, nasal vowels, dropped initial H, rising phrase endings."
  },
  {
    "id": "spanish",
    "country": "Spain",
    "code": "ES",
    "label": "Theatrical Spanish",
    "hint": "Rolled or tapped R, crisp five pure vowels, syllable-timed rhythm."
  },
  {
    "id": "indian",
    "country": "India",
    "code": "IN",
    "label": "Exaggerated Indian",
    "hint": "Heavy curled-back retroflex T/D, V/W labiodental merge, big lilting sing-song pitch swings, crisp S vs SH."
  },
  {
    "id": "chinese",
    "country": "China",
    "code": "CN",
    "label": "Exaggerated Chinese",
    "hint": "Syllable-timed clipped cadence, softened final consonants, strong pitch shifts."
  },
  {
    "id": "american",
    "country": "United States",
    "code": "US",
    "label": "Exaggerated American",
    "hint": "Hard rhotic R, flapped T/D, wide stretched vowels, drawled cadence."
  },
  {
    "id": "filipino",
    "country": "Philippines",
    "code": "PH",
    "label": "Filipino (Tagalog-style)",
    "hint": "F to P and V to B shifts, TH to D/T, unaspirated stops, bouncy syllable timing."
  },
  {
    "id": "australian",
    "country": "Australia",
    "code": "AU",
    "label": "Broad Australian",
    "hint": "Rising terminal intonation, elongated vowel shifts, bright nasal twang."
  },
  {
    "id": "irish",
    "country": "Ireland",
    "code": "IE",
    "label": "Exaggerated Irish",
    "hint": "Lilting melodic cadence, dental TH to T/D, rounded R, clear L."
  },
  {
    "id": "italian",
    "country": "Italy",
    "code": "IT",
    "label": "Theatrical Italian",
    "hint": "Added trailing vowels, big pitch swings, rolled R, doubled consonants."
  },
  {
    "id": "german",
    "country": "Germany",
    "code": "DE",
    "label": "Exaggerated German",
    "hint": "W to V, TH to Z/S, crisp final devoicing, guttural R, firm glottal onsets."
  },
  {
    "id": "russian",
    "country": "Russia",
    "code": "RU",
    "label": "Exaggerated Russian",
    "hint": "Palatalized consonants, dark L, TH to Z/S, strong heavy stress-timing."
  },
  {
    "id": "japanese",
    "country": "Japan",
    "code": "JP",
    "label": "Exaggerated Japanese",
    "hint": "L/R flap blend, added vowel beats (CV rhythm), crisp pitch accent."
  },
  {
    "id": "korean",
    "country": "South Korea",
    "code": "KR",
    "label": "Exaggerated Korean",
    "hint": "Even syllable beats, F to P, V to B, Z to J shifts, tense crisp stops."
  },
  {
    "id": "nigerian",
    "country": "Nigeria",
    "code": "NG",
    "label": "Nigerian English",
    "hint": "Pure monophthong vowels, TH to T/D, punchy syllable-timed stepped tones."
  },
  {
    "id": "south_african",
    "country": "South Africa",
    "code": "ZA",
    "label": "South African",
    "hint": "Raised short front vowels, flat clipped T, distinctive rounded diphthongs."
  },
  {
    "id": "jamaican",
    "country": "Jamaica",
    "code": "JM",
    "label": "Jamaican Patois-style",
    "hint": "Melodic sing-song cadence, dropped H, TH to T/D, rhythmic patois vowels."
  },
  {
    "id": "brazilian",
    "country": "Brazil",
    "code": "BR",
    "label": "Brazilian Portuguese-style",
    "hint": "Initial R pronounced like H, palatalized T/D before I, trailing '-ee' sound."
  },
  {
    "id": "greek",
    "country": "Greece",
    "code": "GR",
    "label": "Exaggerated Greek",
    "hint": "Strong tapped or rolled R, pure five vowels, crisp hard K/G, sharp S."
  },
  {
    "id": "swedish",
    "country": "Sweden",
    "code": "SE",
    "label": "Exaggerated Swedish",
    "hint": "Bouncy sing-song two-tone pitch contour, bright front vowels, sharp S."
  },
  {
    "id": "polish",
    "country": "Poland",
    "code": "PL",
    "label": "Exaggerated Polish",
    "hint": "Heavy sibilants (SH/CH/Z), W to V, penultimate stress, hardened endings."
  },
  {
    "id": "nepalese",
    "country": "Nepal",
    "code": "NP",
    "label": "Nepalese (Nepali-style)",
    "hint": "Softer dental T/D (not curled retroflex), F to ph/p and V to bh/b, flatter steadier even pitch, light tapped R."
  },
  {
    "id": "romanian",
    "country": "Romania",
    "code": "RO",
    "label": "Exaggerated Romanian",
    "hint": "Crisp Romance vowels with central schwa, strong rolled R, TH to T/D, brisk even rhythm without Slavic dark L."
  }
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
  const accents = Array.isArray(customAccents) && customAccents.length >= 6 && customAccents.length <= 30 ? customAccents : DEFAULT_ACCENTS;
  const ids = accents.map((a: { id: string }) => a.id);

  try {
    const interaction = await ai.interactions.create({
      model: "gemini-3.5-flash-lite",
      input: [
        { type: "audio", mime_type: mimeType, data: cleanBase64 },
        {
          type: "text",
          text: "Classify into one of:\n" +
            accents.map((a: { id: string; country: string; label: string; hint?: string }, i: number) =>
              `${i + 1}. ${a.id} (${a.country} - ${a.label})${a.hint ? ": " + a.hint : ""}`
            ).join("\n"),
        },
      ],
      system_instruction:
        "Accent judge for a voice-impression game. Pick 1 accentId by pronunciation, consonants, and cadence (ignore literal words). Distinguish closely related pairs carefully: Nepali has softer dental T/D, F->ph/p and V->bh/b, flatter steady pitch; Indian has heavy curled-back retroflex T/D, V/W merge, and big lilting pitch swings. Romanian has rolled R and crisp Romance vowels with central schwa (not Russian dark L or Italian trailing vowels). Return top 6 closest scores summing to ~100. Keep note under 8 words.",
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