package com.campuswall.qa.application.index;

import com.campuswall.qa.domain.model.KnowledgeDoc;
import com.campuswall.qa.domain.repository.ChunkRepository;

/**
 * 知识索引（SC 模块 2.2 / HIPO IPO-2.2 / DFD 加工 P4）。
 * 职责：清洗 → 切分 → 向量化 → 写入 D3 索引，产出索引版本号（index_version）。
 */
public class KnowledgeIndexService {

    private ChunkRepository chunkRepository;

    /**
     * 单文档增量索引（F17 帖子 / 公告变更事件）。
     *
     * @return 新索引版本号，如 v1726880000000
     */
    public String rebuild(KnowledgeDoc doc) {
        String version = newVersion();
        // TODO P4：清洗（去噪、脱敏）→ 按语义切分 → 调用 embedding → 写入向量索引
        // TODO 灰度生效：新版本号先写入，读路径按版本号双读比对后再切换
        doc.setIndexVersion(version);
        return version;
    }

    /** 全量重建（UC-04 维护知识库）。 */
    public String rebuildAll() {
        String version = newVersion();
        // TODO P4：全量重建，分批写入并记录审计日志（D6）
        return version;
    }

    private String newVersion() {
        return "v" + System.currentTimeMillis();
    }

    public void setChunkRepository(ChunkRepository chunkRepository) {
        this.chunkRepository = chunkRepository;
    }
}
