#!/usr/bin/env python3
"""主系统（校园论坛）接收审核台 webhook 事件的本地演示服务器。

用法（服务启动后另开一个终端）：
    python scripts/webhook-receiver.py                 # 监听 127.0.0.1:8099
    python scripts/webhook-receiver.py --port 8099 --token group-forum-webhook-token

然后用下面的参数启动审核台：
    java -jar target/review-desk.jar --server.port=8080 \
      --moderation.outbox.webhook-url=http://127.0.0.1:8099/moderation/events \
      --moderation.outbox.webhook-token=group-forum-webhook-token

每收到一个事件，终端打印一行：topic / eventId / payload（JSON），并按 HTTP 200 应答。
主系统真实实现时只需：校验 X-Webhook-Token、按 eventId 去重、按 topic 更新帖子状态、返回 2xx。
仅标准库，无需安装依赖。
"""
import argparse
import json
import sys
from datetime import datetime
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path


def build_handler(expected_token, log_file):
    class Handler(BaseHTTPRequestHandler):
        server_version = "CampusForumWebhookReceiver/1.0"

        def _send(self, status, body):
            data = json.dumps(body, ensure_ascii=False).encode("utf-8")
            self.send_response(status)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)

        def do_POST(self):
            if self.path.split("?", 1)[0] != "/moderation/events":
                self._send(404, {"error": "not found"})
                return
            if expected_token and self.headers.get("X-Webhook-Token", "") != expected_token:
                self._send(401, {"error": "invalid webhook token"})
                return
            length = int(self.headers.get("Content-Length", "0") or 0)
            raw = self.rfile.read(length)
            try:
                event = json.loads(raw.decode("utf-8"))
            except Exception as exc:  # noqa: BLE001
                self._send(400, {"error": f"invalid json: {exc}"})
                return

            topic = event.get("topic", "?")
            event_id = event.get("eventId", "?")
            payload = event.get("payload", {})
            stamp = datetime.now().strftime("%H:%M:%S")
            print(f"[{stamp}] 收到事件 topic={topic} eventId={event_id}")
            print("  payload:", json.dumps(payload, ensure_ascii=False))
            sys.stdout.flush()

            if log_file:
                line = json.dumps(event, ensure_ascii=False)
                with open(log_file, "a", encoding="utf-8") as fp:
                    fp.write(line + "\n")

            self._send(200, {"received": True, "eventId": event_id})

        def log_message(self, fmt, *args):  # 静默默认访问日志，保持终端整洁
            return

    return Handler


def main():
    parser = argparse.ArgumentParser(description="审核台 webhook 事件接收演示服务器")
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", type=int, default=8099)
    parser.add_argument("--token", default="", help="与 moderation.outbox.webhook-token 保持一致；留空则不校验")
    parser.add_argument("--log-file", default="", help="可选：把收到的事件 JSONL 追加写入文件")
    args = parser.parse_args()

    log_file = str(Path(args.log_file).resolve()) if args.log_file else ""
    server = ThreadingHTTPServer((args.host, args.port), build_handler(args.token, log_file))
    print(f"主系统 webhook 接收器已启动: http://{args.host}:{args.port}/moderation/events")
    print("等待审核台推送事件（Ctrl+C 停止）...")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\n已停止")
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
