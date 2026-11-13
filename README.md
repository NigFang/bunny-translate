# 🐰 Bunny Translate

A lightweight, modular, and privacy-first Windows desktop application built for discovering, downloading, translating, and modding **Visual Novels (VNs), Manga, and Manhwa**.

---

## 🌟 Core Highlights
- **Source-First, Translate-Second:** Discover official/fan releases via VNDB, MangaDex, and AniList; auto-route untranslated content through state-of-the-art AI translation.
- **Automated Character Skin & Sprite Modder:** Profile 2D sprite sheets ($W_{\text{cell}} \times H_{\text{cell}}$, transparency masks) and 3D models/UV maps; generate conforming replacements via 2D AI or Tripo 3D / Meshy AI APIs with 1-click zero-destruction restore.
- **100% Bring-Your-Own-Key (BYOK):** Direct connection to user-supplied Gemini, OpenAI, Claude, DeepL, Tripo 3D, and Meshy AI APIs. Zero hardcoded keys, zero vendor lock-in.
- **Zero-Bloat & Ultra-Low RAM:** Native Windows application powered by **Tauri v2 (Rust Backend + Svelte Frontend on Edge WebView2)** targeting <70 MB idle RAM.
- **Offline-First SQLite Caching:** High-performance local cache (`bunny_cache.db`) ensures zero duplicate API costs for repeated lines, dialogues, or pages.
- **Visual Identity:** State-reactive anime bunny-girl desktop companion HUD.

---

## 📚 Living Knowledge Base & Documentation
All design discussions, reverse engineering findings, and module specifications are continuously synced across Git and Notion:

### GitHub Repository Documentation
- [docs/OPEN_SOURCE_REFERENCES.md](docs/OPEN_SOURCE_REFERENCES.md) – Vetted open-source repositories catalog (AdBlock, OCR, scrapers, VN unpackers, and modding runtimes).
- [docs/RUNETRANSLATE_REVERSE_ENGINEERING_STUDY.md](docs/RUNETRANSLATE_REVERSE_ENGINEERING_STUDY.md) – Deep forensic analysis of RuneTranslate architecture, sidecar runtimes, and reverse engineering discoveries.
- [docs/MANGA_MANHWA_PIPELINE.md](docs/MANGA_MANHWA_PIPELINE.md) – Manga/Manhwa vision pipeline: micro-batching, progressive pre-fetching, seam stitching, and dynamic reader overlays.
- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) – Tauri v2 + Rust `rt_core` architecture, memory budget, and process boundary model.
- [docs/DECISIONS_LOG.md](docs/DECISIONS_LOG.md) – Architectural choices, rationale, and discarded alternatives.
- [docs/MODULES_SPECIFICATION.md](docs/MODULES_SPECIFICATION.md) – Specifications for Source Finder (A), VN Engine (B), and Manga Vision (C).
- [docs/CHARACTER_SKIN_MODDING.md](docs/CHARACTER_SKIN_MODDING.md) – 2D sprite grid math, alpha mask profiling, 3D UV mapping, and safe backup protocols.
- [docs/LEARNING_ROADMAP.md](docs/LEARNING_ROADMAP.md) – Phased learning agenda following our core rule: **discuss and study first, execute only upon explicit command**.

### Notion Workspace Hub
- **Interactive Knowledge Hub**: [Bunny Translate on Notion](https://app.notion.com/p/417feb37be338173a3b2d88bad54e873?pvs=204)

---

## 🛠️ Reverse Engineering Tooling Environment
Installed and verified for engine analysis:
- **REA Agents CLI**: `rea-agents@6.9.0` with 255 MCP tools configured.
- **Ghidra Engine**: NSA Ghidra `12.2` with Eclipse Temurin **OpenJDK 25.0.5 LTS**.
- **Node.js & npm**: `v26.13.1` (LTS) & `11.20.0`.
- **Git & GitHub CLI**: `git 2.56.0` & `gh` authenticated as `NigFang`.

---

## 📜 Development Principle
> *"First we have to discuss what we have to learn, then we have to apply. Take action only when explicitly commanded."*
