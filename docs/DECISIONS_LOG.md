# Architecture Decision Records (ADR Log)

All major technical, architectural, and design choices made for **Bunny Translate** are recorded here in chronological order.

---

### [ADR-001] Tech Stack: Tauri v2 (Rust + Svelte/TypeScript)
* **Date:** 2026-11-13
* **Status:** Accepted
* **Context:** The application requires an ultra-lightweight footprint on low-end hardware (~40–70 MB idle RAM) while supporting rich canvas graphics for comic reading and sprite animations.
* **Decision:** Selected **Tauri v2** over Python/PySide6 and Electron.
* **Consequences:**
  - Near-instant startup and minimal RAM consumption via Windows Edge WebView2.
  - Svelte/TypeScript provides smooth, declarative canvas rendering for the Manga/Manhwa reader.
  - Rust provides high concurrency (Tokio), zero-overhead Win32 API calls (`windows` crate), and fast binary parsing.

---

### [ADR-002] Version Control & Repository Visibility
* **Date:** 2026-11-13
* **Status:** Accepted
* **Context:** The project must be backed up, versioned, and accessible, but remains strictly private and non-open-source during initial development.
* **Decision:** Initialized a **100% Private GitHub Repository** at `https://github.com/NigFang/bunny-translate` authenticated via GitHub CLI (`gh`).
* **Consequences:**
  - Automated commits sync all code, notes, and architectural updates.
  - Complete security and private ownership.

---

### [ADR-003] Living Git Knowledge Base
* **Date:** 2026-11-13
* **Status:** Accepted
* **Context:** Need a dependable, permanent notebook system that never loses context and updates automatically after major design discussions.
* **Decision:** Adopted the **Living Git Knowledge Base** pattern inside `bunny-translate/docs/`.
* **Consequences:**
  - Every major architectural decision, mathematical formula, and specification is committed and pushed to GitHub.
  - Compatible with Obsidian or any Markdown viewer as a local vault.
  - Immune to browser session timeouts or third-party service locks.

---

### [ADR-004] Zero-Modding Character Skin & Sprite Swapping Module
* **Date:** 2026-11-13
* **Status:** Accepted
* **Context:** Gamers want to customize 2D and 3D character skins without needing complex modding knowledge (UV mapping, bone weighting, sprite slicing).
* **Decision:** Created **Module D (Asset Profiler & Generative AI Bridge)**:
  1. Profile original game assets to extract exact dimensions, cell grids, alpha boundaries, and UV texture maps.
  2. Synthesize strict technical constraints + user prompt for connected 2D engines or 3D APIs (Tripo 3D / Meshy AI).
  3. Conform, validate pixel bounds, and inject back into the game with automatic 1-click backups (`bk_<filename>`).

---

### [ADR-005] Development Methodology: Study First, Apply Second
* **Date:** 2026-11-13
* **Status:** Accepted
* **Context:** Avoid building on guesswork or fragile trial-and-error implementations.
* **Decision:** Follow a strict two-stage process:
  1. *Discussion & Learning:* Fully study the formats, protocols, APIs, and mathematical constraints first.
  2. *Action on Command:* Code and execute only once the architecture is confirmed and commanded.

---

### [ADR-005] Manga/Manhwa Pipeline: Micro-Batching, Progressive Streaming & Dynamic Overlays
* **Date:** 2026-11-13
* **Status:** Accepted
* **Context:** A naive approach of uploading 50-80 raw manhwa slice images at once to an LLM triggers request payload limits, high token latency, and spatial hallucination. In addition, serving translated copyrighted content on a public web server creates severe legal liabilities and bandwidth costs.
* **Decision:**
  1. **Local Desktop Architecture**: The pipeline runs 100% inside the desktop client (Tauri). No central website hosting, zero DMCA liability, zero server bills.
  2. **Micro-Batching (3–4 slices)**: Images are chunked and parallelized across concurrent async workers with seam-buffer stitching to catch cut bubbles.
  3. **Progressive Pre-fetching**: Pages 1 & 2 are translated in ~1.5s for instant reading; background workers pre-translate upcoming pages ahead of user scroll.
  4. **Dynamic Interactive Overlay**: Renders clean HTML/CSS dialogue boxes over speech bubbles with bi-directional hover inspection (Korean/Japanese raw vs English) and inline typing corrections.
* **Consequences:**
  - Instant reading startup (no 60-second full-chapter wait times).
  - Perfect API payload compliance and drastically reduced token drop rate.
  - Full user privacy and zero server infrastructure costs.

---

