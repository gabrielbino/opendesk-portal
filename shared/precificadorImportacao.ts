/**
 * Precificador → **importação de preços por planilha** (regras puras).
 *
 * O operador sobe um `.xlsx` de **exatamente** duas colunas — **EAN** e **Preço Venda Liquido** — e o
 * painel monta a tabela com os produtos que a base reconhece, já com o preço da planilha no lugar do
 * sugerido. Coluna faltando ou coluna a mais **recusa o arquivo**: o formato aceito é o que a tela
 * escreve, nem mais nem menos (ver `CABECALHOS`).
 *
 * Esta camada não sabe de Excel nem de banco: recebe a matriz de células (o cliente converte o
 * arquivo) e o catálogo (o servidor carrega), e decide **o que casa, o que não casa e por quê**.
 * Testes em `server/precificadorImportacao.test.ts`.
 *
 * ─── Medido no catálogo de SC (set/2026), e é o que justifica as decisões abaixo ────────────────
 *  • **4.649 de 4.649 produtos têm EAN** — o casamento por EAN alcança o catálogo inteiro;
 *  • **13 dígitos** em 4.647 e 12 em 2, nenhum com letra — e **29 começam com zero**, que é o caso
 *    do UPC-A de 12 dígitos preenchido para 13. Daí a normalização derrubar zeros à esquerda;
 *  • **nenhum EAN casa com mais de um produto**. Ainda assim `casarPorEan` trata o caso (traz todos),
 *    porque "não acontece hoje" não é o mesmo que "não pode acontecer" num cadastro de ERP.
 */

import { z } from "zod";

import { parseNumeroBr } from "./numeroBr";
import { normalizarCabecalho, normalizarEan } from "./planilha";
import { MAX_ITENS_POR_REGISTRO } from "./precificador";

/* `normalizarEan` e `normalizarCabecalho` moram em `shared/planilha.ts` desde out/2026 (2º
   consumidor: a importação de custos do Mapa de Compras). */

/* ══════════════════════════════════════════════════════════════════════════════════════════════
   Leitura da planilha
   ══════════════════════════════════════════════════════════════════════════════════════════════ */

/** Uma linha útil da planilha, já interpretada. */
export interface LinhaPlanilha {
  /** Número da linha **no arquivo**, como o Excel numera — é assim que o operador acha o erro. */
  linha: number;
  /** O EAN exatamente como estava na célula: é o que a planilha de críticas devolve para conferir. */
  eanOriginal: string;
  /** O EAN comparável (ver `normalizarEan`). Nunca vazio numa linha que chega até aqui. */
  ean: string;
  /** Preço da coluna, em número; `null` quando a célula está vazia ou não é número. */
  preco: number | null;
  /** O preço como estava escrito — vai para a crítica quando não dá para interpretar. */
  precoOriginal: string;
}

/**
 * Os **dois** nomes de cabeçalho aceitos, na forma normalizada (minúsculo, sem acento).
 *
 * ⚠️ **Exatamente estes, e só estes** (decisão de set/2026). Havia uma lista de sinônimos por coluna
 * ("codigo de barras", "gtin", "preco venda"…), retirada a pedido: o contrato escrito na tela é
 * "Duas colunas: EAN e Preço Venda Liquido", e aceitar calado o que a tela não promete faz o
 * operador acreditar num contrato que ele nunca leu. Quem quiser mudar o formato muda AQUI e no
 * texto da tela, juntos.
 *
 * As colunas seguem sendo achadas pelo NOME, não pela posição — casar por posição faria uma planilha
 * com as colunas trocadas importar preço como código de barras, calada.
 *
 * ⚠️ A comparação **continua ignorando acento, caixa e espaço repetido**, e isso não é tolerância a
 * "outro formato": é o mesmo nome escrito por um humano. Quem digita "Líquido" com acento acerta do
 * mesmo jeito — o que muda é só a grafia que o portal ESCREVE, que é a de `COLUNAS_PLANILHA`.
 */
const CABECALHOS = {
  ean: "ean",
  preco: "preco venda liquido",
} as const;

/**
 * Os dois nomes **na grafia oficial** — fonte única do modelo para download, do texto da tela e das
 * mensagens de erro.
 *
 * ⚠️ É **"Liquido" sem acento** (confirmado pelo negócio, set/2026). Antes cada ponta escrevia de
 * um jeito: o modelo gerava "Liquido", a tela prometia "Líquido" e a mensagem de erro copiava a
 * tela. Ninguém percebia porque a comparação ignora acento — mas o operador que lia a tela e
 * digitava o cabeçalho à mão produzia um arquivo diferente do que o portal entrega, e a diferença só
 * apareceria no dia em que a regra endurecesse. Agora os três leem daqui.
 */
export const COLUNAS_PLANILHA = { ean: "EAN", preco: "Preço Venda Liquido" } as const;

