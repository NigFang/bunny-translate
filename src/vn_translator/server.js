/**
 * Bunny VN Translator Local Studio Server (Zero External Dependencies).
 * Serves the Svelte-style studio UI, mascot assets, REST API, SSE live progress stream,
 * native Windows folder picker, and Live Dialogue Hook endpoint.
 */

const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { execFile } = require('node:child_process');
const { VNDatabase } = require('./core/database');
const { scanAndUpsertProject } = require('./core/scanner');
const { PROVIDER_CATALOG, translateBatch } = require('./core/providers');
const { maskTokens, unmaskTokens } = require('./core/tokenizer');
const {
  estimateTranslationRun,
  runProjectTranslation,
  runProjectRefiner,
  scanSuspiciousTranslations
} = require('./core/translator');
const { exportVNProject } = require('./core/exporter');

const DEFAULT_DB_PATH = path.resolve(__dirname, '../../storage/bunny_vn_cache.db');
const ASSETS_DIR = path.resolve(__dirname, '../ui_sample/assets');
const UI_INDEX = path.resolve(__dirname, 'ui/index.html');

function sendJson(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store'
  });
  res.end(body);
}

async function readJsonBody(req) {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const raw = Buffer.concat(chunks).toString('utf8').trim();
  return raw ? JSON.parse(raw) : {};
}

function openNativeFolderDialog(description = 'Select Visual Novel Game Folder') {
  return new Promise((resolve) => {
    if (process.platform !== 'win32') return resolve(null);
    const ps = [
      'Add-Type -AssemblyName System.Windows.Forms;',
      '$d = New-Object System.Windows.Forms.FolderBrowserDialog;',
      `$d.Description = '${description.replace(/'/g, "''")}';`,
      '$d.UseDescriptionForTitle = $true;',
      'if ($d.ShowDialog() -eq [System.Windows.Forms.DialogResult]::OK) { Write-Output $d.SelectedPath }'
    ].join(' ');
    execFile('powershell.exe', ['-NoProfile', '-STA', '-Command', ps], { windowsHide: false }, (err, stdout) => {
      if (err) return resolve(null);
      const selected = String(stdout || '').trim();
      resolve(selected || null);
    });
  });
}

function readWindowsClipboard() {
  return new Promise((resolve) => {
    if (process.platform !== 'win32') return resolve('');
    execFile('powershell.exe', ['-NoProfile', '-STA', '-Command', 'Get-Clipboard -Raw'], { windowsHide: true }, (err, stdout) => {
      if (err) return resolve('');
      resolve(String(stdout || '').trim());
    });
  });
}

