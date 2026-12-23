package com.campuswall.qa.api.http;

import com.campuswall.qa.api.contract.IQAService;
import com.campuswall.qa.api.controller.FeedbackController;
import com.campuswall.qa.api.controller.OpsController;
import com.campuswall.qa.api.controller.QaController;
import com.campuswall.qa.api.dto.AnswerResp;
import com.campuswall.qa.api.dto.ApiResponse;
import com.campuswall.qa.api.dto.FeedbackReq;
import com.campuswall.qa.api.dto.QuestionReq;
import com.campuswall.qa.domain.model.FeedbackType;
import com.campuswall.qa.domain.model.IntentType;

import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;

import java.io.IOException;
import java.io.OutputStream;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.Executors;
import java.util.function.Consumer;

/**
 * 零第三方依赖的 HTTP 服务器。
 * 使用 JDK 内置 com.sun.net.httpserver.HttpServer 暴露 REST + SSE 接口，
 * 对应设计说明书 4.4 API 契约表。
 */
public class QaHttpServer {

    private final QaController qaController;
    private final FeedbackController feedbackController;
    private final OpsController opsController;
    private final int port;
    private HttpServer server;

    /** 内置单页控制台：无外部 CDN / 字体依赖，直接打开即可试问答。 */
    private static final String INDEX_HTML = """
            <!DOCTYPE html>
            <html lang="zh-CN">
            <head>
            <meta charset="UTF-8">
            <meta name="viewport" content="width=device-width,initial-scale=1">
            <title>校园墙 AI 智能问答</title>
            <style>
            :root{--bg:#0f1420;--card:#1a2233;--line:#2a3550;--fg:#e8eefc;--muted:#8fa3c8;--accent:#4c8dff}
            *{box-sizing:border-box}
            body{margin:0;font-family:system-ui,"Microsoft YaHei",sans-serif;background:var(--bg);color:var(--fg)}
            .wrap{max-width:760px;margin:0 auto;padding:28px 18px 60px}
            h1{font-size:20px;margin:0 0 4px}
            .sub{color:var(--muted);font-size:13px;margin-bottom:20px;line-height:1.6}
            .panel{background:var(--card);border:1px solid var(--line);border-radius:12px;padding:16px}
            .row{display:flex;gap:10px}
            input{flex:1;background:#101728;border:1px solid var(--line);color:var(--fg);border-radius:8px;
            padding:11px 12px;font-size:14px;outline:none}
            input:focus{border-color:var(--accent)}
            button{background:var(--accent);color:#fff;border:0;border-radius:8px;padding:11px 18px;
            font-size:14px;cursor:pointer}
            button:disabled{opacity:.55;cursor:not-allowed}
            .chips{display:flex;flex-wrap:wrap;gap:8px;margin-top:12px}
            .chip{background:#101728;border:1px solid var(--line);color:var(--muted);border-radius:999px;
            padding:6px 12px;font-size:12px;cursor:pointer}
            .chip:hover{border-color:var(--accent);color:var(--fg)}
            .answer{margin-top:18px;display:none}
            .badges{display:flex;gap:8px;margin-bottom:10px;flex-wrap:wrap}
            .badge{font-size:12px;padding:3px 9px;border-radius:999px;border:1px solid var(--line)}
            .b-fact{color:#6ee7a8;border-color:#2f6b4b;background:#12301f}
            .b-other{color:var(--muted)}
            .b-warn{color:#ffcf6b;border-color:#6b5526;background:#2e2412}
            .text{line-height:1.75;font-size:15px;white-space:pre-wrap}
            .text.err{color:#ff8f8f}
            .cites{margin-top:14px;border-top:1px dashed var(--line);padding-top:12px;display:none}
            .cites h3{font-size:13px;color:var(--muted);margin:0 0 8px}
            .cite{font-size:13px;padding:8px 10px;background:#101728;border-radius:8px;margin-bottom:6px}
            .cite a{color:#7fb0ff;text-decoration:none}
            .score{color:var(--muted);font-size:12px;margin-left:6px}
            .foot{margin-top:18px;color:var(--muted);font-size:12px}
            .foot a{color:var(--muted)}
            </style>
            </head>
            <body>
            <div class="wrap">
              <h1>校园墙 AI 智能问答</h1>
              <div class="sub">基于校园墙公开内容检索 + 引用标注 · 未命中时自动兜底并沉淀给运营</div>
              <div class="panel">
                <div class="row">
                  <input id="q" placeholder="例如：图书馆今天几点关门？" autocomplete="off">
                  <button id="send">提问</button>
                </div>
                <div class="chips" id="chips"></div>
              </div>
              <div class="answer" id="answer">
                <div class="badges" id="badges"></div>
                <div class="text" id="text"></div>
                <div class="cites" id="cites"></div>
              </div>
              <div class="foot">
                接口：<a href="/api/health" target="_blank">/api/health</a> ·
                <a href="/api/admin/statistics" target="_blank">/api/admin/statistics</a> ·
                <a href="/api/qa/hot" target="_blank">/api/qa/hot</a>
              </div>
            </div>
            <script>
            var PRESETS = ['图书馆今天几点关门？', '食堂几点开门？', '校园卡丢了去哪里补办？', '火星上有没有外星人？'];
            var seq = 0;
            var input = document.getElementById('q');
            var btn = document.getElementById('send');
            PRESETS.forEach(function (p) {
              var el = document.createElement('span');
              el.className = 'chip';
              el.textContent = p;
              el.onclick = function () { input.value = p; ask(); };
              document.getElementById('chips').appendChild(el);
            });
            btn.onclick = ask;
            input.addEventListener('keydown', function (e) {
              if (e.key === 'Enter') { ask(); }
            });
            async function ask() {
              var text = input.value.trim();
              if (!text) { return; }
              btn.disabled = true;
              document.getElementById('answer').style.display = 'block';
              document.getElementById('badges').innerHTML = '';
              var t = document.getElementById('text');
              t.className = 'text';
              t.textContent = '检索中…';
              document.getElementById('cites').style.display = 'none';
              try {
                var resp = await fetch('/api/qa/ask', {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json; charset=utf-8' },
                  body: JSON.stringify({ sessionId: 'web-' + seq, userId: 'web-user', questionText: text })
                });
                seq = seq + 1;
                var json = await resp.json();
                render(json.data);
              } catch (err) {
                t.className = 'text err';
                t.textContent = '请求失败：' + err;
              } finally {
                btn.disabled = false;
              }
            }
            function addBadge(cls, label) {
              var b = document.createElement('span');
              b.className = 'badge ' + cls;
              b.textContent = label;
              document.getElementById('badges').appendChild(b);
            }
            function render(data) {
              if (!data) { return; }
              var intent = data.intentType || 'OTHER';
              addBadge(intent === 'FACT' ? 'b-fact' : 'b-other', '意图 ' + intent);
              if (data.isFallback) {
                addBadge('b-warn', data.auditStatus === 'REJECT' ? '已拦截' : '兜底回答');
              }
              if (data.latencyMs !== null && data.latencyMs !== undefined) {
                addBadge('b-other', data.latencyMs + ' ms');
              }
              document.getElementById('text').textContent = data.answerText || '';
              var cites = document.getElementById('cites');
              cites.innerHTML = '';
              var list = data.citationList || [];
              if (list.length === 0) { return; }
              cites.style.display = 'block';
              var h = document.createElement('h3');
              h.textContent = '引用出处（' + list.length + '）';
              cites.appendChild(h);
              list.forEach(function (c) {
                var div = document.createElement('div');
                div.className = 'cite';
                var a = document.createElement('a');
                a.href = c.postUrl || '#';
                a.target = '_blank';
                a.textContent = c.postId || c.docId || 'post';
                div.appendChild(a);
                if (c.score !== null && c.score !== undefined) {
                  var s = document.createElement('span');
                  s.className = 'score';
                  s.textContent = Number(c.score).toFixed(3);
                  div.appendChild(s);
                }
                cites.appendChild(div);
              });
            }
            </script>
            </body>
            </html>
            """;