/**
 * Em qual coluna está cada campo, ou `null` se esta linha não é o cabeçalho.
 *
 * `extras` traz os cabeçalhos que sobraram — preenchidos e que não são nenhum dos dois. Quem decide
 * o que fazer com eles é `lerPlanilhaEans`; aqui só se relata o que o arquivo tem, para a mensagem
 * de erro poder NOMEAR a coluna intrusa em vez de dizer "formato inválido".
 */
export function acharColunas(
  linha: readonly unknown[],
): { ean: number; preco: number; extras: string[] } | null {
  let ean = -1;
  let preco = -1;
  const extras: string[] = [];
  for (let i = 0; i < linha.length; i++) {
    const t = normalizarCabecalho(linha[i]);
    if (t === "") continue; // célula vazia não é coluna: planilha sobra à direita o tempo todo
    if (ean < 0 && t === CABECALHOS.ean) ean = i;
    else if (preco < 0 && t === CABECALHOS.preco) preco = i;
    else extras.push(String(linha[i] ?? "").trim());
  }
  return ean >= 0 && preco >= 0 ? { ean, preco, extras } : null;
}

/** O que a leitura da planilha produz. */
export interface LeituraPlanilha {
  linhas: LinhaPlanilha[];
  /** Linhas que tinham conteúdo mas nenhum dígito na coluna do EAN (a crítica precisa contá-las). */
  semEan: number;
  /** Mensagem quando o arquivo não serve — nesse caso `linhas` vem vazio. */
  erro?: string;
}

/**
 * Lê a matriz de células (linhas × colunas) que o cliente extraiu do `.xlsx`.
 *
 * **O cabeçalho é obrigatório.** Sem ele o arquivo é recusado em vez de a leitura supor que a
 * primeira coluna é o EAN: uma planilha com as colunas trocadas importaria preço como código de
 * barras e produziria uma precificação inteira errada, sem nada na tela denunciando.
 *
 * O cabeçalho é procurado nas primeiras linhas (não só na primeira) porque planilha de operação
 * costuma ter título ou linha em branco antes da grade.
 */
export function lerPlanilhaEans(matriz: readonly (readonly unknown[])[]): LeituraPlanilha {
  const LINHAS_PARA_ACHAR_CABECALHO = 10;

  let cabecalho = -1;
  let colunas: { ean: number; preco: number; extras: string[] } | null = null;
  for (let i = 0; i < Math.min(matriz.length, LINHAS_PARA_ACHAR_CABECALHO); i++) {
    const achado = acharColunas(matriz[i] ?? []);
    if (achado) {
      cabecalho = i;
      colunas = achado;
      break;
    }
  }

  if (!colunas) {
    return {
      linhas: [],
      semEan: 0,
      erro: `A planilha precisa ter exatamente duas colunas: "${COLUNAS_PLANILHA.ean}" e "${COLUNAS_PLANILHA.preco}".`,
    };
  }

  /*
    **Nada mais** que as duas (set/2026, a pedido): coluna a mais recusa o arquivo em vez de ser
    ignorada em silêncio. O motivo não é a coluna extra em si — ela nunca atrapalhou, porque o
    casamento é por nome —, é o contrato: a tela promete duas colunas, e software que aceita mais do
    que promete ensina o operador a confiar num formato que ninguém escreveu. A mensagem NOMEIA as
    intrusas, senão "formato inválido" vira tentativa e erro em cima de um arquivo de 4 mil linhas.
  */
  if (colunas.extras.length > 0) {
    const nomes = colunas.extras.map((e) => `"${e}"`).join(", ");
    return {
      linhas: [],
      semEan: 0,
      erro: `A planilha tem coluna a mais (${nomes}). Use só "${COLUNAS_PLANILHA.ean}" e "${COLUNAS_PLANILHA.preco}".`,
    };
  }

  const linhas: LinhaPlanilha[] = [];
  let semEan = 0;
  const vistos = new Set<string>();

  for (let i = cabecalho + 1; i < matriz.length; i++) {
    const celulas = matriz[i] ?? [];
    const bruto = celulas[colunas.ean];
    const eanOriginal = String(bruto ?? "").trim();
    const precoOriginal = String(celulas[colunas.preco] ?? "").trim();
    // Linha inteiramente vazia não é erro nem dado: planilha costuma ter sobra no fim.
    if (eanOriginal === "" && precoOriginal === "") continue;

    const ean = normalizarEan(bruto);
    if (ean === "") {
      semEan++;
      continue;
    }
    /* EAN repetido: **a primeira ocorrência manda**. Escolher a última faria o resultado depender da
       ordem das linhas de um jeito que o operador não vê; a primeira é a que ele encontra ao
       procurar o produto na planilha. A repetida é descartada silenciosamente — ela não é uma linha
       perdida, é a mesma linha de novo. */
    if (vistos.has(ean)) continue;
    vistos.add(ean);

    linhas.push({
      linha: i + 1, // 1-based: é o número que o Excel mostra na lateral
      eanOriginal,
      ean,
      preco: parseNumeroBr(precoOriginal),
      precoOriginal,
    });
  }

  return { linhas, semEan };
}

