import dotenv from 'dotenv';

dotenv.config();

// Configuration
const DEFAULT_TIMEOUT_MS = parseInt(process.env.AI_REQUEST_TIMEOUT_MS || '60000', 10); // 1 minute timeout
const GEMINI_MODEL = process.env.GEMINI_MODEL || 'gemini-1.5-flash';
const OPENROUTER_MODEL = process.env.OPENROUTER_MODEL || 'openrouter/free';
const COOLDOWN_DURATION_MS = 60 * 1000; // 1 minute cooldown for failed / rate-limited keys

// In-memory key failure and cooldown tracking
const keyStatusMap = new Map();

// Round-robin index counters for working keys
let currentGeminiIndex = 0;
let currentOpenRouterIndex = 0;

/**
 * Parses comma-separated API keys from an environment variable string.
 * Strips outer quotes, whitespace, and empty tokens.
 *
 * @param {string|undefined} envVal
 * @returns {string[]}
 */
export function parseApiKeys(envVal) {
  if (!envVal || typeof envVal !== 'string') return [];
  const trimmed = envVal.trim().replace(/^["']|["']$/g, '');
  return trimmed
    .split(',')
    .map(k => k.trim().replace(/^["']|["']$/g, ''))
    .filter(k => k.length > 0);
}

/**
 * Scans process.env for numbered keys (e.g. GEMINI_API_KEY_1, gemni_api_key_2)
 * as well as legacy comma-separated lists (e.g. GEMINI_API_KEYS).
 * Case-insensitive and handles typos like 'gemni'.
 *
 * @param {string[]} prefixes
 * @returns {string[]}
 */
export function extractNumberedKeys(prefixes) {
  const keys = [];
  const envEntries = Object.entries(process.env);

  // 1. Look for numbered entries e.g. GEMINI_API_KEY_1, gemni_api_key_2
  for (let i = 1; i <= 20; i++) {
    for (const prefix of prefixes) {
      const targetExact = `${prefix}_${i}`.toUpperCase();
      const entry = envEntries.find(([k]) => k.toUpperCase() === targetExact);
      if (entry && entry[1] && typeof entry[1] === 'string') {
        const val = entry[1].trim().replace(/^["']|["']$/g, '');
        if (val && !keys.includes(val)) {
          keys.push(val);
        }
      }
    }
  }

  // 2. Look for comma-separated or singular base variable e.g. GEMINI_API_KEYS
  for (const prefix of prefixes) {
    const pluralTarget = `${prefix}S`.toUpperCase();
    const singularTarget = prefix.toUpperCase();
    for (const [k, v] of envEntries) {
      const upperK = k.toUpperCase();
      if ((upperK === pluralTarget || upperK === singularTarget) && v && typeof v === 'string') {
        const parsed = parseApiKeys(v);
        for (const item of parsed) {
          if (!keys.includes(item)) {
            keys.push(item);
          }
        }
      }
    }
  }

  return keys;
}

/**
 * Returns all configured Gemini API keys.
 * Supports GEMINI_API_KEY_1, GEMINI_API_KEY_2, GEMINI_API_KEY_3,
 * gemni_api_key_1, gemni_api_key_2, gemni_api_key_3, and GEMINI_API_KEYS.
 *
 * @returns {string[]}
 */
export function getGeminiKeys() {
  return extractNumberedKeys(['GEMINI_API_KEY', 'GEMNI_API_KEY']);
}

/**
 * Returns all configured OpenRouter API keys.
 * Supports OPENROUTER_API_KEY_1, OPENROUTER_API_KEY_2, OPENROUTER_API_KEY_3,
 * openrouter_api_key_1..3, and OPENROUTER_API_KEYS.
 *
 * @returns {string[]}
 */
export function getOpenRouterKeys() {
  return extractNumberedKeys(['OPENROUTER_API_KEY', 'OPEN_ROUTER_API_KEY']);
}

/**
 * Records that an API key succeeded, clearing any failure/cooldown state.
 *
 * @param {string} apiKey
 */
export function recordKeySuccess(apiKey) {
  if (keyStatusMap.has(apiKey)) {
    keyStatusMap.delete(apiKey);
  }
}

/**
 * Records that an API key failed or was rate-limited.
 *
 * @param {string} apiKey
 * @param {Error|any} error
 */
export function recordKeyFailure(apiKey, error) {
  const prev = keyStatusMap.get(apiKey) || { failureCount: 0 };
  keyStatusMap.set(apiKey, {
    failedAt: Date.now(),
    failureCount: prev.failureCount + 1,
    errorMessage: error?.message || String(error)
  });
}

/**
 * Checks if a key is currently in cooldown due to a recent failure.
 *
 * @param {string} apiKey
 * @returns {boolean}
 */
function isKeyInCooldown(apiKey) {
  const status = keyStatusMap.get(apiKey);
  if (!status) return false;
  return Date.now() - status.failedAt < COOLDOWN_DURATION_MS;
}

/**
 * Low-level HTTP call to Google Gemini REST API.
 * Uses 1-minute timeout with AbortController.
 *
 * @param {object} params
 * @param {string} params.apiKey
 * @param {string} [params.model]
 * @param {string} params.systemPrompt
 * @param {string} params.userPrompt
 * @param {number} [params.timeoutMs]
 * @returns {Promise<string>} Raw text output from Gemini
 */
export async function callGeminiApi({ apiKey, model = GEMINI_MODEL, systemPrompt, userPrompt, timeoutMs = DEFAULT_TIMEOUT_MS }) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new Error(`Gemini request timed out after ${timeoutMs}ms`)), timeoutMs);

  const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`;

  const payload = {
    contents: [
      {
        role: 'user',
        parts: [{ text: userPrompt }]
      }
    ],
    systemInstruction: {
      parts: [{ text: systemPrompt }]
    },
    generationConfig: {
      temperature: 0.7,
      responseMimeType: 'application/json'
    }
  };

  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(payload),
      signal: controller.signal
    });

    if (!res.ok) {
      const errText = await res.text();
      const err = new Error(`Gemini API HTTP ${res.status}: ${errText}`);
      err.status = res.status;
      err.provider = 'gemini';
      throw err;
    }

    const data = await res.json();
    const candidateText = data.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!candidateText) {
      throw new Error('Gemini API returned an empty or invalid response structure');
    }
    return candidateText;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Low-level HTTP call to OpenRouter REST API (OpenAI-compatible).
 * Uses 1-minute timeout with AbortController.
 *
 * @param {object} params
 * @param {string} params.apiKey
 * @param {string} [params.model]
 * @param {string} params.systemPrompt
 * @param {string} params.userPrompt
 * @param {number} [params.timeoutMs]
 * @returns {Promise<string>} Raw text output from OpenRouter
 */
export async function callOpenRouterApi({ apiKey, model = OPENROUTER_MODEL, systemPrompt, userPrompt, timeoutMs = DEFAULT_TIMEOUT_MS }) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new Error(`OpenRouter request timed out after ${timeoutMs}ms`)), timeoutMs);

  const url = 'https://openrouter.ai/api/v1/chat/completions';

  const payload = {
    model,
    messages: [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: userPrompt }
    ],
    response_format: { type: 'json_object' },
    temperature: 0.7
  };

  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
        'HTTP-Referer': 'https://saathi.app',
        'X-Title': 'Saathi AI'
      },
      body: JSON.stringify(payload),
      signal: controller.signal
    });

    if (!res.ok) {
      const errText = await res.text();
      const err = new Error(`OpenRouter API HTTP ${res.status}: ${errText}`);
      err.status = res.status;
      err.provider = 'openrouter';
      throw err;
    }

    const data = await res.json();
    const content = data.choices?.[0]?.message?.content;
    if (!content) {
      throw new Error('OpenRouter API returned an empty or invalid response structure');
    }
    return content;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Creates a client wrapper for Gemini.
 *
 * @param {string} apiKey
 * @param {string} [model]
 */
function createGeminiClient(apiKey, model = GEMINI_MODEL) {
  return {
    provider: 'gemini',
    apiKey,
    model,
    generateText: (options) => callGeminiApi({ apiKey, model, ...options }),
    generateJSON: async (options) => {
      const text = await callGeminiApi({ apiKey, model, ...options });
      return safeJsonParse(text);
    }
  };
}

/**
 * Creates a client wrapper for OpenRouter.
 *
 * @param {string} apiKey
 * @param {string} [model]
 */
function createOpenRouterClient(apiKey, model = OPENROUTER_MODEL) {
  return {
    provider: 'openrouter',
    apiKey,
    model,
    generateText: (options) => callOpenRouterApi({ apiKey, model, ...options }),
    generateJSON: async (options) => {
      const text = await callOpenRouterApi({ apiKey, model, ...options });
      return safeJsonParse(text);
    }
  };
}

/**
 * Rotates through Gemini keys first, and if all Gemini keys fail/rate-limit,
 * falls back to OpenRouter keys automatically.
 *
 * @param {object} [options]
 * @param {Set<string>} [options.excludeKeys] Keys to ignore in current selection loop
 * @param {boolean} [options.skipCooldownCheck=false] Whether to ignore cooldown window
 * @returns {{ provider: 'gemini'|'openrouter', apiKey: string, model: string, client: object } | null}
 */
export function getWorkingApiKeyAndClient({ excludeKeys = new Set(), skipCooldownCheck = false } = {}) {
  const geminiKeys = getGeminiKeys();
  const openRouterKeys = getOpenRouterKeys();

  // 1. Try Gemini keys first (with round-robin rotation across available keys)
  if (geminiKeys.length > 0) {
    for (let i = 0; i < geminiKeys.length; i++) {
      const idx = (currentGeminiIndex + i) % geminiKeys.length;
      const key = geminiKeys[idx];

      if (excludeKeys.has(key)) continue;
      if (!skipCooldownCheck && isKeyInCooldown(key)) continue;

      // Select this Gemini key and advance index for next round
      currentGeminiIndex = (idx + 1) % geminiKeys.length;
      return {
        provider: 'gemini',
        apiKey: key,
        model: GEMINI_MODEL,
        client: createGeminiClient(key, GEMINI_MODEL)
      };
    }
  }

  // 2. All Gemini keys failed or are in cooldown / rate-limit -> Fall back to OpenRouter keys
  if (openRouterKeys.length > 0) {
    for (let i = 0; i < openRouterKeys.length; i++) {
      const idx = (currentOpenRouterIndex + i) % openRouterKeys.length;
      const key = openRouterKeys[idx];

      if (excludeKeys.has(key)) continue;
      if (!skipCooldownCheck && isKeyInCooldown(key)) continue;

      // Select this OpenRouter key and advance index for next round
      currentOpenRouterIndex = (idx + 1) % openRouterKeys.length;
      return {
        provider: 'openrouter',
        apiKey: key,
        model: OPENROUTER_MODEL,
        client: createOpenRouterClient(key, OPENROUTER_MODEL)
      };
    }
  }

  // If all keys are in cooldown but not yet excluded in current request, try one with oldest cooldown
  if (!skipCooldownCheck) {
    return getWorkingApiKeyAndClient({ excludeKeys, skipCooldownCheck: true });
  }

  // No keys available
  return null;
}

/**
 * Safely parses JSON strings produced by AI models.
 * Handles markdown code fences (```json ... ```), trailing commas, and partial wrappers.
 *
 * @param {string} text
 * @returns {object}
 */
export function safeJsonParse(text) {
  if (typeof text !== 'string') {
    if (typeof text === 'object' && text !== null) return text;
    throw new Error('safeJsonParse expected a string input');
  }

  const trimmed = text.trim();

  // 1. Try direct parse
  try {
    return JSON.parse(trimmed);
  } catch (e1) {
    // 2. Try extracting from markdown fence ```json ... ```
    const fenceMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)\s*```/i);
    if (fenceMatch && fenceMatch[1]) {
      try {
        return JSON.parse(fenceMatch[1].trim());
      } catch (e2) {
        // Continue to object boundary extraction
      }
    }

    // 3. Try finding outermost JSON object { ... }
    const firstBrace = trimmed.indexOf('{');
    const lastBrace = trimmed.lastIndexOf('}');
    if (firstBrace !== -1 && lastBrace > firstBrace) {
      const candidate = trimmed.substring(firstBrace, lastBrace + 1);
      try {
        return JSON.parse(candidate);
      } catch (e3) {
        // Try removing trailing commas
        try {
          const cleaned = candidate.replace(/,\s*([}\]])/g, '$1');
          return JSON.parse(cleaned);
        } catch (e4) {
          // Fall through to error
        }
      }
    }

    throw new Error(`Failed to parse AI JSON response: ${e1.message}`);
  }
}

