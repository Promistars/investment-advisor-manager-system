#!/usr/bin/env python3
"""Read or restart only the IAMS fetch service in local Supervisor."""
import argparse
import sys
import xmlrpc.client

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('action', choices=['status', 'restart'])
parser.add_argument('--server-url', default='http://127.0.0.1:9001/RPC2')
args = parser.parse_args()
try:
    server = xmlrpc.client.ServerProxy(args.server_url)
    info = server.supervisor.getProcessInfo('iams-fetch')
    if args.action == 'restart':
        if info['statename'] not in ('STOPPED', 'EXITED', 'FATAL'):
            try:
                server.supervisor.stopProcess('iams-fetch', True)
            except xmlrpc.client.Fault as error:
                if error.faultCode != 70:
                    raise
        server.supervisor.startProcess('iams-fetch', True)
        info = server.supervisor.getProcessInfo('iams-fetch')
    print('iams-fetch:', info['statename'], 'PID', info['pid'])
    raise SystemExit(0 if info['statename'] == 'RUNNING' else 1)
except (OSError, xmlrpc.client.Error) as error:
    print('IAMS fetch service unavailable:', str(error), file=sys.stderr)
    raise SystemExit(1)