    public QaHttpServer(QaController qaController, FeedbackController feedbackController,
                        OpsController opsController, int port) {
        this.qaController = qaController;
        this.feedbackController = feedbackController;
        this.opsController = opsController;
        this.port = port;
    }

    /** 启动 HTTP 服务器。 */
    public void start() throws IOException {
        server = HttpServer.create(new InetSocketAddress(port), 0);
        server.setExecutor(Executors.newFixedThreadPool(8));

        server.createContext("/api/qa/ask", this::handleAsk);
        server.createContext("/api/qa/stream", this::handleStream);
        server.createContext("/api/qa/hot", this::handleHot);
        server.createContext("/api/feedback", this::handleFeedback);
        server.createContext("/api/admin/reindex", this::handleReindex);
        server.createContext("/api/admin/unsolved", this::handleUnsolved);
        server.createContext("/api/admin/statistics", this::handleStatistics);
        server.createContext("/api/health", this::handleHealth);
        // 根路径兜底上下文："/" 同时承接未注册路径（最长前缀匹配优先命中上面的具体路径）
        server.createContext("/", this::handleRoot);

        server.start();
        // 启动日志由调用方（QaApplication）输出，此处不使用 System.out（CS-13）
    }

    public void stop() {
        if (server != null) {
            server.stop(0);
        }
    }

