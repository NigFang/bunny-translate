/**
 * RPG Maker MV / MZ Engine Adapter (www/data/*.json or data/*.json).
 * Groups multi-line 401 Show Text events into complete sentences for natural translation,
 * handles half-translated maps/events, and wraps English dialogue to fit text boxes on export.
 */

const fs = require('node:fs');
const path = require('node:path');
const { classifyTranslationUnit } = require('../core/language');

/**
 * Word-wraps translated text to fit RPG Maker MV/MZ message boxes (~48 chars/line).
 */
function wordWrapForRpgMaker(text, maxChars = 48) {
  const paragraphs = String(text || '').split(/\r?\n/);
  const resultLines = [];

  for (const para of paragraphs) {
    if (para.length <= maxChars) {
      resultLines.push(para);
      continue;
    }
    const words = para.split(/\s+/);
    let current = '';
    for (const word of words) {
      if (!current) {
        current = word;
      } else if (current.length + 1 + word.length <= maxChars) {
        current += ' ' + word;
      } else {
        resultLines.push(current);
        current = word;
      }
    }
    if (current) resultLines.push(current);
  }
  return resultLines.length > 0 ? resultLines : [''];
}

function extractCommandList({ relPath, prefixKey, commands, units, sourceLang, targetLang }) {
  if (!Array.isArray(commands)) return;
  let currentSpeaker = '';

  for (let i = 0; i < commands.length; i++) {
    const cmd = commands[i];
    if (!cmd) continue;

    // Code 101: Show Text header (in MZ, parameters[4] holds Speaker Name)
    if (cmd.code === 101 && Array.isArray(cmd.parameters)) {
      currentSpeaker = typeof cmd.parameters[4] === 'string' ? cmd.parameters[4] : '';
      continue;
    }

    // Group consecutive Code 401 (Show Text) or 405 (Scrolling Text) lines together!
    if ((cmd.code === 401 || cmd.code === 405) && Array.isArray(cmd.parameters) && typeof cmd.parameters[0] === 'string') {
      const startIdx = i;
      const groupLines = [];
      const targetCode = cmd.code;
      while (i < commands.length && commands[i]?.code === targetCode && typeof commands[i]?.parameters?.[0] === 'string') {
        groupLines.push(commands[i].parameters[0]);
        i++;
      }
      i--; // Step back so outer loop increments cleanly

      const joined = groupLines.join('\n');
      const cls = classifyTranslationUnit({ sourceText: joined, hasSeparateSlot: false, sourceLang, targetLang });

      units.push({
        file_path: relPath,
        unit_key: `${prefixKey}:cmd:${startIdx}-${i}`,
        unit_type: 'dialogue',
        speaker: currentSpeaker,
        source_text: joined,
        translated_text: cls.status === 'translated_locked' ? joined : '',
        status: cls.status,
        reason: cls.reason,
        locked: cls.locked,
        metadata: {
          mode: 'event_block',
          prefixKey,
          startIdx,
          endIdx: i,
          code: targetCode
        }
      });
      continue;
    }

    // Code 102: Show Choices (parameters[0] is string array)
    if (cmd.code === 102 && Array.isArray(cmd.parameters) && Array.isArray(cmd.parameters[0])) {
      cmd.parameters[0].forEach((choiceText, cIdx) => {
        if (typeof choiceText !== 'string') return;
        const cls = classifyTranslationUnit({ sourceText: choiceText, hasSeparateSlot: false, sourceLang, targetLang });
        units.push({
          file_path: relPath,
          unit_key: `${prefixKey}:choice:${i}:${cIdx}`,
          unit_type: 'choice',
          speaker: '',
          source_text: choiceText,
          translated_text: cls.status === 'translated_locked' ? choiceText : '',
          status: cls.status,
          reason: cls.reason,
          locked: cls.locked,
          metadata: {
            mode: 'event_choice',
            prefixKey,
            cmdIdx: i,
            choiceIdx: cIdx
          }
        });
      });
    }
  }
}

const DB_FILES_FIELDS = {
  'Actors.json': ['name', 'nickname', 'profile'],
  'Classes.json': ['name'],
  'Skills.json': ['name', 'description', 'message1', 'message2'],
  'Items.json': ['name', 'description'],
  'Weapons.json': ['name', 'description'],
  'Armors.json': ['name', 'description'],
  'Enemies.json': ['name'],
  'States.json': ['name', 'message1', 'message2', 'message3', 'message4']
};

