#!/usr/bin/env python3
import json
import time
import threading
from http.server import HTTPServer, BaseHTTPRequestHandler
from urllib.parse import urlparse, parse_qs
from datetime import datetime, timedelta

devices = {}
device_history = {}
control_history = []
automation_rules = []
alerts = []
device_online_status = {}

DEVICE_TYPES = {
    'light': {'status': {'on': False, 'brightness': 100, 'color_temp': 4000}},
    'ac': {'status': {'on': False, 'mode': 'cool', 'temperature': 24}},
    'socket': {'status': {'on': False, 'power': 0}},
    'sensor': {'status': {'temperature': 25, 'humidity': 50}, 'readonly': True},
    'camera': {'status': {'on': False, 'recording': False}},
    'curtain': {'status': {'position': 0}}
}


def evaluate_rules_async(device_id, new_state):
    for rule in automation_rules:
        if not rule.get('enabled'):
            continue
        condition = rule.get('condition', {})
        if condition.get('device_id') != device_id:
            continue
        field = condition.get('field')
        operator = condition.get('operator')
        value = condition.get('value')
        
        if field not in new_state:
            continue
        
        actual = new_state[field]
        triggered = False
        
        if operator == '>':
            triggered = actual > value
        elif operator == '<':
            triggered = actual < value
        elif operator == '==':
            triggered = actual == value
        elif operator == '>=':
            triggered = actual >= value
        elif operator == '<=':
            triggered = actual <= value
        
        if triggered:
            action = rule.get('action', {})
            target_device_id = action.get('device_id')
            if target_device_id in devices:
                target = devices[target_device_id]
                if not DEVICE_TYPES[target['type']].get('readonly'):
                    target['status'].update(action.get('command', {}))
                    rule['last_triggered'] = datetime.now().isoformat()

SCENES = {
    'home': {
        'name': '回家模式',
        'actions': [
            {'type': 'light', 'control': {'on': True, 'brightness': 80, 'color_temp': 4000}},
            {'type': 'curtain', 'control': {'position': 100}},
            {'type': 'ac', 'control': {'on': True, 'mode': 'cool', 'temperature': 26}}
        ]
    },
    'sleep': {
        'name': '睡眠模式',
        'actions': [
            {'type': 'light', 'control': {'on': False}},
            {'type': 'curtain', 'control': {'position': 0}},
            {'type': 'ac', 'control': {'on': True, 'mode': 'cool', 'temperature': 27}}
        ]
    }
}


