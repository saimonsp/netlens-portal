import {
  apagarSessoesDoUsuario,
  contarUsuarios,
  criarSessao as criarSessaoRepo,
  destruirSessao as destruirSessaoRepo,
  buscarUsuarioAtivoPorEmail,
  buscarUsuarioPorEmailGlobal,
  buscarTentativasLogin,
  buscarTokenRecuperacao,
  buscarUsuarioPorEmail,
  buscarUsuarioPorId,
  inserirTokenRecuperacao,
  inserirUsuario,
  aplicarRedefinicaoSenha,
  atualizarSenha,
  limparTentativasLogin,
  registrarTentativaLogin,
} from "../infra/usuario-repository";
import {
  agoraIso,
  gerarToken,
  hashSenha,
  hashToken,
  isoDaquiPorHoras,
  verificarSenha,
} from "../util";
import { resolverTenantPadraoId } from "../infra/tenant-repository";
import type { Identidade } from "./identidade";
import { lerNome, normalizarEmail } from "./validacao";

/**
 * Casos de uso de sessão do painel (Fase C4): primeiro admin, entrar com
 * senha (+ rate-limit), sair, recuperação/redefinição/troca de senha e
 * a resolução do usuário no login com Google. Cookies e JSON são do
 * handler HTTP — daqui sai token/valores crus e resultados tipados.
 */

const SESSAO_VALIDADE_HORAS = 24 * 7;
const LIMITE_FALHAS_LOGIN = 5;
const JANELA_FALHAS_MIN = 15;

export async function criarSessao(
  db: D1Database,
  usuarioId: number,
  tenantId: number,
): Promise<string> {
  const token = gerarToken();
  const hash = await hashToken(token);
  const agora = agoraIso();
  await criarSessaoRepo(db, {
    tokenHash: hash,
    usuarioId,
    tenantId,
    agora,
    expiraEm: isoDaquiPorHoras(SESSAO_VALIDADE_HORAS),
  });
  return token;
}

export async function destruirSessao(
  db: D1Database,
  tokenSessao: string | null,
): Promise<void> {
  if (!tokenSessao) return;
  try {
    await destruirSessaoRepo(db, await hashToken(tokenSessao));
  } catch {
    // logout best-effort: o cookie é limpo de qualquer forma
  }
}

export async function estadoAuth(
  db: D1Database,
  googleConfigurado: boolean,
): Promise<{ temUsuarios: boolean; googleConfigurado: boolean }> {
  return {
    temUsuarios: (await contarUsuarios(db)) > 0,
    googleConfigurado,
  };
}

export interface UsuarioAutenticado {
  id: number;
  nome: string;
  email: string;
  papel: "admin" | "atendente";
}

type Falha = { ok: false; status: number; erro: string };
function falha(status: number, erro: string): Falha {
  return { ok: false, status, erro };
}

/** POST /api/auth/primeiro-admin — só enquanto não há nenhum usuário. */
export async function primeiroAdmin(
  db: D1Database,
  entrada: { corpoValido: boolean; corpo?: Record<string, unknown> },
  tenantId: number,
): Promise<{ ok: true; usuario: UsuarioAutenticado; token: string } | Falha> {
  if ((await contarUsuarios(db)) > 0) {
    return falha(409, "Já existe um usuário cadastrado. Faça login.");
  }
  if (!entrada.corpoValido) return falha(400, "Corpo inválido: esperado JSON.");
  const corpo = entrada.corpo as Record<string, unknown>;
  const nome = lerNome(corpo.nome);
  const email = normalizarEmail(corpo.email);
  const senha = typeof corpo.senha === "string" ? corpo.senha : "";
  if (!nome) return falha(400, "Informe o nome (até 80 caracteres).");
  if (!email) return falha(400, "Informe um e-mail válido.");
  if (senha.length < 8) return falha(400, "A senha precisa de ao menos 8 caracteres.");

  const hash = await hashSenha(senha);
  const agora = agoraIso();
  const usuarioId = await inserirUsuario(db, {
    nome,
    email,
    senhaHash: hash,
    papel: "admin",
    funcao: "",
    grupoId: null,
    tenantId,
    agora,
  });
  const token = await criarSessao(db, usuarioId, tenantId);
  return {
    ok: true,
    usuario: { id: usuarioId, nome, email, papel: "admin" },
    token,
  };
}

