#!/usr/bin/env python3
"""
Simulação de operação do NetLens para um ISP fictício ("NetVale"):
- cria chamados pela API do atendente (/atendimento/api/chamados)
- submete como cliente (/api/public/<token>/enviar) com sintomas/testes/foto
- fecha como atendente (causa real, nº mensagens, resumo ajudou)
- testa bordas: consentimento recusado, reenvio 409, token inválido, foto privada
- espalha datas nos últimos 7 dias via UPDATE no D1 local (dashboard)
- baixa o CSV e o detalhe de exemplares para análise

Premissa de operação simulada: provedor com ~4.800 assinantes
(82% fibra, 18% rádio), 3 atendentes N1. Este lote = 46 chamados criados,
40 submetidos. NÃO é dado de cliente real.
"""
import base64, csv, io, json, subprocess, sys, time
from datetime import datetime, timedelta, timezone
import requests

BASE = "http://localhost:8899"
CONSENT = "2026-12-etapa3"
JPEG = base64.b64decode("/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////2wBDAf//////////////////////////////////////////////////////////////////////////////////////wAARCAABAAEDASIAAhEBAxEB/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFBEBAAAAAAAAAAAAAAAAAAAAAP/aAAwDAQACEQMRAD8AvwH/2Q==")
assert JPEG[:2] == b"\xff\xd8" and JPEG[-2:] == b"\xff\xd9"

def T(tipo, down, up=None, lat=12.0, jit=3.0, fora=False):
    return {"tipo": tipo, "downloadMbps": down,
            "uploadMbps": up if up is not None else round(down * 0.35, 1),
            "latenciaMs": lat, "jitterMs": jit, "foraRede": fora, "asnOrigem": None}

