/**
 * Sessão e senha da conta do portal do cliente — espelho da autenticação interna, sobre as tabelas
 * `externo_*` e o cookie próprio.
 */

import bcrypt from "bcryptjs";
import { TRPCError } from "@trpc/server";
import { z } from "zod";

import { normalizarEmail } from "@shared/cadastroVerificacao";
import {
  ESCOPO_SENHA_CLIENTE,
  MENSAGEM_NEUTRA_SENHA_CLIENTE,
  linkRedefinicaoCliente,
} from "@shared/portalCliente";
import {
  avaliarEnvio as avaliarEnvioSenha,
  avaliarToken,
  baseUrlUtilizavel,
  expiraEmDe as expiraEmSenha,
} from "@shared/recuperacaoSenha";
import { problemaNaSenha } from "@shared/senha";
import { ENV } from "../../_core/env";
import { notificarAdmins } from "../../_core/notification";
import { apagarCookieCliente, gravarCookieCliente } from "../../_core/sessaoCliente";
import { contaProcedure, publicoClienteProcedure, routerCliente } from "../../_core/trpcCliente";
import {
  consumirTokenDaConta,
  getContaPorEmail,
  getContaPorId,
  getTokenDaConta,
  getTokenPorHash,
  limparTokensExpirados,
  listarLojas,
  listarPagadores,
  registrarAcessoConta,
  salvarTokenDaConta,
  trocarSenhaConta,
} from "../../db/externo";
import { enviarEmail } from "../../email";
import { mensagemRecuperacaoSenhaCliente, mensagemSenhaAlteradaCliente } from "../../emailMensagens";
import { LIMITE_PEDIDO_SENHA, exigirLimiteIp } from "../../limitePorIp";
import * as loginRateLimit from "../../loginRateLimit";
import { revalidarTodos } from "../../portalClienteAcesso";
import { hashDeToken, sortearTokenLongo } from "../../tokenDescartavel";
import { contasDemoPublicas, recusarSeContaDemo } from "../../demo";

const CREDENCIAIS_INVALIDAS = "E-mail ou senha inválidos.";

/**
 * Hash de mentira para conferir quando a conta NÃO existe. Sem ele, e-mail desconhecido responderia
 * na hora e e-mail com conta demoraria o tempo do bcrypt — o relógio contaria quem tem conta.
 */
let hashFicticio: string | null = null;
async function hashParaComparar(real: string | undefined): Promise<string> {
  if (real) return real;
  hashFicticio ??= await bcrypt.hash("conta-inexistente-portal-cliente", 10);
  return hashFicticio;
}

/**
 * Chave do bloqueio por tentativas, separada da interna: o `loginRateLimit` é um mapa só por
 * e-mail, e sem o prefixo um colaborador e um cliente com o mesmo endereço dividiriam o bloqueio.
 */
const chaveBloqueio = (email: string) => `cliente:${email}`;

