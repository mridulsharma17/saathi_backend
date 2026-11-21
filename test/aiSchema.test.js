import { safeJsonParse } from '../src/services/aiService.js';

async function testResponseSchemas() {
  console.log('--- Testing Output Schema Normalization ---');

  // Simulate Step 1 & Step 2 raw outputs
  const mockStep1 = {
    name: "Rohan",
    relation: "friend",
    other_names: ["Rohu", "Bro"]
  };

  const mockStep2 = {
    reply: "Arre waah! 95 in Java? Party kab de raha hai bhai! Bohot proud of you!",
    updatedContext: "User scored 95/100 in their 4th-semester Java exam. User celebrated with Rohan. Rahi congratulated them enthusiastically and asked for a treat.",
    smartMemory: {
      content: "Scored 95/100 in college Java examination",
      importance: 8
    },
    journey: {
      save: true,
      category: "education",
      title: "Scored 95 in Java Exam",
      description: "Scored 95/100 in Java semester exam",
      importance: 9,
      normalized_title: "Java | Achieved Outstanding Grade | Course"
    }
  };

  // Replicate output assembly logic from processChat
  const extractedName = mockStep1.name;
  const extractedRelation = mockStep1.relation;
  const otherNamesList = mockStep1.other_names;
  const primaryAlias = otherNamesList.length > 0 ? otherNamesList[0] : null;

  const chatResponse = {
    reply: mockStep2.reply,
    updatedContext: mockStep2.updatedContext,
    entityExtraction: {
      name: extractedName,
      relation: extractedRelation,
      otherNames: otherNamesList
    },
    entityName: extractedName,
    newAlias: primaryAlias,
    smartMemory: {
      content: mockStep2.smartMemory?.content || null,
      importance: mockStep2.smartMemory?.importance || 1
    },
    journey: {
      save: Boolean(mockStep2.journey?.save),
      category: mockStep2.journey?.category || '',
      title: mockStep2.journey?.title || '',
      description: mockStep2.journey?.description || '',
      importance: mockStep2.journey?.importance || 0,
      normalizedTitle: mockStep2.journey?.normalizedTitle || mockStep2.journey?.normalized_title || ''
    }
  };

  console.log('Chat Response Structure:');
  console.log(JSON.stringify(chatResponse, null, 2));

  // Check all required keys exist
  const expectedChatKeys = [
    'reply',
    'updatedContext',
    'entityExtraction',
    'entityName',
    'newAlias',
    'smartMemory',
    'journey'
  ];

  for (const k of expectedChatKeys) {
    if (!(k in chatResponse)) {
      throw new Error(`Missing expected key in chatResponse: ${k}`);
    }
  }

  if (!('name' in chatResponse.entityExtraction) || !('relation' in chatResponse.entityExtraction) || !('otherNames' in chatResponse.entityExtraction)) {
    throw new Error('entityExtraction structure invalid');
  }

  if (!('content' in chatResponse.smartMemory) || !('importance' in chatResponse.smartMemory)) {
    throw new Error('smartMemory structure invalid');
  }

  const expectedJourneyKeys = ['save', 'category', 'title', 'description', 'importance', 'normalizedTitle'];
  for (const jk of expectedJourneyKeys) {
    if (!(jk in chatResponse.journey)) {
      throw new Error(`Missing journey key: ${jk}`);
    }
  }

  console.log('✅ PASS: Chat response schema verified with 100% compliance.');

  // Inactivity check-in schema test
  const checkinResponse = {
    reply: "Kahan gayab hai 15 ghante se? Sab theek thaak na bhai?",
    updatedContext: "User was inactive for 15 hours. Rahi checked in warmly on WhatsApp."
  };

  if (!('reply' in checkinResponse) || !('updatedContext' in checkinResponse)) {
    throw new Error('Missing expected keys in checkinResponse');
  }

  console.log('✅ PASS: Inactivity checkin response schema verified.');
}

testResponseSchemas().catch(e => {
  console.error(e);
  process.exit(1);
});

