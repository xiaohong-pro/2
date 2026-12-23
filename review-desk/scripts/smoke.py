#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""ReviewDesk 内容审核台 · 端到端冒烟脚本（只依赖 Python 标准库）。

用法：
    python scripts/smoke.py [BASE_URL]
默认 BASE_URL = http://127.0.0.1:8080（先启动服务：java -jar target/review-desk.jar）。

覆盖 16 步：接入 P2 广告转人工 → 接入 P0 涉毒自动拦截 → 接入 P3 正常自动放行 →
按标签筛选 → 查看详情 → 领取 → 驳回 → 发起申诉 → 高级审核员受理 → 终审改判 →
任务终态核对 → 审计哈希链校验 → 统计看板 → 旧版本号 409 →
初审引擎查询与结果 engine 标识 → 近 7 日运行看板聚合。
脚本对 postId 使用随机值、对任务/申诉 ID 动态取值，可在同一服务进程上重复运行。
"""
import json
import random
import sys
import urllib.error
import urllib.parse
import urllib.request

BASE = (sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:8080").rstrip("/") + "/api/v1"
INTERNAL_TOKEN = "campus-circle-internal-dev"
REVIEWER_A = "2001"      # 张敏 REVIEWER
SENIOR_REVIEWER = "2003"  # 李静 SENIOR_REVIEWER
ADMIN = "2005"           # 赵管理 ADMIN

PASSED = 0
FAILED = 0


def call(method, path, body=None, user=None, internal=False):
    """发请求并返回 (HTTP 状态码, 解析后的 JSON dict)。"""
    data = None if body is None else json.dumps(body, ensure_ascii=False).encode("utf-8")
    req = urllib.request.Request(BASE + path, data=data, method=method)
    if body is not None:
        req.add_header("Content-Type", "application/json; charset=utf-8")
    if user is not None:
        req.add_header("X-User-Id", user)
    if internal:
        req.add_header("X-Internal-Token", INTERNAL_TOKEN)
    try:
        with urllib.request.urlopen(req, timeout=15) as resp:
            raw = resp.read().decode("utf-8")
            return resp.status, (json.loads(raw) if raw else {})
    except urllib.error.HTTPError as err:
        raw = err.read().decode("utf-8")
        return err.code, (json.loads(raw) if raw else {})


def check(step, title, ok, detail=""):
    global PASSED, FAILED
    if ok:
        PASSED += 1
        print("  [PASS] %s %s %s" % (step, title, ("- " + detail) if detail else ""))
    else:
        FAILED += 1
        print("  [FAIL] %s %s %s" % (step, title, ("- " + detail) if detail else ""))


def intake(post_id, content):
    return call("POST", "/internal/tasks", {
        "postId": post_id, "authorId": post_id + 10000, "contentType": "TEXT",
        "content": content, "contentVersion": 1,
    }, internal=True)


def main():
    base_post = random.randint(100000, 800000)
    print("目标服务：%s（postId 随机段 %d）\n" % (BASE, base_post))

    # 1. 接入 P2 广告引流内容 → 转人工
    status, r = intake(base_post + 1, "加微信 abc12345 领取免费学习资料，先到先得")
    task_id = r.get("taskId")
    check("01", "接入 P2 广告内容 → 待人工复审",
          status == 201 and r.get("status") == "PENDING_MANUAL" and r.get("riskLevel") == "P2"
          and str(r.get("fallbackReason", "")).startswith("AI_MANUAL") and r.get("version") == 0,
          "HTTP %s taskId=%s status=%s risk=%s fallback=%s" % (status, task_id, r.get("status"),
                                                              r.get("riskLevel"), r.get("fallbackReason")))
    if task_id is None:
        print("接入失败，后续步骤无法继续，请确认服务已启动且未被 simulate-timeout 影响。")
        return 1

    # 2. 接入 P0 涉毒内容 → 自动拦截且隐藏
    status, r = intake(base_post + 2, "出冰毒 私聊报价 同城可送")
    check("02", "接入 P0 涉毒内容 → 自动 BLOCK",
          status == 201 and r.get("status") == "RESOLVED" and r.get("riskLevel") == "P0"
          and r.get("aiVerdict") == "BLOCK",
          "taskId=%s status=%s aiVerdict=%s" % (r.get("taskId"), r.get("status"), r.get("aiVerdict")))

    # 3. 接入 P3 正常内容 → 自动放行
    status, r = intake(base_post + 3, "今天图书馆人好多，找个一起自习的同学，二楼靠窗")
    check("03", "接入 P3 正常内容 → 自动 PASS",
          status == 201 and r.get("status") == "RESOLVED" and r.get("riskLevel") == "P3"
          and r.get("aiVerdict") == "PASS",
          "taskId=%s status=%s aiVerdict=%s" % (r.get("taskId"), r.get("status"), r.get("aiVerdict")))

    # 4. 按标签筛选待人工队列
    q = urllib.parse.urlencode({"label": "广告引流", "status": "PENDING_MANUAL", "page": 1, "size": 100})
    status, r = call("GET", "/review/tasks?" + q, user=REVIEWER_A)
    ids = [item.get("taskId") for item in r.get("items", [])]
    check("04", "按标签「广告引流」筛选待审列表", status == 200 and task_id in ids,
          "total=%s 命中任务=%s" % (r.get("total"), task_id in ids))

    # 5. 查看任务详情
    status, detail = call("GET", "/review/tasks/%s" % task_id, user=REVIEWER_A)
    ai = detail.get("aiResult") or {}
    labels = [lbl.get("name") for lbl in ai.get("labels", [])]
    check("05", "任务详情含 AI 证据与乐观锁版本",
          status == 200 and detail.get("version") == 0 and "广告引流" in labels and ai.get("confidence") == 0.92
          and (detail.get("snapshot") or {}).get("contentHash"),
          "version=%s labels=%s confidence=%s" % (detail.get("version"), labels, ai.get("confidence")))

    # 6. 领取任务
    status, r = call("POST", "/review/tasks/%s/claim" % task_id, {"expectedVersion": 0}, user=REVIEWER_A)
    check("06", "张敏领取任务 → IN_REVIEW，版本 +1",
          status == 200 and r.get("status") == "IN_REVIEW" and r.get("lockVersion") == 1
          and r.get("assigneeId") == 2001,
          "status=%s lockVersion=%s assignee=%s" % (r.get("status"), r.get("lockVersion"), r.get("assigneeId")))

    # 7. 提交处置：驳回
    status, r = call("POST", "/review/tasks/%s/actions" % task_id, {
        "action": "REJECT", "reason": "正文含微信号引流，违反社区广告规范", "expectedVersion": 1,
    }, user=REVIEWER_A)
    record_id = r.get("recordId")
    check("07", "提交驳回（理由 ≥10 字）→ RESOLVED，版本再 +1",
          status == 200 and r.get("status") == "RESOLVED" and r.get("action") == "REJECT"
          and r.get("lockVersion") == 2 and record_id is not None,
          "recordId=%s status=%s lockVersion=%s" % (record_id, r.get("status"), r.get("lockVersion")))

    # 8. 发起申诉
    status, r = call("POST", "/appeals", {
        "postId": base_post + 1, "reason": "这是我自己的学习资料分享，不是广告",
    }, user=REVIEWER_A)
    appeal_id = r.get("appealId")
    check("08", "发起申诉 → SUBMITTED（首次 201）",
          status == 201 and r.get("status") == "SUBMITTED" and r.get("duplicate") is False and appeal_id is not None,
          "HTTP %s appealId=%s status=%s statusLabel=%s" % (status, appeal_id, r.get("status"), r.get("statusLabel")))
    if appeal_id is None:
        return 1

    # 9. 高级审核员受理（原审核员 2001 回避，由 2003 受理）
    status, r = call("POST", "/appeals/%s/claim" % appeal_id, {}, user=SENIOR_REVIEWER)
    check("09", "李静受理申诉 → REVIEWING",
          status == 200 and r.get("status") == "REVIEWING" and r.get("handlerId") == 2003,
          "status=%s handlerId=%s" % (r.get("status"), r.get("handlerId")))

    # 10. 终审改判（必须给 lawBasis）
    status, r = call("POST", "/appeals/%s/finalize" % appeal_id, {
        "conclusion": "REVOKED",
        "lawBasis": "《校园圈社区公约》第 5 条：非商业目的的学习资料分享不构成广告引流",
    }, user=SENIOR_REVIEWER)
    check("10", "终审改判 REVOKED（附 lawBasis）→ 撤销原判",
          status == 200 and r.get("status") == "REVOKED" and r.get("statusLabel") == "撤销原判",
          "status=%s statusLabel=%s" % (r.get("status"), r.get("statusLabel")))

    # 11. 任务应进入 FINAL 且帖子恢复可见
    status, detail = call("GET", "/review/tasks/%s" % task_id, user=REVIEWER_A)
    task = detail.get("task") or {}
    post = detail.get("post") or {}
    check("11", "终审后任务 FINAL，帖子恢复可见",
          status == 200 and task.get("status") == "FINAL" and post.get("visible") is True,
          "task.status=%s post.visible=%s" % (task.get("status"), post.get("visible")))

    # 12. 审计哈希链全链校验
    status, r = call("GET", "/audit/verify", user=ADMIN)
    check("12", "审计哈希链校验通过",
          status == 200 and r.get("valid") is True and (r.get("checkedCount") or 0) >= 13,
          "valid=%s checkedCount=%s reason=%s" % (r.get("valid"), r.get("checkedCount"), r.get("reason")))

    # 13. 统计看板
    status, r = call("GET", "/stats/overview", user=ADMIN)
    by_risk = r.get("tasksByRiskLevel") or {}
    check("13", "统计看板口径正确（P0/P2/P3 各 1，降级 1，申诉 1）",
          status == 200 and (r.get("totalTasks") or 0) >= 3 and (r.get("fallbackTasks") or 0) >= 1
          and (r.get("totalAppeals") or 0) >= 1 and by_risk.get("P0", 0) >= 1 and by_risk.get("P2", 0) >= 1
          and by_risk.get("P3", 0) >= 1,
          "totalTasks=%s byRisk=%s fallback=%s fallbackRate=%s appeals=%s" % (
              r.get("totalTasks"), by_risk, r.get("fallbackTasks"), r.get("fallbackRate"), r.get("totalAppeals")))

    # 14. 过期版本号提交 → 409
    status, r = call("POST", "/review/tasks/%s/actions" % task_id, {
        "action": "REJECT", "reason": "使用过期版本号再次提交应被拒绝", "expectedVersion": 0,
    }, user=REVIEWER_A)
    check("14", "过期 expectedVersion 提交 → 409 乐观锁冲突",
          status == 409 and r.get("code") == "CONFLICT",
          "HTTP %s code=%s message=%s" % (status, r.get("code"), r.get("message")))

    # 15. v1.3.0：当前初审引擎信息与结果中的引擎标识
    status, eng = call("GET", "/models/engine", user=ADMIN)
    status2, detail2 = call("GET", "/review/tasks/%s" % task_id, user=REVIEWER_A)
    engine_of_task = (detail2.get("aiResult") or {}).get("engine")
    check("15", "初审引擎可查询且结果落库 engine 标识",
          status == 200 and bool(eng.get("provider")) and eng.get("timeoutMs") == 800
          and status2 == 200 and engine_of_task in ("LEXICON", "LLM", "LEXICON_FALLBACK"),
          "provider=%s timeoutMs=%s task.engine=%s" % (eng.get("provider"), eng.get("timeoutMs"), engine_of_task))

    # 16. v1.3.0：近 7 日运行看板
    status, dash = call("GET", "/stats/dashboard", user=ADMIN)
    days = dash.get("days") or []
    engines = dash.get("engines") or {}
    verdicts = dash.get("verdicts") or {}
    check("16", "近 7 日看板聚合（趋势 7 点 / 引擎 / 判定）",
          status == 200 and len(days) == 7 and sum(engines.values()) >= 1
          and verdicts.get("MANUAL", 0) >= 1 and isinstance(dash.get("reviewerLoad"), list),
          "days=%s engines=%s verdicts=%s" % (len(days), engines, verdicts))

    print("\n结果：PASS %d / FAIL %d" % (PASSED, FAILED))
    return 0 if FAILED == 0 else 1


if __name__ == "__main__":
    sys.exit(main())
