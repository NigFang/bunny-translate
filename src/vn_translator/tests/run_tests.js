const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const zlib = require('node:zlib');

const { maskTokens, unmaskTokens } = require('../core/tokenizer');
const { classifyTranslationUnit } = require('../core/language');
const { VNDatabase } = require('../core/database');
const { scanAndUpsertProject } = require('../core/scanner');
const { runProjectTranslation, scanSuspiciousTranslations } = require('../core/translator');
const { exportVNProject } = require('../core/exporter');
const { readRpaTextScripts, parseRpycBuffer } = require('../engines/renpy');
const { startServer } = require('../server');

let passed = 0;
async function test(name, fn) {
  try {
    await fn();
    console.log(`✅ PASS: ${name}`);
    passed++;
  } catch (err) {
    console.error(`❌ FAIL: ${name}`);
    console.error(err);
    process.exitCode = 1;
  }
}

/**
 * Helper to create a valid Python pickle dict { "bonus.rpy": [(offset, len, b"")] }
 * for testing the pure-Node RPA-3.0 reader.
 */
function buildMockRpa3(outPath, entryName, contentText) {
  const key = 0x12345678;
  const contentBuf = Buffer.from(contentText, 'utf8');
  const headerPad = Buffer.from('RPA-3.0 0000000000000000 12345678\n', 'latin1');
  const dataOffset = headerPad.length;

  // Build minimal pickle protocol 2: PROTO 2, EMPTY_DICT, SHORT_BINUNICODE key, EMPTY_LIST, TUPLE3(offset^key, len^key, empty bytes), APPEND, SETITEM, STOP
  const nameBuf = Buffer.from(entryName, 'utf8');
  const xorOffset = (dataOffset ^ key) >>> 0;
  const xorLen = (contentBuf.length ^ key) >>> 0;

  const chunks = [];
  chunks.push(Buffer.from([0x80, 0x02])); // PROTO 2
  chunks.push(Buffer.from([0x7d])); // EMPTY_DICT
  chunks.push(Buffer.from([0x8c, nameBuf.length]));
  chunks.push(nameBuf);
  chunks.push(Buffer.from([0x5d])); // EMPTY_LIST

  const int32 = (n) => {
    const b = Buffer.alloc(5);
    b[0] = 0x4a; // BININT
    b.writeInt32LE(n | 0, 1);
    return b;
  };
  chunks.push(int32(xorOffset));
  chunks.push(int32(xorLen));
  chunks.push(Buffer.from([0x43, 0x00])); // SHORT_BINBYTES len 0
  chunks.push(Buffer.from([0x87])); // TUPLE3
  chunks.push(Buffer.from([0x61])); // APPEND
  chunks.push(Buffer.from([0x73])); // SETITEM
  chunks.push(Buffer.from([0x2e])); // STOP

  const compressedIndex = zlib.deflateSync(Buffer.concat(chunks));
  const indexOffset = dataOffset + contentBuf.length;
  const realHeader = Buffer.from(`RPA-3.0 ${indexOffset.toString(16).padStart(16, '0')} 12345678\n`, 'latin1');
  assert.equal(realHeader.length, headerPad.length);

  fs.writeFileSync(outPath, Buffer.concat([realHeader, contentBuf, compressedIndex]));
}