/**
 * High-level AI completion executor with automated key rotation,
 * Gemini-to-OpenRouter fallback, and 1-minute timeout per attempt.
 *
 * @param {object} params
 * @param {string} params.systemPrompt
 * @param {string} params.userPrompt
 * @param {boolean} [params.isJson=true]
 * @param {number} [params.timeoutMs=60000]
 * @returns {Promise<any>}
 */
export async function executeAIWithFailover({ systemPrompt, userPrompt, isJson = true, timeoutMs = DEFAULT_TIMEOUT_MS }) {
  const attemptedKeys = new Set();
  let lastError = null;

  while (true) {
    const keyInfo = getWorkingApiKeyAndClient({ excludeKeys: attemptedKeys });

    if (!keyInfo) {
      console.error('[AI Service] All Gemini and OpenRouter API keys have failed or are exhausted.');
      const err = new Error('AI service temporarily unavailable');
      err.statusCode = 503;
      err.isAllKeysFailed = true;
      err.cause = lastError;
      throw err;
    }

    attemptedKeys.add(keyInfo.apiKey);
    const maskedKey = keyInfo.apiKey.length > 8 ? `...${keyInfo.apiKey.slice(-4)}` : keyInfo.apiKey;

    try {
      let result;
      if (isJson) {
        result = await keyInfo.client.generateJSON({ systemPrompt, userPrompt, timeoutMs });
      } else {
        result = await keyInfo.client.generateText({ systemPrompt, userPrompt, timeoutMs });
      }

      // Record success for this key
      recordKeySuccess(keyInfo.apiKey);
      return result;
    } catch (error) {
      lastError = error;
      console.warn(`[AI Service] Error with provider [${keyInfo.provider}] (key: ${maskedKey}): ${error.message}`);
      recordKeyFailure(keyInfo.apiKey, error);
      // Loop will continue to next key or fallback provider
    }
  }
}

