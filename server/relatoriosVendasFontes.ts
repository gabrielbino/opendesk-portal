/**
 * **Relatórios → Vendas por Fabricante** — fontes de dados.
 *
 * Único ponto que sabe de onde o dado vem e o único que enxerga as linhas cruas da consulta. Acima
 * daqui (router, tela) só trafega agregado.
 *
 * ─── Por que o bloco é a unidade ──────────────────────────────────────────────────────────────
 * A `vw_venda` quebra por volume (ver a medição em `shared/relatoriosVendas.ts`), então o período é
 * percorrido em **blocos de um mês**, cada um buscado em fatias de poucos dias e agregado na hora.
 * O bloco é também a unidade de **cache**: pedir "01/01 a 20/09" depois de "01/01 a 18/09" só vai à
 * API pelo mês corrente, e trocar a aba de região aproveita o que já foi buscado.
 */

import {
  agregarLinhas,
  agregadoVazio,
  blocosDoPeriodo,
  estabelecimentosDa,
  fundirAgregados,
  montarRelatorio,
  type AgregadoVendas,
  type Fatia,
  type RegiaoRelatorio,
  type RelatorioVendas,
  type VendaLinha,
} from "@shared/relatoriosVendas";
import {
  fetchFabricantes,
  fetchVendasFabricante,
  type FabricanteRow,
  type FatiaFalha,
} from "./erpQueries";
import { erpApiConfigurada } from "./erpApi";
import { TRPCError } from "@trpc/server";

const TTL_FABRICANTES_MS = 15 * 60 * 1000;
const TTL_BLOCO_MS = 15 * 60 * 1000;

/**
 * Teto de blocos em memória. Cada bloco carrega as dimensões do mês (o `porCliente` de um mês cheio
 * chega a milhares de entradas), então guardar sem limite trocaria o custo da API pelo da RAM do
 * processo. 48 cobre um ano nas duas regiões — o pior relatório — e o mais antigo sai quando lota.
 */
const MAX_BLOCOS_CACHE = 48;

/* ────────────────────────────── Fabricantes ────────────────────────────── */

let cacheFabricantes: { at: number; dados: FabricanteRow[] } | null = null;

function exigirApi(): void {
  if (!erpApiConfigurada()) {
    throw new TRPCError({
      code: "PRECONDITION_FAILED",
      message: "A API do ERP não está configurada neste ambiente.",
    });
  }
}

/** Lista de fabricantes (consulta 1034). 138 linhas medidas — vai inteira ao cliente. */
export async function listarFabricantes(forcar = false): Promise<FabricanteRow[]> {
  exigirApi();
  const agora = Date.now();
  if (!forcar && cacheFabricantes && agora - cacheFabricantes.at < TTL_FABRICANTES_MS) {
    return cacheFabricantes.dados;
  }
  const dados = await fetchFabricantes();
  cacheFabricantes = { at: agora, dados };
  return dados;
}

/* ────────────────────────────── Blocos agregados ────────────────────────────── */

interface BlocoCacheado {
  at: number;
  agregado: AgregadoVendas;
  falhas: FatiaFalha[];
}

const cacheBlocos = new Map<string, BlocoCacheado>();

/**
 * Chave do bloco. Os fabricantes entram **ordenados**: escolher "10,23" e "23,10" é o mesmo
 * relatório, e sem a ordenação seriam duas entradas de cache e duas idas à API.
 */
function chaveBloco(uf: "SC" | "RS", fabricantes: number[], bloco: Fatia): string {
  return `${uf}|${[...fabricantes].sort((a, b) => a - b).join(",")}|${bloco.de}|${bloco.ate}`;
}

function guardarBloco(chave: string, valor: BlocoCacheado): void {
  cacheBlocos.set(chave, valor);
  while (cacheBlocos.size > MAX_BLOCOS_CACHE) {
    const maisAntigo = cacheBlocos.keys().next().value;
    if (maisAntigo === undefined) break;
    cacheBlocos.delete(maisAntigo);
  }
}

/**
 * Busca e agrega UM bloco de uma região, com cache.
 *
 * As linhas cruas existem só dentro do `aoReceber`: cada fatia é agregada e fundida no acumulador,
 * e o array daquela fatia fica elegível para coleta logo em seguida. Em nenhum momento o processo
 * segura o período inteiro.
 */
