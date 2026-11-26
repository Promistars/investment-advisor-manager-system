#!/usr/bin/env python3
"""Provision IAMS users and manage client report grants from the server."""
from argparse import ArgumentParser
from getpass import getpass
import os
from pathlib import Path
import sqlite3
import sys

ROOT = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(ROOT), str(ROOT / 'backend')]
os.chdir(ROOT)

import db_manager as db
from app.core.security import hash_password
from app.demo import DEMO_USERNAME
from app.services.auth_store import initialize_auth


def user_by_name(conn, name):
    row = conn.execute('SELECT id, role FROM users WHERE username = ?', (name,)).fetchone()
    if name == DEMO_USERNAME or not row:
        raise ValueError('No matching IAMS user.')
    return row


def manage_access():
    parser = ArgumentParser(description=__doc__)
    actions = parser.add_subparsers(dest='action', required=True)
    for action in ('promote-admin', 'create-client'):
        actions.add_parser(action).add_argument('username')
    for action in ('grant-report', 'revoke-report'):
        command = actions.add_parser(action)
        command.add_argument('client')
        command.add_argument('owner')
        command.add_argument('account')
    args = parser.parse_args()
    db.init_db()
    initialize_auth()

    if args.action == 'create-client':
        if not args.username.strip() or len(args.username) > 256 or args.username == DEMO_USERNAME:
            parser.error('Invalid client username.')
        password = getpass('Client password: ')
        if not 12 <= len(password) <= 1024 or password != getpass('Confirm password: '):
            parser.error('Passwords must match and contain at least 12 characters.')
        try:
            with db.get_conn() as conn:
                conn.execute(
                    "INSERT INTO users (username, password, password_hash) VALUES (?, '', ?)",
                    (args.username, hash_password(password)),
                )
        except sqlite3.IntegrityError:
            parser.error('Username already exists.')
        print('Client created.')
        return

    try:
        with db.get_conn() as conn:
            conn.execute('BEGIN IMMEDIATE')
            if args.action == 'promote-admin':
                user_id, role = user_by_name(conn, args.username)
                if role != 'admin':
                    conn.execute("UPDATE users SET role = 'admin' WHERE id = ?", (user_id,))
                    conn.execute('DELETE FROM login_sessions WHERE user_id = ?', (user_id,))
            else:
                client_id, role = user_by_name(conn, args.client)
                owner_id, owner_role = user_by_name(conn, args.owner)
                if role != 'client' or owner_role != 'admin':
                    raise ValueError('A report must belong to an administrator and be shared with a client.')
                row = conn.execute(
                    "SELECT id FROM accounts WHERE user_id = ? AND account_name = ? AND account_kind = 'managed'",
                    (owner_id, args.account),
                ).fetchone()
                if not row:
                    raise ValueError('No matching managed account.')
                if args.action == 'grant-report':
                    conn.execute('INSERT OR IGNORE INTO client_report_grants VALUES (?, ?)', (client_id, row[0]))
                else:
                    conn.execute('DELETE FROM client_report_grants WHERE client_id = ? AND account_id = ?', (client_id, row[0]))
    except ValueError as error:
        parser.error(str(error))
    print('Access updated.')


if __name__ == '__main__':
    manage_access()
