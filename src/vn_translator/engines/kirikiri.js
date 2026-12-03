/**
 * Kirikiri / KAG & TyranoScript (.ks scenario) Adapter.
 * Handles UTF-8, UTF-16LE BOM, and Shift-JIS scenarios automatically.
 * Masks KAG tags ([l], [r], [ruby], etc.) and skips pure @command / *label / ;comment lines.
 */

const fs = require('node:fs');
const path = require('node:path');
const { classifyTranslationUnit } = require('../core/language');
const { listFilesShallow } = require('../core/detector');

function decodeScenarioBuffer(buf) {
  if (buf.length >= 2 && buf[0] === 0xff && buf[1] === 0xfe) {
    return { encoding: 'utf-16le', text: new TextDecoder('utf-16le').decode(buf.slice(2)) };
  }
  if (buf.length >= 3 && buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf) {
    return { encoding: 'utf8', text: buf.slice(3).toString('utf8') };
  }

  // Try strict UTF-8; fall back to Shift-JIS if invalid UTF-8 sequences appear
  try {
    const strict = new TextDecoder('utf-8', { fatal: true }).decode(buf);
    return { encoding: 'utf8', text: strict };
  } catch {
    return { encoding: 'shift_jis', text: new TextDecoder('shift_jis').decode(buf) };
  }
}

const kirikiriAdapter = {
  id: 'kirikiri',

  async extractProject({ gameDir, sourceLang = 'auto', targetLang = 'en' }) {
    const ksFiles = listFilesShallow(gameDir, 5).filter((f) => f.ext === '.ks');
    const units = [];

    for (const f of ksFiles) {
      const buf = fs.readFileSync(f.fullPath);
      const { encoding, text } = decodeScenarioBuffer(buf);
      const lines = text.split(/\r?\n/);
      let currentSpeaker = '';

      for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        const trimmed = line.trim();
        if (!trimmed || trimmed.startsWith(';') || trimmed.startsWith('*') || trimmed.startsWith('@')) {
          continue;
        }

        // TyranoScript speaker marker line: #Sakura or #
        if (trimmed.startsWith('#')) {
          const spk = trimmed.slice(1).trim();
          currentSpeaker = spk;
          if (spk) {
            const cls = classifyTranslationUnit({ sourceText: spk, hasSeparateSlot: false, sourceLang, targetLang });
            units.push({
              file_path: f.relPath,
              unit_key: `ks_spk:${i}`,
              unit_type: 'speaker',
              speaker: spk,
              source_text: spk,
              translated_text: cls.status === 'translated_locked' ? spk : '',
              status: cls.status,
              reason: cls.reason,
              locked: cls.locked,
              metadata: { mode: 'ks_speaker', lineIndex: i, encoding }
            });
          }
          continue;
        }

        // Skip lines that consist strictly of [command] blocks with no prose
        const strippedTags = trimmed.replace(/\[[^\]]+\]/g, '').trim();
        if (!strippedTags) continue;

        const cls = classifyTranslationUnit({ sourceText: trimmed, hasSeparateSlot: false, sourceLang, targetLang });
        units.push({
          file_path: f.relPath,
          unit_key: `ks_line:${i}`,
          unit_type: 'dialogue',
          speaker: currentSpeaker,
          source_text: trimmed,
          translated_text: cls.status === 'translated_locked' ? trimmed : '',
          status: cls.status,
          reason: cls.reason,
          locked: cls.locked,
          metadata: { mode: 'ks_line', lineIndex: i, encoding }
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

      const { text } = decodeScenarioBuffer(fs.readFileSync(srcFile));
      const lines = text.split(/\r?\n/);

      for (const u of fileUnits) {
        if (u.status === 'excluded_code' || u.status === 'translated_locked') continue;
        const translated = (u.translated_text || '').trim();
        if (!translated) continue;

        const idx = u.metadata?.lineIndex;
        if (idx >= 0 && idx < lines.length) {
          lines[idx] = u.metadata.mode === 'ks_speaker' ? `#${translated}` : translated;
        }
      }

      fs.mkdirSync(path.dirname(outFile), { recursive: true });
      // Export UTF-8 with BOM so Kirikiri/Tyrano reliably renders international glyphs
      fs.writeFileSync(outFile, '\uFEFF' + lines.join('\n'), 'utf8');
      filesWritten++;
    }

    return { filesWritten };
  }
};

module.exports = { kirikiriAdapter, decodeScenarioBuffer };
