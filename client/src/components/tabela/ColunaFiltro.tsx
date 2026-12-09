import { useMemo } from "react";
import { Filter } from "lucide-react";

import MultiSelectFilter from "@/components/MultiSelectFilter";
import { cn } from "@/lib/utils";
import { contar } from "@/lib/plural";
import {
  alternarValorColuna,
  limparFiltroColuna,
  linhasDaFaceta,
  opcoesDaColuna,
  type FiltroColunas,
} from "@shared/tabelaColunas";

/**
 * **Filtro por coluna** — o funil no cabeçalho que abre a lista de valores com checkbox, como no
 * Excel.
 *
 * Não reimplementa a lista: é o `MultiSelectFilter` do projeto (busca, marcados no topo,
 * "Limpar (N)") com um **gatilho de ícone**, porque aqui ele mora dentro do `<th>` e não há espaço
 * para um botão com rótulo. Uma implementação só de "lista com checkbox" no portal inteiro.
 *
 * ─── O que ele filtra ──────────────────────────────────────────────────────────────────────────
 * O **valor exibido** da célula, não o dado cru: quem vê "12%" na tela marca "12%". É o que o
 * operador espera, e é o que faz 12 e 12,00 (mesma coluna, formatações diferentes) não virarem duas
 * opções. A tradução linha → texto é do painel, via `valorDe` — quem monta a tabela já sabe
 * formatar cada coluna.
 *
 * As opções vêm das linhas que o painel passa: o **universo inteiro** (regra original), ou a
 * **faceta** — as linhas com os OUTROS filtros aplicados (`linhasDaFaceta`), para a contagem
 * descrever a tabela da tela. Nos dois casos o valor MARCADO nunca some da lista (contagem 0 se
 * for preciso): lista que perde a seleção deixa o operador sem como voltar atrás.
 *
 * ─── De onde vêm as opções ─────────────────────────────────────────────────────────────────────
 * Duas fontes, o mesmo funil:
 * - **`linhas` + `valorDe`** — tabela com todas as linhas no navegador: as opções e as contagens
 *   saem delas, e o painel filtra com `aplicarFiltrosColuna`;
 * - **`opcoes`** — tabela que pagina no SERVIDOR (ex.: Triagem do Pescador): as opções chegam
 *   prontas, com a contagem do universo inteiro, e o painel manda os valores marcados para a
 *   consulta. ⚠️ Nunca calcule as opções das linhas carregadas numa tela dessas: seriam só as da
 *   página, e filtrar o que está carregado mostraria um total que mente.
 */
export type FonteDoFiltro<T> =
  | {
      /**
       * As linhas ANTES dos filtros de coluna (com busca, abas e atalhos do painel já aplicados) —
       * a MESMA base que o painel passa ao `aplicarFiltrosColuna`.
       */
      linhas: readonly T[];
      /** Texto exibido daquela célula (o mesmo que a tabela desenha). */
      valorDe: (linha: T) => string | null | undefined;
      /**
       * Texto de QUALQUER coluna — a mesma função que o painel passa ao `aplicarFiltrosColuna`.
       * Com ela o funil conta pela **faceta**: as linhas com os filtros das OUTRAS colunas aplicados
       * (`linhasDaFaceta`), e a contagem descreve a tabela da tela. É o padrão do projeto (nov/2026);
       * há trava em `server/tabelaColunas.test.ts` para tabela com funil não nascer sem ela.
       */
      valorDaColuna?: (linha: T, coluna: string) => string | null | undefined;
      opcoes?: never;
    }
  | {
      /** Opções prontas (do servidor), com a contagem de cada uma no universo. */
      opcoes: readonly { value: string; label: string; contagem?: number }[];
      linhas?: never;
      valorDe?: never;
      valorDaColuna?: never;
    };

export type ColunaFiltroProps<T> = FonteDoFiltro<T> & {
  coluna: string;
  /** Rótulo da coluna, para os textos de acessibilidade. */
  rotulo: string;
  filtros: FiltroColunas;
  onChange: (filtros: FiltroColunas) => void;
  /** Claro por padrão (cabeçalho escuro). `escuro` para cabeçalhos claros. */
  tom?: "claro" | "escuro";
};

