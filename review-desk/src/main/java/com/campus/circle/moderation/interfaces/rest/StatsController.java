package com.campus.circle.moderation.interfaces.rest;

import com.campus.circle.moderation.application.service.StatsService;
import com.campus.circle.moderation.application.service.StatsService.Dashboard;
import com.campus.circle.moderation.application.service.StatsService.Overview;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/** 统计看板接口（平台管理员）：/api/v1/stats/overview。 */
@RestController
@RequestMapping("/api/v1/stats")
public class StatsController {

    private final StatsService statsService;

    public StatsController(StatsService statsService) {
        this.statsService = statsService;
    }

    @GetMapping("/overview")
    public Overview overview(@RequestHeader("X-User-Id") Long userId) {
        return statsService.overview(userId);
    }

    /** 近 7 日运行看板：趋势、判定/引擎/动作分布与审核员工作量（仅平台管理员）。 */
    @GetMapping("/dashboard")
    public Dashboard dashboard(@RequestHeader("X-User-Id") Long userId) {
        return statsService.dashboard(userId);
    }
}
