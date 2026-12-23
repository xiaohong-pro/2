import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { migratePortalSchema } from './modules/portal/schema.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const dataDir = join(root, 'data');
export const DB_PATH = process.env.PORTAL_DB_PATH
  ? resolve(process.env.PORTAL_DB_PATH)
  : join(dataDir, 'campus.db');
mkdirSync(dirname(DB_PATH), { recursive: true });

export const db = new DatabaseSync(DB_PATH);

db.exec('PRAGMA journal_mode = WAL;');
db.exec('PRAGMA foreign_keys = ON;');

db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    student_no TEXT NOT NULL UNIQUE,
    name       TEXT NOT NULL,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS posts (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id       INTEGER NOT NULL REFERENCES users(id),
    content       TEXT NOT NULL,
    anonymous     INTEGER NOT NULL DEFAULT 0,
    zone          TEXT NOT NULL,
    like_count    INTEGER NOT NULL DEFAULT 0,
    comment_count INTEGER NOT NULL DEFAULT 0,
    status        TEXT NOT NULL DEFAULT 'published',
    created_at    TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_posts_created ON posts(created_at DESC);
  CREATE INDEX IF NOT EXISTS idx_posts_zone ON posts(zone);
  CREATE INDEX IF NOT EXISTS idx_posts_like ON posts(like_count DESC);
`);

function ensureColumn(table, column, ddl) {
  const columns = db.prepare(`PRAGMA table_info(${table})`).all();
  if (!columns.some((item) => item.name === column)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${ddl}`);
  }
}

ensureColumn('posts', 'share_count', 'share_count INTEGER NOT NULL DEFAULT 0');
ensureColumn('posts', 'simhash', "simhash TEXT NOT NULL DEFAULT ''");
ensureColumn('posts', 'risk_score', 'risk_score INTEGER NOT NULL DEFAULT 0');
ensureColumn('posts', 'risk_level', "risk_level TEXT NOT NULL DEFAULT 'none'");
ensureColumn('posts', 'review_reason', "review_reason TEXT NOT NULL DEFAULT ''");
ensureColumn('posts', 'reviewed_by', "reviewed_by TEXT NOT NULL DEFAULT ''");
ensureColumn('posts', 'emotion', "emotion TEXT NOT NULL DEFAULT ''");
ensureColumn('posts', 'emotion_score', 'emotion_score REAL NOT NULL DEFAULT 0');
ensureColumn('posts', 'cpp_emotion', "cpp_emotion TEXT NOT NULL DEFAULT ''");
ensureColumn('posts', 'emotion_source', "emotion_source TEXT NOT NULL DEFAULT 'cpp'");
ensureColumn('posts', 'ai_sentiment', "ai_sentiment TEXT NOT NULL DEFAULT ''");
ensureColumn('posts', 'ai_score', 'ai_score REAL NOT NULL DEFAULT 0');
ensureColumn('posts', 'ai_confidence', 'ai_confidence REAL NOT NULL DEFAULT 0');
ensureColumn('posts', 'ai_irony', 'ai_irony INTEGER NOT NULL DEFAULT 0');
ensureColumn('posts', 'ai_topic', "ai_topic TEXT NOT NULL DEFAULT ''");
ensureColumn('posts', 'ai_intent', "ai_intent TEXT NOT NULL DEFAULT ''");

db.exec(`
  CREATE INDEX IF NOT EXISTS idx_posts_status ON posts(status);
  CREATE INDEX IF NOT EXISTS idx_posts_simhash ON posts(simhash);

  CREATE TABLE IF NOT EXISTS likes (
    user_id    INTEGER NOT NULL REFERENCES users(id),
    post_id    INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL,
    PRIMARY KEY (user_id, post_id)
  );

  CREATE INDEX IF NOT EXISTS idx_likes_post ON likes(post_id);

  CREATE TABLE IF NOT EXISTS comments (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    post_id       INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
    user_id       INTEGER NOT NULL REFERENCES users(id),
    content       TEXT NOT NULL,
    status        TEXT NOT NULL DEFAULT 'published',
    risk_score    INTEGER NOT NULL DEFAULT 0,
    risk_level    TEXT NOT NULL DEFAULT 'none',
    review_reason TEXT NOT NULL DEFAULT '',
    created_at    TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_comments_post ON comments(post_id, created_at);
  CREATE INDEX IF NOT EXISTS idx_comments_status ON comments(status);
`);

migratePortalSchema(db);

export const ZONES = ['宿舍区', '教学楼 A', '图书馆', '第三食堂', '操场'];

const ago = (minutes) => new Date(Date.now() - minutes * 60 * 1000).toISOString();

