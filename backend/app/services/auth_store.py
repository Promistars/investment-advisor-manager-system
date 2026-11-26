from hashlib import sha256
from secrets import token_urlsafe
from time import time

import db_manager as db
from app.core.security import hash_password, verify_password
from app.demo import DEMO_USERNAME

SESSION_SECONDS = 8 * 60 * 60
REMEMBER_SECONDS = 30 * 24 * 60 * 60
_DUMMY_PASSWORD = hash_password(token_urlsafe(32))


def initialize_auth():
    with db.get_conn() as conn:
        conn.execute('BEGIN IMMEDIATE')
        conn.execute('PRAGMA secure_delete = ON')
        columns = {row[1] for row in conn.execute('PRAGMA table_info(users)')}
        if 'role' not in columns:
            conn.execute("ALTER TABLE users ADD COLUMN role TEXT NOT NULL DEFAULT 'client'")
        if 'password_hash' not in columns:
            conn.execute("ALTER TABLE users ADD COLUMN password_hash TEXT NOT NULL DEFAULT ''")
        for user_id, username, password in conn.execute(
            "SELECT id, username, password FROM users WHERE password_hash = ''"
        ).fetchall():
            credential = token_urlsafe(32) if username == DEMO_USERNAME else password
            conn.execute(
                "UPDATE users SET password_hash = ?, password = '' WHERE id = ?",
                (hash_password(credential), user_id),
            )
        conn.execute("""
            CREATE TABLE IF NOT EXISTS login_sessions (
                token_hash TEXT PRIMARY KEY,
                user_id INTEGER NOT NULL REFERENCES users(id),
                expires INTEGER NOT NULL,
                remembered INTEGER NOT NULL
            )
        """)
        conn.execute("""
            CREATE TABLE IF NOT EXISTS client_report_grants (
                client_id INTEGER NOT NULL REFERENCES users(id),
                account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
                PRIMARY KEY (client_id, account_id)
            )
        """)
        conn.execute("""
            CREATE TABLE IF NOT EXISTS shared_client_reports (
                account_id INTEGER PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
                token_hash TEXT UNIQUE NOT NULL,
                encrypted_token BLOB
            )
        """)
        share_columns = {row[1] for row in conn.execute('PRAGMA table_info(shared_client_reports)')}
        if 'encrypted_token' not in share_columns:
            conn.execute('ALTER TABLE shared_client_reports ADD COLUMN encrypted_token BLOB')
        conn.execute(
            'CREATE INDEX IF NOT EXISTS idx_login_sessions_user ON login_sessions(user_id)'
        )


def role_for(username: str) -> str | None:
    if username == DEMO_USERNAME:
        return 'demo'
    with db.get_conn() as conn:
        row = conn.execute('SELECT role FROM users WHERE username = ?', (username,)).fetchone()
    return row[0] if row else None


def _token_hash(token: str) -> str:
    return sha256(token.encode()).hexdigest()


def authenticated_password_hash(username: str, password: str) -> str | None:
    with db.get_conn() as conn:
        row = conn.execute(
            'SELECT password_hash FROM users WHERE username = ?', (username,)
        ).fetchone()
    valid = verify_password(password, row[0] if row else _DUMMY_PASSWORD)
    return row[0] if row and valid and username != DEMO_USERNAME else None


def start_session(
    username: str,
    remember: bool,
    previous_token: str | None,
    *,
    password_hash: str | None = None,
) -> tuple[str, int | None] | None:
    token = token_urlsafe(32)
    now = int(time())
    with db.get_conn() as conn:
        conn.execute('BEGIN IMMEDIATE')
        row = conn.execute(
            'SELECT id, role, password_hash FROM users WHERE username = ?', (username,)
        ).fetchone()
        if not row or (username != DEMO_USERNAME and row[2] != password_hash):
            return None
        user_id, role, _ = row
        remembered = remember and role == 'admin' and username != DEMO_USERNAME
        expires_in = REMEMBER_SECONDS if remembered else SESSION_SECONDS
        conn.execute('DELETE FROM login_sessions WHERE expires <= ?', (now,))
        if previous_token:
            conn.execute('DELETE FROM login_sessions WHERE token_hash = ?', (_token_hash(previous_token),))
        conn.execute(
            'INSERT INTO login_sessions VALUES (?, ?, ?, ?)',
            (_token_hash(token), user_id, now + expires_in, remembered),
        )
    return token, expires_in if remembered else None


def session_user(token: str | None) -> str | None:
    if not token or len(token) != 43:
        return None
    with db.get_conn() as conn:
        row = conn.execute("""
            SELECT users.username
            FROM login_sessions JOIN users ON users.id = login_sessions.user_id
            WHERE token_hash = ? AND expires > ?
              AND (remembered = 0 OR users.role = 'admin')
        """, (_token_hash(token), int(time()))).fetchone()
    return row[0] if row else None


def end_session(token: str | None):
    if token:
        with db.get_conn() as conn:
            conn.execute('DELETE FROM login_sessions WHERE token_hash = ?', (_token_hash(token),))


def change_password(username: str, old_password: str, new_password: str) -> bool:
    with db.get_conn() as conn:
        conn.execute('BEGIN IMMEDIATE')
        row = conn.execute(
            'SELECT id, password_hash FROM users WHERE username = ?', (username,)
        ).fetchone()
        if not row or not verify_password(old_password, row[1]):
            return False
        conn.execute('UPDATE users SET password_hash = ? WHERE id = ?', (hash_password(new_password), row[0]))
        conn.execute('DELETE FROM login_sessions WHERE user_id = ?', (row[0],))
    return True


def client_reports(username: str) -> list[dict[str, str]]:
    with db.get_conn() as conn:
        rows = conn.execute("""
            SELECT owner.username, accounts.account_name
            FROM client_report_grants
            JOIN users AS client ON client.id = client_report_grants.client_id
            JOIN accounts ON accounts.id = client_report_grants.account_id
            JOIN users AS owner ON owner.id = accounts.user_id
            WHERE client.username = ? AND client.role = 'client'
              AND owner.role = 'admin' AND accounts.account_kind = 'managed'
            ORDER BY accounts.account_name, owner.username
        """, (username,)).fetchall()
    return [{'username': owner, 'account_name': name} for owner, name in rows]
