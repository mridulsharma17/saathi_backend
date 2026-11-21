import app from '../src/app.js';
import { getWorkingApiKeyAndClient, getGeminiKeys, getOpenRouterKeys, parseApiKeys, safeJsonParse, processChat, generateInactivityCheckin } from '../src/services/aiService.js';

async function runTests() {
  console.log('====================================================');
  console.log('🧪 Starting Saathi AI Backend Tests');
  console.log('====================================================\n');

  let passed = 0;
  let failed = 0;

  function assert(condition, testName) {
    if (condition) {
      console.log(`✅ PASS: ${testName}`);
      passed++;
    } else {
      console.error(`❌ FAIL: ${testName}`);
      failed++;
    }
  }

  // 1. Test key parsing
  console.log('--- 1. Testing Key Parsing & Rotation ---');
  const parsedKeys = parseApiKeys('"key1, key2,key3 "');
  assert(parsedKeys.length === 3 && parsedKeys[0] === 'key1' && parsedKeys[1] === 'key2' && parsedKeys[2] === 'key3', 'parseApiKeys parses comma-separated quoted list correctly');

  // 2. Test getWorkingApiKeyAndClient
  const workingClient1 = getWorkingApiKeyAndClient();
  assert(workingClient1 && workingClient1.provider === 'gemini', 'getWorkingApiKeyAndClient selects Gemini first');
  assert(workingClient1 && typeof workingClient1.apiKey === 'string', 'getWorkingApiKeyAndClient returns apiKey');
  assert(workingClient1 && typeof workingClient1.client?.generateJSON === 'function', 'client has generateJSON function');

  // Test fallback to OpenRouter when all Gemini keys are excluded
  const geminiKeys = new Set(getGeminiKeys());
  assert(geminiKeys.size === 3, 'Loads 3 Gemini keys from GEMINI_API_KEY_1..3');
  const workingClientFallback = getWorkingApiKeyAndClient({ excludeKeys: geminiKeys });
  assert(workingClientFallback && workingClientFallback.provider === 'openrouter', 'Falls back to OpenRouter when Gemini keys are exhausted');

  // Test null when all keys are excluded
  const allKeys = new Set([...getGeminiKeys(), ...getOpenRouterKeys()]);
  const exhausted = getWorkingApiKeyAndClient({ excludeKeys: allKeys });
  assert(exhausted === null, 'Returns null when all Gemini and OpenRouter keys are exhausted');

  // 3. Test safeJsonParse
  console.log('\n--- 2. Testing safeJsonParse ---');
  const normalJson = safeJsonParse('{"reply": "Hello", "score": 5}');
  assert(normalJson.reply === 'Hello' && normalJson.score === 5, 'safeJsonParse parses standard JSON');

  const markdownJson = safeJsonParse('```json\n{"reply": "Markdown test", "journey": {"save": true}}\n```');
  assert(markdownJson.reply === 'Markdown test' && markdownJson.journey?.save === true, 'safeJsonParse extracts from markdown fence');

  const trailingCommaJson = safeJsonParse('{"reply": "Comma test", "items": [1, 2, ], }');
  assert(trailingCommaJson.reply === 'Comma test', 'safeJsonParse repairs trailing commas');

  // 4. Test HTTP Server endpoints using in-memory request simulation via app.listen
  console.log('\n--- 3. Testing Express HTTP Endpoints ---');
  const server = app.listen(0);
  const port = server.address().port;
  const baseUrl = `http://localhost:${port}`;

  try {
    // Test Health endpoint
    const healthRes = await fetch(`${baseUrl}/health`);
    const healthData = await healthRes.json();
    assert(healthRes.status === 200 && healthData.status === 'success', 'GET /health returns 200 OK');

    // Test Existing OTP endpoint untouched
    const otpRes = await fetch(`${baseUrl}/api/send-otp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({})
    });
    const otpData = await otpRes.json();
    assert(otpRes.status === 400 && otpData.success === false, 'POST /api/send-otp remains untouched and returns 400 on missing email');

    // Test Validation on POST /api/chat
    const chatValidationRes = await fetch(`${baseUrl}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ userId: 'u123' }) // missing message
    });
    const chatValidationData = await chatValidationRes.json();
    assert(chatValidationRes.status === 400 && chatValidationData.error.includes('message'), 'POST /api/chat returns 400 when message is missing');

    // Test Validation on POST /api/inactivity-checkin
    const checkinValidationRes = await fetch(`${baseUrl}/api/inactivity-checkin`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ userId: 'u123' }) // missing lastUserMessageDate and timeDiffText
    });
    const checkinValidationData = await checkinValidationRes.json();
    assert(checkinValidationRes.status === 400 && checkinValidationData.error.includes('lastUserMessageDate'), 'POST /api/inactivity-checkin returns 400 when required fields are missing');

    // Test Failover / 503 response when placeholder keys fail
    console.log('\n--- 4. Testing Key Failover & 503 Handling ---');
    console.log('Sending chat request with placeholder keys to test full rotation and 503 fallback...');
    const chat503Res = await fetch(`${baseUrl}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        userId: 'user_test_1',
        message: 'Bhai kal Java ka exam tha and I scored 95/100 with Rohan!',
        context: 'User is a 2nd year CS student.',
        lastMessageTime: '2026-11-21 14:00:00'
      })
    });
    const chat503Data = await chat503Res.json();
    assert(chat503Res.status === 503, 'POST /api/chat returns HTTP 503 when all keys fail');
    assert(chat503Data.error === 'AI service temporarily unavailable', 'POST /api/chat returns exact error message {"error": "AI service temporarily unavailable"}');

    // Test Inactivity Check-in 503 response when keys fail
    const checkin503Res = await fetch(`${baseUrl}/api/inactivity-checkin`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        userId: 'user_test_1',
        context: 'User had an exam yesterday.',
        lastUserMessageDate: '2026-11-20 18:00:00',
        currentDate: '2026-11-21 18:00:00',
        timeDiffText: '24 hours'
      })
    });
    const checkin503Data = await checkin503Res.json();
    assert(checkin503Res.status === 503, 'POST /api/inactivity-checkin returns HTTP 503 when all keys fail');
    assert(checkin503Data.error === 'AI service temporarily unavailable', 'POST /api/inactivity-checkin returns exact error message {"error": "AI service temporarily unavailable"}');

  } finally {
    server.close();
  }

  console.log('\n====================================================');
  console.log(`📊 Test Results: ${passed} Passed, ${failed} Failed`);
  console.log('====================================================\n');

  if (failed > 0) {
    process.exit(1);
  }
}

runTests().catch(err => {
  console.error('Test run failed with error:', err);
  process.exit(1);
});

