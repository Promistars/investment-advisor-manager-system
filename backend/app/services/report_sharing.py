import os
import re
from hashlib import sha256
from secrets import compare_digest, token_urlsafe
from tempfile import NamedTemporaryFile

from cryptography.fernet import Fernet, InvalidToken
from lxml import html

import db_manager as db
from app.config import settings

_ALLOWED_TAGS = {
    'p', 'br', 'strong', 'b', 'em', 'i', 'u', 's', 'strike', 'sub', 'sup',
    'span', 'div', 'blockquote', 'pre', 'code', 'ul', 'ol', 'li',
    'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'hr',
    'table', 'thead', 'tbody', 'tfoot', 'tr', 'th', 'td',
}
_DISCARD_TAGS = {'script', 'style', 'svg', 'math', 'iframe', 'object', 'template'}
_TOKEN_FORMAT = re.compile(r'(?:[A-Za-z0-9_-]{22}|[A-Za-z0-9_-]{43})')


def _digest(token: str) -> str:
    return sha256(token.encode('ascii')).hexdigest()


def _link_cipher(*, create: bool = False) -> Fernet:
    path = settings.data_root / '.iams-report-link.key'
    if create and not path.exists():
        # Publish only a complete key, and keep the first key if two processes start together.
        with NamedTemporaryFile(dir=path.parent) as temporary:
            temporary.write(Fernet.generate_key())
            temporary.flush()
            os.fsync(temporary.fileno())
            try:
                os.link(temporary.name, path)
            except FileExistsError:
                pass
    return Fernet(path.read_bytes())


def issue_link(account_id: int) -> str:
    token = token_urlsafe(16)
    encrypted = _link_cipher(create=True).encrypt(token.encode('ascii'))
    with db.get_conn() as conn:
        conn.execute("""
            INSERT INTO shared_client_reports (account_id, token_hash, encrypted_token) VALUES (?, ?, ?)
            ON CONFLICT (account_id) DO UPDATE
            SET token_hash = excluded.token_hash, encrypted_token = excluded.encrypted_token
        """, (account_id, _digest(token), encrypted))
    return token


def link_status(account_id: int) -> dict[str, bool | str]:
    with db.get_conn() as conn:
        row = conn.execute(
            'SELECT token_hash, encrypted_token FROM shared_client_reports WHERE account_id = ?', (account_id,)
        ).fetchone()
    if not row:
        return {'active': False}

    token_hash, encrypted = row
    if encrypted is None:
        return {'active': True}
    try:
        token = _link_cipher().decrypt(encrypted).decode('ascii')
    except (FileNotFoundError, InvalidToken):
        return {'active': True}
    if not compare_digest(_digest(token), token_hash):
        return {'active': True}
    return {'active': True, 'token': token}


def restore_link(account_id: int, token: str) -> bool:
    if not _TOKEN_FORMAT.fullmatch(token):
        return False
    token_hash = _digest(token)
    with db.get_conn() as conn:
        conn.execute('BEGIN IMMEDIATE')
        match = conn.execute(
            'SELECT 1 FROM shared_client_reports WHERE account_id = ? AND token_hash = ?',
            (account_id, token_hash),
        ).fetchone()
        if not match:
            return False
        encrypted = _link_cipher(create=True).encrypt(token.encode('ascii'))
        conn.execute(
            'UPDATE shared_client_reports SET encrypted_token = ? WHERE account_id = ?',
            (encrypted, account_id),
        )
    return True


def revoke_link(account_id: int) -> None:
    with db.get_conn() as conn:
        conn.execute('DELETE FROM shared_client_reports WHERE account_id = ?', (account_id,))


def shared_account(token: str | None) -> tuple[str, str] | None:
    if not token or not _TOKEN_FORMAT.fullmatch(token):
        return None
    with db.get_conn() as conn:
        return conn.execute("""
            SELECT users.username, accounts.account_name
            FROM shared_client_reports
            JOIN accounts ON accounts.id = shared_client_reports.account_id
            JOIN users ON users.id = accounts.user_id
            WHERE token_hash = ? AND accounts.account_kind = 'managed' AND users.role = 'admin'
        """, (_digest(token),)).fetchone()


def shared_commentary(source: str) -> str:
    if not source:
        return ''
    wrapper = html.fragment_fromstring(source, create_parent='div')
    for element in reversed(list(wrapper.iterdescendants())):
        if not isinstance(element.tag, str) or element.tag in _DISCARD_TAGS:
            element.drop_tree()
        elif element.tag in _ALLOWED_TAGS:
            element.attrib.clear()
        else:
            element.drop_tag()
    return html.tostring(wrapper, encoding='unicode', method='html')
