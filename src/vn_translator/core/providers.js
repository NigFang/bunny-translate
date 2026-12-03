/**
 * BYOK Translation Providers + Deterministic Offline Test Provider.
 * Supports: Gemini, OpenAI, Claude, DeepSeek, Ollama/Local OpenAI-compatible,
 * Google Translate (Free), and Offline Test/Dry-Run.
 */

const PROVIDER_CATALOG = [
  { id: 'gemini', name: 'Google Gemini (BYOK)', requiresKey: true, defaultModel: 'gemini-2.5-flash' },
  { id: 'openai', name: 'OpenAI (BYOK)', requiresKey: true, defaultModel: 'gpt-4o-mini' },
  { id: 'claude', name: 'Anthropic Claude (BYOK)', requiresKey: true, defaultModel: 'claude-3-5-haiku-latest' },
  { id: 'deepseek', name: 'DeepSeek (BYOK)', requiresKey: true, defaultModel: 'deepseek-chat' },
  { id: 'ollama', name: 'Local LLM (Ollama / LM Studio)', requiresKey: false, defaultModel: 'qwen2.5:7b' },
  { id: 'google_free', name: 'Google Translate (Free Web Route)', requiresKey: false, defaultModel: 'gtx' },
  { id: 'offline_test', name: 'Offline Test / Dry-Run Simulator', requiresKey: false, defaultModel: 'deterministic-v1' }
];

function buildTranslationPrompt({ items, sourceLang, targetLang, glossary, customInstructions }) {
  const glossaryBlock = glossary && glossary.length > 0
    ? `\nMandatory Glossary (use these exact translations):\n${glossary.map((g) => `- "${g.source_term}" => "${g.target_term}"`).join('\n')}\n`
    : '';

  const systemPrompt = [
    `You are an expert Visual Novel localization translator (${sourceLang === 'auto' ? 'auto-detected source' : sourceLang} -> ${targetLang}).`,
    `Rules:`,
    `1. Preserve EVERY placeholder token like {{T0}}, {{T1}}, {{T2}} verbatim in its logical position. Never delete, rename, or add spaces inside {{T...}}.`,
    `2. Preserve natural dialogue tone, speaker personality, and punctuation.`,
    `3. If a line already mixes ${targetLang} and untranslated text, translate only the untranslated parts and blend into natural ${targetLang}.`,
    `4. Return ONLY valid JSON matching: {"translations": [{"id": <number>, "text": "<translated string>"}]}. Return exactly ${items.length} items matching each input id.`,
    glossaryBlock,
    customInstructions ? `Additional instructions:\n${customInstructions}` : ''
  ].filter(Boolean).join('\n');

  const payload = items.map((item) => ({
    id: item.batchIdx,
    speaker: item.speaker || undefined,
    type: item.unit_type || 'dialogue',
    text: item.maskedText
  }));

  return {
    systemPrompt,
    userPrompt: JSON.stringify({ items: payload })
  };
}

function parseJsonResponse(rawText, expectedItems) {
  const cleaned = String(rawText || '')
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '');

  const parsed = JSON.parse(cleaned);
  const arr = Array.isArray(parsed) ? parsed : parsed.translations;
  if (!Array.isArray(arr)) {
    throw new Error('Provider did not return a translations array');
  }

  const byId = new Map();
  for (const entry of arr) {
    if (entry && typeof entry.id === 'number' && typeof entry.text === 'string') {
      byId.set(entry.id, entry.text);
    }
  }

  return expectedItems.map((item) => {
    if (!byId.has(item.batchIdx)) {
      throw new Error(`Missing translation for batch item id ${item.batchIdx}`);
    }
    return byId.get(item.batchIdx);
  });
}

