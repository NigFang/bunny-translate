/**
 * Ren'Py Engine Adapter (.rpy, game/tl/<lang>/ half-translated blocks, and pure-Node .rpa v2/v3 reader).
 * Supports completing partial tl/ folders, translating base .rpy scripts, and non-destructive export
 * with both native tl/ updates and source-matched runtime fallback hook.
 */

const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const { classifyTranslationUnit } = require('../core/language');
const { listFilesShallow } = require('../core/detector');

const LANG_FOLDER_MAP = {
  en: 'english',
  es: 'spanish',
  fr: 'french',
  de: 'german',
  pt: 'portuguese',
  id: 'indonesian',
  ja: 'japanese',
  ko: 'korean',
  zh: 'chinese',
  ru: 'russian'
};

function getTargetTlFolderName(targetLang) {
  return LANG_FOLDER_MAP[targetLang] || targetLang || 'english';
}

function unescapeRenpyString(str) {
  return String(str)
    .replace(/\\n/g, '\n')
    .replace(/\\t/g, '\t')
    .replace(/\\"/g, '"')
    .replace(/\\'/g, "'")
    .replace(/\\\\/g, '\\');
}

function escapeRenpyString(str) {
  return String(str)
    .replace(/\\/g, '\\\\')
    .replace(/\r?\n/g, '\\n')
    .replace(/"/g, '\\"');
}

/**
 * Minimal, safe Python Pickle subset decoder for Ren'Py .rpa file indexes (protocols 0-5).
 * Only builds primitives, arrays, tuples, and dicts; executes zero arbitrary code.
 */
function decodeSimplePickle(buf) {
  let pos = 0;
  const stack = [];
  const memo = new Map();
  const MARK = Symbol('MARK');

  function readLine() {
    const nl = buf.indexOf(0x0a, pos);
    const end = nl === -1 ? buf.length : nl;
    const line = buf.slice(pos, end).toString('latin1');
    pos = nl === -1 ? buf.length : nl + 1;
    return line;
  }

  function popMark() {
    const idx = stack.lastIndexOf(MARK);
    if (idx === -1) return [];
    const items = stack.slice(idx + 1);
    stack.length = idx;
    return items;
  }

  while (pos < buf.length) {
    const op = buf[pos++];
    switch (op) {
      case 0x80: // PROTO
        pos += 1;
        break;
      case 0x95: // FRAME (protocol 4+)
        pos += 8;
        break;
      case 0x2e: // '.' STOP
        return stack.pop();
      case 0x28: // '(' MARK
        stack.push(MARK);
        break;
      case 0x7d: // '}' EMPTY_DICT
        stack.push({});
        break;
      case 0x5d: // ']' EMPTY_LIST
        stack.push([]);
        break;
      case 0x29: // ')' EMPTY_TUPLE
        stack.push([]);
        break;
      case 0x4b: // 'K' BININT1
        stack.push(buf.readUInt8(pos));
        pos += 1;
        break;
      case 0x4d: // 'M' BININT2
        stack.push(buf.readUInt16LE(pos));
        pos += 2;
        break;
      case 0x4a: // 'J' BININT
        stack.push(buf.readInt32LE(pos));
        pos += 4;
        break;
      case 0x8a: { // LONG1
        const len = buf.readUInt8(pos);
        pos += 1;
        let val = 0n;
        for (let i = len - 1; i >= 0; i--) {
          val = (val << 8n) | BigInt(buf[pos + i]);
        }
        if (len > 0 && (buf[pos + len - 1] & 0x80)) {
          val -= (1n << BigInt(len * 8));
        }
        pos += len;
        stack.push(Number(val));
        break;
      }
      case 0x49: { // 'I' INT (text)
        stack.push(parseInt(readLine(), 10));
        break;
      }
      case 0x8c: { // SHORT_BINUNICODE
        const len = buf.readUInt8(pos);
        pos += 1;
        stack.push(buf.slice(pos, pos + len).toString('utf8'));
        pos += len;
        break;
      }
      case 0x58: { // 'X' BINUNICODE
        const len = buf.readUInt32LE(pos);
        pos += 4;
        stack.push(buf.slice(pos, pos + len).toString('utf8'));
        pos += len;
        break;
      }
      case 0x8e: { // BINUNICODE8
        const len = Number(buf.readBigUInt64LE(pos));
        pos += 8;
        stack.push(buf.slice(pos, pos + len).toString('utf8'));
        pos += len;
        break;
      }
      case 0x55: { // 'U' SHORT_BINSTRING
        const len = buf.readUInt8(pos);
        pos += 1;
        stack.push(buf.slice(pos, pos + len).toString('latin1'));
        pos += len;
        break;
      }
      case 0x54: { // 'T' BINSTRING
        const len = buf.readInt32LE(pos);
        pos += 4;
        stack.push(buf.slice(pos, pos + len).toString('latin1'));
        pos += len;
        break;
      }
      case 0x43: { // 'C' SHORT_BINBYTES
        const len = buf.readUInt8(pos);
        pos += 1;
        stack.push(buf.slice(pos, pos + len));
        pos += len;
        break;
      }
      case 0x42: { // 'B' BINBYTES
        const len = buf.readUInt32LE(pos);
        pos += 4;
        stack.push(buf.slice(pos, pos + len));
        pos += len;
        break;
      }
      case 0x85: { // TUPLE1
        const a = stack.pop();
        stack.push([a]);
        break;
      }
      case 0x86: { // TUPLE2
        const b = stack.pop();
        const a = stack.pop();
        stack.push([a, b]);
        break;
      }
      case 0x87: { // TUPLE3
        const c = stack.pop();
        const b = stack.pop();
        const a = stack.pop();
        stack.push([a, b, c]);
        break;
      }
      case 0x74: // 't' TUPLE
        stack.push(popMark());
        break;
      case 0x6c: // 'l' LIST
        stack.push(popMark());
        break;
      case 0x61: { // 'a' APPEND
        const v = stack.pop();
        const list = stack[stack.length - 1];
        if (Array.isArray(list)) list.push(v);
        break;
      }
      case 0x65: { // 'e' APPENDS
        const items = popMark();
        const list = stack[stack.length - 1];
        if (Array.isArray(list)) list.push(...items);
        break;
      }
      case 0x73: { // 's' SETITEM
        const v = stack.pop();
        const k = stack.pop();
        const dict = stack[stack.length - 1];
        if (dict && typeof dict === 'object') dict[k] = v;
        break;
      }
      case 0x75: { // 'u' SETITEMS
        const items = popMark();
        const dict = stack[stack.length - 1];
        if (dict && typeof dict === 'object') {
          for (let i = 0; i < items.length; i += 2) {
            dict[items[i]] = items[i + 1];
          }
        }
        break;
      }
      case 0x68: { // 'h' BINGET
        const id = buf.readUInt8(pos);
        pos += 1;
        stack.push(memo.get(id));
        break;
      }
      case 0x6a: { // 'j' LONG_BINGET
        const id = buf.readUInt32LE(pos);
        pos += 4;
        stack.push(memo.get(id));
        break;
      }
      case 0x71: { // 'q' BINPUT
        const id = buf.readUInt8(pos);
        pos += 1;
        memo.set(id, stack[stack.length - 1]);
        break;
      }
      case 0x72: { // 'r' LONG_BINPUT
        const id = buf.readUInt32LE(pos);
        pos += 4;
        memo.set(id, stack[stack.length - 1]);
        break;
      }
      case 0x94: // MEMOIZE
        memo.set(memo.size, stack[stack.length - 1]);
        break;
      case 0x4e: // 'N' NONE
        stack.push(null);
        break;
      case 0x88: // NEWTRUE
        stack.push(true);
        break;
      case 0x89: // NEWFALSE
        stack.push(false);
        break;
      case 0x47: { // 'G' BINFLOAT (8-byte IEEE 754 big-endian)
        stack.push(buf.readDoubleBE(pos));
        pos += 8;
        break;
      }
      case 0x46: { // 'F' FLOAT (text)
        stack.push(parseFloat(readLine()));
        break;
      }
      case 0x53: { // 'S' STRING (text)
        const line = readLine();
        stack.push(line.slice(1, -1));
        break;
      }
      case 0x56: { // 'V' UNICODE (text)
        stack.push(readLine());
        break;
      }
      case 0x63: { // 'c' GLOBAL
        const mod = readLine();
        const name = readLine();
        stack.push({ __global: `${mod}.${name}` });
        break;
      }
      case 0x93: { // STACK_GLOBAL
        const name = stack.pop();
        const mod = stack.pop();
        stack.push({ __global: `${mod}.${name}` });
        break;
      }
      case 0x81: { // NEWOBJ
        const args = stack.pop();
        const cls = stack.pop();
        stack.push({ __type: cls?.__global || 'object', __args: args });
        break;
      }
      case 0x92: { // NEWOBJ_EX
        const kwargs = stack.pop();
        const args = stack.pop();
        const cls = stack.pop();
        stack.push({ __type: cls?.__global || 'object', __args: args, __kwargs: kwargs });
        break;
      }
      case 0x52: { // 'R' REDUCE
        const args = stack.pop();
        const callable = stack.pop();
        const clsName = callable?.__global || 'callable';
        if (clsName === 'builtins.set' || clsName === '__builtin__.set') {
          stack.push(Array.isArray(args?.[0]) ? args[0] : []);
        } else {
          stack.push({ __type: clsName, __args: args });
        }
        break;
      }
      case 0x62: { // 'b' BUILD
        const state = stack.pop();
        const obj = stack[stack.length - 1];
        if (obj && typeof obj === 'object') {
          if (Array.isArray(state)) {
            if (state[0] && typeof state[0] === 'object') Object.assign(obj, state[0]);
            if (state[1] && typeof state[1] === 'object') Object.assign(obj, state[1]);
          } else if (state && typeof state === 'object') {
            Object.assign(obj, state);
          }
        }
        break;
      }
      case 0x8f: // EMPTY_SET
        stack.push([]);
        break;
      case 0x90: { // ADDITEMS
        const items = popMark();
        const setArr = stack[stack.length - 1];
        if (Array.isArray(setArr)) setArr.push(...items);
        break;
      }
      case 0x91: // FROZENSET
        stack.push(popMark());
        break;
      default:
        throw new Error(`Unsupported pickle opcode 0x${op.toString(16)} at offset ${pos - 1}`);
    }
  }
  return stack[stack.length - 1];
}

/**
 * Extracts dialogue, menu choices, and AST nodes directly from a compiled .rpyc buffer (v1 or v2).
 */
function parseRpycBuffer(relPath, rawBuf, { sourceLang, targetLang, alreadyCoveredSources }) {
  let blob = rawBuf;
  if (rawBuf.slice(0, 10).toString('latin1') === 'RENPY RPC2') {
    let pos = 10;
    let slot1 = null;
    while (pos + 12 <= rawBuf.length) {
      const slot = rawBuf.readUInt32LE(pos);
      const start = rawBuf.readUInt32LE(pos + 4);
      const length = rawBuf.readUInt32LE(pos + 8);
      pos += 12;
      if (slot === 0) break;
      if (slot === 1) {
        slot1 = rawBuf.slice(start, start + length);
        break;
      }
    }
    if (!slot1) return [];
    blob = slot1;
  }

  const decompressed = zlib.inflateSync(blob);
  const decoded = decodeSimplePickle(decompressed);
  const stmts = Array.isArray(decoded) && decoded.length >= 2 ? decoded[1] : decoded;
  const units = [];
  let seq = 0;

  function walkAst(node) {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) {
      for (const item of node) walkAst(item);
      return;
    }

    const t = String(node.__type || '');
    if ((t.endsWith('.Say') || t.endsWith('.TranslateSay')) && typeof node.what === 'string') {
      const text = node.what;
      if (!alreadyCoveredSources.has(text)) {
        const cls = classifyTranslationUnit({ sourceText: text, hasSeparateSlot: false, sourceLang, targetLang });
        units.push({
          file_path: relPath,
          unit_key: `rpyc_say:${seq++}`,
          unit_type: 'dialogue',
          speaker: typeof node.who === 'string' ? node.who : '',
          source_text: text,
          translated_text: cls.status === 'translated_locked' ? text : '',
          status: cls.status,
          reason: cls.reason,
          locked: cls.locked,
          metadata: { mode: 'base_runtime_hook' }
        });
      }
    } else if (t.endsWith('.Menu') && Array.isArray(node.items)) {
      for (const item of node.items) {
        if (Array.isArray(item) && typeof item[0] === 'string') {
          const choiceText = item[0];
          if (!alreadyCoveredSources.has(choiceText)) {
            const cls = classifyTranslationUnit({ sourceText: choiceText, hasSeparateSlot: false, sourceLang, targetLang });
            units.push({
              file_path: relPath,
              unit_key: `rpyc_choice:${seq++}`,
              unit_type: 'choice',
              speaker: '',
              source_text: choiceText,
              translated_text: cls.status === 'translated_locked' ? choiceText : '',
              status: cls.status,
              reason: cls.reason,
              locked: cls.locked,
              metadata: { mode: 'base_runtime_hook' }
            });
          }
        }
      }
    }

    // Recurse child blocks/AST fields
    for (const [k, v] of Object.entries(node)) {
      if (k === '__type' || k === '__args' || k === '__kwargs') continue;
      if (v && typeof v === 'object') walkAst(v);
    }
  }

  walkAst(stmts);
  return units;
}

/**
 * Reads .rpy entries out of an RPA-2.0 or RPA-3.0 archive directly in pure Node.js.
 */
function readRpaTextScripts(rpaPath) {
  const fd = fs.openSync(rpaPath, 'r');
  try {
    const headerBuf = Buffer.alloc(128);
    const bytesRead = fs.readSync(fd, headerBuf, 0, 128, 0);
    const headerStr = headerBuf.slice(0, bytesRead).toString('latin1');
    const nl = headerStr.indexOf('\n');
    if (nl === -1) return [];

    const firstLine = headerStr.slice(0, nl).trim();
    const parts = firstLine.split(/\s+/);
    const magic = parts[0];
    let indexOffset = 0;
    let key = 0;

    if (magic === 'RPA-3.0' || magic === 'RPA-3.2' || magic === 'RPA-4.0') {
      indexOffset = parseInt(parts[1], 16);
      key = parseInt(parts[2], 16) || 0;
    } else if (magic === 'RPA-2.0') {
      indexOffset = parseInt(parts[1], 16);
      key = 0;
    } else {
      return [];
    }

    const stat = fs.fstatSync(fd);
    const indexLen = stat.size - indexOffset;
    if (indexLen <= 0 || indexLen > 64 * 1024 * 1024) return [];

    const compressed = Buffer.alloc(indexLen);
    fs.readSync(fd, compressed, 0, indexLen, indexOffset);
    const pickled = zlib.inflateSync(compressed);
    const indexMap = decodeSimplePickle(pickled);

    const extracted = [];
    for (const [entryPath, tuples] of Object.entries(indexMap || {})) {
      if (!entryPath.toLowerCase().endsWith('.rpy')) continue;
      const chunks = [];
      for (const tup of tuples) {
        const rawOffset = Number(tup[0]) ^ key;
        const rawLen = Number(tup[1]) ^ key;
        const prefix = tup[2] ? (Buffer.isBuffer(tup[2]) ? tup[2] : Buffer.from(String(tup[2]), 'latin1')) : Buffer.alloc(0);
        const body = Buffer.alloc(rawLen);
        fs.readSync(fd, body, 0, rawLen, rawOffset);
        chunks.push(prefix.length > 0 ? Buffer.concat([prefix, body.slice(prefix.length)]) : body);
      }
      extracted.push({
        relPath: `rpa://${path.basename(rpaPath)}/${entryPath}`,
        content: Buffer.concat(chunks).toString('utf8')
      });
    }
    return extracted;
  } finally {
    fs.closeSync(fd);
  }
}

/**
 * Parses a Ren'Py tl/<lang>/*.rpy file into dual-slot translation units.
 */
function parseTlRpyContent(relPath, content, { sourceLang, targetLang }) {
  const lines = content.split(/\r?\n/);
  const units = [];
  let inStringsBlock = false;
  let pendingOld = null;
  let currentBlockLabel = null;
  let pendingCommentSource = null;
  let pendingSpeaker = '';

  const reDialogueComment = /^\s*#\s*(?:([A-Za-z_][A-Za-z0-9_]*)\s+)?"((?:[^"\\]|\\.)*)"\s*(.*)$/;
  const reDialogueLine = /^(\s*)(?:([A-Za-z_][A-Za-z0-9_]*)\s+)?"((?:[^"\\]|\\.)*)"\s*(.*)$/;
  const reOldLine = /^\s*old\s+"((?:[^"\\]|\\.)*)"\s*$/;
  const reNewLine = /^(\s*new\s+)"((?:[^"\\]|\\.)*)"(.*)$/;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const tlHeader = line.match(/^translate\s+\S+\s+([A-Za-z0-9_]+)\s*:\s*$/);
    if (tlHeader) {
      currentBlockLabel = tlHeader[1];
      inStringsBlock = currentBlockLabel === 'strings';
      pendingOld = null;
      pendingCommentSource = null;
      pendingSpeaker = '';
      continue;
    }

    if (inStringsBlock) {
      const mOld = line.match(reOldLine);
      if (mOld) {
        pendingOld = { lineIdx: i, text: unescapeRenpyString(mOld[1]) };
        continue;
      }
      const mNew = line.match(reNewLine);
      if (mNew && pendingOld) {
        const existingTarget = unescapeRenpyString(mNew[2]);
        const cls = classifyTranslationUnit({
          sourceText: pendingOld.text,
          existingTarget,
          hasSeparateSlot: true,
          sourceLang,
          targetLang
        });
        units.push({
          file_path: relPath,
          unit_key: `tl_str:${i}`,
          unit_type: 'ui',
          speaker: '',
          source_text: pendingOld.text,
          translated_text: existingTarget,
          status: cls.status,
          reason: cls.reason,
          locked: cls.locked,
          metadata: {
            mode: 'tl_string',
            lineIndex: i,
            prefix: mNew[1],
            suffix: mNew[3] || ''
          }
        });
        pendingOld = null;
      }
      continue;
    }

    if (currentBlockLabel) {
      const mComment = line.match(reDialogueComment);
      if (mComment) {
        pendingSpeaker = mComment[1] || '';
        pendingCommentSource = unescapeRenpyString(mComment[2]);
        continue;
      }
      const mDial = line.match(reDialogueLine);
      if (mDial && pendingCommentSource !== null) {
        const existingTarget = unescapeRenpyString(mDial[3]);
        const cls = classifyTranslationUnit({
          sourceText: pendingCommentSource,
          existingTarget,
          hasSeparateSlot: true,
          sourceLang,
          targetLang
        });
        units.push({
          file_path: relPath,
          unit_key: `tl_dlg:${currentBlockLabel}:${i}`,
          unit_type: 'dialogue',
          speaker: pendingSpeaker || mDial[2] || '',
          source_text: pendingCommentSource,
          translated_text: existingTarget,
          status: cls.status,
          reason: cls.reason,
          locked: cls.locked,
          metadata: {
            mode: 'tl_dialogue',
            blockId: currentBlockLabel,
            lineIndex: i,
            indent: mDial[1],
            speakerVar: mDial[2] || '',
            trailing: mDial[4] || ''
          }
        });
        pendingCommentSource = null;
        pendingSpeaker = '';
      }
    }
  }

  return units;
}

