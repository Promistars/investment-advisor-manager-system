from hashlib import scrypt
from hmac import compare_digest
from secrets import token_bytes

PASSWORD_PREFIX = 'scrypt$'


def _derive(password: str, salt: bytes) -> bytes:
    return scrypt(password.encode(), salt=salt, n=32768, r=8, p=1, maxmem=64 << 20)


def hash_password(password: str) -> str:
    salt = token_bytes(16)
    return f'{PASSWORD_PREFIX}{salt.hex()}$' + _derive(password, salt).hex()


def verify_password(password: str, stored: str) -> bool:
    try:
        scheme, salt, expected = stored.split('$')
        if scheme != 'scrypt':
            return False
        return compare_digest(_derive(password, bytes.fromhex(salt)), bytes.fromhex(expected))
    except ValueError:
        return False