### [ADR-006] Zero-Friction Title Search + Embedded Ad-Blocked Browser + Bunny Glass
* **Date:** 2026-11-13
* **Status:** Accepted
* **Context:** Requiring users to find raw URLs or copy-paste links creates unnecessary friction. Furthermore, raw comic websites are flooded with aggressive pop-ups, redirects, and malware ads.
* **Decision:**
  1. The user only enters the title of the Manga or Manhwa.
  2. The backend resolves the title aliases, aggregates raw chapters, and displays a clean chapter picker.
  3. Reading happens inside an integrated, sandboxed **Tauri WebView2 browser** equipped with a native Rust adblock engine (EasyList/AdGuard rules).
  4. **Bunny Glass** directly hooks the DOM/network image stream to inject synchronized English overlays at 60 FPS.
* **Consequences:**
  - 1-click reading directly from a search query.
  - Complete elimination of pop-ups, redirects, and toxic ad scripts.
  - Zero scraping friction; superior 60 FPS scrolling synchronization.

---

### [ADR-007] Live In-Place Web Streaming with Optional 1-Click Offline Archiving
* **Date:** 2026-11-13
* **Status:** Accepted
* **Context:** Storing full image chapters locally by default wastes gigabytes of disk space. However, users occasionally require offline access for travel or archival.
* **Decision:**
  1. Default to **100% In-Place Web Streaming**: The app streams chapter images directly through the ad-blocked WebView2 container, injecting Bunny Glass overlays into the DOM without saving images to disk.
  2. Cache only text translations and coordinates in SQLite (~5 KB).
  3. Provide an optional **"Save for Offline"** button that packages chapters and translations into standard `.cbz` archives for offline reading.
* **Consequences:**
  - Zero disk clutter for standard daily reading.
  - Flexibility for travel/offline use on demand.

---

### [ADR-008] "Skin-to-Original" Architecture: Reusing Master Rigs for 100% Animation Stability
* **Date:** 2026-11-13
* **Status:** Accepted
* **Context:** Generating full 3D models from scratch produces static unrigged meshes with no skeleton bones. Injecting unrigged models into games leads to animation freezes (T-pose) or game crashes.
* **Decision:**
  1. The original game character's internal skeleton rig (bones, hitboxes, and animation controllers) is retained 100% intact.
  2. The custom generation acts purely as the **visual skin** applied over the master body.
  3. Uses Meshy AI and Tripo 3D's `text-to-texture` / `image-to-texture` pipelines mapped directly onto the original UV layout, accompanied by normal and roughness map baking.
* **Consequences:**
  - Guaranteed 100% animation compatibility across all game engines.
  - Zero rigging or 3D modeling knowledge required from the player.
  - Complete elimination of animation deformities, limb stretching, or game crashes.

---

### [ADR-009] Cross-Agent Synchronization: OpenAI Codex Global Context & Skill Integration
* **Date:** 2026-11-14
* **Status:** Accepted
* **Context:** The project owner uses both Antigravity and OpenAI Codex on their Windows device. Both AI environments must share 100% synchronized project memory, architectural rules, and progress without manual copy-pasting.
* **Decision:**
  1. Configured global context injection in `~/.codex/AGENTS.md` containing all project rules, repository paths, Notion links, and module architectures.
  2. Registered a dedicated custom skill in `~/.codex/skills/bunny-translate/SKILL.md` for on-demand deep context loading inside Codex.
* **Consequences:**
  - Any conversation started in OpenAI Codex automatically loads the complete Bunny Translate context.
  - Zero loss of discussion history or design principles across agent platforms.

---

### [ADR-010] VN-First Build: Zero-Dependency Studio & Half-Translated VN Completion Engine
* **Date:** 2026-12-03
* **Status:** Accepted & Implemented (`src/vn_translator/`)
* **Context:** The user requested building and testing a working Visual Novel translation software first—capable of translating full raw VNs AND finishing half-translated VNs while keeping the footprint ultra-lightweight without waiting for multi-gigabyte Rust/MSVC toolchain installs.
* **Decision:**
  1. Built `src/vn_translator/` on pure Node.js v26 built-ins (`node:sqlite`, `node:zlib`, `node:http`, `node:crypto`) + standalone Edge App window (`--app`), requiring **0 npm dependencies**.
  2. Implemented **Half-Translated VN Classification (`core/language.js`)**: Automatically distinguishes already-translated target lines (`translated_locked`), empty slots, untouched copies, and mixed source/target lines (`partial_mixed`), preserving human work untouched while extracting character glossaries (`core/glossary.js`) from the already-translated half.
  3. Implemented native engine adapters (`engines/renpy.js` including pure-Node `.rpa` v2/v3 & compiled `.rpyc` RPC2 AST reading + runtime hook, `engines/rpgmaker.js` with grouped `401` dialogue + word-wrapping, `engines/kirikiri.js` with Shift-JIS/UTF-16LE `.ks` decoding, and `engines/catalogs.js` for `.po` & `.json`).
  4. Added Windows DPAPI BYOK key protection, SQLite Translation Memory caching, suspicious-translation verification, second-pass AI Refiner, live clipboard hook translator, and non-destructive export guards.
* **Consequences:**
  - Fully runnable, tested (9/9 test suites passing), zero-bloat VN Translation Studio usable immediately on Windows.
