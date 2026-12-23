import {
  moderateText,
  analyzeEmotion,
  hotnessBatch,
  extractKeywords,
  engineStatus
} from '../../../engine.js';

export class EngineAdapter {
  static async moderate(content) {
    const result = await moderateText(content);
    return result || {
      action: 'review',
      riskScore: 50,
      level: 'medium',
      simhash: '',
      hits: [],
      reasons: ['规则引擎不可用，已转人工复核']
    };
  }

  static async emotion(content) {
    return (await analyzeEmotion(content)) || { sentiment: 'neutral', score: 0 };
  }

  static async hotness(items, { allowFallback = true } = {}) {
    if (items.length === 0) return [];
    const scores = await hotnessBatch(items);
    if (scores) {
      scores.source = 'engine';
      return scores;
    }
    if (!allowFallback) throw new Error('C++ 热度引擎不可用');
    const fallback = items.map((item) => {
      const hours = Math.max(0, Number(item.ageHours) || 0);
      return (item.likeCount + 3 * item.commentCount + 5 * item.shareCount + 1) / ((hours + 2) ** 0.8);
    });
    fallback.source = 'fallback';
    return fallback;
  }

  static async keywords(lines) {
    if (lines.length === 0) return [];
    const result = await extractKeywords(lines);
    if (!result) throw new Error('C++ 话题引擎不可用');
    return result;
  }

  static status() {
    return engineStatus();
  }
}
