#!/usr/bin/env python3
"""Install only the IAMS fetch process into an existing Supervisor instance."""
import argparse
from datetime import datetime
from pathlib import Path
import re
import shutil
import time
import xmlrpc.client

ROOT = Path(__file__).resolve().parents[1]
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('--config', type=Path, required=True)
parser.add_argument('--server-url', default='http://127.0.0.1:9001/RPC2')
args = parser.parse_args()
server = xmlrpc.client.ServerProxy(args.server_url)
assert server.supervisor.getState()['statename'] == 'RUNNING'
original = args.config.read_text()
program = (ROOT / 'supervisor/iams-fetch.conf').read_text().replace('@IAMS_ROOT@', str(ROOT))
pattern = r'(?ms)^\[program:iams-fetch\]\s*\n.*?(?=^\[|\Z)'
updated = re.sub(pattern, lambda _: program + '\n', original) if re.search(pattern, original) else original.rstrip() + '\n\n' + program
if updated != original:
    backup = ROOT / '.cache/auto_fetch/deploy' / ('supervisord_' + datetime.now().strftime('%Y%m%d_%H%M%S') + '.conf')
    backup.parent.mkdir(parents=True, exist_ok=True)
    shutil.copy2(args.config, backup)
    args.config.write_text(updated)
try:
    added, changed, _ = server.supervisor.reloadConfig()[0]
except Exception:
    if updated != original:
        args.config.write_text(original)
    raise
if 'iams-fetch' in changed:
    try:
        server.supervisor.stopProcess('iams-fetch', True)
    except xmlrpc.client.Fault as error:
        if error.faultCode != 70:  # NOT_RUNNING
            raise
    server.supervisor.removeProcessGroup('iams-fetch')
    server.supervisor.addProcessGroup('iams-fetch')
elif 'iams-fetch' in added:
    server.supervisor.addProcessGroup('iams-fetch')
else:
    info = server.supervisor.getProcessInfo('iams-fetch')
    if info['statename'] != 'RUNNING':
        server.supervisor.startProcess('iams-fetch', False)
for _ in range(40):
    info = server.supervisor.getProcessInfo('iams-fetch')
    if info['statename'] == 'RUNNING':
        print('IAMS auto scheduler:', info['statename'], 'PID', info['pid'])
        break
    if info['statename'] in ('FATAL', 'BACKOFF'):
        raise RuntimeError('Fetch scheduler failed to start: ' + info['spawnerr'])
    time.sleep(0.25)
else:
    raise RuntimeError('Fetch scheduler did not become RUNNING')