function startServer({ port = 4872, dbPath = DEFAULT_DB_PATH, openWindow = false } = {}) {
  const db = new VNDatabase(dbPath);
  const sseClients = new Set();
  let activeRunController = null;

  function broadcast(event, data) {
    const payload = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
    for (const client of sseClients) {
      client.write(payload);
    }
  }

  const server = http.createServer(async (req, res) => {
    const urlObj = new URL(req.url, `http://127.0.0.1:${port}`);
    const pathname = urlObj.pathname;

    try {
      // Static UI & Mascot Assets
      if (req.method === 'GET' && pathname === '/') {
        const html = fs.readFileSync(UI_INDEX, 'utf8');
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        return res.end(html);
      }

      if (req.method === 'GET' && pathname.startsWith('/assets/')) {
        const fileName = path.basename(pathname);
        const filePath = path.join(ASSETS_DIR, fileName);
        if (!fs.existsSync(filePath)) {
          res.writeHead(404);
          return res.end('Not found');
        }
        const ext = path.extname(fileName).toLowerCase();
        const mime = ext === '.svg' ? 'image/svg+xml' : ext === '.png' ? 'image/png' : 'image/jpeg';
        res.writeHead(200, { 'Content-Type': mime });
        return fs.createReadStream(filePath).pipe(res);
      }

      if (req.method === 'GET' && pathname === '/api/events') {
        res.writeHead(200, {
          'Content-Type': 'text/event-stream',
          'Cache-Control': 'no-cache',
          Connection: 'keep-alive'
        });
        res.write('event: connected\ndata: {"ok":true}\n\n');
        sseClients.add(res);
        req.on('close', () => sseClients.delete(res));
        return;
      }

      // System & BYOK Keys
      if (req.method === 'GET' && pathname === '/api/providers') {
        const configured = new Set(db.listConfiguredProviders().map((p) => p.provider));
        return sendJson(res, 200, {
          providers: PROVIDER_CATALOG.map((p) => ({ ...p, hasKey: configured.has(p.id) }))
        });
      }

      if (req.method === 'POST' && pathname === '/api/keys') {
        const body = await readJsonBody(req);
        db.setApiKey(body.provider, body.apiKey);
        return sendJson(res, 200, { ok: true });
      }

      if (req.method === 'POST' && pathname === '/api/pick-folder') {
        const selected = await openNativeFolderDialog(urlObj.searchParams.get('title') || 'Select Folder');
        return sendJson(res, 200, { path: selected });
      }

      // Projects CRUD & Scan
      if (req.method === 'GET' && pathname === '/api/projects') {
        return sendJson(res, 200, { projects: db.listProjects() });
      }

      if (req.method === 'POST' && pathname === '/api/projects/scan') {
        const body = await readJsonBody(req);
        if (!body.gameDir) return sendJson(res, 400, { error: 'gameDir is required' });
        const result = await scanAndUpsertProject({
          db,
          gameDir: body.gameDir,
          name: body.name || '',
          sourceLang: body.sourceLang || 'auto',
          targetLang: body.targetLang || 'en'
        });
        return sendJson(res, 200, result);
      }

      const projectMatch = pathname.match(/^\/api\/projects\/([^/]+)$/);
      if (projectMatch) {
        const id = decodeURIComponent(projectMatch[1]);
        if (req.method === 'GET') {
          const project = db.getProject(id);
          if (!project) return sendJson(res, 404, { error: 'Project not found' });
          const files = db.getProjectFilesSummary(id);
          const glossary = db.getGlossary(id);
          return sendJson(res, 200, { project, files, glossary });
        }
        if (req.method === 'DELETE') {
          db.deleteProject(id);
          return sendJson(res, 200, { ok: true });
        }
      }

      // Units query
      const unitsMatch = pathname.match(/^\/api\/projects\/([^/]+)\/units$/);
      if (unitsMatch && req.method === 'GET') {
        const id = decodeURIComponent(unitsMatch[1]);
        const data = db.getUnits(id, {
          status: urlObj.searchParams.get('status') || 'all',
          file: urlObj.searchParams.get('file') || 'all',
          search: urlObj.searchParams.get('search') || '',
          limit: Number(urlObj.searchParams.get('limit') || 200),
          offset: Number(urlObj.searchParams.get('offset') || 0)
        });
        return sendJson(res, 200, data);
      }

      // Edit / Lock / Reset individual unit
      const unitUpdateMatch = pathname.match(/^\/api\/units\/(\d+)$/);
      if (unitUpdateMatch && req.method === 'PATCH') {
        const unitId = Number(unitUpdateMatch[1]);
        const body = await readJsonBody(req);
        if (body.reset) {
          db.resetUnitToSource(unitId);
        } else {
          db.updateUnitTranslation(
            unitId,
            body.translated_text ?? '',
            body.status || 'edited',
            typeof body.locked === 'boolean' ? body.locked : null
          );
        }
        return sendJson(res, 200, { ok: true });
      }

      // Glossary
      const glossaryMatch = pathname.match(/^\/api\/projects\/([^/]+)\/glossary$/);
      if (glossaryMatch) {
        const id = decodeURIComponent(glossaryMatch[1]);
        if (req.method === 'POST') {
          const body = await readJsonBody(req);
          db.upsertGlossaryEntry(id, body.source_term, body.target_term, body.category || 'manual', false);
          return sendJson(res, 200, { glossary: db.getGlossary(id) });
        }
        if (req.method === 'DELETE') {
          const entryId = Number(urlObj.searchParams.get('entryId'));
          db.deleteGlossaryEntry(entryId);
          return sendJson(res, 200, { glossary: db.getGlossary(id) });
        }
      }

      // Estimate, Translate, Stop, Verify, Refine, Export
      const actionMatch = pathname.match(/^\/api\/projects\/([^/]+)\/(estimate|translate|verify|refine|export)$/);
      if (actionMatch && req.method === 'POST') {
        const id = decodeURIComponent(actionMatch[1]);
        const action = actionMatch[2];
        const body = await readJsonBody(req);

        if (action === 'estimate') {
          const p = db.getProject(id);
          const units = db.getAllUnitsForExport(id);
          return sendJson(res, 200, estimateTranslationRun(units, db, p.source_lang, p.target_lang));
        }

        if (action === 'translate') {
          if (activeRunController) activeRunController.abort();
          activeRunController = new AbortController();

          // Run async and notify via SSE
          runProjectTranslation({
            db,
            projectId: id,
            provider: body.provider || 'offline_test',
            model: body.model || '',
            baseUrl: body.baseUrl || '',
            customInstructions: body.customInstructions || '',
            batchSize: Number(body.batchSize || 20),
            includeMixed: body.includeMixed !== false,
            onlyFile: body.onlyFile || 'all',
            abortSignal: activeRunController.signal,
            onProgress: (ev) => broadcast('progress', { projectId: id, ...ev })
          }).then((summary) => {
            activeRunController = null;
            broadcast('completed', { projectId: id, summary, project: db.getProject(id) });
          }).catch((err) => {
            activeRunController = null;
            broadcast('run_error', { projectId: id, error: err.message });
          });

          return sendJson(res, 202, { started: true });
        }

        if (action === 'verify') {
          const report = scanSuspiciousTranslations(db, id);
          return sendJson(res, 200, { report, project: db.getProject(id) });
        }

        if (action === 'refine') {
          const summary = await runProjectRefiner({
            db,
            projectId: id,
            provider: body.provider || 'gemini',
            model: body.model || '',
            baseUrl: body.baseUrl || ''
          });
          return sendJson(res, 200, { summary, project: db.getProject(id) });
        }

        if (action === 'export') {
          if (!body.outputDir) return sendJson(res, 400, { error: 'outputDir is required' });
          const receipt = await exportVNProject({
            db,
            projectId: id,
            outputDir: body.outputDir,
            patchOnly: Boolean(body.patchOnly)
          });
          return sendJson(res, 200, { receipt });
        }
      }

      if (req.method === 'POST' && pathname === '/api/translate/abort') {
        if (activeRunController) {
          activeRunController.abort();
          activeRunController = null;
        }
        return sendJson(res, 200, { aborted: true });
      }

      // Live Clipboard / Hook Dialogue Translator (for encrypted commercial VNs)
      if (req.method === 'POST' && pathname === '/api/live-translate') {
        const body = await readJsonBody(req);
        const rawText = body.useClipboard ? await readWindowsClipboard() : (body.text || '');
        if (!rawText) return sendJson(res, 200, { source: '', translated: '', unchanged: true });

        const provider = body.provider || 'offline_test';
        const targetLang = body.targetLang || 'en';
        const cached = db.lookupTM(rawText, 'auto', targetLang);
        if (cached) {
          return sendJson(res, 200, { source: rawText, translated: cached.translated_text, cached: true });
        }

        const masked = maskTokens(rawText, 'generic');
        const apiKey = provider === 'offline_test' || provider === 'google_free' ? '' : (db.getApiKey(provider) || '');
        const [out] = await translateBatch({
          provider,
          apiKey,
          model: body.model || '',
          items: [{ batchIdx: 0, maskedText: masked.masked, unit_type: 'dialogue' }],
          sourceLang: 'auto',
          targetLang
        });
        const restored = unmaskTokens(out, masked.tokens);
        db.saveTM(rawText, 'auto', targetLang, restored.text, provider);
        return sendJson(res, 200, { source: rawText, translated: restored.text, cached: false });
      }

      return sendJson(res, 404, { error: `Unknown endpoint: ${req.method} ${pathname}` });
    } catch (err) {
      return sendJson(res, 500, { error: err.message });
    }
  });

  return new Promise((resolve) => {
    server.listen(port, '127.0.0.1', () => {
      const actualPort = server.address().port;
      const address = `http://127.0.0.1:${actualPort}`;
      console.log(`Bunny VN Translator Studio running at ${address}`);
      if (openWindow && process.platform === 'win32') {
        const edgePath = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
        if (fs.existsSync(edgePath)) {
          execFile(edgePath, [`--app=${address}`, '--window-size=1320,840'], { windowsHide: false }, () => {});
        }
      }
      resolve({ server, db, address, port: actualPort });
    });
  });
}

if (require.main === module) {
  startServer({ port: Number(process.env.PORT || 4872), openWindow: process.argv.includes('--app') });
}

module.exports = { startServer };
