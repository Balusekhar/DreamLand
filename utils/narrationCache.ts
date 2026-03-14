import { supabase } from "./supabase";

export const TTS_VERSION = "gemini-zephyr-v1";
export const GOOGLE_TTS_VERSION = "google-neural-v1";
export const TTS_MODEL = "gemini-2.5-pro-preview-tts";
export const TTS_VOICE = "Zephyr";
const BUCKET = "story-audio";

/** Accepted cache versions so both Gemini and Google fallback entries are valid. */
export const VALID_TTS_VERSIONS: string[] = [TTS_VERSION, GOOGLE_TTS_VERSION];

export type NarrationCacheEntry = {
  bodyHash: string;
  cacheKey: string;
  storagePrefix: string;
  chunkPaths: string[];
  chunkChars: number[];
  totalChars: number;
  voice: string;
  model: string;
  version: string;
  updatedAt: string;
};

type NarrationCacheMap = Record<string, NarrationCacheEntry>;

type StoryNarrationRow = {
  narration_cache: NarrationCacheMap | null;
};

function normalizeText(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

export function hashStoryBody(text: string): string {
  const normalized = normalizeText(text);
  let hash = 5381;
  for (let i = 0; i < normalized.length; i++) {
    hash = (hash * 33) ^ normalized.charCodeAt(i);
  }
  return (hash >>> 0).toString(16);
}

export function buildNarrationCacheKey(
  storyId: number,
  langCode: string,
  bodyHash: string,
  version: string = TTS_VERSION,
): string {
  return `${storyId}_${langCode}_${bodyHash}_${version}`;
}

function getPublicUrl(path: string): string {
  return supabase.storage.from(BUCKET).getPublicUrl(path).data.publicUrl;
}

export async function getStoryNarrationEntry(
  storyId: number,
  langCode: string,
): Promise<NarrationCacheEntry | null> {
  const { data, error } = await supabase
    .from("stories")
    .select("narration_cache")
    .eq("id", storyId)
    .single<StoryNarrationRow>();

  if (error || !data?.narration_cache) {
    return null;
  }

  return data.narration_cache[langCode] ?? null;
}

export async function saveStoryNarrationEntry(
  storyId: number,
  langCode: string,
  entry: NarrationCacheEntry,
): Promise<void> {
  const { data, error } = await supabase
    .from("stories")
    .select("narration_cache")
    .eq("id", storyId)
    .single<StoryNarrationRow>();

  if (error) {
    throw new Error(`Failed to read narration cache: ${error.message}`);
  }

  const currentCache: NarrationCacheMap = data?.narration_cache ?? {};
  const nextCache: NarrationCacheMap = { ...currentCache, [langCode]: entry };

  const { error: updateError } = await supabase
    .from("stories")
    .update({ narration_cache: nextCache })
    .eq("id", storyId);

  if (updateError) {
    throw new Error(`Failed to update narration cache: ${updateError.message}`);
  }
}

export async function isNarrationEntryUsable(
  entry: NarrationCacheEntry,
  bodyHash: string,
): Promise<boolean> {
  if (
    !entry ||
    !VALID_TTS_VERSIONS.includes(entry.version) ||
    entry.bodyHash !== bodyHash ||
    !entry.storagePrefix ||
    !Array.isArray(entry.chunkPaths) ||
    entry.chunkPaths.length === 0
  ) {
    return false;
  }

  const manifestUrl = getPublicUrl(`${entry.storagePrefix}/manifest.json`);
  try {
    const res = await fetch(`${manifestUrl}?t=${Date.now()}`);
    if (!res.ok) return false;
    const manifest = await res.json();
    return (
      manifest?.status === "complete" &&
      manifest?.cacheKey === entry.cacheKey &&
      Number(manifest?.totalChunks) === entry.chunkPaths.length
    );
  } catch {
    return false;
  }
}

export function chunkPathsToPublicUrls(paths: string[]): string[] {
  return paths.map((path) => getPublicUrl(path));
}
