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
