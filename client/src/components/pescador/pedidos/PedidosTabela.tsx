import { useMemo, type ReactNode } from "react";

import { DATA_TABLE_EL, DATA_TABLE_HEAD_ROW, DATA_TABLE_SHELL } from "@/components/dataTable";
import ColunaCabecalho from "@/components/tabela/ColunaCabecalho";
import EstadoDaGrade from "@/components/tabela/EstadoDaGrade";
import { useLarguraColunas } from "@/hooks/useLarguraColunas";
import { cn } from "@/lib/utils";
import { formatarCnpj } from "@shared/cnpj";
import { formatarDataBr } from "@shared/datas";
import type { ColunaTabelaPedidos } from "@shared/pescadorPedidos";
import { type LarguraColunas } from "@shared/tabelaColunas";
import { brl, intFmt } from "../formatos";
import { numeroDoPedido } from "../PedidoDetalhe";
import StatusAtendimentoTag from "./StatusAtendimentoTag";
import type { AbrirPedido, LinhaPedidos } from "./tipos";

/**
 * Registro das colunas da visão Tabela — uma entrada por coluna: cabeçalho, largura padrão, o texto
 * do hover e a célula. A ORDENAÇÃO é do servidor (`ORDEM_TABELA` em `server/db/pescadorPedidos.ts`):
 * coluna nova = 1 linha aqui + 1 em `COLUNAS_TABELA_PEDIDOS` (trava em `server/pescadorPedidos.test.ts`).
 *
 * Sem funil por coluna de propósito: as três visões da aba compartilham a MESMA barra de filtros, e
 * um segundo sistema de filtro só nesta visão faria o recorte mudar ao trocar de visão.
 */
type Coluna = {
  key: ColunaTabelaPedidos;
  rotulo: string;
  align?: "left" | "right" | "center";
  largura: number;
  /** Coluna de texto longo: trunca com "…" dentro da largura, e este é o texto inteiro no hover. */
  texto?: (r: LinhaPedidos) => string;
  celula: (r: LinhaPedidos) => ReactNode;
};

const COLUNAS: Coluna[] = [
  { key: "data", rotulo: "Data", largura: 92, celula: (r) => formatarDataBr(String(r.dataPedido ?? "").slice(0, 10)) },
  { key: "pedido", rotulo: "Pedido", largura: 96, celula: (r) => <span className="font-mono">{numeroDoPedido(r.numeroPedidoVenda)}</span> },
  { key: "loja", rotulo: "Loja (CNPJ)", largura: 150, celula: (r) => <span className="font-mono text-[11px]">{r.cnpjCliente ? formatarCnpj(r.cnpjCliente) : "—"}</span> },
  { key: "cod", rotulo: "Cód.", largura: 76, celula: (r) => <span className="font-mono text-sky-700">{r.codInterno}</span> },
  { key: "descricao", rotulo: "Descrição", largura: 240, texto: (r) => r.descricao ?? "", celula: (r) => r.descricao ?? "—" },
  { key: "politica", rotulo: "Política", largura: 150, texto: (r) => r.politica ?? "", celula: (r) => r.politica ?? "—" },
  { key: "sol", rotulo: "Sol.", align: "right", largura: 64, celula: (r) => intFmt(r.qtdSolicitada) },
  { key: "atend", rotulo: "Atend.", align: "right", largura: 64, celula: (r) => intFmt(r.qtdAtendida) },
  { key: "status", rotulo: "Status", largura: 96, celula: (r) => <StatusAtendimentoTag status={r.statusAtendimento} /> },
  { key: "motivo", rotulo: "Motivo", largura: 180, texto: (r) => r.motivoRejeicaoItem ?? "", celula: (r) => <span className="text-rose-600">{r.motivoRejeicaoItem ?? ""}</span> },
  { key: "preco", rotulo: "Pç líq.", align: "right", largura: 88, celula: (r) => brl(r.precoUnitarioPedido) },
  { key: "total", rotulo: "Solicitado", align: "right", largura: 104, celula: (r) => brl(r.valorTotalItemPedido) },
  { key: "atendido", rotulo: "Atendido", align: "right", largura: 104, celula: (r) => brl(r.valorAtendidoItem) },
];

export type OrdemTabela = { key: ColunaTabelaPedidos; dir: "asc" | "desc" };

export default function PedidosTabela({
  linhas,
  ordem,
  onOrdenar,
  onAbrirPedido,
}: {
  /** As linhas DESTA página, já filtradas e ordenadas pelo servidor. */
  linhas: LinhaPedidos[];
  ordem: OrdemTabela;
  onOrdenar: (key: ColunaTabelaPedidos) => void;
  onAbrirPedido: AbrirPedido;
}) {
  const padroes = useMemo<LarguraColunas>(() => Object.fromEntries(COLUNAS.map((c) => [c.key, c.largura])), []);
  const col = useLarguraColunas("pescador-pedidos", padroes, { rotulos: Object.fromEntries(COLUNAS.map((c) => [c.key, c.rotulo])) });
  const exibidas = col.grade.ordenar(COLUNAS);

  return (
    <>
      <EstadoDaGrade
        colunasFiltradas={0}
        onLimparFiltros={() => {}}
        larguraAjustada={col.ajustada}
        onRestaurarLarguras={col.restaurarTudo}
        grade={col.grade}
        className="mb-2 px-1"
      />
      <div ref={col.refDaTabela} className={cn(DATA_TABLE_SHELL, "max-h-[65vh]")}>
        <table className={DATA_TABLE_EL}>
          <thead>
            <tr className={DATA_TABLE_HEAD_ROW}>
              {exibidas.map((c) => (
                <th key={c.key} {...col.propsDaColuna(c.key)} className="sticky top-0 z-30 bg-slate-900 px-2 py-2">
                  <ColunaCabecalho
                    coluna={c.key}
                    rotulo={c.rotulo}
                    align={c.align}
                    arraste={col.arraste}
                    grade={col.grade}
                    ordem={{ ativa: ordem.key === c.key, direcao: ordem.dir, onOrdenar: () => onOrdenar(c.key) }}
                  />
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {linhas.map((r, i) => (
              <tr
                key={r.itemId}
                role="button"
                tabIndex={0}
                aria-label={`Abrir o pedido ${numeroDoPedido(r.numeroPedidoVenda)} do produto ${r.codInterno}`}
                onClick={() => onAbrirPedido(r)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    onAbrirPedido(r);
                  }
                }}
                className="cursor-pointer transition-colors hover:bg-slate-100 focus-visible:bg-slate-100 focus-visible:outline-none"
                style={{ backgroundColor: i % 2 === 0 ? "#ffffff" : "#f8fafc" }}
              >
                {exibidas.map((c) => (
                  <td
                    key={c.key}
                    {...col.propsDaColuna(c.key)}
                    className={cn(
                      "border-b border-slate-100 px-2 py-1.5 tabular-nums",
                      c.align === "right" && "text-right",
                    )}
                  >
                    {c.texto ? (
                      <p className="truncate" style={{ maxWidth: (col.larguras[c.key] ?? c.largura) - 16 }} title={c.texto(r) || undefined}>
                        {c.celula(r)}
                      </p>
                    ) : (
                      c.celula(r)
                    )}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
