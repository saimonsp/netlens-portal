#!/usr/bin/env python3
"""
Coletor de equipamentos do provedor para o NetLens (roda NA rede do provedor).

O Worker na Cloudflare não alcança a LAN/SNMP do provedor, por isso este
programa roda dentro da rede, coleta estado dos equipamentos e envia
snapshots (HTTPS) para POST /api/equipamentos/snapshot com o segredo em
NETLENS_SECRET (nunca guardar o segredo no Worker além da env configurada).

Modos:
  CSV (stdlib, sem dependências): planilha exportada do NMS/ERP/UISP/Zabbix
    colunas: codigo_contrato,tipo[,sinal_dbm,nivel_optico_dbm,los,modelo,
             uptime_seg,clientes_wifi,canal_wifi,plano_mbps,bairro,origem]
    tipo em olt|radio|roteador|gw; los aceita sim/nao/1/0/true/false.

  COLETAS (--coletas): busca as coletas técnicas pendentes solicitadas
    no painel (GET /api/coletor/coletas/pendentes), executa cada uma —
    por contrato no CSV do NMS ou via SNMP no endereço do equipamento
    do provedor cadastrado — e posta o resultado. Rode junto do CSV
    (--csv) ou com SNMP_COMMUNITY definido.

  SNMP (requer `pip install pysnmp`): um equipamento por execução.
    Os OIDs variam por fabricante/firmware — informe os do seu equipamento:
      --oid-sinal  OID do sinal (dBm); --oid-nivel OID do nível óptico (dBm);
      --oid-los    OID booleano/inteiro de LOS (opcional).

Exemplos:
  NETLENS_SECRET=... python3 coletor.py --url https://portal.exemplo --csv equipamentos.csv
  NETLENS_SECRET=... SNMP_COMMUNITY=public python3 coletor.py --url https://portal.exemplo \
      --contrato 12345 --tipo radio --host 10.0.0.5 --oid-sinal 1.3.6.1.4.1.EXEMPLO.1
"""
import argparse
import csv
import json
import os
import sys
import urllib.request


def enviar(base_url, segredo, item):
    corpo = json.dumps(item).encode()
    req = urllib.request.Request(
        base_url.rstrip("/") + "/api/equipamentos/snapshot",
        data=corpo,
        method="POST",
        headers={"content-type": "application/json", "x-netlens-secret": segredo},
    )
    with urllib.request.urlopen(req, timeout=20) as resp:
        return json.loads(resp.read().decode())


def numero(valor):
    if valor is None or str(valor).strip() == "":
        return None
    return float(str(valor).replace(",", "."))


def inteiro(valor):
    n = numero(valor)
    return None if n is None else int(n)


def booleano(valor):
    if valor is None:
        return None
    texto = str(valor).strip().lower()
    if texto in ("sim", "1", "true", "yes"):
        return True
    if texto in ("nao", "não", "0", "false", "no", ""):
        return False
    return None


def item_do_csv(linha):
    return {
        "codigoContrato": linha["codigo_contrato"].strip(),
        "tipo": linha["tipo"].strip().lower(),
        "sinalDbm": numero(linha.get("sinal_dbm")),
        "nivelOpticoDbm": numero(linha.get("nivel_optico_dbm")),
        "los": booleano(linha.get("los")),
        "modelo": (linha.get("modelo") or "").strip() or None,
        "uptimeSeg": inteiro(linha.get("uptime_seg")),
        "clientesWifi": inteiro(linha.get("clientes_wifi")),
        "canalWifi": inteiro(linha.get("canal_wifi")),
        "planoMbps": inteiro(linha.get("plano_mbps")),
        "bairro": (linha.get("bairro") or "").strip() or None,
        "origem": (linha.get("origem") or "coletor-csv").strip(),
    }


