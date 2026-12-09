import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import ColunaCabecalho from "@/components/tabela/ColunaCabecalho";
import EstadoDaGrade from "@/components/tabela/EstadoDaGrade";
import { DataTablePagination } from "@/components/DataTablePagination";
import { DATA_TABLE_EL, DATA_TABLE_HEAD_ROW, DATA_TABLE_SHELL } from "@/components/dataTable";
import { useLarguraColunas } from "@/hooks/useLarguraColunas";
import { cn } from "@/lib/utils";
import { aplicarFiltrosColuna, contarColunasFiltradas, type FiltroColunas, type LarguraColunas } from "@shared/tabelaColunas";
import type { CustosDigitados, LinhaMapa, MesDaVenda, UnidadesDigitadas } from "@shared/mapaCompras";
import {
  CampoCusto,
  CampoUnidades,
  CelulaValidade,
  FILETE_ALTERADA,
  FUNDO_ALTERADA,
  FUNDO_NO_PEDIDO,
  SeloCurva,
  brl,
  dias,
  int,
} from "./CelulasMapa";

type Alinhamento = "left" | "right" | "center";

/** O que as células editáveis precisam da página. */
interface Contexto {
  digitadas: UnidadesDigitadas;
  custos: CustosDigitados;
  onDigitar: (codigo: number, valor: number | null) => void;
  onCusto: (codigo: number, valor: number | null) => void;
}

interface Coluna {
  key: string;
  rotulo: string;
  largura: number;
  align: Alinhamento;
  /** Valor para ordenar. */
  ordem: (l: LinhaMapa) => number | string;
  /** Texto exibido — é o que o funil enxerga. Só nas colunas que filtram. */
  texto?: (l: LinhaMapa) => string;
  celula: (l: LinhaMapa, ctx: Contexto) => ReactNode;
  /** Classe extra da célula. */
  classe?: string;
  /** Célula com campo: padding menor, sem `truncate`. */
  campo?: boolean;
  /** Só aparece quando a grade mistura mais de um fornecedor. */
  soComVariosFornecedores?: boolean;
  /** Coluna de venda mensal: índice em `ProdutoMapa.vendas`, para o rótulo virar o nome do mês. */
  mesIndice?: number;
}

/**
 * As colunas da grade, na ordem da planilha. Coluna nova = uma entrada aqui. A de produto (fixa à
 * esquerda) é desenhada à parte.
 */
const COLUNAS: Coluna[] = [
  { key: "codigo", rotulo: "Cód.", largura: 80, align: "left", ordem: (l) => l.produto.codigo, celula: (l) => l.produto.codigo, classe: "font-mono text-slate-600" },
  {
    key: "fornecedor", rotulo: "Fornecedor", largura: 160, align: "left", soComVariosFornecedores: true,
    ordem: (l) => l.produto.fornecedor, texto: (l) => l.produto.fornecedor,
    celula: (l) => <span className="block truncate" title={l.produto.fornecedor}>{l.produto.fornecedor}</span>,
  },
  {
    key: "fabricante", rotulo: "Fabricante", largura: 140, align: "left", ordem: (l) => l.produto.fabricante,
    texto: (l) => l.produto.fabricante, celula: (l) => <span className="block truncate" title={l.produto.fabricante}>{l.produto.fabricante}</span>,
  },
  { key: "pf", rotulo: "PF", largura: 80, align: "right", ordem: (l) => l.produto.precoFabrica, celula: (l) => brl.format(l.produto.precoFabrica) },
  { key: "pmc", rotulo: "PMC", largura: 80, align: "right", ordem: (l) => l.produto.pmc, celula: (l) => brl.format(l.produto.pmc) },
  /* Rótulo provisório: a grade troca pelo nome do mês (`meses`), que depende da data dos dados. */
  ...([5, 4, 3, 2, 1] as const).map<Coluna>((m) => ({
    key: `m${m}`, rotulo: `−${m}`, mesIndice: 6 - m, largura: 64, align: "right",
    ordem: (l) => l.produto.vendas[6 - m], celula: (l) => int.format(l.produto.vendas[6 - m]), classe: "text-slate-500",
  })),
  { key: "mesAtual", rotulo: "Mês at.", largura: 72, align: "right", ordem: (l) => l.produto.vendaMesAtual, celula: (l) => int.format(l.produto.vendaMesAtual), classe: "text-slate-500" },
  { key: "media", rotulo: "Média", largura: 72, align: "right", ordem: (l) => l.media, celula: (l) => int.format(l.media), classe: "font-semibold" },
  { key: "estoque", rotulo: "Estoque", largura: 80, align: "right", ordem: (l) => l.produto.estoque, celula: (l) => int.format(l.produto.estoque) },
  { key: "pedido", rotulo: "Pedido", largura: 72, align: "right", ordem: (l) => l.pedido, celula: (l) => (l.pedido ? int.format(l.pedido) : "—") },
  { key: "transito", rotulo: "Trânsito", largura: 80, align: "right", ordem: (l) => l.transito, celula: (l) => (l.transito ? int.format(l.transito) : "—") },
  /* Lote de validade mais curta: ordena do que vence primeiro; sem lote vai para o fim. */
  {
    key: "validade", rotulo: "Validade", largura: 92, align: "right", ordem: (l) => l.produto.validadeLote ?? "9999",
    celula: (l) => <CelulaValidade linha={l} />,
  },
  {
    key: "custo", rotulo: "R$ últ. ent.", largura: 104, align: "right", campo: true, ordem: (l) => l.custo,
    celula: (l, ctx) => <CampoCusto linha={l} digitado={ctx.custos[l.produto.codigo]} onCusto={(v) => ctx.onCusto(l.produto.codigo, v)} />,
  },
  {
    key: "curva", rotulo: "Curva", largura: 72, align: "center", ordem: (l) => l.curva ?? "Z", texto: (l) => l.curva ?? "—",
    celula: (l) => <SeloCurva curva={l.curva} />,
  },
  { key: "cobAtual", rotulo: "Cob. at.", largura: 76, align: "right", ordem: (l) => l.coberturaAtual ?? -1, celula: (l) => dias(l.coberturaAtual) },
  { key: "dias", rotulo: "Dias ress.", largura: 80, align: "right", ordem: (l) => l.dias ?? -1, celula: (l) => (l.dias ?? "—") },
  { key: "sugestao", rotulo: "Sugestão", largura: 84, align: "right", ordem: (l) => l.sugestao, celula: (l) => (l.sugestao ? int.format(l.sugestao) : "—"), classe: "text-slate-500" },
  {
    key: "unidades", rotulo: "Un. ped.", largura: 96, align: "right", campo: true, ordem: (l) => l.unidades,
    celula: (l, ctx) => <CampoUnidades linha={l} digitada={ctx.digitadas[l.produto.codigo]} onDigitar={(v) => ctx.onDigitar(l.produto.codigo, v)} />,
  },
  { key: "cx", rotulo: "Cx", largura: 56, align: "right", ordem: (l) => l.produto.qtdCaixa, celula: (l) => int.format(l.produto.qtdCaixa), classe: "text-slate-500" },
  { key: "total", rotulo: "R$ total", largura: 104, align: "right", ordem: (l) => l.total, celula: (l) => (l.total ? brl.format(l.total) : "—"), classe: "font-semibold" },
  { key: "cobPedido", rotulo: "Cob. c/ ped.", largura: 92, align: "right", ordem: (l) => l.coberturaComPedido ?? -1, celula: (l) => dias(l.coberturaComPedido) },
];

