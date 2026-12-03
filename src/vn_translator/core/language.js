/**
 * Script / Language Classifier & Half-Translated VN Detector.
 * Classifies strings into: 'excluded_code', 'untranslated', 'partial_mixed', or 'translated_locked'.
 */

const RE_HIRAGANA = /[\u3040-\u309F]/g;
const RE_KATAKANA = /[\u30A0-\u30FF\uFF65-\uFF9F]/g;
const RE_CJK = /[\u3400-\u4DBF\u4E00-\u9FFF\uF900-\uFAFF]/g;
const RE_HANGUL = /[\u1100-\u11FF\u3130-\u318F\uAC00-\uD7AF]/g;
const RE_CYRILLIC = /[\u0400-\u04FF]/g;
const RE_LATIN_WORDS = /[A-Za-zÀ-ÖØ-öø-ÿ]{2,}/g;
const RE_LATIN_CHARS = /[A-Za-zÀ-ÖØ-öø-ÿ]/g;

const RE_ASSET_EXT = /\.(png|jpe?g|webp|gif|bmp|tga|tlg|rpgmvp|png_|ogg|ogg_|mp3|wav|m4a|m4a_|opus|flac|webm|mp4|ogv|avi|ttf|otf|woff2?|json|rpy|rpyc|rpa|ks|tjs|xp3|wolf|dll|exe|psb|scn|txt|csv|dat)$/i;
const RE_PATH_LIKE = /^(?:[a-zA-Z0-9_.-]+\/)+[a-zA-Z0-9_.-]+$/;
const RE_SNAKE_OR_ID = /^[a-z][a-z0-9]*(?:_[a-z0-9]+)+$/i;
const RE_UPPER_CONST = /^[A-Z][A-Z0-9_]{2,}$/;
const RE_HEX_COLOR = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;
const RE_URL = /^(?:https?:\/\/|mailto:)/i;

/**
 * Strips common VN control tags before measuring natural language characters.
 * @param {string} text
 * @returns {string}
 */
function stripControlSyntax(text) {
  if (!text) return '';
  return String(text)
    // Masked tokens
    .replace(/\{\{T\d+\}\}/g, ' ')
    // RPG Maker backslash escapes like \V[1], \C[2], \N[1], \., \|, \!
    .replace(/\\[A-Za-z]+\[[^\]]*\]/g, ' ')
    .replace(/\\[.|^!><{}\$\\]/g, ' ')
    // Ren'Py {tag=val} and [interpolation]
    .replace(/\{[^}]*\}/g, ' ')
    .replace(/\[[^\]]*\]/g, ' ')
    // Format placeholders %s, %(var)s, {0}
    .replace(/%(?:\([^)]+\))?[-+#0 ]*\d*(?:\.\d+)?[sdifuxX]/g, ' ')
    .trim();
}

/**
 * Counts character script distribution inside plain text.
 * @param {string} plainText
 */
function analyzeScripts(plainText) {
  const hiragana = (plainText.match(RE_HIRAGANA) || []).length;
  const katakana = (plainText.match(RE_KATAKANA) || []).length;
  const cjk = (plainText.match(RE_CJK) || []).length;
  const hangul = (plainText.match(RE_HANGUL) || []).length;
  const cyrillic = (plainText.match(RE_CYRILLIC) || []).length;
  const latinChars = (plainText.match(RE_LATIN_CHARS) || []).length;
  const latinWords = (plainText.match(RE_LATIN_WORDS) || []).length;

  const japanese = hiragana + katakana;
  const asian = japanese + cjk + hangul;

  return {
    hiragana,
    katakana,
    cjk,
    hangul,
    cyrillic,
    latinChars,
    latinWords,
    japanese,
    asian,
    hasSourceCJK: asian > 0,
    hasSourceCyrillic: cyrillic > 0,
    hasLatinProse: latinWords >= 1 && latinChars >= 2
  };
}

/**
 * Determines if a string is non-translatable engine code, asset path, or empty formatting.
 * @param {string} text
 * @returns {{excluded: boolean, reason: string|null}}
 */
