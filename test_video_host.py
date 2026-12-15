# Run: python3 -I test_video_host.py
import sys, pathlib
sys.dont_write_bytecode = True  # Chrome refuses to load an extension folder containing __pycache__
sys.path.insert(0, str(pathlib.Path(__file__).parent))
from video_host import valid_url, command, download

assert valid_url('https://www.youtube.com/watch?v=x')
assert valid_url('http://x.com/a/status/1')
for bad in ['javascript:alert(1)', 'file:///etc/passwd', 'blob:https://x.com/1', 'https://', '', None, 1, 'h' * 5000]:
    assert not valid_url(bad), bad
assert download({'url': 'file:///etc/passwd'}) == {'error': 'URL tidak valid'}
assert download('https://x.com') == {'error': 'URL tidak valid'}
cmd = command('yt-dlp', '--exec=rm -rf ~', '/tmp')
assert cmd[-2:] == ['--', '--exec=rm -rf ~'], 'URL must follow --'
print('PASS')
