/**
 * Submódulo Gestão de Negócios → **Precificador** — regras puras, tipos e contratos.
 *
 * Esta camada NÃO acessa banco nem API: é a fonte única de verdade sobre o formato dos dados, a
 * ordem das etapas do wizard e as regras que valem no client E no server (validação com zod).
 * Testes em `shared/precificador.test.ts`.
 *
 * ─── Como MEXER nos campos (o módulo está em construção) ───────────────────────────────────────
 * Incluir/remover/renomear um campo dos ITENS = editar `ITEM_COLUNAS` aqui (+ 1 linha no
 * `server/scripts/precificador/apply-schema.mjs` e o espelho em `drizzle/schema.ts`). A tabela do
 * painel, os formatos, o que é editável e o export saem todos desse registro — não há markup
 * duplicado por coluna.
 *
 * ─── De/para com o esboço do analista ──────────────────────────────────────────────────────────
 * O projeto é 100% camelCase no banco (zero colunas snake_case em `drizzle/schema.ts`), então os
 * nomes do esboço foram convertidos mantendo o significado 1:1:
 *   id_precificacao → idPrecificacao · dt_precificacao → dtPrecificacao · UF_origem → ufOrigem
 *   cd_solicitante → cdSolicitante · cd_cliente → cdCliente · rg_tributaria → rgTributaria
 *   id_usuario → idUsuario · cd_contacorrente → cdContaCorrente · pc_* → pc… · vl_* → vl…
 *   mc_produto → mcProduto · mk_produto → mkProduto · qt_estoque → qtEstoque · cd_produto → cdProduto
 */

import { z } from "zod";

/* ══════════════════════════════════════════════════════════════════════════════════════════════
   Domínio básico
   ══════════════════════════════════════════════════════════════════════════════════════════════ */

/** Regiões (UF de origem) em que se precifica. Define a aba (SegmentedTabs) e filtra TODAS as listas. */
export const UFS = ["SC", "RS", "PR"] as const;
export type Uf = (typeof UFS)[number];
export const ufSchema = z.enum(UFS);

/**
 * Regiões com **substituição tributária** — onde a consulta de cálculo traz os insumos do ST
 * (PMPF, MVA, redução da base do ST, débito), o diferimento e a taxa extra sobre o ST.
 *
 * Ponto ÚNICO do recorte regional da regra fiscal: as colunas de ST (`soEmUf`), o parâmetro da taxa
 * extra (`PARAMETROS_SO_EM_UF`), o envio do `txst_extra` à API e os dados de exemplo leem daqui.
 * Região nova com a regra do RS = uma entrada neste array.
 *
 * O **PR** entrou em out/2026 com a `calc_precificacao_pr` (1039), por ora uma cópia da 1032 do RS.
 */
export const UFS_COM_ST: readonly Uf[] = ["RS", "PR"];

/**
 * Ciclo de vida do registro. Nasce `rascunho` no clique em "Começar" (já com usuário + data/hora +
 * id) e vira `finalizada` quando o operador conclui. Sem isso não daria para distinguir registro
 * abandonado de concluído na retenção de 60 dias.
 */
export const STATUS = ["rascunho", "finalizada"] as const;
export type PrecificacaoStatus = (typeof STATUS)[number];

/**
 * **Duas aplicações no mesmo painel**, escolhidas logo depois do "Começar":
 *  • `precificacao` — formar o preço de venda dos produtos (uso interno);
 *  • `cotacao`      — propor preço para um cliente específico.
 *
 * O fluxo (etapas) é o MESMO; muda a obrigatoriedade: na cotação o alvo é sempre um **cliente**
 * (regra tributária fica indisponível) — ver `alvosPermitidos`.
 */
export const TIPOS = ["precificacao", "cotacao"] as const;
export type TipoAplicacao = (typeof TIPOS)[number];

export const TIPO_ROTULO: Record<TipoAplicacao, string> = {
  precificacao: "Precificação",
  cotacao: "Cotação",
};

/**
 * O cabeçalho aponta para UM alvo: **regra tributária** OU cliente (nunca os dois).
 * (Chamava-se "região tributária"; virou "regra" para não confundir com a região/UF de origem.)
 */
export const ALVO_TIPOS = ["regra", "cliente"] as const;
export type AlvoTipo = (typeof ALVO_TIPOS)[number];

export const ALVO_ROTULO: Record<AlvoTipo, string> = {
  regra: "Regra tributária",
  cliente: "Cliente",
};

/**
 * Alvos disponíveis por tipo — regra pura (o front usa para desabilitar o botão, o servidor para
 * recusar a combinação inválida). Cotação é sempre para um cliente.
 */
export function alvosPermitidos(tipo: TipoAplicacao | null): readonly AlvoTipo[] {
  return tipo === "cotacao" ? (["cliente"] as const) : ALVO_TIPOS;
}

/** O alvo é válido para o tipo? */
export function alvoPermitido(tipo: TipoAplicacao | null, alvo: AlvoTipo): boolean {
  return alvosPermitidos(tipo).includes(alvo);
}

/**
 * Códigos do ERP: inteiros de até 6 dígitos (Numeric(6) no esboço).
 * ⚠️ **Zero é um código válido** — o solicitante 0 é a própria OpenDesk. Por isso `nonnegative`,
 * nunca `positive`.
 */
export const codigoSchema = z.number().int().nonnegative().max(999_999);

/* ══════════════════════════════════════════════════════════════════════════════════════════════
   🚧 EM DESENVOLVIMENTO — o que ainda não está liberado para o operador
   ══════════════════════════════════════════════════════════════════════════════════════════════ */

/**
 * **Trava temporária de release.** Região e/ou aplicação listadas aqui aparecem no painel
 * **desabilitadas**, com o motivo no hover, em vez de deixar o operador entrar num fluxo que ainda
 * não fecha.
 *
 * Hoje: **Cotação** (sem consultas e sem regras definidas, travada para todos) e o **PR** (travado
 * para operadores, aberto para admins testarem — ver `LIBERADO_PARA_ADMIN`). Estados/aplicações que
 * já funcionam simplesmente não estão na lista.
 *
 * O **RS** saiu da lista em set/2026: primeiro para medição e, depois dela, liberado com o catálogo
 * compartilhado (1027, separado por `cod_estabe`) e uma consulta de cálculo própria
 * (`calc_precificacao_rs`, 1032, com ST e diferimento) — ver `PRODUTO_QUERY`/`CALCULO_QUERY` em
 * `server/erpQueries.ts` e "RS: regra fiscal própria" no handoff.
 *
 * ─── COMO LIBERAR (uma linha) ──────────────────────────────────────────────────────────────────
 * Tire o item do array e pronto: aba, cartão da aplicação e as validações do servidor liberam
 * juntos, porque todos leem daqui. Esvaziar os arrays remove a trava por completo — e aí este
 * bloco pode ser apagado com as funções abaixo.
 */
export const EM_DESENVOLVIMENTO: { ufs: readonly Uf[]; tipos: readonly TipoAplicacao[] } = {
  ufs: ["PR"],
  tipos: ["cotacao"],
};

/**
 * Regiões em desenvolvimento que **admins já podem abrir**, para validar o fluxo contra a consulta
 * antes de liberar aos operadores. Só vale para o que também está em `EM_DESENVOLVIMENTO.ufs`:
 * liberado de vez, a região sai dos dois.
 *
 * ⚠️ A Cotação fica de fora de propósito: não tem consulta de catálogo nem de cálculo, e um admin
 * que entrasse travaria na escolha de produtos.
 */
export const LIBERADO_PARA_ADMIN: { ufs: readonly Uf[] } = {
  ufs: ["PR"],
};

/** Texto único do aviso — usado no `title` do hover e na mensagem de erro do servidor. */
export const AVISO_EM_DESENVOLVIMENTO = "Em desenvolvimento";

/**
 * A região está travada **para esta pessoa**?
 *
 * `ehAdmin` é obrigatório de propósito: com padrão `false`, um ponto que esquecesse de passar
 * travaria o admin calado; com padrão `true`, abriria para todo mundo. Obrigatório, cada chamador
 * decide (a tela pelo `user.role`, o servidor pelo `ctx.user.role`).
 */
export function ufEmDesenvolvimento(uf: Uf, ehAdmin: boolean): boolean {
  if (!EM_DESENVOLVIMENTO.ufs.includes(uf)) return false;
  return !(ehAdmin && LIBERADO_PARA_ADMIN.ufs.includes(uf));
}

/** A região está aberta só porque quem olha é admin? A aba ganha um selo para isso não passar batido. */
export function ufSoParaAdmin(uf: Uf): boolean {
  return EM_DESENVOLVIMENTO.ufs.includes(uf) && LIBERADO_PARA_ADMIN.ufs.includes(uf);
}

export function tipoEmDesenvolvimento(tipo: TipoAplicacao): boolean {
  return EM_DESENVOLVIMENTO.tipos.includes(tipo);
}

/* ══════════════════════════════════════════════════════════════════════════════════════════════
   Retenção: só os últimos 60 dias de operação ficam no banco
   ══════════════════════════════════════════════════════════════════════════════════════════════ */

/** Janela de retenção (dias). No 61º dia a precificação mais antiga sai. */
export const RETENCAO_DIAS = 60;

/**
 * Data-limite da retenção: precificações com `dtPrecificacao` **anterior** a este dia são apagadas
 * (as filhas saem por ON DELETE CASCADE). Devolve 'AAAA-MM-DD'.
 *
 * Ex.: com `hoje` = 2026-08-26 e 60 dias, o limite é 2026-06-27 → mantém 2026-06-27 em diante.
 */
export function dataLimiteRetencao(hoje: Date, dias: number = RETENCAO_DIAS): string {
  const base = Date.UTC(hoje.getUTCFullYear(), hoje.getUTCMonth(), hoje.getUTCDate());
  const limite = new Date(base - (dias - 1) * 24 * 60 * 60 * 1000);
  return limite.toISOString().slice(0, 10);
}

/* ══════════════════════════════════════════════════════════════════════════════════════════════
   Par "valor OU percentual" (verba da conta corrente, investimento dos parâmetros, verba do item)
   ══════════════════════════════════════════════════════════════════════════════════════════════ */

/**
 * Vários campos do módulo são **mutuamente exclusivos**: o operador informa OU um valor em R$ OU um
 * percentual, nunca os dois. No banco isso são duas colunas (uma fica NULL, conforme o esboço); na
 * API trafega como `{ modo, valor }` — assim é *impossível* enviar os dois e a regra não depende de
 * validação espalhada.
 */
export const MODOS_ENTRADA = ["valor", "percentual"] as const;
export type ModoEntrada = (typeof MODOS_ENTRADA)[number];

export interface ValorOuPercentual {
  modo: ModoEntrada;
  /** R$ quando `modo === "valor"`; % quando `modo === "percentual"`. */
  valor: number;
}

export const valorOuPercentualSchema = z.object({
  modo: z.enum(MODOS_ENTRADA),
  valor: z.number().nonnegative().max(99_999_999_999.99),
}).refine((v) => (v.modo === "percentual" ? v.valor <= 100 : true), {
  message: "Percentual não pode passar de 100%",
  path: ["valor"],
});

/** `{ modo, valor }` → as duas colunas do banco (a não usada vira null). */
export function paraColunas(entrada: ValorOuPercentual | null | undefined): {
  pc: number | null;
  vl: number | null;
} {
  if (!entrada) return { pc: null, vl: null };
  return entrada.modo === "percentual"
    ? { pc: entrada.valor, vl: null }
    : { pc: null, vl: entrada.valor };
}

/** As duas colunas do banco → `{ modo, valor }` (null se nenhuma foi informada). */
export function deColunas(pc: number | null | undefined, vl: number | null | undefined): ValorOuPercentual | null {
  if (pc != null) return { modo: "percentual", valor: pc };
  if (vl != null) return { modo: "valor", valor: vl };
  return null;
}

/* ══════════════════════════════════════════════════════════════════════════════════════════════
   Etapas do wizard (uma pergunta por tela) — ordem e rótulos vêm daqui
   ══════════════════════════════════════════════════════════════════════════════════════════════ */

/**
 * Etapas, na ordem. `opcional: true` = o operador pode **avançar sem preencher** (o botão vira
 * "Pular"), e é justamente por isso que o progresso não pode ser derivado do conteúdo salvo: um
 * rascunho sem contas correntes pode significar "ainda não passei" OU "passei e não quis nenhuma".
 * Daí a coluna `etapa` no cabeçalho ser a fonte de verdade do avanço.
 */
export const ETAPAS = [
  { id: "tipo", titulo: "Aplicação", pergunta: "O que você quer fazer?", opcional: false },
  { id: "solicitante", titulo: "Solicitante", pergunta: "Quem é o solicitante?", opcional: false },
  { id: "alvo", titulo: "Destino", pergunta: "Para qual destino?", opcional: false },
  { id: "contas", titulo: "Contas correntes", pergunta: "Quais contas correntes serão usadas?", opcional: true },
  { id: "parametros", titulo: "Parâmetros", pergunta: "Comissão, frete e investimento", opcional: true },
  { id: "itens", titulo: "Produtos", pergunta: "Quais produtos entram?", opcional: false },
] as const;

export type EtapaId = (typeof ETAPAS)[number]["id"];

/** A etapa permite avançar sem preencher nada? */
export function etapaOpcional(id: EtapaId): boolean {
  return ETAPAS.find((e) => e.id === id)?.opcional ?? false;
}

/**
 * Contexto que decide se uma etapa se aplica. Só (aplicação, região) por enquanto — é o que muda o
 * fluxo hoje.
 */
export interface ContextoEtapas {
  tipo: TipoAplicacao | null;
  uf: Uf;
}

/**
 * Etapas **dispensadas** em certas combinações: a pergunta não faz sentido ali, então o wizard nem
 * a mostra (diferente de `opcional`, que é "pode pular se quiser").
 *
 * Hoje, duas — e as duas dizem a mesma coisa: **precificação não pergunta nem Destino nem Contas
 * correntes**, em região nenhuma. Ambas são assunto de **cotação** (definição do negócio, set/2026).
 *
 *  • **Destino** — começou dispensado só em SC, pela razão técnica de que a consulta de cálculo
 *    daquela região resolve a regra tributária internamente (`cod_rt` fixo na query). Em set/2026 o
 *    negócio generalizou: o destino é pergunta de cotação, então o `uf` saiu da entrada e a dispensa
 *    passou a valer também no RS. ⚠️ Consequência: registro de precificação fica **sem destino**
 *    (nem regra nem cliente) — o detalhe mostra "—" no campo.
 *  • **Contas correntes** — a verba de conta corrente é assunto de cotação. Registro de precificação
 *    fica **sem contas**, e o detalhe não mostra a seção.
 *
 * ⚠️ Efeito colateral a conhecer: com o Destino fora da precificação e a cotação aceitando **só
 * cliente** (`alvosPermitidos`), não sobrou caminho para gravar `rgTributaria` — a **regra
 * tributária deixou de ser alcançável como destino**. Os registros antigos que a têm seguem
 * exibindo normalmente. Se o negócio a trouxer de volta (numa cotação, por exemplo), é aqui e em
 * `alvosPermitidos` que ela reaparece; por isso o tipo `regra` continua existindo.
 *
 * Marcadas como provisórias: sair daqui é apagar uma linha — trilha, navegação (nos dois sentidos),
 * progresso e as validações do servidor voltam a incluir a etapa juntos, porque todos leem daqui.
 */