export const sessaoRouter = routerCliente({
  /**
   * Quem está logado, os clientes pagadores da conta e as lojas de cada um. `null` sem sessão — a
   * tela decide para onde ir. As lojas de um pagador SUSPENSO não vão: a tela mostra só o aviso
   * dele (com 1.220 lojas, listá-las uma a uma suspensas seria uma parede).
   */
  /** Conta pública da demonstração para a tela de entrada — `null` fora do DEMO_MODE. */
  demo: publicoClienteProcedure.query(() => contasDemoPublicas("cliente")),

  eu: publicoClienteProcedure.query(async ({ ctx }) => {
    if (!ctx.conta) return null;
    const [pagadores, lojas] = await Promise.all([listarPagadores(ctx.conta.id), listarLojas(ctx.conta.id)]);
    return {
      nome: ctx.conta.nome,
      email: ctx.conta.email,
      pagadores: pagadores.map((p) => ({
        id: p.id,
        cnpj: p.cnpj,
        razaoSocial: p.razaoSocial,
        fantasia: p.fantasia,
        situacao: p.situacao,
        motivoSuspensao: p.motivoSuspensao,
        lojas:
          p.situacao === "ativo"
            ? lojas
                .filter((l) => l.pagadorId === p.id)
                .map((l) => ({
                  cnpj: l.cnpj,
                  codCliente: l.codCliente,
                  razaoSocial: l.razaoSocial,
                  fantasia: l.fantasia,
                }))
            : [],
      })),
    };
  }),

  entrar: publicoClienteProcedure
    .input(z.object({ email: z.string().trim().email().max(320), senha: z.string().min(1).max(200) }))
    .mutation(async ({ ctx, input }) => {
      const email = normalizarEmail(input.email);
      const bloqueioSeg = loginRateLimit.lockRemainingSeconds(chaveBloqueio(email));
      if (bloqueioSeg > 0) {
        throw new TRPCError({
          code: "TOO_MANY_REQUESTS",
          message: `Muitas tentativas. Aguarde ${bloqueioSeg}s e tente novamente.`,
        });
      }

      const conta = await getContaPorEmail(email);
      const confere = await bcrypt.compare(input.senha, await hashParaComparar(conta?.passwordHash));
      if (!conta || !confere) {
        loginRateLimit.recordLoginFailure(chaveBloqueio(email));
        throw new TRPCError({ code: "UNAUTHORIZED", message: CREDENCIAIS_INVALIDAS });
      }
      loginRateLimit.recordLoginSuccess(chaveBloqueio(email));

      /* Só depois da senha certa: revelar "desabilitada" antes contaria quem tem conta. */
      if (!conta.ativo) {
        throw new TRPCError({
          code: "FORBIDDEN",
          message: "Sua conta no portal está desabilitada. Fale com seu representante.",
        });
      }

      /*
        Confere todos os pagadores contra o ERP: e-mail trocado no cadastro suspende o acesso aqui,
        e o espelho das lojas é refeito (loja nova no grupo aparece, a que saiu some).
      */
      await revalidarTodos(conta.id, Date.now());
      await registrarAcessoConta(conta.id);
      await gravarCookieCliente(ctx.req, ctx.res, { contaId: conta.id, versao: conta.versaoSessao });
      return { success: true as const };
    }),

  sair: publicoClienteProcedure.mutation(({ ctx }) => {
    apagarCookieCliente(ctx.req, ctx.res);
    return { success: true as const };
  }),
});

