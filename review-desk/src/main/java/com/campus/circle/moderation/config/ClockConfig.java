package com.campus.circle.moderation.config;

import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

import java.time.Clock;

/**
 * 统一时钟来源：业务取时间一律经 {@link Clock}，测试可替换为固定时钟验证 4 小时升级、7 日申诉窗等时限规则。
 */
@Configuration
public class ClockConfig {

    @Bean
    public Clock clock() {
        return Clock.systemDefaultZone();
    }
}
