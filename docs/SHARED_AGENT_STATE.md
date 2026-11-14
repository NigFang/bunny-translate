# 🤝 Shared Agent State & Conversation Handoff Ledger

This file is the live synchronization bridge between **Antigravity** and **OpenAI Codex** on this device.

---

## 📍 Current Synchronization Status
- **Project**: Bunny Translate (`C:\Users\tryy\.gemini\antigravity\scratch\bunny-translate`)
- **Private GitHub**: `https://github.com/NigFang/bunny-translate` (tracked on `main`)
- **Notion Hub**: `https://app.notion.com/p/417feb37be338173a3b2d88bad54e873?pvs=204`
- **Last Active Agent**: Antigravity
- **Last Updated**: 2026-11-14 15:50 (IST)
- **Current Active Topic**: Module D - 2D Character Sprite Modding
  - ✅ **Item 1**: Grid Dimensions & Frame Detection (Completed - Prototype built at `src/sprite_modder/sprite_preview.html`)
  - 🔄 **Item 2**: Color Depth & Transparency Rules (Discussed - 32-bit RGBA vs 8-bit indexed 256-color palette quantization)
  - ⏳ **Item 3**: Ground-Line Pivot Alignment (Next up)
  - ⏳ **Item 4**: 2D AI Prompt & Constraint Formatting
  - ⏳ **Item 5**: Sheet Assembly & Zero-Destruction Injection
  - 🔔 **Pending Reminder**: VN Font Auto-Replacement & Shift-JIS Encoding (To be covered right after Character Modding)

---

## 📜 Golden Directives (Enforced for both Antigravity & Codex)
1. **Discuss and Learn First**: Always discuss requirements, architecture, and tradeoffs before implementing. **Take action / write code only upon explicit user command.**
2. **Zero Bloat Target**: App must remain <70 MB idle RAM using Tauri v2 (Rust backend + Svelte frontend).
3. **100% BYOK**: Bring-Your-Own-Key only. No hardcoded keys, local DPAPI encryption only.
4. **Living Memory**: Always update this file and Git repository after major decisions.

---

## 📝 Recent Handoff Activity Log

### [Turn 2026-11-14 15:50] - Antigravity
- Implemented and verified Codex global integration (`~/.codex/AGENTS.md` and `~/.codex/skills/bunny-translate/SKILL.md`).
- Discussed Item 2 (Color Depth & Transparency Rules). Explained why AI 32-bit RGBA causes crashes in retro 8-bit engines and how adaptive 256-color quantization fixes it.
- Established this bi-directional handoff bridge (`SHARED_AGENT_STATE.md`).
- Next topic ready for discussion: Item 3 (Ground-Line Pivot Alignment) or Item 2 implementation.
