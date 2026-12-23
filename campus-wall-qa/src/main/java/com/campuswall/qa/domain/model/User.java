package com.campuswall.qa.domain.model;

/**
 * 用户（领域实体）。
 * 对应类图 图 12：User -- 属性 userId / nickname / role，方法 login()。
 * 对应数据字典：user_id String(16)，学号 / 工号。
 */
public class User {

    private String userId;
    private String nickname;
    private Role role;

    public User() {
    }

    public User(String userId, String nickname, Role role) {
        this.userId = userId;
        this.nickname = nickname;
        this.role = role;
    }

    /**
     * 身份校验并签发会话令牌。
     * 对应加工 P1 身份与会话管理（输入令牌 / 会话请求，输出用户上下文）。
     */
    public Token login() {
        // TODO P1：校验学号 / 工号与校园墙主系统（E5）的登录态，签发有效期令牌
        return new Token("TODO-TOKEN", userId, java.time.LocalDateTime.now().plusHours(2));
    }

    public String getUserId() {
        return userId;
    }

    public void setUserId(String userId) {
        this.userId = userId;
    }

    public String getNickname() {
        return nickname;
    }

    public void setNickname(String nickname) {
        this.nickname = nickname;
    }

    public Role getRole() {
        return role;
    }

    public void setRole(Role role) {
        this.role = role;
    }
}
