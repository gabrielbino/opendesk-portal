import { useLayoutEffect, useRef, useState } from "react";
import SortableHeader, { ATRIBUTO_ROTULO } from "@/components/SortableHeader";
import ColunaFiltro, { type FonteDoFiltro } from "./ColunaFiltro";
import AlcaColuna from "./AlcaColuna";
import ColunaResizer from "./ColunaResizer";
import { cn } from "@/lib/utils";
import type { ArrasteColuna, GradeColunas } from "@/hooks/useLarguraColunas";
import type { FiltroColunas } from "@shared/tabelaColunas";

/**
 * Conteúdo padrão de um `<th>` no "modo Excel": **ordenar · filtrar · redimensionar**, na ordem em
 * que se usa.
 *
 * Existe para a adoção numa tabela nova custar UMA linha por coluna. Sem ele, cada `<th>` de cada
 * painel repetiria o mesmo bloco de wrapper `relative` + `SortableHeader` + `ColunaFiltro` +
 * `ColunaResizer` — doze linhas que iriam divergindo entre painéis com o tempo (foi o que aconteceu
 * com as tabelas antes do `dataTable.ts`).
 *
 * Uso (o `<th>` só precisa das props de largura — ver `propsDaColuna` no hook):
 *
 *     <th {...col.propsDaColuna("custo")} className="sticky top-0 …">
 *       <ColunaCabecalho
 *         coluna="custo" rotulo="Custo" align="right" arraste={col.arraste}
 *         ordem={{ ativa: ordem?.key === "custo", direcao: ordem?.dir ?? "asc", onOrdenar }}
 *         filtro={{ linhas: todas, valorDe: (l) => texto(l, "custo"), filtros, onChange }}
 *       />
 *     </th>
 *
 * ⚠️ **Não acrescente `relative` ao `<th>`.** Este componente já traz o seu próprio wrapper
 * posicionado, e `relative` + `sticky` na mesma classe é conflito de `position`: o `twMerge` do
 * `cn()` fica com o último e **mata o congelamento** da coluna. Foi assim que 26 cabeçalhos
 * perderam o sticky em set/2026 — há trava em `server/tabelaColunas.test.ts`.
 *
 * `ordem` e `filtro` são **opcionais**: coluna que não ordena (ações, seleção) ou que não faz
 * sentido filtrar simplesmente não passa aquele pedaço.
 */
export interface ColunaCabecalhoProps<T> {
  coluna: string;
  rotulo: string;
  /** Alinhamento do conteúdo — texto à esquerda, número à direita (padrão de planilha). */
  align?: "left" | "right" | "center";
  arraste?: ArrasteColuna;
  /** Ordenação: omita para coluna que não ordena. */
  ordem?: {
    ativa: boolean;
    direcao: "asc" | "desc";
    onOrdenar: () => void;
  };
  /** Filtro por valor: omita onde não faz sentido. Opções das linhas (`linhas`+`valorDe`) ou
   *  prontas do servidor (`opcoes`) — ver `ColunaFiltro`. */
  filtro?: FonteDoFiltro<T> & {
    filtros: FiltroColunas;
    onChange: (filtros: FiltroColunas) => void;
  };
  /** Claro = cabeçalho escuro (padrão do projeto); escuro = cabeçalho claro. */
  tom?: "claro" | "escuro";
  /**
   * Arrumação das colunas (`useLarguraColunas().grade`): liga a ALÇA de arrastar à esquerda do
   * rótulo e o menu da coluna (destacar · mover · ocultar), que também abre pelo botão direito.
   * Omita em coluna que a tabela desenha fora do registro.
   */
  grade?: GradeColunas;
}

const px = (v: string) => parseFloat(v) || 0;

/**
 * Largura que o cabeçalho PRECISA para aparecer inteiro: os filhos no fluxo (botão de ordenar,
 * funil) + espaçamentos + o que falta ao rótulo truncado + o padding do `<th>`.
 *
 * Mede pelo DOM (e não por estimativa de caracteres) porque fonte, peso e ícones variam por tabela.
 * O que falta ao rótulo é `scrollWidth − clientWidth` do próprio rótulo: com ele truncado, os
 * filhos já estão encolhidos, e é essa diferença que diz quanto a coluna tem de crescer.
 */
