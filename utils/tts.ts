import * as FileSystem from "expo-file-system/legacy";

const API_KEY =
  process.env.EXPO_PUBLIC_GEMINI_API_KEY ??
  process.env.EXPO_PUBLIC_GOOGLE_TTS_API_KEY;
const MODEL = "gemini-2.5-flash-preview-tts";
const ENDPOINT = `https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent`;
const FIRST_CHUNK_CHARS = 500;
const MAX_CHARS = 3800;

const VOICE_NAME = "Zephyr";

const NARRATION_PROMPT =
  "You are a gentle bedtime storyteller narrating to a young child who is " +
  "drifting off to sleep. Read the following story in a warm, soft, and " +
  "soothing voice. Speak slowly and tenderly, with a calm, nurturing tone. " +
  "Use natural pauses between sentences to let the imagery settle in the " +
  "listener's imagination. Your voice should feel like a cozy blanket — " +
  "safe, comforting, and peaceful, guiding the listener gently toward sleep.";

function base64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

function bytesToBase64(bytes: Uint8Array): string {
  const chunkSize = 4096;
  const parts: string[] = [];
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const end = Math.min(i + chunkSize, bytes.length);
    let s = "";
    for (let j = i; j < end; j++) s += String.fromCharCode(bytes[j]);
    parts.push(s);
  }
  return btoa(parts.join(""));
}

function pcmToWavBase64(pcmBase64: string): string {
  const pcm = base64ToBytes(pcmBase64);
  const wav = new Uint8Array(44 + pcm.length);
  const view = new DataView(wav.buffer);

  wav.set([0x52, 0x49, 0x46, 0x46]); // "RIFF"
  view.setUint32(4, 36 + pcm.length, true);
  wav.set([0x57, 0x41, 0x56, 0x45], 8); // "WAVE"
  wav.set([0x66, 0x6d, 0x74, 0x20], 12); // "fmt "
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM format
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, 24000, true); // 24 kHz sample rate
  view.setUint32(28, 48000, true); // byte rate (24000 * 1 * 2)
  view.setUint16(32, 2, true); // block align
  view.setUint16(34, 16, true); // 16-bit samples
  wav.set([0x64, 0x61, 0x74, 0x61], 36); // "data"
  view.setUint32(40, pcm.length, true);
  wav.set(pcm, 44);

  return bytesToBase64(wav);
}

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

function getCacheUri(storyId: number, langCode: string, chunkIndex: number): string {
  return `${FileSystem.cacheDirectory}tts2_${storyId}_${langCode}_${chunkIndex}.wav`;
}

async function isCached(uri: string): Promise<boolean> {
  try {
    const info = await FileSystem.getInfoAsync(uri);
    return info.exists;
  } catch {
    return false;
  }
}

export type OnChunkReady = (
  chunkIndex: number,
  uri: string,
  totalChunks: number,
) => void;

export async function synthesizeStoryStreaming(
  text: string,
  langCode: string,
  storyId: number,
  onChunkReady: OnChunkReady,
  shouldContinue?: () => boolean,
): Promise<string[]> {
  const chunks = splitText(text);
  const uris: string[] = [];

  for (let i = 0; i < chunks.length; i++) {
    if (shouldContinue && !shouldContinue()) return uris;

    const cacheUri = getCacheUri(storyId, langCode, i);

    if (await isCached(cacheUri)) {
      uris.push(cacheUri);
      onChunkReady(i, cacheUri, chunks.length);
      continue;
    }

    const contentText = `${NARRATION_PROMPT}\n\n---\n\n${chunks[i]}`;

    const res = await fetch(`${ENDPOINT}?key=${API_KEY}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        contents: [{ parts: [{ text: contentText }] }],
        generationConfig: {
          responseModalities: ["AUDIO"],
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: { voiceName: VOICE_NAME },
            },
          },
        },
      }),
    });

    if (shouldContinue && !shouldContinue()) return uris;

    const data = await res.json();
    const audioData =
      data.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;

    if (!audioData) {
      const errMsg =
        data.error?.message ??
        data.candidates?.[0]?.finishReason ??
        "Failed to synthesize audio";
      throw new Error(errMsg);
    }

    const wavBase64 = pcmToWavBase64(audioData);
    await FileSystem.writeAsStringAsync(cacheUri, wavBase64, {
      encoding: "base64",
    });

    uris.push(cacheUri);
    onChunkReady(i, cacheUri, chunks.length);
  }

  return uris;
}

export async function cleanupTTSFiles(uris: string[]) {
  await Promise.all(
    uris.map((u) =>
      FileSystem.deleteAsync(u, { idempotent: true }).catch(() => {})
    )
  );
}
