const LINGO_API_URL = "https://api.lingo.dev";
const LINGO_API_KEY = process.env.EXPO_PUBLIC_LINGO_API_KEY;

// Let's use 2000 chars as Lingo has strict payload limits and will throw 500
const CHUNK_SIZE = 2000;

function splitForTranslation(text: string): string[] {
  if (text.length <= CHUNK_SIZE) return [text];

  const chunks: string[] = [];
  let rest = text;

  while (rest.length > 0) {
    if (rest.length <= CHUNK_SIZE) {
      chunks.push(rest);
      break;
    }

    let i = rest.lastIndexOf(". ", CHUNK_SIZE);
    if (i < 0) i = rest.lastIndexOf("! ", CHUNK_SIZE);
    if (i < 0) i = rest.lastIndexOf("? ", CHUNK_SIZE);
    if (i < 0) i = rest.lastIndexOf("\n", CHUNK_SIZE);
    if (i < 0) i = rest.lastIndexOf(" ", CHUNK_SIZE);
    if (i < 0) i = CHUNK_SIZE;

    chunks.push(rest.slice(0, i + 1).trim());
    rest = rest.slice(i + 1).trim();
  }

  return chunks.filter(Boolean);
}

async function doTranslate(
  text: string,
  sourceLocale: string,
  targetLocale: string,
) {
  const res = await fetch(`${LINGO_API_URL}/process/localize`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "X-API-Key": LINGO_API_KEY!,
    },
    body: JSON.stringify({
      sourceLocale,
      targetLocale,
      data: { text },
      // Lingo API sometimes fails with 500 when "fast: true" is used or if the text is too large.
      // Trying without "fast" first, and adding standard params.
    }),
  });

  if (!res.ok) {
    const errText = await res.text();
    console.error(`[translate] API error (${res.status}):`, errText);
    throw new Error(`Translation failed (${res.status}): ${errText}`);
  }

  const json = await res.json();
  const translated = json.data?.text;

  if (!translated) {
    console.error("[translate] Empty result:", JSON.stringify(json));
    throw new Error("Translation returned empty result");
  }

  return translated;
}

export async function translateChunk(
  text: string,
  sourceLocale: string,
  targetLocale: string,
): Promise<string> {
  if (sourceLocale === targetLocale) return text;

  if (!LINGO_API_KEY) {
    throw new Error(
      "EXPO_PUBLIC_LINGO_API_KEY is not set. Check your .env.local file.",
    );
  }

  console.log(`[translate] Starting translation from ${sourceLocale} to ${targetLocale}`);
  console.log(`[translate] Original text length: ${text.length} chars`);

  try {
    const subChunks = splitForTranslation(text);
    console.log(`[translate] Split text into ${subChunks.length} chunks for Lingo API`);
    
    const translatedSubChunks: string[] = [];
    
    for (let i = 0; i < subChunks.length; i++) {
      console.log(`[translate] Translating chunk ${i + 1}/${subChunks.length} (${subChunks[i].length} chars)...`);
      const result = await doTranslate(subChunks[i], sourceLocale, targetLocale);
      translatedSubChunks.push(result);
    }
    
    const finalTranslatedText = translatedSubChunks.join(" ");
    console.log(`[translate] Translation successful! Final Length: ${finalTranslatedText.length} chars`);
    return finalTranslatedText;
  } catch (error: any) {
    console.error(`[translate] Failed in translateChunk: ${error.message}`);
    throw error;
  }
}
