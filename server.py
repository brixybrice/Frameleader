"""Frameleader — frameleaders, framelines & sensor coverage. Local Flask server (same pattern as Stills-Manager)."""
from flask import Flask, jsonify, request, send_from_directory
import os, json, re, threading, webbrowser, base64, subprocess, sys

ROOT = os.path.dirname(os.path.abspath(__file__))
app = Flask(__name__, static_folder=None)
app.json.sort_keys = False  # keep spec / preset order from the JSON files

USER_DIR = os.path.join(os.path.expanduser('~'), '.frameleader')
CUSTOM_FILE = os.path.join(USER_DIR, 'custom.json')      # user-added cameras / lenses / outputs
PROJECTS_DIR = os.path.join(USER_DIR, 'projects')         # saved projects (JSON)
PREFS_FILE = os.path.join(USER_DIR, 'settings.json')


def nat_key(s):
    return [int(c) if c.isdigit() else c.lower() for c in re.split(r'(\d+)', s)]


def _read_json(path, default):
    try:
        with open(path, encoding='utf-8') as f:
            return json.load(f)
    except (OSError, ValueError):
        return default


def _write_json(path, data):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    tmp = path + '.tmp'
    with open(tmp, 'w', encoding='utf-8') as f:
        json.dump(data, f, ensure_ascii=False, indent=2)
    os.replace(tmp, path)


def _safe_name(name):
    name = re.sub(r'[^\w\-. ]+', '_', str(name)).strip(' .')
    return name or 'untitled'


# ── Static ────────────────────────────────────────────────────────────────
@app.route('/')
def index():
    return send_from_directory(ROOT, 'index.html')


@app.route('/<path:p>')
def static_files(p):
    if p.split('/')[0] not in ('vendor', 'data') and p not in ('engine.js', 'render.js'):
        return jsonify({'error': 'not found'}), 404
    return send_from_directory(ROOT, p)


@app.route('/api/ping')
def ping():
    return jsonify({'ok': True})


# ── Reference data (built-in + user custom) ───────────────────────────────
@app.route('/api/data')
def get_data():
    base = {k: _read_json(os.path.join(ROOT, 'data', f'{k}.json'), {}).get(k, [])
            for k in ('cameras', 'lenses', 'outputs')}
    custom = _read_json(CUSTOM_FILE, {})
    for k in base:
        for item in custom.get(k, []):
            item['custom'] = True
        base[k] = base[k] + custom.get(k, [])
    base['lensBrands'] = _read_json(os.path.join(ROOT, 'data', 'lenses.json'), {}).get('brands', [])
    return jsonify(base)


@app.route('/api/custom', methods=['GET', 'POST'])
def custom():
    if request.method == 'GET':
        return jsonify(_read_json(CUSTOM_FILE, {}))
    data = request.json or {}
    clean = {k: data.get(k, []) for k in ('cameras', 'lenses', 'outputs')}
    _write_json(CUSTOM_FILE, clean)
    return jsonify({'ok': True})


# ── Prefs ─────────────────────────────────────────────────────────────────
@app.route('/api/prefs', methods=['GET', 'POST'])
def prefs():
    if request.method == 'GET':
        return jsonify(_read_json(PREFS_FILE, {}))
    _write_json(PREFS_FILE, request.json or {})
    return jsonify({'ok': True})


# ── Projects ──────────────────────────────────────────────────────────────
@app.route('/api/projects')
def list_projects():
    os.makedirs(PROJECTS_DIR, exist_ok=True)
    items = []
    for f in sorted(os.listdir(PROJECTS_DIR), key=nat_key):
        if f.endswith('.json'):
            full = os.path.join(PROJECTS_DIR, f)
            items.append({'name': f[:-5], 'mtime': os.path.getmtime(full)})
    items.sort(key=lambda x: -x['mtime'])
    return jsonify(items)


@app.route('/api/projects/<name>', methods=['GET', 'POST', 'DELETE'])
def project(name):
    path = os.path.join(PROJECTS_DIR, _safe_name(name) + '.json')
    if request.method == 'GET':
        if not os.path.exists(path):
            return jsonify({'error': 'not found'}), 404
        return jsonify(_read_json(path, {}))
    if request.method == 'DELETE':
        # move to a trash subfolder rather than hard-deleting
        if os.path.exists(path):
            trash = os.path.join(PROJECTS_DIR, '.trash')
            os.makedirs(trash, exist_ok=True)
            os.replace(path, os.path.join(trash, os.path.basename(path)))
        return jsonify({'ok': True})
    _write_json(path, request.json or {})
    return jsonify({'ok': True, 'name': _safe_name(name)})


