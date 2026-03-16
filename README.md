# DreamLand

Bedtime story app: browse stories, listen to narrated audio in multiple languages, with playback controls and offline-style caching.

---

## Demo

[Watch the demo on YouTube](https://youtu.be/OtWdqPtzY64?si=Ua1nPx5lCIb7mUaV)

---

## 1. About the app

- **Stories** are loaded from a Supabase-backed list (title, body, duration, thumbnail).
- **Narration** is generated with TTS (Gemini TTS with Zephyr voice when available; falls back to Google Cloud Text-to-Speech). English is spoken as-is; other languages are translated (Lingo) then synthesized.
- **Audio** is generated once per story per language, uploaded to Supabase Storage, and linked in the `stories` table. Next time you open the same story in the same language, audio is played from the bucket (no re-generation).
- **Auth**: onboarding, login, sign up; session is persisted. Home shows stories; tapping a story opens the player with language selector, progress, skip, and repeat.

---

## 2. Architecture

- **Screens**: Onboarding → Login/SignUp → Home (story grid) → Player (narration + controls).
- **Data**: Supabase for auth, `stories` table (with `narration_cache` JSONB), and Storage bucket `story-audio` for narration files (chunks + manifest per story/language).
- **Player**: expo-audio; plays chunk-by-chunk from URIs (bucket or local cache), advances automatically, supports seek and repeat.

**High-level architecture**

```mermaid
flowchart TD
  user[User] --> app[DreamLand React Native App]

  app -->|Auth & sessions| supabaseAuth[Supabase Auth]
  app -->|Stories CRUD| supabaseDb[Supabase Postgres\n`stories` table]
  app -->|Narration files| supabaseStorage[Supabase Storage\n`story-audio` bucket]

  app -->|TTS requests| tts[Gemini TTS / Google TTS]
  app -->|Translation| lingo[Lingo API]

  subgraph caching[Per-story, per-language cache]
    supabaseDb <-- narr_cache_json --> supabaseStorage
  end
```

**Narration + caching flow**

1. Home loads stories from `stories` (including `narration_cache` JSON).
2. When you open a story in a language:
   - Check `narration_cache[lang]`: if it exists and points to a valid manifest + chunks in `story-audio`, the player streams from those URLs.
   - If not cached:
     1. Optionally translate the story (non-English) via Lingo.
     2. Generate audio chunks with TTS (Gemini or Google).
     3. Upload chunks + `manifest.json` to `story-audio`.
     4. Write/update `narration_cache[lang]` in `stories`.
     5. Start playback from the new bucket URLs.

**Caching JSON shape (example)**

In Postgres (`stories.narration_cache` JSONB) and mirrored in `manifest.json` in Storage:

```json
{
  "en": {
    "bodyHash": "2b565c1c",
    "cacheKey": "1_en_2b565c1c_google-neural-v1",
    "storagePrefix": "1/en/1_en_2b565c1c_google-neural-v1",
    "chunkPaths": [
      "1/en/1_en_2b565c1c_google-neural-v1/chunk_0.mp3",
      "1/en/1_en_2b565c1c_google-neural-v1/chunk_1.mp3"
    ],
    "chunkChars": [384, 955],
    "totalChars": 1339,
    "voice": "en-US-Neural2-F",
    "model": "Google Cloud TTS",
    "version": "google-neural-v1",
    "updatedAt": "2026-03-14T00:24:19.000Z"
  }
}
```

On the next open for the same story + language, the app only needs to read this JSON and stream the listed `chunkPaths` from the bucket—no translation/TTS cost.

---

## 3. Tech stack

| Layer        | Tech |
|-------------|------|
| App         | React Native (Expo SDK 54), TypeScript |
| UI          | NativeWind (Tailwind-style), React Navigation (native stack) |
| Backend     | Supabase (Auth, Postgres, Storage) |
| TTS         | Google Cloud Text-to-Speech (primary fallback), Gemini TTS when quota allows |
| Translation | Lingo API |
| Audio       | expo-audio, expo-file-system |

---

## 4. Setup

**Prerequisites:** Node 18+, npm or yarn.

1. **Clone and install**
   ```bash
   cd DreamLand
   npm install
   ```

2. **Environment**
   - Create `.env.local` in the project root with **your own values**:
   ```env
   # Supabase (required)
   EXPO_PUBLIC_SUPABASE_URL=https://YOUR_PROJECT_ID.supabase.co
   EXPO_PUBLIC_SUPABASE_KEY=YOUR_SUPABASE_ANON_OR_PUBLISHABLE_KEY

   # Google Cloud Text-to-Speech (required for narration)
   EXPO_PUBLIC_GOOGLE_TTS_API_KEY=YOUR_GOOGLE_TTS_API_KEY

   # Gemini TTS (optional, used when quota available)
   EXPO_PUBLIC_GEMINI_API_KEY=YOUR_GEMINI_API_KEY

   # Lingo translation (required for non-English narration)
   EXPO_PUBLIC_LINGO_API_KEY=YOUR_LINGO_API_KEY
   ```
   - Supabase: create a project; enable Auth and Storage.
   - Create a `stories` table (e.g. `id`, `titile`, `body`, `duration`, `thumbnail`, `created_at`) and add a `narration_cache` column (JSONB, default `{}`). Run the migration in `stories_narration_cache.sql` in the SQL Editor.
   - Create a **public** Storage bucket `story-audio` and run the policies in `supabase_storage_story_audio_policies.sql` so the app can upload and read narration files.

3. **Run**
   ```bash
   npm start
   ```
   Then press `i` for iOS or `a` for Android (or scan the QR code with Expo Go).

**Optional:** For Google TTS, enable the Cloud Text-to-Speech API and use an API key with that API enabled. For Gemini TTS, use a Gemini API key (fallback when quota allows).