const POR_PAGINA = 100;
const TH = "sticky top-0 z-30 bg-slate-900 px-2 py-2";
const thAlign = (a: Alinhamento) => (a === "right" ? "text-right" : a === "center" ? "text-center" : "text-left");

export default function TabelaMapa({
  linhas,
  digitadas,
  custos,
  onDigitar,
  onCusto,
  onAbrirProduto,
  variosFornecedores,
  meses,
}: {
  linhas: LinhaMapa[];
  digitadas: UnidadesDigitadas;
  custos: CustosDigitados;
  onDigitar: (codigo: number, valor: number | null) => void;
  onCusto: (codigo: number, valor: number | null) => void;
  onAbrirProduto: (linha: LinhaMapa) => void;
  /** A grade mistura mais de um fornecedor: mostra a coluna Fornecedor. */
  variosFornecedores: boolean;
  /** Nomes dos meses de `vendas` (ver `mesesDasVendas`); sem eles, os cabeçalhos ficam −5…−1. */
  meses: MesDaVenda[] | null;
}) {
  const colunas = useMemo(
    () =>
      COLUNAS.filter((c) => !c.soComVariosFornecedores || variosFornecedores).map((c) =>
        c.mesIndice != null && meses?.[c.mesIndice] ? { ...c, rotulo: meses[c.mesIndice].rotulo } : c,
      ),
    [variosFornecedores, meses],
  );
  const larguras = useMemo<LarguraColunas>(
    () => ({ produto: 280, ...Object.fromEntries(COLUNAS.map((c) => [c.key, c.largura])) }),
    [],
  );
  const rotulos = useMemo(() => ({ produto: "Produto", ...Object.fromEntries(colunas.map((c) => [c.key, c.rotulo])) }), [colunas]);
  /* Produto é a coluna congelada e a identidade da linha: não se move nem se oculta. */
  const col = useLarguraColunas("mapa-compras", larguras, { fixas: ["produto"], rotulos });
  const exibidas = col.grade.ordenar(colunas);
  const ctx: Contexto = { digitadas, custos, onDigitar, onCusto };

  const [ordem, setOrdem] = useState<{ key: string; dir: "asc" | "desc" }>({ key: "media", dir: "desc" });
  const [filtros, setFiltros] = useState<FiltroColunas>({});
  const [pagina, setPagina] = useState(1);

  const textoDe = useCallback(
    (l: LinhaMapa, key: string) => COLUNAS.find((c) => c.key === key)?.texto?.(l) ?? "",
    [],
  );
  const filtradas = useMemo(() => aplicarFiltrosColuna(linhas, filtros, textoDe), [linhas, filtros, textoDe]);

  const ordenadas = useMemo(() => {
    const valor =
      ordem.key === "produto"
        ? (l: LinhaMapa) => l.produto.descricao
        : COLUNAS.find((c) => c.key === ordem.key)?.ordem ?? ((l: LinhaMapa) => l.media);
    const sinal = ordem.dir === "asc" ? 1 : -1;
    return [...filtradas].sort((a, b) => {
      const va = valor(a), vb = valor(b);
      const cmp = typeof va === "string" ? va.localeCompare(String(vb), "pt-BR") : (va as number) - (vb as number);
      return cmp * sinal || a.produto.codigo - b.produto.codigo;
    });
  }, [filtradas, ordem]);

  /* Trocar de fornecedor/filtro volta à 1ª página; digitar não (as linhas mudam de valor, não de conjunto). */
  const conjunto = linhas.length;
  useEffect(() => setPagina(1), [conjunto, filtros, ordem]);
  const visiveis = ordenadas.slice((pagina - 1) * POR_PAGINA, pagina * POR_PAGINA);

  const ordenar = (key: string) =>
    setOrdem((o) => (o.key === key ? { key, dir: o.dir === "asc" ? "desc" : "asc" } : { key, dir: key === "produto" || key === "validade" ? "asc" : "desc" }));

  const cabecalho = (c: { key: string; rotulo: string; align: Alinhamento; texto?: Coluna["texto"] }) => (
    <ColunaCabecalho
      coluna={c.key}
      rotulo={c.rotulo}
      align={c.align}
      arraste={col.arraste}
      grade={col.grade}
      ordem={{ ativa: ordem.key === c.key, direcao: ordem.dir, onOrdenar: () => ordenar(c.key) }}
      filtro={c.texto ? { linhas, valorDe: (l: LinhaMapa) => textoDe(l, c.key), valorDaColuna: textoDe, filtros, onChange: setFiltros } : undefined}
    />
  );

  return (
    <div className="space-y-2">
      <EstadoDaGrade
        colunasFiltradas={contarColunasFiltradas(filtros)}
        onLimparFiltros={() => setFiltros({})}
        larguraAjustada={col.ajustada}
        onRestaurarLarguras={col.restaurarTudo}
        grade={col.grade}
        filtros={filtros}
        className="px-1"
      />
      <div ref={col.refDaTabela} className={cn(DATA_TABLE_SHELL, "max-h-[70vh]")}>
        <table className={cn(DATA_TABLE_EL, "text-xs")}>
          <thead>
            <tr className={DATA_TABLE_HEAD_ROW}>
              {/* Produto fica fixo à esquerda a partir do sm — no celular a tela inteira é dele. */}
              <th {...col.propsDaColuna("produto")} className={cn(TH, "z-[50] text-left sm:left-0")}>
                {cabecalho({ key: "produto", rotulo: "Produto", align: "left" })}
              </th>
              {exibidas.map((c) => (
                <th key={c.key} {...col.propsDaColuna(c.key)} className={cn(TH, thAlign(c.align))}>
                  {cabecalho(c)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {visiveis.map((l, i) => {
              const alterada = l.editada || l.custoEditado;
              const fundo = alterada ? FUNDO_ALTERADA : l.unidades > 0 ? FUNDO_NO_PEDIDO : i % 2 === 0 ? "#ffffff" : "#f8fafc";
              return (
                <tr key={l.produto.codigo} className="border-b border-slate-100 dark:border-slate-800" style={{ background: fundo }}>
                  <td
                    {...col.propsDaColuna("produto")}
                    className="z-[20] px-2 py-1 sm:sticky sm:left-0"
                    style={{ ...col.estiloDe("produto"), background: fundo, boxShadow: alterada ? FILETE_ALTERADA : undefined }}
                  >
                    <button
                      type="button"
                      onClick={() => onAbrirProduto(l)}
                      className={cn(
                        "block w-full truncate text-left text-teal-700 hover:underline dark:text-teal-400",
                        alterada ? "font-semibold text-teal-900" : "font-medium",
                      )}
                      title={`${l.produto.descricao} — ver entradas${alterada ? " · linha alterada" : ""}`}
                    >
                      {l.produto.descricao}
                    </button>
                  </td>
                  {exibidas.map((c) => (
                    <td
                      key={c.key}
                      {...col.propsDaColuna(c.key)}
                      className={cn(c.campo ? "px-1.5 py-0.5" : "truncate px-2 py-1", "tabular-nums", thAlign(c.align), c.classe)}
                    >
                      {c.celula(l, ctx)}
                    </td>
                  ))}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <DataTablePagination page={pagina} pageSize={POR_PAGINA} total={ordenadas.length} onPageChange={setPagina} itemLabel="produtos" />
    </div>
  );
}