def coletar_snmp(args):
    try:
        from pysnmp.hlapi import CommunityData, ContextData, ObjectIdentity, ObjectType, SnmpEngine, UdpTransportTarget, getCmd
    except ImportError:
        print("Modo SNMP requer pysnmp: pip install pysnmp", file=sys.stderr)
        sys.exit(2)
    comunidade = args.community or os.environ.get("SNMP_COMMUNITY", "")
    if not comunidade:
        print("Informe --community ou SNMP_COMMUNITY.", file=sys.stderr)
        sys.exit(2)

    def ler(oid):
        if not oid:
            return None
        erro_ind, erro_est, _tabela, linhas = getCmd(
            SnmpEngine(),
            CommunityData(comunidade, mpModel=1),
            UdpTransportTarget((args.host, 161), timeout=5, retries=1),
            ContextData(),
            ObjectType(ObjectIdentity(oid)),
        )
        if erro_ind or erro_est:
            print(f"Aviso: SNMP {oid} falhou ({erro_ind or erro_est})", file=sys.stderr)
            return None
        valor = linhas[0][1]
        try:
            return float(valor)
        except (TypeError, ValueError):
            return None

    return {
        "codigoContrato": args.contrato,
        "tipo": args.tipo,
        "sinalDbm": ler(args.oid_sinal),
        "nivelOpticoDbm": ler(args.oid_nivel),
        "los": (lambda v: None if v is None else bool(v))(ler(args.oid_los)),
        "modelo": None,
        "uptimeSeg": None,
        "clientesWifi": None,
        "canalWifi": None,
        "origem": "coletor-snmp",
    }


def buscar_pendentes(base_url, segredo):
    req = urllib.request.Request(
        base_url.rstrip("/") + "/api/coletor/coletas/pendentes",
        headers={"x-netlens-secret": segredo},
    )
    with urllib.request.urlopen(req, timeout=20) as resp:
        return json.loads(resp.read().decode()).get("coletas", [])


def concluir_coleta(base_url, segredo, coleta_id, sucesso, resultado=None, erro=None):
    corpo = json.dumps({"sucesso": sucesso, "resultado": resultado, "erro": erro}).encode()
    req = urllib.request.Request(
        base_url.rstrip("/") + f"/api/coletor/coletas/{coleta_id}/resultado",
        data=corpo,
        method="POST",
        headers={"content-type": "application/json", "x-netlens-secret": segredo},
    )
    with urllib.request.urlopen(req, timeout=20) as resp:
        return json.loads(resp.read().decode())


def executar_coleta(tarefa, mapa_csv, comunidade):
    """Retorna (sucesso, resultado, erro) para uma coleta pendente."""
    ident = tarefa.get("identificacaoCliente") or ""
    if mapa_csv and ident in mapa_csv:
        return True, {"fonte": "csv-nms", "equipamentoCliente": mapa_csv[ident]}, None
    provedor = tarefa.get("provedor") or {}
    endereco = provedor.get("endereco")
    if endereco:
        try:
            from pysnmp.hlapi import CommunityData, ContextData, ObjectIdentity, ObjectType, SnmpEngine, UdpTransportTarget, getCmd
        except ImportError:
            return False, None, "Coletor sem pysnmp para coleta SNMP (pip install pysnmp)"
        if not comunidade:
            return False, None, "SNMP_COMMUNITY nao definida para a coleta remota."

        def ler_texto(oid):
            try:
                erro_ind, erro_est, _tabela, linhas = getCmd(
                    SnmpEngine(),
                    CommunityData(comunidade, mpModel=1),
                    UdpTransportTarget((endereco, 161), timeout=5, retries=1),
                    ContextData(),
                    ObjectType(ObjectIdentity(oid)),
                )
                if erro_ind or erro_est or not linhas:
                    return None
                return str(linhas[0][1])
            except Exception:
                return None

        resultado = {
            "fonte": "snmp",
            "endereco": endereco,
            "provedorTipo": provedor.get("tipo"),
            "sysDescr": ler_texto("1.3.6.1.2.1.1.1.0"),
            "sysUpTime": ler_texto("1.3.6.1.2.1.1.3.0"),
            "sysName": ler_texto("1.3.6.1.2.1.1.5.0"),
            "sysLocation": ler_texto("1.3.6.1.2.1.1.6.0"),
        }
        if any(resultado[k] for k in ("sysDescr", "sysUpTime", "sysName")):
            return True, resultado, None
        return False, None, f"SNMP sem resposta de {endereco} (confira IP, community e porta 161)."
    return (
        False,
        None,
        f"Sem fonte de coleta para '{ident}': rode com --csv contendo o contrato "
        "ou cadastre o endereco SNMP do equipamento do provedor.",
    )


