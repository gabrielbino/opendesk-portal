import { useEffect, useMemo, useState, type ReactNode } from "react";

import ColunaCabecalho from "@/components/tabela/ColunaCabecalho";
import EstadoDaGrade from "@/components/tabela/EstadoDaGrade";
import { DataTablePagination } from "@/components/DataTablePagination";
import { DATA_TABLE_EL, DATA_TABLE_HEAD_ROW, DATA_TABLE_SHELL } from "@/components/dataTable";
import { useLarguraColunas } from "@/hooks/useLarguraColunas";
import { cn } from "@/lib/utils";
import { contarColunasFiltradas, type FiltroColunas, type LarguraColunas } from "@shared/tabelaColunas";
import EstoqueProdutoModal from "./EstoqueProdutoModal";
import { rotuloEstabelecimentos, type ItemEstoque } from "@shared/relatoriosEstoque";

type Alinhamento = "left" | "right" | "center";

const int = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 0 });
const brl = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });

interface Coluna {
  key: string;
  rotulo: string;
  largura: number;
  align: Alinhamento;
  ordem: (i: ItemEstoque) => number | string;
  /** Texto exibido — é o que o funil enxerga. Só nas colunas categóricas. */
  texto?: (i: ItemEstoque) => string;
  /** `abrir` abre a modal do produto — só a coluna de código usa. */
  celula: (i: ItemEstoque, abrir: () => void) => ReactNode;
  classe?: string;
}

/** Zero vira traço discreto: numa grade de milhares de linhas, "0" repetido é só ruído. */
const qtd = (v: number) => (v === 0 ? <span className="text-slate-300 dark:text-slate-600">—</span> : int.format(v));
const valor = (v: number) => (v === 0 ? <span className="text-slate-300 dark:text-slate-600">—</span> : brl.format(v));

/**
 * Colunas da grade — registro único (coluna nova = 1 entrada). Funil só nas categóricas: em
 * quantidade/valor quase toda linha teria um valor próprio, e lista com milhares de checkbox não é
 * filtro (regra do "modo Excel" no CLAUDE.md).
 */
export const COLUNAS_ESTOQUE: Coluna[] = [
  {
    key: "produto", rotulo: "Produto", largura: 280, align: "left",
    ordem: (i) => i.produto, texto: (i) => i.produto, celula: (i) => i.produto,
    classe: "font-medium text-slate-800 dark:text-slate-100",
  },
  {
    key: "codigo", rotulo: "Cód.", largura: 80, align: "left",
    ordem: (i) => i.codigo, texto: (i) => String(i.codigo),
    celula: (i, abrir) => (
      <button
        type="button"
        onClick={abrir}
        className="font-mono text-teal-700 hover:underline dark:text-teal-400"
        title={`Ver o detalhe por estabelecimento de ${i.produto}`}
      >
        {i.codigo}
      </button>
    ),
    classe: "font-mono text-slate-600 dark:text-slate-400",
  },
  {
    key: "fabricante", rotulo: "Fabricante", largura: 150, align: "left",
    ordem: (i) => i.fabricante, texto: (i) => i.fabricante, celula: (i) => i.fabricante || "—",
    classe: "text-slate-600 dark:text-slate-400",
  },
  {
    key: "ean", rotulo: "EAN", largura: 130, align: "left",
    ordem: (i) => i.ean, texto: (i) => i.ean, celula: (i) => i.ean || "—",
    classe: "font-mono text-slate-600 dark:text-slate-400",
  },
  {
    key: "estab", rotulo: "Estab.", largura: 80, align: "center",
    ordem: (i) => rotuloEstabelecimentos(i.estabelecimentos), texto: (i) => rotuloEstabelecimentos(i.estabelecimentos),
    celula: (i) => rotuloEstabelecimentos(i.estabelecimentos), classe: "text-slate-600 dark:text-slate-400",
  },
  {
    key: "qtdTotal", rotulo: "Qtd. total", largura: 100, align: "right",
    ordem: (i) => i.qtdTotal, celula: (i) => qtd(i.qtdTotal), classe: "font-medium",
  },
  {
    key: "custoTotal", rotulo: "Custo total", largura: 120, align: "right",
    ordem: (i) => i.custoTotal, celula: (i) => valor(i.custoTotal), classe: "font-medium",
  },
  {
    key: "vendaTotal", rotulo: "Venda total", largura: 120, align: "right",
    ordem: (i) => i.vendaTotal, celula: (i) => valor(i.vendaTotal), classe: "font-medium",
  },
  {
    key: "qtdDisponivel", rotulo: "Qtd. disp.", largura: 100, align: "right",
    ordem: (i) => i.qtdDisponivel, celula: (i) => qtd(i.qtdDisponivel),
    classe: "text-teal-700 dark:text-teal-400",
  },
  {
    key: "custoDisponivel", rotulo: "Custo disp.", largura: 120, align: "right",
    ordem: (i) => i.custoDisponivel, celula: (i) => valor(i.custoDisponivel),
    classe: "text-teal-700 dark:text-teal-400",
  },
  {
    key: "vendaDisponivel", rotulo: "Venda disp.", largura: 120, align: "right",
    ordem: (i) => i.vendaDisponivel, celula: (i) => valor(i.vendaDisponivel),
    classe: "text-teal-700 dark:text-teal-400",
  },
  {
    key: "qtdQuarentena", rotulo: "Qtd. quar.", largura: 100, align: "right",
    ordem: (i) => i.qtdQuarentena, celula: (i) => qtd(i.qtdQuarentena),
    classe: "text-amber-700 dark:text-amber-400",
  },
  {
    key: "custoQuarentena", rotulo: "Custo quar.", largura: 120, align: "right",
    ordem: (i) => i.custoQuarentena, celula: (i) => valor(i.custoQuarentena),
    classe: "text-amber-700 dark:text-amber-400",
  },
  {
    key: "vendaQuarentena", rotulo: "Venda quar.", largura: 120, align: "right",
    ordem: (i) => i.vendaQuarentena, celula: (i) => valor(i.vendaQuarentena),
    classe: "text-amber-700 dark:text-amber-400",
  },
];