const rpgmakerAdapter = {
  id: 'rpgmaker',

  async extractProject({ gameDir, sourceLang = 'auto', targetLang = 'en' }) {
    const dataDir = fs.existsSync(path.join(gameDir, 'www', 'data', 'System.json'))
      ? path.join(gameDir, 'www', 'data')
      : path.join(gameDir, 'data');

    if (!fs.existsSync(dataDir)) return [];

    const files = fs.readdirSync(dataDir).filter((f) => f.toLowerCase().endsWith('.json'));
    const units = [];

    for (const fileName of files) {
      const fullPath = path.join(dataDir, fileName);
      const relPath = path.relative(gameDir, fullPath).replace(/\\/g, '/');
      let json;
      try {
        json = JSON.parse(fs.readFileSync(fullPath, 'utf8'));
      } catch {
        continue;
      }

      // MapXXX.json
      if (/^Map\d+\.json$/i.test(fileName) && json?.events) {
        if (typeof json.displayName === 'string' && json.displayName.trim()) {
          const cls = classifyTranslationUnit({ sourceText: json.displayName, hasSeparateSlot: false, sourceLang, targetLang });
          units.push({
            file_path: relPath,
            unit_key: 'map:displayName',
            unit_type: 'ui',
            speaker: '',
            source_text: json.displayName,
            translated_text: cls.status === 'translated_locked' ? json.displayName : '',
            status: cls.status,
            reason: cls.reason,
            locked: cls.locked,
            metadata: { mode: 'map_display_name' }
          });
        }

        json.events.forEach((ev, evIdx) => {
          if (!ev || !Array.isArray(ev.pages)) return;
          ev.pages.forEach((page, pageIdx) => {
            extractCommandList({
              relPath,
              prefixKey: `ev:${evIdx}:p:${pageIdx}`,
              commands: page?.list,
              units,
              sourceLang,
              targetLang
            });
          });
        });
        continue;
      }

      // CommonEvents.json & Troops.json
      if (fileName === 'CommonEvents.json' && Array.isArray(json)) {
        json.forEach((ce, idx) => {
          if (ce?.list) {
            extractCommandList({ relPath, prefixKey: `ce:${idx}`, commands: ce.list, units, sourceLang, targetLang });
          }
        });
        continue;
      }
      if (fileName === 'Troops.json' && Array.isArray(json)) {
        json.forEach((tr, tIdx) => {
          if (Array.isArray(tr?.pages)) {
            tr.pages.forEach((page, pIdx) => {
              extractCommandList({ relPath, prefixKey: `tr:${tIdx}:p:${pIdx}`, commands: page?.list, units, sourceLang, targetLang });
            });
          }
        });
        continue;
      }

      // Database arrays (Actors, Items, Skills, etc.)
      if (DB_FILES_FIELDS[fileName] && Array.isArray(json)) {
        const fields = DB_FILES_FIELDS[fileName];
        json.forEach((entry, idx) => {
          if (!entry) return;
          for (const field of fields) {
            const val = entry[field];
            if (typeof val !== 'string' || !val.trim()) continue;
            const cls = classifyTranslationUnit({ sourceText: val, hasSeparateSlot: false, sourceLang, targetLang });
            units.push({
              file_path: relPath,
              unit_key: `db:${idx}:${field}`,
              unit_type: field === 'name' ? 'speaker' : 'database',
              speaker: '',
              source_text: val,
              translated_text: cls.status === 'translated_locked' ? val : '',
              status: cls.status,
              reason: cls.reason,
              locked: cls.locked,
              metadata: { mode: 'db_field', entryIdx: idx, field }
            });
          }
        });
        continue;
      }

      // System.json (gameTitle & terms.messages / commands)
      if (fileName === 'System.json' && json) {
        if (typeof json.gameTitle === 'string' && json.gameTitle.trim()) {
          const cls = classifyTranslationUnit({ sourceText: json.gameTitle, hasSeparateSlot: false, sourceLang, targetLang });
          units.push({
            file_path: relPath,
            unit_key: 'sys:gameTitle',
            unit_type: 'ui',
            speaker: '',
            source_text: json.gameTitle,
            translated_text: cls.status === 'translated_locked' ? json.gameTitle : '',
            status: cls.status,
            reason: cls.reason,
            locked: cls.locked,
            metadata: { mode: 'system_title' }
          });
        }
        if (json.terms?.commands && Array.isArray(json.terms.commands)) {
          json.terms.commands.forEach((term, tIdx) => {
            if (typeof term !== 'string' || !term.trim()) return;
            const cls = classifyTranslationUnit({ sourceText: term, hasSeparateSlot: false, sourceLang, targetLang });
            units.push({
              file_path: relPath,
              unit_key: `sys:cmd:${tIdx}`,
              unit_type: 'ui',
              speaker: '',
              source_text: term,
              translated_text: cls.status === 'translated_locked' ? term : '',
              status: cls.status,
              reason: cls.reason,
              locked: cls.locked,
              metadata: { mode: 'system_command', idx: tIdx }
            });
          });
        }
        if (json.terms?.messages && typeof json.terms.messages === 'object') {
          for (const [mKey, mVal] of Object.entries(json.terms.messages)) {
            if (typeof mVal !== 'string' || !mVal.trim()) continue;
            const cls = classifyTranslationUnit({ sourceText: mVal, hasSeparateSlot: false, sourceLang, targetLang });
            units.push({
              file_path: relPath,
              unit_key: `sys:msg:${mKey}`,
              unit_type: 'ui',
              speaker: '',
              source_text: mVal,
              translated_text: cls.status === 'translated_locked' ? mVal : '',
              status: cls.status,
              reason: cls.reason,
              locked: cls.locked,
              metadata: { mode: 'system_message', key: mKey }
            });
          }
        }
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

      const json = JSON.parse(fs.readFileSync(srcFile, 'utf8'));

      // Sort event blocks descending by startIdx so splice offsets stay exact!
      const sortedUnits = [...fileUnits].sort((a, b) => (b.metadata?.startIdx ?? 0) - (a.metadata?.startIdx ?? 0));

      for (const u of sortedUnits) {
        if (u.status === 'excluded_code' || u.status === 'translated_locked') continue;
        const text = (u.translated_text || '').trim();
        if (!text) continue;

        const m = u.metadata || {};
        if (m.mode === 'map_display_name') {
          json.displayName = text;
        } else if (m.mode === 'db_field' && json[m.entryIdx]) {
          json[m.entryIdx][m.field] = text;
        } else if (m.mode === 'system_title') {
          json.gameTitle = text;
        } else if (m.mode === 'system_command' && json.terms?.commands) {
          json.terms.commands[m.idx] = text;
        } else if (m.mode === 'system_message' && json.terms?.messages) {
          json.terms.messages[m.key] = text;
        } else if (m.mode === 'event_choice' || m.mode === 'event_block') {
          const parts = m.prefixKey.split(':');
          let list = null;
          if (parts[0] === 'ev') list = json.events?.[Number(parts[1])]?.pages?.[Number(parts[3])]?.list;
          else if (parts[0] === 'ce') list = json[Number(parts[1])]?.list;
          else if (parts[0] === 'tr') list = json[Number(parts[1])]?.pages?.[Number(parts[3])]?.list;

          if (!Array.isArray(list)) continue;

          if (m.mode === 'event_choice') {
            const cmd = list[m.cmdIdx];
            if (cmd?.parameters?.[0]) {
              cmd.parameters[0][m.choiceIdx] = text;
            }
          } else if (m.mode === 'event_block') {
            const wrapped = wordWrapForRpgMaker(text, 48);
            const indent = list[m.startIdx]?.indent || 0;
            const replacementCmds = wrapped.map((lineStr) => ({
              code: m.code,
              indent,
              parameters: [lineStr]
            }));
            list.splice(m.startIdx, m.endIdx - m.startIdx + 1, ...replacementCmds);
          }
        }
      }

      fs.mkdirSync(path.dirname(outFile), { recursive: true });
      fs.writeFileSync(outFile, JSON.stringify(json, null, 2), 'utf8');
      filesWritten++;
    }

    return { filesWritten };
  }
};

module.exports = { rpgmakerAdapter, wordWrapForRpgMaker };
