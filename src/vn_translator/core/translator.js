/**
 * Batch Translation Orchestrator, TM Cache Lookup, & Suspicious Translation Scanner.
 * Specifically skips locked / already-translated units so half-translated VNs finish cleanly
 * without wasting tokens or overwriting human translations.
 */

const { maskTokens, unmaskTokens } = require('./tokenizer');
const { selectGlossaryForBatch } = require('./glossary');
const { analyzeScripts, stripControlSyntax } = require('./language');
const { translateBatch, refineBatch } = require('./providers');

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Estimates character & token usage before sending a batch run.
 */
function estimateTranslationRun(units, db, sourceLang, targetLang) {
  const pending = units.filter((u) => !u.locked && ['untranslated', 'partial_mixed', 'failed'].includes(u.status));
  let cacheHits = 0;
  let uniqueNewLines = 0;
  let newChars = 0;
  const seen = new Set();

  for (const u of pending) {
    const cached = db.lookupTM(u.source_text, sourceLang, targetLang);
    if (cached) {
      cacheHits++;
      continue;
    }
    if (!seen.has(u.source_text)) {
      seen.add(u.source_text);
      uniqueNewLines++;
      newChars += u.source_text.length;
    }
  }

  return {
    pendingTotal: pending.length,
    cacheHits,
    deduplicatedSkips: pending.length - cacheHits - uniqueNewLines,
    uniqueApiLines: uniqueNewLines,
    estimatedCharacters: newChars,
    estimatedTokens: Math.ceil(newChars * 1.4) + uniqueNewLines * 18
  };
}

/**
 * Runs batch translation over pending units of a project.
 */
async function runProjectTranslation({
  db,
  projectId,
  provider = 'offline_test',
  model = '',
  baseUrl = '',
  customInstructions = '',
  batchSize = 20,
  paceMs = 150,
  includeMixed = true,
  onlyFile = 'all',
  onProgress = null,
  abortSignal = null
}) {
  const project = db.getProject(projectId);
  if (!project) throw new Error(`Project "${projectId}" not found.`);

  const allUnits = db.getAllUnitsForExport(projectId);
  const glossary = db.getGlossary(projectId);
  const apiKey = provider === 'offline_test' || provider === 'google_free' ? '' : (db.getApiKey(provider) || '');

  const allowedStatuses = includeMixed
    ? ['untranslated', 'partial_mixed', 'failed']
    : ['untranslated', 'failed'];

  const pendingUnits = allUnits.filter((u) => {
    if (u.locked) return false;
    if (!allowedStatuses.includes(u.status)) return false;
    if (onlyFile && onlyFile !== 'all' && u.file_path !== onlyFile) return false;
    return true;
  });

  const tokenEngine = project.engine.startsWith('rpgmaker')
    ? 'rpgmaker'
    : project.engine === 'renpy'
      ? 'renpy'
      : project.engine === 'kirikiri'
        ? 'kirikiri'
        : 'generic';

  const summary = {
    totalPending: pendingUnits.length,
    fromCache: 0,
    translatedByApi: 0,
    failed: 0,
    skippedAborted: 0,
    errors: []
  };

  if (pendingUnits.length === 0) {
    return summary;
  }

  // Step 1: Apply TM cache hits immediately & deduplicate identical remaining sources
  const uncachedBySource = new Map();
  let processed = 0;

  for (const unit of pendingUnits) {
    if (abortSignal?.aborted) break;

    const cached = db.lookupTM(unit.source_text, project.source_lang, project.target_lang);
    if (cached && cached.translated_text) {
      db.updateUnitTranslation(unit.id, cached.translated_text, 'translated', false);
      summary.fromCache++;
      processed++;
      if (onProgress) onProgress({ processed, total: pendingUnits.length, unitId: unit.id, phase: 'cache' });
      continue;
    }

    if (!uncachedBySource.has(unit.source_text)) {
      uncachedBySource.set(unit.source_text, []);
    }
    uncachedBySource.get(unit.source_text).push(unit);
  }

  // Step 2: Build masked batches from deduplicated sources
  const uniqueSources = Array.from(uncachedBySource.entries());
  for (let i = 0; i < uniqueSources.length; i += batchSize) {
    if (abortSignal?.aborted) {
      summary.skippedAborted += uniqueSources.slice(i).reduce((acc, [, list]) => acc + list.length, 0);
      break;
    }

    const slice = uniqueSources.slice(i, i + batchSize);
    const prepared = slice.map(([sourceText, units], idx) => {
      // For half/mixed lines, feed the existing partially translated string if it has partial target text
      const textToTranslate = (units[0].status === 'partial_mixed' && units[0].translated_text)
        ? units[0].translated_text
        : sourceText;
      const maskedObj = maskTokens(textToTranslate, tokenEngine);
      return {
        batchIdx: idx,
        sourceText,
        units,
        speaker: units[0].speaker,
        unit_type: units[0].unit_type,
        maskedText: maskedObj.masked,
        tokens: maskedObj.tokens
      };
    });

    const batchGlossary = selectGlossaryForBatch(glossary, prepared);

    try {
      const outputs = await translateBatch({
        provider,
        apiKey,
        model,
        baseUrl,
        items: prepared,
        sourceLang: project.source_lang,
        targetLang: project.target_lang,
        glossary: batchGlossary,
        customInstructions
      });

      for (let j = 0; j < prepared.length; j++) {
        const item = prepared[j];
        const restored = unmaskTokens(outputs[j], item.tokens);

        if (!restored.valid) {
          for (const u of item.units) {
            db.updateUnitTranslation(u.id, restored.text, 'failed', false);
            summary.failed++;
            processed++;
          }
          summary.errors.push(`Token mismatch on "${item.sourceText.slice(0, 40)}": missing ${restored.missingTokens.join(',')}`);
        } else {
          db.saveTM(item.sourceText, project.source_lang, project.target_lang, restored.text, provider);
          for (const u of item.units) {
            db.updateUnitTranslation(u.id, restored.text, 'translated', false);
            summary.translatedByApi++;
            processed++;
          }
        }
      }
    } catch (err) {
      for (const item of prepared) {
        for (const u of item.units) {
          db.updateUnitTranslation(u.id, u.translated_text || '', 'failed', false);
          summary.failed++;
          processed++;
        }
      }
      summary.errors.push(err.message);
    }

    if (onProgress) {
      onProgress({
        processed,
        total: pendingUnits.length,
        phase: 'translating',
        summary: { ...summary }
      });
    }

    if (paceMs > 0 && i + batchSize < uniqueSources.length && provider !== 'offline_test') {
      await sleep(paceMs);
    }
  }

  db.refreshProjectCounts(projectId);
  return summary;
}

