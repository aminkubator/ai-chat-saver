#!/usr/bin/env python3
"""Native messaging host for AI Chat Saver: downloads one video URL with yt-dlp into the Downloads folder.

Install once:  python3 video_host.py install <extension-id>
Chrome starts it for each "Simpan video" click; it is only reachable from the extension ID given at install.
"""
import json, os, shutil, struct, subprocess, sys
from pathlib import Path
from urllib.parse import urlsplit

NAME = 'com.ai_chat_saver.video'
BROWSERS = ['google-chrome', 'chromium', 'BraveSoftware/Brave-Browser', 'BraveSoftware/Brave-Origin', 'BraveSoftware/Brave-Origin-Nightly']


def valid_url(url):
    if not isinstance(url, str) or len(url) > 4096: return False
    u = urlsplit(url)
    return u.scheme in ('http', 'https') and bool(u.hostname)


def command(ytdlp, url, folder):
    return [ytdlp, '--no-playlist', '-P', str(folder), '-o', '%(title).150B [%(id)s].%(ext)s',
            '-S', 'res,ext:mp4:m4a', '--merge-output-format', 'mp4',
            '--js-runtimes', 'node',  # YouTube needs a JS runtime; Node is enough when Deno is missing
            '--print', 'after_move:filepath', '--', url]  # '--': the URL can never be read as an option


def downloads_dir():
    try:
        out = subprocess.run(['xdg-user-dir', 'DOWNLOAD'], capture_output=True, text=True).stdout.strip()
        if out and out != str(Path.home()): return Path(out)
    except OSError: pass
    return Path.home() / 'Downloads'


def download(msg):
    url = msg.get('url') if isinstance(msg, dict) else None
    if not valid_url(url): return {'error': 'URL tidak valid'}
    # Chrome starts hosts with a bare PATH: also look in ~/.local/bin, for yt-dlp and its JS runtime (deno).
    os.environ['PATH'] = os.environ.get('PATH', '') + os.pathsep + str(Path.home() / '.local/bin')
    ytdlp = shutil.which('yt-dlp')
    if not ytdlp: return {'error': 'yt-dlp belum terpasang (pipx install yt-dlp)'}
    # stdin/stdout are the channel to Chrome: yt-dlp must never touch them.
    r = subprocess.run(command(ytdlp, url, downloads_dir()), stdin=subprocess.DEVNULL, capture_output=True, text=True)
    if r.returncode: return {'error': (r.stderr.strip().splitlines() or ['yt-dlp gagal'])[-1][:300]}
    return {'file': (r.stdout.strip().splitlines() or [''])[-1]}


def serve():
    raw = sys.stdin.buffer.read(4)
    if len(raw) < 4: return
    size = struct.unpack('=I', raw)[0]
    if size > 65536: return  # a URL message is tiny; refuse anything else
    try: reply = download(json.loads(sys.stdin.buffer.read(size)))
    except Exception as e: reply = {'error': str(e)[:300]}
    data = json.dumps(reply).encode()
    sys.stdout.buffer.write(struct.pack('=I', len(data)) + data)
    sys.stdout.buffer.flush()


def install(ext_id):
    if len(ext_id) != 32 or not set(ext_id) <= set('abcdefghijklmnop'):
        sys.exit('ID ekstensi tidak valid (32 huruf a-p, lihat chrome://extensions)')
    host = Path(__file__).resolve()
    host.chmod(0o755)
    manifest = {'name': NAME, 'description': 'AI Chat Saver video download (yt-dlp)', 'path': str(host),
                'type': 'stdio', 'allowed_origins': [f'chrome-extension://{ext_id}/']}
    for b in BROWSERS:
        root = Path.home() / '.config' / b
        if not root.is_dir(): continue
        hosts = root / 'NativeMessagingHosts'
        hosts.mkdir(exist_ok=True)
        (hosts / f'{NAME}.json').write_text(json.dumps(manifest, indent=2))
        print('terpasang untuk', b)


if __name__ == '__main__':
    if sys.argv[1:2] == ['install'] and len(sys.argv) == 3: install(sys.argv[2])
    else: serve()  # Chrome passes the caller's origin as argv[1]
