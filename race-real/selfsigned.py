"""Make a self-signed HTTPS certificate with the Python standard library only (no openssl, no pip).

Why: phones only allow the camera on https pages, and the demo laptop may have no openssl (Windows Python has
none). The certificate isn't trusted by anything, so the phone shows a warning once ("Advanced -> Proceed");
after that the page counts as https and the camera works. It protects nothing beyond that, so it's only for
the local demo network.

    write_cert(cert_path, key_path, ips=['192.168.1.20'], names=['localhost'])

RSA-2048 key, SHA-256 signature, X.509 v3 with subjectAltName for the given IPs and DNS names.
"""
import datetime
import hashlib
import ipaddress
import os
import secrets
import base64


# ---------- RSA ----------
def _probable_prime(bits):
    small = (3, 5, 7, 11, 13, 17, 19, 23, 29, 31, 37, 41, 43, 47, 53, 59, 61, 67, 71, 73, 79, 83, 89, 97)
    while True:
        n = secrets.randbits(bits) | (1 << (bits - 1)) | (1 << (bits - 2)) | 1   # top two bits set: n*m has 2*bits
        if any(n % p == 0 for p in small):
            continue
        d, s = n - 1, 0
        while d % 2 == 0:
            d //= 2
            s += 1
        for _ in range(40):                                   # Miller-Rabin
            a = secrets.randbelow(n - 3) + 2
            x = pow(a, d, n)
            if x in (1, n - 1):
                continue
            for _ in range(s - 1):
                x = pow(x, 2, n)
                if x == n - 1:
                    break
            else:
                break
        else:
            return n


def _rsa_key(bits=2048, e=65537):
    while True:
        p, q = _probable_prime(bits // 2), _probable_prime(bits // 2)
        phi = (p - 1) * (q - 1)
        if p != q and phi % e != 0:
            return p, q, e, pow(e, -1, phi)


# ---------- DER ----------
def _len(n):
    if n < 0x80:
        return bytes([n])
    b = n.to_bytes((n.bit_length() + 7) // 8, 'big')
    return bytes([0x80 | len(b)]) + b


def _tlv(tag, content):
    return bytes([tag]) + _len(len(content)) + content


def _int(n):
    b = n.to_bytes(max(1, (n.bit_length() + 8) // 8), 'big')    # room for a sign bit: always positive
    return _tlv(0x02, b)


def _seq(*parts):
    return _tlv(0x30, b''.join(parts))


def _oid(dotted):
    nums = [int(x) for x in dotted.split('.')]
    out = bytearray([40 * nums[0] + nums[1]])
    for n in nums[2:]:
        chunk = [n & 0x7F]
        n >>= 7
        while n:
            chunk.append(0x80 | (n & 0x7F))
            n >>= 7
        out += bytes(reversed(chunk))
    return _tlv(0x06, bytes(out))


def _bits(b):
    return _tlv(0x03, b'\x00' + b)


def _time(dt):
    return _tlv(0x17, dt.strftime('%y%m%d%H%M%SZ').encode())   # UTCTime: fine until 2049


def _name(cn):
    return _seq(_tlv(0x31, _seq(_oid('2.5.4.3'), _tlv(0x0C, cn.encode()))))


def _pem(label, der):
    b64 = base64.encodebytes(der).decode().replace('\n', '')
    lines = [b64[i:i + 64] for i in range(0, len(b64), 64)]
    return f'-----BEGIN {label}-----\n' + '\n'.join(lines) + f'\n-----END {label}-----\n'


SHA256_RSA = _seq(_oid('1.2.840.113549.1.1.11'), b'\x05\x00')
SHA256_DIGEST_INFO = bytes.fromhex('3031300d060960864801650304020105000420')


def write_cert(cert_path, key_path, ips=(), names=('localhost',), cn='Pulfrich Arcade (local demo)', days=365):
    p, q, e, d = _rsa_key()
    n = p * q
    now = datetime.datetime.now(datetime.timezone.utc)

    alt = b''.join(_tlv(0x82, s.encode()) for s in names)
    alt += b''.join(_tlv(0x87, ipaddress.ip_address(ip).packed) for ip in ips)
    extensions = _tlv(0xA3, _seq(
        _seq(_oid('2.5.29.19'), _tlv(0x04, _seq())),                                   # basicConstraints: not a CA
        _seq(_oid('2.5.29.37'), _tlv(0x04, _seq(_oid('1.3.6.1.5.5.7.3.1')))),         # extKeyUsage: serverAuth
        _seq(_oid('2.5.29.17'), _tlv(0x04, _seq(alt))),                                # subjectAltName
    ))
    spki = _seq(_seq(_oid('1.2.840.113549.1.1.1'), b'\x05\x00'), _bits(_seq(_int(n), _int(e))))
    tbs = _seq(
        _tlv(0xA0, _int(2)),                                    # v3
        _int(secrets.randbits(63) | 1),
        SHA256_RSA,
        _name(cn),
        _seq(_time(now - datetime.timedelta(days=1)), _time(now + datetime.timedelta(days=days))),
        _name(cn),
        spki,
        extensions,
    )

    k = (n.bit_length() + 7) // 8                                # PKCS#1 v1.5 signature
    t = SHA256_DIGEST_INFO + hashlib.sha256(tbs).digest()
    em = b'\x00\x01' + b'\xff' * (k - len(t) - 3) + b'\x00' + t
    sig = pow(int.from_bytes(em, 'big'), d, n).to_bytes(k, 'big')
    cert = _seq(tbs, SHA256_RSA, _bits(sig))

    key = _seq(_int(0), _int(n), _int(e), _int(d), _int(p), _int(q),
               _int(d % (p - 1)), _int(d % (q - 1)), _int(pow(q, -1, p)))

    os.makedirs(os.path.dirname(cert_path), exist_ok=True)
    with open(cert_path, 'w') as f:
        f.write(_pem('CERTIFICATE', cert))
    fd = os.open(key_path, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(fd, 'w') as f:
        f.write(_pem('RSA PRIVATE KEY', key))
