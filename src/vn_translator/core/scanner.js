/**
 * VN Project Scanner & Half-Translated Auto-Glossary Seeder.
 */

const crypto = require('node:crypto');
const path = require('node:path');
const { detectVNEngine } = require('./detector');
const { extractGlossaryCandidates } = require('./glossary');
const { getAdapter } = require('../engines');

/**
 * Scans a VN folder, classifies every extracted string (detecting already-translated,
 * half/mixed, and untranslated lines), persists the project in SQLite,
 * and auto-populates glossary terms from any existing translated half.
 */
async function scanAndUpsertProject({
  db,
  gameDir,
  projectId = null,
  name = '',
  sourceLang = 'auto',
  targetLang = 'en'
}) {
  const absDir = path.resolve(gameDir);
  const detection = detectVNEngine(absDir);
  const id = projectId || crypto.createHash('sha1').update(`${absDir.toLowerCase()}|${targetLang}`).digest('hex').slice(0, 12);
  const projectName = name || path.basename(absDir);

  let units = [];
  if (detection.engine !== 'wolfrpg_notice') {
    const adapter = getAdapter(detection.engine);
    units = await adapter.extractProject({
      gameDir: absDir,
      sourceLang,
      targetLang
    });
  }

  db.saveProject({
    id,
    name: projectName,
    game_path: absDir,
    engine: detection.engine,
    source_lang: sourceLang,
    target_lang: targetLang,
    detection_notes: detection.notes
  });

  if (units.length > 0) {
    db.upsertUnits(id, units);

    // Extract glossary automatically from the already-translated half!
    const allUnits = db.getAllUnitsForExport(id);
    const { confirmedFromExisting, frequentUntranslatedKatakana } = extractGlossaryCandidates(allUnits);
    for (const entry of confirmedFromExisting) {
      db.upsertGlossaryEntry(id, entry.source_term, entry.target_term, entry.category, true);
    }

    const project = db.getProject(id);
    return {
      project,
      detection,
      glossarySeeded: confirmedFromExisting.length,
      frequentUntranslatedKatakana
    };
  }

  return {
    project: db.getProject(id),
    detection,
    glossarySeeded: 0,
    frequentUntranslatedKatakana: []
  };
}

module.exports = { scanAndUpsertProject };
