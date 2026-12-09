/**
 * PRIMEIRO ACESSO do portal do cliente: CNPJ do CLIENTE PAGADOR + e-mail → código no e-mail DO
 * CADASTRO dele → senha. Feito o acesso, a conta vê todas as lojas que esse pagador paga.
 *
 * Três passos, cada um com a sua guarda:
 * 1. `pedirCodigo` — resposta SEMPRE neutra (não revela quem é cliente, nem quem é pagador).
 * 2. `confirmarCodigo` — confere o código; se a pessoa já tem conta, só liga o pagador e entra.
 * 3. `criarConta` — quem ainda não tem conta escolhe nome e senha, numa janela própria.
 */

import bcrypt from "bcryptjs";
import type { Request, Response } from "express";
import { TRPCError } from "@trpc/server";
import { z } from "zod";

import {
  CODIGO_DIGITOS,
  avaliarConfirmacao,
  avaliarEnvio,
  codigoBemFormado,
  expiraEmDe,
  normalizarEmail,
} from "@shared/cadastroVerificacao";
import {
  MENSAGEM_NEUTRA_CLIENTE,
  TEXTO_SUSPENSAO,
  cnpjDigitado,
  conclusaoNoPrazo,
  ehClientePagador,
  emailConfereComCadastro,
  escopoCodigoCliente,
  lojaDeEntrada,
  nomeDaLoja,
  origemDaCampanha,
  podePedirAcesso,
  type CadastroCliente,
} from "@shared/portalCliente";
import { visitanteValido, type EtapaCampanha } from "@shared/portalClienteCampanha";
import { CHAVE_WHATSAPP_CLIENTE, numeroWhatsApp } from "@shared/portalClienteContato";
import { problemaNaSenha } from "@shared/senha";
import { notificarAdmins } from "../../_core/notification";
import { gravarCookieCliente } from "../../_core/sessaoCliente";
import { publicoClienteProcedure, routerCliente } from "../../_core/trpcCliente";
import {
  criarConta,
  espelharLojasDoPagador,
  getContaPorEmail,
  getPendencia,
  ligarPagador,
  limparPendenciasExpiradas,
  marcarPendenciaVerificada,
  registrarAcessoConta,
  registrarTentativaPendencia,
  removerPendencia,
  salvarPendencia,
  type Pendencia,
} from "../../db/externo";
import { registrarEtapaCampanha } from "../../db/externoCampanha";
import { getParamString } from "../../db/parametros";
import { enviarEmail } from "../../email";
import { mensagemPrimeiroAcessoCliente } from "../../emailMensagens";
import { LIMITE_LEITURA_CAMPANHA, LIMITE_PEDIDO_CODIGO, cabeNoLimiteIp, exigirLimiteIp } from "../../limitePorIp";
import { buscarCadastro, buscarLojasDoPagador } from "../../portalClienteAcesso";
import { hashDeToken, sortearCodigoNumerico, tokenConfere } from "../../tokenDescartavel";

const CODIGO_INVALIDO = "Código inválido ou vencido. Peça um novo código.";

const identificacao = z.object({
  cnpj: z.string().min(1).max(30),
  email: z.string().trim().email().max(320),
});

/*
  Campos do medidor de campanhas (docs/divulgacao-folheto-nf.md). Aceitam qualquer texto curto e
  são validados DEPOIS: fora do formato, o evento é descartado — nunca recusa o pedido.
*/
const campanha = {
  origem: z.string().max(200).nullish(),
  visitante: z.string().max(200).nullish(),
};

/**
 * Medidor de campanhas: grava que este aparelho chegou à etapa. NUNCA lança — falha no medidor
 * vai para o log, e o acesso do cliente segue como se ele não existisse.
 */
async function registrarEtapa(etapa: EtapaCampanha, origemBruta: unknown, visitanteBruto: unknown) {
  const origem = origemDaCampanha(origemBruta);
  const visitante = visitanteValido(visitanteBruto);
  if (!origem || !visitante) return;
  try {
    await registrarEtapaCampanha({ origem, etapa, visitante, agora: Date.now() });
  } catch (erro) {
    console.error("[Portal do Cliente] Falha ao registrar etapa da campanha:", erro);
  }
}

