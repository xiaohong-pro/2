package com.campuswall.qa.domain.model;

/**
 * 反馈记录。
 * 对应类图 图 12：Feedback 属性 feedbackId / msgId / rating / comment；关联 Answer * —— 1 Feedback。
 * 对应数据流 F16 反馈 / 未解决记录、数据存储 D5 反馈与未解决问答。
 * 对应用例 UC-03 评价回答。
 */
public class Feedback {

    private String feedbackId;
    private String msgId;
    /** 评分：LIKE = 1，DISLIKE = -1，纠错可为空。 */
    private Integer rating;
    private String comment;
    /** 反馈类型（数据字典 feedback_type），类图外按数据字典补充。 */
    private FeedbackType type;

    public Feedback() {
    }

    public Feedback(String feedbackId, String msgId, FeedbackType type, Integer rating, String comment) {
        this.feedbackId = feedbackId;
        this.msgId = msgId;
        this.type = type;
        this.rating = rating;
        this.comment = comment;
    }

    public String getFeedbackId() {
        return feedbackId;
    }

    public void setFeedbackId(String feedbackId) {
        this.feedbackId = feedbackId;
    }

    public String getMsgId() {
        return msgId;
    }

    public void setMsgId(String msgId) {
        this.msgId = msgId;
    }

    public Integer getRating() {
        return rating;
    }

    public void setRating(Integer rating) {
        this.rating = rating;
    }

    public String getComment() {
        return comment;
    }

    public void setComment(String comment) {
        this.comment = comment;
    }

    public FeedbackType getType() {
        return type;
    }

    public void setType(FeedbackType type) {
        this.type = type;
    }
}
