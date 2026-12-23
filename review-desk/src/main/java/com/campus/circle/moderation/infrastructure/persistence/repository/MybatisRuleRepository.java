package com.campus.circle.moderation.infrastructure.persistence.repository;

import com.campus.circle.moderation.application.port.out.RuleRepository;
import com.campus.circle.moderation.domain.enums.RuleType;
import com.campus.circle.moderation.domain.model.ReviewRule;
import com.campus.circle.moderation.infrastructure.persistence.mapper.ReviewRuleMapper;
import com.campus.circle.moderation.infrastructure.persistence.po.ReviewRulePO;
import org.springframework.stereotype.Repository;

import java.math.BigDecimal;
import java.util.List;
import java.util.Optional;

/** 审核规则仓储实现。 */
@Repository
public class MybatisRuleRepository implements RuleRepository {

    private final ReviewRuleMapper mapper;

    public MybatisRuleRepository(ReviewRuleMapper mapper) {
        this.mapper = mapper;
    }

    @Override
    public List<ReviewRule> findAll() {
        return mapper.selectList(null).stream().map(this::toDomain)
                .sorted(java.util.Comparator.comparing(ReviewRule::getRuleId)).toList();
    }

    @Override
    public List<ReviewRule> findActive() {
        return findAll().stream().filter(ReviewRule::active).toList();
    }

    @Override
    public Optional<ReviewRule> findById(Long ruleId) {
        return Optional.ofNullable(mapper.selectById(ruleId)).map(this::toDomain);
    }

    @Override
    public void insert(ReviewRule rule) {
        mapper.insert(toPO(rule));
    }

    @Override
    public void updateEnabled(ReviewRule rule) {
        mapper.updateById(toPO(rule));
    }

    @Override
    public int maxVersion() {
        return mapper.selectMaxVersion();
    }

    private ReviewRule toDomain(ReviewRulePO po) {
        ReviewRule rule = new ReviewRule(po.ruleId, RuleType.valueOf(po.ruleType), po.expression,
                po.threshold == null ? 0f : po.threshold.floatValue(), po.version);
        if (!Boolean.TRUE.equals(po.enabled)) {
            rule.disable();
        }
        return rule;
    }

    private ReviewRulePO toPO(ReviewRule rule) {
        ReviewRulePO po = new ReviewRulePO();
        po.ruleId = rule.getRuleId();
        po.ruleType = rule.getRuleType().name();
        po.expression = rule.getExpression();
        po.threshold = BigDecimal.valueOf(rule.getThreshold());
        po.version = rule.getVersion();
        po.enabled = rule.isEnabled();
        return po;
    }
}
