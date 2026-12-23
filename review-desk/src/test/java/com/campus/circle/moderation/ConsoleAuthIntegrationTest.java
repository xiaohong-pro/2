package com.campus.circle.moderation;

import com.fasterxml.jackson.databind.JsonNode;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpMethod;
import org.springframework.test.web.servlet.MvcResult;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;

/** 内嵌审核工作台：身份辅助接口与静态资源可用性。 */
class ConsoleAuthIntegrationTest extends IntegrationTestSupport {

    @Test
    @DisplayName("GET /auth/accounts 返回 5 个种子账号与角色标签")
    void accountsListsSeededReviewers() throws Exception {
        MvcResult result = mockMvc.perform(get("/api/v1/auth/accounts")).andReturn();
        assertThat(result.getResponse().getStatus()).isEqualTo(200);
        JsonNode body = objectMapper.readTree(utf8(result.getResponse()));
        assertThat(body.path("enabled").asBoolean()).isTrue();
        assertThat(body.path("accounts")).hasSize(5);
        JsonNode first = body.path("accounts").get(0);
        assertThat(first.path("reviewerId").asLong()).isEqualTo(2001L);
        assertThat(first.path("name").asText()).isEqualTo("张敏");
        assertThat(first.path("roleLabel").asText()).isEqualTo("初审审核员");
        JsonNode last = body.path("accounts").get(4);
        assertThat(last.path("role").asText()).isEqualTo("ADMIN");
        assertThat(last.path("roleLabel").asText()).isEqualTo("平台管理员");
    }

    @Test
    @DisplayName("GET /auth/me 返回当前 X-User-Id 对应审核员，未登记用户返回 401")
    void meResolvesCurrentReviewer() throws Exception {
        JsonNode me = json(call(HttpMethod.GET, "/api/v1/auth/me", SENIOR_LI, null, 200));
        assertThat(me.path("name").asText()).isEqualTo("李静");
        assertThat(me.path("role").asText()).isEqualTo("SENIOR_REVIEWER");
        assertThat(me.path("roleLabel").asText()).isEqualTo("复核审核员");

        call(HttpMethod.GET, "/api/v1/auth/me", 9999L, null, 401);
        call(HttpMethod.GET, "/api/v1/auth/me", null, null, 401);
    }

    @Test
    @DisplayName("内嵌审核台静态页面随服务一起提供")
    void staticConsoleAssetsAreServed() throws Exception {
        MvcResult page = mockMvc.perform(get("/index.html")).andReturn();
        assertThat(page.getResponse().getStatus()).isEqualTo(200);
        String html = utf8(page.getResponse());
        assertThat(html).contains("审核台", "app.js", "style.css");

        MvcResult js = mockMvc.perform(get("/app.js")).andReturn();
        assertThat(js.getResponse().getStatus()).isEqualTo(200);
        assertThat(utf8(js.getResponse())).contains("/review/tasks", "/appeals", "/audit/verify");

        MvcResult css = mockMvc.perform(get("/style.css")).andReturn();
        assertThat(css.getResponse().getStatus()).isEqualTo(200);
    }
}
