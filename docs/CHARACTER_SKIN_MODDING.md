# Bunny Translate - Automated Character Skin & Sprite Modding Specification

## 1. Vision & Purpose
Most players who want custom character skins or custom sprites in their games lack the technical knowledge of modding tools, asset unpacking, sprite sheet alignment, or 3D rigging.
Bunny Translate introduces an **Automated Skin Modding Pipeline** that allows a user to:
1. Point to any installed game or asset folder.
2. Provide a single reference image, prompt, or character concept.
3. Automatically profile the original game's asset format (dimensions, sprite grids, UV maps).
4. Generate conforming replacements using connected AI generative engines (Tripo 3D, Meshy AI, 2D sprite generators).
5. Inject the new assets seamlessly with 1-click backup and restore.

---

## 2. 2D Sprite Modding Pipeline

### Step 1: Automated Asset Profiling & Reverse Engineering
When a user selects a character or sprite sheet in a 2D game:
- **Dimension & Grid Math Extraction**:
  - Total Image Dimensions: $W_{\text{total}} \times H_{\text{total}}$
  - Cell Grid Count: $C$ columns $\times$ $R$ rows
  - Single Frame Cell Dimensions: $W_{\text{cell}} = \frac{W_{\text{total}}}{C}, \quad H_{\text{cell}} = \frac{H_{\text{total}}}{R}$
  - Example (RPG Maker MV/MZ Character Sheet):
    - 8 characters on a $12 \times 8$ grid, sheet size $576 \times 384$ px.
    - Each single character block is $3 \times 4$ frames:
      - 3 walking frames per direction (Down, Left, Right, Up).
      - Single cell size: $48 \times 48$ px.
- **Color Depth & Alpha Profiling**:
  - Detect color model: RGBA (32-bit), Indexed 8-bit palette (e.g. Wolf RPG / legacy VN assets), or colorkey transparency (e.g. magenta `#FF00FF`).
  - Compute transparency mask bounding box to identify anchor points (e.g., feet ground line, center of mass).

### Step 2: Generation Instruction Synthesis
Bunny Translate constructs structured prompts and parameter constraints for connected image generation APIs:
- **Anchor & Silhouette Constraint**:
  - Preserve exact bounding dimensions ($W_{\text{cell}}, H_{\text{cell}}$).
  - Explicit direction sequence (Frame 0: Step Left, Frame 1: Neutral Standing, Frame 2: Step Right).
  - Transparent background (`RGBA` with alpha = 0).
- **Style Harmonization**:
  - Sample color palette from existing game assets.
  - Apply pixel-art scaling or smoothing filters if required by the target engine.

### Step 3: Conformance & Asset Injection
- **Post-Processing Conformance**:
  - Quantize resolution to exact original grid cell boundaries.
  - Apply color palette or dithering if target format is indexed.
  - Re-pack individual frame generations into the exact sheet layout ($W_{\text{total}} \times H_{\text{total}}$).
- **Zero-Destruction Backup**:
  - Rename original asset: `[filename].original.bak`.
  - Write new asset in place: `[filename].png` (or format required by the engine).
  - Store hash in local SQLite database for instant 1-click restore.

---

## 3. 3D Character Model & Skin Pipeline

### Step 1: Mesh & Texture Inspection
- **Model Topology & Format Detection**:
  - Formats: `.gltf` / `.glb`, `.obj`, `.fbx`, or engine-specific bundles (Unity `.assetbundle`, Unreal `.pak`, Godot `.pck`).
  - Extract UV Map Layout ($1024 \times 1024$, $2048 \times 2048$, $4096 \times 4096$).
  - Measure 3D Bounding Box: $X_{\text{width}}, Y_{\text{depth}}, Z_{\text{height}}$ and skeleton bone hierarchy if rigged.

### Step 2: AI Generation via Tripo 3D / Meshy AI APIs
- **API Connectivity**:
  - Direct user-configured API key integration (BYOK).
  - Task submission:
    - **Texture Retexturing Mode** (Safe / High Compatibility): Retains original 3D geometry and bone rig; sends diffuse/albedo texture + reference prompt to Meshy/Tripo AI texture generator.
    - **Full Mesh Generation Mode**: Generates full 3D model from 2D reference image $\rightarrow$ outputs `.glb` $\rightarrow$ automatically conforms bounding scale and origin to match original target model.

### Step 3: Injection & Shading Alignment
- Re-bake diffuse / normal / roughness maps into original engine material channels.
- Replace asset in mod directory (e.g., Unity mod loader folder or engine override path).

---

## 4. Architecture Implementation in Bunny Translate

```
[ User Input ] (Image / Prompt + Game Directory)
      │
      ▼
[ Asset Profiler (Rust rt_core) ]
  ├── Image Header & Dimension Inspector (image-rs)
  ├── Alpha Bounding Box & Grid Detector
  └── Format Classifier (2D Sprite Sheet / 3D Texture / Live2D Model)
      │
      ▼
[ AI Dispatcher (BYOK Service) ]
  ├── 2D Pipeline: Prompt Constructor + Transparent Sheet Re-assembler
  └── 3D Pipeline: Meshy AI / Tripo 3D REST API Client
      │
      ▼
[ Safe Modding Manager ]
  ├── Original Backup: [asset].original.bak
  ├── Asset Conformance (Resize, Quantize, Re-pack)
  └── In-Game Hot Swap & Restore Tracker
```


---

## 5. The "Skin-to-Original" Rigging Philosophy (ADR-008)

### Core Principle
Rather than attempting to generate unrigged 3D meshes from scratch that lack skeleton bones, **Bunny Translate reuses the original game character's native rig (skeleton and bone hierarchy) as the master armature**.

```
[ Original Game Character ]
  ├── Master Skeleton / Rig (Bones: Hips, Spine, Arms, Legs) -> KEPT 100% INTACT
  ├── Game Animations (Walk, Run, Jump, Combat)               -> KEPT 100% INTACT
  └── Physics & Hitboxes                                      -> KEPT 100% INTACT
                           │
                           ▼
[ AI Texture & Skin Dispatcher (Meshy AI / Tripo 3D) ]
  ├── User Prompt / Reference Image
  ├── Injects UV Texture Map directly onto original 3D mesh (text-to-texture)
  └── Bakes matching PBR channels (Albedo, Normal, Roughness)
                           │
                           ▼
[ Result: 100% Stable Custom Character ]
  • Plays with all native game animations without glitches or T-pose freezes.
  • Zero bone rigging knowledge required by the player.
  • 1-Click zero-destruction restore via `.bak` backups.
