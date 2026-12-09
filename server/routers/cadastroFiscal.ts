import { z } from "zod";
import * as XLSX from "xlsx";
import { TRPCError } from "@trpc/server";

import { ACTIONS, MODULES } from "@shared/permissions";
import { COLUNAS_FISCAL } from "@shared/cadastroFiscal";
import { hojeSP } from "@shared/datas";
import { larguraDasColunas } from "@shared/planilha";
import { protectedProcedure, router } from "../_core/trpc";
import { requirePermission } from "../permissionMiddleware";
import {
  enfileirarTeste,
  lerConfigAlerta,
  listarProdutosFiscais,
  salvarConfigAlerta,
} from "../cadastroFiscal";

const lerPainel = requirePermission(MODULES.RELATORIOS_CADASTRO_FISCAL, ACTIONS.READ);
/* Mexer no alerta é "Editar" (decisão do negócio, out/2026): concedível a quem cuida do fiscal sem
   torná-lo admin, e separado de quem só consulta a lista. */
const editarAlerta = requirePermission(MODULES.RELATORIOS_CADASTRO_FISCAL, ACTIONS.UPDATE);

const configSchema = z
  .object({
    ativo: z.boolean(),
    destinoIds: z.array(z.number().int().positive()).max(50),
    diasSemana: z.array(z.number().int().min(0).max(6)).max(7),
    horaInicio: z.number().int().min(0).max(23),
    /* Até 24 porque o `AgendaConfig` oferece "24:00"; a checagem trata como 23h (`ehHoraDeChecar`). */
    horaFim: z.number().int().min(0).max(24),
  })
  .superRefine((v, ctx) => {
    if (v.horaFim < v.horaInicio) {
      ctx.addIssue({ code: "custom", path: ["horaFim"], message: "A última checagem não pode ser antes da primeira." });
    }
    /* Ligado e sem ninguém para receber seria um alerta que parece configurado e não chega a
       lugar nenhum — recusa aqui, não só na tela. */
    if (v.ativo && v.destinoIds.length === 0) {
      ctx.addIssue({ code: "custom", path: ["destinoIds"], message: "Escolha ao menos um contato para receber o alerta." });
    }
    if (v.ativo && v.diasSemana.length === 0) {
      ctx.addIssue({ code: "custom", path: ["diasSemana"], message: "Marque ao menos um dia da semana." });
    }
  });

export const cadastroFiscalRouter = router({
  /** A lista inteira (uma linha por produto com problema — cabe no cliente). */
  listar: protectedProcedure
    .use(lerPainel)
    .input(z.object({ forcar: z.boolean().optional() }).optional())
    .query(async ({ input }) => listarProdutosFiscais(input?.forcar ?? false)),

  /**
   * Planilha do recorte exibido (`codigos` = linhas na tela, já filtradas, na ordem exibida) ou da
   * lista inteira. `mutation` porque a lista de códigos não cabe numa URL de GET.
   */
  exportXlsx: protectedProcedure
    .use(lerPainel)
    .input(z.object({ codigos: z.array(z.number().int()).max(20_000).optional() }))
    .mutation(async ({ input }) => {
      const { produtos } = await listarProdutosFiscais();
      let linhas = produtos;
      if (input.codigos) {
        const porCodigo = new Map(produtos.map((p) => [p.codigo, p]));
        linhas = input.codigos.flatMap((c) => porCodigo.get(c) ?? []);
      }
      if (linhas.length === 0) {
        throw new TRPCError({ code: "BAD_REQUEST", message: "Nada a exportar." });
      }

      const cabecalho = COLUNAS_FISCAL.map((c) => c.rotulo);
      /* Código e preço vão como NÚMERO (planilha soma e ordena); o resto, como o texto exibido. */
      const corpo = linhas.map((p) =>
        COLUNAS_FISCAL.map((c) =>
          c.key === "codigo" ? p.codigo : c.key === "prcRefFcia" ? (p.prcRefFcia ?? "") : c.texto(p),
        ),
      );
      const ws = XLSX.utils.aoa_to_sheet([cabecalho, ...corpo]);
      ws["!cols"] = larguraDasColunas(cabecalho, corpo);
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, "Cadastro Fiscal");
      const buffer = XLSX.write(wb, { type: "buffer", bookType: "xlsx" }) as Buffer;
      return { base64: buffer.toString("base64"), filename: `cadastro_fiscal_produto_${hojeSP()}.xlsx` };
    }),

  /** Configuração do alerta — quem vê o painel vê como o alerta está (só quem edita altera). */
  alerta: protectedProcedure.use(lerPainel).query(async () => {
    const c = await lerConfigAlerta();
    return {
      ativo: c.ativo,
      destinoIds: Array.isArray(c.destinoIds) ? c.destinoIds : [],
      diasSemana: Array.isArray(c.diasSemana) ? c.diasSemana : [],
      horaInicio: c.horaInicio,
      horaFim: c.horaFim,
      ultimoEnvioEm: c.ultimoEnvioEm ? new Date(c.ultimoEnvioEm).getTime() : null,
      ultimoEnvioQtd: c.ultimoEnvioQtd,
    };
  }),

  salvarAlerta: protectedProcedure
    .use(editarAlerta)
    .input(configSchema)
    .mutation(async ({ input, ctx }) => {
      await salvarConfigAlerta(
        { ...input, diasSemana: Array.from(new Set(input.diasSemana)).sort((a, b) => a - b) },
        ctx.user.id,
      );
      return { ok: true };
    }),

  /**
   * Manda AGORA, para os contatos escolhidos na modal, a mensagem real marcada como teste — ou, com
   * a lista vazia, o aviso de "canal OK". Sem salvar e sem mexer no controle de "já enviado nesta
   * hora". Precisa da API: sem ela o teste diria "canal OK" sem ter conferido o cadastro.
   */
  testarAlerta: protectedProcedure
    .use(editarAlerta)
    .input(z.object({ destinoIds: z.array(z.number().int().positive()).min(1).max(50) }))
    .mutation(async ({ input }) => {
      const { produtos } = await listarProdutosFiscais(true);
      const enviados = await enfileirarTeste(produtos, input.destinoIds);
      return { enviados, produtos: produtos.length };
    }),
});