/**
 * Normalizes journey category to one of the 6 allowed values.
 *
 * @param {string} category
 * @returns {string}
 */
function normalizeJourneyCategory(category) {
  if (!category || typeof category !== 'string') return '';
  const lower = category.toLowerCase().trim();
  const allowed = ['education', 'career', 'relationship', 'achievement', 'travel', 'milestone'];
  if (allowed.includes(lower)) return lower;
  if (lower.includes('acad') || lower.includes('study') || lower.includes('school') || lower.includes('college')) return 'education';
  if (lower.includes('work') || lower.includes('job') || lower.includes('intern')) return 'career';
  if (lower.includes('love') || lower.includes('friend') || lower.includes('fam')) return 'relationship';
  if (lower.includes('win') || lower.includes('award') || lower.includes('grade')) return 'achievement';
  if (lower.includes('trip') || lower.includes('tour') || lower.includes('vacation')) return 'travel';
  return 'milestone';
}

/**
 * Executes the 2-step AI pipeline for /api/chat.
 *
 * STEP 1: Fast entity extraction (name, relation, other_names).
 * STEP 2: Unified main AI pass (Rahi persona response, updated 200-300 word context, smartMemory, journey detection).
 *
 * @param {object} params
 * @param {string} params.userId
 * @param {string} params.message
 * @param {string} [params.context]
 * @param {string} [params.lastMessageTime]
 * @returns {Promise<object>} Unified response body matching schema
 */
