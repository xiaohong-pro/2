package com.campus.circle.moderation;

import com.campus.circle.moderation.config.ModerationProperties;
import org.mybatis.spring.annotation.MapperScan;
import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.scheduling.annotation.EnableScheduling;

/**
 * 校园圈系统 · 内容审核台服务入口。
 *
 * <p>模块分层：interfaces（REST）→ application（用例编排）→ domain（领域模型，纯 Java）← infrastructure（持久化/模型网关/事件）。</p>
 */
@SpringBootApplication
@EnableScheduling
@EnableConfigurationProperties(ModerationProperties.class)
@MapperScan("com.campus.circle.moderation.infrastructure.persistence.mapper")
public class ReviewDeskApplication {

    public static void main(String[] args) {
        SpringApplication.run(ReviewDeskApplication.class, args);
    }
}
