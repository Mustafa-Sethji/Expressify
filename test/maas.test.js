const test = require('node:test');
const assert = require('node:assert/strict');
const { generateReply } = require('../server/maas');

test('MAAS answers greetings locally', async () => {
  assert.match(await generateReply('hi', 'Visitor', {}, () => assert.fail()), /Visitor/);
});
test('Gemini has priority, uses a header and omits reasoning', async () => {
  const answer = await generateReply(
    'Explain rain',
    'Visitor',
    { MAAS_GEMINI_API_KEY: 'test', OPENAI_API_KEY: 'other' },
    async (url, req) => {
      assert.match(url, /gemini-3.1-flash-lite:generateContent$/);
      assert.equal(req.headers['x-goog-api-key'], 'test');
      assert.equal(req.headers.Authorization, undefined);
      assert.equal(JSON.parse(req.body).contents[0].parts[0].text, 'Explain rain');
      return Response.json({
        candidates: [{ content: { parts: [{ thought: true, text: 'ignore' }, { text: 'Water falls.' }] } }],
      });
    },
  );
  assert.equal(answer, 'Water falls.');
});
test('OpenAI sends only the current prompt with storage disabled', async () => {
  const answer = await generateReply(
    'Help me write',
    'Visitor',
    { OPENAI_API_KEY: 'test' },
    async (url, req) => {
      assert.equal(url, 'https://api.openai.com/v1/responses');
      assert.equal(req.headers.Authorization, 'Bearer test');
      assert.equal(JSON.parse(req.body).store, false);
      return Response.json({
        output: [{ type: 'message', content: [{ type: 'output_text', text: 'Hello.' }] }],
      });
    },
  );
  assert.equal(answer, 'Hello.');
});
test('Provider blocks stop the fallback', async () => {
  for (const [config, body] of [
    [{ MAAS_GEMINI_API_KEY: 'test' }, { promptFeedback: { blockReason: 'SAFETY' } }],
    [
      { OPENAI_API_KEY: 'test' },
      { output: [{ type: 'message', content: [{ type: 'refusal', refusal: "I can't help." }] }] },
    ],
  ]) {
    let calls = 0;
    const text = await generateReply('What is this?', 'Visitor', config, async () => {
      calls++;
      return Response.json(body);
    });
    assert.match(text, /can't help/);
    assert.equal(calls, 1);
  }
});
test('Only factual requests use Wikipedia after a provider outage', async () => {
  let count = 0;
  const ask = (input) =>
    generateReply(input, 'Visitor', { OPENAI_API_KEY: 'test' }, async (url, req) => {
      count++;
      if (url.startsWith('https://api.openai.com/')) return new Response(null, { status: 429 });
      assert.equal(req.headers.Authorization, undefined);
      return Response.json({ query: { pages: { 1: { extract: 'Rain is precipitation.' } } } });
    });
  assert.match(await ask('Write a poem'), /unavailable/);
  assert.equal(count, 1);
  assert.match(await ask('What is rain?'), /Wikipedia/);
  assert.equal(count, 3);
});