class SmartHomeHandler(BaseHTTPRequestHandler):
    def send_json(self, data, status=200):
        self.send_response(status)
        self.send_header('Content-Type', 'application/json')
        self.send_header('Access-Control-Allow-Origin', '*')
        self.send_header('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS')
        self.send_header('Access-Control-Allow-Headers', 'Content-Type')
        self.end_headers()
        self.wfile.write(json.dumps(data, ensure_ascii=False).encode())

    def do_OPTIONS(self):
        self.send_json({'message': 'OK'})

    def do_GET(self):
        parsed = urlparse(self.path)
        path = parsed.path

        if path == '/':
            self.serve_file('index.html', 'text/html')
        elif path == '/style.css':
            self.serve_file('style.css', 'text/css')
        elif path == '/app.js':
            self.serve_file('app.js', 'application/javascript')
        elif path == '/api/devices':
            now = datetime.now()
            devices_with_status = []
            for device in devices.values():
                device_id = device['id']
                last_seen = datetime.fromtimestamp(device['last_seen'])
                is_online = (now - last_seen).seconds < 60
                was_online = device_online_status.get(device_id, True)
                
                if was_online and not is_online:
                    alerts.insert(0, {
                        'type': 'offline',
                        'device_id': device_id,
                        'device_name': device['name'],
                        'message': '设备离线',
                        'time': now.isoformat(),
                        'level': 'error'
                    })
                
                device_online_status[device_id] = is_online
                
                device_copy = device.copy()
                device_copy['online'] = is_online
                devices_with_status.append(device_copy)
            self.send_json(devices_with_status)
        elif path.startswith('/api/devices/') and path.endswith('/history'):
            device_id = path.split('/')[3]
            self.send_json(device_history.get(device_id, []))
        elif path == '/api/rules':
            self.send_json(automation_rules)
        elif path == '/api/scenes':
            self.send_json(SCENES)
        elif path == '/api/alerts':
            self.send_json(alerts)
        elif path == '/api/control-history':
            self.send_json(control_history)
        else:
            self.send_json({'error': 'Not found', 'path': path}, 404)

    def serve_file(self, filename, content_type):
        try:
            with open(filename, 'r', encoding='utf-8') as f:
                content = f.read()
            self.send_response(200)
            self.send_header('Content-Type', content_type)
            self.end_headers()
            self.wfile.write(content.encode())
        except:
            self.send_json({'error': 'File not found'}, 404)

    def do_POST(self):
        parsed = urlparse(self.path)
        path = parsed.path

        content_length = int(self.headers.get('Content-Length', 0))
        body = self.rfile.read(content_length).decode()
        data = json.loads(body) if body else {}

        if path == '/api/devices':
            device_id = data.get('id')
            if device_id in devices:
                self.send_json({'error': 'Device already exists'}, 400)
                return
            device_type = data.get('type')
            if device_type not in DEVICE_TYPES:
                self.send_json({'error': 'Invalid device type'}, 400)
                return
            
            default_status = DEVICE_TYPES[device_type]['status'].copy()
            devices[device_id] = {
                'id': device_id,
                'name': data.get('name'),
                'type': device_type,
                'status': default_status,
                'last_seen': time.time(),
                'online': True
            }
            device_history[device_id] = []
            self.send_json(devices[device_id])
        
        elif path.startswith('/api/devices/') and path.endswith('/state'):
            device_id = path.split('/')[3]
            if device_id not in devices:
                self.send_json({'error': 'Device not found'}, 404)
                return
            device = devices[device_id]
            
            now = datetime.now()
            last_seen_time = datetime.fromtimestamp(device['last_seen'])
            was_online = (now - last_seen_time).seconds < 60
            
            device['status'].update(data)
            device['last_seen'] = time.time()
            
            if not was_online:
                alerts.insert(0, {
                    'type': 'online',
                    'device_id': device_id,
                    'device_name': device['name'],
                    'message': '设备恢复在线',
                    'time': now.isoformat(),
                    'level': 'info'
                })
            
            if device['type'] == 'sensor':
                history = device_history.get(device_id, [])
                one_minute_ago = now - timedelta(minutes=1)
                
                last_record = None
                for record in reversed(history):
                    record_time = datetime.fromisoformat(record['time'])
                    if record_time > one_minute_ago:
                        last_record = record
                        break
                
                if last_record:
                    last_record['data']['temperature'] = (
                        last_record['data']['temperature'] + data.get('temperature', last_record['data']['temperature'])
                    ) / 2
                    last_record['data']['humidity'] = (
                        last_record['data']['humidity'] + data.get('humidity', last_record['data']['humidity'])
                    ) / 2
                    last_record['time'] = now.isoformat()
                else:
                    history_entry = {
                        'time': now.isoformat(),
                        'data': data.copy()
                    }
                    history.append(history_entry)
                    device_history[device_id] = history
                
                cutoff = now - timedelta(hours=24)
                device_history[device_id] = [
                    h for h in device_history[device_id]
                    if datetime.fromisoformat(h['time']) > cutoff
                ]
                
                self.check_sensor_alerts(device_id)
            
            new_state = device['status'].copy()
            threading.Thread(target=evaluate_rules_async, args=(device_id, new_state), daemon=True).start()
            
            self.send_json({'message': 'State updated'})
        
        elif path.startswith('/api/devices/') and path.endswith('/control'):
            device_id = path.split('/')[3]
            if device_id not in devices:
                self.send_json({'error': 'Device not found'}, 404)
                return
            device = devices[device_id]
            if DEVICE_TYPES[device['type']].get('readonly'):
                self.send_json({'error': 'Device is readonly'}, 400)
                return
            
            device['status'].update(data)
            control_history.insert(0, {
                'device_id': device_id,
                'device_name': device['name'],
                'command': data,
                'time': datetime.now().isoformat()
            })
            if len(control_history) > 100:
                control_history.pop()
            self.send_json({'message': 'Control sent'})
        
        elif path == '/api/rules':
            rule_id = len(automation_rules) + 1
            data['id'] = rule_id
            data['enabled'] = True
            automation_rules.append(data)
            self.send_json(data)
        
        elif path.startswith('/api/scenes/') and path.endswith('/execute'):
            scene_id = path.split('/')[3]
            if scene_id not in SCENES:
                self.send_json({'error': 'Scene not found'}, 404)
                return
            scene = SCENES[scene_id]
            executed = []
            for action in scene['actions']:
                for device_id, device in devices.items():
                    if device['type'] == action['type']:
                        if not DEVICE_TYPES[device['type']].get('readonly'):
                            device['status'].update(action['control'])
                            executed.append(device_id)
            self.send_json({'executed': executed})
        
        else:
            self.send_json({'error': 'Not found'}, 404)

    def do_DELETE(self):
        parsed = urlparse(self.path)
        path = parsed.path

        if path.startswith('/api/devices/'):
            device_id = path.split('/')[3]
            if device_id in devices:
                del devices[device_id]
                if device_id in device_history:
                    del device_history[device_id]
                self.send_json({'message': 'Device deleted'})
            else:
                self.send_json({'error': 'Device not found'}, 404)
        
        elif path.startswith('/api/rules/'):
            rule_id = int(path.split('/')[3])
            global automation_rules
            automation_rules = [r for r in automation_rules if r['id'] != rule_id]
            self.send_json({'message': 'Rule deleted'})
        
        else:
            self.send_json({'error': 'Not found'}, 404)

    def check_sensor_alerts(self, device_id):
        device = devices[device_id]
        if device['type'] != 'sensor':
            return
        temp = device['status'].get('temperature', 0)
        humidity = device['status'].get('humidity', 0)
        
        if temp > 35:
            alerts.insert(0, {
                'type': 'temperature',
                'device_id': device_id,
                'device_name': device['name'],
                'message': f'温度过高: {temp}°C',
                'time': datetime.now().isoformat(),
                'level': 'warning'
            })
        if temp < 10:
            alerts.insert(0, {
                'type': 'temperature',
                'device_id': device_id,
                'device_name': device['name'],
                'message': f'温度过低: {temp}°C',
                'time': datetime.now().isoformat(),
                'level': 'warning'
            })
        if humidity > 80:
            alerts.insert(0, {
                'type': 'humidity',
                'device_id': device_id,
                'device_name': device['name'],
                'message': f'湿度过高: {humidity}%',
                'time': datetime.now().isoformat(),
                'level': 'warning'
            })
        if len(alerts) > 50:
            alerts.pop()


def log_message(self, format, *args):
    pass


BaseHTTPRequestHandler.log_message = log_message


def run_server():
    server = HTTPServer(('localhost', 8088), SmartHomeHandler)
    print('Smart Home Control Center running at http://localhost:8088')
    server.serve_forever()


if __name__ == '__main__':
    run_server()