function cnpjOuRecusa(valor: string): string {
  const cnpj = cnpjDigitado(valor);
  /* Forma do CNPJ não é segredo de ninguém: dizer "inválido" aqui não revela se é cliente. */
  if (!cnpj) throw new TRPCError({ code: "BAD_REQUEST", message: "Informe um CNPJ válido." });
  return cnpj;
}

/** A pendência do CNPJ, só se foi pedida para ESTE e-mail. Qualquer outra coisa é "código inválido". */
async function pendenciaDe(cnpj: string, email: string): Promise<Pendencia> {
  const pend = await getPendencia(cnpj);
  if (!pend || pend.email !== email) throw new TRPCError({ code: "BAD_REQUEST", message: CODIGO_INVALIDO });
  return pend;
}

/**
 * As lojas que o pagador da pendência paga AGORA. Buscadas antes de criar conta ou ligar qualquer
 * coisa: se a API falhar aqui, nada foi gravado e a pessoa repete o passo com o mesmo código
 * (a pendência segue conferida dentro da janela).
 */
async function lojasDaPendencia(pend: Pendencia): Promise<CadastroCliente[]> {
  const lojas = pend.codCliente === null ? [] : await buscarLojasDoPagador(pend.codCliente);
  /* Deixou de ser pagador entre o pedido do código e a confirmação. */
  if (lojas.length === 0) {
    throw new TRPCError({ code: "PRECONDITION_FAILED", message: TEXTO_SUSPENSAO["nao-e-pagador"] });
  }
  return lojas;
}

/** Liga o pagador da pendência à conta, espelha as lojas dele, encerra a pendência e abre a sessão. */
async function entrarComPagador(
  ctx: { req: Request; res: Response },
  conta: { id: number; versaoSessao: number },
  pend: Pendencia,
  lojas: CadastroCliente[],
  agora: number,
) {
  const pagador = await ligarPagador({
    contaId: conta.id,
    codPagador: pend.codCliente!,
    cnpj: pend.cnpj,
    razaoSocial: pend.razaoSocial,
    fantasia: pend.fantasia,
    emailCadastro: pend.email,
    agora,
  });
  await espelharLojasDoPagador(conta.id, pagador.id, lojas);
  await removerPendencia(pend.id);
  await registrarAcessoConta(conta.id);
  await gravarCookieCliente(ctx.req, ctx.res, { contaId: conta.id, versao: conta.versaoSessao });
  return { status: "entrou" as const, cnpj: lojaDeEntrada(pend.cnpj, lojas) ?? pend.cnpj };
}

