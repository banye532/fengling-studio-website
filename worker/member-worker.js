// 风铃工作室 · 内部专区登录服务（Cloudflare Worker）
// 提供：登录发 JWT、校验身份、返回内部内容。
// 环境变量：JWT_SECRET、USERS(JSON)、CONTENT_JSON(可选)

const ALLOWED_ORIGINS = [
  'https://fengling-studio.surge.sh',
  'https://fengling-workshop.surge.sh',
  'http://localhost:8080',
  'http://127.0.0.1:8080'
];

const TOKEN_TTL = 60 * 60 * 24 * 7; // 7 天
const enc = new TextEncoder();

function cors(origin) {
  const allow = ALLOWED_ORIGINS.includes(origin) ? origin : ALLOWED_ORIGINS[0];
  return {
    'Access-Control-Allow-Origin': allow,
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Access-Control-Max-Age': '86400',
    'Vary': 'Origin'
  };
}
function json(body, status, corsHeaders) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json; charset=utf-8' }
  });
}
function b64u(bytes) {
  return btoa(String.fromCharCode(...new Uint8Array(bytes)))
    .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function fromB64u(s) {
  s = s.replace(/-/g, '+').replace(/_/g, '/');
  s += '='.repeat((4 - s.length % 4) % 4);
  return Uint8Array.from(atob(s), c => c.charCodeAt(0));
}
function hexToBytes(hex) {
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(hex.substr(i * 2, 2), 16);
  return out;
}
function bytesToHex(bytes) {
  return [...new Uint8Array(bytes)].map(b => b.toString(16).padStart(2, '0')).join('');
}

async function hmacKey(secret) {
  return crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
}
async function signToken(payload, secret) {
  const head = b64u(enc.encode(JSON.stringify({ alg: 'HS256', typ: 'JWT' })));
  const body = b64u(enc.encode(JSON.stringify(payload)));
  const key = await hmacKey(secret);
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(head + '.' + body));
  return head + '.' + body + '.' + b64u(sig);
}
async function verifyToken(token, secret) {
  if (!token || token.split('.').length !== 3) return null;
  const [head, body, sig] = token.split('.');
  const key = await hmacKey(secret);
  const ok = await crypto.subtle.verify('HMAC', key, fromB64u(sig), enc.encode(head + '.' + body));
  if (!ok) return null;
  let payload;
  try { payload = JSON.parse(new TextDecoder().decode(fromB64u(body))); } catch { return null; }
  if (!payload.exp || payload.exp < Math.floor(Date.now() / 1000)) return null;
  return payload;
}
async function checkPassword(password, stored) {
  // 格式：pbkdf2$sha256$100000$saltHex$hashHex
  const parts = String(stored || '').split('$');
  if (parts.length !== 5 || parts[0] !== 'pbkdf2') return false;
  const [, , iterStr, saltHex, hashHex] = parts;
  const baseKey = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt: hexToBytes(saltHex), iterations: parseInt(iterStr, 10), hash: 'SHA-256' },
    baseKey, 256
  );
  return bytesToHex(bits) === hashHex;
}


// ===== B站数据 =====
const BILI_ACCOUNTS = [
  { name: 'M先生虚无', mid: '3493298536713131' },
  { name: '朔望夕阳', mid: '3691002567067977' },
  { name: '青澜睡不醒', mid: '3493116745091881' },
  { name: '青芥lz', mid: '3546730708601610' },
  { name: '零不道', mid: '2047288123' }
];
const SELF_MID = '3493116745091881';
const BILI_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36';
let biliCache = { at: 0, data: null };

