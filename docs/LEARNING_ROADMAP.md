# Bunny Translate - Learning & Execution Roadmap

## Principle of Operation
As mandated by the project owner:
> **"First we have to discuss what we have to learn, then we have to apply. Take action only when explicitly commanded."**

Every architectural decision and technical mechanism must be researched, discussed, and recorded in this living knowledge base before implementation commences.

---

## Phase 1: Reverse Engineering & Reference Analysis (COMPLETED)
- [x] **REA & Engine Tooling Setup**:
  - Ghidra 12.2 + JDK 25 + REA Agents CLI installed and operational on Windows.
- [x] **RuneTranslate Deep Study**:
  - Studied architecture: Tauri v2 desktop frontend + Rust `rt_core` backend.
  - Analyzed sidecar architecture: `resources/` sidecars, local SQLite storage, token masking translation, Win32 click-through overlay (`WS_EX_TRANSPARENT`).
  - Recorded in [docs/RUNETRANSLATE_REVERSE_ENGINEERING_STUDY.md](RUNETRANSLATE_REVERSE_ENGINEERING_STUDY.md).

---

## Phase 2: Technical Specifications & Living Knowledge Base (IN PROGRESS)
- [x] **Repository & Knowledge Base Setup**:
  - Private GitHub repository: `https://github.com/NigFang/bunny-translate`.
  - Offline-first Markdown specification structure in `docs/`.
- [x] **Architecture Specification** (`docs/ARCHITECTURE.md`):
  - Tauri v2 + Svelte/TypeScript + Rust backend.
  - Target RAM budget: <70 MB idle.
- [x] **Modules Specification** (`docs/MODULES_SPECIFICATION.md`):
  - Module A: Source Discovery & Downloader (VNDB, MangaDex, AniList).
  - Module B: VN Hooking & Translation Engine (RPG Maker, Ren'Py, Kirikiri, Unity).
  - Module C: Manga/Manhwa Multimodal Vision Pipeline (Gemini/GPT structured JSON + inpainting + reader).
  - Module D: Automated Character Skin & Sprite Modding (Asset profiling, Meshy/Tripo AI integration, safe backups).
- [x] **Character Modding Technical Specs** (`docs/CHARACTER_SKIN_MODDING.md`):
  - Sprite sheet grid math, alpha mask profiling, 3D UV generation, and zero-destruction backup protocol.
- [x] **External Memory Sync**:
  - Connected to Notion workspace (`Md Anas Kalim's Space` / `kalimansari06524@gmail.com`).
  - Created [Bunny Translate Living Knowledge Base](https://app.notion.com/p/417feb37be338173a3b2d88bad54e873?pvs=204) synced with all specifications and learnings.

---

## Phase 3: Detailed Engine & Protocol Deep-Dives (UPCOMING DISCUSSIONS)
Before writing application code, we will discuss and study:
1. **VN Text Extraction & Hooking**:
   - How Textractor / TextHook plugins intercept text in Win32 memory addresses.
   - File extraction vs live memory hooking for each VN engine.
2. **Manga OCR & Multimodal Translation Prompt Engineering**:
   - Designing optimal bounding box prompts for LLM vision APIs.
   - Minimizing token cost and latency with batching.
3. **Sprite Profiler & Sheet Re-Assembler Algorithms**:
   - Algorithmic detection of repeating grid frames in unknown sprite sheets.
   - Direct integration endpoints for Tripo 3D and Meshy AI.

---

## Phase 4: Implementation (TRIGGERED BY EXPLICIT USER COMMAND ONLY)
1. Initialize Tauri v2 Svelte workspace.
2. Build core Rust native modules (`rt_core`).
3. Implement lightweight UI & mascot overlay.
4. Integrate API dispatchers & local SQLite database.
