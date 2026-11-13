# Bunny Translate: System Architecture & Design Specification

> **Repository:** `https://github.com/NigFang/bunny-translate` (Private)  
> **Status:** Active Master Specification  
> **Target Platform:** Windows 10 / 11 (x64)

---

## 1. Executive Summary

**Bunny Translate** is an ultra-lightweight, modular desktop application designed for discovering, downloading, translating, and customizing **Visual Novels (VNs), Manga, and Manhwa**.

It operates on a **Source-First, Translate-Second** model:
1. **Discover:** Search releases, translation status, and metadata across VNDB, MangaDex, and AniList.
2. **Download:** Multi-threaded async downloader supporting direct links and archive extraction into structured local library folders.
3. **Translate On-Demand:** If untranslated in the user's language, auto-route raw text through a Bring-Your-Own-Key (BYOK) AI pipeline (Gemini, Claude, OpenAI, DeepSeek, DeepL).
4. **Custom Character Skins (Zero-Modding):** Profile in-game character sprites and 3D meshes down to the exact pixel and UV coordinates, generating custom replacements via connected 2D/3D generative AI APIs (Tripo 3D, Meshy AI, Img2Img).

---

## 2. Core Constraints & Guarantees

* **Zero-Bloat (~40–70 MB Idle RAM):** Eliminates heavy Electron footprints; offloads heavy vision/LLM inference to external APIs.
* **100% Bring-Your-Own-Key (BYOK):** No middleman subscriptions or token markups. User API keys are stored encrypted via Windows Credential Manager / DPAPI.
* **Local SQLite Translation Memory (`storage/cache.db`):** All translated strings, character glossaries, and comic bubble coordinates are permanently cached. Users never spend tokens twice on identical content.
* **Non-Destructive Patching:** Original game files are never overwritten; backups are preserved (`bk_<filename>`), and exports live in clean destination directories.

---

## 3. Technology Stack & Process Architecture

```
┌────────────────────────────────────────────────────────┐
│               BUNNY TRANSLATE SHELL                    │
│                                                        │
│  ┌──────────────────────────────────────────────────┐  │
│  │     FRONTEND PRESENTATION (Edge WebView2)        │  │
│  │  • Svelte 5 / TypeScript / HTML5 Canvas / CSS    │  │
│  │  • Virtualized Comic Reader (Manga RTL & Manhwa) │  │
│  │  • Translation Editor (Table + Autosave)         │  │
│  │  • State-Reactive Bunny-Girl Companion           │  │
│  └──────────────────────────┬───────────────────────┘  │
│                             │ IPC (Tauri v2 Commands)  │
│  ┌──────────────────────────▼───────────────────────┐  │
│  │         NATIVE BACKEND CORE (Rust)               │  │
│  │  • Tokio Async Multi-Threaded Runtime            │  │
│  │  • Discovery Client (VNDB, MangaDex, AniList)    │  │
│  │  • Downloader & Archive Unpacker                 │  │
│  │  • BYOK API Router & Token-Masking Engine        │  │
│  │  • Clean-Room Engine Adapters (RPGM, Ren'Py, etc)│  │
│  │  • Win32 Layered Transparent Click-Through Overlay│ │
│  │  • Asset Profiler (Sprite Grid / UV Inspector)   │  │
│  │  • SQLite Storage Engine (rusqlite)              │  │
│  └──────────────────────────────────────────────────┘  │
└────────────────────────────────────────────────────────┘
```

---

## 4. Directory Layout

```text
bunny-translate/
├── docs/                        # Living Git Knowledge Base & Architecture Docs
│   ├── ARCHITECTURE.md          # This file (Master System Architecture)
│   ├── DECISIONS_LOG.md         # Chronological Decision Records
│   ├── MODULES_SPECIFICATION.md # Modules A, B, C, D in complete detail
│   ├── CHARACTER_SKIN_MODDING.md# Profiling math & Generative 2D/3D Bridge
│   └── LEARNING_ROADMAP.md      # Study syllabus before implementation
├── src-ui/                      # Web UI, Canvas, Virtual Reader, Companion
├── src-tauri/                   # Tauri v2 Rust Backend Source
│   ├── src/
│   │   ├── main.rs              # App entrypoint & Win32 window management
│   │   ├── discovery/           # VNDB v2, MangaDex v5, AniList connectors
│   │   ├── downloader/          # Multi-chunk async download engine
│   │   ├── api_router/          # BYOK client (Gemini, Claude, DeepSeek, etc.)
│   │   ├── vn_engine/           # Clean-room engine adapters
│   │   ├── manga_vision/        # Single-pass Vision API & typesetter
│   │   ├── skin_modder/         # Asset profiler & Tripo/Meshy AI bridge
│   │   └── storage/             # SQLite connection & cache queries
└── storage/
    └── cache.db                 # Local SQLite database (git-ignored)
```
