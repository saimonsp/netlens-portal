#!/usr/bin/env python3
"""IdP Google falso para smoke local do OAuth (porta 8902).

Uso: python3 scripts/fake-google.py  (usuário em /tmp/opencode/google_user.txt,
formato "email|nome"). Apontar GOOGLE_AUTH_URL/TOKEN_URL/JWKS_URL do portal
para http://127.0.0.1:8902/{auth,token,jwks} em .dev.vars.
"""
import base64, json, time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlencode, urlparse

from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.asymmetric import padding, rsa
from cryptography.hazmat.primitives.asymmetric.rsa import RSAPublicNumbers

KID = "fake-google-key-1"
CHAVE = rsa.generate_private_key(public_exponent=65537, key_size=2048)


def b64u(dados: bytes) -> str:
    return base64.urlsafe_b64encode(dados).decode().rstrip("=")


def jwk_publica():
    nums = CHAVE.public_key().public_numbers()

    def inteiro(n):
        return n.to_bytes((n.bit_length() + 7) // 8, "big")

    return {
        "kty": "RSA", "kid": KID, "use": "sig", "alg": "RS256",
        "n": b64u(inteiro(nums.n)), "e": b64u(inteiro(nums.e)),
    }


def usuario_atual():
    try:
        email, nome = open("/tmp/opencode/google_user.txt", encoding="utf-8").read().strip().split("|", 1)
        return email.strip(), nome.strip()
    except Exception:
        return "google.user@example.com", "Usuário Google Teste"


def montar_id_token(email, nome):
    agora = int(time.time())
    cab = b64u(json.dumps({"alg": "RS256", "kid": KID, "typ": "JWT"}).encode())
    payload = b64u(json.dumps({
        "iss": "https://accounts.google.com",
        "aud": "test-client-id",
        "sub": "google-sub-123",
        "email": email,
        "email_verified": True,
        "name": nome,
        "iat": agora, "exp": agora + 600,
    }, ensure_ascii=False).encode())
    entrada = f"{cab}.{payload}".encode()
    assinatura = CHAVE.sign(entrada, padding.PKCS1v15(), hashes.SHA256())
    return f"{cab}.{payload}.{b64u(assinatura)}"


class H(BaseHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def do_GET(self):
        u = urlparse(self.path)
        if u.path == "/jwks":
            corpo = json.dumps({"keys": [jwk_publica()]}).encode()
            self.send_response(200)
            self.send_header("content-type", "application/json")
            self.send_header("content-length", str(len(corpo)))
            self.end_headers(); self.wfile.write(corpo)
            return
        if u.path == "/auth":
            q = parse_qs(u.query)
            email, _nome = usuario_atual()
            destino = q["redirect_uri"][0] + "?" + urlencode({"code": "code::" + email, "state": q["state"][0]})
            self.send_response(302)
            self.send_header("location", destino)
            self.end_headers()
            return
        self.send_response(404); self.end_headers()

    def do_POST(self):
        if urlparse(self.path).path != "/token":
            self.send_response(404); self.end_headers(); return
        n = int(self.headers.get("content-length") or 0)
        form = parse_qs(self.rfile.read(n).decode())
        code = form.get("code", [""])[0]
        email = code.replace("code::", "") if code.startswith("code::") else "google.user@example.com"
        _e, nome = usuario_atual()
        if email != _e:
            nome = "Usuário Google Teste"
        corpo = json.dumps({"id_token": montar_id_token(email, nome), "access_token": "fake", "expires_in": 3600}).encode()
        self.send_response(200)
        self.send_header("content-type", "application/json")
        self.send_header("content-length", str(len(corpo)))
        self.end_headers(); self.wfile.write(corpo)


ThreadingHTTPServer(("127.0.0.1", 8902), H).serve_forever()
