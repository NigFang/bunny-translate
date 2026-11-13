/**
 * Bunny Translate - 2D Sprite Grid Profiler & Auto-Detector
 * 
 * Automatically detects grid dimensions, character counts, frame rates,
 * and extracts bounding blocks for individual character replacements.
 */

class SpriteGridDetector {
  constructor() {
    // Known Engine Signature Presets
    this.presets = [
      {
        name: "RPG Maker MV/MZ (8 Characters)",
        width: 576,
        height: 384,
        cols: 12,
        rows: 8,
        charsX: 4,
        charsY: 2,
        framesPerDir: 3,
        cellW: 48,
        cellH: 48
      },
      {
        name: "RPG Maker MV/MZ (Single Character - $ prefix)",
        cols: 3,
        rows: 4,
        charsX: 1,
        charsY: 1,
        framesPerDir: 3,
        cellRatio: 0.75 // W/H
      },
      {
        name: "RPG Maker XP (Single Character)",
        cols: 4,
        rows: 4,
        charsX: 1,
        charsY: 1,
        framesPerDir: 4
      },
      {
        name: "Wolf RPG (3-Frame Standard)",
        cols: 3,
        rows: 4,
        charsX: 1,
        charsY: 1,
        framesPerDir: 3
      },
      {
        name: "Wolf RPG (5-Frame Extended)",
        cols: 5,
        rows: 4,
        charsX: 1,
        charsY: 1,
        framesPerDir: 5
      }
    ];
  }

  /**
   * Analyzes an image's dimensions and filename to determine its sprite grid layout.
   * @param {number} width Total image width in px
   * @param {number} height Total image height in px
   * @param {string} [filename=""] Optional filename to check engine prefixes (e.g., '$' or '!')
   * @returns {Object} Detected grid profile
   */
  detectProfile(width, height, filename = "") {
    // 1. Check exact preset match (e.g. 576x384 MV/MZ)
    const exactMatch = this.presets.find(p => p.width === width && p.height === height);
    if (exactMatch) {
      return {
        isPreset: true,
        engine: exactMatch.name,
        confidence: 0.99,
        cellWidth: exactMatch.cellW,
        cellHeight: exactMatch.cellH,
        totalCols: exactMatch.cols,
        totalRows: exactMatch.rows,
        characterCount: exactMatch.charsX * exactMatch.charsY,
        charsX: exactMatch.charsX,
        charsY: exactMatch.charsY,
        framesPerDirection: exactMatch.framesPerDir
      };
    }

    // 2. Check filename prefix convention (e.g. '$' indicates single 3x4 character in RPG Maker)
    const isSingleCharPrefix = filename.startsWith("$");
    if (isSingleCharPrefix) {
      return {
        isPreset: true,
        engine: "RPG Maker Single Character ($ prefix)",
        confidence: 0.95,
        cellWidth: Math.floor(width / 3),
        cellHeight: Math.floor(height / 4),
        totalCols: 3,
        totalRows: 4,
        characterCount: 1,
        charsX: 1,
        charsY: 1,
        framesPerDirection: 3
      };
    }

    // 3. Fallback Heuristic Grid Deduction (Generic Indie Games)
    // Most 2D walk cycles have 4 directional rows (Down, Left, Right, Up)
    const estimatedRows = 4;
    const estimatedCellH = Math.floor(height / estimatedRows);

    // Common column candidates: 3 frames (standard), 4 frames (XP/retro), 6 frames (smooth run), 8 frames
    const candidateCols = [3, 4, 6, 8, 12];
    let bestCols = 3;
    let minRemainder = Infinity;

    for (const c of candidateCols) {
      const rem = width % c;
      if (rem < minRemainder) {
        minRemainder = rem;
        bestCols = c;
      }
    }

    const estimatedCellW = Math.floor(width / bestCols);
    const charsX = bestCols === 12 ? 4 : 1;
    const charsY = height >= estimatedCellH * 8 ? 2 : 1;

    return {
      isPreset: false,
      engine: "Custom / Indie Game 2D Sheet",
      confidence: 0.85,
      cellWidth: estimatedCellW,
      cellHeight: estimatedCellH,
      totalCols: bestCols,
      totalRows: estimatedRows * charsY,
      characterCount: charsX * charsY,
      charsX,
      charsY,
      framesPerDirection: Math.floor(bestCols / charsX)
    };
  }

  /**
   * Calculates the exact bounding pixel coordinates of a character in a multi-character sheet.
   * @param {number} charIndex 0-based character index (e.g. 0 to 7 in an 8-character sheet)
   * @param {Object} profile Detected profile from detectProfile()
   * @returns {{x: number, y: number, width: number, height: number}} Pixel bounding box
   */
  getCharacterBounds(charIndex, profile) {
    const colIndex = charIndex % profile.charsX;
    const rowIndex = Math.floor(charIndex / profile.charsX);

    const blockWidth = profile.framesPerDirection * profile.cellWidth;
    const blockHeight = 4 * profile.cellHeight; // 4 directions per character

    return {
      x: colIndex * blockWidth,
      y: rowIndex * blockHeight,
      width: blockWidth,
      height: blockHeight
    };
  }
}

if (typeof module !== "undefined" && module.exports) {
  module.exports = { SpriteGridDetector };
}
