# Bunny Translate - Open-Source Repositories & Reference Catalog

This catalog documents open-source projects, libraries, and frameworks evaluated for **Bunny Translate**. Rather than installing these repositories directly into the system, they serve as vetted technical references, library crates, or on-demand sidecars to be integrated as needed.

---

## 1. Network & Ad-Blocking Engine

| Project | Repository | License | Integration Method | Role in Bunny Translate |
| :--- | :--- | :--- | :--- | :--- |
| **adblock-rust** | [brave/adblock-rust](https://github.com/brave/adblock-rust) | MPL-2.0 / Apache-2.0 | Native Rust Crate (`adblock`) | Powers the embedded browser network filter; evaluates EasyList, uBlock Origin, and AdGuard rules in microseconds to block 100% of malicious redirects, popups, and crypto-miners. |

---

## 2. Manga/Manhwa Vision, OCR & Inpainting

| Project | Repository | License | Integration Method | Role in Bunny Translate |
| :--- | :--- | :--- | :--- | :--- |
| **manga-image-translator** | [zyddnys/manga-image-translator](https://github.com/zyddnys/manga-image-translator) | AGPL-3.0 | Algorithmic Reference | Gold-standard comic translation pipeline. Reference for DBNet bubble bounding box detection, text mask filtering, and AOT-GAN background inpainting. |
| **manga-ocr** | [kha-white/manga-ocr](https://github.com/kha-white/manga-ocr) | Apache-2.0 | Optional Offline Sidecar | Specialized Vision-Transformer OCR for low-resolution stylized Japanese kanji, kana, and furigana text. |
| **PaddleOCR** | [PaddlePaddle/PaddleOCR](https://github.com/PaddlePaddle/PaddleOCR) | Apache-2.0 | Reference / Sidecar | Ultra-fast lightweight CJK (Korean, Japanese, Chinese) text detection model capable of running on low-spec CPUs in <50ms. |

---

## 3. Comic Scrapers & Source Connectors

| Project | Repository | License | Integration Method | Role in Bunny Translate |
| :--- | :--- | :--- | :--- | :--- |
| **Mihon / Tachiyomi Extensions** | [mihonapp](https://github.com/mihonapp) | Apache-2.0 | Protocol Reference | Hundreds of battle-tested modular scrapers for raw manga and webtoon sites. We adapt their network parsing logic into our Rust connector system. |
| **Suwayomi-Server** | [Suwayomi/Suwayomi-Server](https://github.com/Suwayomi/Suwayomi-Server) | MPL-2.0 | Architecture Reference | Headless desktop server implementation of the Tachiyomi ecosystem running on Windows. |

---

## 4. Game Unpacking & Visual Novel Sidecars

| Project | Repository | License | Integration Method | Role in Bunny Translate |
| :--- | :--- | :--- | :--- | :--- |
| **GARbro** | [morkt/GARbro](https://github.com/morkt/GARbro) | MIT | On-Demand Sidecar | De-facto visual novel archive extractor supporting hundreds of proprietary container formats (`.xp3`, `.arc`, `.dat`, `.int`, `.pak`, `.ykc`). |
| **unrpyc** | [CensoredUsername/unrpyc](https://github.com/CensoredUsername/unrpyc) | MIT | On-Demand Sidecar | Decompiles Ren'Py bytecode (`.rpyc`) into editable `.rpy` script files. |
| **rpatool** | [Shizmob/rpatool](https://github.com/Shizmob/rpatool) | Unlicense | On-Demand Sidecar | Unpacks and repacks Ren'Py `.rpa` archive packages. |
| **UnityPy** | [K0lb3/UnityPy](https://github.com/K0lb3/UnityPy) | MIT | On-Demand Sidecar | Extracts, decodes, and repacks Unity `AssetBundles`, `Texture2D`, and text assets. |
| **UberWolf** | [ack7139/UberWolf](https://github.com/ack7139/UberWolf) | MIT | On-Demand Sidecar | Decrypts and rebuilds Wolf RPG 2.x/3.x game archives and databases. |

---

## 5. Game Modding & Texture Injection

| Project | Repository | License | Integration Method | Role in Bunny Translate |
| :--- | :--- | :--- | :--- | :--- |
| **BepInEx** | [BepInEx/BepInEx](https://github.com/BepInEx/BepInEx) | LGPL-2.1 | On-Demand Sidecar | Standard modding runtime for Unity/.NET games. Allows zero-modification runtime hot-swapping of character textures and 3D skins without modifying original files. |
| **LibreSprite** | [LibreSprite/LibreSprite](https://github.com/LibreSprite/LibreSprite) | GPL-2.0 | Tool Reference | Open-source sprite engine; used as reference for automated sprite sheet slicing, cell grid math, and frame alignment. |

---

## 6. Zero-Bloat On-Demand Strategy
To maintain the core rule of **zero bloat and <70 MB idle RAM**:
1. **Core Application**: Ships with only the native Rust backend, Svelte UI, and `adblock-rust` compiled into a single clean executable.
2. **Sidecar Runtimes**: Stored in a remote manifest; downloaded only when the user explicitly requests an operation on a matching game engine or offline task.


---

## 7. Model & Sprite Inspection Toolkit (Finalized)

The following toolkit represents the complete, sufficient foundation for **Module D (Character Skin & Sprite Modder)**:

| Target Domain | Tool / Methodology | Purpose |
| :--- | :--- | :--- |
| **Reverse Engineering Engine** | **REA (`rea-agents@6.9.0`) + Ghidra 12.2** | Shipped binary analysis, PE resources extraction, and asset catalog inspection. |
| **2D Sprite Profiling** | **AutoSpriteSlicer / Alpha Contour Analysis** | Reads transparency channel; calculates Greatest Common Divisor (GCD) to determine exact cell dimensions ($W_{\text{cell}} \times H_{\text{cell}}$) and ground pivots. |
| **Unity 3D Models & Textures** | **AssetStudio / UnityPy** | Extracts 3D meshes, skeleton hierarchies, local bounding boxes ($X_{\text{width}}, Y_{\text{height}}, Z_{\text{depth}}$), and UV texture maps ($2048 \times 2048$). |
| **3D Mesh Geometry & Conformance**| **trimesh / tobj** | Verifies scale conformance and UV island layout before injecting Tripo 3D / Meshy AI assets. |