# ── Browse filesystem (export folder picker) ──────────────────────────────
@app.route('/api/browse')
def browse():
    path = os.path.abspath(os.path.expanduser(request.args.get('path') or '~'))
    if not os.path.isdir(path):
        path = os.path.dirname(path)
    try:
        dirs = [{'name': n, 'path': os.path.join(path, n)}
                for n in sorted(os.listdir(path), key=nat_key)
                if not n.startswith('.') and os.path.isdir(os.path.join(path, n))]
        parent = os.path.dirname(path)
        return jsonify({'path': path, 'parent': parent if parent != path else None, 'dirs': dirs})
    except PermissionError:
        return jsonify({'path': path, 'parent': os.path.dirname(path), 'dirs': [], 'error': 'Permission denied'})


@app.route('/api/mkdir', methods=['POST'])
def mkdir():
    data = request.json or {}
    parent = os.path.abspath(os.path.expanduser(data.get('path', '')))
    name = _safe_name(data.get('name', ''))
    target = os.path.join(parent, name)
    try:
        os.makedirs(target, exist_ok=True)
        return jsonify({'ok': True, 'path': target})
    except OSError as e:
        return jsonify({'error': str(e)}), 500


# ── Save exported file ────────────────────────────────────────────────────
@app.route('/api/save-file', methods=['POST'])
def save_file():
    data = request.json or {}
    dir_path = os.path.abspath(os.path.expanduser(data.get('path', '')))
    filename = os.path.basename(data.get('filename', ''))
    data_uri = data.get('data', '')
    subfolder = _safe_name(data['subfolder']) if data.get('subfolder', '').strip() else ''
    if not data.get('path') or not filename:
        return jsonify({'error': 'Missing path or filename'}), 400
    target = os.path.join(dir_path, subfolder) if subfolder else dir_path
    try:
        os.makedirs(target, exist_ok=True)
        full_path = os.path.join(target, filename)
        raw = base64.b64decode(data_uri.split(',', 1)[1] if ',' in data_uri else data_uri)
        with open(full_path, 'wb') as f:
            f.write(raw)
        return jsonify({'ok': True, 'path': full_path})
    except Exception as e:
        return jsonify({'error': str(e)}), 500


@app.route('/api/choose-folder', methods=['POST'])
def choose_folder():
    """Native macOS Finder folder picker (blocks until the user picks or cancels)."""
    if sys.platform != 'darwin':
        return jsonify({'unsupported': True})
    start = os.path.abspath(os.path.expanduser((request.json or {}).get('path') or '~'))
    while start and not os.path.isdir(start):
        start = os.path.dirname(start)
    esc = lambda v: v.replace('\\', '\\\\').replace('"', '\\"')
    script = ('tell application "Finder"\n activate\n'
              f' set f to choose folder with prompt "Dossier d\'export Frameleader" default location (POSIX file "{esc(start)}")\n'
              'end tell\nreturn POSIX path of f')
    r = subprocess.run(['osascript', '-e', script], capture_output=True, text=True)
    if r.returncode != 0:
        return jsonify({'cancelled': True, 'error': r.stderr.strip()})
    return jsonify({'path': r.stdout.strip().rstrip('/') or '/'})


@app.route('/api/reveal', methods=['POST'])
def reveal():
    path = os.path.abspath(os.path.expanduser((request.json or {}).get('path', '')))
    if not os.path.exists(path):
        return jsonify({'error': 'not found'}), 404
    if sys.platform == 'darwin':
        subprocess.Popen(['open', path])
    return jsonify({'ok': True})


# ── Start ─────────────────────────────────────────────────────────────────
# 5000 = AirPlay Receiver on macOS, 5001 = Stills-Manager.
PORT = int(os.environ.get('FRAMELEADER_PORT', 5003))  # 5002 = TUBE (BrixySuite)


def _open_browser():
    import time
    time.sleep(0.9)
    webbrowser.open(f'http://127.0.0.1:{PORT}')


if __name__ == '__main__':
    print(f'\n  Frameleader → http://127.0.0.1:{PORT}\n  Ctrl+C to stop\n')
    if not os.environ.get('FRAMELEADER_NO_BROWSER'):
        threading.Thread(target=_open_browser, daemon=True).start()
    app.run(host='127.0.0.1', port=PORT, debug=False)
