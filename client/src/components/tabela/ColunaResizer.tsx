import { cn } from "@/lib/utils";
import type { ArrasteColuna } from "@/hooks/useLarguraColunas";

/**
 * **Puxador de largura** na borda direita do cabeçalho — o alvo que o operador arrasta para
 * esticar ou encolher a coluna, como no Excel.
 *
 * Vive DENTRO do `<th>` (que precisa ser `relative`), colado na borda direita. A faixa clicável é
 * mais larga do que a linha que aparece: 9px de alvo para ~2px de traço visível. É de propósito —
 * mirar numa borda de 2px com o mouse é a diferença entre "funciona" e "às vezes pega".
 *
 * ⚠️ **Não existe no mobile** (`hidden sm:flex`): numa tela de toque, uma faixa de 9px com
 * `touch-none` na borda de cada coluna intercepta justamente o gesto de **rolar a tabela para o
 * lado**, que é como se navega uma grade larga no celular. Ajustar largura no dedo não é caso de
 * uso; atrapalhar a rolagem seria.
 *
 * Três formas de usar a mesma coluna, porque nem todo mundo arrasta:
 *  • **arrastar** — o gesto principal;
 *  • **duplo clique** — devolve a coluna à largura padrão (o "auto-ajuste" do Excel, na versão que
 *    faz sentido aqui: o padrão já foi dimensionado para o conteúdo daquela coluna);
 *  • **setas ← →** com o puxador focado — ajuste fino de 16px, e o único caminho para quem navega
 *    por teclado. Por isso o elemento é focável e tem `role="separator"` com `aria-orientation`.
 */
export interface ColunaResizerProps {
  coluna: string;
  /** Rótulo da coluna — entra no `aria-label` ("Redimensionar coluna Custo"). */
  rotulo: string;
  arraste: ArrasteColuna;
  /** Claro por padrão (cabeçalho escuro). `escuro` para cabeçalhos claros. */
  tom?: "claro" | "escuro";
  className?: string;
}

const PASSO_TECLADO = 16;

export default function ColunaResizer({
  coluna,
  rotulo,
  arraste,
  tom = "claro",
  className,
}: ColunaResizerProps) {
  return (
    <span
      role="separator"
      aria-orientation="vertical"
      aria-label={`Redimensionar coluna ${rotulo}`}
      tabIndex={0}
      onPointerDown={(e) => arraste.iniciar(coluna, e)}
      onDoubleClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
        arraste.restaurarColuna(coluna);
      }}
      onKeyDown={(e) => {
        if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
        e.preventDefault();
        e.stopPropagation();
        arraste.ajustar(coluna, e.key === "ArrowRight" ? PASSO_TECLADO : -PASSO_TECLADO);
      }}
      /* `select-none` evita que arrastar rápido comece a selecionar o texto das células. O
         `touch-none` fica por garantia em telas híbridas (notebook com toque), onde o puxador
         existe — no celular ele nem é renderizado. */
      className={cn(
        "group absolute right-0 top-0 z-10 hidden h-full w-[9px] translate-x-1/2 cursor-col-resize touch-none select-none items-center justify-center sm:flex",
        "focus-visible:outline-none",
        className,
      )}
      title={`Arraste para ajustar · duplo clique volta ao padrão`}
    >
      {/* O traço só ganha cor no hover/foco — em repouso a tabela não precisa de mais uma linha
          vertical concorrendo com a borda das células. */}
      <span
        aria-hidden
        className={cn(
          "h-[60%] w-[2px] rounded-full transition-colors",
          tom === "claro"
            ? "bg-white/0 group-hover:bg-white/50 group-focus-visible:bg-teal-400"
            : "bg-slate-300/0 group-hover:bg-slate-400 group-focus-visible:bg-teal-500",
        )}
      />
    </span>
  );
}
