/**
 * VN Engine Auto-Detector & Directory Scanner.
 * Inspects a game directory without modifying it, identifying the exact VN engine,
 * packed archives, and existing partial translations.
 */

const fs = require('node:fs');
const path = require('node:path');

const SKIP_DIRS = new Set(['node_modules', '.git', 'cache', 'saves', 'log', 'logs', '__pycache__']);

function listFilesShallow(dir, maxDepth = 4) {
  const results = [];
  function walk(current, depth) {
    if (depth > maxDepth) return;
    let entries;
    try {
      entries = fs.readdirSync(current, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const fullPath = path.join(current, entry.name);
      if (entry.isDirectory()) {
        if (!SKIP_DIRS.has(entry.name.toLowerCase())) {
          walk(fullPath, depth + 1);
        }
      } else {
        results.push({
          fullPath,
          relPath: path.relative(dir, fullPath).replace(/\\/g, '/'),
          name: entry.name,
          ext: path.extname(entry.name).toLowerCase()
        });
      }
    }
  }
  walk(dir, 0);
  return results;
}

/**
 * Detects VN engine type, data root, existing tl/ languages, and packed archives.
 * @param {string} gameDir
 */
function detectVNEngine(gameDir) {
  if (!gameDir || !fs.existsSync(gameDir)) {
    throw new Error(`Directory does not exist: ${gameDir}`);
  }

  const stat = fs.statSync(gameDir);
  if (!stat.isDirectory()) {
    throw new Error(`Path must be a game directory, not a file: ${gameDir}`);
  }

  const files = listFilesShallow(gameDir, 5);
  const notes = [];
  const exts = new Set(files.map((f) => f.ext));
  const relSet = new Set(files.map((f) => f.relPath.toLowerCase()));

  // 1. Ren'Py Detection
  const hasRenpyFolder = fs.existsSync(path.join(gameDir, 'game')) || files.some((f) => f.relPath.toLowerCase().startsWith('renpy/'));
  const rpyFiles = files.filter((f) => f.ext === '.rpy');
  const rpycFiles = files.filter((f) => f.ext === '.rpyc');
  const rpaFiles = files.filter((f) => f.ext === '.rpa');

  if (hasRenpyFolder || rpyFiles.length > 0 || rpycFiles.length > 0 || rpaFiles.length > 0) {
    const tlDir = path.join(gameDir, 'game', 'tl');
    const existingTlLangs = fs.existsSync(tlDir)
      ? fs.readdirSync(tlDir, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name)
      : [];

    if (rpaFiles.length > 0) {
      notes.push(`Found ${rpaFiles.length} .rpa archive(s): pure-Node RPA v2/v3 reader can inspect/extract embedded scripts.`);
    }
    if (rpycFiles.length > 0 && rpyFiles.length === 0) {
      notes.push(`Game ships ${rpycFiles.length} compiled .rpyc file(s) without source .rpy. Configure optional unrpyc sidecar or live hook if needed.`);
    }
    if (existingTlLangs.length > 0) {
      notes.push(`Detected partial/existing translation folder(s): game/tl/${existingTlLangs.join(', ')}.`);
    }

    return {
      engine: 'renpy',
      engineLabel: "Ren'Py Visual Novel",
      dataRoot: fs.existsSync(path.join(gameDir, 'game')) ? path.join(gameDir, 'game') : gameDir,
      existingTlLangs,
      packedArchives: [...rpaFiles.map((f) => f.relPath), ...rpycFiles.map((f) => f.relPath)],
      notes
    };
  }

  // 2. RPG Maker MV / MZ Detection
  const mvDataDir = path.join(gameDir, 'www', 'data');
  const mzDataDir = path.join(gameDir, 'data');
  if (fs.existsSync(path.join(mvDataDir, 'System.json'))) {
    return {
      engine: 'rpgmaker_mv',
      engineLabel: 'RPG Maker MV',
      dataRoot: mvDataDir,
      packedArchives: [],
      notes: ['Detected www/data/System.json (RPG Maker MV JSON project).']
    };
  }
  if (fs.existsSync(path.join(mzDataDir, 'System.json'))) {
    return {
      engine: 'rpgmaker_mz',
      engineLabel: 'RPG Maker MZ',
      dataRoot: mzDataDir,
      packedArchives: [],
      notes: ['Detected data/System.json (RPG Maker MZ JSON project).']
    };
  }

  // 3. Kirikiri / KAG / TyranoScript Detection
  const ksFiles = files.filter((f) => f.ext === '.ks');
  const xp3Files = files.filter((f) => f.ext === '.xp3');
  const isTyrano = relSet.has('tyrano/tyrano.js') || files.some((f) => f.relPath.toLowerCase().includes('tyrano/tyrano.js'));

  if (ksFiles.length > 0 || xp3Files.length > 0 || isTyrano) {
    if (xp3Files.length > 0 && ksFiles.length === 0) {
      notes.push(`Detected ${xp3Files.length} packed .xp3 archive(s). Unpack via GARbro/xp3 sidecar or use live dialogue hook.`);
    }
    if (isTyrano) {
      notes.push('Detected TyranoScript / TyranoBuilder .ks scenario files.');
    }
    return {
      engine: 'kirikiri',
      engineLabel: isTyrano ? 'TyranoScript / TyranoBuilder' : 'Kirikiri / KAG',
      dataRoot: gameDir,
      packedArchives: xp3Files.map((f) => f.relPath),
      notes
    };
  }

  // 4. Wolf RPG / RPG Maker XP-VX-Ace / Unity / Godot Notices
  if (exts.has('.wolf') || fs.existsSync(path.join(gameDir, 'Data', 'BasicData'))) {
    const wolfs = files.filter((f) => f.ext === '.wolf').map((f) => f.relPath);
    notes.push('Detected Wolf RPG Editor. Packed .wolf files require UberWolfCli sidecar unpack & rebuild.');
    return {
      engine: 'wolfrpg_notice',
      engineLabel: 'Wolf RPG Editor (Sidecar Required)',
      dataRoot: gameDir,
      packedArchives: wolfs,
      notes
    };
  }

  if (exts.has('.rgssad') || exts.has('.rgss2a') || exts.has('.rgss3a') || exts.has('.rxdata') || exts.has('.rvdata') || exts.has('.rvdata2')) {
    notes.push('Detected RPG Maker XP/VX/Ace (Ruby Marshal). Loose JSON/PO catalogs (if any) will be scanned; .rxdata/.rgss* require Ruby Marshal sidecar.');
  }

  // 5. Generic Localization Catalogs (.po, JSON, CSV)
  const poFiles = files.filter((f) => f.ext === '.po');
  const jsonFiles = files.filter((f) => f.ext === '.json' && f.name.toLowerCase() !== 'package.json');
  const csvFiles = files.filter((f) => f.ext === '.csv');

  if (poFiles.length > 0 || jsonFiles.length > 0 || csvFiles.length > 0) {
    notes.push(`Detected ${poFiles.length} .po, ${jsonFiles.length} .json, ${csvFiles.length} .csv localization file(s).`);
    return {
      engine: 'catalogs',
      engineLabel: 'VN Localization Catalogs (PO / JSON / CSV)',
      dataRoot: gameDir,
      packedArchives: [],
      notes
    };
  }

  throw new Error(`No supported VN scripts or localization files found in "${gameDir}". Check if files are inside a subfolder or packed archive (.xp3/.wolf/.pak).`);
}

module.exports = {
  detectVNEngine,
  listFilesShallow
};
