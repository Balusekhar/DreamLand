import { decode as decodeBase64ToArrayBuffer } from "base64-arraybuffer";
import * as FileSystem from "expo-file-system/legacy";
import { supabase } from "./supabase";
import {
  GOOGLE_TTS_VERSION,
  TTS_MODEL,
  TTS_VERSION,
  TTS_VOICE,
  buildNarrationCacheKey,
  chunkPathsToPublicUrls,
  getStoryNarrationEntry,
  hashStoryBody,
  isNarrationEntryUsable,
  saveStoryNarrationEntry,
} from "./narrationCache";

const GEMINI_API_KEY = process.env.EXPO_PUBLIC_GEMINI_API_KEY;
const GOOGLE_TTS_API_KEY = process.env.EXPO_PUBLIC_GOOGLE_TTS_API_KEY;
const GEMINI_API_URL = `https://generativelanguage.googleapis.com/v1beta/models/${TTS_MODEL}:generateContent`;
const GOOGLE_TTS_URL = "https://texttospeech.googleapis.com/v1/text:synthesize";
const BUCKET = "story-audio";
const FIRST_CHUNK_CHARS = 500;
const MAX_CHARS = 1000;
const MAX_429_RETRIES = 2;
const MAX_429_WAIT_SEC = 60;

/** When Google TTS is configured, skip Gemini retries on 429 and fall back immediately (avoids 60s wait on exhausted quota). */
const SKIP_429_RETRY_WHEN_GOOGLE_AVAILABLE = true;

/** Slower = calmer bedtime narration. Range 0.25–4.0; 1.0 = normal. */
const GOOGLE_TTS_SPEAKING_RATE = 0.82;

/**
 * Google Cloud TTS voices (Neural2). Change "name" to switch voice per language.
 * English options: en-US-Neural2-A/C/F/G (female), en-US-Neural2-D/I/J (male).
 * List: https://cloud.google.com/text-to-speech/docs/voices
 */
const GOOGLE_VOICE_BY_LANG: Record<string, { languageCode: string; name: string }> = {
  en: { languageCode: "en-US", name: "en-US-Neural2-I" }, // female; try D/I/J for male
  es: { languageCode: "es-ES", name: "es-ES-Neural2-A" },
  fr: { languageCode: "fr-FR", name: "fr-FR-Neural2-A" },
  de: { languageCode: "de-DE", name: "de-DE-Neural2-F" },
  hi: { languageCode: "hi-IN", name: "hi-IN-Neural2-A" },
  ja: { languageCode: "ja-JP", name: "ja-JP-Neural2-B" },
  zh: { languageCode: "cmn-Hans-CN", name: "cmn-CN-Neural2-A" },
  ar: { languageCode: "ar-XA", name: "ar-XA-Neural2-A" },
  pt: { languageCode: "pt-BR", name: "pt-BR-Neural2-A" },
  ko: { languageCode: "ko-KR", name: "ko-KR-Neural2-A" },
};

function splitText(text: string): string[] {
  if (text.length <= FIRST_CHUNK_CHARS) return [text];

  const chunks: string[] = [];
  let rest = text;
  let isFirst = true;

  while (rest.length > 0) {
    const limit = isFirst ? FIRST_CHUNK_CHARS : MAX_CHARS;
    isFirst = false;

    if (rest.length <= limit) {
      chunks.push(rest);
      break;
    }

    let i = rest.lastIndexOf(". ", limit);
    if (i < 0) i = rest.lastIndexOf("! ", limit);
    if (i < 0) i = rest.lastIndexOf("? ", limit);
    if (i < 0) i = rest.lastIndexOf("\n", limit);
    if (i < 0) i = rest.lastIndexOf(" ", limit);
    if (i < 0) i = limit;

    chunks.push(rest.slice(0, i + 1).trim());
    rest = rest.slice(i + 1).trim();
  }

  return chunks.filter(Boolean);
}

function getCacheUri(cacheKey: string, chunkIndex: number, ext: "wav" | "mp3" = "wav"): string {
  return `${FileSystem.cacheDirectory}tts_${cacheKey}_${chunkIndex}.${ext}`;
}

async function isCached(uri: string): Promise<boolean> {
  try {
    const info = await FileSystem.getInfoAsync(uri);
    return info.exists;
  } catch {
    return false;
  }
}