# (rotulo, contrato, tec, plano, sintoma, desde, horario, afeta, reiniciou, los,
#  testes, foto(0/onu/roteador), causa_real, msgs, ajudou)
CEN = [
 # --- FIBRA-01 (LOS) x4
 ("F01","10231","fibra",300,"sem_internet","hoje","noite","sim","sim","sim",[],"onu","FIBRA-01",2,"sim"),
 ("F02","20587","fibra",200,"sem_internet","hoje","manha","sim","nao","sim",[T("wifi_lado",5,2,80,20,True)],"onu","FIBRA-01",3,"sim"),
 ("F03","31774","fibra",500,"caindo","ha_dois_tres_dias","noite","sim","sim","sim",[],"onu","FIBRA-01",2,"sim"),
 ("F04","40912","fibra",300,"lenta","ontem","qualquer","nao_sei","nao","sim",[T("wifi_lado",180)],None,"outra",4,"parcial"),
 # --- ENTR-01 x5
 ("E01","51108","fibra",300,"lenta","ha_mais_tempo","qualquer","sim","sim","nao",[T("cabo",90),T("wifi_lado",60),T("wifi_comodo",40)],"roteador","ENTR-01",3,"sim"),
 ("E02","62340","fibra",300,"caindo","ha_dois_tres_dias","noite","sim","nao","nao",[T("cabo",110),T("wifi_lado",95)],None,"ENTR-01",2,"sim"),
 ("E03","73821","fibra",500,"lenta","ontem","tarde","sim","sim","nao_sei",[T("cabo",150),T("wifi_lado",120)],"roteador","outra",5,"parcial"),
 ("E04","84456","fibra",200,"caindo","ha_dois_tres_dias","noite","sim","sim","nao",[T("cabo",60),T("wifi_lado",45)],None,"ENTR-01",3,"sim"),
 ("E05","95602","fibra",300,"lenta","hoje","manha","sim","nao","nao",[T("cabo",180),T("wifi_lado",170),T("wifi_comodo",150)],"roteador","ENTR-01",6,"parcial"),
 # --- WIFI-01 x6
 ("W01","10455","fibra",300,"lenta","ha_mais_tempo","noite","sim","sim","nao",[T("cabo",285),T("wifi_lado",110),T("wifi_comodo",70)],"roteador","WIFI-01",3,"sim"),
 ("W02","21670","fibra",300,"lenta","ontem","qualquer","sim","nao","nao",[T("cabo",260),T("wifi_lado",120)],None,"WIFI-01",2,"sim"),
 ("W03","32890","fibra",500,"caindo","ha_dois_tres_dias","noite","sim","sim","nao",[T("cabo",480),T("wifi_lado",180),T("wifi_comodo",150)],"roteador","WIFI-01",3,"sim"),
 ("W04","43017","fibra",300,"lenta","hoje","tarde","sim","sim","nao",[T("cabo",290),T("wifi_lado",140),T("wifi_comodo",30)],None,"WIFI-02",4,"parcial"),
 ("W05","54263","fibra",200,"lenta","ha_mais_tempo","manha","sim","sim","nao",[T("cabo",190),T("wifi_lado",85)],"roteador","WIFI-01",2,"sim"),
 ("W06","65408","fibra",300,"caindo","ontem","noite","sim","nao","nao",[T("cabo",280),T("wifi_lado",135),T("wifi_comodo",120)],None,"outra",5,"nao"),
 # --- WIFI-02 x7 (cobertura: o mais comum em ISP real)
 ("C01","44190","fibra",300,"lenta","ha_mais_tempo","noite","sim","sim","nao",[T("cabo",295),T("wifi_lado",240),T("wifi_comodo",60)],"roteador","WIFI-02",2,"sim"),
 ("C02","76612","fibra",300,"lenta","ontem","tarde","sim","nao","nao",[T("wifi_lado",210),T("wifi_comodo",55)],None,"WIFI-02",3,"sim"),
 ("C03","87804","fibra",500,"lenta","ha_dois_tres_dias","qualquer","sim","sim","nao",[T("cabo",470),T("wifi_lado",380),T("wifi_comodo",120)],"roteador","WIFI-02",3,"sim"),
 ("C04","98930","fibra",300,"lenta","hoje","noite","sim","sim","nao",[T("wifi_lado",180),T("wifi_comodo",65)],None,"WIFI-01",5,"parcial"),
 ("C05","10147","fibra",300,"lenta","ha_mais_tempo","qualquer","sim","nao","nao",[T("cabo",280),T("wifi_lado",260),T("wifi_comodo",95)],"roteador","WIFI-02",2,"sim"),
 ("C06","11265","fibra",300,"lenta","ontem","noite","sim","sim","nao",[T("cabo",300),T("wifi_lado",290),T("wifi_comodo",110)],None,"APAR-01",6,"nao"),
 ("C07","77812","fibra",300,"lenta","ontem","manha","sim","sim","nao",[],"roteador","WIFI-02",9,"nao"),
 # --- APAR-01 x4
 ("A01","77812","fibra",300,"um_aparelho","ha_mais_tempo","qualquer","nao","sim","nao",[T("cabo",290),T("wifi_lado",250)],None,"APAR-01",2,"sim"),
 ("A02","22341","fibra",300,"lenta","ontem","noite","nao","nao","nao",[T("cabo",270),T("wifi_lado",200)],"roteador","APAR-01",3,"sim"),
 ("A03","33458","fibra",200,"um_aparelho","hoje","tarde","nao_sei","nao","nao_sei",[],None,"APAR-01",4,"parcial"),
 ("A04","44579","fibra",300,"um_aparelho","ha_dois_tres_dias","manha","nao","sim","nao",[T("cabo",80),T("wifi_lado",70)],"onu","ENTR-01",5,"parcial"),
 # --- INC-01 fibra x2
 ("I01","55670","fibra",300,"lenta","hoje","qualquer","sim","nao","nao",[T("wifi_lado",150),T("wifi_comodo",140)],None,"WIFI-01",7,"nao"),
 ("I02","66783","fibra",400,"caindo","ha_mais_tempo","noite","sim","sim","nao",[],None,"nao_identificada",8,"nao"),
 # --- RÁDIO sinal/antena x6 (diagnóstico cai em INC-01 + passo antena)
 ("R01","90210","radio",35,"lenta","ha_mais_tempo","noite","sim","sim","nao",[T("wifi_lado",12),T("wifi_comodo",8)],None,"RADIO-01",6,"parcial"),
 ("R02","11334","radio",35,"caindo","ontem","noite","sim","nao","nao",[T("wifi_lado",18),T("wifi_comodo",15)],"roteador","RADIO-01",5,"parcial"),
 ("R03","22457","radio",20,"sem_internet","hoje","manha","sim","sim","nao_sei",[],"onu","RADIO-01",4,"sim"),
 ("R04","90210","radio",35,"lenta","ha_dois_tres_dias","noite","sim","nao","nao",[T("wifi_lado",9),T("wifi_comodo",4)],None,"RADIO-01",6,"nao"),
 ("R05","33561","radio",35,"lenta","hoje","tarde","sim","sim","nao",[T("cabo",30),T("wifi_lado",28),T("wifi_comodo",10)],"roteador","outra",5,"parcial"),
 ("R06","44678","radio",20,"caindo","ha_mais_tempo","madrugada","sim","sim","nao",[T("wifi_lado",22),T("wifi_comodo",20)],None,"RADIO-01",7,"nao"),
 # --- RÁDIO wifi-02 x3
 ("R07","55782","radio",35,"lenta","ontem","noite","sim","nao","nao",[T("wifi_lado",25),T("wifi_comodo",7)],None,"WIFI-02",3,"sim"),
 ("R08","66805","radio",35,"lenta","ha_mais_tempo","qualquer","sim","sim","nao",[T("cabo",33),T("wifi_lado",30),T("wifi_comodo",11)],"roteador","WIFI-02",3,"sim"),
 ("R09","77919","radio",35,"caindo","hoje","manha","sim","sim","nao",[T("wifi_lado",19),T("wifi_comodo",6)],None,"outra",6,"parcial"),
 # --- RÁDIO apar + inc x3
 ("R10","88023","radio",20,"um_aparelho","ontem","tarde","nao","sim","nao",[T("wifi_lado",30)],None,"APAR-01",2,"sim"),
 ("R11","99147","radio",35,"lenta","ha_dois_tres_dias","noite","nao","nao","nao",[],None,"outra",6,"nao"),
 ("R12","10258","radio",35,"lenta","hoje","qualquer","sim","nao","nao",[],None,"RADIO-01",8,"nao"),
]
NAO_SUBMETE = [  # (rotulo, contrato, tec, plano) -> 3 aguardando + 3 expirados (via UPDATE)
 ("N01","20471","fibra",300),("N02","31582","fibra",500),("N03","42693","radio",35),
 ("X01","53704","fibra",300),("X02","64815","fibra",200),("X03","75926","radio",20),
]

