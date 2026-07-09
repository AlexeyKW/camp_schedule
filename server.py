#!/usr/bin/env python3
"""Локальный сервер: статика + API для schedule.json."""

import json
import os
import sys
from http.server import HTTPServer, BaseHTTPRequestHandler, SimpleHTTPRequestHandler
from pathlib import Path

ROOT = Path(os.environ.get('SCHEDULE_ROOT', Path(__file__).parent))
DATA_FILE = Path(os.environ.get('SCHEDULE_DATA_FILE', ROOT / 'schedule.json'))
PORT = int(os.environ.get('SCHEDULE_PORT', '8765'))
HOST = os.environ.get('SCHEDULE_HOST', '127.0.0.1')
API_ONLY = os.environ.get('SCHEDULE_API_ONLY', '') == '1'


def default_schedule():
    return {
        'days': [
            {'name': 'Понедельник', 'date': ''},
            {'name': 'Вторник', 'date': ''},
            {'name': 'Среда', 'date': ''},
            {'name': 'Четверг', 'date': ''},
        ],
        'events': [],
    }


def read_schedule():
    if DATA_FILE.exists():
        with open(DATA_FILE, encoding='utf-8') as f:
            return json.load(f)
    data = default_schedule()
    write_schedule(data)
    return data


def write_schedule(data):
    with open(DATA_FILE, 'w', encoding='utf-8') as f:
        json.dump(data, f, ensure_ascii=False, indent=2)
        f.write('\n')


class ApiHandler(BaseHTTPRequestHandler):
    def log_message(self, fmt, *args):
        sys.stderr.write('%s - %s\n' % (self.address_string(), fmt % args))

    def end_headers(self):
        self.send_header('Access-Control-Allow-Origin', '*')
        self.send_header('Access-Control-Allow-Methods', 'GET, PUT, OPTIONS')
        self.send_header('Access-Control-Allow-Headers', 'Content-Type')
        super().end_headers()

    def do_OPTIONS(self):
        if self.path == '/api/schedule':
            self.send_response(204)
            self.end_headers()
        else:
            self.send_error(404)

    def do_GET(self):
        if self.path == '/api/schedule':
            self._send_json(read_schedule())
            return
        self.send_error(404)

    def do_PUT(self):
        if self.path != '/api/schedule':
            self.send_error(404)
            return
        length = int(self.headers.get('Content-Length', 0))
        try:
            data = json.loads(self.rfile.read(length))
            if 'days' not in data or 'events' not in data:
                raise ValueError('Ожидается объект с полями days и events')
            write_schedule(data)
            self._send_json({'ok': True})
        except (json.JSONDecodeError, ValueError) as exc:
            self.send_error(400, str(exc))

    def _send_json(self, obj, status=200):
        body = json.dumps(obj, ensure_ascii=False, indent=2).encode('utf-8')
        self.send_response(status)
        self.send_header('Content-Type', 'application/json; charset=utf-8')
        self.send_header('Content-Length', str(len(body)))
        self.end_headers()
        self.wfile.write(body)


class DevHandler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(ROOT), **kwargs)

    def log_message(self, fmt, *args):
        sys.stderr.write('%s - %s\n' % (self.address_string(), fmt % args))

    def end_headers(self):
        self.send_header('Access-Control-Allow-Origin', '*')
        self.send_header('Access-Control-Allow-Methods', 'GET, PUT, OPTIONS')
        self.send_header('Access-Control-Allow-Headers', 'Content-Type')
        super().end_headers()

    def do_OPTIONS(self):
        self.send_response(204)
        self.end_headers()

    def do_GET(self):
        if self.path == '/api/schedule':
            self._send_json(read_schedule())
            return
        super().do_GET()

    def do_PUT(self):
        if self.path != '/api/schedule':
            self.send_error(404)
            return
        length = int(self.headers.get('Content-Length', 0))
        try:
            data = json.loads(self.rfile.read(length))
            if 'days' not in data or 'events' not in data:
                raise ValueError('Ожидается объект с полями days и events')
            write_schedule(data)
            self._send_json({'ok': True})
        except (json.JSONDecodeError, ValueError) as exc:
            self.send_error(400, str(exc))

    def _send_json(self, obj, status=200):
        body = json.dumps(obj, ensure_ascii=False, indent=2).encode('utf-8')
        self.send_response(status)
        self.send_header('Content-Type', 'application/json; charset=utf-8')
        self.send_header('Content-Length', str(len(body)))
        self.end_headers()
        self.wfile.write(body)


def main():
    DATA_FILE.parent.mkdir(parents=True, exist_ok=True)
    handler = ApiHandler if API_ONLY else DevHandler
    server = HTTPServer((HOST, PORT), handler)
    if API_ONLY:
        print('API: http://%s:%d/api/schedule' % (HOST, PORT))
    else:
        print('Сервер: http://%s:%d/' % (HOST, PORT))
    print('Данные: %s' % DATA_FILE)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print('\nОстановлен')
        server.server_close()


if __name__ == '__main__':
    main()
