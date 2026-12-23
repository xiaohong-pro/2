package com.campus.circle.moderation.config;

import com.campus.circle.moderation.domain.enums.RiskLevel;
import org.springframework.boot.context.properties.ConfigurationProperties;

import java.util.ArrayList;
import java.util.List;

/**
 * 审核台运行参数（application.yml 前缀 moderation）。
 */
@ConfigurationProperties(prefix = "moderation")
public class ModerationProperties {

    /** 主系统推送任务时携带的内部调用令牌（X-Internal-Token）。 */
    private String internalToken = "campus-circle-internal-dev";
    private final Ai ai = new Ai();
    private final Sla sla = new Sla();
    private final Scheduler scheduler = new Scheduler();
    private final Cors cors = new Cors();
    /** 是否打印演示用提示信息。 */
    private boolean demoHint = true;
    /**
     * 内嵌审核工作台是否提供「账号列表」供切换身份（GET /api/v1/auth/accounts）。
     * 正式接入统一身份认证后置为 false，页面将只接受手工输入 X-User-Id。
     */
    private boolean demoLoginEnabled = true;

    /** 跨域配置（主系统前端独立域名直连审核台接口时需要；默认关闭）。 */
    public static class Cors {
        private List<String> allowedOriginPatterns = new ArrayList<>();

        public List<String> getAllowedOriginPatterns() {
            return allowedOriginPatterns;
        }

        public void setAllowedOriginPatterns(List<String> allowedOriginPatterns) {
            this.allowedOriginPatterns = allowedOriginPatterns == null ? new ArrayList<>() : allowedOriginPatterns;
        }
    }

    public static class Ai {
        /** 初审引擎：lexicon（内置词典+规则，默认）/ llm（OpenAI 兼容大模型）/ auto（优先 LLM，异常自动回退词典）。 */
        private String provider = "lexicon";
        /** 同步调用模型网关的超时阈值（毫秒）。 */
        private int timeoutMs = 800;
        /** 是否模拟模型超时（演示降级转人工）。 */
        private boolean simulateTimeout = false;
        /** 低于该置信度强制转人工。 */
        private float minConfidence = 0.60f;
        private final Llm llm = new Llm();

        public String getProvider() {
            return provider;
        }

        public void setProvider(String provider) {
            this.provider = provider;
        }

        public Llm getLlm() {
            return llm;
        }

        public int getTimeoutMs() {
            return timeoutMs;
        }

        public void setTimeoutMs(int timeoutMs) {
            this.timeoutMs = timeoutMs;
        }

        public boolean isSimulateTimeout() {
            return simulateTimeout;
        }

        public void setSimulateTimeout(boolean simulateTimeout) {
            this.simulateTimeout = simulateTimeout;
        }

        public float getMinConfidence() {
            return minConfidence;
        }

        public void setMinConfidence(float minConfidence) {
            this.minConfidence = minConfidence;
        }

        /** OpenAI 兼容大模型接口参数（DeepSeek / 通义 / 本地 vLLM 等）。 */
        public static class Llm {
            /** 接口根地址，写到 /v1 为止，例如 https://api.deepseek.com/v1。 */
            private String baseUrl = "";
            private String apiKey = "";
            private String model = "deepseek-chat";

            public String getBaseUrl() {
                return baseUrl;
            }

            public void setBaseUrl(String baseUrl) {
                this.baseUrl = baseUrl;
            }

            public String getApiKey() {
                return apiKey;
            }

            public void setApiKey(String apiKey) {
                this.apiKey = apiKey;
            }

            public String getModel() {
                return model;
            }

            public void setModel(String model) {
                this.model = model;
            }
        }
    }

    public static class Sla {
        private int p0Minutes = 30;
        private int p1Minutes = 120;
        private int p2Minutes = 240;
        private int p3Minutes = 720;

        public int minutesFor(RiskLevel level) {
            if (level == null) {
                return p2Minutes;
            }
            return switch (level) {
                case P0 -> p0Minutes;
                case P1 -> p1Minutes;
                case P2 -> p2Minutes;
                case P3 -> p3Minutes;
            };
        }

        public int getP0Minutes() {
            return p0Minutes;
        }

        public void setP0Minutes(int p0Minutes) {
            this.p0Minutes = p0Minutes;
        }

        public int getP1Minutes() {
            return p1Minutes;
        }

        public void setP1Minutes(int p1Minutes) {
            this.p1Minutes = p1Minutes;
        }

        public int getP2Minutes() {
            return p2Minutes;
        }

        public void setP2Minutes(int p2Minutes) {
            this.p2Minutes = p2Minutes;
        }

        public int getP3Minutes() {
            return p3Minutes;
        }

        public void setP3Minutes(int p3Minutes) {
            this.p3Minutes = p3Minutes;
        }
    }

    public static class Scheduler {
        private boolean enabled = true;
        /** 生命周期巡检间隔（毫秒）。 */
        private long lifecycleIntervalMs = 300000;

        public boolean isEnabled() {
            return enabled;
        }

        public void setEnabled(boolean enabled) {
            this.enabled = enabled;
        }

        public long getLifecycleIntervalMs() {
            return lifecycleIntervalMs;
        }

        public void setLifecycleIntervalMs(long lifecycleIntervalMs) {
            this.lifecycleIntervalMs = lifecycleIntervalMs;
        }
    }

    public String getInternalToken() {
        return internalToken;
    }

    public void setInternalToken(String internalToken) {
        this.internalToken = internalToken;
    }

    public Ai getAi() {
        return ai;
    }

    public Sla getSla() {
        return sla;
    }

    public Scheduler getScheduler() {
        return scheduler;
    }

    public Cors getCors() {
        return cors;
    }

    public boolean isDemoHint() {
        return demoHint;
    }

    public void setDemoHint(boolean demoHint) {
        this.demoHint = demoHint;
    }

    public boolean isDemoLoginEnabled() {
        return demoLoginEnabled;
    }

    public void setDemoLoginEnabled(boolean demoLoginEnabled) {
        this.demoLoginEnabled = demoLoginEnabled;
    }
}
