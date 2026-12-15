#!/usr/bin/env python3
"""Smoke do login Google contra scripts/fake-google.py rodando.

Fases: 1 = auto-cadastro ligado (cria atendente), 2 = cadastro desligado e
e-mail já existente entra, 3 = cadastro desligado e e-mail novo é recusado.
Uso: GOOGLE_* em .dev.vars + fake-google no ar, portal em :8899.
"""
import sys
import requests
B = "http://localhost:8899"
fase = sys.argv[1]

s = requests.Session()
r = s.get(f"{B}/api/auth/google", allow_redirects=False)
print("iniciar:", r.status_code, r.headers.get("location", "")[:80])
assert r.status_code == 302 and "127.0.0.1:8902/auth" in r.headers["location"]
cb = s.get(r.headers["location"], allow_redirects=False)
print("idp -> callback:", cb.status_code, cb.headers.get("location", "")[:90])
assert cb.status_code == 302 and "/api/auth/google/callback" in cb.headers["location"]
fim = s.get(cb.headers["location"], allow_redirects=False)
loc = fim.headers.get("location", "")
print("callback ->", fim.status_code, loc)
if fase in ("1", "2"):
    assert fim.status_code == 302 and loc == B + "/", loc
    assert "netlens_sessao" in s.cookies.get_dict()
    eu = s.get(f"{B}/api/auth/eu").json()
    print("eu:", eu)
    assert eu["usuario"]["papel"] == "atendente"
    if fase == "1":
        assert eu["usuario"]["email"] == "google.user@example.com"
        assert eu["usuario"]["nome"] == "Usuário Google Teste"
elif fase == "3":
    assert "/login?erro=google_nao_cadastrado" in loc, loc
print("FASE", fase, "OK")