/**
 * Context-aware second-pass AI Refiner over translated units.
 */
async function runProjectRefiner({
  db,
  projectId,
  provider = 'gemini',
  model = '',
  baseUrl = '',
  batchSize = 15,
  onProgress = null
}) {
  const project = db.getProject(projectId);
  if (!project) throw new Error(`Project "${projectId}" not found.`);

  const allUnits = db.getAllUnitsForExport(projectId);
  const glossary = db.getGlossary(projectId);
  const apiKey = db.getApiKey(provider) || '';
  const targets = allUnits.filter((u) => u.status === 'translated' && !u.locked && u.translated_text);

  const tokenEngine = project.engine.startsWith('rpgmaker')
    ? 'rpgmaker'
    : project.engine === 'renpy'
      ? 'renpy'
      : project.engine === 'kirikiri'
        ? 'kirikiri'
        : 'generic';

  let refinedCount = 0;
  for (let i = 0; i < targets.length; i += batchSize) {
    const chunk = targets.slice(i, i + batchSize);
    const prepared = chunk.map((u, idx) => {
      const mSrc = maskTokens(u.source_text, tokenEngine);
      const mTrn = maskTokens(u.translated_text, tokenEngine);
      return {
        batchIdx: idx,
        unit: u,
        speaker: u.speaker,
        maskedSource: mSrc.masked,
        maskedTranslated: mTrn.masked,
        tokens: mSrc.tokens
      };
    });

    const batchGlossary = selectGlossaryForBatch(glossary, prepared.map((p) => ({ maskedText: p.maskedSource })));
    const outputs = await refineBatch({
      provider,
      apiKey,
      model,
      baseUrl,
      items: prepared,
      targetLang: project.target_lang,
      glossary: batchGlossary
    });

    for (let j = 0; j < prepared.length; j++) {
      const item = prepared[j];
      const restored = unmaskTokens(outputs[j], item.tokens);
      if (restored.valid && restored.text.trim()) {
        db.updateUnitTranslation(item.unit.id, restored.text, 'translated', false);
        refinedCount++;
      }
    }

    if (onProgress) onProgress({ processed: Math.min(i + batchSize, targets.length), total: targets.length });
  }

  return { totalEligible: targets.length, refinedCount };
}

/**
 * Scans translated units for broken tokens, leftover source script, or empty translations.
 */
function scanSuspiciousTranslations(db, projectId) {
  const project = db.getProject(projectId);
  if (!project) throw new Error(`Project "${projectId}" not found.`);

  const units = db.getAllUnitsForExport(projectId);
  const tokenEngine = project.engine.startsWith('rpgmaker')
    ? 'rpgmaker'
    : project.engine === 'renpy'
      ? 'renpy'
      : project.engine === 'kirikiri'
        ? 'kirikiri'
        : 'generic';

  const flagged = [];
  for (const u of units) {
    if (u.status !== 'translated' && u.status !== 'edited') continue;

    const srcTokens = maskTokens(u.source_text, tokenEngine).tokens;
    const tgtTokens = maskTokens(u.translated_text, tokenEngine).tokens;
    const issues = [];

    if (!String(u.translated_text || '').trim()) {
      issues.push('empty_translation');
    }
    if (srcTokens.length !== tgtTokens.length) {
      issues.push(`token_count_mismatch (${srcTokens.length} != ${tgtTokens.length})`);
    }

    const tgtScripts = analyzeScripts(stripControlSyntax(u.translated_text));
    if (['en', 'es', 'fr', 'de', 'id', 'pt'].includes(project.target_lang) && tgtScripts.asian > 0) {
      issues.push('untranslated_cjk_remaining');
    }

    if (/\{\{\s*T\d+\s*\}\}/.test(u.translated_text)) {
      issues.push('unrestored_mask_token');
    }

    if (issues.length > 0) {
      db.updateUnitTranslation(u.id, u.translated_text, 'failed', false);
      flagged.push({ id: u.id, file_path: u.file_path, issues, translated_text: u.translated_text });
    }
  }

  return { scanned: units.length, flaggedCount: flagged.length, flagged };
}

module.exports = {
  estimateTranslationRun,
  runProjectTranslation,
  runProjectRefiner,
  scanSuspiciousTranslations
};
