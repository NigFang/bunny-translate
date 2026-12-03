#!/usr/bin/env node
/**
 * Bunny VN Translator CLI
 * Commands:
 *   scan <gameDir> [--source auto] [--target en]
 *   translate <projectId> [--provider offline_test] [--model ...]
 *   export <projectId> <outputDir> [--patch]
 *   serve [--port 4872]
 */

const path = require('node:path');
const { VNDatabase } = require('./core/database');
const { scanAndUpsertProject } = require('./core/scanner');
const { estimateTranslationRun, runProjectTranslation, scanSuspiciousTranslations } = require('./core/translator');
const { exportVNProject } = require('./core/exporter');

const DEFAULT_DB_PATH = path.resolve(__dirname, '../../storage/bunny_vn_cache.db');

function parseArgs(argv) {
  const positional = [];
  const flags = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const key = a.slice(2);
      const next = argv[i + 1];
      if (!next || next.startsWith('--')) {
        flags[key] = true;
      } else {
        flags[key] = next;
        i++;
      }
    } else {
      positional.push(a);
    }
  }
  return { positional, flags };
}

async function main() {
  const { positional, flags } = parseArgs(process.argv.slice(2));
  const cmd = positional[0] || 'help';

  if (cmd === 'serve') {
    const { startServer } = require('./server');
    await startServer({ port: Number(flags.port || 4872), dbPath: flags.db || DEFAULT_DB_PATH });
    return;
  }

  const db = new VNDatabase(flags.db || DEFAULT_DB_PATH);
  try {
    if (cmd === 'scan') {
      const dir = positional[1];
      if (!dir) throw new Error('Usage: node cli.js scan <gameDir>');
      const res = await scanAndUpsertProject({
        db,
        gameDir: dir,
        sourceLang: flags.source || 'auto',
        targetLang: flags.target || 'en'
      });
      console.log(JSON.stringify(res, null, 2));
    } else if (cmd === 'list') {
      console.log(JSON.stringify(db.listProjects(), null, 2));
    } else if (cmd === 'estimate') {
      const p = db.getProject(positional[1]);
      if (!p) throw new Error('Project not found');
      const units = db.getAllUnitsForExport(p.id);
      console.log(JSON.stringify(estimateTranslationRun(units, db, p.source_lang, p.target_lang), null, 2));
    } else if (cmd === 'translate') {
      const pid = positional[1];
      if (!pid) throw new Error('Usage: node cli.js translate <projectId> [--provider offline_test]');
      const summary = await runProjectTranslation({
        db,
        projectId: pid,
        provider: flags.provider || 'offline_test',
        model: flags.model || '',
        batchSize: Number(flags.batch || 20),
        onProgress: (ev) => process.stdout.write(`\rProgress: ${ev.processed}/${ev.total} (${ev.phase})`)
      });
      process.stdout.write('\n');
      console.log(JSON.stringify(summary, null, 2));
    } else if (cmd === 'verify') {
      const res = scanSuspiciousTranslations(db, positional[1]);
      console.log(JSON.stringify(res, null, 2));
    } else if (cmd === 'export') {
      const pid = positional[1];
      const outDir = positional[2];
      if (!pid || !outDir) throw new Error('Usage: node cli.js export <projectId> <outputDir> [--patch]');
      const res = await exportVNProject({ db, projectId: pid, outputDir: outDir, patchOnly: Boolean(flags.patch) });
      console.log(JSON.stringify(res, null, 2));
    } else if (cmd === 'set-key') {
      const provider = positional[1];
      const key = positional[2];
      if (!provider || !key) throw new Error('Usage: node cli.js set-key <provider> <apiKey>');
      db.setApiKey(provider, key);
      console.log(`Stored encrypted key for provider "${provider}".`);
    } else {
      console.log([
        'Bunny VN Translator CLI',
        '  node cli.js serve [--port 4872]         Launch Bunny VN Studio Web/App UI',
        '  node cli.js scan <gameDir>              Detect VN engine, classify half-translated lines',
        '  node cli.js list                        List saved VN projects',
        '  node cli.js translate <id>              Translate pending/half-translated lines',
        '  node cli.js verify <id>                 Scan for suspicious/broken translations',
        '  node cli.js export <id> <outDir>        Export non-destructive translated VN build',
        '  node cli.js set-key <provider> <key>    Save BYOK key using Windows DPAPI encryption'
      ].join('\n'));
    }
  } finally {
    db.close();
  }
}

main().catch((err) => {
  console.error('Error:', err.message);
  process.exit(1);
});