s = requests.Session()
def criar(contrato, tec, plano, bairro=None, responsavel=None, prioridade="normal"):
    r = s.post(f"{BASE}/atendimento/api/chamados",
               json={"codigoContrato": contrato, "tecnologia": tec, "planoDownloadMbps": plano,
                     "bairro": bairro, "responsavel": responsavel, "prioridade": prioridade}, timeout=15)
    r.raise_for_status()
    return r.json()

def submeter(token, c, consent=True):
    rot, *_ , plano, sintoma, desde, horario, afeta, reini, los, testes, foto, _cr, _m, _a = (None,)*0, None, None, None, None, None, None, None, None, None, None, None, None, None
    dados = {"consentimentoAceito": consent, "consentimentoVersao": CONSENT,
             "sintoma": c["sintoma"], "desdeQuando": c["desde"], "horario": c["horario"],
             "afetaTodos": c["afeta"], "jaReiniciou": c["reini"], "luzVermelhaLos": c["los"]}
    files = {"dados": (None, json.dumps(dados)), "testes": (None, json.dumps(c["testes"]))}
    if c["foto"]:
        files[f"foto{'Onu' if c['foto']=='onu' else 'Roteador'}"] = ("foto.jpg", JPEG, "image/jpeg")
    return s.post(f"{BASE}/api/public/{token}/enviar", files=files, timeout=20)

def fechar(cid, causa, msgs, ajudou):
    r = s.post(f"{BASE}/atendimento/api/chamados/{cid}/fechar",
               json={"causaReal": causa, "numeroMensagens": msgs, "resumoAjudou": ajudou}, timeout=15)
    r.raise_for_status(); return r.json()

t0 = time.time()
resultados, nao_sub, exemplares = [], [], {}
BAIRROS_CICLO = ["Centro", "Jardim Paulista", "Vila Nova", None]
PRIO_CICLO = ["normal", "normal", "alta", "urgente"]
for row in CEN:
    (rot, contrato, tec, plano, sintoma, desde, horario, afeta, reini, los,
     testes, foto, causa, msgs, ajudou) = row
    idx = len(resultados)
    ch = criar(contrato, tec, plano,
               bairro=BAIRROS_CICLO[idx % 4],
               prioridade=PRIO_CICLO[idx % 4],
               responsavel="atendente@netvale.exemplo" if idx % 3 == 0 else None)
    c = {"sintoma": sintoma, "desde": desde, "horario": horario, "afeta": afeta,
         "reini": reini, "los": los, "testes": testes, "foto": foto}
    r = submeter(ch["link"].rsplit("/", 1)[-1], c)
    assert r.status_code == 201, (rot, r.status_code, r.text[:300])
    d = r.json()
    fechado = rot not in ("E04", "C05")  # ficam enviados p/ exercitar SLA em atraso
    if fechado:
        fechar(ch["id"], causa, msgs, ajudou)
    resultados.append({"rotulo": rot, "id": ch["id"], "contrato": contrato, "tec": tec,
                       "plano": plano, "diag": d["diagnostico"]["codigo"],
                       "confianca": d["diagnostico"]["confianca"], "causa_real": causa,
                       "msgs": msgs, "ajudou": ajudou, "foto": bool(foto), "fechado": fechado,
                       "token": ch["link"].rsplit("/", 1)[-1],
                       "n_testes": len(testes), "protocolo": ch["protocolo"]})
    if d["diagnostico"]["codigo"] not in exemplares:
        exemplares[d["diagnostico"]["codigo"]] = ch["id"]
    print(f"{rot} {ch['protocolo']} diag={d['diagnostico']['codigo']}/{d['diagnostico']['confianca']} causa={causa} msgs={msgs} ajudou={ajudou}")

