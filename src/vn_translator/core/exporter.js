/**
 * Non-Destructive Exporter & Build Verifier.
 * Never overwrites original game files in place unless explicitly targeting a patch-only directory,
 * copies required game files to a clean output folder, applies translated units, and injects fonts when needed.
 */

const fs = require('node:fs');
const path = require('node:path');
const { getAdapter } = require('../engines');

/**
 * Exports a translated VN build or patch into outputDir.
 */
async function exportVNProject({ db, projectId, outputDir, patchOnly = false }) {
  const project = db.getProject(projectId);
  if (!project) throw new Error(`Project "${projectId}" not found.`);

  const resolvedSrc = path.resolve(project.game_path);
  const resolvedOut = path.resolve(outputDir);

  if (resolvedSrc.toLowerCase() === resolvedOut.toLowerCase()) {
    throw new Error('Safety guard: Output folder cannot be the same as the original game folder. Choose a separate folder.');
  }
  if (resolvedOut.toLowerCase().startsWith(resolvedSrc.toLowerCase() + path.sep)) {
    throw new Error('Safety guard: Output folder cannot be placed inside the original game folder.');
  }

  const adapter = getAdapter(project.engine);
  const units = db.getAllUnitsForExport(projectId);

  fs.mkdirSync(resolvedOut, { recursive: true });

  const result = await adapter.exportProject({
    project,
    units,
    sourceDir: resolvedSrc,
    outputDir: resolvedOut,
    patchOnly
  });

  // Compute final coverage stats for export receipt
  let totalTranslatable = 0;
  let preTranslatedLocked = 0;
  let newlyTranslated = 0;
  let remainingPending = 0;

  for (const u of units) {
    if (u.status === 'excluded_code') continue;
    totalTranslatable++;
    if (u.status === 'translated_locked') preTranslatedLocked++;
    else if (u.status === 'translated' || u.status === 'edited') newlyTranslated++;
    else remainingPending++;
  }

  return {
    outputDir: resolvedOut,
    patchOnly,
    engine: project.engine,
    totalTranslatable,
    preTranslatedLocked,
    newlyTranslated,
    remainingPending,
    completionPercent: totalTranslatable > 0
      ? Number((((preTranslatedLocked + newlyTranslated) / totalTranslatable) * 100).toFixed(1))
      : 100,
    ...result
  };
}

module.exports = { exportVNProject };