export const acessoRouter = routerCliente({
  /**
   * O WhatsApp de atendimento do portal (Administração → Parâmetros, `PORTAL_CLIENTE_WHATSAPP`), já
   * validado — `null` quando vazio ou inválido, e a tela volta ao texto de antes. Público porque a
   * tela de código, sem sessão, é a que mais precisa dele; o número já é de atendimento ao público.
   */
  contato: publicoClienteProcedure.query(async () => ({
    whatsapp: numeroWhatsApp(await getParamString(CHAVE_WHATSAPP_CLIENTE, "")),
  })),

  /**
   * ⚠️ Responde a MESMA coisa sempre — CNPJ que não é cliente, que não é pagador, e-mail que não
   * confere, teto atingido ou sucesso. O caminho do sucesso também não pode DEMORAR mais que os
   * outros: o e-mail sai em segundo plano, senão o tempo de resposta contaria quem é cliente.
   * A única recusa explícita é o limite por IP, que vem antes de olhar o CNPJ e por isso não revela
   * nada sobre ele (`server/limitePorIp.ts`).
   */
  /**
   * Medidor de campanhas: a página abriu pelo link/QR de uma campanha (`?o=`). Responde sempre
   * igual e nunca recusa — nem quando passa do limite por IP (o registro só é descartado): é uma
   * chamada que a tela faz sozinha, e erro nela apareceria para quem só abriu a página.
   */
  registrarLeitura: publicoClienteProcedure
    .input(z.object(campanha))
    .mutation(async ({ ctx, input }) => {
      if (cabeNoLimiteIp(ctx.req, "campanha-leitura", LIMITE_LEITURA_CAMPANHA)) {
        await registrarEtapa("leitura", input.origem, input.visitante);
      }
      return { success: true as const };
    }),

  pedirCodigo: publicoClienteProcedure.input(identificacao.extend(campanha)).mutation(async ({ ctx, input }) => {
    exigirLimiteIp(ctx.req, "pedir-codigo", LIMITE_PEDIDO_CODIGO);
    const neutra = { success: true as const, message: MENSAGEM_NEUTRA_CLIENTE };
    const cnpj = cnpjOuRecusa(input.cnpj);
    /*
      Antes de olhar o CNPJ e em todo pedido igual, cliente ou não: o medidor conta quem PEDIU (é o
      que separa "leu o QR e desistiu" de "pediu e o código não chegou"), e gravar só no sucesso
      faria o tempo de resposta voltar a contar quem é cliente.
    */
    await registrarEtapa("pedido_codigo", input.origem, input.visitante);
    const email = normalizarEmail(input.email);
    const agora = Date.now();

    await limparPendenciasExpiradas(agora);

    const cadastro = await buscarCadastro(cnpj);
    if (!podePedirAcesso(cadastro) || !emailConfereComCadastro(cadastro, email)) return neutra;

    /* Só o CLIENTE PAGADOR entra (nov/2026): a filial que tem outro pagador não recebe código. */
    const lojas = cadastro.codCliente === null ? [] : await buscarLojasDoPagador(cadastro.codCliente);
    if (!ehClientePagador(cadastro, lojas)) return neutra;

    /*
      O destino sai do CADASTRO, não do formulário. Os dois coincidem (é o que acabou de ser
      conferido), mas escrever assim torna a garantia estrutural: quem preenche não escolhe para
      onde o código vai.
    */
    const destino = cadastro.emails.find((e) => e === email);
    if (!destino) return neutra;

    const envio = avaliarEnvio(await getPendencia(cnpj), agora);
    if (!envio.pode) return neutra;

    const codigo = sortearCodigoNumerico(CODIGO_DIGITOS);
    /* Grava ANTES de enviar — mesma razão do cadastro interno: o teto tem de valer de fato. */
    await salvarPendencia({
      cnpj,
      email: destino,
      codCliente: cadastro.codCliente,
      razaoSocial: cadastro.razaoSocial,
      fantasia: cadastro.fantasia,
      codigoHash: hashDeToken(escopoCodigoCliente(cnpj, destino), codigo),
      expiraEm: expiraEmDe(agora),
      ultimoEnvioEm: agora,
      enviosNaJanela: envio.enviosNaJanela,
      janelaEnvioEm: envio.janelaEnvioEm,
    });

    void mensagemPrimeiroAcessoCliente({ para: destino, loja: nomeDaLoja(cadastro), codigo })
      .then(enviarEmail)
      .catch(async (erro) => {
        /* A falha não sobe para a tela (confirmaria que o CNPJ é cliente) — vai ao log e ao sino. */
        console.error("[Portal do Cliente] Falha ao enviar código do primeiro acesso:", erro);
        await notificarAdmins({
          title: "Falha ao enviar código do Portal do Cliente",
          content:
            "Um cliente pediu o primeiro acesso ao portal e o e-mail com o código não saiu. Verifique a configuração de SMTP — enquanto isso, nenhum cliente consegue entrar pela primeira vez.",
          actionUrl: "/admin/emails",
          type: "system",
        });
      });

    return neutra;
  }),

  /**
   * Confere o código e decide a qual conta o pagador vai:
   * - **com sessão aberta** ("Adicionar cliente pagador"): à conta da sessão. O pagador novo pode ter
   *   OUTRO e-mail no cadastro, e quem digitou o código provou que abre essa caixa também — a prova é
   *   a mesma do primeiro acesso.
   * - sem sessão, e com conta para este e-mail: a essa conta, e já entra;
   * - sem sessão e sem conta: segue para `criarConta`.
   */
  confirmarCodigo: publicoClienteProcedure
    .input(identificacao.extend({ codigo: z.string().max(20) }))
    .mutation(async ({ ctx, input }) => {
      const cnpj = cnpjOuRecusa(input.cnpj);
      const email = normalizarEmail(input.email);
      const agora = Date.now();
      const pend = await pendenciaDe(cnpj, email);

      /* Forma errada não gasta tentativa: é engano de digitação, não chute. */
      if (!codigoBemFormado(input.codigo)) {
        throw new TRPCError({ code: "BAD_REQUEST", message: "Informe o código completo." });
      }
      const confere = tokenConfere(escopoCodigoCliente(cnpj, email), input.codigo, pend.codigoHash);

      /* Código já conferido antes (a pessoa voltou à tela): vale dentro da janela de concluir. */
      const jaConferido = pend.verificadaEm !== null && conclusaoNoPrazo(pend.verificadaEm, agora);
      if (!(jaConferido && confere)) {
        const decisao = avaliarConfirmacao(pend, confere, agora);
        if (!decisao.ok) {
          if (decisao.motivo === "incorreto") await registrarTentativaPendencia(pend.id, pend.tentativas);
          throw new TRPCError({ code: "BAD_REQUEST", message: decisao.mensagem });
        }
        await marcarPendenciaVerificada(pend.id, agora);
      }

      const conta = ctx.conta ?? (await getContaPorEmail(email));
      if (!conta) return { status: "criar-conta" as const };
      if (!conta.ativo) {
        throw new TRPCError({
          code: "FORBIDDEN",
          message: "Sua conta no portal está desabilitada. Fale com seu representante.",
        });
      }
      return entrarComPagador(ctx, conta, pend, await lojasDaPendencia(pend), agora);
    }),

  /** Conclui o primeiro acesso de quem ainda não tem conta: nome + senha, e já entra. */
  criarConta: publicoClienteProcedure
    .input(
      identificacao.extend({
        codigo: z.string().max(20),
        nome: z.string().trim().min(2, "Informe o seu nome.").max(120),
        senha: z.string().max(200),
        /*
          Campanha que trouxe a pessoa (`?o=` do link de divulgação). Aceita qualquer texto curto e
          valida DEPOIS, em `origemDaCampanha`: origem fora do formato é ignorada, nunca recusa a
          conta — quem chegou por um link editado não pode ficar sem acesso por isso.
        */
        origem: z.string().max(200).nullish(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const problema = problemaNaSenha(input.senha);
      if (problema) throw new TRPCError({ code: "BAD_REQUEST", message: problema });

      const cnpj = cnpjOuRecusa(input.cnpj);
      const email = normalizarEmail(input.email);
      const agora = Date.now();
      const pend = await pendenciaDe(cnpj, email);

      if (
        !conclusaoNoPrazo(pend.verificadaEm, agora) ||
        !tokenConfere(escopoCodigoCliente(cnpj, email), input.codigo, pend.codigoHash)
      ) {
        throw new TRPCError({ code: "BAD_REQUEST", message: CODIGO_INVALIDO });
      }

      if (await getContaPorEmail(email)) {
        throw new TRPCError({
          code: "CONFLICT",
          message: "Este e-mail já tem conta no portal. Entre com a sua senha.",
        });
      }

      /* ANTES de criar a conta: se a API falhar, nada foi gravado e o passo pode ser repetido. */
      const lojas = await lojasDaPendencia(pend);

      let conta;
      try {
        conta = await criarConta({
          email,
          nome: input.nome,
          passwordHash: await bcrypt.hash(input.senha, 10),
          origem: origemDaCampanha(input.origem),
        });
      } catch (erro) {
        /* Dois envios simultâneos: a UNIQUE do e-mail barra o segundo. */
        if (await getContaPorEmail(email)) {
          throw new TRPCError({
            code: "CONFLICT",
            message: "Este e-mail já tem conta no portal. Entre com a sua senha.",
          });
        }
        throw erro;
      }
      return entrarComPagador(ctx, conta, pend, lojas, agora);
    }),
});