/**
 * Parses base game/*.rpy scripts for untranslated dialogue, choices, character names, and _() strings.
 */
function parseBaseRpyContent(relPath, content, { sourceLang, targetLang, characterDefs, alreadyCoveredSources }) {
  const lines = content.split(/\r?\n/);
  const units = [];

  const reCharDef = /^\s*define\s+([A-Za-z_][A-Za-z0-9_]*)\s*=\s*Character\s*\(\s*"((?:[^"\\]|\\.)*)"/;
  const reMenuChoice = /^(\s*)"((?:[^"\\]|\\.)*)"\s*(?:if\s+.+)?:\s*$/;
  const reSay = /^(\s*)(?:([A-Za-z_][A-Za-z0-9_]*)\s+)?"((?:[^"\\]|\\.)*)"\s*(.*)$/;
  const reGettextCall = /\b__?\(\s*"((?:[^"\\]|\\.)*)"\s*\)/g;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;

    // 1. Character definition
    const mChar = line.match(reCharDef);
    if (mChar) {
      const charVar = mChar[1];
      const charName = unescapeRenpyString(mChar[2]);
      characterDefs.set(charVar, charName);
      if (alreadyCoveredSources.has(charName)) continue;

      const cls = classifyTranslationUnit({ sourceText: charName, hasSeparateSlot: false, sourceLang, targetLang });
      units.push({
        file_path: relPath,
        unit_key: `base_char:${i}`,
        unit_type: 'speaker',
        speaker: charVar,
        source_text: charName,
        translated_text: cls.status === 'translated_locked' ? charName : '',
        status: cls.status,
        reason: cls.reason,
        locked: cls.locked,
        metadata: { mode: 'base_runtime_hook', lineIndex: i }
      });
      continue;
    }

    // 2. Gettext calls _("...") / __("...")
    let mGet;
    while ((mGet = reGettextCall.exec(line)) !== null) {
      const str = unescapeRenpyString(mGet[1]);
      if (alreadyCoveredSources.has(str)) continue;
      const cls = classifyTranslationUnit({ sourceText: str, hasSeparateSlot: false, sourceLang, targetLang });
      units.push({
        file_path: relPath,
        unit_key: `base_ui:${i}:${mGet.index}`,
        unit_type: 'ui',
        speaker: '',
        source_text: str,
        translated_text: cls.status === 'translated_locked' ? str : '',
        status: cls.status,
        reason: cls.reason,
        locked: cls.locked,
        metadata: { mode: 'base_tl_string', lineIndex: i }
      });
    }

    // Skip Ren'Py statements / screen directives / python code lines
    if (/^(?:label|init|python|screen|style|transform|image|scene|show|hide|play|stop|queue|jump|call|return|if|elif|else|while|for|define|default|menu|translate|\$)\b/.test(trimmed)) {
      continue;
    }

    // 3. Menu choice: "Choice":
    const mChoice = line.match(reMenuChoice);
    if (mChoice) {
      const choiceText = unescapeRenpyString(mChoice[2]);
      if (alreadyCoveredSources.has(choiceText)) continue;
      const cls = classifyTranslationUnit({ sourceText: choiceText, hasSeparateSlot: false, sourceLang, targetLang });
      units.push({
        file_path: relPath,
        unit_key: `base_choice:${i}`,
        unit_type: 'choice',
        speaker: '',
        source_text: choiceText,
        translated_text: cls.status === 'translated_locked' ? choiceText : '',
        status: cls.status,
        reason: cls.reason,
        locked: cls.locked,
        metadata: { mode: 'base_runtime_hook', lineIndex: i }
      });
      continue;
    }

    // 4. Dialogue say: [speaker] "text"
    const mSay = line.match(reSay);
    if (mSay && !trimmed.includes('=') && !trimmed.startsWith('text ') && !trimmed.startsWith('textbutton ')) {
      const speakerVar = mSay[2] || '';
      // Avoid false matches on Ren'Py keywords like 'window "auto"'
      if (['window', 'pause', 'with', 'voice', 'at', 'as', 'behind', 'zorder'].includes(speakerVar)) continue;

      const text = unescapeRenpyString(mSay[3]);
      if (alreadyCoveredSources.has(text)) continue;

      const cls = classifyTranslationUnit({ sourceText: text, hasSeparateSlot: false, sourceLang, targetLang });
      units.push({
        file_path: relPath,
        unit_key: `base_say:${i}`,
        unit_type: 'dialogue',
        speaker: characterDefs.get(speakerVar) || speakerVar,
        source_text: text,
        translated_text: cls.status === 'translated_locked' ? text : '',
        status: cls.status,
        reason: cls.reason,
        locked: cls.locked,
        metadata: { mode: 'base_runtime_hook', lineIndex: i }
      });
    }
  }

  return units;
}