const ETAPAS_DISPENSADAS: readonly {
  etapa: EtapaId;
  tipo: TipoAplicacao;
  /** Região específica; **ausente = todas** as regiões daquela aplicação. */
  uf?: Uf;
  porque: string;
}[] = [
  {
    etapa: "alvo",
    tipo: "precificacao",
    // Sem `uf`: vale em todas as regiões — o destino é pergunta de cotação (set/2026).
    porque: "o destino é perguntado só na cotação",
  },
  {
    etapa: "contas",
    tipo: "precificacao",
    porque: "a verba de conta corrente entra só na cotação",
  },
];

/** A etapa é perguntada neste contexto? Sem contexto, tudo se aplica. */
export function etapaAplicavel(id: EtapaId, ctx?: ContextoEtapas | null): boolean {
  if (!ctx?.tipo) return true;
  return !ETAPAS_DISPENSADAS.some(
    (d) => d.etapa === id && d.tipo === ctx.tipo && (d.uf == null || d.uf === ctx.uf),
  );
}

/** Por que a etapa foi dispensada (para explicar ao operador, quando fizer sentido). */
export function motivoDispensa(id: EtapaId, ctx?: ContextoEtapas | null): string | null {
  const d = ETAPAS_DISPENSADAS.find(
    (x) => x.etapa === id && x.tipo === ctx?.tipo && (x.uf == null || x.uf === ctx?.uf),
  );
  return d?.porque ?? null;
}

/** As etapas que o operador realmente percorre — é o que a trilha do wizard deve mostrar. */
export function etapasVisiveis(ctx?: ContextoEtapas | null): typeof ETAPAS {
  return ETAPAS.filter((e) => etapaAplicavel(e.id, ctx)) as unknown as typeof ETAPAS;
}

/** Próxima etapa aplicável (null quando já é a última). Pula as dispensadas pelo contexto. */
export function proximaEtapa(id: EtapaId, ctx?: ContextoEtapas | null): EtapaId | null {
  for (let i = ETAPAS.findIndex((e) => e.id === id) + 1; i > 0 && i < ETAPAS.length; i++) {
    if (etapaAplicavel(ETAPAS[i]!.id, ctx)) return ETAPAS[i]!.id;
  }
  return null;
}

/** Etapa anterior aplicável (null quando já é a primeira). */
export function etapaAnterior(id: EtapaId, ctx?: ContextoEtapas | null): EtapaId | null {
  for (let i = ETAPAS.findIndex((e) => e.id === id) - 1; i >= 0; i--) {
    if (etapaAplicavel(ETAPAS[i]!.id, ctx)) return ETAPAS[i]!.id;
  }
  return null;
}

/** Percentual de frete que já vem sugerido nos parâmetros (editável pelo operador). */
export const PC_FRETE_PADRAO = 4;

/**
 * Percentual sugerido da **taxa extra sobre o ST** (`txst_extra` da consulta do RS), no mesmo
 * espírito do frete: nasce preenchido para o operador não ter de lembrar do número, e é editável.
 */
export const PC_TXST_EXTRA_PADRAO = 1.5;

/* ══════════════════════════════════════════════════════════════════════════════════════════════
   Registro declarativo das colunas dos ITENS
   ══════════════════════════════════════════════════════════════════════════════════════════════ */

/** Como a célula é formatada no painel (e no export). */
export type FormatoColuna = "moeda" | "percentual" | "quantidade" | "codigo" | "texto";

export interface ItemColuna {
  /** Nome da coluna no banco/API (camelCase). */
  key: string;
  /** Rótulo curto exibido no cabeçalho da tabela. */
  label: string;
  formato: FormatoColuna;
  /**
   * O operador pode editar o campo? Desde set/2026 a edição acontece **só na modal do item** — a
   * tabela é de leitura —, então isto marca "campo de formulário", não "célula editável".
   */
  editavel: boolean;
  /**
   * Campo do item que **não vira coluna da tabela**: aparece na modal e no export, e só.
   *
   * Serve para o que pertence ao item mas não cabe na grade (os parâmetros por item): a tabela já
   * tem 14 colunas e rolagem horizontal. Mantém `ITEM_COLUNAS` como registro ÚNICO — quem monta a
   * tabela usa `itemColunasTabela`, quem exporta usa `itemColunasExport`.
   */
  apenasDetalhe?: boolean;
  /** Entra nos campos de aplicação EM MASSA (altera todos os itens de uma vez)? */
  emMassa?: boolean;
  /**
   * Aplicações em que a coluna **existe**. Ausente = todas (o caso da grande maioria).
   *
   * Mesmo mecanismo do `PARAMETROS_POR_TIPO` e pelo mesmo motivo: o que não se aplica não deve
   * aparecer esmaecido nem em branco — deve **não estar lá**. Campo visível que não entra em conta
   * nenhuma é convite a preencher e esperar efeito.
   */
  soEm?: readonly TipoAplicacao[];
  /**
   * **Regiões** em que a coluna existe. Ausente = todas — irmão do `soEm`, mesmo contrato.
   *
   * Existe porque o RS tem substituição tributária e SC não: as colunas de ST não devem aparecer
   * vazias numa precificação de SC, onde não há ST nenhum a mostrar. Coluna em branco numa grade
   * larga faz o operador procurar o dado que falta em vez de ler o que está lá.
   */
  soEmUf?: readonly Uf[];
  /**
   * Limites de digitação (opcionais). Ausente = sem limite naquele lado — e **sem `min` o campo
   * aceita negativo**, o que é proposital em MC%/Markup (produto vendido abaixo do custo).
   * Atenção: markup NÃO tem teto de 100% (markup de 150% é normal).
   */
  min?: number;
  max?: number;
  /** Largura base da coluna no painel (px) — padrão de tabela do Superestocados. */
  largura: number;
  /** Nome equivalente no esboço do analista (rastreabilidade). */
  origem: string;
}

/**
 * Colunas da tabela de itens. **Este é o ponto único de manutenção** enquanto a consulta principal
 * está sendo montada: campo novo entra aqui e aparece no painel/export automaticamente.
 *
 * `editavel: true` = o operador ajusta produto a produto. `emMassa: true` = também aparece na barra
 * de aplicação em massa (altera todos os itens do painel de uma vez).
 *
 * ⚠️ As fórmulas que ligam vlVenda ↔ mcProduto ↔ mkProduto (e o papel de verba/comissão/frete/
 * investimento no cálculo) ainda NÃO foram definidas pelo negócio — por isso não há recálculo
 * automático aqui. Quando chegarem, entram como funções puras neste arquivo (com testes).
 */
export const ITEM_COLUNAS: readonly ItemColuna[] = [
  { key: "cdProduto",  label: "Código",     formato: "codigo",     editavel: false, largura: 96,  origem: "cd_produto" },
  /* Classificação do produto ("MEDICAMENTOS" / "NÃO MEDICAMENTO"). Fora da grade: na tabela ela
     aparece como SÍMBOLO ao lado do nome (ver `ehMedicamento`), que informa o mesmo sem gastar uma
     coluna de texto longo; a planilha recebe o valor por extenso. */
  { key: "tipoProduto", label: "Tipo",      formato: "texto",      editavel: false, largura: 150, origem: "tipo", apenasDetalhe: true },
  /* Classificação tributária: fora da grade (é dado de cadastro, não de decisão de preço), mas no
     export e na ficha — é por ela que o setor fiscal localiza a pendência. Persistida para o alerta
     continuar explicando um rascunho reaberto, quando não há mais consulta por trás. */
  { key: "codClaTri",  label: "Classificação tributária", formato: "texto", editavel: false, largura: 170, origem: "Cod_ClaTri", apenasDetalhe: true },
  /* Custo ANTES do preço de venda: o operador precisa da referência à esquerda para decidir o preço.
     **Editável** desde out/2026 (simular preço com o custo de uma negociação nova — na modal ou por
     planilha): é o custo EFETIVO, o que toda conta lê. O da consulta fica guardado ao lado, em
     `vlCustoConsulta`, e é para ele que o restaurar volta (ver `editarCusto`). */
  { key: "vlCusto",    label: "Custo",      formato: "moeda",      editavel: true,  min: 0, largura: 120, origem: "vl_custo" },
  /* O custo que a CONSULTA devolveu. Fora da grade (a coluna Custo já mostra o efetivo, com o
     símbolo quando foi informado), mas na planilha: sem ele, quem recebe o arquivo não teria como
     saber que o custo da linha foi simulado. */
  { key: "vlCustoConsulta", label: "Custo da consulta", formato: "moeda", editavel: false, largura: 140, origem: "vl_cmc (1026/1032/1039)", apenasDetalhe: true },
  /* Preço que o produto tem HOJE no ERP — a base do desconto. Fora da grade (que já tem 14 colunas)
     mas dentro do export: sem ele, "Desconto 12%" na planilha é um número que não dá para conferir. */
  { key: "prcVendaAtual", label: "Pç. atual", formato: "moeda",    editavel: false, largura: 120, origem: "prc_venda", apenasDetalhe: true },
  /* Quanto o preço novo está ABAIXO do preço atual do ERP — derivado, como o ICMS R$. Vem antes da
     Pç. venda porque se lê da esquerda para a direita: de quanto era, quanto desce, quanto fica. */
  { key: "pcDesconto", label: "Desconto",   formato: "percentual", editavel: false, largura: 110, origem: "100 − (vl_venda × 100 / prc_venda)" },
  { key: "vlVenda",    label: "Pç. venda",  formato: "moeda",      editavel: true,  min: 0, largura: 120, origem: "vl_venda" },
  // MC% pode ser negativa (venda abaixo do custo) e não passa de 100% por definição.
  { key: "mcProduto",  label: "MC %",       formato: "percentual", editavel: true,  emMassa: true, max: 100, largura: 100, origem: "mc_produto" },
  // Markup não tem teto (150% é comum) e pode ser negativo.
  { key: "mkProduto",  label: "Markup",     formato: "percentual", editavel: true,  emMassa: true, largura: 100, origem: "mk_produto" },
  /* Verba é **só de COTAÇÃO** (decisão do negócio, set/2026): na precificação o preço se forma sem
     esse abatimento, a mesma régua que já tirou o "investimento" dos parâmetros. Some da grade, da
     barra de aplicação em massa, da modal do item e da planilha — tudo por `soEm`, num lugar só. */
  { key: "vlVerba",    label: "Verba R$",   formato: "moeda",      editavel: true,  emMassa: true, min: 0, largura: 120, origem: "vl_verba", soEm: ["cotacao"] },
  { key: "pcVerba",    label: "Verba %",    formato: "percentual", editavel: true,  emMassa: true, min: 0, max: 100, largura: 100, origem: "pc_verba", soEm: ["cotacao"] },
  /* Curva ABC de venda dos últimos 60 dias (consulta própria, 1030). É TEXTO ("A"/"B"/"C"), a
     única coluna que não é número — produto sem venda na janela não aparece na consulta e fica "—". */
  { key: "curva",      label: "Curva",      formato: "texto",      editavel: false, largura: 90,  origem: "CurvaABC (1030)" },
  { key: "qtEstoque",  label: "Estoque",    formato: "quantidade", editavel: false, largura: 100, origem: "qt_estoque" },
  /* ─── Parâmetros POR ITEM (set/2026) — fora da tabela, editáveis na modal ────────────────────
     Nulo = herda o parâmetro do REGISTRO (etapa 5). A distinção importa: comissão 0 escolhida a
     dedo é diferente de "não mexi". Quem resolve isso é `premissasDoItem`, num lugar só. */
  { key: "pcComissao", label: "Comissão %", formato: "percentual", editavel: true, min: 0, max: 100, largura: 110, origem: "comissao (parâmetro)", apenasDetalhe: true },
  { key: "pcExtra",    label: "Outras despesas %", formato: "percentual", editavel: true, min: 0, max: 100, largura: 150, origem: "extra (parâmetro)", apenasDetalhe: true },
  { key: "pcFrete",    label: "Frete %",    formato: "percentual", editavel: true, min: 0, max: 100, largura: 110, origem: "frete (parâmetro)", apenasDetalhe: true },
  /* Taxa extra sobre o ST — 4º parâmetro por item, **só onde há ST** (`UFS_COM_ST`) (ver `PARAMETROS_SO_EM_UF`). */
  { key: "pcTxStExtra", label: "Taxa extra ST %", formato: "percentual", editavel: true, min: 0, max: 100, largura: 150, origem: "txst_extra (parâmetro)", apenasDetalhe: true, soEmUf: UFS_COM_ST },
  /* ─── Insumos do ST (onde há ST, só leitura) ─────────────────────────────────────────────────
     Não são escolha do operador: vêm da regra tributária do produto. Ficam no item porque o ST
     **depende do preço** e é refeito a cada edição — inclusive em rascunho reaberto, onde não há
     consulta por trás. Fora da grade pela mesma razão do `pcRedIcms`: explicam a conta na memória e
     vão ao export para auditoria fiscal, sem gastar coluna numa tabela que já rola na horizontal. */
  { key: "pcIcmsNominal", label: "ICMS nominal %", formato: "percentual", editavel: false, largura: 130, origem: "pc_icms (1032/1039, cru)", apenasDetalhe: true, soEmUf: UFS_COM_ST },
  { key: "pcDiferimento", label: "Diferimento %", formato: "percentual", editavel: false, largura: 130, origem: "pc_diferimento", apenasDetalhe: true, soEmUf: UFS_COM_ST },
  { key: "vlPmpf",     label: "PMPF",       formato: "moeda",      editavel: false, largura: 110, origem: "vl_pmpf", apenasDetalhe: true, soEmUf: UFS_COM_ST },
  { key: "pcMva",      label: "MVA %",      formato: "percentual", editavel: false, largura: 110, origem: "pc_mva", apenasDetalhe: true, soEmUf: UFS_COM_ST },
  { key: "pcRecBaseIcmsSt", label: "Redução base ST %", formato: "percentual", editavel: false, largura: 160, origem: "pc_recbaseicmssst", apenasDetalhe: true, soEmUf: UFS_COM_ST },
  { key: "pcDebIcms",  label: "Débito ICMS %", formato: "percentual", editavel: false, largura: 140, origem: "pc_debicms", apenasDetalhe: true, soEmUf: UFS_COM_ST },
  /* Redução da base do ICMS: só leitura e fora da tabela — explica a alíquota na memória e vai ao
     export para auditoria fiscal. A redução JÁ está embutida em `pcIcms`; ver `pcRedIcms` acima. */
  { key: "pcRedIcms",  label: "Redução ICMS %", formato: "percentual", editavel: false, largura: 130, origem: "pc_redicms", apenasDetalhe: true },
  { key: "pcIcms",     label: "ICMS %",     formato: "percentual", editavel: false, largura: 96,  origem: "pc_icms" },
  // PIS/COFINS entra na conta da MC junto com o ICMS; a consulta devolve 0 ou 9,25 conforme o CST.
  { key: "pcPisCofins", label: "PIS/COFINS %", formato: "percentual", editavel: false, largura: 120, origem: "pc_piscofins" },
  /* ICMS R$ é DERIVADO do preço (preço × ICMS%), não vem da consulta: muda a cada edição da
     Pç. venda. Por isso é a única coluna "da consulta" que o recálculo atualiza. */
  { key: "vlIcms",     label: "ICMS R$",    formato: "moeda",      editavel: false, largura: 110, origem: "vl_icms (derivado)" },
  /* ─── Saídas do ST, na grade (onde há ST) ───────────────────────────────────────────────────
     ⚠️ A coluna chamava-se `vlCustoSt` / "Custo c/ ST" e foi **renomeada** para `vlComSt` /
     "Pç. c/ ST" (set/2026): a fonte é o `vl_comst` da 1032, que é **preço + ST**, não custo. Chave
     dizendo "custo" com rótulo dizendo "preço" é o tipo de divergência que volta como bug de
     relatório meses depois, quando ninguém lembra qual das duas estava certa. */
  { key: "vlSt",       label: "ST",         formato: "moeda",      editavel: false, largura: 110, origem: "vl_st", soEmUf: UFS_COM_ST },
  { key: "vlComSt",    label: "Pç. c/ ST",  formato: "moeda",      editavel: false, largura: 130, origem: "vl_comst", soEmUf: UFS_COM_ST },
  /* ─── Identificação, no fim da grade (set/2026) ──────────────────────────────────────────────
     EAN e fornecedor não entram em conta nenhuma: servem para CONFERIR o produto e para a planilha
     casar com outras bases. Por isso ficam à direita de tudo — quem precisa, rola até lá; quem não
     precisa, não perde espaço de tela para eles. Já vinham na 1027 e eram descartados na linha. */
  { key: "codigoBarra", label: "EAN",       formato: "codigo",     editavel: false, largura: 140, origem: "cod_barra" },
  { key: "fornecedor",  label: "Fornecedor", formato: "texto",     editavel: false, largura: 200, origem: "fornecedor" },
  /* NCM e CEST fecham o bloco de identificação — são **códigos fiscais do cadastro**, não entram em
     conta nenhuma. Ficam FORA da grade (`apenasDetalhe`) pelo mesmo motivo do `codClaTri`: quem
     precisa deles está conferindo o item na modal ou cruzando a planilha com outra base, não
     decidindo preço na tela. Na planilha vão no fim, junto de EAN e Fornecedor. */
  { key: "ncm",        label: "NCM",        formato: "codigo",     editavel: false, largura: 120, origem: "Cod_NCM", apenasDetalhe: true },
  { key: "cest",       label: "CEST",       formato: "codigo",     editavel: false, largura: 120, origem: "Cod_CEST", apenasDetalhe: true },
] as const;

