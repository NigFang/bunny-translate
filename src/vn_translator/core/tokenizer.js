/**
 * Engine-Aware Token Masking & Restoration.
 * Prevents LLMs from altering RPG Maker escape codes, Ren'Py tags/interpolations,
 * Kirikiri/Tyrano tags, printf placeholders, or HTML tags.
 */

const TOKEN_PATTERNS = {
  rpgmaker: [
    /\\(?:V|N|P|G|C|I|FS|PX|PY|OC|OW)\[[^\]]*\]/gi, // \V[1], \C[2], \N[1]
    /\\(?:TA|AC|FB|LB|RB)\[[^\]]*\]/gi,             // VisuStella / plugin codes
    /\\[.$|^!><{}\\]/g,                              // \., \|, \!, \^, \<, \>, \{, \}
    /<[^>]+>/g                                       // HTML/plugin tags <br>, <WordWrap>
  ],
  renpy: [
    /\{[^}]+\}/g,                                    // {i}, {/i}, {color=#fff}, {w=1.0}, {fast}
    /\[[^\]]+\]/g,                                   // [player_name], [score!t]
    /%(?:\([^)]+\))?[-+#0 ]*\d*(?:\.\d+)?[sdifuxX]/g,// %(name)s, %s, %d
    /\\[nt"']/g                                      // \n, \t, \", \'
  ],
  kirikiri: [
    /\[[^\]]+\]/g,                                   // [l], [r], [p], [ruby text="..."], [cm]
    /<[^>]+>/g,
    /\\[nt]/g
  ],
  generic: [
    /\{\{[^{}]+\}\}/g,                               // Mustache {{var}}
    /\{[a-zA-Z0-9_.:-]+\}/g,                         // {0}, {name}
    /%(?:\([^)]+\))?[-+#0 ]*\d*(?:\.\d+)?[sdifuxX]/g,
    /<[^>]+>/g,
    /\\[nt]/g
  ]
};

/**
 * Replaces engine-specific control codes with sequential {{T0}}, {{T1}} tokens.
 * @param {string} text
 * @param {string} [engine='generic'] 'rpgmaker' | 'renpy' | 'kirikiri' | 'generic'
 * @returns {{masked: string, tokens: Array<{placeholder: string, original: string}>}}
 */
function maskTokens(text, engine = 'generic') {
  const patterns = TOKEN_PATTERNS[engine] || TOKEN_PATTERNS.generic;
  const tokens = [];
  let working = String(text ?? '');

  // Combine patterns so earlier offsets take precedence without double-masking
  const combinedSource = patterns.map((re) => `(?:${re.source})`).join('|');
  const combinedRe = new RegExp(combinedSource, 'g');

  working = working.replace(combinedRe, (match) => {
    const idx = tokens.length;
    const placeholder = `{{T${idx}}}`;
    tokens.push({ placeholder, original: match });
    return placeholder;
  });

  return { masked: working, tokens };
}

/**
 * Restores masked {{T0}}, {{T1}} tokens back to their original control codes.
 * Tolerates minor LLM whitespace/case variations like `{{ T0 }}` or `{{t0}}`.
 * @param {string} translatedMasked
 * @param {Array<{placeholder: string, original: string}>} tokens
 * @returns {{text: string, missingTokens: string[], extraTokens: string[], valid: boolean}}
 */
function unmaskTokens(translatedMasked, tokens = []) {
  let result = String(translatedMasked ?? '');
  const missingTokens = [];

  for (let i = 0; i < tokens.length; i++) {
    const { placeholder, original } = tokens[i];
    const tolerantRe = new RegExp(`\\{\\{\\s*[Tt]${i}\\s*\\}\\}`, 'g');
    if (tolerantRe.test(result)) {
      result = result.replace(tolerantRe, () => original);
    } else {
      missingTokens.push(placeholder);
    }
  }

  const leftoverMatches = result.match(/\{\{\s*[Tt]\d+\s*\}\}/g) || [];
  return {
    text: result,
    missingTokens,
    extraTokens: leftoverMatches,
    valid: missingTokens.length === 0 && leftoverMatches.length === 0
  };
}

module.exports = {
  TOKEN_PATTERNS,
  maskTokens,
  unmaskTokens
};