type GeminiAudioPart = {
  data: string;
  mimeType?: string;
};

type PreparedNarration = {
  uris: string[];
  chunkChars: number[];
  totalChars: number;
  totalChunks: number;
  fromCache: boolean;
};

function parse429RetryDelay(errMessage: string): number | null {
  try {
    const parsed = JSON.parse(errMessage) as {
      error?: { details?: Array<{ retryDelay?: string } & Record<string, unknown>> };
    };
    const details = parsed?.error?.details ?? [];
    for (const d of details) {
      if (d && typeof (d as { retryDelay?: string }).retryDelay === "string") {
        const s = (d as { retryDelay: string }).retryDelay;
        const sec = parseFloat(s.replace(/s$/, ""));
        if (Number.isFinite(sec)) return Math.min(Math.ceil(sec), MAX_429_WAIT_SEC);
      }
    }
    const match = errMessage.match(/retry in (\d+(?:\.\d+)?)\s*s/i);
    if (match) return Math.min(Math.ceil(parseFloat(match[1])), MAX_429_WAIT_SEC);
  } catch {
    // ignore
  }
  return null;
}

function sleepMs(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function synthesizeChunkWithGemini(text: string): Promise<GeminiAudioPart> {
  if (!GEMINI_API_KEY) {
    throw new Error("EXPO_PUBLIC_GEMINI_API_KEY is not set. Check your .env.local file.");
  }

  let lastErr: Error | null = null;
  for (let attempt = 0; attempt <= MAX_429_RETRIES; attempt++) {
    const res = await fetch(`${GEMINI_API_URL}?key=${GEMINI_API_KEY}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        contents: [{ parts: [{ text }] }],
        generationConfig: {
          responseModalities: ["AUDIO"],
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: {
                voiceName: TTS_VOICE,
              },
            },
          },
        },
      }),
    });

    const errText = await res.text();

    if (res.ok) {
      const json = JSON.parse(errText);
      const parts = json?.candidates?.[0]?.content?.parts ?? [];
      const inlinePart = parts.find((part: { inlineData?: { data?: string; mimeType?: string } }) => part?.inlineData?.data)?.inlineData;
      if (!inlinePart?.data) {
        throw new Error("Gemini TTS returned no audio data");
      }
      return {
        data: inlinePart.data,
        mimeType: inlinePart.mimeType ?? "audio/wav",
      };
    }

    lastErr = new Error(`Gemini TTS failed (${res.status}): ${errText}`);

    if (res.status === 429) {
      if (SKIP_429_RETRY_WHEN_GOOGLE_AVAILABLE && GOOGLE_TTS_API_KEY) {
        console.log("[tts] Gemini quota exceeded. Falling back to Google Cloud TTS (no retry).");
        throw lastErr;
      }
      if (attempt < MAX_429_RETRIES) {
        const waitSec = parse429RetryDelay(errText) ?? 60;
        console.log(`[tts] Gemini quota exceeded. Retrying in ${waitSec}s (attempt ${attempt + 1}/${MAX_429_RETRIES})...`);
        await sleepMs(waitSec * 1000);
        continue;
      }
    }

    throw lastErr;
  }

  throw lastErr ?? new Error("Gemini TTS failed");
}

type GoogleAudioPart = { data: string; mimeType: "audio/mp3" };

async function synthesizeChunkWithGoogleTTS(text: string, langCode: string): Promise<GoogleAudioPart> {
  if (!GOOGLE_TTS_API_KEY) {
    throw new Error("EXPO_PUBLIC_GOOGLE_TTS_API_KEY is not set. Use it as fallback when Gemini quota is exceeded.");
  }

  const voice = GOOGLE_VOICE_BY_LANG[langCode] ?? GOOGLE_VOICE_BY_LANG.en;

  const res = await fetch(`${GOOGLE_TTS_URL}?key=${GOOGLE_TTS_API_KEY}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      input: { text },
      voice: { languageCode: voice.languageCode, name: voice.name },
      audioConfig: {
        audioEncoding: "MP3",
        speakingRate: GOOGLE_TTS_SPEAKING_RATE,
      },
    }),
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Google TTS failed (${res.status}): ${errText}`);
  }

  const json = (await res.json()) as { audioContent?: string };
  if (!json.audioContent) {
    throw new Error("Google TTS returned no audio data");
  }

  return { data: json.audioContent, mimeType: "audio/mp3" };
}

async function uploadAndSaveNarration(
  storyId: number,
  langCode: string,
  bodyHash: string,
  cacheKey: string,
  storagePrefix: string,
  localUris: string[],
  chunkChars: number[],
  totalChars: number,
  voice: string,
  model: string,
  version: string,
  ext: "wav" | "mp3",
): Promise<PreparedNarration> {
  console.log(`[tts] Uploading ${localUris.length} chunks to bucket...`);
  const contentType = ext === "wav" ? "audio/wav" : "audio/mpeg";
  const chunkPaths: string[] = [];

  for (let i = 0; i < localUris.length; i++) {
    const base64 = await FileSystem.readAsStringAsync(localUris[i], {
      encoding: FileSystem.EncodingType.Base64,
    });
    const arrayBuffer = decodeBase64ToArrayBuffer(base64);
    const chunkPath = `${storagePrefix}/chunk_${i}.${ext}`;
    const { error } = await supabase.storage.from(BUCKET).upload(chunkPath, arrayBuffer, {
      contentType,
      upsert: true,
    });
    if (error) {
      const hint = error.message?.includes("row-level security")
        ? " Run supabase_storage_story_audio_policies.sql in Supabase SQL Editor (see project root)."
        : "";
      throw new Error(`Failed uploading narration chunk ${i + 1}: ${error.message}${hint}`);
    }
    chunkPaths.push(chunkPath);
  }

  const updatedAt = new Date().toISOString();
  const manifest = {
    totalChunks: chunkPaths.length,
    chunkChars,
    totalChars,
    status: "complete",
    cacheKey,
    bodyHash,
    langCode,
    storyId,
    voice,
    model,
    version,
    updatedAt,
  };

  const { error: manifestError } = await supabase.storage
    .from(BUCKET)
    .upload(`${storagePrefix}/manifest.json`, JSON.stringify(manifest), {
      contentType: "application/json",
      upsert: true,
    });
  if (manifestError) {
    const hint = manifestError.message?.includes("row-level security")
      ? " Run supabase_storage_story_audio_policies.sql in Supabase SQL Editor (see project root)."
      : "";
    throw new Error(`Failed uploading narration manifest: ${manifestError.message}${hint}`);
  }

  try {
    await saveStoryNarrationEntry(storyId, langCode, {
    bodyHash,
    cacheKey,
    storagePrefix,
    chunkPaths,
    chunkChars,
    totalChars,
    voice,
    model,
    version,
    updatedAt,
  });
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    const hint = msg.includes("row-level security") || msg.includes("policy")
      ? " Allow UPDATE on stories table in Supabase (Table Editor → stories → RLS policies)."
      : "";
    throw new Error(`Failed to save narration cache: ${msg}${hint}`);
  }

  console.log("[tts] Narration ready. Starting playback.");
  return {
    uris: chunkPathsToPublicUrls(chunkPaths),
    chunkChars,
    totalChars,
    totalChunks: chunkPaths.length,
    fromCache: false,
  };
}

export async function prepareStoryNarration(
  text: string,
  langCode: string,
  storyId: number,
  shouldContinue?: () => boolean,
  transformChunk?: (chunk: string) => Promise<string>,
): Promise<PreparedNarration> {
  const chunks = splitText(text);
  const totalChars = chunks.reduce((a, c) => a + c.length, 0);
  const bodyHash = hashStoryBody(text);

  // 1) DB-tracked bucket cache lookup
  const cachedEntry = await getStoryNarrationEntry(storyId, langCode);
  if (cachedEntry && (await isNarrationEntryUsable(cachedEntry, bodyHash))) {
    return {
      uris: chunkPathsToPublicUrls(cachedEntry.chunkPaths),
      chunkChars: cachedEntry.chunkChars,
      totalChars: cachedEntry.totalChars,
      totalChunks: cachedEntry.chunkPaths.length,
      fromCache: true,
    };
  }

  // 2) Translate all chunks up front (for non-English)
  const textsToSpeak: string[] = [];
  for (let i = 0; i < chunks.length; i++) {
    if (shouldContinue && !shouldContinue()) {
      return { uris: [], chunkChars: [], totalChars, totalChunks: 0, fromCache: false };
    }
    const chunkText = transformChunk ? await transformChunk(chunks[i]) : chunks[i];
    textsToSpeak.push(chunkText);
  }
  const translatedChunkChars = textsToSpeak.map((t) => t.length);
  const translatedTotalChars = translatedChunkChars.reduce((a, c) => a + c, 0);

  const cacheKeyGemini = buildNarrationCacheKey(storyId, langCode, bodyHash, TTS_VERSION);
  const cacheKeyGoogle = buildNarrationCacheKey(storyId, langCode, bodyHash, GOOGLE_TTS_VERSION);

  // 3) Try Gemini first (with 429 retries)
  const localUris: string[] = [];
  let usedGemini = true;
  try {
    for (let i = 0; i < textsToSpeak.length; i++) {
      if (shouldContinue && !shouldContinue()) {
        return { uris: [], chunkChars: [], totalChars, totalChunks: 0, fromCache: false };
      }
      const cacheUri = getCacheUri(cacheKeyGemini, i, "wav");
      if (await isCached(cacheUri)) {
        localUris.push(cacheUri);
        continue;
      }
      const { data: audioData } = await synthesizeChunkWithGemini(textsToSpeak[i]);
      await FileSystem.writeAsStringAsync(cacheUri, audioData, { encoding: "base64" });
      localUris.push(cacheUri);
    }
  } catch (geminiErr: unknown) {
    const msg = geminiErr instanceof Error ? geminiErr.message : String(geminiErr);
    const is429 = msg.includes("429") || msg.includes("RESOURCE_EXHAUSTED") || msg.includes("quota");
    if (is429 && GOOGLE_TTS_API_KEY) {
      usedGemini = false;
      console.log("[tts] Gemini quota exceeded. Falling back to Google Cloud TTS.");
    } else {
      throw geminiErr;
    }
  }

  if (usedGemini && localUris.length === textsToSpeak.length) {
    return uploadAndSaveNarration(
      storyId,
      langCode,
      bodyHash,
      cacheKeyGemini,
      `${storyId}/${langCode}/${cacheKeyGemini}`,
      localUris,
      translatedChunkChars,
      translatedTotalChars,
      TTS_VOICE,
      TTS_MODEL,
      TTS_VERSION,
      "wav",
    );
  }

  // 4) Fallback: generate with Google Cloud TTS (.mp3)
  console.log(`[tts] Generating ${textsToSpeak.length} chunks with Google Cloud TTS (${langCode})...`);
  const localUrisGoogle: string[] = [];
  for (let i = 0; i < textsToSpeak.length; i++) {
    if (shouldContinue && !shouldContinue()) {
      return { uris: [], chunkChars: [], totalChars, totalChunks: 0, fromCache: false };
    }
    const cacheUri = getCacheUri(cacheKeyGoogle, i, "mp3");
    if (await isCached(cacheUri)) {
      localUrisGoogle.push(cacheUri);
      continue;
    }
    try {
      const { data: audioData } = await synthesizeChunkWithGoogleTTS(textsToSpeak[i], langCode);
      await FileSystem.writeAsStringAsync(cacheUri, audioData, { encoding: "base64" });
      localUrisGoogle.push(cacheUri);
    } catch (e) {
      console.error(`[tts] Google TTS failed for chunk ${i + 1}/${textsToSpeak.length}:`, e);
      throw e;
    }
  }
  console.log("[tts] Google TTS done. Uploading to bucket...");

  const storagePrefix = `${storyId}/${langCode}/${cacheKeyGoogle}`;
  const voice = GOOGLE_VOICE_BY_LANG[langCode] ?? GOOGLE_VOICE_BY_LANG.en;
  return uploadAndSaveNarration(
    storyId,
    langCode,
    bodyHash,
    cacheKeyGoogle,
    storagePrefix,
    localUrisGoogle,
    translatedChunkChars,
    translatedTotalChars,
    voice.name,
    "Google Cloud TTS",
    GOOGLE_TTS_VERSION,
    "mp3",
  );
}

export async function cleanupTTSFiles(uris: string[]) {
  await Promise.all(
    uris.map((u) =>
      FileSystem.deleteAsync(u, { idempotent: true }).catch(() => {})
    )
  );
}
