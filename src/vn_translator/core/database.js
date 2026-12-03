/**
 * SQLite Persistence Layer (node:sqlite) + Windows DPAPI Encrypted Key Vault.
 * Zero external dependencies. Persists VN projects, extraction units,
 * translation memory (cache), glossaries, and DPAPI-protected API keys.
 */

const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { DatabaseSync } = require('node:sqlite');

class VNDatabase {
  /**
   * @param {string} dbPath Path to SQLite database file (or ':memory:' for tests)
   */
  constructor(dbPath) {
    if (dbPath !== ':memory:') {
      fs.mkdirSync(path.dirname(dbPath), { recursive: true });
    }
    this.dbPath = dbPath;
    this.db = new DatabaseSync(dbPath);
    this.initSchema();
  }

  initSchema() {
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA foreign_keys = ON;

      CREATE TABLE IF NOT EXISTS projects (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        game_path TEXT NOT NULL,
        engine TEXT NOT NULL,
        source_lang TEXT NOT NULL DEFAULT 'auto',
        target_lang TEXT NOT NULL DEFAULT 'en',
        total_units INTEGER NOT NULL DEFAULT 0,
        translated_units INTEGER NOT NULL DEFAULT 0,
        locked_units INTEGER NOT NULL DEFAULT 0,
        untranslated_units INTEGER NOT NULL DEFAULT 0,
        excluded_units INTEGER NOT NULL DEFAULT 0,
        detection_notes TEXT DEFAULT '[]',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS units (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
        file_path TEXT NOT NULL,
        unit_key TEXT NOT NULL,
        unit_type TEXT NOT NULL DEFAULT 'dialogue',
        speaker TEXT DEFAULT '',
        source_text TEXT NOT NULL,
        translated_text TEXT DEFAULT '',
        status TEXT NOT NULL,
        reason TEXT DEFAULT '',
        locked INTEGER NOT NULL DEFAULT 0,
        metadata_json TEXT DEFAULT '{}',
        updated_at TEXT NOT NULL,
        UNIQUE(project_id, file_path, unit_key)
      );

      CREATE INDEX IF NOT EXISTS idx_units_project_status ON units(project_id, status);
      CREATE INDEX IF NOT EXISTS idx_units_project_file ON units(project_id, file_path);

      CREATE TABLE IF NOT EXISTS glossary (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
        source_term TEXT NOT NULL,
        target_term TEXT NOT NULL,
        category TEXT DEFAULT 'term',
        auto_extracted INTEGER NOT NULL DEFAULT 0,
        UNIQUE(project_id, source_term)
      );

      CREATE TABLE IF NOT EXISTS translation_memory (
        source_text TEXT NOT NULL,
        source_lang TEXT NOT NULL,
        target_lang TEXT NOT NULL,
        translated_text TEXT NOT NULL,
        provider TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        PRIMARY KEY (source_text, source_lang, target_lang)
      );

      CREATE TABLE IF NOT EXISTS api_keys (
        provider TEXT PRIMARY KEY,
        encrypted_value TEXT NOT NULL,
        protection_mode TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
    `);
  }

  saveProject(project) {
    const now = new Date().toISOString();
    const stmt = this.db.prepare(`
      INSERT INTO projects (
        id, name, game_path, engine, source_lang, target_lang,
        total_units, translated_units, locked_units, untranslated_units, excluded_units,
        detection_notes, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        name = excluded.name,
        game_path = excluded.game_path,
        engine = excluded.engine,
        source_lang = excluded.source_lang,
        target_lang = excluded.target_lang,
        total_units = excluded.total_units,
        translated_units = excluded.translated_units,
        locked_units = excluded.locked_units,
        untranslated_units = excluded.untranslated_units,
        excluded_units = excluded.excluded_units,
        detection_notes = excluded.detection_notes,
        updated_at = excluded.updated_at
    `);
    stmt.run(
      project.id,
      project.name,
      project.game_path,
      project.engine,
      project.source_lang || 'auto',
      project.target_lang || 'en',
      project.total_units || 0,
      project.translated_units || 0,
      project.locked_units || 0,
      project.untranslated_units || 0,
      project.excluded_units || 0,
      JSON.stringify(project.detection_notes || []),
      project.created_at || now,
      now
    );
  }

  getProject(id) {
    const row = this.db.prepare('SELECT * FROM projects WHERE id = ?').get(id);
    if (!row) return null;
    row.detection_notes = JSON.parse(row.detection_notes || '[]');
    return row;
  }

  listProjects() {
    return this.db
      .prepare('SELECT * FROM projects ORDER BY updated_at DESC')
      .all()
      .map((row) => ({
        ...row,
        detection_notes: JSON.parse(row.detection_notes || '[]')
      }));
  }

  deleteProject(id) {
    this.db.prepare('DELETE FROM projects WHERE id = ?').run(id);
  }

  /**
   * Inserts or updates scanned units while preserving existing manual/locked translations on rescan.
   */
  upsertUnits(projectId, units) {
    const now = new Date().toISOString();
    const insertStmt = this.db.prepare(`
      INSERT INTO units (
        project_id, file_path, unit_key, unit_type, speaker,
        source_text, translated_text, status, reason, locked, metadata_json, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(project_id, file_path, unit_key) DO UPDATE SET
        unit_type = excluded.unit_type,
        speaker = excluded.speaker,
        source_text = excluded.source_text,
        metadata_json = excluded.metadata_json,
        -- Keep manually edited or locked translations when rescanning updated game files
        translated_text = CASE
          WHEN units.status IN ('edited', 'translated', 'translated_locked') AND units.translated_text != ''
            THEN units.translated_text
          ELSE excluded.translated_text
        END,
        status = CASE
          WHEN units.status IN ('edited', 'translated', 'translated_locked') AND units.translated_text != ''
            THEN units.status
          ELSE excluded.status
        END,
        locked = CASE
          WHEN units.status IN ('edited', 'translated_locked') THEN units.locked
          ELSE excluded.locked
        END,
        updated_at = excluded.updated_at
    `);

    this.db.exec('BEGIN');
    try {
      for (const u of units) {
        insertStmt.run(
          projectId,
          u.file_path,
          u.unit_key,
          u.unit_type || 'dialogue',
          u.speaker || '',
          u.source_text,
          u.translated_text || '',
          u.status,
          u.reason || '',
          u.locked ? 1 : 0,
          JSON.stringify(u.metadata || {}),
          now
        );
      }
      this.db.exec('COMMIT');
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }

    this.refreshProjectCounts(projectId);
  }

  refreshProjectCounts(projectId) {
    const stats = this.db
      .prepare(`
        SELECT
          COUNT(*) as total,
          SUM(CASE WHEN status IN ('translated', 'edited') THEN 1 ELSE 0 END) as translated,
          SUM(CASE WHEN status = 'translated_locked' THEN 1 ELSE 0 END) as locked,
          SUM(CASE WHEN status IN ('untranslated', 'partial_mixed', 'failed') THEN 1 ELSE 0 END) as untranslated,
          SUM(CASE WHEN status = 'excluded_code' THEN 1 ELSE 0 END) as excluded
        FROM units WHERE project_id = ?
      `)
      .get(projectId);

    this.db
      .prepare(`
        UPDATE projects
        SET total_units = ?, translated_units = ?, locked_units = ?, untranslated_units = ?, excluded_units = ?, updated_at = ?
        WHERE id = ?
      `)
      .run(
        stats.total || 0,
        stats.translated || 0,
        stats.locked || 0,
        stats.untranslated || 0,
        stats.excluded || 0,
        new Date().toISOString(),
        projectId
      );
  }

  getUnits(projectId, { status = 'all', file = 'all', search = '', limit = 500, offset = 0 } = {}) {
    const conditions = ['project_id = ?'];
    const params = [projectId];

    if (status && status !== 'all') {
      if (status === 'pending') {
        conditions.push("status IN ('untranslated', 'partial_mixed', 'failed')");
      } else if (status === 'done') {
        conditions.push("status IN ('translated', 'edited', 'translated_locked')");
      } else {
        conditions.push('status = ?');
        params.push(status);
      }
    }
    if (file && file !== 'all') {
      conditions.push('file_path = ?');
      params.push(file);
    }
    if (search) {
      conditions.push('(source_text LIKE ? OR translated_text LIKE ? OR speaker LIKE ?)');
      const q = `%${search}%`;
      params.push(q, q, q);
    }

    const where = conditions.join(' AND ');
    const rows = this.db
      .prepare(`SELECT * FROM units WHERE ${where} ORDER BY id ASC LIMIT ? OFFSET ?`)
      .all(...params, limit, offset);

    const countRow = this.db
      .prepare(`SELECT COUNT(*) as total FROM units WHERE ${where}`)
      .get(...params);

    return {
      total: countRow.total,
      units: rows.map((r) => ({ ...r, locked: Boolean(r.locked), metadata: JSON.parse(r.metadata_json || '{}') }))
    };
  }

  getAllUnitsForExport(projectId) {
    return this.db
      .prepare('SELECT * FROM units WHERE project_id = ? ORDER BY id ASC')
      .all(projectId)
      .map((r) => ({ ...r, locked: Boolean(r.locked), metadata: JSON.parse(r.metadata_json || '{}') }));
  }

  getProjectFilesSummary(projectId) {
    return this.db
      .prepare(`
        SELECT
          file_path,
          COUNT(*) as total,
          SUM(CASE WHEN status IN ('untranslated', 'partial_mixed', 'failed') THEN 1 ELSE 0 END) as pending,
          SUM(CASE WHEN status = 'translated_locked' THEN 1 ELSE 0 END) as pre_translated,
          SUM(CASE WHEN status IN ('translated', 'edited') THEN 1 ELSE 0 END) as newly_translated
        FROM units
        WHERE project_id = ? AND status != 'excluded_code'
        GROUP BY file_path
        ORDER BY file_path ASC
      `)
      .all(projectId);
  }

  updateUnitTranslation(unitId, translatedText, status = 'edited', locked = null) {
    const now = new Date().toISOString();
    if (locked === null) {
      this.db
        .prepare('UPDATE units SET translated_text = ?, status = ?, updated_at = ? WHERE id = ?')
        .run(translatedText, status, now, unitId);
    } else {
      this.db
        .prepare('UPDATE units SET translated_text = ?, status = ?, locked = ?, updated_at = ? WHERE id = ?')
        .run(translatedText, status, locked ? 1 : 0, now, unitId);
    }
    const row = this.db.prepare('SELECT project_id FROM units WHERE id = ?').get(unitId);
    if (row) this.refreshProjectCounts(row.project_id);
  }

  resetUnitToSource(unitId) {
    const row = this.db.prepare('SELECT * FROM units WHERE id = ?').get(unitId);
    if (!row) return;
    this.db
      .prepare("UPDATE units SET translated_text = '', status = 'untranslated', locked = 0, updated_at = ? WHERE id = ?")
      .run(new Date().toISOString(), unitId);
    this.refreshProjectCounts(row.project_id);
  }

  getGlossary(projectId) {
    return this.db
      .prepare('SELECT * FROM glossary WHERE project_id = ? ORDER BY auto_extracted ASC, id ASC')
      .all(projectId);
  }

  upsertGlossaryEntry(projectId, sourceTerm, targetTerm, category = 'term', autoExtracted = false) {
    this.db
      .prepare(`
        INSERT INTO glossary (project_id, source_term, target_term, category, auto_extracted)
        VALUES (?, ?, ?, ?, ?)
        ON CONFLICT(project_id, source_term) DO UPDATE SET
          target_term = excluded.target_term,
          category = excluded.category
      `)
      .run(projectId, sourceTerm.trim(), targetTerm.trim(), category, autoExtracted ? 1 : 0);
  }

  deleteGlossaryEntry(entryId) {
    this.db.prepare('DELETE FROM glossary WHERE id = ?').run(entryId);
  }

  lookupTM(sourceText, sourceLang, targetLang) {
    return this.db
      .prepare('SELECT translated_text, provider FROM translation_memory WHERE source_text = ? AND source_lang = ? AND target_lang = ?')
      .get(sourceText, sourceLang, targetLang);
  }

  saveTM(sourceText, sourceLang, targetLang, translatedText, provider) {
    this.db
      .prepare(`
        INSERT INTO translation_memory (source_text, source_lang, target_lang, translated_text, provider, updated_at)
        VALUES (?, ?, ?, ?, ?, ?)
        ON CONFLICT(source_text, source_lang, target_lang) DO UPDATE SET
          translated_text = excluded.translated_text,
          provider = excluded.provider,
          updated_at = excluded.updated_at
      `)
      .run(sourceText, sourceLang, targetLang, translatedText, provider, new Date().toISOString());
  }

  /**
   * Protects user BYOK API keys using Windows DPAPI (CurrentUser scope).
   */
  setApiKey(provider, plainKey) {
    const clean = String(plainKey || '').trim();
    if (!clean) {
      this.db.prepare('DELETE FROM api_keys WHERE provider = ?').run(provider);
      return;
    }

    let encryptedValue = '';
    let protectionMode = 'dpapi';

    if (process.platform === 'win32') {
      try {
        const b64Plain = Buffer.from(clean, 'utf8').toString('base64');
        const psScript = [
          'Add-Type -AssemblyName System.Security;',
          `$bytes = [Convert]::FromBase64String('${b64Plain}');`,
          '$enc = [System.Security.Cryptography.ProtectedData]::Protect($bytes, $null, [System.Security.Cryptography.DataProtectionScope]::CurrentUser);',
          '[Convert]::ToBase64String($enc)'
        ].join(' ');
        encryptedValue = execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', psScript], {
          encoding: 'utf8',
          windowsHide: true
        }).trim();
      } catch {
        protectionMode = 'base64_fallback';
        encryptedValue = Buffer.from(clean, 'utf8').toString('base64');
      }
    } else {
      protectionMode = 'base64_fallback';
      encryptedValue = Buffer.from(clean, 'utf8').toString('base64');
    }

    this.db
      .prepare(`
        INSERT INTO api_keys (provider, encrypted_value, protection_mode, updated_at)
        VALUES (?, ?, ?, ?)
        ON CONFLICT(provider) DO UPDATE SET
          encrypted_value = excluded.encrypted_value,
          protection_mode = excluded.protection_mode,
          updated_at = excluded.updated_at
      `)
      .run(provider, encryptedValue, protectionMode, new Date().toISOString());
  }

  getApiKey(provider) {
    const row = this.db.prepare('SELECT * FROM api_keys WHERE provider = ?').get(provider);
    if (!row) return null;

    if (row.protection_mode === 'dpapi' && process.platform === 'win32') {
      const psScript = [
        'Add-Type -AssemblyName System.Security;',
        `$enc = [Convert]::FromBase64String('${row.encrypted_value}');`,
        '$dec = [System.Security.Cryptography.ProtectedData]::Unprotect($enc, $null, [System.Security.Cryptography.DataProtectionScope]::CurrentUser);',
        '[System.Text.Encoding]::UTF8.GetString($dec)'
      ].join(' ');
      return execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', psScript], {
        encoding: 'utf8',
        windowsHide: true
      }).trim();
    }

    return Buffer.from(row.encrypted_value, 'base64').toString('utf8');
  }

  listConfiguredProviders() {
    return this.db
      .prepare('SELECT provider, protection_mode, updated_at FROM api_keys')
      .all();
  }

  close() {
    this.db.close();
  }
}

module.exports = { VNDatabase };