function detectJunkOrCode(text) {
  const raw = String(text ?? '').trim();
  if (!raw) return { excluded: true, reason: 'empty' };

  const plain = stripControlSyntax(raw);
  if (!plain) return { excluded: true, reason: 'tags_only' };
  if (/^[\d\s.,:;!?+\-*/=~_()[\]{}<>'"\\|@#$%^&…—–・]+$/.test(plain)) {
    return { excluded: true, reason: 'numbers_or_punctuation' };
  }
  if (RE_URL.test(raw)) return { excluded: true, reason: 'url' };
  if (RE_HEX_COLOR.test(raw)) return { excluded: true, reason: 'hex_color' };
  if (RE_ASSET_EXT.test(raw)) return { excluded: true, reason: 'asset_filename' };
  if (RE_PATH_LIKE.test(raw) && !raw.includes(' ')) return { excluded: true, reason: 'file_path' };
  if (RE_SNAKE_OR_ID.test(raw) || RE_UPPER_CONST.test(raw)) {
    return { excluded: true, reason: 'identifier_key' };
  }

  return { excluded: false, reason: null };
}

/**
 * Checks whether plain text still contains characters from the source script
 * assuming targetLang is Latin-based (e.g. 'en') unless sourceLang explicitly overrides.
 */
function containsUntranslatedScript(scripts, sourceLang, targetLang) {
  const targetIsLatin = ['en', 'es', 'fr', 'de', 'pt', 'it', 'id', 'vi', 'tr', 'pl'].includes(targetLang);
  if (!targetIsLatin) {
    // When translating into non-Latin target, check if only ASCII/source script remains.
    if (sourceLang === 'en') return scripts.latinChars > 0 && scripts.asian === 0;
    return scripts.asian > 0;
  }

  if (sourceLang === 'ru') return scripts.cyrillic > 0;
  if (sourceLang === 'ja' || sourceLang === 'zh' || sourceLang === 'ko') return scripts.asian > 0;
  // Auto mode: Japanese, Korean, Chinese, or Cyrillic indicate untranslated source text
  return scripts.asian > 0 || scripts.cyrillic > 0;
}

/**
 * Classifies a translation unit for normal OR half-translated VNs.
 *
 * @param {Object} params
 * @param {string} params.sourceText Original source string
 * @param {string|null} [params.existingTarget=null] Existing translation slot (e.g. tl/ new "", PO msgstr)
 * @param {boolean} [params.hasSeparateSlot=false] Whether engine uses dual source/target slots
 * @param {string} [params.sourceLang='auto'] 'auto' | 'ja' | 'ko' | 'zh' | 'en' | 'ru'
 * @param {string} [params.targetLang='en'] Target ISO language code
 * @returns {{status: string, reason: string, locked: boolean, scripts: object}}
 */
function classifyTranslationUnit({
  sourceText,
  existingTarget = null,
  hasSeparateSlot = false,
  sourceLang = 'auto',
  targetLang = 'en'
}) {
  const junk = detectJunkOrCode(sourceText);
  if (junk.excluded) {
    return {
      status: 'excluded_code',
      reason: junk.reason,
      locked: true,
      scripts: analyzeScripts('')
    };
  }

  // Case 1: Dual-slot engines (Ren'Py tl/, Gettext .po, dual-column JSON/CSV)
  if (hasSeparateSlot) {
    const targetTrimmed = String(existingTarget ?? '').trim();
    const sourceTrimmed = String(sourceText ?? '').trim();
    const srcScripts = analyzeScripts(stripControlSyntax(sourceTrimmed));

    if (!targetTrimmed) {
      return {
        status: 'untranslated',
        reason: 'empty_target_slot',
        locked: false,
        scripts: srcScripts
      };
    }

    const tgtScripts = analyzeScripts(stripControlSyntax(targetTrimmed));
    const hasUntranslated = containsUntranslatedScript(tgtScripts, sourceLang, targetLang);

    if (targetTrimmed === sourceTrimmed && hasUntranslated) {
      return {
        status: 'untranslated',
        reason: 'unchanged_source_copy',
        locked: false,
        scripts: tgtScripts
      };
    }

    if (hasUntranslated && tgtScripts.hasLatinProse) {
      return {
        status: 'partial_mixed',
        reason: 'mixed_source_and_target_in_slot',
        locked: false,
        scripts: tgtScripts
      };
    }

    if (hasUntranslated) {
      return {
        status: 'untranslated',
        reason: 'target_slot_still_source_script',
        locked: false,
        scripts: tgtScripts
      };
    }

    // Target slot has valid non-source text (e.g. English) -> preserve human translation!
    return {
      status: 'translated_locked',
      reason: 'already_translated_in_slot',
      locked: true,
      scripts: tgtScripts
    };
  }

  // Case 2: Inline single-slot engines (RPG Maker JSON, raw .rpy without tl/, Kirikiri .ks)
  const plain = stripControlSyntax(sourceText);
  const scripts = analyzeScripts(plain);
  const hasUntranslated = containsUntranslatedScript(scripts, sourceLang, targetLang);

  if (hasUntranslated) {
    if (scripts.hasLatinProse && scripts.latinWords >= 2) {
      return {
        status: 'partial_mixed',
        reason: 'mixed_inline_dialogue',
        locked: false,
        scripts
      };
    }
    return {
      status: 'untranslated',
      reason: 'untranslated_source_script',
      locked: false,
      scripts
    };
  }

  // If user specifically chose English->Japanese or Japanese/Auto->English:
  // If sourceLang === 'en' and targetLang !== 'en', Latin text IS untranslated source.
  if (sourceLang === 'en' && targetLang !== 'en') {
    return {
      status: 'untranslated',
      reason: 'english_source_pending',
      locked: false,
      scripts
    };
  }

  // Auto / CJK -> English: Latin-only prose inside a CJK VN is the already-translated half!
  return {
    status: 'translated_locked',
    reason: 'already_target_language',
    locked: true,
    scripts
  };
}

module.exports = {
  stripControlSyntax,
  analyzeScripts,
  detectJunkOrCode,
  classifyTranslationUnit
};
