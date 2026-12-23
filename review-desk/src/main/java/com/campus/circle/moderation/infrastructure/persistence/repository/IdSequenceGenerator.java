package com.campus.circle.moderation.infrastructure.persistence.repository;

import com.campus.circle.moderation.application.port.out.IdGenerator;
import com.campus.circle.moderation.infrastructure.persistence.mapper.IdSequenceMapper;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

/**
 * 基于 id_sequence 表的主键生成器：事务内 UPDATE 行锁保证单调递增，H2 / MySQL 通用。
 */
@Component
public class IdSequenceGenerator implements IdGenerator {

    private final IdSequenceMapper mapper;

    public IdSequenceGenerator(IdSequenceMapper mapper) {
        this.mapper = mapper;
    }

    @Override
    @Transactional
    public long next(String seqName) {
        int updated = mapper.increment(seqName);
        if (updated != 1) {
            throw new IllegalStateException("主键序列未配置：" + seqName);
        }
        Long value = mapper.current(seqName);
        if (value == null) {
            throw new IllegalStateException("主键序列读取失败：" + seqName);
        }
        return value;
    }
}
