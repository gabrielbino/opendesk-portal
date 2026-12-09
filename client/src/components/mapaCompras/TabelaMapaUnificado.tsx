import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Combine } from "lucide-react";
import ColunaCabecalho from "@/components/tabela/ColunaCabecalho";
import EstadoDaGrade from "@/components/tabela/EstadoDaGrade";
import { DataTablePagination } from "@/components/DataTablePagination";
import { DATA_TABLE_EL, DATA_TABLE_HEAD_ROW, DATA_TABLE_SHELL } from "@/components/dataTable";
import { useLarguraColunas } from "@/hooks/useLarguraColunas";
import { cn } from "@/lib/utils";
import type { LarguraColunas } from "@shared/tabelaColunas";
import {
  REGIOES_MAPA,
  necessidadeConjunta,
  type CustosDigitados,
  type LinhaMapa,
  type LinhaUnificada,
  type MesDaVenda,
  type PorRegiao,
  type RegiaoMapa,
  type UnidadesDigitadas,
} from "@shared/mapaCompras";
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

/**
 * **Identidade de cada estado** na visão unificada.
 *
 * Azul para SC e violeta para RS, de propósito fora da paleta que já significa algo no painel:
 * vermelho/verde são o semáforo de cobertura (e ~8% dos homens não os distinguem), teal é "linha
 * alterada", âmbar é "fora da caixa", verde-claro é "no pedido". Um estado pintado de vermelho, como
 * na planilha de origem, seria lido como alerta.
 *
 * A cor nunca está sozinha: o selo traz a **sigla** (lê-se sem enxergar a cor), o filete na borda
 * esquerda segue visível com a grade rolada e o fundo é só um tom — o que manda na linha continua
 * sendo o estado do pedido (alterada / no pedido).
 */
export const ESTADO_VISUAL: Record<RegiaoMapa, { selo: string; fundo: string; filete: string }> = {
  SC: {
    selo: "border-blue-300 bg-blue-50 text-blue-800 dark:border-blue-800 dark:bg-blue-950/50 dark:text-blue-200",
    fundo: "#f5f9ff",
    filete: "inset 3px 0 0 0 #2563eb",
  },
  RS: {
    selo: "border-violet-300 bg-violet-50 text-violet-800 dark:border-violet-800 dark:bg-violet-950/50 dark:text-violet-200",
    fundo: "#faf7ff",
    filete: "inset 3px 0 0 0 #7c3aed",
  },
};

export function SeloEstado({ regiao, className }: { regiao: RegiaoMapa; className?: string }) {
  return (
    <span className={cn("inline-flex h-5 min-w-8 items-center justify-center rounded-full border px-1.5 text-[10px] font-bold tracking-wide", ESTADO_VISUAL[regiao].selo, className)}>
      {regiao}
    </span>
  );
}

type Alinhamento = "left" | "right" | "center";

interface Contexto {
  regiao: RegiaoMapa;
  linhaUnificada: LinhaUnificada;
  digitadas: PorRegiao<UnidadesDigitadas>;
  custos: PorRegiao<CustosDigitados>;
  onDigitar: (regiao: RegiaoMapa, codigo: number, valor: number | null) => void;
  onCusto: (regiao: RegiaoMapa, codigo: number, valor: number | null) => void;
  onConcentrar: (regiao: RegiaoMapa, linha: LinhaUnificada) => void;
}

/**
 * Coluna da grade. **Por estado** = uma célula em cada linha (SC e RS); **do conjunto** = uma
 * célula só, ocupando as duas linhas do produto (estoque e cobertura somados). Coluna nova = uma
 * entrada em `COLUNAS`.
 */
type Coluna = {
  key: string;
  rotulo: string;
  largura: number;
  align: Alinhamento;
  /** Ordena os PRODUTOS (o par SC/RS anda junto). Ausente = não ordena. */
  ordem?: (u: LinhaUnificada) => number | string;
  campo?: boolean;
  classe?: string;
  mesIndice?: number;
} & (
  | { tipo: "estado"; celula: (l: LinhaMapa, ctx: Contexto) => ReactNode }
  | { tipo: "conjunto"; celula: (u: LinhaUnificada) => ReactNode }
);

