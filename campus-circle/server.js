import { createServer } from 'node:http';
import { networkInterfaces } from 'node:os';
import { readFile } from 'node:fs/promises';
import { dirname, extname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { handleApi } from './src/api.js';
import { startEngine, engineStatus, analyzeEmotion } from './src/engine.js';
import { startAiService, aiStatus, analyzeSemanticsBatch } from './src/ai.js';
import { refreshRankings } from './src/rankings.js';
import { db } from './src/db.js';
import { handlePortalApi } from './src/modules/portal/routes.js';
import { startPortalJobs } from './src/modules/portal/jobs/lifecycle.js';

const root = dirname(fileURLToPath(import.meta.url));
const publicDir = resolve(join(root, 'public'));
const PORT = Number(process.env.PORT) || 3000;

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.json': 'application/json; charset=utf-8'
};

const server = createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);

  if (url.pathname.startsWith('/api/portal/')) {
    await handlePortalApi(req, res, url);
    return;
  }

  if (url.pathname.startsWith('/api/')) {
    try {
      await handleApi(req, res, url);
    } catch (error) {
      const status = error.status || 500;
      console.error('[api]', req.method, url.pathname, error);
      if (!res.headersSent) {
        res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ error: status < 500 ? error.message : '服务器内部错误' }));
      }
    }
    return;
  }

  serveStatic(req, res, url);
});

async function serveStatic(req, res, url) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Method Not Allowed');
    return;
  }

  let pathname;
  try {
    pathname = decodeURIComponent(url.pathname);
  } catch {
    res.writeHead(400).end('Bad Request');
    return;
  }
  if (pathname === '/') pathname = '/index.html';
  if (pathname === '/portal' || pathname === '/portal/') pathname = '/portal/index.html';

  const filePath = resolve(publicDir, `.${pathname}`);
  if (!filePath.startsWith(publicDir + sep)) {
    res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Forbidden');
    return;
  }

  try {
    const data = await readFile(filePath);
    res.writeHead(200, {
      'Content-Type': MIME[extname(filePath)] || 'application/octet-stream',
      'Cache-Control': 'no-cache'
    });
    res.end(req.method === 'HEAD' ? undefined : data);
  } catch {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('404 Not Found');
  }
}

const engineReady = await startEngine();
const status = engineStatus();
console.log(
  engineReady
    ? `[engine] C++ 规则引擎就绪：127.0.0.1:${status.port}`
    : `[engine] C++ 规则引擎未就绪：${status.error}`
);

async function backfillEmotions() {
  if (!engineReady) return;
  const rows = db.prepare("SELECT id, content FROM posts WHERE emotion = ''").all();
  if (rows.length === 0) return;
  let done = 0;
  for (const row of rows) {
    const result = await analyzeEmotion(row.content);
    if (!result) break;
    db.prepare('UPDATE posts SET emotion = ?, emotion_score = ? WHERE id = ?').run(
      result.sentiment || 'neutral',
      Number(result.score) || 0,
      row.id
    );
    done += 1;
  }
  console.log(`[sentiment] 已为 ${done} 条动态补算情绪标签`);
}

await backfillEmotions();

const aiReady = await startAiService();
const aiState = aiStatus();
console.log(
  aiReady
    ? `[ai] AI 语义服务就绪：127.0.0.1:${aiState.port}（${aiState.python}）`
    : `[ai] AI 语义服务未就绪：${aiState.error}`
);

async function backfillSemantics() {
  if (!aiReady) return;
  const rows = db
    .prepare('SELECT id, content, emotion, emotion_score FROM posts WHERE ai_confidence = 0 LIMIT 200')
    .all();
  if (rows.length === 0) return;

  const results = await analyzeSemanticsBatch(rows.map((row) => row.content.slice(0, 500)));
  if (!results) return;

  const update = db.prepare(
    `UPDATE posts SET
       ai_sentiment = ?, ai_score = ?, ai_confidence = ?, ai_irony = ?, ai_topic = ?, ai_intent = ?,
       cpp_emotion = CASE WHEN cpp_emotion = '' THEN ? ELSE cpp_emotion END,
       emotion = ?, emotion_score = ?, emotion_source = ?
     WHERE id = ?`
  );

  let done = 0;
  let corrected = 0;
  rows.forEach((row, index) => {
    const item = results[index];
    if (!item) return;
    const useAi = Number(item.confidence) >= 0.6;
    if (useAi && item.sentiment !== row.emotion) corrected += 1;
    update.run(
      item.sentiment || '',
      Number(item.score) || 0,
      Number(item.confidence) || 0,
      item.irony ? 1 : 0,
      item.topic || '',
      item.intent || '',
      row.emotion || 'neutral',
      useAi ? item.sentiment : row.emotion,
      useAi ? Number(item.score) || 0 : row.emotion_score,
      useAi ? 'ai' : 'cpp',
      row.id
    );
    done += 1;
  });
  console.log(`[ai] 已回填 ${done} 条动态语义结果，修正 ${corrected} 条情绪判定`);
}

await backfillSemantics();

const RANK_REFRESH_MS = 60_000;
await refreshRankings();
let legacyRankingRefreshing = false;
const legacyRankingTimer = setInterval(async () => {
  if (legacyRankingRefreshing) return;
  legacyRankingRefreshing = true;
  try {
    await refreshRankings();
  } finally {
    legacyRankingRefreshing = false;
  }
}, RANK_REFRESH_MS);
legacyRankingTimer.unref();
startPortalJobs();

server.listen(PORT, () => {
  console.log(`校园圈控制台：http://localhost:${PORT}/`);
  const lan = Object.values(networkInterfaces())
    .flat()
    .filter((item) => item && item.family === 'IPv4' && !item.internal)
    .map((item) => item.address);
  lan.forEach((address) => {
    console.log(`局域网访问：http://${address}:${PORT}/（同一网络下的手机 / 电脑可直接打开）`);
  });
  console.log(`数字孪生：http://localhost:${PORT}/#twin`);
  console.log(`热榜：http://localhost:${PORT}/#rankings`);
  console.log(`知识库：http://localhost:${PORT}/#kb`);
});