    private void handleAsk(HttpExchange exchange) throws IOException {
        if (!"POST".equals(exchange.getRequestMethod())) {
            sendJson(exchange, 405, ApiResponse.error(405, "Method Not Allowed"));
            return;
        }
        try {
            String body = readBody(exchange);
            QuestionReq req = parseQuestionReq(body);
            AnswerResp resp = qaController.ask(req);
            sendJson(exchange, 200, ApiResponse.ok(resp));
        } catch (Exception ex) {
            sendJson(exchange, 400, ApiResponse.error(400, ex.getMessage()));
        }
    }

    private void handleStream(HttpExchange exchange) throws IOException {
        if (!"GET".equals(exchange.getRequestMethod())) {
            sendJson(exchange, 405, ApiResponse.error(405, "Method Not Allowed"));
            return;
        }
        Map<String, String> params = parseQuery(exchange.getRequestURI().getRawQuery());
        String sessionId = params.getOrDefault("sessionId", "s-http-" + System.currentTimeMillis());
        String userId = params.getOrDefault("userId", "http-user");
        String question = params.getOrDefault("questionText", "");

        exchange.getResponseHeaders().set("Content-Type", "text/event-stream; charset=UTF-8");
        exchange.getResponseHeaders().set("Cache-Control", "no-cache");
        exchange.getResponseHeaders().set("Connection", "keep-alive");
        exchange.sendResponseHeaders(200, 0);

        QuestionReq req = new QuestionReq(sessionId, userId, question, List.of(), System.currentTimeMillis(), Map.of());
        StringBuilder full = new StringBuilder();
        Consumer<String> tokenSink = token -> {
            full.append(token);
            writeSse(exchange, "token", token);
        };
        Consumer<AnswerResp> onDone = resp -> writeSse(exchange, "done", answerToJson(resp));
        qaController.askStream(req, tokenSink, onDone);

        exchange.getResponseBody().close();
    }

    private void handleHot(HttpExchange exchange) throws IOException {
        if (!"GET".equals(exchange.getRequestMethod())) {
            sendJson(exchange, 405, ApiResponse.error(405, "Method Not Allowed"));
            return;
        }
        List<String> hot = List.of(
                "图书馆今天几点关门？",
                "校园卡丢了去哪里补办？",
                "食堂几点开门？",
                "宿舍几点熄灯？",
                "怎么预约体育馆？"
        );
        sendJson(exchange, 200, ApiResponse.ok(hot));
    }

    private void handleFeedback(HttpExchange exchange) throws IOException {
        if (!"POST".equals(exchange.getRequestMethod())) {
            sendJson(exchange, 405, ApiResponse.error(405, "Method Not Allowed"));
            return;
        }
        try {
            String body = readBody(exchange);
            FeedbackReq req = parseFeedbackReq(body);
            feedbackController.submit(req);
            sendJson(exchange, 200, ApiResponse.ok(null));
        } catch (Exception ex) {
            sendJson(exchange, 400, ApiResponse.error(400, ex.getMessage()));
        }
    }

    private void handleReindex(HttpExchange exchange) throws IOException {
        if (!"POST".equals(exchange.getRequestMethod())) {
            sendJson(exchange, 405, ApiResponse.error(405, "Method Not Allowed"));
            return;
        }
        String result = opsController.reindex();
        sendJson(exchange, 200, ApiResponse.ok(result));
    }

    private void handleUnsolved(HttpExchange exchange) throws IOException {
        if ("GET".equals(exchange.getRequestMethod())) {
            Map<String, String> params = parseQuery(exchange.getRequestURI().getRawQuery());
            int page = Integer.parseInt(params.getOrDefault("page", "1"));
            int size = Integer.parseInt(params.getOrDefault("size", "20"));
            var list = opsController.listUnsolved(page, size);
            sendJson(exchange, 200, ApiResponse.ok(list));
        } else if ("POST".equals(exchange.getRequestMethod())) {
            Map<String, String> params = parseQuery(exchange.getRequestURI().getRawQuery());
            String feedbackId = params.get("feedbackId");
            String status = params.getOrDefault("status", "RESOLVED");
            boolean ok = opsController.handleUnsolved(feedbackId, status);
            sendJson(exchange, 200, ApiResponse.ok(ok));
        } else {
            sendJson(exchange, 405, ApiResponse.error(405, "Method Not Allowed"));
        }
    }