const renpyAdapter = {
  id: 'renpy',

  async extractProject({ gameDir, sourceLang = 'auto', targetLang = 'en' }) {
    const allFiles = listFilesShallow(gameDir, 5);
    const tlFolderName = getTargetTlFolderName(targetLang);
    const tlPrefix = `game/tl/${tlFolderName}/`.toLowerCase();

    const tlFiles = allFiles.filter((f) => f.ext === '.rpy' && f.relPath.toLowerCase().startsWith(tlPrefix));
    const baseRpyFiles = allFiles.filter(
      (f) => f.ext === '.rpy' && !f.relPath.toLowerCase().includes('/tl/') && !f.relPath.toLowerCase().startsWith('tl/')
        && !f.relPath.toLowerCase().startsWith('renpy/')
        && !f.relPath.toLowerCase().endsWith('bunny_tl_runtime.rpy')
    );

    const units = [];
    const alreadyCoveredSources = new Set();

    // Step 1: Parse existing tl/<lang>/*.rpy files (captures half-translated state accurately!)
    for (const f of tlFiles) {
      const content = fs.readFileSync(f.fullPath, 'utf8');
      const parsed = parseTlRpyContent(f.relPath, content, { sourceLang, targetLang });
      for (const u of parsed) {
        alreadyCoveredSources.add(u.source_text);
        units.push(u);
      }
    }

    // Step 2: Parse base .rpy scripts AND compiled-only .rpyc (when no .rpy exists) + .rpa archives
    const characterDefs = new Map();
    const baseRpyLowerSet = new Set(baseRpyFiles.map((f) => f.relPath.toLowerCase()));

    for (const f of baseRpyFiles) {
      const content = fs.readFileSync(f.fullPath, 'utf8');
      units.push(...parseBaseRpyContent(f.relPath, content, {
        sourceLang,
        targetLang,
        characterDefs,
        alreadyCoveredSources
      }));
    }

    // Compiled-only .rpyc files (skip if .rpy counterpart already parsed)
    const rpycFiles = allFiles.filter(
      (f) => f.ext === '.rpyc' && !f.relPath.toLowerCase().startsWith('renpy/')
        && !f.relPath.toLowerCase().includes('/tl/')
        && !baseRpyLowerSet.has(f.relPath.toLowerCase().slice(0, -1))
    );
    for (const f of rpycFiles) {
      try {
        const buf = fs.readFileSync(f.fullPath);
        units.push(...parseRpycBuffer(f.relPath, buf, { sourceLang, targetLang, alreadyCoveredSources }));
      } catch {
        // Ignore custom obfuscated rpyc variant cleanly
      }
    }

    // Read .rpa archives if no loose base scripts or alongside loose scripts
    const rpaFiles = allFiles.filter((f) => f.ext === '.rpa');
    for (const rpa of rpaFiles) {
      try {
        const entries = readRpaTextScripts(rpa.fullPath);
        for (const entry of entries) {
          if (entry.relPath.toLowerCase().includes('/tl/')) {
            const parsed = parseTlRpyContent(entry.relPath, entry.content, { sourceLang, targetLang });
            for (const u of parsed) {
              alreadyCoveredSources.add(u.source_text);
              units.push(u);
            }
          } else {
            units.push(...parseBaseRpyContent(entry.relPath, entry.content, {
              sourceLang,
              targetLang,
              characterDefs,
              alreadyCoveredSources
            }));
          }
        }
      } catch {
        // Non-standard vendor RPA variant: safely ignore without crashing scan
      }
    }

    return units;
  },

  async exportProject({ project, units, sourceDir, outputDir, patchOnly }) {
    if (!patchOnly) {
      fs.cpSync(sourceDir, outputDir, { recursive: true });
    }

    const tlFolderName = getTargetTlFolderName(project.target_lang);
    const tlUnitsByFile = new Map();
    const runtimeHookMap = {};
    const stringEntries = [];
    let filesWritten = 0;

    for (const u of units) {
      const mode = u.metadata?.mode;
      const finalText = (u.translated_text || '').trim();

      if (mode === 'tl_string' || mode === 'tl_dialogue') {
        if (!tlUnitsByFile.has(u.file_path)) tlUnitsByFile.set(u.file_path, []);
        tlUnitsByFile.get(u.file_path).push(u);
      } else if (finalText && u.status !== 'excluded_code') {
        if (mode === 'base_tl_string') {
          stringEntries.push({ old: u.source_text, new: finalText });
        } else {
          runtimeHookMap[u.source_text] = finalText;
        }
      }
    }

    // 1. Update existing tl/<lang>/*.rpy files (for half-translated patches)
    for (const [relPath, fileUnits] of tlUnitsByFile.entries()) {
      if (relPath.startsWith('rpa://')) {
        // Put newly translated items from inside RPA into runtime hook map
        for (const u of fileUnits) {
          if (u.translated_text) runtimeHookMap[u.source_text] = u.translated_text;
        }
        continue;
      }

      const srcFile = path.join(sourceDir, relPath);
      const outFile = path.join(outputDir, relPath);
      if (!fs.existsSync(srcFile)) continue;

      fs.mkdirSync(path.dirname(outFile), { recursive: true });
      const lines = fs.readFileSync(srcFile, 'utf8').split(/\r?\n/);

      for (const u of fileUnits) {
        if (u.status === 'excluded_code' || u.status === 'translated_locked') continue;
        const textToWrite = (u.translated_text || '').trim();
        if (!textToWrite) continue;

        const idx = u.metadata.lineIndex;
        if (idx >= 0 && idx < lines.length) {
          const escaped = escapeRenpyString(textToWrite);
          if (u.metadata.mode === 'tl_string') {
            lines[idx] = `${u.metadata.prefix}"${escaped}"${u.metadata.suffix || ''}`;
          } else if (u.metadata.mode === 'tl_dialogue') {
            const spk = u.metadata.speakerVar ? `${u.metadata.speakerVar} ` : '';
            const tr = u.metadata.trailing ? ` ${u.metadata.trailing}` : '';
            lines[idx] = `${u.metadata.indent}${spk}"${escaped}"${tr}`;
          }
        }
      }

      fs.writeFileSync(outFile, lines.join('\n'), 'utf8');
      filesWritten++;
    }

    // 2. Write Ren'Py strings file for base UI / _() entries
    const gameSubdir = fs.existsSync(path.join(sourceDir, 'game')) ? 'game' : '';
    if (stringEntries.length > 0) {
      const stringsOutPath = path.join(outputDir, gameSubdir, 'tl', tlFolderName, 'bunny_strings.rpy');
      fs.mkdirSync(path.dirname(stringsOutPath), { recursive: true });
      const seen = new Set();
      const blocks = [`# Generated by Bunny Translate\ntranslate ${tlFolderName} strings:`];
      for (const item of stringEntries) {
        if (seen.has(item.old)) continue;
        seen.add(item.old);
        blocks.push(`    old "${escapeRenpyString(item.old)}"`);
        blocks.push(`    new "${escapeRenpyString(item.new)}"`);
      }
      fs.writeFileSync(stringsOutPath, blocks.join('\n') + '\n', 'utf8');
      filesWritten++;
    }

    // 3. Write source-text-matched runtime translation hook (survives identifier changes & completes half-translated scripts!)
    if (Object.keys(runtimeHookMap).length > 0) {
      const hookJsonPath = path.join(outputDir, gameSubdir, 'bunny_tl_data.json');
      const hookRpyPath = path.join(outputDir, gameSubdir, 'bunny_tl_runtime.rpy');
      fs.mkdirSync(path.dirname(hookJsonPath), { recursive: true });
      fs.writeFileSync(hookJsonPath, JSON.stringify(runtimeHookMap, null, 2), 'utf8');

      const rpyHook = [
        '# Auto-generated by Bunny Translate (Source-Matched Runtime Hook)',
        'init -900 python:',
        '    import json, os',
        '    _bunny_tl_map = {}',
        '    try:',
        '        with renpy.open_file("bunny_tl_data.json") as _f:',
        '            _bunny_tl_map = json.loads(_f.read().decode("utf-8"))',
        '    except Exception:',
        '        pass',
        '',
        '    def _bunny_replace_text(s):',
        '        return _bunny_tl_map.get(s, s)',
        '',
        '    if _bunny_tl_map:',
        '        config.say_menu_text_filter = _bunny_replace_text',
        '        config.replace_text = _bunny_replace_text',
        ''
      ].join('\n');
      fs.writeFileSync(hookRpyPath, rpyHook, 'utf8');
      filesWritten += 2;
    }

    return { filesWritten };
  }
};

module.exports = {
  renpyAdapter,
  readRpaTextScripts,
  parseTlRpyContent,
  parseBaseRpyContent,
  parseRpycBuffer
};
