import {
  apagarSessoesDoUsuario,
  atualizarUsuario as atualizarUsuarioRepo,
  buscarUsuarioPorId,
  inserirUsuario,
  listarUsuarios as listarUsuariosRepo,
  resumoUsuario,
  type UsuarioResumo,
} from "../infra/usuario-repository";
import { agoraIso, hashSenha } from "../util";
import { buscarGrupo } from "../infra/operacao-repository";
import type { Identidade } from "./identidade";
import { PAPEIS, lerNome, normalizarEmail } from "./validacao";

/**
 * Casos de uso de administração de usuários (Fase C4c). A decisão de
 * papel mora aqui: sem identidade -> 401; não-admin -> 403. O handler
 * HTTP só resolve a identidade, faz o parse do corpo e traduz.
 */

type Falha = { ok: false; status: number; erro: string };
function falha(status: number, erro: string): Falha {
  return { ok: false, status, erro };
}

function negarSeNaoAdmin(identidade: Identidade | null): Falha | null {
  if (!identidade) return falha(401, "Não autenticado.");
  if (identidade.papel !== "admin") {
    return falha(403, "Só administradores podem gerenciar usuários.");
  }
  return null;
}

export async function listarUsuarios(
  db: D1Database,
  identidade: Identidade | null,
): Promise<{ ok: true; usuarios: UsuarioResumo[] } | Falha> {
  const negado = negarSeNaoAdmin(identidade);
  if (negado) return negado;
  const usuarios = await listarUsuariosRepo(db, (identidade as Identidade).tenantId);
  return { ok: true, usuarios: usuarios.map(resumoUsuario) };
}

export async function criarUsuario(
  db: D1Database,
  identidade: Identidade | null,
  entrada: { corpoValido: boolean; corpo?: Record<string, unknown> },
): Promise<{ ok: true; usuario: UsuarioResumo } | Falha> {
  const negado = negarSeNaoAdmin(identidade);
  if (negado) return negado;
  if (!entrada.corpoValido) return falha(400, "Corpo inválido: esperado JSON.");
  const corpo = entrada.corpo as Record<string, unknown>;

  const nome = lerNome(corpo.nome);
  const email = normalizarEmail(corpo.email);
  const senha = typeof corpo.senha === "string" ? corpo.senha : "";
  const papel = corpo.papel === undefined || corpo.papel === "" ? "atendente" : corpo.papel;
  const FUNCOES_VALIDAS = ["", "tecnico", "financeiro", "visualizador"] as const;
  const funcaoBruta =
    corpo.funcao === undefined || corpo.funcao === null ? "" : corpo.funcao;
  if (!(FUNCOES_VALIDAS as readonly string[]).includes(funcaoBruta as string)) {
    return falha(400, "Função inválida (tecnico, financeiro ou visualizador).");
  }
  // Função operacional só vale para atendente; admin sempre sem função.
  const funcao = papel === "admin" ? "" : (funcaoBruta as string);
  let grupoId: number | null = null;
  if (corpo.grupoId !== undefined && corpo.grupoId !== null && corpo.grupoId !== "") {
    const gid = Number(corpo.grupoId);
    if (!Number.isInteger(gid) || gid < 1) return falha(400, "Grupo inválido.");
    const grupo = await buscarGrupo(db, gid, (identidade as Identidade).tenantId);
    if (!grupo) return falha(404, "Grupo não encontrado.");
    grupoId = gid;
  }
  if (!nome) return falha(400, "Informe o nome (até 80 caracteres).");
  if (!email) return falha(400, "Informe um e-mail válido.");
  if (senha.length < 8) return falha(400, "A senha precisa de ao menos 8 caracteres.");
  if (!(PAPEIS as readonly string[]).includes(papel as string)) {
    return falha(400, "Papel deve ser admin ou atendente.");
  }

  const agora = agoraIso();
  try {
    const id = await inserirUsuario(db, {
      nome,
      email,
      senhaHash: await hashSenha(senha),
      papel: papel as string,
      funcao,
      grupoId,
      tenantId: (identidade as Identidade).tenantId,
      agora,
    });
    return {
      ok: true,
      usuario: {
        id,
        nome,
        email,
        papel: papel as string,
        funcao,
        grupoId,
        ativo: true,
        criadoEm: agora,
      },
    };
  } catch {
    return falha(409, "Já existe um usuário com este e-mail.");
  }
}

