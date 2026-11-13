# Bunny Translate - Manga & Manhwa Vision & Translation Pipeline

## 1. Overview & Core Philosophy
The Manga/Manhwa pipeline in Bunny Translate is engineered to deliver an **instant, zero-lag, and offline-first reading experience** for untranslated comic chapters.

### Key Architectural Corrections
1. **Micro-Batching Over Full-Chapter Payloads**: Rather than sending 50–80 raw images in a single massive API request (which triggers payload errors and spatial hallucination), chapters are processed in concurrent **3–4 slice micro-batches**.
2. **Progressive Streaming & Predictive Pre-Fetching**: Pages 1 & 2 are translated in **~1.5 seconds**, allowing the user to start reading immediately. Background tasks translate subsequent pages ahead of the user's scroll position.
3. **100% Local Desktop Architecture**: Runs locally inside the Tauri desktop shell on the user's Windows PC. No central public website, zero copyright DMCA liabilities, zero server hosting bills, and 100% user privacy.
4. **Bubble-First Translation with SFX Subtitling**: 100% of white/colored speech bubbles and narration boxes are translated into clean text overlays. Complex stylized sound effects (SFX) drawn directly over character art receive unobtrusive subtitle tooltips instead of destructive background inpainting.
5. **Seam-Aware Slicing**: Automatically inspects vertical manhwa strips and virtually stitches adjacent sliced images along cut boundaries to prevent speech bubbles from being truncated mid-sentence.

---

## 2. Ingestion & Pre-Processing (Seam Detection)

```
[ Raw Slices: slice_01.png, slice_02.png ... slice_N.png ]
                          │
                          ▼
           [ Strip Aspect Ratio Analyzer ]
      (Detects long webtoon cuts vs. fixed manga pages)
                          │
                          ▼
             [ Boundary Seam Buffer ]
 (Detects white-space or non-character cuts; stitches 
   overlapping 128px margins to preserve bisected speech bubbles)
```

- **Manga Mode**: Fixed aspect ratio pages ($W \approx 800\text{--}1600\text{px}$, $H \approx 1200\text{--}2400\text{px}$). Processed as discrete single or double-page spreads with Right-to-Left (RTL) reading order.
- **Manhwa/Webtoon Mode**: Continuous vertical strip. Images are rendered in an infinite vertical flexbox container with Top-to-Bottom scrolling.

---

## 3. Multimodal Vision Prompt & Bounding Box Protocol

Bunny Translate dispatches image micro-batches to user-configured vision models (e.g. Gemini 2.0 / 1.5 Flash, GPT-4o-mini).

### Structured JSON Request Schema
The AI is instructed to return coordinates normalized to $0\text{--}1000$ integers (`[ymin, xmin, ymax, xmax]`):

```json
{
  "bubbles": [
    {
      "box_2d": [145, 230, 210, 480],
      "type": "speech",
      "reading_order": 1,
      "original_text": "네가 진짜 그 사람이야?",
      "translated_text": "Are you really that person?"
    },
    {
      "box_2d": [280, 520, 395, 750],
      "type": "thought",
      "reading_order": 2,
      "original_text": "설마... 그럴 리가 없는데.",
      "translated_text": "No way... That can't be."
    },
    {
      "box_2d": [620, 150, 710, 320],
      "type": "sfx",
      "reading_order": 3,
      "original_text": "쿵!",
      "translated_text": "*THUMP!*"
    }
  ]
}
```

---

## 4. Progressive Pre-Fetch & Cache Engine

```
User Action: "Open Chapter 05"
  ├── T+0.0s: Render raw Page 1 & Page 2 immediately.
  ├── T+1.2s: Receive translation for Page 1 & 2; render interactive overlay.
  └── Background Queue:
        ├── Thread A: Request Pages 3, 4, 5
        ├── Thread B: Request Pages 6, 7, 8
        └── On scroll threshold (Page > N - 2): trigger next micro-batch.
```

- **SQLite Database Schema (`bunny_cache.db`)**:
  - `series`: `id`, `title`, `source_url`, `cover_path`
  - `chapters`: `id`, `series_id`, `chapter_number`, `title`, `status`
  - `pages`: `id`, `chapter_id`, `page_index`, `file_path`, `width`, `height`
  - `bubbles`: `id`, `page_id`, `box_ymin`, `box_xmin`, `box_ymax`, `box_xmax`, `bubble_type`, `original_text`, `translated_text`

---

## 5. Dual-Mode Reader Presentation

### Approach A: Dynamic Interactive Overlay (Default)
- **Zero Inpainting Overhead**: Instant rendering using HTML5 Canvas / CSS absolute positioning.
- **Bi-directional Inspection**: Hovering or clicking a bubble toggles between the original raw Korean/Japanese text and the English translation.
- **In-Reader Editing**: Quick corrections can be typed directly into the bubble overlay and saved back to SQLite.

### Approach B: Clean Inpainting Export (Optional)
- For users archiving offline `.cbz` files.
- Uses local background texture reconstruction + high-resolution typesetting.


---

## 6. Zero-Friction "Title-Only" Search & Streaming Flow

### User Experience Architecture
1. **Search Input**: The user simply types the title (e.g., *"Solo Leveling"* or *"One Piece"*). No URLs, no manual scraping.
2. **Universal Title Resolver**:
   - Resolves English, Romaji, and native Korean/Japanese titles via AniList GraphQL & MangaDex v2 APIs.
   - Fetches cover art, synopsis, and lists all available chapters.
3. **Automated Raw Aggregation**:
   - Identifies untranslated raw chapters.
4. **Ad-Blocked Embedded Viewer**:
   - Launches an isolated Tauri WebView2 container with built-in Rust adblock engine (uBlock/EasyList rules).
   - Eliminates 100% of malicious redirects, popups, and banner ads.
5. **Integrated Bunny Glass**:
   - Directly intercepts image elements from the DOM/network stream.
   - Injects synchronized, hoverable English dialogue overlays into the speech bubbles at 60 FPS.


---

## 7. Dual Reading Engine: Live Web Streaming vs. Optional Offline Download

### Primary Mode: 100% Zero-Disk Web Streaming
- **Zero Storage Footprint**: Raw chapter images stream directly into memory from the source website via the ad-blocked WebView2 container. No image files are saved to the user's hard drive.
- **In-DOM Modification**: Bunny Glass injects translated dialogue elements directly into the webpage's DOM structure at 60 FPS.
- **Micro SQLite Translation Cache**: Only the parsed text strings and normalized bounding box coordinates (~5 KB per chapter) are stored in SQLite (`bunny_cache.db`). Re-visiting the chapter re-applies translations with **0 API token cost**.

### Secondary Mode: Optional 1-Click "Save for Offline" (.cbz / Folder)
- For travel, offline commuting, or permanent archiving.
- Clicking **"Save for Offline"** downloads the chapter images and bundles them into:
  - An industry-standard `.cbz` archive (Comic Book ZIP).
  - An embedded `translations.json` metadata ledger.
- Offline chapters appear in the **Bunny Library** dashboard with offline badges, accessible without an internet connection.
