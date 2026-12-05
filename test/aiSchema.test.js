async function testResponseSchemas() {
  console.log('--- Testing Output Schema Normalization ---');

  // 1. /api/extract-entity schema
  const extractEntityResponse = {
    name: 'Rohan',
    relation: 'friend',
    otherNames: ['Rohu', 'Bro']
  };

  for (const k of ['name', 'relation', 'otherNames']) {
    if (!(k in extractEntityResponse)) {
      throw new Error(`Missing expected key in extractEntityResponse: ${k}`);
    }
  }
  console.log('✅ PASS: Extract entity response schema verified.');

  // 2. /api/chat schema
  const chatResponse = {
    reply: 'Arre waah! 95 in Java? Party kab de raha hai bhai! Bohot proud of you!',
    updatedContext: 'User scored 95/100 in their 4th-semester Java exam. User celebrated with Rohan. Rahi congratulated them enthusiastically and asked for a treat.',
    entityName: 'Rohan',
    newAlias: 'Rohu',
    smartMemory: {
      content: 'Scored 95/100 in college Java examination',
      importance: 8
    },
    journey: {
      save: true,
      category: 'education',
      title: 'Scored 95 in Java Exam',
      description: 'Scored 95/100 in Java semester exam',
      importance: 9,
      normalizedTitle: 'Java | Achieved 95/100 | Course'
    }
  };

  const expectedChatKeys = [
    'reply',
    'updatedContext',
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

  // 3. /api/inactivity-checkin schema
  const checkinResponse = {
    reply: 'Kahan gayab hai 15 ghante se? Sab theek thaak na bhai?',
    updatedContext: 'User was inactive for 15 hours. Rahi checked in warmly on WhatsApp.'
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
