import { z } from "zod";
import { TRPCError } from "@trpc/server";

import { protectedProcedure, router } from "../_core/trpc";
import {
  getPersonalizacaoEmail,
  listarPersonalizacoes,
  restaurarPadraoEmail,
  salvarPersonalizacaoEmail,
} from "../db/emailTemplate";
import { emailConfigurado, enviarEmail } from "../email";
import { montarComConfig } from "../emailMensagens";
import {
  MODELOS_EMAIL,
  acharModelo,
  exemplosDe,
  validarConfig,
  type ConfigEmail,
} from "../../shared/emailTemplates";
import { getUserById } from "../db";

/**
 * Modelos de e-mail — tela de Administração.
 *
 * Administração é **adminOnly** (não passa pela `PERMISSION_TREE`), então a régua aqui é o papel,
 * como nas outras telas da área.  A checagem é por endpoint e não só na tela: o `ProtectedRoute`
 * das rotas `/admin/*` só exige sessão, então o servidor é o único lugar onde "é admin" de fato
 * vale.
 */

/** Teto do data URI da marca: `TEXT` do MySQL guarda 64 KB. Mesma régua do `avatarUrl`. */
const MAX_LOGO = 60_000;

const configSchema = z.object({
  assunto: z.string().min(1).max(300),
  corCabecalho: z.string().regex(/^#[0-9a-fA-F]{6}$/),
  mostrarLogo: z.boolean(),
  titulo: z.string().min(1).max(120),
  saudacao: z.string().max(300),
  instrucao: z.string().max(1000),
  rotuloBotao: z.string().max(80),
  validade: z.string().max(500),
  aviso: z.string().max(1000),
  rodape: z.string().max(300),
});

function exigirAdmin(ctx: { user: { role: string } }) {
  if (ctx.user.role !== "admin") {
    throw new TRPCError({ code: "FORBIDDEN", message: "Acesso negado" });
  }
}

/** Valida pelas regras puras e devolve BAD_REQUEST com a primeira queixa. */
function exigirConfigValida(modeloId: string, config: ConfigEmail) {
  const modelo = acharModelo(modeloId);
  if (!modelo) {
    throw new TRPCError({ code: "NOT_FOUND", message: "Modelo de e-mail desconhecido." });
  }
  const erros = validarConfig(modelo, config);
  if (erros.length > 0) {
    throw new TRPCError({ code: "BAD_REQUEST", message: erros[0].mensagem });
  }
  return modelo;
}

export const emailTemplatesRouter = router({
  /** Catálogo dos modelos + estado de cada um — alimenta a lista da tela. */
  listar: protectedProcedure.query(async ({ ctx }) => {
    exigirAdmin(ctx);

    const personalizados = await listarPersonalizacoes();
    /* Os autores em UMA busca, não um `getUserById` por linha. */
    const autores = new Map<number, string>();
    for (const { atualizadoPorId } of Array.from(personalizados.values())) {
      if (atualizadoPorId !== null && !autores.has(atualizadoPorId)) {
        const u = await getUserById(atualizadoPorId);
        autores.set(atualizadoPorId, u?.name ?? "");
      }
    }

    return MODELOS_EMAIL.map((m) => {
      const p = personalizados.get(m.id);
      return {
        id: m.id,
        nome: m.nome,
        descricao: m.descricao,
        destaque: m.destaque,
        variaveis: m.variaveis,
        obrigatorias: m.obrigatorias,
        padrao: !p,
        atualizadoEm: p?.atualizadoEm ?? null,
        atualizadoPor: p?.atualizadoPorId ? (autores.get(p.atualizadoPorId) ?? null) : null,
      };
    });
  }),

  /** Configuração vigente de um modelo (personalizada ou padrão). */
  obter: protectedProcedure
    .input(z.object({ modeloId: z.string() }))
    .query(async ({ ctx, input }) => {
      exigirAdmin(ctx);
      const modelo = acharModelo(input.modeloId);
      if (!modelo) {
        throw new TRPCError({ code: "NOT_FOUND", message: "Modelo de e-mail desconhecido." });
      }

      const p = await getPersonalizacaoEmail(input.modeloId);
      const autor = p.atualizadoPorId ? await getUserById(p.atualizadoPorId) : null;

      return {
        config: p.config,
        logoDataUri: p.logoDataUri,
        padrao: p.padrao,
        atualizadoEm: p.atualizadoEm,
        atualizadoPor: autor?.name ?? null,
        /* O padrão de fábrica viaja junto: é o que o botão "restaurar" mostra sem outra chamada. */
        padraoDeFabrica: modelo.padrao,
        exemplos: exemplosDe(modelo),
      };
    }),

  salvar: protectedProcedure
    .input(
      z.object({
        modeloId: z.string(),
        config: configSchema,
        logoDataUri: z
          .string()
          .max(MAX_LOGO, "A imagem é muito grande. Use uma versão menor.")
          .refine((v) => v.startsWith("data:image/"), "A marca deve ser uma imagem.")
          .nullable(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      exigirAdmin(ctx);
      exigirConfigValida(input.modeloId, input.config);

      await salvarPersonalizacaoEmail({
        modeloId: input.modeloId,
        config: input.config,
        logoDataUri: input.logoDataUri,
        usuarioId: ctx.user.id,
      });
      return { success: true };
    }),

  restaurarPadrao: protectedProcedure
    .input(z.object({ modeloId: z.string() }))
    .mutation(async ({ ctx, input }) => {
      exigirAdmin(ctx);
      await restaurarPadraoEmail(input.modeloId);
      return { success: true };
    }),

  /**
   * Envia o modelo para o próprio administrador.
   *
   * O destino é o e-mail de QUEM ESTÁ LOGADO, nunca um endereço vindo do cliente: um "enviar
   * teste" que aceita destinatário arbitrário é um relé de spam autenticado com a nossa marca e o
   * nosso domínio.
   *
   * Envia o que está na TELA (a config vem no input, não do banco), senão só daria para testar
   * depois de salvar — e o ponto do teste é justamente decidir se vale salvar.
   */
  enviarTeste: protectedProcedure
    .input(z.object({ modeloId: z.string(), config: configSchema }))
    .mutation(async ({ ctx, input }) => {
      exigirAdmin(ctx);
      const modelo = exigirConfigValida(input.modeloId, input.config);

      if (!emailConfigurado()) {
        throw new TRPCError({
          code: "PRECONDITION_FAILED",
          message: "SMTP não configurado no servidor.",
        });
      }

      const destino = ctx.user.email;
      if (!destino) {
        throw new TRPCError({
          code: "PRECONDITION_FAILED",
          message: "Sua conta não tem e-mail cadastrado.",
        });
      }

      /* Monta do que está na TELA, sem gravar — a marca vem do banco porque ela não está no input. */
      const { logoDataUri } = await getPersonalizacaoEmail(input.modeloId);

      try {
        await enviarEmail(
          montarComConfig(modelo, input.config, logoDataUri, destino, exemplosDe(modelo)),
        );
      } catch (erro) {
        console.error("[E-mail] Falha no envio de teste:", erro);
        throw new TRPCError({
          code: "INTERNAL_SERVER_ERROR",
          message: "Não foi possível enviar. Verifique a configuração de SMTP do servidor.",
        });
      }

      return { success: true, destino };
    }),
});