/** Texto da coluna para o filtro do funil — a página usa o MESMO para filtrar. */
export function textoDaColunaEstoque(i: ItemEstoque, key: string): string {
  return COLUNAS_ESTOQUE.find((c) => c.key === key)?.texto?.(i) ?? "";
}

const POR_PAGINA = 50;
const TH = "sticky top-0 z-30 bg-slate-900 px-2 py-2";
const alinhar = (a: Alinhamento) => (a === "right" ? "text-right" : a === "center" ? "text-center" : "text-left");

/**
 * Grade do relatório de estoque. Recebe as linhas JÁ filtradas (`itens`) e o universo antes do
 * filtro de coluna (`universo`), de onde saem as opções do funil — lista que encolhe a cada marcação
 * deixaria o operador sem como voltar atrás.
 */
export default function TabelaEstoque({
  itens,
  universo,
  filtros,
  onFiltros,
}: {
  itens: ItemEstoque[];
  universo: ItemEstoque[];
  filtros: FiltroColunas;
  onFiltros: (f: FiltroColunas) => void;
}) {
  const larguras = useMemo<LarguraColunas>(
    () => Object.fromEntries(COLUNAS_ESTOQUE.map((c) => [c.key, c.largura])),
    [],
  );
  const col = useLarguraColunas("relatorio-estoque-quarentena", larguras, { rotulos: Object.fromEntries(COLUNAS_ESTOQUE.map((c) => [c.key, c.rotulo])), fixas: ["produto"] });
  const exibidas = col.grade.ordenar(COLUNAS_ESTOQUE);

  const [ordem, setOrdem] = useState<{ key: string; dir: "asc" | "desc" }>({ key: "custoTotal", dir: "desc" });
  const [pagina, setPagina] = useState(1);
  /** Produto com a modal aberta, pelo código — sobrevive a reordenar e filtrar. */
  const [aberto, setAberto] = useState<number | null>(null);

  const ordenadas = useMemo(() => {
    const ler = COLUNAS_ESTOQUE.find((c) => c.key === ordem.key)?.ordem ?? ((i: ItemEstoque) => i.produto);
    const sinal = ordem.dir === "asc" ? 1 : -1;
    return [...itens].sort((a, b) => {
      const va = ler(a), vb = ler(b);
      const cmp = typeof va === "string" ? va.localeCompare(String(vb), "pt-BR") : (va as number) - (vb as number);
      return cmp * sinal || a.codigo - b.codigo;
    });
  }, [itens, ordem]);

  useEffect(() => setPagina(1), [itens, ordem]);
  const visiveis = ordenadas.slice((pagina - 1) * POR_PAGINA, pagina * POR_PAGINA);
  /* −1 quando fechada, ou quando um filtro tirou o produto aberto da grade (a modal fecha sozinha). */
  const posicaoAberta = aberto == null ? -1 : ordenadas.findIndex((i) => i.codigo === aberto);

  const ordenar = (key: string) =>
    setOrdem((o) =>
      o.key === key
        ? { key, dir: o.dir === "asc" ? "desc" : "asc" }
        : { key, dir: COLUNAS_ESTOQUE.find((c) => c.key === key)?.align === "left" ? "asc" : "desc" },
    );

  return (
    <div className="space-y-2">
      <EstadoDaGrade
        colunasFiltradas={contarColunasFiltradas(filtros)}
        onLimparFiltros={() => onFiltros({})}
        larguraAjustada={col.ajustada}
        onRestaurarLarguras={col.restaurarTudo}
        grade={col.grade}
        filtros={filtros}
        className="px-1"
      />
      <div ref={col.refDaTabela} className={cn(DATA_TABLE_SHELL, "max-h-[65vh]")}>
        <table className={cn(DATA_TABLE_EL, "text-xs")}>
          <thead>
            <tr className={DATA_TABLE_HEAD_ROW}>
              {exibidas.map((c, idx) => (
                <th
                  key={c.key}
                  {...col.propsDaColuna(c.key)}
                  /* Produto fica fixo à esquerda a partir do sm — no celular a tela inteira é dele. */
                  className={cn(TH, alinhar(c.align), idx === 0 && "z-[50] sm:left-0")}
                >
                  <ColunaCabecalho
                    coluna={c.key}
                    rotulo={c.rotulo}
                    align={c.align}
                    arraste={col.arraste}
                    grade={col.grade}
                    ordem={{ ativa: ordem.key === c.key, direcao: ordem.dir, onOrdenar: () => ordenar(c.key) }}
                    filtro={
                      c.texto
                        ? { linhas: universo, valorDe: (i: ItemEstoque) => textoDaColunaEstoque(i, c.key), valorDaColuna: textoDaColunaEstoque, filtros, onChange: onFiltros }
                        : undefined
                    }
                  />
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {visiveis.map((item, i) => {
              const fundo = i % 2 === 0 ? "#ffffff" : "#f8fafc";
              return (
                <tr key={item.codigo} className="border-b border-slate-100 hover:bg-teal-50/50 dark:border-slate-800" style={{ background: fundo }}>
                  {exibidas.map((c, idx) => (
                    <td
                      key={c.key}
                      {...col.propsDaColuna(c.key)}
                      className={cn(
                        "truncate px-2 py-1.5 tabular-nums",
                        alinhar(c.align),
                        c.classe,
                        idx === 0 && "z-[20] sm:sticky sm:left-0",
                      )}
                      style={idx === 0 ? { ...col.estiloDe(c.key), background: fundo } : undefined}
                      title={c.texto ? c.texto(item) : undefined}
                    >
                      {c.celula(item, () => setAberto(item.codigo))}
                    </td>
                  ))}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <DataTablePagination
        page={pagina}
        pageSize={POR_PAGINA}
        total={ordenadas.length}
        onPageChange={setPagina}
        itemLabel="produtos"
      />
      <EstoqueProdutoModal
        item={posicaoAberta >= 0 ? ordenadas[posicaoAberta] : null}
        posicao={posicaoAberta}
        total={ordenadas.length}
        onAnterior={() => posicaoAberta > 0 && setAberto(ordenadas[posicaoAberta - 1].codigo)}
        onProximo={() => posicaoAberta < ordenadas.length - 1 && setAberto(ordenadas[posicaoAberta + 1].codigo)}
        onOpenChange={(open) => !open && setAberto(null)}
      />
    </div>
  );
}
