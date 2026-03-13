import * as FileSystem from "expo-file-system/legacy";

const API_KEY = process.env.EXPO_PUBLIC_GOOGLE_TTS_API_KEY;
const ENDPOINT = "https://texttospeech.googleapis.com/v1/text:synthesize";
const MAX_CHARS = 4500;

type VoiceConfig = {
  languageCode: string;
  name: string;
};

const VOICES: Record<string, VoiceConfig> = {
  en: { languageCode: "en-US", name: "en-US-Neural2-F" },
  es: { languageCode: "es-ES", name: "es-ES-Neural2-A" },
  fr: { languageCode: "fr-FR", name: "fr-FR-Neural2-A" },
  de: { languageCode: "de-DE", name: "de-DE-Neural2-C" },
  hi: { languageCode: "hi-IN", name: "hi-IN-Neural2-A" },
  ja: { languageCode: "ja-JP", name: "ja-JP-Neural2-B" },
  zh: { languageCode: "cmn-CN", name: "cmn-CN-Wavenet-A" },
  ar: { languageCode: "ar-XA", name: "ar-XA-Wavenet-A" },
  pt: { languageCode: "pt-BR", name: "pt-BR-Neural2-A" },
  ko: { languageCode: "ko-KR", name: "ko-KR-Neural2-A" },
};

function escapeSSML(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function splitText(text: string): string[] {
  if (text.length <= MAX_CHARS) return [text];

  const chunks: string[] = [];
  let rest = text;

  while (rest.length > 0) {
    if (rest.length <= MAX_CHARS) {
      chunks.push(rest);
      break;
    }
    let i = rest.lastIndexOf(". ", MAX_CHARS);
    if (i < 0) i = rest.lastIndexOf("! ", MAX_CHARS);
    if (i < 0) i = rest.lastIndexOf("? ", MAX_CHARS);
    if (i < 0) i = rest.lastIndexOf("\n", MAX_CHARS);
    if (i < 0) i = rest.lastIndexOf(" ", MAX_CHARS);
    if (i < 0) i = MAX_CHARS;

    chunks.push(rest.slice(0, i + 1).trim());
    rest = rest.slice(i + 1).trim();
  }

  return chunks.filter(Boolean);
}

export async function synthesizeStory(
  text: string,
  langCode: string,
  storyId: number
): Promise<string[]> {
  const voice = VOICES[langCode] ?? VOICES.en;
  const chunks = splitText(text);
  const uris: string[] = [];

  for (let i = 0; i < chunks.length; i++) {
    const ssml = `<speak><prosody rate="slow" pitch="-2st" volume="soft">${escapeSSML(chunks[i])}</prosody></speak>`;

    const res = await fetch(`${ENDPOINT}?key=${API_KEY}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        input: { ssml },
        voice: { languageCode: voice.languageCode, name: voice.name },
        audioConfig: {
          audioEncoding: "MP3",
          speakingRate: 0.9,
          pitch: -1.5,
          effectsProfileId: ["headphone-class-device"],
        },
      }),
    });

    const data = await res.json();

    if (!data.audioContent) {
      throw new Error(data.error?.message ?? "Failed to synthesize audio");
    }

    const uri = `${FileSystem.cacheDirectory}tts_${storyId}_${langCode}_${i}.mp3`;
    await FileSystem.writeAsStringAsync(uri, data.audioContent, {
      encoding: "base64",
    });

    uris.push(uri);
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