async function runAll() {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'bunny_vn_test_'));

  try {
    await test('1. Engine-aware token masking & tolerant restoration', async () => {
      const m1 = maskTokens('\\C[2]勇者\\N[1]は\\V[5]ゴールドを得た！\\.', 'rpgmaker');
      assert.equal(m1.tokens.length, 4);
      assert.ok(m1.masked.includes('{{T0}}') && m1.masked.includes('{{T3}}'));

      // Simulate LLM adding minor whitespace inside placeholder
      const simulated = '{{ t0 }}Hero {{T1}} obtained {{T2}} Gold!{{T3}}';
      const u1 = unmaskTokens(simulated, m1.tokens);
      assert.equal(u1.valid, true);
      assert.equal(u1.text, '\\C[2]Hero \\N[1] obtained \\V[5] Gold!\\.');

      const m2 = maskTokens('{i}[player_name]{/i}は言った', 'renpy');
      assert.equal(m2.tokens.length, 3);
      const u2 = unmaskTokens('{{T0}}{{T1}}{{T2}} said', m2.tokens);
      assert.equal(u2.text, '{i}[player_name]{/i} said');
    });

    await test('2. Half-translated classifier detects locked, empty, untouched copy, mixed, and code lines', async () => {
      assert.equal(classifyTranslationUnit({ sourceText: 'images/bg_room.png' }).status, 'excluded_code');
      assert.equal(
        classifyTranslationUnit({ sourceText: 'おはよう', existingTarget: 'Good morning!', hasSeparateSlot: true }).status,
        'translated_locked'
      );
      assert.equal(
        classifyTranslationUnit({ sourceText: 'おはよう', existingTarget: '', hasSeparateSlot: true }).status,
        'untranslated'
      );
      assert.equal(
        classifyTranslationUnit({ sourceText: 'こんにちは', existingTarget: 'こんにちは', hasSeparateSlot: true }).status,
        'untranslated'
      );
      assert.equal(
        classifyTranslationUnit({ sourceText: '秋葉原に行った', existingTarget: 'I went to 秋葉原.', hasSeparateSlot: true }).status,
        'partial_mixed'
      );
    });

    await test('3. Half-translated RenPy VN scan, glossary learning, finish translation, & safe export', async () => {
      const vnDir = path.join(tmpRoot, 'half_renpy_vn');
      const gameDir = path.join(vnDir, 'game');
      const tlDir = path.join(gameDir, 'tl', 'english');
      fs.mkdirSync(tlDir, { recursive: true });

      fs.writeFileSync(path.join(gameDir, 'script.rpy'), [
        'define s = Character("さくら")',
        'label start:',
        '    s "おはようございます"',
        '    s "こんにちは"',
        '    "秋葉原に行った"',
        '    "これは第2章の新しいセリフです！"',
        '    $ ui_btn = _("設定")',
        '    menu:',
        '        "はい":',
        '            jump yes_path'
      ].join('\n'), 'utf8');

      fs.writeFileSync(path.join(tlDir, 'script.rpy'), [
        'translate english start_line_1:',
        '    # s "おはようございます"',
        '    s "Good morning, Senpai! (HUMAN TRANSLATION)"',
        '',
        'translate english start_line_2:',
        '    # s "こんにちは"',
        '    s ""',
        '',
        'translate english start_line_3:',
        '    # "秋葉原に行った"',
        '    "I went to 秋葉原."',
        '',
        'translate english strings:',
        '    old "さくら"',
        '    new "Sakura"'
      ].join('\n'), 'utf8');

      const db = new VNDatabase(':memory:');
      const scan = await scanAndUpsertProject({ db, gameDir: vnDir, sourceLang: 'auto', targetLang: 'en' });

      assert.equal(scan.project.engine, 'renpy');
      // Must preserve human translated line 1 + "Sakura" (2 locked), and find empty + mixed + Chapter 2 base lines
      assert.ok(scan.project.locked_units >= 2, `Expected >=2 locked, got ${scan.project.locked_units}`);
      assert.ok(scan.project.untranslated_units >= 4, `Expected >=4 pending, got ${scan.project.untranslated_units}`);
      assert.ok(scan.glossarySeeded >= 1, 'Expected Sakura auto-learned into glossary');

      const runSummary = await runProjectTranslation({
        db,
        projectId: scan.project.id,
        provider: 'offline_test'
      });
      assert.equal(runSummary.failed, 0);
      assert.ok(runSummary.translatedByApi >= 4);

      const outDir = path.join(tmpRoot, 'half_renpy_vn_out');
      await assert.rejects(() => exportVNProject({ db, projectId: scan.project.id, outputDir: vnDir }), /Safety guard/);

      const receipt = await exportVNProject({ db, projectId: scan.project.id, outputDir: outDir });
      assert.equal(receipt.completionPercent, 100);

      // Verify existing human translation was NEVER overwritten!
      const exportedTl = fs.readFileSync(path.join(outDir, 'game', 'tl', 'english', 'script.rpy'), 'utf8');
      assert.ok(exportedTl.includes('Good morning, Senpai! (HUMAN TRANSLATION)'));
      assert.ok(exportedTl.includes('s "Hello"')); // filled empty line!
      assert.ok(!exportedTl.includes('I went to 秋葉原.')); // finished mixed line!

      // Verify Chapter 2 runtime hook & strings file were generated cleanly
      assert.ok(fs.existsSync(path.join(outDir, 'game', 'bunny_tl_runtime.rpy')));
      assert.ok(fs.existsSync(path.join(outDir, 'game', 'bunny_tl_data.json')));
      assert.ok(fs.existsSync(path.join(outDir, 'game', 'tl', 'english', 'bunny_strings.rpy')));
      const hookJson = JSON.parse(fs.readFileSync(path.join(outDir, 'game', 'bunny_tl_data.json'), 'utf8'));
      assert.ok(hookJson['これは第2章の新しいセリフです！']);

      db.close();
    });

    await test('4. Pure-Node RPA-3.0 archive extraction test', async () => {
      const rpaPath = path.join(tmpRoot, 'archive.rpa');
      const sampleScript = 'label secret_bonus:\n    "ありがとう"\n';
      buildMockRpa3(rpaPath, 'bonus.rpy', sampleScript);
      const extracted = readRpaTextScripts(rpaPath);
      assert.equal(extracted.length, 1);
      assert.ok(extracted[0].content.includes('ありがとう'));
    });

    await test('5. Half-translated RPG Maker MV VN (grouped 401 dialogue + token masking + word wrap)', async () => {
      const rmDir = path.join(tmpRoot, 'half_rpgm');
      const dataDir = path.join(rmDir, 'www', 'data');
      fs.mkdirSync(dataDir, { recursive: true });

      fs.writeFileSync(path.join(dataDir, 'System.json'), JSON.stringify({
        gameTitle: 'テストゲーム',
        terms: { commands: ['戦う', 'Item', null], messages: { saveMessage: 'セーブしますか？' } }
      }));

      fs.writeFileSync(path.join(dataDir, 'Actors.json'), JSON.stringify([
        null,
        { id: 1, name: 'Sakura', nickname: '花', profile: '学園の生徒' }
      ]));

      fs.writeFileSync(path.join(dataDir, 'Map001.json'), JSON.stringify({
        displayName: '始まりの町',
        events: [
          null,
          {
            id: 1,
            pages: [
              {
                list: [
                  { code: 101, indent: 0, parameters: ['Actor1', 0, 0, 2, 'Sakura'] },
                  { code: 401, indent: 0, parameters: ['Welcome to the guild, \\N[1]!'] },
                  { code: 401, indent: 0, parameters: ['Please sign in first.'] },
                  { code: 101, indent: 0, parameters: ['Actor1', 0, 0, 2] },
                  { code: 401, indent: 0, parameters: ['\\C[2]おはようございます'] },
                  { code: 401, indent: 0, parameters: ['ありがとう'] },
                  { code: 102, indent: 0, parameters: [['はい', 'いいえ'], 1] },
                  { code: 0, indent: 0, parameters: [] }
                ]
              }
            ]
          }
        ]
      }));

      const db = new VNDatabase(':memory:');
      const scan = await scanAndUpsertProject({ db, gameDir: rmDir });
      assert.equal(scan.project.engine, 'rpgmaker_mv');
      assert.ok(scan.project.locked_units >= 2); // English dialogue block + "Sakura" + "Item"

      await runProjectTranslation({ db, projectId: scan.project.id, provider: 'offline_test' });
      const outDir = path.join(tmpRoot, 'half_rpgm_out');
      await exportVNProject({ db, projectId: scan.project.id, outputDir: outDir });

      const outMap = JSON.parse(fs.readFileSync(path.join(outDir, 'www', 'data', 'Map001.json'), 'utf8'));
      const list = outMap.events[1].pages[0].list;
      // Already translated English lines kept verbatim!
      assert.equal(list[1].parameters[0], 'Welcome to the guild, \\N[1]!');
      assert.equal(list[2].parameters[0], 'Please sign in first.');
      // Japanese block preserved \C[2] token cleanly!
      assert.ok(list[4].parameters[0].startsWith('\\C[2]'));
      // Choices translated
      const choiceCmd = list.find((c) => c.code === 102);
      assert.deepEqual(choiceCmd.parameters[0], ['Yes', 'No']);

      db.close();
    });

    await test('6. Kirikiri .ks Shift-JIS decoding, half-translated lines, & Gettext .po catalog', async () => {
      const ksDir = path.join(tmpRoot, 'kirikiri_test');
      fs.mkdirSync(ksDir, { recursive: true });

      // Shift-JIS bytes for "#さくら\nおはようございます[l][r]\nAlready translated English line.[l][r]\n"
      const sjisBytes = Buffer.from([
        0x23, 0x82, 0xb3, 0x82, 0xad, 0x82, 0xe7, 0x0a,
        0x82, 0xa8, 0x82, 0xcd, 0x82, 0xe6, 0x82, 0xa4, 0x82, 0xb2, 0x82, 0xb4, 0x82, 0xa2, 0x82, 0xdc, 0x82, 0xb7,
        0x5b, 0x6c, 0x5d, 0x5b, 0x72, 0x5d, 0x0a
      ]);
      const extraEng = Buffer.from('Already translated English line.[l][r]\n@bg storage="room.png"\n', 'utf8');
      fs.writeFileSync(path.join(ksDir, 'scene1.ks'), Buffer.concat([sjisBytes, extraEng]));

      const db = new VNDatabase(':memory:');
      const scan = await scanAndUpsertProject({ db, gameDir: ksDir });
      assert.equal(scan.project.engine, 'kirikiri');
      assert.equal(scan.project.locked_units, 1); // Already translated English line

      await runProjectTranslation({ db, projectId: scan.project.id, provider: 'offline_test' });
      const outDir = path.join(tmpRoot, 'kirikiri_out');
      await exportVNProject({ db, projectId: scan.project.id, outputDir: outDir });
      const outKs = fs.readFileSync(path.join(outDir, 'scene1.ks'), 'utf8');
      assert.ok(outKs.includes('Good morning[l][r]'));
      assert.ok(outKs.includes('Already translated English line.[l][r]'));
      assert.ok(outKs.includes('@bg storage="room.png"'));
      db.close();

      // Gettext .po half-translated test
      const poDir = path.join(tmpRoot, 'po_test');
      fs.mkdirSync(poDir, { recursive: true });
      fs.writeFileSync(path.join(poDir, 'game.po'), [
        'msgid ""',
        'msgstr "Content-Type: text/plain; charset=UTF-8\\n"',
        '',
        'msgid "セーブ"',
        'msgstr "Save Game"',
        '',
        'msgid "ロード"',
        'msgstr ""',
        ''
      ].join('\n'), 'utf8');

      const dbPo = new VNDatabase(':memory:');
      const poScan = await scanAndUpsertProject({ db: dbPo, gameDir: poDir });
      assert.equal(poScan.project.locked_units, 1);
      assert.equal(poScan.project.untranslated_units, 1);
      await runProjectTranslation({ db: dbPo, projectId: poScan.project.id, provider: 'offline_test' });
      const poOut = path.join(tmpRoot, 'po_out');
      await exportVNProject({ db: dbPo, projectId: poScan.project.id, outputDir: poOut });
      const outPoText = fs.readFileSync(path.join(poOut, 'game.po'), 'utf8');
      assert.ok(outPoText.includes('msgstr "Save Game"'));
      assert.ok(outPoText.includes('msgstr "Load"'));
      dbPo.close();
    });

    await test('7. Suspicious translation scanner catches leftover CJK / broken tokens', async () => {
      const db = new VNDatabase(':memory:');
      db.saveProject({ id: 'p1', name: 'Test', game_path: tmpRoot, engine: 'renpy', source_lang: 'ja', target_lang: 'en' });
      db.upsertUnits('p1', [
        { file_path: 'a.rpy', unit_key: 'k1', source_text: '{i}こんにちは{/i}', translated_text: 'Hello without tags', status: 'translated', locked: false },
        { file_path: 'a.rpy', unit_key: 'k2', source_text: 'ありがとう', translated_text: 'まだ日本語です', status: 'translated', locked: false },
        { file_path: 'a.rpy', unit_key: 'k3', source_text: 'おはよう', translated_text: 'Good morning', status: 'translated', locked: false }
      ]);
      const report = scanSuspiciousTranslations(db, 'p1');
      assert.equal(report.flaggedCount, 2);
      assert.equal(db.getProject('p1').untranslated_units, 2); // flipped to 'failed' (counted in pending/untranslated)
      db.close();
    });

    await test('8. Local Studio HTTP Server, DPAPI key roundtrip, & Live Dialogue Hook API', async () => {
      const srvDbPath = path.join(tmpRoot, 'srv.db');
      const { server, db, address } = await startServer({ port: 0, dbPath: srvDbPath, openWindow: false });
      try {
        const provRes = await fetch(`${address}/api/providers`);
        assert.equal(provRes.status, 200);
        const provJson = await provRes.json();
        assert.ok(provJson.providers.some((p) => p.id === 'gemini'));

        // Store and decrypt key via Windows DPAPI
        const saveRes = await fetch(`${address}/api/keys`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ provider: 'gemini', apiKey: 'test-dpapi-secret-123' })
        });
        assert.equal(saveRes.status, 200);
        assert.equal(db.getApiKey('gemini'), 'test-dpapi-secret-123');

        // Live hook translation + TM caching
        const live1 = await (await fetch(`${address}/api/live-translate`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ text: 'おはようございます', provider: 'offline_test', targetLang: 'en' })
        })).json();
        assert.equal(live1.translated, 'Good morning');
        assert.equal(live1.cached, false);

        const live2 = await (await fetch(`${address}/api/live-translate`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ text: 'おはようございます', provider: 'offline_test', targetLang: 'en' })
        })).json();
        assert.equal(live2.cached, true);
      } finally {
        server.close();
        db.close();
      }
    });

    await test('9. Compiled-only RENPY RPC2 .rpyc AST extraction without Python', async () => {
      // Build a real RENPY RPC2 container with pickled (meta, [renpy.ast.Say(who="s", what="こんにちは"), renpy.ast.Say(who=None, what="Already translated.")])
      const str = (s) => {
        const b = Buffer.from(s, 'utf8');
        return Buffer.concat([Buffer.from([0x8c, b.length]), b]);
      };
      const pickleChunks = [
        Buffer.from([0x80, 0x02]), // PROTO 2
        Buffer.from('N'),          // metadata None
        Buffer.from([0x5d]),       // EMPTY_LIST stmts
        // Say #1: GLOBAL renpy.ast\nSay\n EMPTY_TUPLE NEWOBJ { who: "s", what: "こんにちは" } BUILD APPEND
        Buffer.from('crenpy.ast\nSay\n', 'latin1'),
        Buffer.from([0x29, 0x81]),
        Buffer.from('}'),
        str('who'), str('s'), Buffer.from('s'),
        str('what'), str('こんにちは'), Buffer.from('s'),
        Buffer.from('ba'),
        // Say #2 (half-translated English inside compiled .rpyc!)
        Buffer.from('crenpy.ast\nSay\n', 'latin1'),
        Buffer.from([0x29, 0x81]),
        Buffer.from('}'),
        str('who'), Buffer.from('N'), Buffer.from('s'),
        str('what'), str('Already translated.'), Buffer.from('s'),
        Buffer.from('ba'),
        Buffer.from([0x86, 0x2e]) // TUPLE2 (None, stmts), STOP
      ];
      const compressed = zlib.deflateSync(Buffer.concat(pickleChunks));
      const header = Buffer.alloc(10 + 24);
      header.write('RENPY RPC2', 0, 'latin1');
      header.writeUInt32LE(1, 10);
      header.writeUInt32LE(header.length, 14);
      header.writeUInt32LE(compressed.length, 18);
      header.writeUInt32LE(0, 22); // terminator slot 0

      const rpycBuf = Buffer.concat([header, compressed]);
      const units = parseRpycBuffer('game/compiled_ch3.rpyc', rpycBuf, {
        sourceLang: 'auto',
        targetLang: 'en',
        alreadyCoveredSources: new Set()
      });
      assert.equal(units.length, 2);
      assert.equal(units[0].source_text, 'こんにちは');
      assert.equal(units[0].status, 'untranslated');
      assert.equal(units[1].source_text, 'Already translated.');
      assert.equal(units[1].status, 'translated_locked');
    });

    console.log(`\n🎉 All ${passed} test suites passed!`);
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
}

runAll();