/** Validade mais curta entre os dois estados — para ordenar pelo que vence primeiro. */
const validadeMaisCurta = (u: LinhaUnificada) =>
  REGIOES_MAPA.map((r) => u.regioes[r]?.produto.validadeLote).filter((v): v is string => !!v).sort()[0] ?? "9999";

/** Campo de quantidade + atalho "pedir aqui a necessidade dos dois estados". */
function CelulaQuantidade({ l, ctx }: { l: LinhaMapa; ctx: Contexto }) {
  const outro = REGIOES_MAPA.find((r) => r !== ctx.regiao)!;
  const faltaOutro = ctx.linhaUnificada.regioes[outro]?.falta ?? 0;
  const conjunta = necessidadeConjunta(ctx.linhaUnificada);
  return (
    <div className="flex items-center gap-1">
      <CampoUnidades
        linha={l}
        digitada={ctx.digitadas[ctx.regiao][l.produto.codigo]}
        onDigitar={(v) => ctx.onDigitar(ctx.regiao, l.produto.codigo, v)}
      />
      {/* Só quando o OUTRO estado tem falta: sem ela, concentrar aqui seria igual à sugestão. */}
      {faltaOutro > 0 && conjunta > 0 ? (
        <button
          type="button"
          onClick={() => ctx.onConcentrar(ctx.regiao, ctx.linhaUnificada)}
          className="flex h-7 w-7 shrink-0 items-center justify-center rounded text-slate-500 hover:bg-slate-200 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500 dark:hover:bg-slate-800 dark:hover:text-slate-100"
          title={`Pedir por ${ctx.regiao} a necessidade de SC + RS: ${int.format(conjunta)} un (zera a quantidade em ${outro})`}
          aria-label={`Pedir por ${ctx.regiao} a necessidade dos dois estados`}
        >
          <Combine className="h-3.5 w-3.5" />
        </button>
      ) : (
        <span className="w-7 shrink-0" aria-hidden />
      )}
    </div>
  );
}

const COLUNAS: Coluna[] = [
  { key: "cx", rotulo: "Cx", largura: 56, align: "right", tipo: "conjunto", celula: (u) => int.format(u.produto.qtdCaixa), classe: "text-slate-500" },
  {
    key: "custo", rotulo: "R$ últ. ent.", largura: 104, align: "right", campo: true, tipo: "estado",
    celula: (l, ctx) => (
      <CampoCusto linha={l} digitado={ctx.custos[ctx.regiao][l.produto.codigo]} onCusto={(v) => ctx.onCusto(ctx.regiao, l.produto.codigo, v)} />
    ),
  },
  { key: "curva", rotulo: "Curva", largura: 64, align: "center", tipo: "estado", celula: (l) => <SeloCurva curva={l.curva} /> },
  /* Os 5 meses da média + o mês atual, como a planilha da visão conjunta (o −6 fica nas abas). */
  ...([5, 4, 3, 2, 1] as const).map<Coluna>((m) => ({
    key: `m${m}`, rotulo: `−${m}`, mesIndice: 6 - m, largura: 60, align: "right", tipo: "estado",
    celula: (l) => int.format(l.produto.vendas[6 - m]), classe: "text-slate-500",
  })),
  { key: "mesAtual", rotulo: "Mês at.", largura: 68, align: "right", tipo: "estado", celula: (l) => int.format(l.produto.vendaMesAtual), classe: "text-slate-500" },
  {
    key: "media", rotulo: "Média", largura: 68, align: "right", tipo: "estado", ordem: (u) => u.mediaConjunta,
    celula: (l) => int.format(l.media), classe: "font-semibold",
  },
  { key: "estoque", rotulo: "Estoque", largura: 76, align: "right", tipo: "estado", celula: (l) => int.format(l.produto.estoque) },
  { key: "pedido", rotulo: "Pedido", largura: 68, align: "right", tipo: "estado", celula: (l) => (l.pedido ? int.format(l.pedido) : "—") },
  { key: "transito", rotulo: "Trânsito", largura: 76, align: "right", tipo: "estado", celula: (l) => (l.transito ? int.format(l.transito) : "—") },
  { key: "validade", rotulo: "Validade", largura: 92, align: "right", tipo: "estado", ordem: validadeMaisCurta, celula: (l) => <CelulaValidade linha={l} /> },
  { key: "cobAtual", rotulo: "Cob. local", largura: 80, align: "right", tipo: "estado", celula: (l) => dias(l.coberturaAtual) },
  /* O conjunto: estoque e cobertura dos dois estados juntos — é daqui que se lê a transferência. */
  {
    key: "dispConjunto", rotulo: "Disp. SC+RS", largura: 96, align: "right", tipo: "conjunto", ordem: (u) => u.disponivelConjunto,
    celula: (u) => int.format(u.disponivelConjunto), classe: "font-semibold",
  },
  {
    key: "cobConjunta", rotulo: "Cob. SC+RS", largura: 92, align: "right", tipo: "conjunto", ordem: (u) => u.coberturaConjunta ?? -1,
    celula: (u) => dias(u.coberturaConjunta), classe: "font-semibold",
  },
  { key: "dias", rotulo: "Dias ress.", largura: 76, align: "right", tipo: "estado", celula: (l) => l.dias ?? "—" },
  { key: "sugestao", rotulo: "Sugestão", largura: 80, align: "right", tipo: "estado", celula: (l) => (l.sugestao ? int.format(l.sugestao) : "—"), classe: "text-slate-500" },
  { key: "unidades", rotulo: "Un. ped.", largura: 124, align: "right", campo: true, tipo: "estado", celula: (l, ctx) => <CelulaQuantidade l={l} ctx={ctx} /> },
  {
    key: "total", rotulo: "R$ total", largura: 104, align: "right", tipo: "estado", ordem: (u) => u.totalConjunto,
    celula: (l) => (l.total ? brl.format(l.total) : "—"), classe: "font-semibold",
  },
  { key: "cobPedido", rotulo: "Cob. c/ ped.", largura: 88, align: "right", tipo: "estado", celula: (l) => dias(l.coberturaComPedido) },
];