for rot, contrato, tec, plano in NAO_SUBMETE:
    ch = criar(contrato, tec, plano)
    nao_sub.append({"rotulo": rot, "id": ch["id"], "protocolo": ch["protocolo"], "contrato": contrato})
    print(f"{rot} {ch['protocolo']} (não submetido)")

# ---- bordas ---------------------------------------------------------------
bordas = {}
tok_f01 = None
# consentimento recusado num chamado novo: nada deve gravar
chb = criar("BORDA1", "fibra", 300)
rb = submeter(chb["link"].rsplit("/",1)[-1],
             {"sintoma":"lenta","desde":"hoje","horario":"manha","afeta":"sim",
              "reini":"nao","los":"nao","testes":[],"foto":None}, consent=False)
bordas["consentimento_recusado_status"] = rb.status_code
det = s.get(f"{BASE}/atendimento/api/chamados/{chb['id']}").json()
bordas["consentimento_recusado_submissao_def"] = det.get("submissao") is None
bordas["consentimento_recusado_status_chamado"] = det["chamado"]["status"]

# reenvio no primeiro chamado (id salvo em resultados via link? usa novo token recriado? reusa: novo chamado submetido 2x)
ch2 = criar("BORDA2", "fibra", 300)
tok2 = ch2["link"].rsplit("/",1)[-1]
c2 = {"sintoma":"lenta","desde":"hoje","horario":"manha","afeta":"sim","reini":"nao","los":"nao","testes":[],"foto":None}
r1 = submeter(tok2, c2); r2 = submeter(tok2, c2)
bordas["primeiro_envio"] = r1.status_code; bordas["reenvio"] = r2.status_code
bordas["reenvio_diag"] = r2.json().get("diagnostico", {}).get("codigo") if r2.status_code==201 else None

inv = s.get(f"{BASE}/c/token-falso-123")
bordas["token_invalido_http"] = inv.status_code
bordas["token_invalido_mensagem"] = "Link inválido ou expirado" in inv.text
bordas["diagnostico_sem_teste_borda2"] = r1.json()["diagnostico"]["codigo"] if r1.status_code==201 else None
# fecha borda2 para não poluir "enviados para fechar"
if bordas["diagnostico_sem_teste_borda2"]:
    fechar(ch2["id"], "INC-01", 0, "sim")
print("BORDAS:", bordas)

# ---- funcionalidades novas: status, analytics/SLA, atribuição, ícone foto -
tok0 = resultados[0]["token"]
st = s.get(f"{BASE}/api/public/{tok0}/status")
assert st.status_code == 200 and st.json()["status"] == "fechado", st.text[:200]
ctx = s.get(f"{BASE}/api/public/{tok0}/contexto").json()
assert ctx.get("status") == "fechado", ctx
bordas["status_token_invalido"] = s.get(f"{BASE}/api/public/token-falso/status").status_code
an = s.get(f"{BASE}/atendimento/api/analytics").json()
assert an.get("sla", {}).get("porPrioridade"), an.get("sla")
at = s.post(f"{BASE}/atendimento/api/chamados/{resultados[1]['id']}/atribuir",
            json={"prioridade": "urgente", "responsavel": "supervisor@netvale.exemplo"})
assert at.status_code == 200 and at.json()["prioridade"] == "urgente", at.text[:200]
lst0 = s.get(f"{BASE}/atendimento/api/chamados").json()["chamados"]
comfoto0 = sum(1 for c in lst0 if c.get("temFotos"))
print(f"NOVIDADES: status/cliente ok | analytics sla={an['sla']} | atribuir ok | lista com fotos={comfoto0}")

# ---- espalhar datas (7 dias) + expirar 3 links -----------------------------
def d1(sql):
    p = subprocess.run(["npx","wrangler","d1","execute","netlens-portal","--local","--command",sql],
                       capture_output=True, text=True, cwd="/home/saimon/projects/netlens/portal")
    if p.returncode != 0:
        print("D1 ERRO:", p.stdout[-500:], p.stderr[-500:]); sys.exit(1)

