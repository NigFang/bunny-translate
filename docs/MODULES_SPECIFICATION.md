# Functional Modules Specification

---

## Module A: Source Discovery & Download Manager

### 1. Metadata & Language Availability Checks
* **VNDB API v2:** Queries `/vn` and `/release` over HTTPS POST JSON queries.
  - Checks if an official or fan-translated release exists in the target language.
  - Extracts storefront links (Steam, DLsite, DMM, itch.io) and community patch links.
* **MangaDex API v5:** Queries manga titles and chapter endpoints.
  - Filters chapter lists by target language code (e.g. `en`).
  - Identifies untranslated raw chapters (Japanese `ja`, Korean `ko`, Chinese `zh`).
* **AniList GraphQL API:** Queries alternative titles, romanizations, and official publisher links.

### 2. Extensible Connector Architecture
* Allows adding custom repository sources via standardized JSON connectors:
  ```json
  {
    "id": "source_example",
    "name": "Example VN Hub",
    "type": "visual_novel",
    "search_url": "https://api.example.com/search?q={query}",
    "parser": "json"
  }
  ```

### 3. Async Multi-Threaded Downloader
* Powered by Rust `reqwest` and `tokio`.
* Chunked concurrent streaming with byte-range resume capability.
* Auto-extraction of downloaded archives (`.zip`, `.7z`, `.rar`, `.cbz`) into clean library directories:
  - `Library/VisualNovels/<Title>/`
  - `Library/Manga/<Title>/<Chapter>/`
  - `Library/Manhwa/<Title>/<Chapter>/`

---

## Module B: Visual Novel Translation Engine

### 1. Clean-Room Engine Adapters (Inspired by RuneTranslate Architecture)
Every adapter implements the unified `EngineAdapter` trait:
* **RPG Maker MV/MZ:** Parses `data/*.json`, calculates text width for automatic word-wrapping, handles Enigma Virtual Box `.exe` unpacking.
* **RPG Maker XP/VX/VX Ace:** Reads Ruby Marshal data (`.rxdata`, `.rvdata`, `.rvdata2`) and unpacks RGSS archives (`.rgssad`, `.rgss2a`, `.rgss3a`).
* **Ren'Py:** Decompiles `.rpyc` files, unpacks `.rpa` archives, writes translation blocks into `game/tl/<language>/`, and injects fallback fonts.
* **Kirikiri / KAG:** Unpacks `.xp3` archives, parses KAG `.ks` scripts, and delivers dual-route patches (`patch.xp3` + loose files).
* **Wolf RPG & Godot:** Unpacks and **rebuilds** archives (`.wolf`, `.pck`) because internal runtimes prioritize archives over loose files.
* **Unity:** Parses `TextAsset`, `MonoBehaviour`, localization tables, and Mono `Assembly-CSharp.dll` string literals.

### 2. Token-Masking Engine
* Replaces internal control tags with neutral indexed tokens before dispatching to the AI:
  - `\v[12]` $\rightarrow$ `{{tag_1}}`
  - `\c[2]` $\rightarrow$ `{{tag_2}}`
  - `[ruby text="ルビ"]漢字[/ruby]` $\rightarrow$ `{{tag_3}}`
* Excludes asset paths (`.png`, `.ogg`), sound cues, and script commands so AI models never corrupt game logic.

### 3. Transparent Win32 Click-Through Overlay (Fallback)
* Uses native Win32 window flags:
  `WS_EX_LAYERED | WS_EX_TRANSPARENT | WS_EX_TOPMOST`
* Hooks game window coordinates, floating seamlessly above the game without capturing mouse clicks or disrupting gameplay.
* Provides real-time debounced clipboard/screen OCR translation for unsupported custom engines.

---

## Module C: Manga & Manhwa Vision Translation Pipeline

### 1. Single-Pass Multimodal Vision API
* Sends entire comic pages directly to multimodal models (Gemini Flash / GPT-4o-mini).
* API returns structured JSON:
  ```json
  {
    "bubbles": [
      {
        "box_2d": [ymin, xmin, ymax, xmax],
        "original_text": "...",
        "translated_text": "...",
        "type": "dialogue"
      }
    ]
  }
  ```

### 2. Local Inpainting & Typesetting Canvas
* The local canvas paints over original bubble text inside `box_2d` using a clean background fill or sampled color mask.
* Renders translated text with auto-fitting font sizes, outlines, and proper hyphenation.

### 3. Dual-Mode Comic Reader
* **Manga Mode:** Right-to-Left (RTL) horizontal page turning, single or dual-page spread view.
* **Manhwa Mode:** Smooth, continuous vertical scrolling with lazy loading and memory recycling.

---

## Module D: AI-Powered Custom Character Skin & Sprite Swapper
*(See `CHARACTER_SKIN_MODDING.md` for complete technical breakdown).*
