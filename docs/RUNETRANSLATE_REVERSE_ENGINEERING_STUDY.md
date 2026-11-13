# RuneTranslate Reverse Engineering & Forensic Study

This document contains the deep forensic analysis, reverse engineering discoveries, and architectural learnings extracted from **RuneTranslate** (both public source repositories and its Windows local installation). These insights serve as permanent technical reference points for **Bunny Translate**.

---

## 1. System Inventory & Tooling Environment
During the investigation on Windows, the reverse-engineering toolchain was configured and verified:

| Tool / Component | Version | Installation Location | Purpose in Analysis |
| :--- | :--- | :--- | :--- |
| **REA CLI & Core** | `6.9.0` | `AppData\Roaming\npm\rea.cmd` | Global MCP server & reverse engineering orchestration |
| **Ghidra Engine** | `12.2` | `AppData\Local\Programs\ghidra` | NSA decompiler & binary analysis backend |
| **Java JDK** | `25.0.5 LTS` | `AppData\Local\Programs\jdk-25` | High-performance runtime for Ghidra 12.2 bridge |
| **Node.js & npm** | `26.13.1` / `11.20.0`| `Program Files\nodejs` | JavaScript runtime powering REA tools |
| **Git & GitHub CLI** | `2.56.0` / `2.67.0` | User Programs & PATH | Version control & authenticated GitHub operations |

---

## 2. RuneTranslate Architecture Forensics

### Binary & Runtime Layout
- **App Shell Framework:** **Tauri** desktop application.
- **Frontend Container:** Microsoft Edge WebView2 (`com.runetranslate.app\EBWebView`).
- **Backend Core:** High-performance native Rust core library (`rt_core`), compiled directly into `RuneTranslate.exe` (55 MB).
- **Binary Directory:** `C:\Users\tryy\AppData\Local\RuneTranslate`.
- **User Roaming State:** `C:\Users\tryy\AppData\Roaming\RuneTranslate`:
  - `settings.json`: UI and editor state, version history (`1.2.8`), bookmark memory, and throttling statistics.
  - `projects/`: `.rtproj` files storing project metadata, unit tables, and extraction reports (e.g. 15,636 dialogue units parsed in a Kirikiri title).
  - `keys/`: Locally encrypted API keys (`deepl.bin`, `openai.bin`) bound to the local Windows machine GUID.
  - `runesight-shadow.jsonl`: Local ML model data classifying extracted strings into dialogue vs code/junk.
  - `entitlement.json` & `auth.bin`: Cryptographic HMAC-signed token validating active subscription tier (`free`, `supporter`, `pro`, `ultimate`).
  - `logs/main.log`: Rust orchestrator activity (`rt_core::orchestrator::translation_runner`).

---

## 3. Sidecar Runtimes & Extraction Tooling (`resources/`)
RuneTranslate delegates format-specific parsing to isolated CLI sidecars managed by Rust standard I/O pipes:

| Engine / Target | Tool / Sidecar | Functionality |
| :--- | :--- | :--- |
| **RPG Maker MV/MZ** | `evbunpack.exe` | Unpacks Enigma Virtual Box `.exe` containers into loose JSON data |
| **RPG Maker XP/VX** | Embedded Ruby Marshaler | Unpacks `.rxdata`, `.rvdata`, and `.rgssad` archives |
| **Ren'Py** | `unrpyc` & `rpatool` | Decompiles compiled `.rpyc` bytecode and extracts `.rpa` archives |
| **Kirikiri / KAG** | `xp3extract` & PSB parser | Unpacks `.xp3` archives, decodes `.scn` / KAG `.ks` scripts |
| **Wolf RPG** | `UberWolfCli.exe` | Unpacks and rebuilds Wolf RPG 2.x/3.x `.wolf` archives and `BasicData/` |
| **Unity** | `rt-managed-strings.exe` & `UnityPy.exe` | Extracts strings from `Assembly-CSharp.dll` (Mono), `TextAsset`, and asset bundles |
| **Unreal Engine 4/5** | `retoc.exe`, `unreal-key-probe.exe`, `oo2core_9_win64.dll` | Oodle decompression and `.pak` string extraction |
| **Godot 3/4** | `gdre_tools.exe` & `GodotMonoDecompNativeAOT.dll` | Unpacks Godot `.pck` packages and scripts |
| **Bakin** | `bakin-strings.exe` | Extracts RPG Developer Bakin localization tables |
| **LiveMaker** | `livemaker/` | Extracts `.lsb` scenarios and VFF archives |

---

## 4. End-to-End Operational Pipeline

```
[ Target Game Folder ]
         │
         ▼
[ Engine Detection & Signature Scan ] (Identifies 18 Engine Variants)
         │
         ▼
[ Archive Extraction (.xp3, .rpa, .wolf, .pck, .pak, asset bundles) ]
         │
         ▼
[ String Parsing & Token Masking ]
         │
         ▼
[ RuneSight ML + Regex Junk Filtering (p_junk classification) ]
         │
         ▼
[ Translation Dispatcher (OpenAI, Claude, DeepSeek, Gemini, DeepL, Ollama) ]
         │
         ▼
[ Virtualized Line Editor & AI Context Refiner ]
         │
         ▼
[ Archive Rebuilding & Font / RTL Shaping ]
         │
         ▼
[ Exported Playable Game Copy (Isolated from Original Game) ]
```

---

## 5. Key Technical Learnings for Bunny Translate

### 1. Process Isolation Over In-Process Code
By running unpackers and decoders as isolated external CLI binaries, RuneTranslate prevents memory corruption, segfaults, or DLL hell inside the main UI process. If an extractor crashes on an obfuscated archive, the main application remains stable.

### 2. Token-Masking Protocol
Before sending any line of dialogue to an LLM, all engine control codes (e.g. `\v[1]`, `\c[2]`, `\n<Hero>`, `[ruby]`, `{b}`) must be tokenized into invariant masks (e.g. `__TKN_0__`, `__TKN_1__`). Post-translation, the masks are restored. This prevents generative LLMs from altering control syntax, variable IDs, or dialogue layout codes.

### 3. Non-Destructive Offline Patching
Modifying the original game folder in-place leads to user file corruption. RuneTranslate extracts to a staging area and produces a completely independent translated game copy. Bunny Translate adopts this principle for both game translation and character skin modding (using `.bak` zero-destruction backups).

### 4. Junk Filtering via Local ML (`p_junk`)
Extracting strings from engine binaries inevitably pulls internal identifiers, texture paths, and shader parameters. Translating code identifiers crashes games. RuneTranslate uses a lightweight local ML classification model alongside regex to assign a `p_junk` probability, hiding code lines by default.

### 5. Win32 Click-Through HUD Overlay
For games that cannot be safely unpacked or patched offline, RuneTranslate employs a borderless transparent overlay created via Win32 extended window styles:
```c
SetWindowLong(hwnd, GWL_EXSTYLE, GetWindowLong(hwnd, GWL_EXSTYLE) | WS_EX_LAYERED | WS_EX_TRANSPARENT);
```
This allows floating dialogue bubbles and mascot companion HUDs over running games without intercepting player clicks.