/* ══════════════════════════════════════════════════════════════════════════════════════════════
   Casamento com o catálogo
   ══════════════════════════════════════════════════════════════════════════════════════════════ */

/** O mínimo que o casamento precisa saber de um produto — casa com `ProdutoCatalogo`. */
export interface ProdutoComEan {
  cdProduto: number;
  codigoBarra: string;
}

/** Um produto que entra na precificação, com o preço que a planilha mandou. */
export interface ItemImportado {
  cdProduto: number;
  /** `null` = a planilha não trouxe preço utilizável; a linha entra com o preço sugerido. */
  preco: number | null;
  /** A linha de origem, para a tela poder explicar de onde veio o número. */
  linha: number;
}

export interface ResultadoImportacao {
  /** Produtos a trazer para a tabela, na ordem em que apareceram na planilha. */
  itens: ItemImportado[];
  /** Linhas cujo EAN a base não conhece — viram crítica e a planilha que o operador baixa. */
  naoEncontrados: LinhaPlanilha[];
  /**
   * Linhas com EAN encontrado mas **sem preço utilizável** (célula vazia, texto, zero ou negativo).
   * O produto entra assim mesmo, com o preço sugerido pela consulta (decisão do negócio, set/2026):
   * o operador vê o item e decide, em vez de descobrir a ausência conferindo a planilha na mão.
   */
  semPreco: LinhaPlanilha[];
}

/**
 * Casa as linhas da planilha com o catálogo, **por EAN normalizado**.
 *
 * Um EAN pode, em tese, estar em mais de um produto do cadastro (não acontece hoje em SC — medido)
 * e nesse caso **todos entram**, com o mesmo preço: sumir com um produto que o operador pediu seria
 * pior que trazer um a mais, que ele vê na tabela e apaga.
 *
 * Preço **zero ou negativo** conta como ausente, não como preço: a coluna se chama "Preço Venda
 * Líquido" e não existe venda a zero — é célula não preenchida ou erro de digitação.
 */
export function casarPorEan(
  produtos: readonly ProdutoComEan[],
  linhas: readonly LinhaPlanilha[],
): ResultadoImportacao {
  const porEan = new Map<string, number[]>();
  for (const p of produtos) {
    const ean = normalizarEan(p.codigoBarra);
    if (ean === "") continue;
    porEan.set(ean, [...(porEan.get(ean) ?? []), p.cdProduto]);
  }

  const itens: ItemImportado[] = [];
  const naoEncontrados: LinhaPlanilha[] = [];
  const semPreco: LinhaPlanilha[] = [];

  for (const l of linhas) {
    const codigos = porEan.get(l.ean);
    if (!codigos) {
      naoEncontrados.push(l);
      continue;
    }
    const preco = l.preco != null && l.preco > 0 ? l.preco : null;
    if (preco == null) semPreco.push(l);
    for (const cdProduto of codigos) itens.push({ cdProduto, preco, linha: l.linha });
  }

  return { itens, naoEncontrados, semPreco };
}

/**
 * Teto de linhas por planilha — **o mesmo do registro**, e não por acaso.
 *
 * Toda linha pode virar um item, então um teto maior que `MAX_ITENS_POR_REGISTRO` deixaria a
 * importação montar uma tabela que o **Finalizar** recusaria depois — exatamente o defeito que subir
 * aquele limite veio corrigir. Amarrando os dois, o que entra sempre cabe ao salvar.
 *
 * Folgado para o arquivo real (~4 mil linhas) e finito porque o payload é montado pelo cliente: sem
 * limite, uma chamada direta à API pediria memória sem teto. Acima disso a importação recusa e diz o
 * número — recortar em silêncio faria o operador precificar metade da lista sem saber.
 */
export const MAX_LINHAS_PLANILHA = MAX_ITENS_POR_REGISTRO;

/**
 * Contrato da linha que trafega do navegador ao servidor.
 *
 * Quem lê o arquivo é o **cliente** (`lerPlanilhaEans` é shared e roda nas duas pontas): assim o
 * operador vê "N linhas lidas" — ou o erro de cabeçalho — sem esperar ida à rede, e o que sobe é
 * um payload tipado em vez da matriz crua do Excel. O servidor revalida, porque a fronteira é dele.
 */
export const linhaPlanilhaSchema = z.object({
  linha: z.number().int().nonnegative(),
  eanOriginal: z.string().max(40),
  ean: z.string().regex(/^\d+$/, "EAN deve ter só dígitos").max(20),
  preco: z.number().nullable(),
  precoOriginal: z.string().max(40),
});