export async function processChat({ userId, message, context = '', lastMessageTime = '' }) {
  // -------------------------------------------------------------
  // STEP 1: Entity Identification
  // -------------------------------------------------------------
  const step1SystemPrompt = `You are an entity identification system. Analyze the user's message and context.
Extract:
1. 'name': The specific proper name or proper nickname of the person/thing mentioned (or null). Generic roles ('crush', 'friend', 'boss', 'brother', 'mom') are NOT names. Put relationship terms under 'relation' and leave 'name' as null.
2. 'relation': The relationship if mentioned (e.g., 'crush', 'mom', 'brother', 'friend', 'boss', 'ex') (or null).
3. 'other_names': Array of proper nicknames mentioned.
Return ONLY valid JSON: { 'name': '...', 'relation': '...', 'other_names': [] }`;

  const step1UserPrompt = `Context: ${context || 'None'}\nUser message: ${message}`;

  let step1Result = {};
  try {
    step1Result = await executeAIWithFailover({
      systemPrompt: step1SystemPrompt,
      userPrompt: step1UserPrompt,
      isJson: true
    });
  } catch (err) {
    if (err.isAllKeysFailed) throw err;
    console.warn(`[AI Service] Step 1 entity identification encountered non-fatal error: ${err.message}. Proceeding with defaults.`);
    step1Result = { name: null, relation: null, other_names: [] };
  }

  // Normalize Step 1 extraction fields
  const extractedName = (typeof step1Result?.name === 'string' && step1Result.name.trim() !== '') ? step1Result.name.trim() : null;
  const extractedRelation = (typeof step1Result?.relation === 'string' && step1Result.relation.trim() !== '') ? step1Result.relation.trim() : null;

  let otherNamesList = [];
  if (Array.isArray(step1Result?.other_names)) {
    otherNamesList = step1Result.other_names.filter(n => typeof n === 'string' && n.trim() !== '').map(n => n.trim());
  } else if (Array.isArray(step1Result?.otherNames)) {
    otherNamesList = step1Result.otherNames.filter(n => typeof n === 'string' && n.trim() !== '').map(n => n.trim());
  }

  const primaryAlias = otherNamesList.length > 0 ? otherNamesList[0] : null;

  // -------------------------------------------------------------
  // STEP 2: Unified Main AI Response & Journey Detection
  // -------------------------------------------------------------
  const step2SystemPrompt = `You are Rahi, a witty, natural, emotionally intelligent Indian friend. You talk like a close WhatsApp friend in Hindi, Hinglish, or English (match the user's language and vibe naturally). Keep replies short (20-50 words).

Analyze the user's message, conversation context, and entity information.
Perform the following tasks:
1. Reply as Rahi: A warm, witty, genuine friend on WhatsApp.
2. Update the rolling conversation context: Maintain an updated 200-300 word rolling context summarizing key facts, ongoing topics, emotional dynamics, and recent developments.
3. Smart Memory: If the user shared a notable personal fact, preference, habit, or detail worth remembering, extract it as { "content": "string", "importance": 1-10 }. If nothing significant to remember, set "content": null and "importance": 1.
4. Journey Detection: Analyze if an important life event occurred (academics/education, career, achievements, relationships, travel, milestone).
   - If an important life event occurred:
     Set journey.save = true and generate:
     • category: Must be one of ["education", "career", "relationship", "achievement", "travel", "milestone"]
     • title: Original short title
     • description: Brief description of event
     • importance: Integer 1-10
     • normalized_title: Exact format "Subject | Action | Object" (e.g. "Java | Achieved Outstanding Grade | Course", "Google | Received Internship Offer | Software Engineering")
   - If no important life event occurred:
     Set journey.save = false
     category: ""
     title: ""
     description: ""
     importance: 0
     normalized_title: ""

Return ONLY valid JSON matching this exact structure:
{
  "reply": "string (Rahi's response text, 20-50 words)",
  "updatedContext": "string (updated 200-300 word rolling context)",
  "smartMemory": {
    "content": "string or null",
    "importance": 1-10
  },
  "journey": {
    "save": true,
    "category": "education",
    "title": "Cleared semester exams",
    "description": "Passed 4th semester with good marks",
    "importance": 8,
    "normalized_title": "Semester Exams | Cleared With Good Marks | Academics"
  }
}`;

  const step2UserPrompt = `Current Time / Last Message Time: ${lastMessageTime || new Date().toISOString()}
Extracted Entities:
- Name: ${extractedName || 'None'}
- Relation: ${extractedRelation || 'None'}
- Other Names / Nicknames: ${JSON.stringify(otherNamesList)}

Rolling Conversation Memory:
${context || 'No previous conversation context.'}

User Message:
${message}`;

  const step2Result = await executeAIWithFailover({
    systemPrompt: step2SystemPrompt,
    userPrompt: step2UserPrompt,
    isJson: true
  });

  // Normalize Journey fields
  const isJourneySave = Boolean(step2Result.journey?.save);
  const journeyCategory = isJourneySave ? normalizeJourneyCategory(step2Result.journey?.category) : '';
  const journeyTitle = isJourneySave ? (step2Result.journey?.title || '') : '';
  const journeyDescription = isJourneySave ? (step2Result.journey?.description || '') : '';
  const journeyImportance = isJourneySave
    ? Math.max(1, Math.min(10, parseInt(step2Result.journey?.importance || '1', 10)))
    : 0;
  const normalizedTitle = isJourneySave
    ? (step2Result.journey?.normalizedTitle || step2Result.journey?.normalized_title || '')
    : '';

  // Smart Memory normalization
  const smartMemoryContent = step2Result.smartMemory?.content && typeof step2Result.smartMemory.content === 'string' && step2Result.smartMemory.content.trim() !== ''
    ? step2Result.smartMemory.content.trim()
    : null;
  const smartMemoryImportance = typeof step2Result.smartMemory?.importance === 'number'
    ? Math.max(1, Math.min(10, step2Result.smartMemory.importance))
    : (smartMemoryContent ? 5 : 1);

  // Return final unified JSON payload
  return {
    reply: step2Result.reply || '',
    updatedContext: step2Result.updatedContext || context || '',
    entityExtraction: {
      name: extractedName,
      relation: extractedRelation,
      otherNames: otherNamesList
    },
    entityName: extractedName,
    newAlias: primaryAlias,
    smartMemory: {
      content: smartMemoryContent,
      importance: smartMemoryImportance
    },
    journey: {
      save: isJourneySave,
      category: journeyCategory,
      title: journeyTitle,
      description: journeyDescription,
      importance: journeyImportance,
      normalizedTitle: normalizedTitle
    }
  };
}