function seed() {
  const { n } = db.prepare('SELECT COUNT(*) AS n FROM users').get();
  if (n > 0) return;

  db.exec('BEGIN');
  try {
    const users = [
      ['2023010101', '林知夏'],
      ['2023010102', '陈屿'],
      ['2023010103', '周念'],
      ['2022010304', '许闻']
    ];
    const insertUser = db.prepare('INSERT INTO users (student_no, name, created_at) VALUES (?, ?, ?)');
    const userIds = users.map(([no, name], i) =>
      Number(insertUser.run(no, name, ago(60 * 24 * (30 - i))).lastInsertRowid)
    );

    const posts = [
      [0, '3 号楼热水又停了，已经第三天。阿姨说管道在修，但没人知道什么时候好。晚上十点回来连脸都洗不了，后勤到底在干什么。', 1, '宿舍区', 126, 48, ago(25)],
      [1, '今天在三教 402 捡到一个黑色 U 盘，已经交到教学楼一楼值班室，失主可以带着描述去认领。', 0, '教学楼 A', 32, 6, ago(52)],
      [2, '期末占座攻略：早上七点前到图书馆基本都有位置，四楼靠窗最安静；中午十二点半到两点是空座高峰，可以捡漏。', 1, '图书馆', 210, 31, ago(118)],
      [3, '第三食堂二楼新开的窗口分量挺足，番茄牛腩 12 块，比一楼划算，晚饭可以去试试。', 0, '第三食堂', 88, 12, ago(186)],
      [0, '晚上十点的操场真的很治愈。跑完五圈躺在草坪上看天，白天的烦心事好像也没那么大了。', 1, '操场', 154, 19, ago(305)],
      [1, '求推荐学校附近靠谱的自行车维修点，后刹车有点问题，最好周末能开门。', 0, '宿舍区', 12, 8, ago(420)],
      [2, '教学楼 A 的空调到底谁在调？上午冷得像冰窖，下午又闷得不行，能不能有个固定温度。', 1, '教学楼 A', 67, 22, ago(540)],
      [3, '图书馆四楼靠窗的位置今天能看到晚霞，写题写累了抬头看了一眼，值了。', 0, '图书馆', 143, 9, ago(60 * 26)],
      [0, '第三食堂是不是悄悄调价了？同样一份套餐比上周贵了两块，有同学注意到吗。', 1, '第三食堂', 45, 27, ago(60 * 28)],
      [1, '夜跑打卡第 12 天。今天配速比上周快了 20 秒，坚持真的有用。', 0, '操场', 58, 5, ago(60 * 30)]
    ];
    const insertPost = db.prepare(
      'INSERT INTO posts (user_id, content, anonymous, zone, like_count, comment_count, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
    );
    posts.forEach(([owner, ...rest]) => insertPost.run(userIds[owner], ...rest));
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

seed();

function seedInteractions() {
  const { n } = db.prepare('SELECT COUNT(*) AS n FROM comments').get();
  if (n > 0) return;

  const posts = db
    .prepare("SELECT id FROM posts WHERE status = 'published' ORDER BY id LIMIT 6")
    .all();
  const users = db.prepare('SELECT id FROM users ORDER BY id').all();
  if (posts.length === 0 || users.length === 0) return;

  const pool = [
    '同感，昨天晚上也是等到十一点才有热水。',
    '已经在后勤公众号报修了，说是明天上午来。',
    '谢谢同学，U 盘是我的，下午去值班室拿。',
    '四楼靠窗确实安静，就是插座有点少。',
    '二楼那个窗口我也去了，牛腩给得挺实在。',
    '跑完步吹吹风真的很解压，明天继续。',
    '空调这事反映过两次了，一直没人调。',
    '晚霞那张我也拍了，今天天气是真的好。',
    '涨了两块，分量好像还少了一点。',
    '配速进步好快，求个训练计划。'
  ];

  const insertComment = db.prepare(
    'INSERT INTO comments (post_id, user_id, content, status, created_at) VALUES (?, ?, ?, ?, ?)'
  );
  const insertLike = db.prepare(
    'INSERT OR IGNORE INTO likes (user_id, post_id, created_at) VALUES (?, ?, ?)'
  );

  db.exec('BEGIN');
  try {
    let cursor = 0;
    posts.forEach((post, postIndex) => {
      const count = 2 + (postIndex % 2);
      for (let i = 0; i < count; i += 1) {
        const user = users[(postIndex + i) % users.length];
        insertComment.run(
          post.id,
          user.id,
          pool[cursor % pool.length],
          'published',
          ago(6 + postIndex * 17 + i * 3)
        );
        cursor += 1;
      }
      users.slice(0, 2 + (postIndex % 3)).forEach((user, i) => {
        insertLike.run(user.id, post.id, ago(10 + postIndex * 9 + i));
      });
    });

    db.exec(
      "UPDATE posts SET comment_count = (SELECT COUNT(*) FROM comments c WHERE c.post_id = posts.id AND c.status = 'published')"
    );
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

seedInteractions();
