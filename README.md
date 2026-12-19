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

## GPU camera-move render (Vulkan / libplacebo)

Ken Burns moves (push, pull, pan, drift) are the dominant render cost on the CPU: ffmpeg's `crop`/`zoompan` snap to
whole pixels, so every move is rendered from a 4-8x supersampled canvas. With a libplacebo-enabled ffmpeg the **same
camera curve** (one shared easing expression in `src/utils/motion.ts`) is sampled straight from the original image on
the NVIDIA card at fractional pixel positions, and NVENC (already used for the final encode) becomes the only limit.

- **Set up (once):** download an FFmpeg *gpl* Windows build that includes `libplacebo` and Vulkan (for example
  `ffmpeg-n9.1-latest-win64-gpl-9.1.zip` from the FFmpeg-Builds releases, verify its SHA-256 against the published
  `checksums.sha256`) and put its `ffmpeg.exe` at `bin/ffmpeg-gpu.exe` (git-ignored, ~160 MB). Needs an NVIDIA GPU.
  On start the server prints `GPU motion render ... ON` when it works.
- **Fallback:** no binary, no Vulkan NVIDIA device, or any GPU fault => that piece (or the whole process after a hard
  fault) is redone on the original CPU path with the bundled ffmpeg. `RENDER_GPU_FILTER=0` forces CPU,
  `RENDER_GPU_FFMPEG=<path>` / `RENDER_GPU_VK=<name or index>` override the binary / Vulkan device (default `NVIDIA`).
- **What stays the same:** NVENC p4 / hq / cq settings, H.264 *Main* profile (pinned so every piece shares one coding
  tool set), the frame grid and cut timing, transitions (CPU `xfade`, identical math), audio.
- **Measured quality vs the CPU render** (14 real shots, lossless, against an independent float Lanczos reference, plus
  hard edges at sub-pixel phase): closer to the ideal (PSNR 48.3 vs 40.2 dB), sharper edges (1.45 vs 1.48 px 10-90%),
  fewer halos (5.0% vs 7.2%), smoother motion (0.15 vs 0.23 px jitter). Details live in the comment above `GPU_SCALER`.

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
