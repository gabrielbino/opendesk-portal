import { ArrowLeftRight, Columns3, EyeOff, Filter, Paintbrush, TriangleAlert } from "lucide-react";

import type { GradeColunas } from "@/hooks/useLarguraColunas";
import { cn } from "@/lib/utils";
import { contar } from "@/lib/plural";
import type { FiltroColunas } from "@shared/tabelaColunas";
import SeletorColunas from "./SeletorColunas";

/**
 * Linha de estado da grade: **o que está filtrado por coluna**, **se as larguras foram mexidas** e
 * — com `grade` — **colunas ocultas, destacadas e fora da ordem**, cada um com o seu "desfazer", mais
 * o botão **Colunas** à direita.
 *
 * Existe porque as funções do "modo Excel" são silenciosas por natureza: quem chega numa tela com
 * 12 de 243 linhas, uma coluna estreita ou três colunas escondidas que alguém arrumou semana
 * passada não tem como saber por quê. Esta linha é a resposta, e o caminho de volta.
 *
 * Sem `grade`, **não ocupa espaço em repouso** (comportamento de antes). Com `grade` ela sempre
 * aparece, porque o botão Colunas precisa estar à mão — é o único lugar onde uma coluna oculta
 * pode ser trazida de volta.
 *
 * ⚠️ Coluna OCULTA com filtro ativo ganha aviso em âmbar: o filtro continua valendo, e sem o aviso
 * a tabela mostraria menos linhas por um motivo que não está na tela.
 */
export interface EstadoDaGradeProps {
  /** Quantas colunas estão filtrando (de `contarColunasFiltradas`). */
  colunasFiltradas: number;
  onLimparFiltros: () => void;
  /** Alguma largura foi ajustada (de `useLarguraColunas().ajustada`). */
  larguraAjustada: boolean;
  onRestaurarLarguras: () => void;
  /** Arrumação das colunas (`useLarguraColunas().grade`): liga avisos + botão Colunas. */
  grade?: GradeColunas;
  /** Filtros por coluna em vigor — para avisar filtro em coluna oculta. */
  filtros?: FiltroColunas;
  className?: string;
}

const LINK = "font-medium text-teal-700 hover:underline dark:text-teal-400";

export default function EstadoDaGrade({
  colunasFiltradas,
  onLimparFiltros,
  larguraAjustada,
  onRestaurarLarguras,
  grade,
  filtros,
  className,
}: EstadoDaGradeProps) {
  const ocultas = grade?.layout.ocultas ?? [];
  const destacadas = grade ? Object.keys(grade.layout.destaques).length : 0;
  const ordemAlterada = (grade?.layout.ordem.length ?? 0) > 0;
  const ocultasFiltradas = ocultas.filter((k) => (filtros?.[k]?.length ?? 0) > 0);
  const algo = colunasFiltradas > 0 || larguraAjustada || ocultas.length > 0 || destacadas > 0 || ordemAlterada;
  if (!grade && !algo) return null;

  return (
    <div className={cn("flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-muted-foreground", className)}>
      {ocultasFiltradas.length > 0 && grade && (
        <span className="inline-flex items-center gap-1.5 rounded-md bg-amber-50 px-2 py-0.5 text-amber-800 ring-1 ring-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:ring-amber-900">
          <TriangleAlert className="h-3 w-3" />
          Filtro ativo em coluna oculta: {ocultasFiltradas.map((k) => grade.rotuloDe(k)).join(", ")}
          <button type="button" onClick={() => ocultasFiltradas.forEach((k) => grade.mostrar(k))} className="font-medium underline-offset-2 hover:underline">
            mostrar
          </button>
        </span>
      )}
      {colunasFiltradas > 0 && (
        <span className="inline-flex items-center gap-1.5">
          <Filter className="h-3 w-3 text-teal-600" />
          {contar(colunasFiltradas, "coluna filtrada", "colunas filtradas")}
          <button type="button" onClick={onLimparFiltros} className={LINK}>
            limpar
          </button>
        </span>
      )}
      {grade && ocultas.length > 0 && (
        <span className="inline-flex items-center gap-1.5">
          <EyeOff className="h-3 w-3" />
          {contar(ocultas.length, "coluna oculta", "colunas ocultas")}
          <button type="button" onClick={grade.mostrarTodas} className={LINK}>
            mostrar todas
          </button>
        </span>
      )}
      {grade && destacadas > 0 && (
        <span className="inline-flex items-center gap-1.5">
          <Paintbrush className="h-3 w-3" />
          {contar(destacadas, "coluna destacada", "colunas destacadas")}
          <button type="button" onClick={grade.limparDestaques} className={LINK}>
            limpar
          </button>
        </span>
      )}
      {grade && ordemAlterada && (
        <span className="inline-flex items-center gap-1.5">
          <ArrowLeftRight className="h-3 w-3" />
          ordem alterada
          <button type="button" onClick={grade.restaurarOrdem} className={LINK}>
            restaurar
          </button>
        </span>
      )}
      {larguraAjustada && (
        <span className="inline-flex items-center gap-1.5">
          <Columns3 className="h-3 w-3" />
          larguras ajustadas
          <button type="button" onClick={onRestaurarLarguras} className={LINK}>
            restaurar
          </button>
        </span>
      )}
      {grade && (
        <span className="ml-auto">
          <SeletorColunas grade={grade} />
        </span>
      )}
    </div>
  );
}
