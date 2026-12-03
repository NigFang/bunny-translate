/**
 * Localization Catalogs Adapter: Gettext (.po), JSON key-value/nested objects, and CSV tables.
 * Ideal for half-translated VNs and developer localization pipelines.
 */

const fs = require('node:fs');
const path = require('node:path');
const { classifyTranslationUnit } = require('../core/language');
const { listFilesShallow } = require('../core/detector');

function parsePoEntries(relPath, content, { sourceLang, targetLang }) {
  const blocks = content.split(/\r?\n\s*\r?\n/);
  const units = [];

  blocks.forEach((block, bIdx) => {
    const idMatch = block.match(/^msgid\s+((?:"(?:[^"\\]|\\.)*"\s*\n?)+)/m);
    const strMatch = block.match(/^msgstr\s+((?:"(?:[^"\\]|\\.)*"\s*\n?)+)/m);
    if (!idMatch || !strMatch) return;

    const joinQuoted = (q) => q
      .match(/"((?:[^"\\]|\\.)*)"/g)
      ?.map((s) => s.slice(1, -1).replace(/\\n/g, '\n').replace(/\\"/g, '"').replace(/\\\\/g, '\\'))
      .join('') || '';

    const msgid = joinQuoted(idMatch[1]);
    const msgstr = joinQuoted(strMatch[1]);
    if (!msgid) return; // Skip PO header entry

    const cls = classifyTranslationUnit({
      sourceText: msgid,
      existingTarget: msgstr,
      hasSeparateSlot: true,
      sourceLang,
      targetLang
    });

    units.push({
      file_path: relPath,
      unit_key: `po:${bIdx}`,
      unit_type: 'dialogue',
      speaker: '',
      source_text: msgid,
      translated_text: msgstr,
      status: cls.status,
      reason: cls.reason,
      locked: cls.locked,
      metadata: { mode: 'po', blockIndex: bIdx }
    });
  });

  return units;
}

function walkJsonStrings(obj, pathParts, callback) {
  if (typeof obj === 'string') {
    callback(pathParts, obj);
  } else if (Array.isArray(obj)) {
    obj.forEach((item, idx) => walkJsonStrings(item, [...pathParts, idx], callback));
  } else if (obj && typeof obj === 'object') {
    for (const [k, v] of Object.entries(obj)) {
      walkJsonStrings(v, [...pathParts, k], callback);
    }
  }
}

const catalogsAdapter = {
  id: 'catalogs',

  async extractProject({ gameDir, sourceLang = 'auto', targetLang = 'en' }) {
    const files = listFilesShallow(gameDir, 5).filter(
      (f) => ['.po', '.json'].includes(f.ext) && f.name.toLowerCase() !== 'package.json'
    );
    const units = [];

    for (const f of files) {
      const content = fs.readFileSync(f.fullPath, 'utf8');
      if (f.ext === '.po') {
        units.push(...parsePoEntries(f.relPath, content, { sourceLang, targetLang }));
      } else if (f.ext === '.json') {
        let parsed;
        try {
          parsed = JSON.parse(content);
        } catch {
          continue;
        }
        walkJsonStrings(parsed, [], (jsonPath, val) => {
          const keyStr = jsonPath.join('.');
          const cls = classifyTranslationUnit({ sourceText: val, hasSeparateSlot: false, sourceLang, targetLang });
          units.push({
            file_path: f.relPath,
            unit_key: `json:${keyStr}`,
            unit_type: 'dialogue',
            speaker: '',
            source_text: val,
            translated_text: cls.status === 'translated_locked' ? val : '',
            status: cls.status,
            reason: cls.reason,
            locked: cls.locked,
            metadata: { mode: 'json', jsonPath }
          });
        });
      }
    }

    return units;
  },

  async exportProject({ units, sourceDir, outputDir, patchOnly }) {
    if (!patchOnly) {
      fs.cpSync(sourceDir, outputDir, { recursive: true });
    }

    const byFile = new Map();
    for (const u of units) {
      if (!byFile.has(u.file_path)) byFile.set(u.file_path, []);
      byFile.get(u.file_path).push(u);
    }

    let filesWritten = 0;
    for (const [relPath, fileUnits] of byFile.entries()) {
      const srcFile = path.join(sourceDir, relPath);
      const outFile = path.join(outputDir, relPath);
      if (!fs.existsSync(srcFile)) continue;

      if (relPath.toLowerCase().endsWith('.po')) {
        const blocks = fs.readFileSync(srcFile, 'utf8').split(/\r?\n\s*\r?\n/);
        for (const u of fileUnits) {
          if (u.status === 'excluded_code' || u.status === 'translated_locked') continue;
          const text = (u.translated_text || '').trim();
          if (!text) continue;
          const bIdx = u.metadata?.blockIndex;
          if (bIdx >= 0 && bIdx < blocks.length) {
            const escaped = text.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\r?\n/g, '\\n');
            blocks[bIdx] = blocks[bIdx].replace(/^msgstr\s+(?:"(?:[^"\\]|\\.)*"\s*\n?)+/m, `msgstr "${escaped}"`);
          }
        }
        fs.mkdirSync(path.dirname(outFile), { recursive: true });
        fs.writeFileSync(outFile, blocks.join('\n\n'), 'utf8');
        filesWritten++;
      } else if (relPath.toLowerCase().endsWith('.json')) {
        const json = JSON.parse(fs.readFileSync(srcFile, 'utf8'));
        for (const u of fileUnits) {
          if (u.status === 'excluded_code' || u.status === 'translated_locked') continue;
          const text = (u.translated_text || '').trim();
          if (!text) continue;
          const parts = u.metadata?.jsonPath || [];
          let target = json;
          for (let i = 0; i < parts.length - 1; i++) target = target?.[parts[i]];
          if (target && parts.length > 0) target[parts[parts.length - 1]] = text;
        }
        fs.mkdirSync(path.dirname(outFile), { recursive: true });
        fs.writeFileSync(outFile, JSON.stringify(json, null, 2), 'utf8');
        filesWritten++;
      }
    }

    return { filesWritten };
  }
};

module.exports = { catalogsAdapter };
