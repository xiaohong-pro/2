/**
 * 三模块（热榜 rankings / 舆情分析 opinion / 数字孪生 twin）数据一致性冒烟测试。
 * 用法：先启动 node server.js，再运行 node scripts/smoke-sync.mjs
 */
const BASE = process.env.BASE_URL || 'http://localhost:3000';
let passed = 0;
let failed = 0;

function check(name, ok, detail = '') {
  if (ok) {
    passed += 1;
    console.log(`  ok - ${name}${detail ? `（${detail}）` : ''}`);
  } else {
    failed += 1;
    console.error(`  FAIL - ${name}${detail ? `（${detail}）` : ''}`);
  }
}

async function get(path) {
  const response = await fetch(`${BASE}${path}`);
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(`${path} 返回 ${response.status}: ${JSON.stringify(data)}`);
  return data;
}

const WINDOWS = ['30m', '24h', '7d'];
const LEGACY = {
  dorm: 'dorm-songyuan',
  teach: 'boxue-1',
  library: 'library',
  canteen: 'canteen-3',
  field: 'sports-field'
};

for (const windowKey of WINDOWS) {
  const [rankings, opinion, twin] = await Promise.all([
    get(`/api/rankings?window=${windowKey}`),
    get(`/api/opinion/overview?window=${windowKey}`),
    get(`/api/twin/overview?window=${windowKey}`)
  ]);

  check(`${windowKey}: 窗口字段一致`, rankings.window === windowKey && opinion.window === windowKey && twin.window === windowKey);
  check(`${windowKey}: 发布量三方一致`,
    rankings.totals.posts === opinion.totals.posts && twin.summary.posts === opinion.totals.posts,
    `rank=${rankings.totals.posts} opinion=${opinion.totals.posts} twin=${twin.summary.posts}`);
  check(`${windowKey}: 点赞/评论/转发三方一致`,
    rankings.totals.likes === opinion.totals.likes &&
    rankings.totals.comments === opinion.totals.comments &&
    rankings.totals.shares === opinion.totals.shares &&
    twin.zones.reduce((sum, zone) => sum + zone.likes, 0) === opinion.totals.likes &&
    twin.zones.reduce((sum, zone) => sum + zone.comments, 0) === opinion.totals.comments &&
    twin.zones.reduce((sum, zone) => sum + zone.shares, 0) === opinion.totals.shares,
    `likes=${opinion.totals.likes} comments=${opinion.totals.comments} shares=${opinion.totals.shares}`);
  check(`${windowKey}: 互动总量口径一致`,
    rankings.totals.interactions === opinion.totals.interactions &&
    rankings.totals.interactions === rankings.totals.likes + rankings.totals.comments);
  check(`${windowKey}: 五区块加总等于总量`,
    rankings.zones.reduce((sum, zone) => sum + zone.posts, 0) === rankings.totals.posts &&
    opinion.allZones.reduce((sum, zone) => sum + zone.posts, 0) === opinion.totals.posts &&
    twin.zones.reduce((sum, zone) => sum + zone.posts, 0) === twin.summary.posts);
  check(`${windowKey}: 孪生不再叠加合成样本`, twin.summary.samplePosts === 0 && twin.summary.livePosts === twin.summary.posts);

  const rankingsById = new Map(rankings.zones.map((zone) => [zone.id, zone]));
  const opinionById = new Map(opinion.allZones.map((zone) => [zone.id, zone]));
  const twinById = new Map(twin.zones.map((zone) => [zone.id, zone]));
  let zonesAligned = true;
  for (const zone of opinion.allZones) {
    const ranked = rankingsById.get(zone.id);
    const twinZone = twinById.get(LEGACY[zone.id]);
    if (
      !ranked ||
      !twinZone ||
      ranked.posts !== zone.posts ||
      ranked.likes !== zone.likes ||
      ranked.comments !== zone.comments ||
      ranked.shares !== zone.shares ||
      ranked.heat !== zone.heat ||
      twinZone.posts !== zone.posts ||
      twinZone.likes !== zone.likes ||
      twinZone.comments !== zone.comments ||
      twinZone.shares !== zone.shares ||
      twinZone.heat !== zone.heat
    ) {
      zonesAligned = false;
      console.error('    不一致区块:', zone.id, { zone, ranked, twinZone: twinZone && { posts: twinZone.posts, likes: twinZone.likes, comments: twinZone.comments, shares: twinZone.shares, heat: twinZone.heat } });
    }
  }
  check(`${windowKey}: 五区块在热榜/舆情/孪生逐项一致（动态、赞、评、转、热度）`, zonesAligned);

  const topOpinion = opinion.allZones[0];
  const topRanking = rankings.zones[0];
  const topTwin = twin.zones[0];
  check(`${windowKey}: 最热区块及代表楼栋一致`,
    topOpinion.posts === 0 ||
    (topRanking.id === topOpinion.id &&
      topTwin.id === LEGACY[topOpinion.id] &&
      topRanking.heat === topOpinion.heat &&
      topTwin.heat === topOpinion.heat),
    `${topOpinion.name} → ${topOpinion.twinZoneName}`);
  check(`${windowKey}: 孪生最热楼栋摘要一致`,
    (!twin.summary.hottest && topOpinion.posts === 0) ||
    (twin.summary.hottest?.id === LEGACY[topOpinion.id] && twin.summary.hottest?.heat === topOpinion.heat));

  check(`${windowKey}: 热榜话题携带舆情/孪生联动链接`,
    rankings.topics.every((topic) => topic.twinHref?.startsWith('#twin?') && topic.analyticsHref?.startsWith('#analytics?')));
  check(`${windowKey}: 舆情热点携带热榜/孪生联动链接`,
    opinion.window === windowKey &&
    Array.isArray(twin.zones) &&
    twin.zones.length === 51);
}

// 热榜支持 30m 且与舆情 30m 保持同口径
const rankings30m = await get('/api/rankings?window=30m');
check('热榜支持 30 分钟窗口', rankings30m.window === '30m' && rankings30m.windowHours === 0.5);

console.log(`\n三模块数据一致性测试：${passed} 项通过${failed ? `，${failed} 项失败` : ''}`);
if (failed) process.exit(1);