function larguraNecessaria(wrapper: HTMLElement, th: HTMLElement): number {
  const w = getComputedStyle(wrapper);
  const filhos = Array.from(wrapper.children).filter(
    (c) => getComputedStyle(c).position !== "absolute",
  ) as HTMLElement[];
  let total = px(w.paddingLeft) + px(w.paddingRight) + px(w.columnGap) * Math.max(0, filhos.length - 1);
  for (const f of filhos) total += f.getBoundingClientRect().width;
  const rotulo = wrapper.querySelector<HTMLElement>(`[${ATRIBUTO_ROTULO}]`);
  if (rotulo) total += Math.max(0, rotulo.scrollWidth - rotulo.clientWidth);
  const t = getComputedStyle(th);
  total += px(t.paddingLeft) + px(t.paddingRight) + px(t.borderLeftWidth) + px(t.borderRightWidth);
  return Math.ceil(total) + 1;
}

export default function ColunaCabecalho<T>({
  coluna,
  rotulo,
  align = "left",
  arraste,
  ordem,
  filtro,
  tom = "claro",
  grade,
}: ColunaCabecalhoProps<T>) {
  const ref = useRef<HTMLDivElement>(null);
  const [menuAberto, setMenuAberto] = useState(false);
  const registrarPiso = arraste?.registrarPiso;

  /**
   * **A coluna nunca fica mais estreita que o próprio cabeçalho** (out/2026).
   *
   * A largura das colunas é TRAVADA (padrão do painel ou arrastada pelo operador), e o cabeçalho
   * não cabia nela: "Mês at." quebrava em duas linhas, o "−5" perdia o sinal e, ao ordenar,
   * o rótulo invadia a coluna vizinha. Agora o cabeçalho mede quanto precisa e registra como piso;
   * o hook usa `max(largura, piso)` e o arraste também não desce abaixo dele.
   */
  useLayoutEffect(() => {
    const wrapper = ref.current;
    const th = wrapper?.closest("th");
    if (!wrapper || !th || !registrarPiso) return;
    let vivo = true;
    const medir = () => vivo && registrarPiso(coluna, larguraNecessaria(wrapper, th));
    medir();
    /* A fonte da web pode chegar depois do 1º desenho e mudar a largura do texto. */
    document.fonts?.ready.then(medir).catch(() => undefined);
    return () => {
      vivo = false;
    };
  }, [coluna, rotulo, registrarPiso, ordem != null, filtro != null]);

  return (
    /* `pr-1.5` reserva o espaço do puxador, que fica na borda — sem isso ele cobre a última letra
       do rótulo nas colunas estreitas. */
    <div
      ref={ref}
      onContextMenu={
        grade
          ? (e) => {
              e.preventDefault();
              setMenuAberto(true);
            }
          : undefined
      }
      className={cn(
        "group/cab relative flex items-center gap-1 pr-1.5",
        align === "right" ? "justify-end" : align === "center" ? "justify-center" : "justify-start",
      )}
    >
      {ordem ? (
        <SortableHeader
          label={rotulo}
          active={ordem.ativa}
          direction={ordem.direcao}
          onSort={ordem.onOrdenar}
          align={align}
        />
      ) : (
        <span {...{ [ATRIBUTO_ROTULO]: "" }} className="min-w-0 truncate whitespace-nowrap" title={rotulo}>
          {rotulo}
        </span>
      )}
      {filtro && (
        <ColunaFiltro<T> {...filtro} coluna={coluna} rotulo={rotulo} tom={tom} />
      )}
      {arraste && <ColunaResizer coluna={coluna} rotulo={rotulo} arraste={arraste} tom={tom} />}
      {grade && (
        <AlcaColuna coluna={coluna} rotulo={rotulo} grade={grade} aberto={menuAberto} onAberto={setMenuAberto} tom={tom} />
      )}
    </div>
  );
}