/**
 * A coluna existe nesta aplicação?
 *
 * ⚠️ **Tipo ainda não escolhido não esconde nada** (mesma regra do `parametroAplicavel`): some por
 * decisão, nunca por falta de informação — uma coluna que pisca ao carregar o registro é pior que
 * uma coluna a mais.
 */
export function colunaAplicavel(
  ctx: ContextoEtapas | null | undefined,
  coluna: ItemColuna,
): boolean {
  if (coluna.soEm && ctx?.tipo != null && !coluna.soEm.includes(ctx.tipo)) return false;
  if (coluna.soEmUf && ctx?.uf != null && !coluna.soEmUf.includes(ctx.uf)) return false;
  return true;
}

/*
  As listas derivadas são **funções da aplicação**, não constantes (set/2026). Constante daria a cada
  tela a chance de esquecer o recorte, e o recorte é justamente o que não pode ser esquecido: a mesma
  coluna precisa sumir da grade, da barra em massa, da modal e da planilha ao mesmo tempo — sobrar em
  uma delas é o operador exportando um campo que a tela diz não existir.
*/

/** Colunas que o operador pode aplicar EM MASSA (barra acima da tabela de itens). */
export function itemColunasEmMassa(ctx: ContextoEtapas | null | undefined): ItemColuna[] {
  return ITEM_COLUNAS.filter((c) => c.emMassa && colunaAplicavel(ctx, c));
}

/** Colunas da TABELA — tudo menos o que é só de detalhe (os parâmetros por item). */
export function itemColunasTabela(ctx: ContextoEtapas | null | undefined): ItemColuna[] {
  return ITEM_COLUNAS.filter((c) => !c.apenasDetalhe && colunaAplicavel(ctx, c));
}

/** Colunas da PLANILHA — inclui os `apenasDetalhe`, que não cabem na grade mas são exportados. */
export function itemColunasExport(ctx: ContextoEtapas | null | undefined): ItemColuna[] {
  return ITEM_COLUNAS.filter((c) => colunaAplicavel(ctx, c));
}

/**
 * Zera, no item, os campos cuja coluna **não existe** nesta aplicação — a última porta antes do
 * banco, irmã do `limparParametrosNaoAplicaveis`.
 *
 * A UI já não mostra o campo; isto fecha os outros caminhos: chamada direta à API, aba aberta antes
 * do deploy, e o rascunho antigo que **já tinha verba gravada** e é salvo de novo depois da regra
 * mudar. Sem isto, o registro guardaria um número que nenhuma tela mostra e nenhuma planilha exporta
 * — dado órfão, do tipo que reaparece anos depois num relatório e ninguém sabe explicar.
 *
 * ⚠️ Derivado do REGISTRO, não uma lista de campos escrita à mão: coluna nova que declare `soEm` já
 * nasce protegida aqui. É a diferença para o `limparParametrosNaoAplicaveis`, que enumera os quatro
 * parâmetros porque eles não vivem num registro iterável.
 */
export function limparColunasNaoAplicaveis<T extends ItemPrecificacao>(
  ctx: ContextoEtapas | null | undefined,
  item: T,
): T {
  const fora = ITEM_COLUNAS.filter((c) => !colunaAplicavel(ctx, c));
  if (fora.length === 0) return item;
  const limpo: Record<string, unknown> = { ...item };
  /* `null` e não `delete`: o contrato do item tem as chaves, e ausência viraria `undefined` no
     de/para do banco — onde NULL e "não informado" já são a mesma coisa, mas por acidente. */
  for (const c of fora) if (c.key in limpo) limpo[c.key] = null;
  return limpo as T;
}

/* ══════════════════════════════════════════════════════════════════════════════════════════════
   Contratos de entrada (zod) — usados pelo router tRPC e reaproveitados no client
   ══════════════════════════════════════════════════════════════════════════════════════════════ */

/** "Começar": grava usuário + data/hora + id e trava a UF (o tipo vem na 1ª etapa). */
export const iniciarSchema = z.object({ ufOrigem: ufSchema });

export const idSchema = z.object({ idPrecificacao: z.number().int().positive() });

/** Etapa 1 — precificação ou cotação. */
export const tipoSchema = z.enum(TIPOS);
export const definirTipoSchema = idSchema.extend({ tipo: tipoSchema });

/** Etapa 2 — solicitante (escolha única). */
export const definirSolicitanteSchema = idSchema.extend({ cdSolicitante: codigoSchema });

/** Etapa 3 — regra tributária OU cliente (exclusivos: um deles fica null no banco). */
export const definirAlvoSchema = idSchema.extend({
  alvo: z.enum(ALVO_TIPOS),
  codigo: codigoSchema,
});

/** Avança uma etapa OPCIONAL sem preencher nada (botão "Pular"). */
export const pularEtapaSchema = idSchema.extend({
  etapa: z.enum(ETAPAS.map((e) => e.id) as [EtapaId, ...EtapaId[]]),
});

/** Etapa 3 — contas correntes: quantas quiser, sem repetir, cada uma com valor OU percentual. */
export const contaCorrenteSchema = z.object({
  cdContaCorrente: codigoSchema,
  verba: valorOuPercentualSchema,
});

/** Etapa OPCIONAL: `contas` pode vir vazio (o operador avançou sem escolher nenhuma). */
export const salvarContasSchema = idSchema.extend({
  contas: z.array(contaCorrenteSchema).max(50),
}).refine(
  (v) => new Set(v.contas.map((c) => c.cdContaCorrente)).size === v.contas.length,
  { message: "A mesma conta corrente não pode ser usada duas vezes no mesmo registro", path: ["contas"] },
);

/**
 * Etapa OPCIONAL: todos os parâmetros aceitam `null` — o operador pode avançar sem preencher
 * (o frete chega sugerido em `PC_FRETE_PADRAO`, mas nada é obrigatório).
 *
 * O schema aceita todos os campos das duas aplicações; **qual deles vale** é decidido por
 * `PARAMETROS_POR_TIPO` (abaixo), aplicado no servidor antes de gravar.
 */
export const salvarParametrosSchema = idSchema.extend({
  pcComissao: z.number().min(0).max(100).nullable(),
  pcExtra: z.number().min(0).max(100).nullable(),
  pcFrete: z.number().min(0).max(100).nullable(),
  pcTxStExtra: z.number().min(0).max(100).nullable(),
  investimento: valorOuPercentualSchema.nullable(),
});

/* ─── Catálogo de produtos: categoria → valores → itens ────────────────────────────────────── */

/**
 * Produto como o catálogo da API entrega. É a base das DUAS sub-etapas da escolha de produtos
 * (agrupar por categoria e filtrar) e da tabela de itens.
 *
 * A consulta traz mais campos do que estes (NCM, CEST, código de barras, princípio ativo, unidade
 * de venda, caixa fechada, descrição genérica/comercial). Normalizamos **só o que é usado** — campo
 * novo aqui é campo novo em `server/erpQueries.fetchProdutosCatalogo`, num lugar só.
 *
 * ⚠️ Custo e impostos ainda chegam nulos: vêm de uma **segunda consulta**, ligada por `cdProduto`.
 */
export interface ProdutoCatalogo {
  cdProduto: number;
  /** SKU completo, ex.: "#AMPICILAB 500MG 10CAPS (AMPICILINA)". */
  descricao: string;
  /** `tipo` — "MEDICAMENTOS" ou "NÃO MEDICAMENTO". Classifica a linha (ver `ehMedicamento`). */
  tipoProduto: string;
  /** Razão social do fornecedor, ex.: "MULTILAB - JAGUARIUNA". */
  fornecedor: string;
  /** Ex.: "SIMILAR", "GENERICO", "REFERENCIA". */
  subLinha: string;
  /**
   * `Cod_ClaTri` — classificação tributária. É o campo que casa o produto com a regra do estado nas
   * consultas de cálculo (`fin.ct = vr.CT`); vazio, ou sem regra cadastrada, o produto não volta do
   * cálculo e fica sem custo. Ver `shared/precificadorFiscal.ts`.
   */
  codClaTri: string;
  qtEstoque: number | null;
  /* ─── Ficha do produto: não entram no cálculo, aparecem no detalhe do item ─────────────── */
  /** Nome genérico com a apresentação, ex.: "AMPICILINA 500MG 10 caps". */
  descricaoGenerica: string;
  /** Nome comercial curto, ex.: "AMPICILINA". */
  descricaoComercial: string;
  principio: string;
  unidadeVenda: string;
  /** Quantidade da caixa fechada. */
  caixaFechada: number | null;
  /** EAN. */
  codigoBarra: string;
  /** EAN da caixa (DUN-14) — costuma vir vazio. */
  dun14: string;
  ncm: string;
  cest: string;
  vlCusto: number | null;
  pcIcms: number | null;
  pcPisCofins: number | null;
  /** Redução da base do ICMS (%) — descritiva; a redução já está embutida em `pcIcms`. */
  pcRedIcms: number | null;
  vlIcms: number | null;
  vlSt: number | null;
  vlComSt: number | null;
  /* ─── Regra tributária do RS (nulos em SC) ─────────────────────────────────────────────── */
  /** `pc_icms` cru da 1032 — a NOMINAL; `pcIcms` acima já é a efetiva. */
  pcIcmsNominal: number | null;
  pcDiferimento: number | null;
  vlPmpf: number | null;
  pcMva: number | null;
  pcRecBaseIcmsSt: number | null;
  pcDebIcms: number | null;
  /** Preço de venda registrado hoje no ERP (`prc_venda`) — referência no detalhe do item. */
  prcVendaAtual: number | null;
  /** Preço sugerido (`prc_fabric17`) — vira o valor inicial da coluna editável Pç. venda. */
  prcSugerido: number | null;
  /** MC% e markup que a consulta calculou para o preço sugerido — valores iniciais das colunas. */
  mcSugerida: number | null;
  mkSugerido: number | null;
  /* ─── Curva ABC de venda (3ª consulta, 1030) ───────────────────────────────────────────── */
  /** "A", "B" ou "C"; `null` quando o produto não teve venda na janela da consulta. */
  curva: string | null;
  /** Percentual acumulado na curva (26,13) — ficha do item, não entra no cálculo. */
  pcCurva: number | null;
  /** Quantidade vendida na janela da curva — ficha do item. */
  qtVendida: number | null;
}

/* ─── Classificação do produto (medicamento × não medicamento) ─────────────────────────────── */

/**
 * O produto é **medicamento**, pelo campo `tipo` da consulta de catálogo?
 *
 * ⚠️ A consulta devolve dois valores, e um é **negação do outro**: `"MEDICAMENTOS"` (1.900 produtos
 * em SC) e `"NÃO MEDICAMENTO"` (2.764). Um `includes("MEDICAMENTO")` ingênuo marcaria o catálogo
 * inteiro — daí a regra existir como função testada em vez de comparação solta na UI.
 *
 * Tolerante de propósito: normaliza acento, caixa e espaço, e aceita singular ou plural, porque o
 * texto vem do cadastro do ERP e pode variar sem aviso. O que **não** é medicamento não ganha
 * símbolo nenhum na tabela — a ausência é a informação.
 */