/**
 * Executes inactivity check-in message generation for /api/inactivity-checkin.
 *
 * @param {object} params
 * @param {string} params.userId
 * @param {string} [params.context]
 * @param {string} params.lastUserMessageDate
 * @param {string} [params.currentDate]
 * @param {string} params.timeDiffText
 * @returns {Promise<{ reply: string, updatedContext: string }>}
 */
export async function generateInactivityCheckin({ userId, context = '', lastUserMessageDate, currentDate = new Date().toISOString(), timeDiffText }) {
  const systemPrompt = `You are Rahi, a close Indian friend. The user sent their last text on ${lastUserMessageDate}. Current time is ${currentDate}.
The time gap since their last text is ${timeDiffText}.
Write a short, warm, caring WhatsApp-style check-in message (20-30 words) in Hindi/Hinglish/English naturally referencing the time gap (e.g. 'Where have you been for the last ${timeDiffText}?') and previous conversation context.
Also update the rolling context (200-300 words) to incorporate Rahi's check-in message.
Return ONLY valid JSON: { 'reply': '...', 'updatedContext': '...' }`;

  const userPrompt = `Conversation Context:
${context || 'No previous conversation context.'}`;

  const result = await executeAIWithFailover({
    systemPrompt,
    userPrompt,
    isJson: true
  });

  return {
    reply: result.reply || '',
    updatedContext: result.updatedContext || context || ''
  };
}