export const senhaRouter = routerCliente({
  /**
   * Pede o link de nova senha. Resposta neutra sempre (salvo o limite por IP, que vem antes de olhar
   * o e-mail), e o e-mail sai em segundo plano.
   */
  pedir: publicoClienteProcedure
    .input(z.object({ email: z.string().trim().email().max(320) }))
    .mutation(async ({ ctx, input }) => {
      exigirLimiteIp(ctx.req, "pedir-senha", LIMITE_PEDIDO_SENHA);
      const neutra = { success: true as const, message: MENSAGEM_NEUTRA_SENHA_CLIENTE };
      const email = normalizarEmail(input.email);
      const agora = Date.now();

      await limparTokensExpirados(agora);

      const conta = await getContaPorEmail(email);
      if (!conta || !conta.ativo) return neutra;

      const envio = avaliarEnvioSenha(await getTokenDaConta(conta.id), agora);
      if (!envio.pode) return neutra;

      /*
        O link sai com o endereço DOS CLIENTES quando ele existe; antes disso, com o do portal (o
        `/cliente` responde em qualquer host). Guarda do endereço — ver `baseUrlUtilizavel`
        (vazamento de configuração no link, set/2026).
      */
      const base = ENV.publicClienteBaseUrl || ENV.publicBaseUrl;
      if (!baseUrlUtilizavel(base)) {
        console.error("[Portal do Cliente] Endereço público inválido — link de senha não enviado.");
        await notificarAdmins({
          title: "Recuperação de senha do Portal do Cliente indisponível",
          content:
            "O endereço público do portal do cliente (PUBLIC_CLIENTE_BASE_URL, ou PUBLIC_BASE_URL na falta dele) está inválido no .env, então o link não pode ser montado com segurança. Nenhum e-mail foi enviado.",
          actionUrl: "/admin",
          type: "system",
        });
        return neutra;
      }

      const token = sortearTokenLongo();
      await salvarTokenDaConta({
        contaId: conta.id,
        tokenHash: hashDeToken(ESCOPO_SENHA_CLIENTE, token),
        expiraEm: expiraEmSenha(agora),
        ultimoEnvioEm: agora,
        enviosNaJanela: envio.enviosNaJanela,
        janelaEnvioEm: envio.janelaEnvioEm,
      });

      void mensagemRecuperacaoSenhaCliente({
        para: conta.email,
        nome: conta.nome,
        link: linkRedefinicaoCliente(base, token, !!ENV.publicClienteBaseUrl),
      })
        .then(enviarEmail)
        .catch(async (erro) => {
          console.error("[Portal do Cliente] Falha ao enviar link de nova senha:", erro);
          await notificarAdmins({
            title: "Falha ao enviar e-mail de senha do Portal do Cliente",
            content:
              "Um cliente pediu uma nova senha e o envio falhou. Verifique a configuração de SMTP.",
            actionUrl: "/admin/emails",
            type: "system",
          });
        });

      return neutra;
    }),

  /** Confere o link SEM consumi-lo (antivírus abre links de e-mail sozinho — ver o fluxo interno). */
  validar: publicoClienteProcedure
    .input(z.object({ token: z.string().min(1).max(200) }))
    .query(async ({ input }) => {
      const linha = await getTokenPorHash(hashDeToken(ESCOPO_SENHA_CLIENTE, input.token));
      if (!linha) return { valido: false, mensagem: "Link inválido. Peça um novo." };
      const r = avaliarToken(linha, Date.now());
      return r.ok ? { valido: true, mensagem: null } : { valido: false, mensagem: r.mensagem };
    }),

  /** Troca a senha pelo link. Consome o token e derruba as sessões abertas. */
  redefinir: publicoClienteProcedure
    .input(z.object({ token: z.string().min(1).max(200), senha: z.string().max(200) }))
    .mutation(async ({ input }) => {
      const problema = problemaNaSenha(input.senha);
      if (problema) throw new TRPCError({ code: "BAD_REQUEST", message: problema });

      const linha = await getTokenPorHash(hashDeToken(ESCOPO_SENHA_CLIENTE, input.token));
      if (!linha) throw new TRPCError({ code: "BAD_REQUEST", message: "Link inválido. Peça um novo." });

      const decisao = avaliarToken(linha, Date.now());
      if (!decisao.ok) throw new TRPCError({ code: "BAD_REQUEST", message: decisao.mensagem });

      if (!(await consumirTokenDaConta(linha.id, Date.now()))) {
        throw new TRPCError({ code: "BAD_REQUEST", message: "Este link já foi usado. Peça um novo." });
      }

      const conta = await getContaPorId(linha.contaId);
      if (!conta) throw new TRPCError({ code: "NOT_FOUND", message: "Conta não encontrada." });

      await trocarSenhaConta(conta.id, await bcrypt.hash(input.senha, 10));
      await avisarSenhaAlterada(conta);
      return { success: true as const, message: "Senha alterada! Entre com a nova senha." };
    }),

  /** Troca a senha de dentro do portal. Mantém ESTA sessão e derruba as outras. */
  alterar: contaProcedure
    .input(z.object({ atual: z.string().min(1).max(200), nova: z.string().max(200) }))
    .mutation(async ({ ctx, input }) => {
      recusarSeContaDemo(ctx.conta.email);
      if (!(await bcrypt.compare(input.atual, ctx.conta.passwordHash))) {
        throw new TRPCError({ code: "BAD_REQUEST", message: "A senha atual não confere." });
      }
      const problema = problemaNaSenha(input.nova);
      if (problema) throw new TRPCError({ code: "BAD_REQUEST", message: problema });

      await trocarSenhaConta(ctx.conta.id, await bcrypt.hash(input.nova, 10));
      const atualizada = await getContaPorId(ctx.conta.id);
      if (atualizada) {
        await gravarCookieCliente(ctx.req, ctx.res, { contaId: atualizada.id, versao: atualizada.versaoSessao });
      }
      await avisarSenhaAlterada(ctx.conta);
      return { success: true as const };
    }),
});

/** O aviso sai SEMPRE; falhar aqui não desfaz a troca, que já aconteceu. */
async function avisarSenhaAlterada(conta: { email: string; nome: string }) {
  try {
    await enviarEmail(await mensagemSenhaAlteradaCliente({ para: conta.email, nome: conta.nome }));
  } catch (erro) {
    console.error("[Portal do Cliente] Falha ao avisar sobre a troca de senha:", erro);
  }
}