export default function ColunaFiltro<T>({
  coluna,
  rotulo,
  linhas,
  valorDe,
  valorDaColuna,
  opcoes: opcoesProntas,
  filtros,
  onChange,
  tom = "claro",
}: ColunaFiltroProps<T>) {
  const marcados = filtros[coluna];
  /* Faceta: os filtros das OUTRAS colunas valem, o desta não (senão marcar um valor apagaria os
     vizinhos e não daria para somar um segundo). Sem `valorDaColuna`, o universo de antes. */
  const daFaceta = useMemo(
    () => (linhas && valorDaColuna ? linhasDaFaceta(linhas, filtros, coluna, valorDaColuna) : linhas),
    [linhas, filtros, coluna], // eslint-disable-line react-hooks/exhaustive-deps
  );
  const opcoes = useMemo(
    () =>
      opcoesProntas
        ? [
            ...opcoesProntas.map((o) => ({
              value: o.value,
              label: o.label,
              hint: o.contagem == null ? undefined : o.contagem.toLocaleString("pt-BR"),
            })),
            /* Faceta do servidor também pode zerar um valor marcado: ele fica, com 0. */
            ...(marcados ?? [])
              .filter((m) => !opcoesProntas.some((o) => o.value === m))
              .map((m) => ({ value: m, label: m, hint: "0" })),
          ]
        : opcoesDaColuna(daFaceta ?? [], valorDe ?? (() => null), marcados).map((o) => ({
            value: o.valor,
            label: o.valor,
            hint: String(o.contagem),
          })),
    // `valorDe` costuma ser uma arrow nova a cada render; a lista é o que importa.
    [daFaceta, opcoesProntas, marcados], // eslint-disable-line react-hooks/exhaustive-deps
  );

  const selecionados = useMemo(() => new Set(filtros[coluna] ?? []), [filtros, coluna]);
  const ativo = selecionados.size > 0;

  return (
    <MultiSelectFilter
      label={rotulo}
      pluralize={(n) => contar(n, "valor", "valores")}
      options={opcoes}
      selected={selecionados}
      onToggle={(valor) => onChange(alternarValorColuna(filtros, coluna, valor))}
      onClear={() => onChange(limparFiltroColuna(filtros, coluna))}
      searchPlaceholder={`Buscar em ${rotulo}…`}
      emptyLabel="Nenhum valor."
      align="start"
      contentClassName="w-60"
      trigger={
        <button
          type="button"
          aria-label={
            ativo
              ? `Filtro de ${rotulo}: ${contar(selecionados.size, "valor", "valores")}`
              : `Filtrar por ${rotulo}`
          }
          title={ativo ? `${rotulo}: ${Array.from(selecionados).join(", ")}` : `Filtrar por ${rotulo}`}
          /* O clique não pode subir: o `<th>` inteiro ordena a tabela. */
          onClick={(e) => e.stopPropagation()}
          className={cn(
            /* Alvo MAIOR no toque: a 20px o dedo erra entre o funil e o botão de ordenar, que é
               o vizinho imediato. No desktop, com mouse, 20px basta e mantém o cabeçalho enxuto. */
            "inline-flex h-7 w-7 shrink-0 items-center justify-center rounded transition-colors sm:h-5 sm:w-5",
            tom === "claro"
              ? ativo
                ? "bg-teal-500/20 text-teal-300"
                : "text-white/40 hover:bg-white/10 hover:text-white"
              : ativo
                ? "bg-teal-100 text-teal-700"
                : "text-slate-400 hover:bg-slate-100 hover:text-slate-700",
          )}
        >
          {/* Funil CHEIO quando filtra: o estado tem de ser legível de longe, varrendo o cabeçalho
              para descobrir por que a tabela está com menos linhas. */}
          <Filter className={cn("h-3 w-3", ativo && "fill-current")} />
        </button>
      }
    />
  );
}
