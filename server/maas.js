const instructions =
  'You are MAAS, the AI assistant in Expressify. Give helpful, concise answers in plain text. For step-by-step questions, use a short ordered list. Be clear when you are uncertain.';
const refusal = "I can't help with that request.";
async function generateReply(input, username, env, request = fetch) {
  const message = input.trim();
  if (/^(hi|hello|hey)$/i.test(message))
    return 'Hello, ' + username + "! I'm MAAS, your AI assistant in Expressify. How can I help?";
  async function post(url, headers, data) {
    const response = await request(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify(data),
      signal: AbortSignal.timeout(30000),
    });
    if (!response.ok) throw new Error('Service unavailable');
    return response.json();
  }
  try {
    if (env.MAAS_GEMINI_API_KEY) {
      const model = encodeURIComponent(env.MAAS_GEMINI_MODEL || 'gemini-3.1-flash-lite');
      const body = await post(
        'https://generativelanguage.googleapis.com/v1beta/models/' + model + ':generateContent',
        { 'x-goog-api-key': env.MAAS_GEMINI_API_KEY },
        {
          systemInstruction: { parts: [{ text: instructions }] },
          contents: [{ parts: [{ text: message }] }],
          generationConfig: { maxOutputTokens: 1024 },
        },
      );
      const first = body.candidates?.[0];
      if (body.promptFeedback?.blockReason || first?.finishReason === 'SAFETY') return refusal;
      const answer = first?.content?.parts
        ?.filter((p) => !p.thought && p.text)
        .map((p) => p.text.trim())
        .join('\n');
      if (answer) return answer;
    } else if (env.OPENAI_API_KEY) {
      const body = await post(
        'https://api.openai.com/v1/responses',
        { Authorization: 'Bearer ' + env.OPENAI_API_KEY },
        {
          model: env.OPENAI_MODEL || 'gpt-5.4-mini',
          instructions,
          input: message,
          max_output_tokens: 512,
          store: false,
        },
      );
      const parts = (body.output || [])
        .filter((item) => item.type === 'message')
        .flatMap((item) => item.content || []);
      const denied = parts.find((p) => p.type === 'refusal');
      if (denied) return denied.refusal || refusal;
      const answer = parts
        .filter((p) => p.type === 'output_text')
        .map((p) => p.text.trim())
        .join('\n');
      if (answer) return answer;
    }
  } catch {
    console.warn('MAAS provider unavailable');
  }
  const topic = message
    .match(/^(?:what is|what are|who is|who was|tell me about|define) (.+)$/i)?.[1]
    .replaceAll('?', '')
    .trim();
  if (topic) {
    try {
      const query = new URLSearchParams({
        action: 'query',
        format: 'json',
        prop: 'extracts',
        exintro: '1',
        explaintext: '1',
        redirects: '1',
        titles: topic,
      });
      const response = await request('https://en.wikipedia.org/w/api.php?' + query, {
        headers: { 'User-Agent': 'Expressify/1.0 (MAAS educational project)' },
        signal: AbortSignal.timeout(8000),
      });
      const pages = Object.values((await response.json()).query.pages);
      const extract = pages.find((p) => p.extract)?.extract;
      if (extract)
        return (
          'From Wikipedia — ' +
          extract
            .split(/(?<=[.!?])\s+/)
            .slice(0, 2)
            .join(' ')
        );
    } catch {
      console.warn('Wikipedia unavailable');
    }
  }
  if (/joke/i.test(message)) return 'Why do programmers prefer dark mode? Because light attracts bugs!';
  if (/who are you|maas/i.test(message)) return 'I am MAAS, the AI assistant in Expressify.';
  return 'AI replies are temporarily unavailable. Try a Wikipedia topic lookup.';
}
module.exports = { generateReply };
