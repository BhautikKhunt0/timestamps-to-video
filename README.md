<div align="center">
<img width="1200" height="475" alt="GHBanner" src="https://ai.google.dev/static/site-assets/images/share-ais-513315318.png" />
</div>

# Run and deploy your AI Studio app

This contains everything you need to run your app locally.

View your app in AI Studio: https://ai.studio/apps/656ba9cd-aa80-4a5c-bcdd-837ee4b1f0f3

## Run Locally

**Prerequisites:**  Node.js


1. Install dependencies:
   `npm install`
2. Set the `GEMINI_API_KEY` in [.env.local](.env.local) to your Gemini API key
3. Run the app:
   `npm run dev`

## Intro title card (step 04)

An optional animated title card ("Warp Snap" on a 2D-space scene) that is rendered into the front of your film,
with its **own sound**, separate from your film's audio.

- **Use it:** open the **Intro** step, type your title (it is stacked into lines for you), pick a palette, press
  *Play with sound*. The intro switches itself on; when you press *Render*, it is added automatically and your own
  audio starts right after it. Settings (and your saved palettes) are remembered between films.
- **Make it yours:** 12 built-in palettes plus a live palette editor, 3 animations, 4 lettering styles, 7 fonts,
  6 sound designs with a per-layer volume mixer, and an optional voice-over (lines then snap on the spoken words).
- **How it works:** the browser renders the card frame by frame with the very code the live preview runs
  (`src/utils/intro/engine.ts`) and uploads JPEG frames + one WAV (`export.ts`, `sound.ts`). The server
  (`/api/intro/frame`, `/api/intro/audio`, `applyIntro` in `server.ts`) encodes them with the same encoder settings as
  the film, matches the audio layout of the finished first chunk, and splices the clip in front by stream copy —
  the film itself is never re-encoded. A failed copy-join falls back to a safe re-encode.
- **Speed:** the first render of a given intro takes about 20 s in the browser (frames are encoded with the
  synchronous `canvas.toDataURL`, because the async `toBlob` callback is throttled when the tab is unfocused). The
  result is cached on the server (`output/_intro_cache`, newest 6 kept), so rendering again with the same title, look,
  sound, mixer and voice reuses it instantly. Bump `INTRO_RENDER_VERSION` in `engine.ts` whenever the drawing changes.