/** Falhas recentes de login para o e-mail (janela deslizante simples). */
async function tentativasRecentes(
  db: D1Database,
  email: string,
  tenantId: number,
): Promise<number> {
  if (!email) return 0;
  const row = await buscarTentativasLogin(db, email, tenantId);
  if (!row) return 0;
  const idadeMin = (Date.now() - new Date(row.atualizadoEm).getTime()) / 60000;
  return idadeMin <= JANELA_FALHAS_MIN ? row.tentativas : 0;
}

async function registrarFalhaLogin(
  db: D1Database,
  email: string,
  tenantId: number,
): Promise<void> {
  if (!email) return;
  const atual = await tentativasRecentes(db, email, tenantId);
  await registrarTentativaLogin(db, email, tenantId, atual + 1, agoraIso()).catch(
    () => undefined,
  );
}

async function limparFalhasLogin(
  db: D1Database,
  email: string,
  tenantId: number,
): Promise<void> {
  if (!email) return;
  await limparTentativasLogin(db, email, tenantId).catch(() => undefined);
}

/** POST /api/auth/login */
export async function entrar(
  db: D1Database,
  corpo: Record<string, unknown>,
): Promise<{ ok: true; usuario: UsuarioAutenticado; token: string } | Falha> {
  const email = normalizarEmail(corpo.email);
  const senha = typeof corpo.senha === "string" ? corpo.senha : "";
  const chaveTentativas =
    typeof corpo.email === "string" ? corpo.email.trim().toLowerCase().slice(0, 120) : "";
  // Sem slug: o tenant do login é o do usuário daquele e-mail
  // (primeiro por id), ou o tenant padrão se o e-mail é desconhecido.
  const usuarioGlobal = email
    ? await buscarUsuarioPorEmailGlobal(db, email).catch(() => null)
    : null;
  const tenantId = usuarioGlobal?.tenant_id ?? (await resolverTenantPadraoId(db));

  if ((await tentativasRecentes(db, chaveTentativas, tenantId)) >= LIMITE_FALHAS_LOGIN) {
    return falha(429, "Muitas tentativas de login. Aguarde 15 minutos e tente de novo.");
  }
  if (!email || !senha) {
    await registrarFalhaLogin(db, chaveTentativas, tenantId);
    return falha(401, "E-mail ou senha inválidos.");
  }

  const row = await buscarUsuarioPorEmail(db, email, tenantId);
  if (!row || row.ativo !== 1 || !(await verificarSenha(senha, row.senha_hash))) {
    await registrarFalhaLogin(db, chaveTentativas, tenantId);
    return falha(401, "E-mail ou senha inválidos.");
  }
  await limparFalhasLogin(db, chaveTentativas, tenantId);
  const token = await criarSessao(db, row.id, tenantId);
  return {
    ok: true,
    usuario: {
      id: row.id,
      nome: row.nome,
      email: row.email,
      papel: row.papel === "admin" ? "admin" : "atendente",
    },
    token,
  };
}

/**
 * POST /api/auth/recuperar — sempre ok (não revela se o e-mail existe).
 * O handler entrega `origin` e a porta de e-mail (Resend fica no adapter).
 */
export async function recuperarSenha(
  db: D1Database,
  corpo: Record<string, unknown>,
  destino: {
    origin: string;
    enviarEmail: (assunto: string, texto: string) => Promise<unknown>;
  },
): Promise<{ ok: true }> {
  const email = normalizarEmail(corpo.email);
  if (email) {
    const encontrado = await buscarUsuarioAtivoPorEmail(db, email).catch(() => null);
    if (encontrado) {
      const token = gerarToken();
      await inserirTokenRecuperacao(db, {
        tokenHash: await hashToken(token),
        usuarioId: encontrado.id,
        tenantId: encontrado.tenantId,
        agora: agoraIso(),
        expiraEm: isoDaquiPorHoras(1),
      });
      const link = `${destino.origin}/login?redefinir=${encodeURIComponent(token)}`;
      await destino.enviarEmail(
        "NetLens — redefinir sua senha",
        `Recebemos um pedido para redefinir a senha do painel NetLens.\n\nAbra o link (válido por 1 hora):\n${link}\n\nSe não foi você, ignore este e-mail.`,
      );
    }
  }
  return { ok: true };
}

