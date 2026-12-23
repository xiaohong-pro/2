package com.campus.circle.moderation.config;

import org.springframework.context.annotation.Configuration;
import org.springframework.web.servlet.config.annotation.CorsRegistry;
import org.springframework.web.servlet.config.annotation.WebMvcConfigurer;

import java.util.List;

/**
 * 可选跨域配置：仅当 {@code moderation.cors.allowed-origin-patterns} 非空时对 {@code /api/**} 放开。
 * <p>独立部署审核台且主系统前端（如 Vite 5173 / 主系统域名）直连接口时需要；
 * 若前端经统一网关代理或与审核台同域部署，则保持默认关闭即可。</p>
 */
@Configuration
public class CorsConfig implements WebMvcConfigurer {

    private final ModerationProperties properties;

    public CorsConfig(ModerationProperties properties) {
        this.properties = properties;
    }

    @Override
    public void addCorsMappings(CorsRegistry registry) {
        List<String> patterns = properties.getCors().getAllowedOriginPatterns();
        if (patterns == null || patterns.isEmpty()) {
            return;
        }
        registry.addMapping("/api/**")
                .allowedOriginPatterns(patterns.toArray(String[]::new))
                .allowedMethods("GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS")
                .allowedHeaders("*")
                .exposedHeaders("Location")
                .allowCredentials(true)
                .maxAge(3600);
    }
}
