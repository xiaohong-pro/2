import { analyzeSemantics } from '../../../ai.js';

export class AiAdapter {
  static async analyze(content) {
    return analyzeSemantics(content.slice(0, 500));
  }

  static merge(cpp, semantic) {
    const useAi = semantic && Number(semantic.confidence) >= 0.6;
    return {
      emotion: useAi ? semantic.sentiment || cpp.sentiment : cpp.sentiment || 'neutral',
      emotionScore: useAi ? Number(semantic.score) || 0 : Number(cpp.score) || 0,
      cppEmotion: cpp.sentiment || 'neutral',
      emotionSource: useAi ? 'ai' : 'cpp',
      aiSentiment: semantic?.sentiment || '',
      aiScore: Number(semantic?.score) || 0,
      aiConfidence: Number(semantic?.confidence) || 0,
      aiIrony: semantic?.irony ? 1 : 0,
      aiTopic: semantic?.topic || '',
      aiIntent: semantic?.intent || ''
    };
  }
}