const POR_PAGINA = 100;
/** Largura da coluna do estado: fixa (não entra no arraste), porque o `left` do produto depende dela. */
const LARGURA_ESTADO = 52;
const TH = "sticky top-0 z-30 bg-slate-900 px-2 py-2";
const thAlign = (a: Alinhamento) => (a === "right" ? "text-right" : a === "center" ? "text-center" : "text-left");
/** Fim do bloco do produto: a linha que separa um par SC/RS do seguinte. */
const FIM_DO_BLOCO = "border-b-2 border-b-slate-300 dark:border-b-slate-600";

export default function TabelaMapaUnificado({
  linhas,
  digitadas,
  custos,
  onDigitar,
  onCusto,
  onConcentrar,
  onAbrirProduto,
  meses,
}: {
  linhas: LinhaUnificada[];
  digitadas: PorRegiao<UnidadesDigitadas>;
  custos: PorRegiao<CustosDigitados>;
  onDigitar: (regiao: RegiaoMapa, codigo: number, valor: number | null) => void;
  onCusto: (regiao: RegiaoMapa, codigo: number, valor: number | null) => void;
  onConcentrar: (regiao: RegiaoMapa, linha: LinhaUnificada) => void;
  onAbrirProduto: (linha: LinhaUnificada, regiao: RegiaoMapa) => void;
  meses: MesDaVenda[] | null;
}) {
  const colunas = useMemo(
    () => COLUNAS.map((c) => (c.mesIndice != null && meses?.[c.mesIndice] ? { ...c, rotulo: meses[c.mesIndice].rotulo } : c)),
    [meses],
  );
  const larguras = useMemo<LarguraColunas>(
    () => ({ produto: 300, ...Object.fromEntries(COLUNAS.map((c) => [c.key, c.largura])) }),
    [],
  );
  const rotulos = useMemo(() => ({ produto: "Produto", ...Object.fromEntries(colunas.map((c) => [c.key, c.rotulo])) }), [colunas]);
  const col = useLarguraColunas("mapa-compras-unificado", larguras, { fixas: ["produto"], rotulos });
  const exibidas = col.grade.ordenar(colunas);

  const [ordem, setOrdem] = useState<{ key: string; dir: "asc" | "desc" }>({ key: "media", dir: "desc" });
  const [pagina, setPagina] = useState(1);

  const ordenadas = useMemo(() => {
    const valor =
      ordem.key === "produto"
        ? (u: LinhaUnificada) => u.produto.descricao
        : COLUNAS.find((c) => c.key === ordem.key)?.ordem ?? ((u: LinhaUnificada) => u.mediaConjunta);
    const sinal = ordem.dir === "asc" ? 1 : -1;
    return [...linhas].sort((a, b) => {
      const va = valor(a), vb = valor(b);
      const cmp = typeof va === "string" ? va.localeCompare(String(vb), "pt-BR") : (va as number) - (vb as number);
      return cmp * sinal || a.codigo - b.codigo;
    });
  }, [linhas, ordem]);

  const conjunto = linhas.length;
  useEffect(() => setPagina(1), [conjunto, ordem]);
  const visiveis = ordenadas.slice((pagina - 1) * POR_PAGINA, pagina * POR_PAGINA);

  const ordenar = (key: string) =>
    setOrdem((o) =>
      o.key === key ? { key, dir: o.dir === "asc" ? "desc" : "asc" } : { key, dir: key === "produto" || key === "validade" ? "asc" : "desc" },
    );
  const cabecalho = (c: { key: string; rotulo: string; align: Alinhamento; ordena: boolean }) => (
    <ColunaCabecalho
      coluna={c.key}
      rotulo={c.rotulo}
      align={c.align}
      arraste={col.arraste}
      grade={col.grade}
      ordem={c.ordena ? { ativa: ordem.key === c.key, direcao: ordem.dir, onOrdenar: () => ordenar(c.key) } : undefined}
    />
  );

  return (
    <div className="space-y-2">
      <EstadoDaGrade
        colunasFiltradas={0}
        onLimparFiltros={() => undefined}
        larguraAjustada={col.ajustada}
        onRestaurarLarguras={col.restaurarTudo}
        grade={col.grade}
        className="px-1"
      />
      <div ref={col.refDaTabela} className={cn(DATA_TABLE_SHELL, "max-h-[70vh]")}>
        <table className={cn(DATA_TABLE_EL, "text-xs")}>
          <thead>
            <tr className={DATA_TABLE_HEAD_ROW}>
              {/* Estado e produto ficam fixos à esquerda a partir do sm — no celular a tela inteira é deles. */}
              <th className={cn(TH, "z-[50] text-center sm:left-0")} style={{ width: LARGURA_ESTADO, minWidth: LARGURA_ESTADO }}>
                <span className="text-[11px] font-semibold text-white">UF</span>
              </th>
              <th {...col.propsDaColuna("produto")} className={cn(TH, "z-[50] text-left sm:left-[52px]")}>
                {cabecalho({ key: "produto", rotulo: "Produto", align: "left", ordena: true })}
              </th>
              {exibidas.map((c) => (
                <th key={c.key} {...col.propsDaColuna(c.key)} className={cn(TH, thAlign(c.align))}>
                  {cabecalho({ ...c, ordena: c.ordem != null })}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {visiveis.map((u) => (
              <BlocoProduto
                key={u.codigo}
                u={u}
                colunas={exibidas}
                col={col}
                ctxBase={{ digitadas, custos, onDigitar, onCusto, onConcentrar }}
                onAbrirProduto={onAbrirProduto}
              />
            ))}
          </tbody>
        </table>
      </div>
      <DataTablePagination page={pagina} pageSize={POR_PAGINA} total={ordenadas.length} onPageChange={setPagina} itemLabel="produtos" />
    </div>
  );
}

/** As duas linhas de um produto (SC e RS), com o cadastro e o conjunto ocupando as duas. */
function BlocoProduto({
  u,
  colunas,
  col,
  ctxBase,
  onAbrirProduto,
}: {
  u: LinhaUnificada;
  colunas: Coluna[];
  col: ReturnType<typeof useLarguraColunas>;
  ctxBase: Omit<Contexto, "regiao" | "linhaUnificada">;
  onAbrirProduto: (linha: LinhaUnificada, regiao: RegiaoMapa) => void;
}) {
  const alteradoEmAlgum = REGIOES_MAPA.some((r) => u.regioes[r]?.editada || u.regioes[r]?.custoEditado);
  return (
    <>
      {REGIOES_MAPA.map((r, i) => {
        const l = u.regioes[r];
        const primeira = i === 0;
        const ultima = i === REGIOES_MAPA.length - 1;
        const alterada = !!l && (l.editada || l.custoEditado);
        const fundo = !l ? "#f8fafc" : alterada ? FUNDO_ALTERADA : l.unidades > 0 ? FUNDO_NO_PEDIDO : ESTADO_VISUAL[r].fundo;
        const borda = ultima ? FIM_DO_BLOCO : "border-b border-b-slate-100 dark:border-b-slate-800";
        const ctx: Contexto = { ...ctxBase, regiao: r, linhaUnificada: u };
        return (
          <tr key={r} style={{ background: fundo }}>
            <td
              className={cn("z-[20] px-1 py-1 text-center sm:sticky sm:left-0", borda)}
              style={{ width: LARGURA_ESTADO, minWidth: LARGURA_ESTADO, background: fundo, boxShadow: alterada ? FILETE_ALTERADA : ESTADO_VISUAL[r].filete }}
            >
              <SeloEstado regiao={r} />
            </td>
            {primeira && (
              <td
                {...col.propsDaColuna("produto")}
                rowSpan={REGIOES_MAPA.length}
                className={cn("z-[20] bg-white px-2 py-1 align-middle sm:sticky sm:left-[52px] dark:bg-slate-950", FIM_DO_BLOCO)}
                style={{ ...col.estiloDe("produto") }}
              >
                <button
                  type="button"
                  onClick={() => onAbrirProduto(u, u.regioes.SC ? "SC" : "RS")}
                  className={cn(
                    "block w-full truncate text-left text-teal-700 hover:underline dark:text-teal-400",
                    alteradoEmAlgum ? "font-semibold text-teal-900" : "font-medium",
                  )}
                  title={`${u.produto.descricao} — ver entradas`}
                >
                  {u.produto.descricao}
                </button>
                <span className="block truncate font-mono text-[10px] text-slate-500">
                  {u.codigo}
                  {u.produto.ean ? ` · ${u.produto.ean}` : ""}
                </span>
              </td>
            )}
            {!l ? (
              /* Produto sem cadastro neste estado: a linha existe (o par continua legível), vazia. */
              <>
                {colunas.map((c) =>
                  c.tipo === "conjunto" ? (
                    primeira ? (
                      <CelulaConjunto key={c.key} c={c} u={u} col={col} />
                    ) : null
                  ) : (
                    <td key={c.key} {...col.propsDaColuna(c.key)} className={cn("px-2 py-1 text-center text-[10px] italic text-slate-400", borda)}>
                      {c.key === "custo" ? `sem cadastro em ${r}` : ""}
                    </td>
                  ),
                )}
              </>
            ) : (
              colunas.map((c) =>
                c.tipo === "conjunto" ? (
                  primeira ? <CelulaConjunto key={c.key} c={c} u={u} col={col} /> : null
                ) : (
                  <td
                    key={c.key}
                    {...col.propsDaColuna(c.key)}
                    className={cn(c.campo ? "px-1.5 py-0.5" : "truncate px-2 py-1", "tabular-nums", thAlign(c.align), c.classe, borda)}
                  >
                    {c.celula(l, ctx)}
                  </td>
                ),
              )
            )}
          </tr>
        );
      })}
    </>
  );
}

function CelulaConjunto({ c, u, col }: { c: Extract<Coluna, { tipo: "conjunto" }>; u: LinhaUnificada; col: ReturnType<typeof useLarguraColunas> }) {
  return (
    <td
      {...col.propsDaColuna(c.key)}
      rowSpan={REGIOES_MAPA.length}
      className={cn("bg-white px-2 py-1 align-middle tabular-nums dark:bg-slate-950", thAlign(c.align), c.classe, FIM_DO_BLOCO)}
    >
      {c.celula(u)}
    </td>
  );
}
