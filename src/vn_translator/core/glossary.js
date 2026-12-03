/**
 * Glossary Builder & Auto-Extractor for Half-Translated VNs.
 * Scans already-translated pairs (e.g. from Ren'Py tl/ or Gettext .po) and source speaker names
 * so remaining untranslated lines preserve exact character names and terminology.
 */

const RE_CJK_OR_KANA = /[\u3040-\u30FF\u3400-\u4DBF\u4E00-\u9FFF\uAC00-\uD7AF]+/;
const RE_KATAKANA_NAME = /[\u30A0-\u30FFー]{2,12}/g;

/**
 * Extracts recurring glossary candidates from existing source->target pairs
 * (especially speaker names and short UI terms already translated in a half-translated VN).
 *
 * @param {Array<{source_text: string, translated_text: string, speaker?: string, unit_type?: string}>} units
 * @returns {Array<{source_term: string, target_term: string, category: string, frequency: number}>}
 */
function extractGlossaryCandidates(units) {
  const pairCounts = new Map();

  for (const unit of units) {
    const src = String(unit.source_text || '').trim();
    const tgt = String(unit.translated_text || '').trim();
    if (!src || !tgt || src === tgt) continue;
    if (!RE_CJK_OR_KANA.test(src)) continue;

    // Prioritize speaker labels and short database/UI terms (names, items, skills)
    const isShortTerm = src.length <= 16 && tgt.length <= 40 && !/[。！？.!?]{2}/.test(src);
    const isSpeakerOrTerm = ['speaker', 'choice', 'database', 'ui'].includes(unit.unit_type) || isShortTerm;
    if (!isSpeakerOrTerm) continue;

    const key = `${src}\u0000${tgt}`;
    const existing = pairCounts.get(key) || {
      source_term: src,
      target_term: tgt,
      category: unit.unit_type || 'term',
      frequency: 0
    };
    existing.frequency += 1;
    pairCounts.set(key, existing);
  }

  // Also flag frequent untranslated katakana terms so users can fill them in
  const untranslatedTerms = new Map();
  for (const unit of units) {
    if (unit.status !== 'untranslated' && unit.status !== 'partial_mixed') continue;
    const matches = String(unit.source_text || '').match(RE_KATAKANA_NAME) || [];
    for (const term of matches) {
      if (term.length < 2) continue;
      untranslatedTerms.set(term, (untranslatedTerms.get(term) || 0) + 1);
    }
  }

  const results = Array.from(pairCounts.values())
    .sort((a, b) => b.frequency - a.frequency)
    .slice(0, 100);

  return {
    confirmedFromExisting: results,
    frequentUntranslatedKatakana: Array.from(untranslatedTerms.entries())
      .filter(([, count]) => count >= 2)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 40)
      .map(([source_term, frequency]) => ({ source_term, frequency }))
  };
}

/**
 * Formats relevant glossary entries for an LLM prompt batch.
 * Only includes terms appearing in the current batch to minimize token overhead.
 *
 * @param {Array<{source_term: string, target_term: string}>} glossary
 * @param {Array<{maskedText: string}>} batchItems
 * @returns {Array<{source_term: string, target_term: string}>}
 */
function selectGlossaryForBatch(glossary, batchItems) {
  if (!glossary || glossary.length === 0) return [];
  const joined = batchItems.map((b) => b.maskedText).join('\n');
  return glossary.filter((g) => g.source_term && g.target_term && joined.includes(g.source_term));
}

module.exports = {
  extractGlossaryCandidates,
  selectGlossaryForBatch
};