export function ehMedicamento(tipo: string | null | undefined): boolean {
  const t = (tipo ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toUpperCase()
    .replace(/\s+/g, " ")
    .trim();
  if (!t) return false;
  // "NAO MEDICAMENTO" contém "MEDICAMENTO": a negação tem de ser descartada ANTES da busca.
  if (/\bNAO\b/.test(t)) return false;
  return t.includes("MEDICAMENTO");
}

/** Campos de TEXTO do catálogo — os únicos por onde faz sentido agrupar. */
type CampoCategoria = "fornecedor" | "descricao" | "subLinha";

export type CategoriaProdutoId = "fornecedor" | "produto" | "subLinha";

export interface CategoriaProduto {
  id: CategoriaProdutoId;
  /** Rótulo da 1ª sub-etapa ("por onde você quer escolher?"). */
  rotulo: string;
  /** Campo do produto que a categoria agrupa. */
  campo: CampoCategoria;
  /** Pergunta da 2ª sub-etapa — o wizard é uma pergunta por tela. */
  pergunta: string;
  /** Uma linha explicando o que a escolha faz, na lista de categorias. */
  ajuda: string;
  /** Cabeçalho da coluna de valores na 2ª sub-etapa. */
  coluna: string;
  /**
   * Plural de `coluna`, para a contagem no pé da lista ("12 fornecedores").
   * Declarado, não derivado: em pt-BR não é só somar "s" — "Fornecedor" → "fornecedores".
   */
  colunaPlural: string;
  /**
   * **Cada valor desta categoria é um produto** (hoje: "Nome do produto", em que cada linha é um
   * SKU). Disso decorrem duas coisas na 2ª sub-etapa:
   *  - o **código** é carregado — localiza na busca e aparece embaixo do nome;
   *  - a coluna de quantidade mostra o **estoque**, e não a contagem de itens (que seria sempre 1).
   *
   * Fornecedor e sub-linha agrupam centenas de produtos: carregar código e estoque de todos só
   * encheria o payload, e a contagem de itens ali é a informação útil.
   */
  porProduto?: boolean;
}

/**
 * As categorias pelas quais o operador pode escolher os produtos. **Registro único**: incluir uma
 * categoria nova (linha, marca, curva…) é acrescentar um item aqui — a busca, a lista com
 * checkbox, a contagem e o filtro final acompanham sozinhos, sem `if` por categoria.
 */
export const CATEGORIAS_PRODUTO: readonly CategoriaProduto[] = [
  {
    id: "fornecedor",
    rotulo: "Fornecedor",
    campo: "fornecedor",
    pergunta: "Quais fornecedores entram?",
    ajuda: "Escolhe fornecedores e traz todos os produtos deles.",
    coluna: "Fornecedor",
    colunaPlural: "Fornecedores",
  },
  {
    id: "produto",
    rotulo: "Nome do produto",
    campo: "descricao",
    pergunta: "Quais produtos entram?",
    ajuda: "Escolhe item a item, pelo nome ou pelo código do produto.",
    coluna: "Produto",
    colunaPlural: "Produtos",
    porProduto: true,
  },
  {
    id: "subLinha",
    rotulo: "Sub-linha",
    campo: "subLinha",
    pergunta: "Quais sub-linhas entram?",
    ajuda: "Escolhe sub-linhas (similar, genérico…) e traz os produtos delas.",
    coluna: "Sub-linha",
    colunaPlural: "Sub-linhas",
  },
];

/**
 * Categorias oferecidas por aplicação — mesmo mecanismo de `PARAMETROS_POR_TIPO`.
 *
 * ⚠️ A **cotação** ainda não tem consulta de produtos nem regras definidas; hoje espelha a
 * precificação só para não inventar comportamento. Quando o negócio definir, é editar esta linha.
 */
export const CATEGORIAS_POR_TIPO: Record<TipoAplicacao, readonly CategoriaProdutoId[]> = {
  precificacao: ["fornecedor", "produto", "subLinha"],
  cotacao: ["fornecedor", "produto", "subLinha"],
};

export function categoriasDe(tipo: TipoAplicacao | null | undefined): CategoriaProduto[] {
  const ids = tipo == null ? CATEGORIAS_PRODUTO.map((c) => c.id) : CATEGORIAS_POR_TIPO[tipo];
  return CATEGORIAS_PRODUTO.filter((c) => ids.includes(c.id));
}

export function categoriaProduto(id: CategoriaProdutoId): CategoriaProduto {
  const c = CATEGORIAS_PRODUTO.find((x) => x.id === id);
  if (!c) throw new Error(`Categoria de produto desconhecida: ${id}`);
  return c;
}

export const categoriaProdutoSchema = z.enum(
  CATEGORIAS_PRODUTO.map((c) => c.id) as [CategoriaProdutoId, ...CategoriaProdutoId[]],
);

/** Um valor distinto da categoria (ex.: um fornecedor) e quantos produtos ele traria. */
export interface ValorCategoria {
  valor: string;
  qtdItens: number;
  /**
   * Códigos dos produtos por trás do valor — preenchido **só** nas categorias `porProduto`.
   * Serve para localizar pelo código e para exibi-lo na lista.
   */
  codigos?: number[];
  /**
   * Estoque somado dos produtos do valor — também só nas categorias `porProduto`, onde a contagem
   * de itens seria sempre 1 e não diria nada. `null` quando nenhum produto tem estoque informado.
   */
  qtEstoque?: number | null;
}

/**
 * Valores distintos da categoria, com a contagem de itens de cada um — é o que a 2ª sub-etapa
 * lista. Vazios são descartados: um cadastro sem fornecedor não vira um balde em branco.
 */
export function valoresDaCategoria(
  produtos: readonly ProdutoCatalogo[],
  id: CategoriaProdutoId,
): ValorCategoria[] {
  const { campo, porProduto } = categoriaProduto(id);
  const conta = new Map<string, { qtdItens: number; codigos: number[]; estoque: number | null }>();
  for (const p of produtos) {
    const v = p[campo].trim();
    if (v === "") continue;
    const atual = conta.get(v) ?? { qtdItens: 0, codigos: [], estoque: null };
    atual.qtdItens++;
    if (porProduto) {
      atual.codigos.push(p.cdProduto);
      /* Soma os estoques (um mesmo nome pode ter mais de um código) mantendo `null` quando nenhum
         produto informou estoque — 0 diria "acabou", que é diferente de "não sei". */
      if (p.qtEstoque != null) atual.estoque = (atual.estoque ?? 0) + p.qtEstoque;
    }
    conta.set(v, atual);
  }
  return Array.from(conta, ([valor, { qtdItens, codigos, estoque }]) => ({
    valor,
    qtdItens,
    ...(porProduto ? { codigos, qtEstoque: estoque } : {}),
  })).sort((a, b) => a.valor.localeCompare(b.valor, "pt-BR"));
}

/**
 * Produtos ligados aos valores escolhidos — o filtro que monta a tabela da precificação.
 * Sem valores escolhidos devolve vazio (nunca "tudo": trazer o catálogo inteiro por engano seria
 * pior do que não trazer nada).
 */
export function filtrarPorCategoria(
  produtos: readonly ProdutoCatalogo[],
  id: CategoriaProdutoId,
  valores: readonly string[],
): ProdutoCatalogo[] {
  if (valores.length === 0) return [];
  const campo = categoriaProduto(id).campo;
  const alvo = new Set(valores.map((v) => v.trim()));
  return produtos.filter((p) => alvo.has(p[campo].trim()));
}

/* ══════════════════════════════════════════════════════════════════════════════════════════════
   Cálculo de preço: MC% ⇄ Preço ⇄ Markup
   ══════════════════════════════════════════════════════════════════════════════════════════════ */

/**
 * As deduções que incidem sobre o **preço de venda**, todas em percentual (12 = 12%).
 *
 * Duas vêm do PRODUTO (ICMS e PIS/COFINS, calculados pela consulta a partir da regra tributária) e
 * três dos PARÂMETROS do registro (comissão, outras despesas e frete). Reproduzem exatamente a
 * conta da consulta de cálculo da região (`calc_precificacao_sc` em SC, `calc_precificacao_rs` no
 * RS), que é a fonte da verdade da fórmula. A forma de SC:
 *
 *   mc = ((P − P·icms − (P − P·icms)·piscofins − P·comissão − P·extra − P·frete − C) / P) × 100
 *
 * ⚠️ **PIS/COFINS não incide sobre o ICMS** (set/2026): a base dele é o preço JÁ SEM o ICMS, para
 * não cobrar imposto sobre imposto — é o `CASE WHEN pc_piscofins > 0` da consulta. As outras quatro
 * deduções incidem sobre o preço cheio. Com PIS/COFINS zerado as duas pontas do CASE coincidem, e é
 * por isso que aqui não existe ramo: `fracaoPisCofins` já devolve 0 e a conta vira a antiga.
 *
 * ⚠️ **`pcIcms` é a alíquota efetivamente aplicada**, escolhida pela CONSULTA (em SC: reduzida com
 * PIS/COFINS, cheia sem). O portal não decide entre cheia e reduzida — recebe uma só, e a usa na
 * dedução, na coluna e no ICMS R$. **A escolha da alíquota é de SC**; o RS (1032) tem regra
 * própria, com a nominal e o diferimento explícitos (ver `pcIcmsNominal`, `pcDiferimento` e o ST).
 *
 * Reagrupando, com `d` = soma das deduções em fração:  **mc% = (1 − d − C/P) × 100**
 */
export interface PremissasPreco {
  /** Alíquota **EFETIVA** de ICMS (já líquida da redução de base), nas duas regiões. */
  pcIcms: number | null;
  pcPisCofins: number | null;
  /**
   * Redução da base do ICMS (%). **Não entra na dedução**: `pcIcms` já chega com ela embutida
   * (reduzir base ≡ reduzir alíquota), e somá-la aplicaria o desconto duas vezes.
   *
   * ⚠️ Desde set/2026 ela **é lida numa conta**: o crédito próprio do ST (`retaDoSt`), que precisa
   * da alíquota reduzida **sem** o diferimento — combinação que `pcIcms` não carrega.
   */
  pcRedIcms?: number | null;
  /**
   * Alíquota **NOMINAL** de ICMS (%) — preenchida só onde a regra da região precisa dela, hoje o
   * **RS**. Ausente = a região não distingue, e quem precisar usa a efetiva.
   *
   * ⚠️ Existe por causa de uma assimetria REAL entre as duas consultas, medida em set/2026: no RS a
   * base do PIS/COFINS é `preço − ICMS pela NOMINAL`, enquanto em SC é `preço − ICMS pela EFETIVA`
   * (ver `fracaoPisCofins`). E o ST do RS calcula a base presumida pela **nominal** e o crédito
   * próprio pela **efetiva** — as duas aparecem na mesma conta.
   *
   * A alternativa seria `pcIcms` significar "efetiva em SC, nominal no RS", que é exatamente a
   * ambiguidade que `icmsEfetivo` (server/erpQueries.ts) foi criado para eliminar; a outra seria
   * reconstruir a nominal por divisão (`efetiva ÷ (1 − red)`), que o módulo já recusa fazer fora de
   * rótulo. Campo explícito, preenchido na borda, sem conta inventada em lugar nenhum.
   */
  pcIcmsNominal?: number | null;
  /**
   * `pc_diferimento` (%) — **diferimento do ICMS**, que reduz a alíquota: `icms × (1 − dif)`.
   *
   * A 1032 o aplica com ou sem PIS/COFINS (até out/2026, só no ramo `pc_piscofins > 0`). Em
   * `pcIcms` ele já vem embutido (a borda normaliza); aqui ele fica explícito porque a **base do
   * PIS/COFINS** precisa dele separado — ela desconta o ICMS diferido mas SEM a redução de base, uma
   * terceira combinação das mesmas duas alíquotas.
   */
  pcDiferimento?: number | null;
  pcComissao: number | null;
  pcExtra: number | null;
  pcFrete: number | null;
  /**
   * **Taxa extra sobre o ST** (%) — o parâmetro `txst_extra` da consulta do RS. Incide sobre o
   * valor do ST, não sobre o preço, e por isso não entra em `deducaoTotal`.
   */
  pcTxStExtra?: number | null;
  /* ─── Insumos do ST (onde há ST) ───────────────────────────────────────────────────────────
     Vêm da consulta e ficam no item porque o ST **depende do preço**: o operador muda a Pç. venda e
     o ST tem de ser refeito na tela, como MC% e markup. Guardar só o `vlSt` que a consulta devolveu
     congelaria o número no primeiro preço e faria a MC mentir a partir da primeira edição. */
  /** `vl_pmpf` — Preço Médio Ponderado Final. Maior que zero escolhe o ramo PMPF do ST. */
  vlPmpf?: number | null;
  /** `pc_mva` — Margem de Valor Agregado (%), usada quando não há PMPF. */
  pcMva?: number | null;
  /** `pc_recbaseicmssst` — redução da base do ICMS-ST (%). */
  pcRecBaseIcmsSt?: number | null;
  /** `pc_debicms` — alíquota de débito do ICMS (%), usada no ramo PMPF. */
  pcDebIcms?: number | null;
}

const pct = (v: number | null | undefined): number => (v ?? 0) / 100;

/* ─── Parâmetros: do registro, com override por item ───────────────────────────────────────── */

/**
 * Os percentuais da etapa 5 (Parâmetros) que valem para o registro inteiro.
 *
 * ⚠️ **`Required` não é decoração.** Em `PremissasPreco` o `pcTxStExtra` é OPCIONAL, porque não
 * existe em SC — e o `Pick` carregava essa opcionalidade para cá, onde ela está errada: o registro
 * sempre tem os quatro campos (podendo ser `null`). Sem o `Required`, montar a base esquecendo um
 * deles **compila**, e foi o que aconteceu: a tela dos itens passava só três, o item herdava
 * `undefined` como taxa de ST e a modal exibia "—" com o registro dizendo 1,5%.
 */
export type ParametrosBase = Required<
  Pick<PremissasPreco, "pcComissao" | "pcExtra" | "pcFrete" | "pcTxStExtra">
>;

/**
 * Campos de parâmetro que UM item pode sobrescrever — na ordem em que aparecem na modal.
 *
 * ⚠️ `pcTxStExtra` entra aqui, mas só **aparece** onde existe: quem o esconde em SC é o `soEmUf` da
 * coluna correspondente em `ITEM_COLUNAS`. A herança em si é regional-agnóstica — se o campo não se
 * aplica, ele é nulo dos dois lados e a herança devolve nulo.
 */
export const PARAMETROS_DO_ITEM = ["pcComissao", "pcExtra", "pcFrete", "pcTxStExtra"] as const;
export type ParametroDoItem = (typeof PARAMETROS_DO_ITEM)[number];

/** Um item, do ponto de vista do cálculo: impostos do produto + os overrides opcionais. */
export type ItemComPremissas = {
  pcIcms: number | null;
  pcPisCofins: number | null;
  pcRedIcms?: number | null;
  /* Do produto, não do operador: a alíquota nominal e os insumos do ST que a consulta do RS traz.
     Ficam no item porque o ST depende do preço e precisa ser refeito a cada edição — inclusive em
     rascunho reaberto, quando não há consulta por trás. */
  pcIcmsNominal?: number | null;
  pcDiferimento?: number | null;
  vlPmpf?: number | null;
  pcMva?: number | null;
  pcRecBaseIcmsSt?: number | null;
  pcDebIcms?: number | null;
} & Partial<Record<ParametroDoItem, number | null>>;

/**
 * As premissas EFETIVAS de um item: impostos do produto + parâmetros, com o valor **do item**
 * quando houver e o **do registro** quando não.
 *
 * Ponto ÚNICO dessa resolução (set/2026), usado pela tabela, pela modal e pela memória do cálculo —
 * se cada tela resolvesse a herança por conta própria, uma mostraria a MC do registro e a outra a do
 * override. `null` no item significa **herdar**: comissão 0 escolhida a dedo é diferente de "não
 * mexi", e por isso o campo é anulável em vez de nascer com o valor copiado.
 */
export function premissasDoItem(item: ItemComPremissas, registro: ParametrosBase): PremissasPreco {
  return {
    pcIcms: item.pcIcms,
    pcPisCofins: item.pcPisCofins,
    pcRedIcms: item.pcRedIcms ?? null,
    pcComissao: item.pcComissao ?? registro.pcComissao,
    pcExtra: item.pcExtra ?? registro.pcExtra,
    pcFrete: item.pcFrete ?? registro.pcFrete,
    pcTxStExtra: item.pcTxStExtra ?? registro.pcTxStExtra,
    /* Insumos do ST vêm do ITEM (a consulta os devolve por produto) e não têm herança do registro:
       são fato do cadastro fiscal, não escolha do operador. */
    vlPmpf: item.vlPmpf ?? null,
    pcMva: item.pcMva ?? null,
    pcRecBaseIcmsSt: item.pcRecBaseIcmsSt ?? null,
    pcDebIcms: item.pcDebIcms ?? null,
    pcIcmsNominal: item.pcIcmsNominal ?? null,
    pcDiferimento: item.pcDiferimento ?? null,
  };
}

/**
 * Quais parâmetros este item sobrescreve (vazio = segue o registro em tudo).
 *
 * A UI usa para marcar a linha na tabela: sem esse aviso, uma MC diferente das vizinhas não tem
 * explicação visível e parece defeito do cálculo.
 */
export function parametrosProprios(item: ItemComPremissas): ParametroDoItem[] {
  return PARAMETROS_DO_ITEM.filter((k) => item[k] != null);
}

/**
 * Duas casas decimais em tudo que o cálculo produz (decisão do negócio, set/2026).
 *
 * Sem isto, resolver o preço a partir da MC% devolvia números como 6,675000000 e 14,333333 na tela.
 * Arredondar o **preço primeiro** e derivar o resto dele mantém as colunas coerentes entre si — é o
 * mesmo valor que vai para o banco, onde as colunas têm 2 casas.
 */
export const CASAS_DECIMAIS = 2;
/**
 * Arredondamento único do módulo — **exportado** porque a tela também deriva valores iniciais
 * (o desconto do preço sugerido) e precisa da MESMA regra do recálculo, senão a primeira edição
 * mudaria a casa decimal de um número que o operador nem tocou.
 */
export const arredondar = (v: number | null): number | null =>
  v == null || !Number.isFinite(v) ? null : Math.round(v * 100) / 100;

/**
 * Fração do preço retida por PIS/COFINS — **calculada sobre o preço menos o ICMS**.
 *
 * 9,25% de PIS/COFINS com ICMS de 12% pesa 8,14% do preço (0,0925 × 0,88), não 9,25%: a base
 * exclui o ICMS para não haver imposto sobre imposto. Fica numa função própria porque a memória do
 * cálculo precisa do MESMO número que a dedução usa.
 */
export function fracaoPisCofins(p: PremissasPreco): number {
  /* ⚠️ Qual ICMS sai da base é **regra da região**, medida nas duas consultas (set/2026):
       SC (1026) — `P − P·(pc_icms − pc_icms·red/100)/100`, ou seja a alíquota EFETIVA;
       RS (1032) — `P − P·pc_icms/100`, a NOMINAL, mesmo havendo redução de base.
     Quem manda `pcIcmsNominal` está declarando a segunda regra; sem o campo vale a primeira, que é
     o comportamento de SC e de todo o histórico do módulo. */
  /* ⚠️ E a alíquota que sai da base vem **diferida**, mas NÃO reduzida: a 1032 escreve
     `(P − P·(icms − icms·dif/100)/100)`, sem o `pc_redicms`. É a terceira combinação das mesmas duas
     alíquotas nesta consulta — por isso as três moram em funções separadas, e não numa só. */
  const icmsDaBase = pct(p.pcIcmsNominal ?? p.pcIcms) * (1 - pct(p.pcDiferimento));
  return (1 - icmsDaBase) * pct(p.pcPisCofins);
}

/**
 * Soma das deduções **proporcionais ao preço**, em fração (0,19 = 19%).
 *
 * ⚠️ O ST do RS fica de FORA de propósito: ele não é uma fração do preço (tem piso em zero e, no
 * ramo PMPF, uma parcela constante), então somá-lo aqui faria a função mentir sobre a própria
 * unidade. Ele entra em reais, por `stDoPreco` — ver `deducaoDoSt`.
 */
export function deducaoTotal(p: PremissasPreco): number {
  return (
    pct(p.pcIcms) + fracaoPisCofins(p) + pct(p.pcComissao) + pct(p.pcExtra) + pct(p.pcFrete)
  );
}

/* ─── Substituição tributária (RS e PR — `UFS_COM_ST`) ─────────────────────────────────────── */

/**
 * **ICMS-ST em reais** para um preço — a regra da consulta `calc_precificacao_rs` (1032),
 * conferida contra a API em 1.414 produtos (set/2026).
 *
 * ```
 * base presumida = PMPF > 0 ? (PMPF − PMPF·recBase) · debIcms      ← ramo PMPF
 *                           : (P · (1 + MVA)) · recBase · nominal  ← ramo MVA
 * ST             = max(0, base presumida − P · efetiva)
 * ```
 *
 * ⚠️ Duas alíquotas diferentes na MESMA conta, e não é descuido da consulta: a base presumida usa a
 * **nominal** (ramo MVA) e o crédito próprio a **efetiva** — é por isso que `pcIcmsNominal` existe.
 *
 * ⚠️ **O piso em zero é o que torna a conta por partes**: abaixo de certo preço o ST some, e é isso
 * que `precoDeMc` tem de respeitar ao inverter. Régua medida — produto 1482 (sem PMPF, MVA 65,6%,
 * redBase 58,8235%, ICMS 17%, P 15,08) → ST 0,6925; produto 4109 (PMPF 26,56) → ST 0, porque o
 * crédito próprio supera a base presumida.
 *
 * `null` quando a região não tem ST (nenhum insumo informado) — diferente de 0, que é "tem ST e
 * deu zero".
 */
export function stDoPreco(preco: number | null, p: PremissasPreco): number | null {
  if (!temSt(p)) return null;
  if (preco == null) return 0;
  /* Preço zero NÃO zera o ST: no ramo PMPF a base presumida independe do preço, e a consulta
     devolve `PMPF·(1 − rec)·deb` (produto 5836: PMPF 9 · débito 25% → ST 2,25). */
  const { constante, coeficiente } = retaDoSt(p);
  return Math.max(0, constante + coeficiente * preco);
}

/** A região tem ST? Basta um insumo informado — ausência total significa "aqui não existe ST". */
function temSt(p: PremissasPreco): boolean {
  return p.vlPmpf != null || p.pcMva != null || p.pcRecBaseIcmsSt != null || p.pcDebIcms != null;
}

/**
 * O ST escrito como **reta em função do preço**: `ST = max(0, constante + coeficiente × P)`.
 *
 * Ponto ÚNICO da álgebra: `stDoPreco` avalia a reta, `precoDeMc` a inverte e `mcMaxima` toma o
 * limite dela. Escrever a mesma reta em três lugares é exatamente como as três pontas passam a
 * discordar — e discordar aqui significa o preço que a tela propõe não produzir a MC que ela
 * prometeu.
 *
 * ⚠️ Os dois ramos da consulta viram os dois casos da reta:
 *  • **PMPF** (`vl_pmpf > 0`): a base presumida é fixa, então só o crédito próprio depende do preço
 *    → coeficiente **negativo** (o ST encolhe quando o preço sobe, e some a partir de certo ponto);
 *  • **MVA**: a base presumida é proporcional ao preço → constante zero e coeficiente é a diferença
 *    entre a carga presumida e a própria.
 */
function retaDoSt(p: PremissasPreco): { constante: number; coeficiente: number } {
  /* ⚠️ `pc_recbaseicmssst` é uma **REDUÇÃO** da base presumida: entra como `(1 − rec)`, nunca como
     `× rec`. Os dois ramos da consulta concordam nisso — o de PMPF sempre escreveu
     `(pmpf − pmpf × rec)`, que é a mesma coisa. Custou um bug em produção: a versão que multiplicava
     pela redução dava ST 2,57 onde a consulta diz 1,24 (produto 8559, set/2026), e o nome do campo
     não denuncia o sentido. */
  const baseReduzida = 1 - pct(p.pcRecBaseIcmsSt);
  const nominal = pct(p.pcIcmsNominal ?? p.pcIcms);
  /* ⚠️ O crédito próprio do ST é `icms × (1 − red)` — **sem o diferimento**. Por isso ele é
     reconstruído aqui em vez de ler `pcIcms`, que já vem diferido: a 1032 aplica o diferimento na
     conta da MC e não na do ST, e usar a mesma alíquota nas duas daria um ST maior do que o devido
     em 431 produtos. */
  const icmsProprio = nominal * (1 - pct(p.pcRedIcms));
  const pmpf = p.vlPmpf ?? 0;
  return pmpf > 0
    ? { constante: pmpf * baseReduzida * pct(p.pcDebIcms), coeficiente: -icmsProprio }
    : { constante: 0, coeficiente: (1 + pct(p.pcMva)) * baseReduzida * nominal - icmsProprio };
}

/**
 * Preço **com ST** — espelha o `vl_comst` da consulta: sem ST, é o próprio preço.
 *
 * Existe como função porque é calculado em dois lugares (na chegada do catálogo e a cada edição), e
 * a primeira versão tinha os dois: a tabela recebia o `vl_comst` da CONSULTA e a modal recalculava o
 * ST — resultado, o resumo mostrava "ST 2,57" ao lado de "Pç. c/ ST 28,14" num preço de 26,90, dois
 * números que não fecham entre si. Fonte única resolve na raiz.
 */
export function vlComStDePreco(preco: number | null, st: number | null): number | null {
  if (preco == null || st == null) return null;
  return st > 0 ? preco + st : preco;
}

/**
 * O que o ST tira do preço, em reais: ele aparece em DOIS termos da consulta — o frete incide sobre
 * `preço + ST` (e não só sobre o preço) e há a taxa extra `ST × txst_extra`.
 */
function deducaoDoSt(preco: number | null, p: PremissasPreco): number {
  const st = stDoPreco(preco, p);
  if (st == null || st === 0) return 0;
  return st * fracaoSobreSt(p);
}

/**
 * MC% máxima possível: mesmo com custo zero, as deduções consomem parte do preço. Acima disso não
 * existe preço que feche a conta — é o limite que a UI usa para avisar em vez de mostrar "—".
 */
export function mcMaxima(p: PremissasPreco): number {
  /* Com ST, o teto é o LIMITE da MC quando o preço cresce: `ST/P → max(0, coeficiente)`, porque a
     parcela constante se dilui. Isso cobre os dois ramos sem `if`: no PMPF o coeficiente é negativo
     (o ST desaparece em preço alto) e o teto volta a ser o de sempre; no MVA com carga presumida
     acima da própria, o ST nunca some e o teto fica genuinamente mais baixo. */
  const fracaoSt = temSt(p) ? Math.max(0, retaDoSt(p).coeficiente) * fracaoSobreSt(p) : 0;
  return (1 - deducaoTotal(p) - fracaoSt) * 100;
}

/** O ST é cobrado duas vezes no preço: o frete incide sobre `preço + ST`, e há a taxa extra. */
const fracaoSobreSt = (p: PremissasPreco): number => pct(p.pcFrete) + pct(p.pcTxStExtra);

/**
 * Preço ou custo zerado: a consulta não apura MC e devolve **0** em `mc` e `vl_mc` — é o
 * `CASE WHEN prc_fabric17 <= 0 OR vl_cmc <= 0 THEN 0` (1032, 07/10/2026). Ponto único da guarda,
 * lido pela MC%, pela MC em reais e pela memória, para as três não divergirem.
 */
export function semApuracaoDeMc(preco: number | null, custo: number | null): boolean {
  return preco != null && custo != null && (preco <= 0 || custo <= 0);
}

/**
 * MC% resultante de um preço. `null` quando falta preço ou custo; **0** com preço ou custo zerado
 * (ver `semApuracaoDeMc`).
 */
export function mcDePreco(preco: number | null, custo: number | null, p: PremissasPreco): number | null {
  // Espelha o CASE da consulta: sem custo conhecido, a MC não é afirmada como 0 — fica indefinida.
  if (preco == null || custo == null) return null;
  if (semApuracaoDeMc(preco, custo)) return 0;
  /* O ST entra em REAIS (não é fração do preço: tem piso em zero e parcela constante), somado ao
     custo porque é o outro termo que o preço precisa cobrir. */
  return (1 - deducaoTotal(p) - (custo + deducaoDoSt(preco, p)) / preco) * 100;
}

/**
 * Preço necessário para atingir uma MC% — a pergunta "por quanto preciso vender?".
 * `null` quando a meta é inalcançável (deduções + MC ≥ 100%), em vez de devolver número negativo.
 *
 * ⚠️ **Com ST a inversão é POR PARTES.** `ST = max(0, constante + coeficiente·P)` tem um joelho: de
 * um lado o ST participa da conta, do outro ele é zero. Resolver só um dos lados devolveria um
 * preço que não produz a MC pedida — e o operador digitaria 25% para ver 23% aparecer na linha.
 * Por isso resolvemos os DOIS e ficamos com o que se confirma no próprio preço encontrado.
 */
export function precoDeMc(mc: number | null, custo: number | null, p: PremissasPreco): number | null {
  if (mc == null || custo == null || custo <= 0) return null;

  /* Sem ST: mc/100 = 1 − d − custo/P. */
  const semSt = (): number | null => {
    const den = 1 - deducaoTotal(p) - mc / 100;
    return den > 0 ? custo / den : null;
  };
  if (!temSt(p)) return semSt();

  /* Com ST ativo, substituindo a reta:
       mc/100 = 1 − d − (custo + (constante + coeficiente·P)·fSt) / P
              = 1 − d − coeficiente·fSt − (custo + constante·fSt) / P
     — que é a mesma forma de sempre, com a dedução e o custo ajustados. */
  const { constante, coeficiente } = retaDoSt(p);
  const fSt = fracaoSobreSt(p);
  const den = 1 - deducaoTotal(p) - coeficiente * fSt - mc / 100;
  const comSt = den > 0 ? (custo + constante * fSt) / den : null;

  if (comSt != null && (stDoPreco(comSt, p) ?? 0) > 0) return comSt;
  const zerado = semSt();
  if (zerado != null && (stDoPreco(zerado, p) ?? 0) === 0) return zerado;
  /* Nenhum dos dois se confirma (o joelho cai dentro do intervalo): fica com o que existe, para a
     tela propor um preço em vez de um traço. */
  return comSt ?? zerado;
}

/**
 * Markup% de um preço: quanto o preço sobe sobre o custo.
 *
 * Preço ou custo zerado devolve 0, como o `CASE WHEN vl_cmc <= 0 OR Prc_Fabric17 <= 0` da consulta.
 * Sem a guarda do PREÇO, produto com `prc_fabric17 = 0` dava markup −100% na tela enquanto a
 * consulta dizia 0 (achado ao conferir os 4.771 produtos de SC contra a 1026, set/2026).
 */
export function mkDePreco(preco: number | null, custo: number | null): number | null {
  if (preco == null || custo == null) return null;
  if (custo <= 0 || preco <= 0) return 0;
  return ((preco - custo) / custo) * 100;
}

/** Preço que produz um markup%. */
export function precoDeMk(mk: number | null, custo: number | null): number | null {
  if (mk == null || custo == null || custo <= 0) return null;
  return custo * (1 + mk / 100);
}

/** ICMS em reais sobre o preço de venda. */
export function vlIcmsDePreco(preco: number | null, pcIcms: number | null): number | null {
  if (preco == null || pcIcms == null) return null;
  return preco * pct(pcIcms);
}

/**
 * **MC em reais** — o que sobra do preço depois de todas as deduções e do custo, ou seja o
 * NUMERADOR da MC%.
 *
 * É o `vl_mc` que a consulta do RS devolve e, ao mesmo tempo, a linha "Sobra" da memória do
 * cálculo: os dois passaram a ler daqui justamente para não poderem divergir — a memória existe
 * para explicar o número da tela, e se cada uma fizesse a própria conta a explicação poderia
 * contradizer o que está sendo explicado.
 *
 * ⚠️ Com preço ou custo zerado devolve **0**, como a consulta (`semApuracaoDeMc`). Até out/2026 a
 * função devolvia a sobra (preço − deduções) nesse caso, e o resumo da modal mostrava "MC % 0" ao
 * lado de uma MC em reais positiva; a 1032 de 07/10/2026 zera as duas, e o painel acompanha.
 */
export function vlMcDePreco(
  preco: number | null,
  custo: number | null,
  p: PremissasPreco,
): number | null {
  if (preco == null || custo == null) return null;
  if (semApuracaoDeMc(preco, custo)) return 0;
  return preco - preco * deducaoTotal(p) - deducaoDoSt(preco, p) - custo;
}

/**
 * **Desconto %** do preço novo sobre o preço que o produto tem HOJE no ERP (`prc_venda`):
 * `100 − (preço × 100 / prc_venda)`.
 *
 * A referência é o preço **atual**, não o sugerido pela consulta (`prc_fabric17`) — contra o
 * sugerido o desconto nasceria 0,00% em toda linha, que não informa nada. Positivo = o preço novo
 * está abaixo do atual; **negativo = acréscimo** (vender acima do preço de hoje), como MC% e markup,
 * que também aparecem negativos na tabela.
 *
 * `null` quando não há preço atual ou ele é zero: a conta divide por ele, e produto novo (ainda sem
 * preço no ERP) não tem desconto a apurar — a coluna mostra "—", que é mais honesto que 100%.
 */
export function descontoDePreco(preco: number | null, prcVendaAtual: number | null): number | null {
  if (preco == null || prcVendaAtual == null || prcVendaAtual <= 0) return null;
  return 100 - (preco * 100) / prcVendaAtual;
}

/**
 * Campos que disparam recálculo ao serem editados.
 *
 * `vlCusto` entrou em out/2026: trocar o custo mantém o **markup** e refaz preço e MC% (ver
 * `recalcularLinha`). O caminho inverso não existe — editar preço, MC%, markup ou parâmetro
 * **nunca** mexe no custo, que é dado de entrada e não resultado.
 */
export type CampoRecalculo = "vlVenda" | "mcProduto" | "mkProduto" | "vlCusto";

/** O que o recálculo devolve — só os campos derivados (o editado fica como o operador digitou). */
export interface LinhaCalculada {
  /** O custo da conta: o editado, quando o campo é `vlCusto`; senão o da linha, intocado. */
  vlCusto: number | null;
  vlVenda: number | null;
  mcProduto: number | null;
  mkProduto: number | null;
  vlIcms: number | null;
  /** Desconto sobre o preço atual do ERP — muda junto com o preço, como o ICMS R$. */
  pcDesconto: number | null;
  /**
   * ST e preço com ST — **derivados do preço**, como o ICMS R$. `null` onde não há ST (SC).
   *
   * ⚠️ É o motivo de os insumos do ST viverem no item: congelar o `vl_st` que a consulta devolveu
   * faria a MC divergir na primeira edição de preço, mostrando um ST que não é o daquele preço.
   */
  vlSt: number | null;
  vlComSt: number | null;
}

/**
 * Recalcula a linha a partir do campo que o operador acabou de editar.
 *
 * Os três campos são amarrados pelo **preço**: editar qualquer um redefine os outros dois.
 *   • preço  → MC% e markup saem dele;
 *   • MC%    → acha o preço que atinge a meta, e daí o markup;
 *   • markup → acha o preço, e daí a MC%;
 *   • custo  → **mantém o markup** e acha o preço (custo × (1 + markup)), e daí a MC%. É a âncora
 *     que faz preço e MC% andarem juntos com o custo (decisão do negócio, out/2026: "alterar o custo
 *     recalcula a MC% e o preço"). Âncora no preço mudaria só a MC; âncora na MC, só o preço. Sem
 *     markup (ou custo zero, onde markup não tem sentido) o preço fica e a MC% é refeita sobre ele.
 *
 * **O campo editado nunca é reescrito**: quem digita MC% 55,32 vê 55,32. Os derivados saem em
 * **duas casas**, e o preço é arredondado ANTES de gerar os outros dois — então o que a tela mostra
 * fecha entre si e é igual ao que vai para o banco (colunas de 2 casas). Consequência aceita: pedir
 * MC% 55,32 pode devolver um preço cujo recálculo daria 55,31; o campo digitado manda.
 * Reabrir um rascunho **não** recalcula nada (mostra o que foi salvo).
 */
export function recalcularLinha(
  linha: {
    vlVenda: number | null;
    mcProduto: number | null;
    mkProduto: number | null;
    vlCusto: number | null;
    /** Preço atual do ERP — base do desconto; não muda com a edição, só entra na conta. */
    prcVendaAtual?: number | null;
  },
  campo: CampoRecalculo,
  valor: number | null,
  p: PremissasPreco,
): LinhaCalculada {
  const custo = campo === "vlCusto" ? valor : linha.vlCusto;

  /* Custo novo com markup e custo utilizáveis: o preço sai do markup MANTIDO. Fora disso o preço
     fica onde está e só a MC% acompanha o custo. */
  const ancoraMarkup =
    campo === "vlCusto" && linha.mkProduto != null && custo != null && custo > 0;

  /* O preço arredonda PRIMEIRO: MC% e markup saem dele, então derivar do valor cheio deixaria a
     tela mostrando percentuais que não batem com o preço exibido. */
  const preco =
    campo === "vlVenda"
      ? valor
      : campo === "vlCusto"
        ? ancoraMarkup
          ? arredondar(precoDeMk(linha.mkProduto, custo))
          : linha.vlVenda
        : arredondar(campo === "mcProduto" ? precoDeMc(valor, custo, p) : precoDeMk(valor, custo));

  /* O markup mantido NÃO é reescrito (como o campo digitado nas outras edições): refazê-lo do
     preço arredondado trocaria 40,00 por 39,98 sem o operador ter tocado nele. */
  const mkMantido = campo === "mkProduto" ? valor : ancoraMarkup ? linha.mkProduto : undefined;

  const st = stDoPreco(preco, p);
  return {
    vlCusto: custo,
    vlVenda: preco,
    mcProduto: campo === "mcProduto" ? valor : arredondar(mcDePreco(preco, custo, p)),
    mkProduto: mkMantido !== undefined ? mkMantido : arredondar(mkDePreco(preco, custo)),
    vlIcms: arredondar(vlIcmsDePreco(preco, p.pcIcms)),
    /* Sai do preço JÁ arredondado, pela mesma razão da MC%: o desconto exibido tem de ser o do
       preço exibido. */
    pcDesconto: arredondar(descontoDePreco(preco, linha.prcVendaAtual ?? null)),
    vlSt: arredondar(st),
    vlComSt: arredondar(vlComStDePreco(preco, st)),
  };
}

/* ─── Custo informado pelo operador (out/2026) ──────────────────────────────────────────────── */

/** O mínimo que as regras do custo informado precisam saber de um item. */
export interface ItemComCusto {
  vlCusto: number | null;
  /** O custo da consulta; `null` = linha antiga (antes de out/2026), tratada como "não informado". */
  vlCustoConsulta?: number | null;
}

/**
 * O custo da linha foi **informado** pelo operador (na modal ou por planilha), em vez de vir da
 * consulta? É o que acende o símbolo na coluna Custo e habilita o restaurar.
 *
 * ⚠️ Linha sem `vlCustoConsulta` (rascunho salvo antes da coluna existir) conta como NÃO informada:
 * a ausência do dado não pode inventar uma simulação que ninguém fez.
 */
export function custoInformado(item: ItemComCusto): boolean {
  return item.vlCustoConsulta != null && item.vlCusto !== item.vlCustoConsulta;
}

/**
 * O item aceita custo informado? Só se a consulta devolveu a linha de cálculo — produto **sem
 * custo** é o sinal da pendência fiscal (`pendenciaFiscal`), e sem regra tributária não há ICMS
 * nem PIS/COFINS: um custo digitado ali produziria uma MC% sem impostos, com cara de certa, e ainda
 * apagaria o alerta que manda o produto para o fiscal.
 */
export function aceitaCustoInformado(item: ItemComCusto): boolean {
  return item.vlCusto != null || item.vlCustoConsulta != null;
}

/**
 * Troca o custo da linha e refaz a conta (âncora no markup — ver `recalcularLinha`).
 *
 * `valor` nulo (campo apagado) **volta ao custo da consulta** — apagar é o gesto natural de
 * desfazer, e um custo vazio deixaria a linha sem conta nenhuma. O custo da consulta é capturado na
 * primeira troca quando a linha ainda não o tinha (rascunho antigo), para o restaurar ter para onde
 * voltar.
 */
export function editarCusto<T extends ItemComCusto & Parameters<typeof recalcularLinha>[0]>(
  item: T,
  valor: number | null,
  p: PremissasPreco,
): T {
  if (!aceitaCustoInformado(item)) return item;
  const consulta = item.vlCustoConsulta ?? item.vlCusto;
  const custo = valor ?? consulta;
  return { ...item, vlCustoConsulta: consulta, ...recalcularLinha(item, "vlCusto", custo, p) };
}

/* ─── Memória do cálculo (a conta aberta, passo a passo) ───────────────────────────────────── */

/** Uma linha da memória: o que entrou na conta e quanto. */
export interface PassoCalculo {
  rotulo: string;
  /** Como aquele número saiu (ex.: "12% de 31,10"). */
  detalhe?: string;
  valor: number | null;
  formato: "moeda" | "percentual";
  /** Desconta do preço — a UI mostra com sinal negativo. */
  desconta?: boolean;
  /** Resultado do bloco (a UI destaca). */
  resultado?: boolean;
}

/**
 * Todo valor da memória sai com **2 casas**, como as colunas da tabela.
 *
 * Sem isto a memória mostrava 45,059% onde a coluna exibia 45,06% — e o operador ficaria conferindo
 * dois números diferentes para a mesma coisa. Arredondar aqui também faz a conta FECHAR na tela:
 * as parcelas exibidas somam exatamente a sobra exibida.
 */
const passo = (p: PassoCalculo): PassoCalculo => ({ ...p, valor: arredondar(p.valor) });

/**
 * Números nos RÓTULOS da memória, em pt-BR — compartilhados com a memória do Pescador para as duas
 * modais escreverem a conta do mesmo jeito. (Antes saíam com `toFixed`/`String`: "1.5% de 3.70",
 * com ponto, ao lado dos valores da linha já em vírgula.)
 */
const NUM_PC = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 2 });
const NUM_VALOR = new Intl.NumberFormat("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** Percentual: 2 casas, sem arrastar zeros (25 → "25", 1,5 → "1,5", 17,0024 → "17"). */
export const formatarPc = (v: number | null | undefined): string => (v == null ? "—" : NUM_PC.format(v));

/** Valor em reais: sempre 2 casas ("3,70"). */
export const formatarValor = (v: number): string => NUM_VALOR.format(v);

export interface BlocoMemoria {
  titulo: string;
  /** A fórmula em uma linha, para quem quer conferir de cabeça. */
  formula: string;
  passos: PassoCalculo[];
}

/**
 * **Memória do cálculo** de uma linha: abre a conta que produziu MC%, markup e ICMS R$.
 *
 * Usa as MESMAS funções do recálculo (`deducaoTotal`, `mcDePreco`…), então é impossível a memória
 * mostrar uma conta e a tabela outra — se a fórmula mudar, as duas mudam juntas. É a versão
 * explicada da conta da consulta de cálculo da região (1026 em SC, 1032 no RS, com o bloco do ST).
 */
export function memoriaCalculo(
  linha: { vlVenda: number | null } & ItemComCusto,
  p: PremissasPreco,
): BlocoMemoria[] {
  const preco = linha.vlVenda;
  const custo = linha.vlCusto;
  /* Custo informado pelo operador aparece COM esse nome e com o da consulta ao lado: a memória
     existe para conferir a conta, e "custo médio comercial" num custo simulado seria afirmar algo
     que não é verdade. */
  const passoCusto: PassoCalculo = custoInformado(linha)
    ? {
        rotulo: "Custo informado",
        detalhe: `consulta: ${formatarValor(linha.vlCustoConsulta!)}`,
        valor: custo,
        formato: "moeda",
        desconta: true,
      }
    : { rotulo: "Custo médio comercial", valor: custo, formato: "moeda", desconta: true };
  const emReais = (pc: number | null | undefined): number | null =>
    preco == null || pc == null ? null : preco * pct(pc);
  const comoPc = (pc: number | null | undefined): string =>
    preco == null || pc == null ? "—" : `${formatarPc(pc)}% de ${formatarValor(preco)}`;

  /**
   * Alíquota do ICMS **com a origem explicada**. A consulta devolve `pc_icms` já líquido da redução
   * de base, então a memória mostraria "7% de 69,09" sem dizer por que não são os 12% da tabela do
   * estado — e o operador iria conferir contra o valor errado.
   *
   * Mostramos a alíquota EFETIVA (a mesma da coluna ICMS %) e a redução como nota. Não
   * reconstruímos a nominal (`efetiva ÷ (1 − red)`): seria um número inventado por divisão, sujeito
   * a arredondamento, para dizer algo que a nota já diz.
   */
  /** Há redução de base neste item? Decide se a memória mostra o passo da base. */
  const temReducao = p.pcRedIcms != null && p.pcRedIcms > 0;
  /** Diferimento aplicado? Com ou sem PIS/COFINS — ver `icmsEfetivo`. */
  const temDiferimento = p.pcDiferimento != null && p.pcDiferimento > 0;

  /**
   * Base do ICMS: o preço menos a redução. É o passo que a consulta dá —
   * `(P − P·red/100) · icms/100` — e mostrá-lo é o que explica um ICMS de 1,56 num preço de 12,99.
   */
  const baseIcms = preco == null || !temReducao ? null : preco * (1 - p.pcRedIcms! / 100);

  /**
   * Alíquota NOMINAL, para o rótulo. **Quando a região a informa** (RS), é ela que vale; só na
   * ausência é que se deriva da efetiva (`efetiva ÷ (1 − red)`), que é o caso de SC — ali a consulta
   * não manda a nominal e a divisão é aceitável porque serve a uma etiqueta exibida em 2 casas.
   * Nenhum valor em REAIS sai daqui: esses saem sempre da efetiva sobre o preço.
   */
  const icmsNominal =
    p.pcIcmsNominal ??
    (p.pcIcms == null ? null : temReducao ? p.pcIcms / (1 - p.pcRedIcms! / 100) : p.pcIcms);

  const comoIcms = (): string => {
    if (preco == null || p.pcIcms == null) return "—";
    /* Com redução, o ICMS é a alíquota nominal sobre a BASE — é assim que a consulta calcula, e é
       o que o operador confere contra a tabela do estado. Sem redução, alíquota sobre o preço. */
    /* A alíquota sobre a base é a efetiva SEM a redução (`efetiva ÷ (1 − red)`): é a nominal quando
       não há diferimento e a nominal diferida quando há — senão a linha diria "17% de 6,24" e o
       valor ao lado seria o de 12%. */
    return temReducao && baseIcms != null
      ? `${formatarPc(p.pcIcms / (1 - p.pcRedIcms! / 100))}% de ${formatarValor(baseIcms)}`
      : `${formatarPc(p.pcIcms)}% de ${formatarValor(preco)}`;
  };

  /* PIS/COFINS tem base própria (preço − ICMS). A memória mostra a base explicitamente, senão o
     operador confere "9,25% de 27,22" contra um valor que não é 9,25% de 27,22.
     ⚠️ O ICMS que sai da base é o MESMO que `fracaoPisCofins` usa — nominal no RS, efetiva em SC.
     Ler de outro lugar aqui faria a memória explicar uma conta e a coluna mostrar outra. */
  const basePisCofins = preco == null ? null : preco - preco * pct(p.pcIcmsNominal ?? p.pcIcms);
  const pisCofinsEmReais = preco == null ? null : preco * fracaoPisCofins(p);
  const comoPisCofins =
    preco == null || p.pcPisCofins == null || basePisCofins == null
      ? "—"
      : `${formatarPc(p.pcPisCofins)}% de ${formatarValor(basePisCofins)} (preço − ICMS)`;

  /* ─── Substituição tributária: só aparece onde existe (RS e PR) ─────────────────────────── */
  const st = stDoPreco(preco, p);
  const { constante, coeficiente } = temSt(p) ? retaDoSt(p) : { constante: 0, coeficiente: 0 };
  /** Base presumida e crédito próprio, os dois lados da conta do ST. */
  const basePresumida = preco == null || !temSt(p) ? null : constante + (coeficiente + pct(p.pcIcms)) * preco;
  const icmsProprio = preco == null || !temSt(p) ? null : preco * pct(p.pcIcms);
  /* O frete do RS incide sobre **preço + ST**, não só sobre o preço. */
  const baseFrete = preco == null ? null : preco + (st ?? 0);
  const freteEmReais = baseFrete == null ? null : baseFrete * pct(p.pcFrete);
  const txStEmReais = st == null ? null : st * pct(p.pcTxStExtra);

  /** Sobra depois de todas as deduções e do custo — o numerador da MC (o `vl_mc` da consulta). */
  const sobra = vlMcDePreco(preco, custo, p);
  /* Preço ou custo zerado: a sobra e a MC são 0 por convenção da consulta, não pela conta acima.
     Sem dizer isso, a memória listaria deduções e terminaria num zero que elas não explicam. */
  const semMc = semApuracaoDeMc(preco, custo);

  return [
    {
      titulo: "Margem de contribuição (MC %)",
      formula: "MC % = (preço − impostos − comissão − outras despesas − frete − custo) ÷ preço",
      passos: ([
        { rotulo: "Preço de venda", valor: preco, formato: "moeda" },
        /* Passo informativo (não desconta): a base sobre a qual o ICMS incide. */
        ...(temReducao
          ? [
              {
                rotulo: "Base do ICMS",
                detalhe: `${preco == null ? "—" : formatarValor(preco)} − ${formatarPc(p.pcRedIcms)}% de redução`,
                valor: baseIcms,
                formato: "moeda" as const,
              },
            ]
          : []),
        { rotulo: "ICMS", detalhe: comoIcms(), valor: emReais(p.pcIcms), formato: "moeda", desconta: true },
        { rotulo: "PIS/COFINS", detalhe: comoPisCofins, valor: pisCofinsEmReais, formato: "moeda", desconta: true },
        { rotulo: "Comissão", detalhe: comoPc(p.pcComissao), valor: emReais(p.pcComissao), formato: "moeda", desconta: true },
        { rotulo: "Outras despesas", detalhe: comoPc(p.pcExtra), valor: emReais(p.pcExtra), formato: "moeda", desconta: true },
        {
          rotulo: "Frete",
          /* Onde há ST, a base do frete é **preço + ST** — dizer só "1,5% de 78,72" faria o operador
             conferir contra um número que não é o da linha. */
          detalhe:
            preco == null || p.pcFrete == null
              ? "—"
              : st != null && st > 0
                ? `${formatarPc(p.pcFrete)}% de ${formatarValor(baseFrete!)} (preço + ST)`
                : comoPc(p.pcFrete),
          valor: freteEmReais,
          formato: "moeda",
          desconta: true,
        },
        /* Taxa extra sobre o ST: existe só onde há ST, e some quando ele zera — um passo de 0,00
           ao lado de outro de 0,00 não informa, atrapalha. */
        ...(st != null && st > 0
          ? [
              {
                rotulo: "Taxa extra sobre o ST",
                detalhe: `${formatarPc(p.pcTxStExtra ?? 0)}% de ${formatarValor(st)}`,
                valor: txStEmReais,
                formato: "moeda" as const,
                desconta: true,
              },
            ]
          : []),
        passoCusto,
        {
          rotulo: "Sobra",
          detalhe: semMc ? "preço ou custo zerado: a consulta não apura MC" : "o que resta do preço",
          valor: sobra,
          formato: "moeda",
        },
        {
          rotulo: "MC %",
          detalhe:
            semMc || preco == null || sobra == null
              ? undefined
              : `${formatarValor(sobra)} ÷ ${formatarValor(preco)}`,
          valor: mcDePreco(preco, custo, p),
          formato: "percentual",
          resultado: true,
        },
      ] as PassoCalculo[]).map(passo),
    },
    /* Bloco que só existe onde há ST (RS e PR). Ele abre os DOIS lados da conta e o piso: sem
       isso, um "ST 0,00" convivendo com uma base presumida de 1,86 parece defeito do painel, quando
       é a regra funcionando — o crédito próprio simplesmente superou a base. */
    ...(temSt(p)
      ? [
          {
            titulo: "Substituição tributária (ST)",
            formula: "ST = base presumida − ICMS próprio (nunca menor que zero)",
            passos: ([
              { rotulo: "Preço de venda", valor: preco, formato: "moeda" },
              {
                rotulo: "Base presumida do ICMS-ST",
                detalhe:
                  (p.vlPmpf ?? 0) > 0
                    ? `PMPF ${formatarValor(p.vlPmpf ?? 0)}${
                        (p.pcRecBaseIcmsSt ?? 0) > 0 ? ` − ${formatarPc(p.pcRecBaseIcmsSt)}% de redução` : ""
                      }, a ${formatarPc(p.pcDebIcms ?? null)}%`
                    : `${preco == null ? "—" : formatarValor(preco)} + ${formatarPc(p.pcMva ?? 0)}% de MVA${
                        (p.pcRecBaseIcmsSt ?? 0) > 0 ? ` − ${formatarPc(p.pcRecBaseIcmsSt)}% de redução` : ""
                      }, a ${formatarPc(p.pcIcmsNominal ?? p.pcIcms)}%`,
                valor: basePresumida,
                formato: "moeda" as const,
              },
              /* O crédito próprio usa a alíquota EFETIVA, enquanto a base presumida usa a nominal —
                 é a assimetria da consulta, e mostrá-la evita a pergunta "por que 17 ali e 7 aqui?". */
              {
                rotulo: "ICMS próprio",
                detalhe: comoIcms(),
                valor: icmsProprio,
                formato: "moeda" as const,
                desconta: true,
              },
              {
                rotulo: "ST",
                detalhe:
                  basePresumida != null && icmsProprio != null && basePresumida - icmsProprio < 0
                    ? "o ICMS próprio supera a base presumida — não há ST a recolher"
                    : undefined,
                valor: st,
                formato: "moeda" as const,
                resultado: true,
              },
            ] as PassoCalculo[]).map(passo),
          },
        ]
      : []),
    {
      titulo: "Markup",
      formula: "Markup % = (preço − custo) ÷ custo",
      passos: ([
        { rotulo: "Preço de venda", valor: preco, formato: "moeda" },
        passoCusto,
        {
          rotulo: "Markup %",
          detalhe:
            preco == null || custo == null || custo <= 0
              ? undefined
              : `${formatarValor(preco - custo)} ÷ ${formatarValor(custo)}`,
          valor: mkDePreco(preco, custo),
          formato: "percentual",
          resultado: true,
        },
      ] as PassoCalculo[]).map(passo),
    },
    {
      titulo: "ICMS em reais",
      formula: "ICMS R$ = preço × alíquota",
      passos: ([
        { rotulo: "Preço de venda", valor: preco, formato: "moeda" },
        ...(temReducao
          ? [
              {
                rotulo: "Base do ICMS",
                detalhe: `${preco == null ? "—" : formatarValor(preco)} − ${formatarPc(p.pcRedIcms)}% de redução`,
                valor: baseIcms,
                formato: "moeda" as const,
              },
            ]
          : []),
        {
          rotulo: "Alíquota de saída",
          /* Sem esta nota o operador vê 12% onde a regra do produto diz 17% e procura defeito. Os
             dois abatimentos podem coexistir, então a frase os lista na ordem em que se aplicam. */
          detalhe:
            temReducao || temDiferimento
              ? [
                  `${formatarPc(icmsNominal)}%`,
                  temReducao ? `redução de base de ${formatarPc(p.pcRedIcms)}%` : null,
                  temDiferimento ? `diferimento de ${formatarPc(p.pcDiferimento)}%` : null,
                ]
                  .filter(Boolean)
                  .join(" com ") + ` = ${formatarPc(p.pcIcms)}% efetivos`
              : undefined,
          valor: p.pcIcms,
          formato: "percentual",
        },
        { rotulo: "ICMS R$", detalhe: comoIcms(), valor: vlIcmsDePreco(preco, p.pcIcms), formato: "moeda", resultado: true },
      ] as PassoCalculo[]).map(passo),
    },
  ];
}

/** Custo e impostos de um produto — o que a consulta de cálculo acrescenta ao catálogo. */
export interface CalculoProduto {
  cdProduto: number;
  /** `vl_cmc` — custo médio comercial. */
  vlCusto: number | null;
  pcIcms: number | null;
  pcPisCofins: number | null;
  /**
   * `pc_redicms` — redução da base do ICMS (%). **Descritiva**: a redução já vem embutida em
   * `pcIcms` (reduzir base ≡ reduzir alíquota), e existe para a memória explicar a alíquota.
   */
  pcRedIcms: number | null;
  /** `prc_venda` — preço de venda hoje registrado no ERP (referência, não entra no cálculo). */
  prcVendaAtual: number | null;
  /** `prc_fabric17` — o preço que a tabela sugere. */
  prcSugerido: number | null;
  /** `mc` e `mkp` que a consulta calculou para esse preço. */
  mcSugerida: number | null;
  mkSugerido: number | null;
  /* ─── Só as consultas com ST (1032 RS, 1039 PR) devolvem estes; em SC ficam nulos ────────── */
  /** `pc_icms` cru — a alíquota NOMINAL (a efetiva é derivada dela na borda). */
  pcIcmsNominal: number | null;
  /** `pc_diferimento` — reduz a alíquota do ICMS (com ou sem PIS/COFINS). */
  pcDiferimento: number | null;
  vlPmpf: number | null;
  pcMva: number | null;
  pcRecBaseIcmsSt: number | null;
  pcDebIcms: number | null;
}

/**
 * As premissas que o ST precisa, a partir da linha de cálculo. Comissão/frete não entram na conta do
 * ST — só do preço —, então vão nulos: o tipo os exige, a conta não os usa.
 */
function premissasDoCalculo(c: CalculoProduto): PremissasPreco {
  return {
    pcIcms: c.pcIcms,
    pcPisCofins: c.pcPisCofins,
    pcRedIcms: c.pcRedIcms,
    pcIcmsNominal: c.pcIcmsNominal,
    pcDiferimento: c.pcDiferimento,
    vlPmpf: c.vlPmpf,
    pcMva: c.pcMva,
    pcRecBaseIcmsSt: c.pcRecBaseIcmsSt,
    pcDebIcms: c.pcDebIcms,
    pcComissao: null,
    pcExtra: null,
    pcFrete: null,
  };
}

/**
 * Junta catálogo + cálculo. Duas consultas separadas na API (uma lista os produtos, outra calcula
 * custo/imposto **por produto e por parâmetros**), uma única linha na tabela.
 *
 * Produto sem cálculo entra assim mesmo, com os campos nulos: sumir com a linha esconderia do
 * operador que o item existe e que faltou o custo dele — "—" na coluna é mais honesto.
 */
export function aplicarCalculo(
  produtos: readonly ProdutoCatalogo[],
  calculos: ReadonlyMap<number, CalculoProduto>,
): ProdutoCatalogo[] {
  return produtos.map((p) => {
    const c = calculos.get(p.cdProduto);
    if (!c) return p;
    return {
      ...p,
      vlCusto: c.vlCusto,
      pcIcms: c.pcIcms,
      pcPisCofins: c.pcPisCofins,
      pcRedIcms: c.pcRedIcms,
      prcVendaAtual: c.prcVendaAtual,
      prcSugerido: c.prcSugerido,
      mcSugerida: c.mcSugerida,
      mkSugerido: c.mkSugerido,
      pcIcmsNominal: c.pcIcmsNominal,
      pcDiferimento: c.pcDiferimento,
      vlPmpf: c.vlPmpf,
      pcMva: c.pcMva,
      pcRecBaseIcmsSt: c.pcRecBaseIcmsSt,
      pcDebIcms: c.pcDebIcms,
      /* ICMS R$, ST e Pç. c/ ST do preço sugerido; passam a acompanhar as edições na tabela.
         ⚠️ O ST é **derivado aqui também**, e não copiado do `vl_st` da consulta: derivar só na
         edição deixava a linha nascer com o número da consulta e passar a mostrar o recalculado no
         primeiro toque — e qualquer divergência entre as duas contas ficava escondida até lá. Com
         uma fonte só, divergência aparece na hora e quebra os testes de régua. */
      vlIcms: arredondar(vlIcmsDePreco(c.prcSugerido, c.pcIcms)),
      vlSt: arredondar(stDoPreco(c.prcSugerido, premissasDoCalculo(c))),
      vlComSt: arredondar(
        vlComStDePreco(c.prcSugerido, stDoPreco(c.prcSugerido, premissasDoCalculo(c))),
      ),
    };
  });
}

/* ─── Curva ABC de venda ───────────────────────────────────────────────────────────────────── */

/** O que a consulta de curva (1030) entrega por produto, já normalizado. */
export interface CurvaProduto {
  cdProduto: number;
  curva: string;
  pcAcumulado: number | null;
  qtVendida: number | null;
}

/**
 * Casa a curva ABC com os produtos **da seleção**, por código.
 *
 * A consulta 1030 não tem parâmetro: devolve a base inteira. O alinhamento é feito aqui, com um
 * `Map` — só os produtos que o operador selecionou recebem valor, e produto que a curva não
 * conhece (sem venda na janela) fica `null`, que a tabela mostra como "—". **Não** inventamos "C"
 * para quem não vendeu: "sem venda" e "cauda da curva" são coisas diferentes.
 *
 * Mesma forma de `aplicarCalculo` — as duas consultas complementares do catálogo se aplicam do
 * mesmo jeito, e por isso as duas são funções puras testáveis.
 */
export function aplicarCurva(
  produtos: readonly ProdutoCatalogo[],
  curvas: ReadonlyMap<number, CurvaProduto>,
): ProdutoCatalogo[] {
  return produtos.map((p) => {
    const c = curvas.get(p.cdProduto);
    if (!c) return p;
    return { ...p, curva: c.curva, pcCurva: c.pcAcumulado, qtVendida: c.qtVendida };
  });
}

/* ─── Quais parâmetros cada aplicação usa ──────────────────────────────────────────────────── */

/** Os valores da etapa de parâmetros — mesma forma no formulário, na API e no banco. */
export interface ParametrosValores {
  pcComissao: number | null;
  /**
   * "Outras despesas" — o parâmetro `extra` da consulta de cálculo. Desconta do preço junto com
   * comissão e frete. (Rótulo escolhido por nós; renomear é mexer só no `EtapaParametros`.)
   */
  pcExtra: number | null;
  pcFrete: number | null;
  /**
   * **Taxa extra sobre o ST** (`txst_extra`) — só no **RS**, onde existe substituição tributária.
   * Incide sobre o ST, não sobre o preço; chega sugerido em `PC_TXST_EXTRA_PADRAO`.
   */
  pcTxStExtra: number | null;
  investimento: ValorOuPercentual | null;
}

export type ParametroCampo = keyof ParametrosValores;

/**
 * Parâmetros de cada aplicação. **Investimento é negociação com o cliente**: entra só na
 * **cotação** — na precificação o preço é formado sem esse abatimento (decisão do negócio,
 * set/2026).
 *
 * Fonte ÚNICA da regra: a UI esconde o campo a partir daqui e o servidor descarta o valor que não
 * se aplica (`limparParametrosNaoAplicaveis`, chamado em `salvarParametros`). Assim nem uma aba
 * antiga aberta nem uma chamada direta à API conseguem gravar investimento numa precificação.
 * Mudar o que cada aplicação usa = editar este mapa.
 */
export const PARAMETROS_POR_TIPO: Record<TipoAplicacao, readonly ParametroCampo[]> = {
  precificacao: ["pcComissao", "pcExtra", "pcFrete", "pcTxStExtra"],
  cotacao: ["pcComissao", "pcExtra", "pcFrete", "pcTxStExtra", "investimento"],
};

/**
 * Parâmetros que só existem em certas **regiões** — o recorte que faltava, irmão do `soEm` das
 * colunas: **ausente daqui = vale em toda região**, e só a exceção se declara.
 *
 * Hoje um: a taxa extra sobre o ST, que pressupõe substituição tributária e por isso só faz sentido
 * onde há ST (`UFS_COM_ST`). Em SC ela não deve aparecer esmaecida nem zerada — deve **não estar
 * lá**, senão é campo convidando a ser preenchido sem efeito nenhum na conta.
 */
export const PARAMETROS_SO_EM_UF: Partial<Record<ParametroCampo, readonly Uf[]>> = {
  pcTxStExtra: UFS_COM_ST,
};

/**
 * O parâmetro é perguntado neste contexto?
 *
 * ⚠️ Vale a mesma regra de sempre: **nada some por falta de informação**. Aplicação ainda não
 * escolhida não esconde campo de aplicação; contexto ausente não esconde nada. O que some, some por
 * decisão — um campo que pisca enquanto o registro carrega é pior que um campo a mais.
 */
export function parametroAplicavel(
  ctx: ContextoEtapas | null | undefined,
  campo: ParametroCampo,
): boolean {
  if (ctx?.tipo != null && !PARAMETROS_POR_TIPO[ctx.tipo].includes(campo)) return false;
  const ufs = PARAMETROS_SO_EM_UF[campo];
  if (ufs && ctx?.uf != null && !ufs.includes(ctx.uf)) return false;
  return true;
}

/**
 * Zera os parâmetros que não se aplicam ao contexto do registro. Última porta antes do banco: a UI
 * já esconde o campo, isto garante que o dado não entra por outro caminho.
 */
export function limparParametrosNaoAplicaveis<T extends ParametrosValores>(
  ctx: ContextoEtapas | null | undefined,
  p: T,
): T {
  return {
    ...p,
    pcComissao: parametroAplicavel(ctx, "pcComissao") ? p.pcComissao : null,
    pcExtra: parametroAplicavel(ctx, "pcExtra") ? p.pcExtra : null,
    pcFrete: parametroAplicavel(ctx, "pcFrete") ? p.pcFrete : null,
    pcTxStExtra: parametroAplicavel(ctx, "pcTxStExtra") ? p.pcTxStExtra : null,
    investimento: parametroAplicavel(ctx, "investimento") ? p.investimento : null,
  };
}

/** Etapa 6 — itens. Substitui o conjunto inteiro (o operador edita a tabela na tela). */
export const itemSchema = z.object({
  /*
   * ⚠️ **Campo que vem da CONSULTA leva `.default(null)`.** Sem isso a chave é obrigatória no
   * payload, e um item montado por uma versão anterior da tela — que ainda não conhecia o campo —
   * é **recusado inteiro** com um erro de zod cru. Aconteceu ao acrescentar NCM e CEST: a aba
   * aberta tinha itens sem as duas chaves, e Exportar/Finalizar passaram a falhar.
   *
   * Em dev isso custa um recarregar. Em produção custa o trabalho de quem estava com o painel
   * aberto no momento do deploy — e o campo novo é sempre descritivo, então "não informado" é uma
   * resposta legítima. Mesma decisão do `equipmentFichaSchema` do Mapa de Inventário, e pelo mesmo
   * motivo: payload montado antes da versão atual tem de continuar entrando.
   *
   * 📌 O que o operador DIGITA (preço, MC%, markup, verba e os parâmetros do item) segue
   * obrigatório: ali a ausência da chave é sinal de payload quebrado, não de campo novo.
   */
  cdProduto: codigoSchema,
  /** `tipo` da consulta de catálogo — guardado por extenso para a planilha; a tela deriva o
      símbolo dele com `ehMedicamento`. */
  tipoProduto: z.string().trim().max(40).nullable().default(null),
  /** `cod_barra` (EAN) e `fornecedor` — identificação do produto, para conferência e para a
      planilha casar com outras bases. Não entram em cálculo nenhum. */
  codigoBarra: z.string().trim().max(20).nullable().default(null),
  fornecedor: z.string().trim().max(150).nullable().default(null),
  /** `Cod_ClaTri` — classificação tributária; vazia é o que o alerta fiscal denuncia. */
  codClaTri: z.string().trim().max(10).nullable().default(null),
  /** Códigos fiscais do cadastro (NCM 8 dígitos, CEST 7) — identificação, vão à planilha. */
  ncm: z.string().trim().max(15).nullable().default(null),
  cest: z.string().trim().max(15).nullable().default(null),
  /** `prc_venda` — preço de hoje no ERP. Guardado por ser a BASE do desconto: sem ele, reabrir um
      rascunho e mexer no preço não teria como refazer a conta. */
  prcVendaAtual: z.number().nullable().default(null),
  /** Derivado do preço (ver `descontoDePreco`) — negativo quando o preço novo sobe. */
  pcDesconto: z.number().nullable(),
  vlVenda: z.number().nonnegative().nullable(),
  mcProduto: z.number().nullable(),
  mkProduto: z.number().nullable(),
  vlVerba: z.number().nonnegative().nullable(),
  pcVerba: z.number().nullable(),
  /** Curva ABC ("A"/"B"/"C"); `null` = produto sem venda na janela da consulta. */
  curva: z.string().trim().max(3).nullable().default(null),
  /* Parâmetros POR ITEM: `null` = herda o do registro (ver `premissasDoItem`). */
  pcComissao: z.number().min(0).max(100).nullable(),
  pcExtra: z.number().min(0).max(100).nullable(),
  pcFrete: z.number().min(0).max(100).nullable(),
  /** Taxa extra sobre o ST (só onde há ST) — mesmo contrato dos três acima. */
  pcTxStExtra: z.number().min(0).max(100).nullable(),
  /* Insumos do ST e a alíquota nominal (só onde há ST): vêm da consulta, guardados porque o ST é refeito a
     cada edição de preço — sem eles, o rascunho reaberto não teria como recalcular. */
  pcIcmsNominal: z.number().nullable().default(null),
  pcDiferimento: z.number().nullable().default(null),
  vlPmpf: z.number().nullable().default(null),
  pcMva: z.number().nullable().default(null),
  pcRecBaseIcmsSt: z.number().nullable().default(null),
  pcDebIcms: z.number().nullable().default(null),
  /** Redução da base do ICMS (%) — descritiva (já embutida em `pcIcms`), para memória e export. */
  pcRedIcms: z.number().min(0).max(100).nullable().default(null),
  qtEstoque: z.number().nullable().default(null),
  /** Custo EFETIVO — o da consulta, ou o informado pelo operador (ver `custoInformado`). */
  vlCusto: z.number().nullable().default(null),
  /** Custo que a consulta devolveu; `null` em rascunho anterior a out/2026. */
  vlCustoConsulta: z.number().nullable().default(null),
  pcIcms: z.number().nullable().default(null),
  pcPisCofins: z.number().nullable().default(null),
  vlIcms: z.number().nullable(),
  vlSt: z.number().nullable(),
  vlComSt: z.number().nullable(),
});

/**
 * Teto de itens por registro. Era **500** e subiu em set/2026, quando a importação por planilha
 * entrou: os arquivos reais têm ~4 mil linhas, e o limite antigo deixava a tabela montar e só
 * quebrava no **Finalizar** — o pior momento possível para descobrir.
 *
 * Continua finito de propósito: o payload é montado pelo cliente, e sem teto uma chamada direta à
 * API pediria memória sem limite. ⚠️ Subir daqui exige conferir `LINHAS_POR_INSERT` em
 * `server/db/precificador.ts` — acima de ~2.730 linhas um `INSERT` único estoura o limite de
 * placeholders do MySQL.
 */
export const MAX_ITENS_POR_REGISTRO = 10_000;

export const salvarItensSchema = idSchema.extend({
  itens: z.array(itemSchema).max(MAX_ITENS_POR_REGISTRO),
}).refine(
  (v) => new Set(v.itens.map((i) => i.cdProduto)).size === v.itens.length,
  { message: "O mesmo produto não pode entrar duas vezes no mesmo registro", path: ["itens"] },
);

export type ItemPrecificacao = z.infer<typeof itemSchema>;

/** Campos que a aplicação EM MASSA altera (os 4 combinados com o negócio). */
export type CampoEmMassa = "mcProduto" | "mkProduto" | "vlVerba" | "pcVerba";

/**
 * Aplica um valor a **todos** os itens, num campo de aplicação em massa — regra pura (usada pela UI
 * e testada). Sobrescreve o que estava na coluna, inclusive ajustes feitos linha a linha; o operador
 * refina depois, produto a produto.
 */
export function aplicarEmMassa(
  itens: ItemPrecificacao[],
  campo: CampoEmMassa,
  valor: number | null,
): ItemPrecificacao[] {
  return itens.map((i) => ({ ...i, [campo]: valor }));
}

/* ─── Curva na aplicação em massa ──────────────────────────────────────────────────────────── */

/**
 * As curvas que a consulta 1030 classifica. Produto **sem venda** na janela fica de fora (curva
 * `null`) — ver `aplicarCurva`. Por isso a aplicação em massa por curva **não alcança todos**: os
 * sem curva só são atingidos pelo campo geral, e a UI diz isso.
 */
export const CURVAS_ABC = ["A", "B", "C"] as const;
export type CurvaAbc = (typeof CURVAS_ABC)[number];

/** A curva do item, normalizada (maiúscula, sem espaço); `null` quando não há ou é desconhecida. */
export function curvaDoItem(item: { curva: string | null }): CurvaAbc | null {
  const c = item.curva?.trim().toUpperCase();
  return c && (CURVAS_ABC as readonly string[]).includes(c) ? (c as CurvaAbc) : null;
}

/**
 * Quantos itens há em cada curva (+ quantos sem curva).
 *
 * A UI usa para **rotular e desabilitar** o campo daquela curva: preencher um campo que não atinge
 * nenhum item e ver a tabela intacta pareceria bug.
 */
export function contarPorCurva(
  itens: readonly { curva: string | null }[],
): Record<CurvaAbc, number> & { semCurva: number } {
  const conta = { A: 0, B: 0, C: 0, semCurva: 0 };
  for (const i of itens) {
    const c = curvaDoItem(i);
    if (c) conta[c] += 1;
    else conta.semCurva += 1;
  }
  return conta;
}

/* ══════════════════════════════════════════════════════════════════════════════════════════════
   Regras puras de progresso do wizard
   ══════════════════════════════════════════════════════════════════════════════════════════════ */

/** Estado do cabeçalho + progresso (o que o servidor devolve para retomar o wizard). */
export interface PrecificacaoResumo {
  idPrecificacao: number;
  ufOrigem: Uf;
  tipo: TipoAplicacao | null;
  status: PrecificacaoStatus;
  /** Etapa em que o operador está — fonte de verdade do avanço (há etapas opcionais). */
  etapa: EtapaId | null;
  cdSolicitante: number | null;
  cdCliente: number | null;
  rgTributaria: number | null;
  temContas: boolean;
  temParametros: boolean;
}

/**
 * Etapa em que o wizard deve abrir ao retomar um rascunho.
 *
 * Usa a coluna `etapa` quando existe (única forma correta com etapas opcionais) e, para registros
 * antigos que não a tenham, cai numa derivação pelo conteúdo salvo.
 */
export function etapaAtual(r: PrecificacaoResumo, ctx?: ContextoEtapas | null): EtapaId {
  if (r.etapa) return r.etapa;
  if (r.tipo == null) return "tipo";
  if (r.cdSolicitante == null) return "solicitante";
  /* Registro SEM destino é o esperado quando a etapa é dispensada — cobrá-la deixaria o rascunho
     preso numa pergunta que o fluxo nem faz. */
  const contexto = ctx ?? { tipo: r.tipo, uf: r.ufOrigem };
  if (r.cdCliente == null && r.rgTributaria == null && etapaAplicavel("alvo", contexto)) return "alvo";
  /* Mesma razão do destino: registro sem contas é o esperado quando a etapa é dispensada. */
  if (!r.temContas && etapaAplicavel("contas", contexto)) return "contas";
  if (!r.temParametros) return "parametros";
  return "itens";
}

/** Qual alvo o cabeçalho já tem (para exibir no resumo e no botão de voltar). */
export function alvoDe(r: PrecificacaoResumo): { alvo: AlvoTipo; codigo: number } | null {
  if (r.rgTributaria != null) return { alvo: "regra", codigo: r.rgTributaria };
  if (r.cdCliente != null) return { alvo: "cliente", codigo: r.cdCliente };
  return null;
}

/** Rótulo do destino para listas e modais ("Regra tributária 3" / "Cliente 1004" / "—"). */
export function destinoRotulo(r: { rgTributaria: number | null; cdCliente: number | null }): string {
  if (r.rgTributaria != null) return `${ALVO_ROTULO.regra} ${r.rgTributaria}`;
  if (r.cdCliente != null) return `${ALVO_ROTULO.cliente} ${r.cdCliente}`;
  return "—";
}
