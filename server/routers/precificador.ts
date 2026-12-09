import { TRPCError } from "@trpc/server";
import { z } from "zod";
import * as XLSX from "xlsx";

import { ACTIONS, MODULES } from "@shared/permissions";
import { hojeSP } from "@shared/datas";
import {
  ALVO_ROTULO,
  alvoPermitido,
  definirAlvoSchema,
  definirSolicitanteSchema,
  definirTipoSchema,
  etapaOpcional,
  idSchema,
  iniciarSchema,
  pularEtapaSchema,
  salvarContasSchema,
  salvarItensSchema,
  salvarParametrosSchema,
  AVISO_EM_DESENVOLVIMENTO,
  itemColunasExport,
  limparColunasNaoAplicaveis,
  PARAMETROS_DO_ITEM,
  motivoDispensa,
  etapaAplicavel,
  premissasDoItem,
  codigoSchema,
  TIPO_ROTULO,
  categoriaProdutoSchema,
  itemSchema,
  MAX_ITENS_POR_REGISTRO,
  tipoEmDesenvolvimento,
  tipoSchema,
  ufEmDesenvolvimento,
  ufSchema,
  type EtapaId,
} from "@shared/precificador";
import { MAX_LINHAS_PLANILHA, linhaPlanilhaSchema } from "@shared/precificadorImportacao";
import { protectedProcedure, router } from "../_core/trpc";
import { requirePermission } from "../permissionMiddleware";
import * as repo from "../db/precificador";
import {
  importarProdutosPorEan,
  invalidarCacheFontes,
  listarClientes,
  listarContasCorrentes,
  listarProdutosDaSelecao,
  listarValoresCategoria,
  listarRegioesTributarias,
  listarSolicitantes,
  statusFontes,
} from "../precificadorFontes";

/**
 * Submódulo Gestão de Negócios → **Precificador**.
 *
 * O wizard grava etapa por etapa: `iniciar` cria o rascunho (usuário + data/hora + id, UF travada) e
 * cada etapa seguinte faz um update incremental — assim o operador pode voltar, trocar a decisão e
 * até retomar depois sem perder nada.
 *
 * As listas dos dropdowns vêm de `server/precificadorFontes.ts` (troca de fonte é só lá).
 * Regras e validação: `shared/precificador.ts`. Persistência: `server/db/precificador.ts`.
 */
const M = MODULES.PRECIFICADOR;

/** Garante que o rascunho é do próprio operador antes de qualquer escrita. */
/**
 * Trava de release no SERVIDOR. A UI já esconde/desabilita, mas isso é conveniência: sem esta
 * checagem uma chamada direta à API (ou uma aba aberta antes do deploy) criaria registro numa
 * região/aplicação que ainda não fecha o fluxo.
 *
 * `PRECONDITION_FAILED` porque é determinístico — o `retryLink` do client não repete.
 */
function recusarSeEmDesenvolvimento(travado: boolean, oQue: string) {
  if (!travado) return;
  throw new TRPCError({
    code: "PRECONDITION_FAILED",
    message: `${oQue}: ${AVISO_EM_DESENVOLVIMENTO.toLowerCase()} — ainda não disponível.`,
  });
}

/**
 * Recusa uma etapa **dispensada** naquela combinação (aplicação/região).
 *
 * O wizard nem mostra a etapa, mas a API é a fronteira: sem isto, uma chamada direta gravaria dado
 * que o painel nunca exibe — contas correntes numa precificação, por exemplo, ficariam órfãs no
 * registro. `PRECONDITION_FAILED` porque é determinístico: repetir não muda o resultado, e o
 * `retryLink` do client não insiste.
 */
async function recusarSeEtapaDispensada(etapa: EtapaId, idPrecificacao: number, oQue: string) {
  const r = await repo.getPrecificacao(idPrecificacao);
  const ctx = { tipo: r?.tipo ?? null, uf: r?.ufOrigem ?? "SC" };
  if (etapaAplicavel(etapa, ctx)) return;
  throw new TRPCError({
    code: "PRECONDITION_FAILED",
    message: `${oQue} não se aplica em ${TIPO_ROTULO[ctx.tipo!].toLowerCase()}: ${motivoDispensa(etapa, ctx)}.`,
  });
}

