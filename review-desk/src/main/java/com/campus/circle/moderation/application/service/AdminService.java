package com.campus.circle.moderation.application.service;

import com.campus.circle.moderation.application.exception.BadRequestException;
import com.campus.circle.moderation.application.exception.NotFoundException;
import com.campus.circle.moderation.application.port.out.IdGenerator;
import com.campus.circle.moderation.application.port.out.ModelRepository;
import com.campus.circle.moderation.application.port.out.RuleRepository;
import com.campus.circle.moderation.config.ModerationProperties;
import com.campus.circle.moderation.domain.enums.ModelStatus;
import com.campus.circle.moderation.domain.enums.RuleType;
import com.campus.circle.moderation.domain.model.ModelVersion;
import com.campus.circle.moderation.domain.model.ReviewRule;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.net.URI;
import java.util.List;
import java.util.Locale;

/**
 * 规则配置与模型版本管理（平台管理员）：新增/启停规则、切换模型版本状态；全部操作写审计。
 */
@Service
public class AdminService {

    private final RuleRepository ruleRepository;
    private final ModelRepository modelRepository;
    private final ActorService actorService;
    private final AuditService auditService;
    private final IdGenerator idGenerator;
    private final ModerationProperties properties;

    public AdminService(RuleRepository ruleRepository, ModelRepository modelRepository,
                        ActorService actorService, AuditService auditService, IdGenerator idGenerator,
                        ModerationProperties properties) {
        this.ruleRepository = ruleRepository;
        this.modelRepository = modelRepository;
        this.actorService = actorService;
        this.auditService = auditService;
        this.idGenerator = idGenerator;
        this.properties = properties;
    }

    @Transactional(readOnly = true)
    public List<ReviewRule> listRules(Long adminId) {
        actorService.requireAdmin(adminId);
        return ruleRepository.findAll();
    }

    @Transactional
    public ReviewRule createRule(Long adminId, RuleType ruleType, String expression, float threshold) {
        actorService.requireAdmin(adminId);
        int version = ruleRepository.maxVersion() + 1;
        long ruleId = idGenerator.next("review_rule");
        ReviewRule rule;
        try {
            rule = new ReviewRule(ruleId, ruleType, expression, threshold, version);
        } catch (IllegalArgumentException e) {
            throw new BadRequestException(e.getMessage());
        }
        ruleRepository.insert(rule);
        auditService.append(AuditService.PLATFORM_TASK_ID, "RULE_CREATED", "ruleId=" + ruleId + ",type=" + ruleType
                + ",version=" + rule.getVersion() + ",threshold=" + threshold
                + ",expressionLength=" + rule.getExpression().length());
        return rule;
    }

    @Transactional
    public ReviewRule toggleRule(Long adminId, Long ruleId, boolean enabled) {
        actorService.requireAdmin(adminId);
        ReviewRule rule = ruleRepository.findById(ruleId)
                .orElseThrow(() -> new NotFoundException("规则不存在：" + ruleId));
        if (enabled) {
            rule.enable();
        } else {
            rule.disable();
        }
        ruleRepository.updateEnabled(rule);
        auditService.append(AuditService.PLATFORM_TASK_ID, "RULE_TOGGLED", "ruleId=" + ruleId + ",enabled=" + enabled);
        return rule;
    }

    @Transactional(readOnly = true)
    public List<ModelVersion> listModels(Long adminId) {
        actorService.requireAdmin(adminId);
        return modelRepository.findAll();
    }

    /** 当前生效的 AI 初审引擎配置（只暴露接口主机与模型名，不返回密钥）。 */
    @Transactional(readOnly = true)
    public AiEngineInfo aiEngine(Long adminId) {
        actorService.requireAdmin(adminId);
        ModerationProperties.Ai ai = properties.getAi();
        String rawProvider = ai.getProvider() == null ? "lexicon" : ai.getProvider().trim().toLowerCase(Locale.ROOT);
        String provider = rawProvider.equals("llm") || rawProvider.equals("auto") ? rawProvider : "lexicon";
        String baseUrl = ai.getLlm().getBaseUrl() == null ? "" : ai.getLlm().getBaseUrl().trim();
        boolean llmConfigured = !baseUrl.isBlank();
        String llmHost = "";
        if (llmConfigured) {
            try {
                URI uri = URI.create(baseUrl);
                llmHost = (uri.getScheme() == null ? "http" : uri.getScheme()) + "://" + (uri.getHost() == null ? "" : uri.getHost())
                        + (uri.getPort() > 0 ? ":" + uri.getPort() : "");
            } catch (IllegalArgumentException e) {
                llmHost = "（地址格式不合法）";
            }
        }
        String description = switch (provider) {
            case "llm" -> "OpenAI 兼容大模型（超时/异常降级转人工）";
            case "auto" -> "大模型优先，超时/异常自动回退词典引擎";
            default -> "内置词典 + 规则引擎（离线可用）";
        };
        return new AiEngineInfo(provider, ai.getLlm().getModel(), llmHost, llmConfigured, ai.getTimeoutMs(),
                ai.getMinConfidence(), description);
    }

    public record AiEngineInfo(String provider, String llmModel, String llmHost, boolean llmConfigured,
                               int timeoutMs, float minConfidence, String description) {
    }

    @Transactional
    public ModelVersion updateModelStatus(Long adminId, String versionId, ModelStatus status) {
        actorService.requireAdmin(adminId);
        if (status == null) {
            throw new BadRequestException("status 不能为空（ONLINE / GRAYSCALE / OFFLINE）");
        }
        ModelVersion current = modelRepository.findById(versionId)
                .orElseThrow(() -> new NotFoundException("模型版本不存在：" + versionId));
        ModelVersion updated = current.withStatus(status);
        modelRepository.updateStatus(updated);
        auditService.append(AuditService.PLATFORM_TASK_ID, "MODEL_STATUS_CHANGED",
                "versionId=" + versionId + "," + current.getStatus() + "->" + status);
        return updated;
    }
}