def main():
    parser = argparse.ArgumentParser(description="Coletor NetLens (equipamentos do provedor)")
    parser.add_argument("--url", required=True, help="Base do portal, ex.: https://portal.exemplo")
    parser.add_argument("--csv", help="Planilha CSV exportada do NMS/ERP")
    parser.add_argument("--contrato")
    parser.add_argument("--tipo", choices=["olt", "radio", "roteador", "gw"])
    parser.add_argument("--host", help="IP/host do equipamento (modo SNMP)")
    parser.add_argument("--community")
    parser.add_argument("--oid-sinal")
    parser.add_argument("--oid-nivel", dest="oid_nivel")
    parser.add_argument("--oid-los", dest="oid_los")
    parser.add_argument("--coletas", action="store_true", help="Processar a fila de coletas tecnicas pendentes do painel")
    args = parser.parse_args()

    segredo = os.environ.get("NETLENS_SECRET", "")
    if not segredo:
        print("Defina NETLENS_SECRET (o mesmo EQUIPAMENTOS_SECRET do portal).", file=sys.stderr)
        sys.exit(2)

    if args.coletas:
        mapa_csv = {}
        if args.csv:
            with open(args.csv, newline="", encoding="utf-8-sig") as fh:
                for linha in csv.DictReader(fh):
                    if linha.get("codigo_contrato"):
                        item = item_do_csv(linha)
                        mapa_csv[item["codigoContrato"]] = item
        pendentes = buscar_pendentes(args.url, segredo)
        comunidade = args.community or os.environ.get("SNMP_COMMUNITY", "")
        com_sucesso = 0
        for tarefa in pendentes:
            sucesso, resultado, erro = executar_coleta(tarefa, mapa_csv, comunidade)
            try:
                concluir_coleta(args.url, segredo, tarefa["id"], sucesso, resultado, erro)
                print(f"{'OK' if sucesso else 'ERRO'} coleta {tarefa['id']} ({tarefa.get('identificacaoCliente')}): {erro or 'concluida'}")
                com_sucesso += 1 if sucesso else 0
            except Exception as exc:
                print(f"FALHA ao concluir coleta {tarefa.get('id')}: {exc}", file=sys.stderr)
        print(f"Coletas processadas: {len(pendentes)} (com sucesso: {com_sucesso}).")
        sys.exit(0)

    itens = []
    if args.csv:
        with open(args.csv, newline="", encoding="utf-8-sig") as fh:
            for linha in csv.DictReader(fh):
                if linha.get("codigo_contrato"):
                    itens.append(item_do_csv(linha))
    elif args.contrato and args.tipo and args.host:
        itens.append(coletar_snmp(args))
    else:
        parser.error("Use --csv ou (--contrato, --tipo e --host) para SNMP.")

    ok = 0
    for item in itens:
        try:
            r = enviar(args.url, segredo, item)
            print(f"OK {r.get('codigoContrato')} ({r.get('tipo')}) atualizado {r.get('atualizadoEm')}")
            ok += 1
        except Exception as exc:  # continua os demais; falhas ficam visíveis no log
            print(f"FALHA {item.get('codigoContrato')}: {exc}", file=sys.stderr)
    print(f"Enviados {ok}/{len(itens)} snapshots.")
    sys.exit(0 if ok == len(itens) else 1)


if __name__ == "__main__":
    main()
