// DeepSeek 代理 Worker —— 风铃工作室官网 AI 助手
// 职责：藏住 API Key、限制来源域名、限长限量，流式转发 DeepSeek 回答。

const ALLOWED_ORIGINS = [
  'https://fengling-studio.surge.sh',
  'https://fengling-workshop.surge.sh',
  'http://localhost:8080',
  'http://127.0.0.1:8080'
];

const MAX_MESSAGES = 12;      // 最多带 12 条上下文
const MAX_CHARS = 4000;       // 单条最多 4000 字
const MAX_TOKENS = 800;       // 回答长度上限

function corsHeaders(origin) {
  const allow = ALLOWED_ORIGINS.includes(origin) ? origin : ALLOWED_ORIGINS[0];
  return {
    'Access-Control-Allow-Origin': allow,
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Max-Age': '86400',
    'Vary': 'Origin'
  };
}

function json(body, status, cors) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...cors, 'Content-Type': 'application/json; charset=utf-8' }
  });
}

export default {
  async fetch(request, env) {
    const origin = request.headers.get('Origin') || '';
    const cors = corsHeaders(origin);

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: cors });
    }

    const url = new URL(request.url);
    if (url.pathname !== '/' && url.pathname !== '/chat') {
      return json({ error: 'not_found' }, 404, cors);
    }
    if (request.method !== 'POST') {
      return json({ error: 'method_not_allowed' }, 405, cors);
    }
    // 只服务自己的站点（Origin 可伪造，但能挡掉绝大多数随手盗用）
    if (!ALLOWED_ORIGINS.includes(origin)) {
      return json({ error: 'forbidden_origin' }, 403, cors);
    }

    let payload;
    try {
      payload = await request.json();
    } catch {
      return json({ error: 'bad_json' }, 400, cors);
    }

    const raw = Array.isArray(payload.messages) ? payload.messages : [];
    const messages = raw
      .filter(m => m && typeof m.content === 'string')
      .slice(-MAX_MESSAGES)
      .map(m => ({
        role: ['system', 'user', 'assistant'].includes(m.role) ? m.role : 'user',
        content: m.content.slice(0, MAX_CHARS)
      }));
    if (!messages.length) return json({ error: 'empty_messages' }, 400, cors);

    const upstream = await fetch('https://api.deepseek.com/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${env.DEEPSEEK_API_KEY}`
      },
      body: JSON.stringify({
        model: 'deepseek-chat',
        messages,
        max_tokens: MAX_TOKENS,
        temperature: 0.7,
        stream: true
      })
    });

    if (!upstream.ok) {
      const text = await upstream.text().catch(() => '');
      return new Response(text || JSON.stringify({ error: 'upstream_error' }), {
        status: upstream.status,
        headers: { ...cors, 'Content-Type': 'application/json; charset=utf-8' }
      });
    }

    return new Response(upstream.body, {
      status: 200,
      headers: {
        ...cors,
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache',
        'X-Accel-Buffering': 'no'
      }
    });
  }
};
