package com.campuswall.qa.api.dto;

/**
 * 引用条目 DTO（数据结构 Citation：doc_id + post_id + post_url + title + snippet + score）。
 * 前端渲染「引用卡片」用，对应顺序图消息 13「渲染回答与引用」。
 */
public record CitationDto(
        String docId,
        String postId,
        String postUrl,
        String title,
        String snippet,
        Float score) {
}
