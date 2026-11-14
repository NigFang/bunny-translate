# Bunny Translate - Project Memory & Agent Operational Context

> **Synchronized Workspace Memory**: This file is continuously synced across **Antigravity** and **OpenAI Codex**.

---

## 1. Project Overview & Repository
- **Project Name**: Bunny Translate
- **Workspace Path**: `C:\Users\tryy\.gemini\antigravity\scratch\bunny-translate`
- **Private GitHub**: `https://github.com/NigFang/bunny-translate` (tracked on `main`)
- **Notion Master Knowledge Hub**: `https://app.notion.com/p/417feb37be338173a3b2d88bad54e873?pvs=204`
- **Shared Agent State Bridge**: `C:\Users\tryy\.codex\SHARED_AGENT_STATE.md` (and `docs/SHARED_AGENT_STATE.md`)

---

## 2. Fundamental Mandates & Directives
1. **Discuss and Learn First**: Always discuss, research, and align on requirements before implementing. **Take action / write code only upon explicit user command.**
2. **Ultra-Low RAM Target (<70 MB)**: Built on **Tauri v2 (Rust Backend + Svelte/TypeScript Frontend on Edge WebView2)**. Avoid heavy Electron runtimes.
3. **100% Bring-Your-Own-Key (BYOK)**: User provides their own API keys (Gemini, OpenAI, Claude, DeepL, Meshy AI, Tripo 3D). All keys encrypted locally via Windows DPAPI. Zero telemetry.
4. **Living Knowledge Base**: All specs, research, and decisions are versioned in `docs/` and synced to private GitHub and Notion.

---

## 3. Current Module Specifications

### Module A: Source Discovery & Downloader
- Zero-friction "Title-Only" search resolving English, Romaji, and Korean/Japanese titles via AniList GraphQL, VNDB API, and MangaDex in <100ms.

### Module B: Visual Novel Translation Engine
- Multi-engine support: RPG Maker (MV/MZ/XP/VX), Ren'Py, Kirikiri (`.xp3`), Wolf RPG, and Unity.
- Token-masking protocol prevents AI from breaking engine control codes (`\v[1]`, `\c[2]`, `[ruby]`).
- Win32 click-through HUD overlay (`WS_EX_LAYERED | WS_EX_TRANSPARENT`) for real-time dialogue floating over full-screen games.
- Pending review: Automatic fallback font injection for older Japanese games hardcoded to `Shift-JIS`.

### Module C: Manga/Manhwa Multimodal Vision Pipeline
- Primary Mode: 100% In-Place Web Streaming inside an embedded, sandboxed **Tauri WebView2 browser** with native Rust adblocking (EasyList/AdGuard rules). Zero disk storage used.
- **Bunny Glass**: Injects synchronized, hoverable English dialogue overlays into the webpage DOM at 60 FPS.
- Secondary Mode: Optional 1-click **"Save for Offline"** packaging chapters into `.cbz` archives.

### Module D: Automated Character Skin & Sprite Modder
- **"Skin-to-Original" Philosophy (ADR-008)**: The original game character provides the master skeleton rig (bones), animations, hitboxes, and physics (kept 100% intact). The AI (Meshy AI / Tripo 3D) provides the visual skin (costume, colors, PBR textures).
- **2D Sprite Profiler**: Auto-detects cell dimensions ($W_{\text{cell}} \times H_{\text{cell}}$), multi-character sheets ($12 \times 8$), and plays a live 8 FPS walk flipbook preview before generating.
- **Color Depth & Transparency**: Handles modern 32-bit RGBA vs legacy 8-bit indexed palette (256 colors) via adaptive color quantization, preventing game crashes.

---

## 4. Current Work Progress (Module D - 2D Sprites)
- ✅ **Item 1**: Grid Dimensions & Frame Detection (Completed - Prototype built at `src/sprite_modder/sprite_preview.html`)
- 🔄 **Item 2**: Color Depth & Transparency Rules (Discussed - 32-bit RGBA vs 8-bit indexed 256-color palette quantization)
- ⏳ **Item 3**: Ground-Line Pivot Alignment (Next up)
- ⏳ **Item 4**: 2D AI Prompt & Constraint Formatting
- ⏳ **Item 5**: Sheet Assembly & Zero-Destruction Injection
- 🔔 **Pending Reminder**: VN Font Auto-Replacement & Shift-JIS Encoding (To be covered right after Character Modding)