now = datetime.now(timezone.utc)
# pentear: 40% hoje, 25% ontem, resto -2..-6d (determinístico); prazo SLA junto
stmts = []
for i, r in enumerate(resultados):
    dias = 0 if i % 5 in (0,1) else (1 if i % 5 == 2 else (2 + (i % 4)))
    ts = (now - timedelta(days=dias, hours=i % 9)).strftime("%Y-%m-%dT%H:%M:%S.000Z")
    stmts.append(
        f"UPDATE chamados SET criado_em='{ts}', atualizado_em='{ts}', "
        f"prazo_atendimento_em=strftime('%Y-%m-%dT%H:%M:%fZ', prazo_atendimento_em, '-{dias} days') "
        f"WHERE id={r['id']};")
    stmts.append(f"UPDATE submissoes SET criado_em='{ts}' WHERE chamado_id={r['id']};")
for j, n in enumerate(nao_sub):
    dias = [0,1,2,4,5,6][j]
    ts = (now - timedelta(days=dias, hours=1)).strftime("%Y-%m-%dT%H:%M:%S.000Z")
    stmts.append(
        f"UPDATE chamados SET criado_em='{ts}', atualizado_em='{ts}', "
        f"prazo_atendimento_em=strftime('%Y-%m-%dT%H:%M:%fZ', prazo_atendimento_em, '-{dias} days') "
        f"WHERE id={n['id']};")
exp = [(now - timedelta(hours=30)).strftime("%Y-%m-%dT%H:%M:%S.000Z")]
for n in nao_sub[3:]:
    stmts.append(f"UPDATE chamados SET token_expira_em='{exp[0]}' WHERE id={n['id']};")
for ini in range(0, len(stmts), 20):
    d1(" ".join(stmts[ini:ini+20]))
# chamado de borda aguardando também ganha data recente (não interfere)
print("datas espalhadas; expirando X01-X03")

# ---- coletar evidências ----------------------------------------------------
lista = s.get(f"{BASE}/atendimento/api/chamados").json()["chamados"]
csv_txt = s.get(f"{BASE}/atendimento/api/exportar.csv").text
detalhes = {}
for cod, cid in exemplares.items():
    detalhes[cod] = s.get(f"{BASE}/atendimento/api/chamados/{cid}").json()
# foto privada: pega um chamado COM foto via detalhe
com_foto = next(r for r in resultados if r["foto"])
det_foto = s.get(f"{BASE}/atendimento/api/chamados/{com_foto['id']}").json()
fid = det_foto["fotos"][0]["id"]
rf = s.get(f"{BASE}/atendimento/api/chamados/{com_foto['id']}/fotos/{fid}")
foto_check = {"status": rf.status_code, "cache": rf.headers.get("cache-control"),
              "content_type": rf.headers.get("content-type"), "bytes": len(rf.content)}

an_final = s.get(f"{BASE}/atendimento/api/analytics").json()
rows = list(csv.DictReader(io.StringIO(csv_txt.lstrip("\ufeff"))))
out = {"segundos": round(time.time()-t0,1), "resultados": resultados, "nao_submetidos": nao_sub,
       "bordas": bordas, "foto_check": foto_check, "lista_total": len(lista),
       "lista_com_fotos": sum(1 for c in lista if c.get("temFotos")),
       "analytics": {"sla": an_final.get("sla"), "acuracia": an_final.get("acuracia"),
                     "diagnostico": an_final.get("diagnostico"), "evidencia": an_final.get("evidencia")},
       "csv_linhas": len(rows), "csv_colunas": len(rows[0].keys()) if rows else 0,
       "csv_cabecalho": list(rows[0].keys()) if rows else [],
       "detalhe_exemplares": {k: {"diag": v["submissao"]["diagnostico"]["codigo"],
                                   "confianca": v["submissao"]["diagnostico"]["confianca"],
                                   "n_fotos": len(v["fotos"]), "n_testes": len(v["testes"])}
                              for k,v in detalhes.items() if v.get("submissao")}}
json.dump(out, open("/tmp/opencode/sim_resultado.json","w"), ensure_ascii=False, indent=1)
open("/tmp/opencode/sim_chamados.csv","w", encoding="utf-8").write(csv_txt)
print(f"\nOK em {out['segundos']}s | lista={len(lista)} csv={len(rows)} linhas x {out['csv_colunas']} colunas")
print("foto:", foto_check)