/** POST /api/auth/redefinir-senha {token, novaSenha} */
export async function redefinirSenha(
  db: D1Database,
  corpo: Record<string, unknown>,
): Promise<{ ok: true } | Falha> {
  const token = typeof corpo.token === "string" ? corpo.token : "";
  const novaSenha = typeof corpo.novaSenha === "string" ? corpo.novaSenha : "";
  if (novaSenha.length < 8) return falha(400, "A nova senha precisa de ao menos 8 caracteres.");
  if (!token || token.length > 200) return falha(400, "Link inválido ou expirado.");

  const hash = await hashToken(token);
  const row = await buscarTokenRecuperacao(db, hash);
  if (!row || row.usadoEm !== null || new Date(row.expiraEm).getTime() <= Date.now()) {
    return falha(400, "Link inválido ou expirado.");
  }
  const agora = agoraIso();
  await aplicarRedefinicaoSenha(db, {
    usuarioId: row.usuarioId,
    tenantId: row.tenantId,
    senhaHash: await hashSenha(novaSenha),
    agora,
    tokenHash: hash,
  });
  return { ok: true };
}

/** POST /api/auth/trocar-senha {senhaAtual, novaSenha} — usuário logado. */
export async function trocarMinhaSenha(
  db: D1Database,
  identidade: Identidade | null,
  tokenSessaoAtual: string | null,
  entrada: { corpoValido: boolean; corpo?: Record<string, unknown> },
): Promise<{ ok: true } | Falha> {
  if (!identidade) return falha(401, "Não autenticado.");
  if (identidade.usuarioId === null) {
    return falha(400, "A conta local de desenvolvimento não tem senha.");
  }
  if (!entrada.corpoValido) return falha(400, "Corpo inválido: esperado JSON.");
  const corpo = entrada.corpo as Record<string, unknown>;
  const senhaAtual = typeof corpo.senhaAtual === "string" ? corpo.senhaAtual : "";
  const novaSenha = typeof corpo.novaSenha === "string" ? corpo.novaSenha : "";
  if (novaSenha.length < 8) return falha(400, "A nova senha precisa de ao menos 8 caracteres.");

  const row = await buscarUsuarioPorId(db, identidade.usuarioId, identidade.tenantId);
  if (!row || !(await verificarSenha(senhaAtual, row.senha_hash))) {
    return falha(401, "Senha atual incorreta.");
  }
  await atualizarSenha(
    db,
    identidade.usuarioId,
    identidade.tenantId,
    await hashSenha(novaSenha),
    agoraIso(),
  );

  // Mantém a sessão atual; derruba as demais.
  if (tokenSessaoAtual) {
    await apagarSessoesDoUsuario(
      db,
      identidade.usuarioId,
      identidade.tenantId,
      await hashToken(tokenSessaoAtual),
    ).catch(() => undefined);
  }
  return { ok: true };
}

/**
 * Resolução do usuário no callback do Google (regra de negócio):
 * e-mail cadastrado e ativo entra; desconhecido só auto-cadastra como
 * atendente com `GOOGLE_PERMITIR_CADASTRO=1`.
 */
export async function entrarComGoogle(
  db: D1Database,
  entrada: {
    email: string;
    nomeClaims: string;
    permitirCadastro: boolean;
    tenantPadraoId: number;
  },
): Promise<
  { ok: true; usuarioId: number; tenantId: number } | { ok: false; erroCodigo: string }
> {
  let usuario = await buscarUsuarioPorEmailGlobal(db, entrada.email);
  const tenantId = usuario?.tenant_id ?? entrada.tenantPadraoId;
  if (!usuario) {
    if (!entrada.permitirCadastro) {
      return { ok: false, erroCodigo: "google_nao_cadastrado" };
    }
    const nome = (entrada.nomeClaims || entrada.email.split("@")[0]).slice(0, 80);
    const agora = agoraIso();
    const usuarioId = await inserirUsuario(db, {
      nome,
      email: entrada.email,
      senhaHash: await hashSenha(gerarToken()),
      papel: "atendente",
      funcao: "",
      grupoId: null,
      tenantId,
      agora,
    });
    usuario = {
      id: usuarioId,
      nome,
      email: entrada.email,
      senha_hash: "",
      papel: "atendente",
      ativo: 1,
      criado_em: agora,
      atualizado_em: agora,
      tenant_id: tenantId,
      funcao: "",
      grupo_id: null,
    };
  }
  if (usuario.ativo !== 1) return { ok: false, erroCodigo: "conta_desativada" };
  return { ok: true, usuarioId: usuario.id, tenantId };
}
