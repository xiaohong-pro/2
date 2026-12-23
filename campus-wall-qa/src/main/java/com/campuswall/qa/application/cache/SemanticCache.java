package com.campuswall.qa.application.cache;

import com.campuswall.qa.domain.model.Answer;
import com.campuswall.qa.domain.model.IntentType;

import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

/**
 * 语义缓存（判定表条件桩 C2，Redis 承载；部署图 Redis 节点）。
 * 键 = 改写后问题 + 会话标识 + 意图，命中则直接复用缓存回答并保持原引用（R2）。
 */
public class SemanticCache {

    /** 骨架阶段用本地 Map 占位，生产替换为 Redis 实现。 */
    private final Map<String, Answer> store = new ConcurrentHashMap<>();

    public String key(String rewrittenText, String sessionId, IntentType intent) {
        return "qa:" + sessionId + ":" + intent + ":" + rewrittenText;
    }

    public Answer get(String key) {
        return key == null ? null : store.get(key);
    }

    public void put(String key, Answer answer) {
        if (key != null && answer != null) {
            store.put(key, answer);
        }
    }

    public void evict(String key) {
        store.remove(key);
    }
}