async function agregarBloco(
  uf: "SC" | "RS",
  fabricantes: number[],
  bloco: Fatia,
  forcar: boolean,
): Promise<BlocoCacheado> {
  const chave = chaveBloco(uf, fabricantes, bloco);
  const agora = Date.now();
  const hit = cacheBlocos.get(chave);
  if (!forcar && hit && agora - hit.at < TTL_BLOCO_MS) return hit;

  let acumulado = agregadoVazio();
  const { falhas } = await fetchVendasFabricante(
    { uf, fabricantes, de: bloco.de, ate: bloco.ate },
    (linhas: VendaLinha[]) => {
      acumulado = fundirAgregados(acumulado, agregarLinhas(linhas));
    },
  );

  const valor: BlocoCacheado = { at: agora, agregado: acumulado, falhas };
  guardarBloco(chave, valor);
  return valor;
}

export interface ParametrosRelatorio {
  regiao: RegiaoRelatorio;
  fabricantes: number[];
  de: number;
  ate: number;
}

/**
 * Prepara UM bloco (o passo que o cliente percorre para ter progresso real).
 *
 * Devolve só o que a barra de progresso precisa. O agregado fica no cache do servidor — mandá-lo ao
 * navegador significaria trafegar as listas de id de todos os meses para o cliente refazer a fusão,
 * e é justamente isso que este desenho evita.
 */
export async function prepararBloco(
  params: ParametrosRelatorio & { indice: number; forcar?: boolean },
): Promise<{ linhas: number; falhas: FatiaFalha[] }> {
  exigirApi();
  const blocos = blocosDoPeriodo(params.de, params.ate);
  const bloco = blocos[params.indice];
  if (!bloco) {
    throw new TRPCError({ code: "BAD_REQUEST", message: "Bloco fora do período." });
  }

  let linhas = 0;
  const falhas: FatiaFalha[] = [];
  for (const uf of estabelecimentosDa(params.regiao)) {
    const r = await agregarBloco(uf, params.fabricantes, bloco, params.forcar ?? false);
    linhas += r.agregado.linhas;
    falhas.push(...r.falhas);
  }
  return { linhas, falhas };
}

/**
 * Monta o relatório do período inteiro, fundindo os blocos (e as regiões, no Unificado).
 *
 * Blocos que o cliente já preparou vêm do cache; os que faltarem são buscados aqui — então o
 * endpoint funciona sozinho, e a preparação por bloco é otimização de experiência, não requisito.
 * Se o cache tiver expirado no meio do caminho, o pior que acontece é buscar de novo.
 */
export async function montarRelatorioVendas(
  params: ParametrosRelatorio & { forcar?: boolean },
): Promise<{ relatorio: RelatorioVendas; falhas: FatiaFalha[]; blocos: number }> {
  exigirApi();
  const blocos = blocosDoPeriodo(params.de, params.ate);
  const falhas: FatiaFalha[] = [];
  let total = agregadoVazio();

  for (const bloco of blocos) {
    for (const uf of estabelecimentosDa(params.regiao)) {
      const r = await agregarBloco(uf, params.fabricantes, bloco, params.forcar ?? false);
      total = fundirAgregados(total, r.agregado);
      falhas.push(...r.falhas);
    }
  }

  return { relatorio: montarRelatorio(total), falhas, blocos: blocos.length };
}

/* ────────────────────────────── Detalhe (export) ────────────────────────────── */

/**
 * Colhe as linhas cruas do período para a planilha detalhada.
 *
 * ⚠️ É o **único** caminho que acumula linhas em memória, e por isso tem teto rígido: ao passar de
 * `limite` ele para de guardar e devolve `excedeu`, para o servidor não morrer montando um arquivo
 * que o Excel também não abriria. A tela já sabe o volume (`kpis.linhas`) antes de clicar, então o
 * operador não descobre o limite depois de esperar.
 */
export async function colherLinhasDetalhe(
  params: ParametrosRelatorio & { limite: number },
): Promise<{ linhas: VendaLinha[]; total: number; excedeu: boolean; falhas: FatiaFalha[] }> {
  exigirApi();
  const linhas: VendaLinha[] = [];
  const falhas: FatiaFalha[] = [];
  let total = 0;
  let excedeu = false;

  for (const uf of estabelecimentosDa(params.regiao)) {
    const r = await fetchVendasFabricante(
      { uf, fabricantes: params.fabricantes, de: params.de, ate: params.ate },
      (lote) => {
        total += lote.length;
        if (excedeu) return;
        if (linhas.length + lote.length > params.limite) {
          excedeu = true;
          linhas.length = 0; // arquivo parcial não serve; melhor recusar com o número na mão
          return;
        }
        linhas.push(...lote);
      },
    );
    falhas.push(...r.falhas);
  }

  return { linhas, total, excedeu, falhas };
}