async function assertDono(idPrecificacao: number, idUsuario: number) {
  if (!(await repo.ehDoUsuario(idPrecificacao, idUsuario))) {
    throw new TRPCError({
      code: "FORBIDDEN",
      message: "Esta precificação não é sua ou não existe mais.",
    });
  }
}

const buscaSchema = z.object({
  ufOrigem: ufSchema,
  busca: z.string().max(120).default(""),
  limite: z.number().int().min(1).max(200).default(50),
});

export const precificadorRouter = router({
  /* ─── Listas para os dropdowns ─────────────────────────────────────────────────────────────── */

  /**
   * Situação das fontes: o painel avisa quando alguma ainda está em modo de exemplo (dev) e usa
   * isso para liberar ou bloquear a etapa. Recebe o contexto porque o catálogo de **produtos** tem
   * uma consulta por aplicação e região — só algumas combinações existem hoje.
   */
  fontes: protectedProcedure
    .use(requirePermission(M, ACTIONS.READ))
    .input(z.object({ ufOrigem: ufSchema, tipo: tipoSchema.nullish() }).optional())
    .query(({ input }) => statusFontes({ uf: input?.ufOrigem, tipo: input?.tipo })),

  solicitantes: protectedProcedure
    .use(requirePermission(M, ACTIONS.READ))
    .input(z.object({ ufOrigem: ufSchema }))
    .query(({ input }) => listarSolicitantes(input.ufOrigem)),

  regioesTributarias: protectedProcedure
    .use(requirePermission(M, ACTIONS.READ))
    .input(z.object({ ufOrigem: ufSchema }))
    .query(({ input }) => listarRegioesTributarias(input.ufOrigem)),

  contasCorrentes: protectedProcedure
    .use(requirePermission(M, ACTIONS.READ))
    .input(z.object({ ufOrigem: ufSchema }))
    .query(({ input }) => listarContasCorrentes(input.ufOrigem)),

  /** Clientes filtrados por código ou nome (a lista completa é grande; o operador digita). */
  clientes: protectedProcedure
    .use(requirePermission(M, ACTIONS.READ))
    .input(buscaSchema)
    .query(({ input }) => listarClientes(input.ufOrigem, input.busca, input.limite)),

  /**
   * 1ª sub-etapa dos produtos: os **valores distintos** da categoria escolhida (fornecedores,
   * sub-linhas ou nomes de produto), com quantos itens cada um traria.
   */
  produtoValores: protectedProcedure
    .use(requirePermission(M, ACTIONS.READ))
    .input(
      z.object({
        ufOrigem: ufSchema,
        tipo: tipoSchema,
        categoria: categoriaProdutoSchema,
        busca: z.string().trim().max(120).default(""),
        limite: z.number().int().min(1).max(500).default(200),
      }),
    )
    .query(({ input }) =>
      listarValoresCategoria(input.tipo, input.ufOrigem, input.categoria, input.busca, input.limite),
    ),

  /**
   * 2ª sub-etapa: os itens ligados aos valores escolhidos — o lote que entra na tabela, já com
   * **custo e impostos**. O filtro roda no servidor; o navegador recebe só o que foi escolhido.
   *
   * Comissão e frete **são lidos do registro**, não recebidos do cliente: a consulta de cálculo
   * depende deles, e a fonte da verdade é o que a etapa de parâmetros gravou (etapa opcional — se
   * foi pulada, vai zero, e a conta sai sem comissão nem frete).
   */
  produtoItens: protectedProcedure
    .use(requirePermission(M, ACTIONS.READ))
    .input(
      z.object({
        /* Mesmo campo do `idSchema`, reaproveitado para não reescrever a validação do id. */
        idPrecificacao: idSchema.shape.idPrecificacao,
        ufOrigem: ufSchema,
        tipo: tipoSchema,
        categoria: categoriaProdutoSchema,
        /* Teto alto (o operador pode marcar muitos fornecedores), mas finito: sem limite, uma
           chamada montada à mão pediria o catálogo inteiro. */
        valores: z.array(z.string().trim().min(1).max(200)).min(1).max(500),
      }),
    )
    .query(async ({ ctx, input }) => {
      await assertDono(input.idPrecificacao, ctx.user!.id);
      const detalhe = await repo.getPrecificacao(input.idPrecificacao);
      return listarProdutosDaSelecao(input.tipo, input.ufOrigem, input.categoria, input.valores, {
        pcComissao: detalhe?.parametros?.pcComissao ?? null,
        pcExtra: detalhe?.parametros?.pcExtra ?? null,
        pcFrete: detalhe?.parametros?.pcFrete ?? null,
        pcTxStExtra: detalhe?.parametros?.pcTxStExtra ?? null,
      });
    }),

  /**
   * **Importação por planilha de EANs** — o terceiro caminho de escolha dos produtos: em vez de
   * marcar fornecedores, o operador sobe um `.xlsx` de EAN + preço e a tabela nasce dele.
   *
   * ⚠️ É `mutation` e **não pode virar `query`**: o client usa `httpBatchLink`, que manda query por
   * GET com o input na URL. Uma planilha real tem ~4 mil linhas (≈60 KB), e o nginx devolveria 414
   * antes de a chamada chegar ao Node. Mutation é POST, e o corpo aceita 50 MB.
   *
   * Quem LÊ o arquivo é o navegador (`lerPlanilhaEans` é shared); aqui as linhas são revalidadas e
   * casadas com o catálogo, que nunca sai do servidor.
   */
  importarEans: protectedProcedure
    .use(requirePermission(M, ACTIONS.READ))
    .input(
      z.object({
        idPrecificacao: idSchema.shape.idPrecificacao,
        ufOrigem: ufSchema,
        tipo: tipoSchema,
        linhas: z.array(linhaPlanilhaSchema).min(1).max(MAX_LINHAS_PLANILHA),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      await assertDono(input.idPrecificacao, ctx.user!.id);
      const detalhe = await repo.getPrecificacao(input.idPrecificacao);
      return importarProdutosPorEan(input.tipo, input.ufOrigem, input.linhas, {
        pcComissao: detalhe?.parametros?.pcComissao ?? null,
        pcExtra: detalhe?.parametros?.pcExtra ?? null,
        pcFrete: detalhe?.parametros?.pcFrete ?? null,
        pcTxStExtra: detalhe?.parametros?.pcTxStExtra ?? null,
      });
    }),

  /** Botão "Atualizar": descarta o cache das listas. */
  atualizarFontes: protectedProcedure
    .use(requirePermission(M, ACTIONS.READ))
    .mutation(() => {
      invalidarCacheFontes();
      return { ok: true, em: new Date().toISOString() };
    }),

  /* ─── Precificações ────────────────────────────────────────────────────────────────────────── */

  /** Histórico da UF (janela de 60 dias garantida pela retenção). */
  listar: protectedProcedure
    .use(requirePermission(M, ACTIONS.READ))
    .input(z.object({ ufOrigem: ufSchema, limite: z.number().int().min(1).max(200).default(50) }))
    .query(({ input }) => repo.listarPrecificacoes(input)),

  /** Cabeçalho + etapas já respondidas (para retomar o wizard). */
  obter: protectedProcedure
    .use(requirePermission(M, ACTIONS.READ))
    .input(idSchema)
    .query(async ({ input }) => {
      const p = await repo.getPrecificacao(input.idPrecificacao);
      if (!p) throw new TRPCError({ code: "NOT_FOUND", message: "Precificação não encontrada." });
      return p;
    }),

  /**
   * "Começar" / "Nova precificação": cria o rascunho já registrando o usuário do portal, a data/hora
   * e o id — e travando a UF de origem da aba ativa.
   */
  iniciar: protectedProcedure
    .use(requirePermission(M, ACTIONS.CREATE))
    .input(iniciarSchema)
    .mutation(async ({ ctx, input }) => {
      const idUsuario = ctx.user?.id;
      if (!idUsuario) throw new TRPCError({ code: "UNAUTHORIZED" });
      /* A região em desenvolvimento abre para admin (`LIBERADO_PARA_ADMIN`) — o papel vem da
         SESSÃO, nunca do input, senão bastaria mandar "sou admin" para atravessar a trava. */
      recusarSeEmDesenvolvimento(
        ufEmDesenvolvimento(input.ufOrigem, ctx.user.role === "admin"),
        `região ${input.ufOrigem}`,
      );
      const idPrecificacao = await repo.criarPrecificacao({ ufOrigem: input.ufOrigem, idUsuario });
      const detalhe = await repo.getPrecificacao(idPrecificacao);
      return detalhe!;
    }),

  /** Etapa 1 — precificação ou cotação (define a obrigatoriedade das etapas seguintes). */
  definirTipo: protectedProcedure
    .use(requirePermission(M, ACTIONS.UPDATE))
    .input(definirTipoSchema)
    .mutation(async ({ ctx, input }) => {
      await assertDono(input.idPrecificacao, ctx.user!.id);
      recusarSeEmDesenvolvimento(tipoEmDesenvolvimento(input.tipo), TIPO_ROTULO[input.tipo]);
      await repo.definirTipo(input.idPrecificacao, input.tipo);
      await repo.avancarEtapa(input.idPrecificacao, "tipo");
      return repo.getPrecificacao(input.idPrecificacao);
    }),

  definirSolicitante: protectedProcedure
    .use(requirePermission(M, ACTIONS.UPDATE))
    .input(definirSolicitanteSchema)
    .mutation(async ({ ctx, input }) => {
      await assertDono(input.idPrecificacao, ctx.user!.id);
      await repo.definirSolicitante(input.idPrecificacao, input.cdSolicitante);
      await repo.avancarEtapa(input.idPrecificacao, "solicitante");
      return repo.getPrecificacao(input.idPrecificacao);
    }),

  /**
   * Regra tributária OU cliente — grava um e zera o outro (exclusividade garantida).
   * Em **cotação** só cliente é aceito (regra tributária fica indisponível).
   */
  definirAlvo: protectedProcedure
    .use(requirePermission(M, ACTIONS.UPDATE))
    .input(definirAlvoSchema)
    .mutation(async ({ ctx, input }) => {
      await assertDono(input.idPrecificacao, ctx.user!.id);
      await recusarSeEtapaDispensada("alvo", input.idPrecificacao, "Destino");
      const atual = await repo.getPrecificacao(input.idPrecificacao);
      if (!alvoPermitido(atual?.tipo ?? null, input.alvo)) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: `Em cotação o destino é sempre um cliente — ${ALVO_ROTULO[input.alvo]} não se aplica.`,
        });
      }
      await repo.definirAlvo(input.idPrecificacao, { alvo: input.alvo, codigo: input.codigo });
      await repo.avancarEtapa(input.idPrecificacao, "alvo");
      return repo.getPrecificacao(input.idPrecificacao);
    }),

  /**
   * Substitui o conjunto de contas correntes (sem repetir a mesma — validado no schema e na PK).
   * Etapa **opcional**: aceita lista vazia.
   */
  salvarContas: protectedProcedure
    .use(requirePermission(M, ACTIONS.UPDATE))
    .input(salvarContasSchema)
    .mutation(async ({ ctx, input }) => {
      await assertDono(input.idPrecificacao, ctx.user!.id);
      await recusarSeEtapaDispensada("contas", input.idPrecificacao, "Contas correntes");
      await repo.salvarContas(input.idPrecificacao, input.contas);
      await repo.avancarEtapa(input.idPrecificacao, "contas");
      return repo.getPrecificacao(input.idPrecificacao);
    }),

  /** Etapa **opcional**: todos os campos aceitam null (o operador pode passar sem preencher). */
  salvarParametros: protectedProcedure
    .use(requirePermission(M, ACTIONS.UPDATE))
    .input(salvarParametrosSchema)
    .mutation(async ({ ctx, input }) => {
      await assertDono(input.idPrecificacao, ctx.user!.id);
      await repo.salvarParametros(input.idPrecificacao, {
        pcComissao: input.pcComissao,
        pcExtra: input.pcExtra,
        pcFrete: input.pcFrete,
        pcTxStExtra: input.pcTxStExtra,
        investimento: input.investimento,
      });
      await repo.avancarEtapa(input.idPrecificacao, "parametros");
      return repo.getPrecificacao(input.idPrecificacao);
    }),

  /** Substitui o conjunto de itens (o operador edita a tabela e salva de uma vez). */
  salvarItens: protectedProcedure
    .use(requirePermission(M, ACTIONS.UPDATE))
    .input(salvarItensSchema)
    .mutation(async ({ ctx, input }) => {
      await assertDono(input.idPrecificacao, ctx.user!.id);
      /*
        Borda: zera o que não se aplica a ESTA aplicação antes de gravar (hoje, a verba numa
        precificação). A tela já esconde o campo — isto cobre os caminhos que ela não controla:
        chamada direta à API, aba aberta antes do deploy e o rascunho ANTIGO que já tinha verba
        gravada e volta a ser salvo agora. Mesmo papel do `limparParametrosNaoAplicaveis` no
        `salvarParametros`, e o mesmo motivo: a regra não pode morar só no cliente.
      */
      const registro = await repo.getPrecificacao(input.idPrecificacao);
      const contexto = registro ? { tipo: registro.tipo, uf: registro.ufOrigem } : null;
      const itens = input.itens.map((i) => limparColunasNaoAplicaveis(contexto, i));
      await repo.salvarItens(input.idPrecificacao, itens);
      return repo.getPrecificacao(input.idPrecificacao);
    }),

  /** Avança uma etapa OPCIONAL sem preencher nada (botão "Pular"). */
  pularEtapa: protectedProcedure
    .use(requirePermission(M, ACTIONS.UPDATE))
    .input(pularEtapaSchema)
    .mutation(async ({ ctx, input }) => {
      await assertDono(input.idPrecificacao, ctx.user!.id);
      if (!etapaOpcional(input.etapa)) {
        throw new TRPCError({ code: "BAD_REQUEST", message: "Esta etapa não pode ser pulada." });
      }
      await repo.avancarEtapa(input.idPrecificacao, input.etapa);
      return repo.getPrecificacao(input.idPrecificacao);
    }),

  /** Voltar do wizard: registra a etapa anterior como a atual. */
  voltarEtapa: protectedProcedure
    .use(requirePermission(M, ACTIONS.UPDATE))
    .input(pularEtapaSchema)
    .mutation(async ({ ctx, input }) => {
      await assertDono(input.idPrecificacao, ctx.user!.id);
      await repo.definirEtapa(input.idPrecificacao, input.etapa as EtapaId);
      return repo.getPrecificacao(input.idPrecificacao);
    }),

  /** Conclui o registro (sai de rascunho). */
  finalizar: protectedProcedure
    .use(requirePermission(M, ACTIONS.UPDATE))
    .input(idSchema)
    .mutation(async ({ ctx, input }) => {
      await assertDono(input.idPrecificacao, ctx.user!.id);
      await repo.finalizar(input.idPrecificacao);
      return repo.getPrecificacao(input.idPrecificacao);
    }),

  /**
   * **Exportar .xlsx** dos itens — mesma regra dos outros painéis (Superestocados, Rupturas,
   * Validades Curtas): exporta os **selecionados** ou, sem seleção, **todos**.
   *
   * Diferença aqui: os itens ainda não estão salvos (o operador está editando a tabela), então eles
   * vêm no input em vez de sair do banco. O cabeçalho da planilha é derivado de `ITEM_COLUNAS` —
   * coluna nova na tabela aparece no export sozinha, sem ninguém lembrar de atualizar duas listas.
   *
   * Gerado no SERVIDOR de propósito: a `xlsx` passa de 400 KB e não precisa entrar no bundle.
   */
  exportXlsx: protectedProcedure
    .use(requirePermission(M, ACTIONS.READ))
    .input(
      z.object({
        idPrecificacao: idSchema.shape.idPrecificacao,
        itens: z
          .array(itemSchema.extend({ descricao: z.string().max(200) }))
          .max(MAX_ITENS_POR_REGISTRO),
        /** Vazio = exporta todos (regra dos demais painéis). */
        codigos: z.array(codigoSchema).optional(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      await assertDono(input.idPrecificacao, ctx.user!.id);
      const registro = await repo.getPrecificacao(input.idPrecificacao);

      const selecionados = input.codigos?.length ? new Set(input.codigos) : null;
      const itens = selecionados
        ? input.itens.filter((i) => selecionados.has(i.cdProduto))
        : input.itens;

      /* Código e Produto primeiro (é como se lê uma planilha); o resto sai do registro de colunas —
         inclusive os parâmetros por item, que não são coluna da tabela mas vão para a planilha.
         ⚠️ Recortado pela APLICAÇÃO (`itemColunasExport`): a verba só existe em cotação, e uma
         coluna "Verba R$" vazia na planilha de uma precificação levanta a pergunta que a tela já
         decidiu não fazer. */
      const colunas = itemColunasExport(
        registro ? { tipo: registro.tipo, uf: registro.ufOrigem } : null,
      ).filter((c) => c.key !== "cdProduto");
      const headers = ["Código", "Produto", ...colunas.map((c) => c.label)];
      /* Base que os itens herdam quando não têm parâmetro próprio. */
      const base = {
        pcComissao: registro?.parametros?.pcComissao ?? null,
        pcExtra: registro?.parametros?.pcExtra ?? null,
        pcFrete: registro?.parametros?.pcFrete ?? null,
        pcTxStExtra: registro?.parametros?.pcTxStExtra ?? null,
      };
      const rows = itens.map((i) => {
        /* Na planilha o parâmetro sai **efetivo** (o do item, ou o herdado do registro): célula em
           branco faria parecer que a linha não teve comissão, quando ela só não sobrescreveu. */
        const efetivas = premissasDoItem(i, base) as unknown as Record<string, unknown>;
        const bruto = i as unknown as Record<string, unknown>;
        /* Só os PARÂMETROS saem efetivos — `apenasDetalhe` não serve de critério aqui: ele marca
           tudo que não cabe na grade, o que inclui o preço atual do ERP (base do desconto), que não
           tem herança nenhuma e viria em branco se lesse de `efetivas`. */
        const efetivo = (key: string): boolean =>
          (PARAMETROS_DO_ITEM as readonly string[]).includes(key);
        return [
          i.cdProduto,
          i.descricao,
          ...colunas.map((c) => (efetivo(c.key) ? efetivas[c.key] : bruto[c.key]) ?? ""),
        ];
      });

      const ws = XLSX.utils.aoa_to_sheet([headers, ...rows]);
      const wb = XLSX.utils.book_new();
      const tipo = registro?.tipo ?? "precificacao";
      XLSX.utils.book_append_sheet(wb, ws, TIPO_ROTULO[tipo].slice(0, 31));
      const buffer = XLSX.write(wb, { type: "buffer", bookType: "xlsx" }) as Buffer;

      return {
        base64: buffer.toString("base64"),
        filename: `${tipo}_${input.idPrecificacao}_${registro?.ufOrigem ?? ""}_${hojeSP()}.xlsx`,
      };
    }),

  /**
   * Exclui um registro — o rascunho em andamento (troca de região no meio do wizard) **ou** um
   * registro da lista de Recentes.
   *
   * A autorização é a **flag Excluir** do módulo, não a autoria: quem tem a permissão limpa a
   * lista, seja o registro dele ou não. É coerente com o resto do painel — `listar` já mostra
   * todos os registros da região a qualquer um com READ, então a dona da regra aqui é a permissão.
   * Por isso `excluir` é a única mutation do router sem `assertDono`.
   *
   * A FK em cascata das 3 tabelas filhas leva contas, parâmetros e itens junto.
   */
  excluir: protectedProcedure
    .use(requirePermission(M, ACTIONS.DELETE))
    .input(idSchema)
    .mutation(async ({ input }) => {
      await repo.excluirPrecificacao(input.idPrecificacao);
      return { ok: true };
    }),
});