async function callGemini({ apiKey, model, systemPrompt, userPrompt }) {
  const m = model || 'gemini-2.5-flash';
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(m)}:generateContent?key=${encodeURIComponent(apiKey)}`;
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: systemPrompt }] },
      contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
      generationConfig: {
        temperature: 0.2,
        responseMimeType: 'application/json'
      }
    })
  });
  if (!res.ok) {
    throw new Error(`Gemini API ${res.status}: ${await res.text()}`);
  }
  const data = await res.json();
  return data?.candidates?.[0]?.content?.parts?.[0]?.text || '';
}

async function callOpenAICompatible({ baseUrl, apiKey, model, systemPrompt, userPrompt }) {
  const url = `${baseUrl.replace(/\/+$/, '')}/chat/completions`;
  const headers = { 'Content-Type': 'application/json' };
  if (apiKey) headers.Authorization = `Bearer ${apiKey}`;

  const res = await fetch(url, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      model,
      temperature: 0.2,
      response_format: { type: 'json_object' },
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPrompt }
      ]
    })
  });
  if (!res.ok) {
    throw new Error(`API ${res.status} (${url}): ${await res.text()}`);
  }
  const data = await res.json();
  return data?.choices?.[0]?.message?.content || '';
}

async function callClaude({ apiKey, model, systemPrompt, userPrompt }) {
  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-api-key': apiKey,
      'anthropic-version': '2023-06-01'
    },
    body: JSON.stringify({
      model: model || 'claude-3-5-haiku-latest',
      max_tokens: 4096,
      temperature: 0.2,
      system: systemPrompt,
      messages: [{ role: 'user', content: userPrompt }]
    })
  });
  if (!res.ok) {
    throw new Error(`Claude API ${res.status}: ${await res.text()}`);
  }
  const data = await res.json();
  return data?.content?.[0]?.text || '';
}

async function callGoogleFreeSingle(text, sourceLang, targetLang) {
  const sl = sourceLang === 'auto' ? 'auto' : sourceLang;
  const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=${encodeURIComponent(sl)}&tl=${encodeURIComponent(targetLang)}&dt=t&q=${encodeURIComponent(text)}`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Google Free ${res.status}`);
  const data = await res.json();
  if (!Array.isArray(data?.[0])) throw new Error('Unexpected Google Translate response');
  return data[0].map((seg) => seg[0] || '').join('');
}

/**
 * Deterministic offline simulator for testing extraction, half-translated locking,
 * token masking/restoration, glossary substitution, and game export without API keys.
 */
function runOfflineSimulator(items, glossary) {
  const knownPhrases = {
    'おはようございます': 'Good morning',
    'こんにちは': 'Hello',
    'こんばんは': 'Good evening',
    'ありがとう': 'Thank you',
    'ありがとうございます': 'Thank you very much',
    'すみません': 'Excuse me',
    'はい': 'Yes',
    'いいえ': 'No',
    'セーブ': 'Save',
    'ロード': 'Load',
    '設定': 'Settings',
    'ニューゲーム': 'New Game',
    'コンティニュー': 'Continue'
  };

  return items.map((item) => {
    let text = String(item.maskedText || '').trim();
    if (knownPhrases[text]) return knownPhrases[text];

    // Apply glossary terms verbatim
    let out = text;
    if (glossary && glossary.length > 0) {
      for (const g of glossary) {
        out = out.split(g.source_term).join(g.target_term);
      }
    }

    // Replace non-ASCII segments cleanly while keeping {{T0}} placeholders intact
    const parts = out.split(/(\{\{T\d+\}\})/g);
    const converted = parts.map((part) => {
      if (/^\{\{T\d+\}\}$/.test(part)) return part;
      // Convert any remaining CJK/Hangul/Cyrillic runs to clean placeholder English while keeping existing English
      return part.replace(/[\u3040-\u30FF\u3400-\u4DBF\u4E00-\u9FFF\uAC00-\uD7AF\u0400-\u04FF][^A-Za-z0-9{}\n]*/g, (m) => {
        const trimmed = m.trim();
        if (knownPhrases[trimmed]) return knownPhrases[trimmed];
        return `[EN:${trimmed}]`;
      });
    });

    return converted.join('');
  });
}

/**
 * Translates a batch of masked items through the chosen provider.
 */
async function translateBatch({
  provider = 'offline_test',
  apiKey = '',
  model = '',
  baseUrl = '',
  items = [],
  sourceLang = 'auto',
  targetLang = 'en',
  glossary = [],
  customInstructions = ''
}) {
  if (items.length === 0) return [];

  if (provider === 'offline_test') {
    return runOfflineSimulator(items, glossary);
  }

  if (provider === 'google_free') {
    const out = [];
    for (const item of items) {
      const translated = await callGoogleFreeSingle(item.maskedText, sourceLang, targetLang);
      out.push(translated);
    }
    return out;
  }

  if (!apiKey && provider !== 'ollama') {
    throw new Error(`API key is required for provider "${provider}". Configure it in BYOK Settings or choose Offline Test / Google Free.`);
  }

  const { systemPrompt, userPrompt } = buildTranslationPrompt({
    items,
    sourceLang,
    targetLang,
    glossary,
    customInstructions
  });

  let rawResponse = '';
  switch (provider) {
    case 'gemini':
      rawResponse = await callGemini({ apiKey, model, systemPrompt, userPrompt });
      break;
    case 'openai':
      rawResponse = await callOpenAICompatible({
        baseUrl: baseUrl || 'https://api.openai.com/v1',
        apiKey,
        model: model || 'gpt-4o-mini',
        systemPrompt,
        userPrompt
      });
      break;
    case 'deepseek':
      rawResponse = await callOpenAICompatible({
        baseUrl: baseUrl || 'https://api.deepseek.com',
        apiKey,
        model: model || 'deepseek-chat',
        systemPrompt,
        userPrompt
      });
      break;
    case 'ollama':
      rawResponse = await callOpenAICompatible({
        baseUrl: baseUrl || 'http://127.0.0.1:11434/v1',
        apiKey: apiKey || 'ollama',
        model: model || 'qwen2.5:7b',
        systemPrompt,
        userPrompt
      });
      break;
    case 'claude':
      rawResponse = await callClaude({ apiKey, model, systemPrompt, userPrompt });
      break;
    default:
      throw new Error(`Unsupported translation provider: ${provider}`);
  }

  return parseJsonResponse(rawResponse, items);
}

/**
 * Second-pass AI Context Refiner: polishes consecutive translated lines together
 * for consistent pronouns, honorifics, and natural flow.
 */
async function refineBatch({
  provider = 'offline_test',
  apiKey = '',
  model = '',
  baseUrl = '',
  items = [],
  targetLang = 'en',
  glossary = []
}) {
  if (items.length === 0) return [];
  if (provider === 'offline_test' || provider === 'google_free') {
    return items.map((i) => i.maskedTranslated);
  }
  if (!apiKey && provider !== 'ollama') {
    throw new Error(`API key required for AI Refiner on "${provider}".`);
  }

  const glossaryBlock = glossary && glossary.length > 0
    ? `Glossary:\n${glossary.map((g) => `- ${g.source_term} => ${g.target_term}`).join('\n')}`
    : '';

  const systemPrompt = [
    `You are a senior Visual Novel localization editor polishing consecutive dialogue lines in ${targetLang}.`,
    `Keep all {{T0}}, {{T1}} tokens untouched. Improve flow, natural phrasing, pronoun consistency, and fix stiff machine translation while staying faithful to the original source.`,
    glossaryBlock,
    `Return ONLY JSON: {"translations": [{"id": <number>, "text": "<polished line>"}]}.`
  ].filter(Boolean).join('\n');

  const payload = items.map((i) => ({
    id: i.batchIdx,
    speaker: i.speaker || undefined,
    source: i.maskedSource,
    draft: i.maskedTranslated
  }));

  const userPrompt = JSON.stringify({ items: payload });

  let raw = '';
  if (provider === 'gemini') raw = await callGemini({ apiKey, model, systemPrompt, userPrompt });
  else if (provider === 'claude') raw = await callClaude({ apiKey, model, systemPrompt, userPrompt });
  else if (provider === 'openai') raw = await callOpenAICompatible({ baseUrl: baseUrl || 'https://api.openai.com/v1', apiKey, model: model || 'gpt-4o-mini', systemPrompt, userPrompt });
  else if (provider === 'deepseek') raw = await callOpenAICompatible({ baseUrl: baseUrl || 'https://api.deepseek.com', apiKey, model: model || 'deepseek-chat', systemPrompt, userPrompt });
  else if (provider === 'ollama') raw = await callOpenAICompatible({ baseUrl: baseUrl || 'http://127.0.0.1:11434/v1', apiKey: 'ollama', model: model || 'qwen2.5:7b', systemPrompt, userPrompt });

  return parseJsonResponse(raw, items);
}

module.exports = {
  PROVIDER_CATALOG,
  translateBatch,
  refineBatch
};
