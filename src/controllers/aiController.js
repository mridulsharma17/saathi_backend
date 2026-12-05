import { extractEntity, processChat, generateInactivityCheckin, checkAllKeysStatus } from '../services/aiService.js';

/**
 * Controller for POST /api/extract-entity
 * Extracts person name, relationship, and nicknames from user message and context.
 */
export async function handleExtractEntity(req, res, next) {
  try {
    const { userId, message, context } = req.body || {};

    if (!userId || typeof userId !== 'string' || userId.trim() === '') {
      return res.status(400).json({ error: 'Missing or invalid required field: userId' });
    }
    if (!message || typeof message !== 'string' || message.trim() === '') {
      return res.status(400).json({ error: 'Missing or invalid required field: message' });
    }

    const result = await extractEntity({
      userId: userId.trim(),
      message: message.trim(),
      context: typeof context === 'string' ? context.trim() : ''
    });

    return res.status(200).json(result);
  } catch (error) {
    console.error('[AI Controller] Error in handleExtractEntity:', error.message);

    if (error.statusCode === 503 || error.isAllKeysFailed || error.message?.includes('AI service temporarily unavailable')) {
      return res.status(503).json({ error: 'AI service temporarily unavailable' });
    }

    return res.status(500).json({ error: error.message || 'Internal server error while extracting entity' });
  }
}

/**
 * Controller for POST /api/chat
 * Handles unified Rahi response, context update, smart memory & journey detection
 * using retrieved entityMemories and rolling context.
 */
export async function handleChat(req, res, next) {
  try {
    const { userId, message, context, entityMemories, lastMessageTime } = req.body || {};

    // Validate required fields
    if (!userId || typeof userId !== 'string' || userId.trim() === '') {
      return res.status(400).json({ error: 'Missing or invalid required field: userId' });
    }
    if (!message || typeof message !== 'string' || message.trim() === '') {
      return res.status(400).json({ error: 'Missing or invalid required field: message' });
    }

    const result = await processChat({
      userId: userId.trim(),
      message: message.trim(),
      context: typeof context === 'string' ? context.trim() : '',
      entityMemories: typeof entityMemories === 'string' ? entityMemories.trim() : '',
      lastMessageTime: typeof lastMessageTime === 'string' ? lastMessageTime.trim() : new Date().toISOString()
    });

    return res.status(200).json(result);
  } catch (error) {
    console.error('[AI Controller] Error in handleChat:', error.message);

    // If all API keys failed or rate-limited, return HTTP 503
    if (error.statusCode === 503 || error.isAllKeysFailed || error.message?.includes('AI service temporarily unavailable')) {
      return res.status(503).json({ error: 'AI service temporarily unavailable' });
    }

    // For any JSON parsing errors or upstream issues
    return res.status(500).json({ error: error.message || 'Internal server error while processing chat' });
  }
}

/**
 * Controller for POST /api/inactivity-checkin
 * Generates personalized check-in message when user is inactive >= 15 hours.
 */
export async function handleInactivityCheckin(req, res, next) {
  try {
    const { userId, context, lastUserMessageDate, currentDate, timeDiffText } = req.body || {};

    // Validate required fields
    if (!userId || typeof userId !== 'string' || userId.trim() === '') {
      return res.status(400).json({ error: 'Missing or invalid required field: userId' });
    }
    if (!lastUserMessageDate || typeof lastUserMessageDate !== 'string' || lastUserMessageDate.trim() === '') {
      return res.status(400).json({ error: 'Missing or invalid required field: lastUserMessageDate' });
    }
    if (!timeDiffText || typeof timeDiffText !== 'string' || timeDiffText.trim() === '') {
      return res.status(400).json({ error: 'Missing or invalid required field: timeDiffText' });
    }

    const result = await generateInactivityCheckin({
      userId: userId.trim(),
      context: typeof context === 'string' ? context.trim() : '',
      lastUserMessageDate: lastUserMessageDate.trim(),
      currentDate: typeof currentDate === 'string' && currentDate.trim() !== '' ? currentDate.trim() : new Date().toISOString(),
      timeDiffText: timeDiffText.trim()
    });

    return res.status(200).json(result);
  } catch (error) {
    console.error('[AI Controller] Error in handleInactivityCheckin:', error.message);

    // If all API keys failed or rate-limited, return HTTP 503
    if (error.statusCode === 503 || error.isAllKeysFailed || error.message?.includes('AI service temporarily unavailable')) {
      return res.status(503).json({ error: 'AI service temporarily unavailable' });
    }

    return res.status(500).json({ error: error.message || 'Internal server error while generating check-in' });
  }
}

/**
 * Controller for GET /api/keys-status
 * Probes all configured Gemini and OpenRouter API keys to check token availability.
 * Returns simple key-value format: { "KEY_NAME": "working" | "not working" }
 */
export async function handleKeysStatus(req, res, next) {
  try {
    const result = await checkAllKeysStatus();
    if (req.query?.detailed === 'true') {
      return res.status(200).json(result);
    }
    // Return simple { keyName: "working" | "not working" } map
    return res.status(200).json(result.simpleStatus || result);
  } catch (error) {
    console.error('[AI Controller] Error in handleKeysStatus:', error.message);
    return res.status(500).json({
      error: error.message || 'Failed to check keys status'
    });
  }
}

