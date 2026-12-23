package com.campus.circle.moderation.interfaces.rest.dto;

import java.util.List;

/** 内嵌审核工作台的身份接口响应体。 */
public final class AuthDtos {

    private AuthDtos() {
    }

    public record AccountResponse(Long reviewerId, String name, String role, String roleLabel,
                                  boolean online, int workload) {
    }

    public record AccountsResponse(boolean enabled, List<AccountResponse> accounts) {
    }

    public record MeResponse(Long reviewerId, String name, String role, String roleLabel,
                             boolean online, int workload) {
    }
}