async function fetchBiliStats(env) {
  if (biliCache.data && Date.now() - biliCache.at < 2 * 60 * 1000) return biliCache.data;
  const rows = [];
  const cookie = env.BILI_SESSDATA ? `SESSDATA=${env.BILI_SESSDATA}` : '';
  for (const acc of BILI_ACCOUNTS) {
    const row = { name: acc.name, mid: acc.mid, face: '', fans: null, videos: null, likes: null, plays: null };
    try {
      const res = await fetch(`https://api.bilibili.com/x/web-interface/card?mid=${acc.mid}`, {
        headers: { 'User-Agent': BILI_UA, 'Referer': `https://space.bilibili.com/${acc.mid}` }
      });
      const j = await res.json();
      const d = j && j.data ? j.data : {};
      row.fans = d.follower || (d.card ? d.card.fans : 0) || 0;
      row.face = (d.card && d.card.face) || '';
      row.videos = d.archive_count || 0;
      row.likes = d.like_num || 0;
    } catch {}

    // 播放量需要登录态（SESSDATA），没有就留空
    if (cookie) {
      let done = false;
      // 优先：用创作者后台接口，只统计“已发布且可见”的稿件
      if (acc.mid === SELF_MID) {
        try {
          let view = 0, like = 0, pn = 1;
          for (let i = 0; i < 6; i++) {
            const r = await fetch(`https://member.bilibili.com/x/web/archives?status=pubed&pn=${pn}&ps=50`, {
              headers: { 'User-Agent': BILI_UA, 'Referer': 'https://member.bilibili.com/', 'Cookie': cookie }
            });
            const j = await r.json();
            if (!j || j.code !== 0 || !j.data) break;
            const list = j.data.arc_audits || j.data.archives || [];
            if (!list.length) break;
            for (const it of list) {
              const st = it.stat || {};
              view += st.view || 0;
              like += st.like || 0;
            }
            if (list.length < 50) break;
            pn++;
          }
          row.plays = view;
          row.likes = like;
          done = true;
        } catch {}
      }
      // 其他人：账号总播放（B站不开放他人可见列表）
      if (!done) {
        try {
          const up = await fetch(`https://api.bilibili.com/x/space/upstat?mid=${acc.mid}`, {
            headers: {
              'User-Agent': BILI_UA,
              'Referer': `https://space.bilibili.com/${acc.mid}`,
              'Cookie': cookie
            }
          });
          const uj = await up.json();
          if (uj && uj.data && uj.data.archive) {
            row.plays = uj.data.archive.view || 0;
            if (uj.data.likes) row.likes = uj.data.likes;
          }
        } catch {}
      }
    }
    rows.push(row);
  }
  const data = { updated: new Date().toISOString(), rows };
  biliCache = { at: Date.now(), data };
  return data;
}

// 简易限流：每个 isolate 内存里记，重启归零；够挡随手穷举
const attempts = new Map();
function tooMany(ip) {
  const now = Date.now();
  const rec = attempts.get(ip) || { n: 0, t: now };
  if (now - rec.t > 15 * 60 * 1000) { rec.n = 0; rec.t = now; }
  rec.n++;
  attempts.set(ip, rec);
  return rec.n > 10;
}

export default {
  async fetch(request, env) {
    const origin = request.headers.get('Origin') || '';
    const h = cors(origin);
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: h });
    if (!ALLOWED_ORIGINS.includes(origin)) return json({ error: 'forbidden_origin' }, 403, h);

    const url = new URL(request.url);
    const path = url.pathname.replace(/\/+$/, '') || '/';

    if (path === '/login' && request.method === 'POST') {
      const ip = request.headers.get('CF-Connecting-IP') || 'unknown';
      if (tooMany(ip)) return json({ error: 'too_many_attempts' }, 429, h);

      let body;
      try { body = await request.json(); } catch { return json({ error: 'bad_json' }, 400, h); }
      const username = String(body.username || '').trim().toLowerCase();
      const password = String(body.password || '');
      if (!username || !password) return json({ error: 'missing_fields' }, 400, h);

      let users = [];
      try { users = JSON.parse(env.USERS || '[]'); } catch {}
      const user = users.find(u => String(u.u).toLowerCase() === username);
      if (!user || !(await checkPassword(password, user.p))) {
        return json({ error: 'bad_credentials' }, 401, h);
      }

      const now = Math.floor(Date.now() / 1000);
      const token = await signToken({ sub: user.u, name: user.n || user.u, iat: now, exp: now + TOKEN_TTL }, env.JWT_SECRET);
      return json({ token, name: user.n || user.u, expires: now + TOKEN_TTL }, 200, h);
    }

    // 公开数据（无需登录）
    if (path === '/public/bili' && request.method === 'GET') {
      const data = await fetchBiliStats(env);
      return json(data, 200, h);
    }

    const auth = request.headers.get('Authorization') || '';
    const token = auth.startsWith('Bearer ') ? auth.slice(7) : '';
    const payload = await verifyToken(token, env.JWT_SECRET);
    if (!payload) return json({ error: 'unauthorized' }, 401, h);

    if (path === '/me' && request.method === 'GET') {
      return json({ name: payload.name, expires: payload.exp }, 200, h);
    }

    if (path === '/content' && request.method === 'GET') {
      let content;
      try { content = JSON.parse(env.CONTENT_JSON); } catch { content = null; }
      if (!content) {
        content = {
          updated: '2026-12-13',
          sections: [
            { title: '内部公告', items: ['官网 v1.1.2 已上线，双域名同步更新。', 'AI 助手已接入，遇到答偏的可以截图反馈。'] },
            { title: '待办', items: ['补充团队作品集页面', '整理备案需要的材料（暂缓）'] }
          ]
        };
      }
      return json(content, 200, h);
    }

    if (path === '/stats/bili' && request.method === 'GET') {
      const data = await fetchBiliStats(env);
      return json(data, 200, h);
    }

    return json({ error: 'not_found' }, 404, h);
  }
};