export async function atualizarUsuario(
  db: D1Database,
  identidade: Identidade | null,
  usuarioId: number,
  entrada: { corpoValido: boolean; corpo?: Record<string, unknown> },
): Promise<{ ok: true; usuario: UsuarioResumo } | Falha> {
  const negado = negarSeNaoAdmin(identidade);
  if (negado) return negado;
  const tenantId = (identidade as Identidade).tenantId;
  const atual = await buscarUsuarioPorId(db, usuarioId, tenantId);
  if (!atual) return falha(404, "Usuário não encontrado.");
  if (!entrada.corpoValido) return falha(400, "Corpo inválido: esperado JSON.");
  const corpo = entrada.corpo as Record<string, unknown>;

  const campos: string[] = [];
  const valores: unknown[] = [];
  if ("nome" in corpo) {
    const nome = lerNome(corpo.nome);
    if (!nome) return falha(400, "Nome inválido (até 80 caracteres).");
    campos.push("nome = ?");
    valores.push(nome);
  }
  if ("email" in corpo) {
    const email = normalizarEmail(corpo.email);
    if (!email) return falha(400, "E-mail inválido.");
    campos.push("email = ?");
    valores.push(email);
  }
  let papelEfetivo = atual.papel;
  if ("papel" in corpo) {
    if (!(PAPEIS as readonly string[]).includes(corpo.papel as string)) {
      return falha(400, "Papel deve ser admin ou atendente.");
    }
    papelEfetivo = corpo.papel as string;
    campos.push("papel = ?");
    valores.push(corpo.papel);
  }
  if ("ativo" in corpo) {
    if (typeof corpo.ativo !== "boolean") return falha(400, "ativo deve ser true ou false.");
    campos.push("ativo = ?");
    valores.push(corpo.ativo ? 1 : 0);
  }
  if ("funcao" in corpo) {
    const FUNCOES_VALIDAS = ["", "tecnico", "financeiro", "visualizador"] as const;
    if (!(FUNCOES_VALIDAS as readonly string[]).includes(corpo.funcao as string)) {
      return falha(400, "Função inválida (tecnico, financeiro ou visualizador).");
    }
    campos.push("funcao = ?");
    valores.push(papelEfetivo === "admin" ? "" : (corpo.funcao as string));
  } else if ("papel" in corpo && papelEfetivo === "admin") {
    // Promoveu a admin: limpa função operacional herdada.
    campos.push("funcao = ?");
    valores.push("");
  }
  if ("grupoId" in corpo) {
    if (corpo.grupoId === null || corpo.grupoId === "") {
      campos.push("grupo_id = ?");
      valores.push(null);
    } else {
      const gid = Number(corpo.grupoId);
      if (!Number.isInteger(gid) || gid < 1) return falha(400, "Grupo inválido.");
      const grupo = await buscarGrupo(db, gid, tenantId);
      if (!grupo) return falha(404, "Grupo não encontrado.");
      campos.push("grupo_id = ?");
      valores.push(gid);
    }
  }
  if ("senha" in corpo && corpo.senha !== undefined && corpo.senha !== "") {
    if (typeof corpo.senha !== "string" || corpo.senha.length < 8) {
      return falha(400, "A senha precisa de ao menos 8 caracteres.");
    }
    campos.push("senha_hash = ?");
    valores.push(await hashSenha(corpo.senha));
  }
  if (!campos.length) return falha(400, "Nada para atualizar.");

  campos.push("atualizado_em = ?");
  valores.push(agoraIso(), usuarioId);
  try {
    await atualizarUsuarioRepo(db, usuarioId, tenantId, campos, valores);
  } catch {
    return falha(409, "Já existe um usuário com este e-mail.");
  }
  if (corpo.ativo === false) {
    await apagarSessoesDoUsuario(db, usuarioId, tenantId).catch(() => undefined);
  }

  const atualizado = await buscarUsuarioPorId(db, usuarioId, tenantId);
  return { ok: true, usuario: resumoUsuario(atualizado!) };
}