    private void handleStatistics(HttpExchange exchange) throws IOException {
        if (!"GET".equals(exchange.getRequestMethod())) {
            sendJson(exchange, 405, ApiResponse.error(405, "Method Not Allowed"));
            return;
        }
        Map<String, Object> stats = opsController.statistics();
        sendJson(exchange, 200, ApiResponse.ok(stats));
    }

    private void handleHealth(HttpExchange exchange) throws IOException {
        sendJson(exchange, 200, ApiResponse.ok(Map.of("status", "UP", "service", "campus-wall-qa")));
    }

    /** 根路径：内置单页问答控制台（零依赖、可离线打开）；其余未注册路径返回 404。 */
    private void handleRoot(HttpExchange exchange) throws IOException {
        String path = exchange.getRequestURI().getPath();
        if (!"/".equals(path) && !"/index.html".equals(path)) {
            sendJson(exchange, 404, ApiResponse.error(404, "Not Found: " + path));
            return;
        }
        if (!"GET".equals(exchange.getRequestMethod())) {
            sendJson(exchange, 405, ApiResponse.error(405, "Method Not Allowed"));
            return;
        }
        byte[] body = INDEX_HTML.getBytes(StandardCharsets.UTF_8);
        exchange.getResponseHeaders().set("Content-Type", "text/html; charset=UTF-8");
        exchange.sendResponseHeaders(200, body.length);
        try (OutputStream os = exchange.getResponseBody()) {
            os.write(body);
        }
    }

    // ---------- 辅助方法 ----------

    private String readBody(HttpExchange exchange) throws IOException {
        return new String(exchange.getRequestBody().readAllBytes(), StandardCharsets.UTF_8);
    }

    private void sendJson(HttpExchange exchange, int status, Object data) throws IOException {
        String json = JsonWriter.write(data);
        byte[] bytes = json.getBytes(StandardCharsets.UTF_8);
        exchange.getResponseHeaders().set("Content-Type", "application/json; charset=UTF-8");
        exchange.getResponseHeaders().set("Access-Control-Allow-Origin", "*");
        exchange.sendResponseHeaders(status, bytes.length);
        try (OutputStream os = exchange.getResponseBody()) {
            os.write(bytes);
        }
    }

    private void writeSse(HttpExchange exchange, String event, String data) {
        try {
            String msg = "event: " + event + "\ndata: " + data.replace("\n", "\\n") + "\n\n";
            exchange.getResponseBody().write(msg.getBytes(StandardCharsets.UTF_8));
            exchange.getResponseBody().flush();
        } catch (IOException ignored) {
            // 客户端断开时忽略
        }
    }

    private Map<String, String> parseQuery(String query) {
        Map<String, String> map = new HashMap<>();
        if (query == null || query.isEmpty()) {
            return map;
        }
        for (String pair : query.split("&")) {
            int eq = pair.indexOf('=');
            if (eq > 0) {
                String key = urlDecode(pair.substring(0, eq));
                String val = urlDecode(pair.substring(eq + 1));
                map.put(key, val);
            }
        }
        return map;
    }

    private String urlDecode(String s) {
        try {
            return java.net.URLDecoder.decode(s, StandardCharsets.UTF_8);
        } catch (Exception e) {
            return s;
        }
    }

    private QuestionReq parseQuestionReq(String json) {
        String sessionId = JsonWriter.getString(json, "sessionId", "s-" + System.currentTimeMillis());
        String userId = JsonWriter.getString(json, "userId", "anonymous");
        String questionText = JsonWriter.getString(json, "questionText", "");
        return new QuestionReq(sessionId, userId, questionText, List.of(), System.currentTimeMillis(), Map.of());
    }

    private FeedbackReq parseFeedbackReq(String json) {
        String msgId = JsonWriter.getString(json, "msgId", "");
        String typeStr = JsonWriter.getString(json, "type", "LIKE");
        Integer rating = JsonWriter.getInt(json, "rating", 1);
        String comment = JsonWriter.getString(json, "comment", null);
        FeedbackType type;
        try {
            type = FeedbackType.valueOf(typeStr);
        } catch (Exception e) {
            type = FeedbackType.LIKE;
        }
        return new FeedbackReq(msgId, type, rating, comment);
    }

    private String answerToJson(AnswerResp resp) {
        return JsonWriter.write(resp);
    }
}
