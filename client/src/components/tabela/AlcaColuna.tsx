import { useRef } from "react";
import { ArrowLeft, ArrowRight, Check, EyeOff, GripVertical, Lock, Paintbrush } from "lucide-react";

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { ATRIBUTO_COLUNA, type GradeColunas } from "@/hooks/useLarguraColunas";
import { cn } from "@/lib/utils";
import { CORES_DESTAQUE } from "@shared/tabelaColunas";

/** Distância (px) que separa "clique" (abre o menu) de "arraste" (move a coluna). */
const LIMIAR_ARRASTE = 5;
/** Faixa (px) junto à borda da grade que rola a tabela sozinha durante o arraste. */
const BORDA_ROLAGEM = 56;

/** O contêiner que rola a grade de lado (o `DATA_TABLE_SHELL`). */
function rolavelDe(el: HTMLElement): HTMLElement | null {
  for (let p = el.parentElement; p; p = p.parentElement) {
    const ox = getComputedStyle(p).overflowX;
    if (ox === "auto" || ox === "scroll") return p;
  }
  return null;
}

/**
 * **Alça da coluna** — aparece ao passar o mouse sobre o cabeçalho, à esquerda do rótulo.
 *
 * Dois gestos na MESMA peça, separados pela distância percorrida:
 *  - **arrastar** (mãozinha `grab` → `grabbing`) move a coluna. Uma linha teal mostra onde ela vai
 *    cair, um rótulo flutuante acompanha o cursor, a grade rola sozinha perto da borda e `Esc`
 *    cancela;
 *  - **clicar** abre o menu da coluna (destacar · mover · ocultar) — que também abre pelo botão
 *    direito em qualquer ponto do cabeçalho e pelo teclado (Enter na alça).
 *
 * ⚠️ O cabeçalho INTEIRO não é arrastável de propósito: clicar no rótulo ordena, e um rótulo que
 * também arrastasse transformaria toda ordenação num gesto ambíguo. Pelo mesmo motivo o puxador
 * de largura (na borda) e o funil seguem intocados.
 *
 * Fica fora do fluxo (`absolute`), então não entra no piso de largura que o `ColunaCabecalho` mede:
 * acrescentar a alça não alarga nenhuma coluna de nenhuma tabela. Some no toque (`sm:`): arrastar
 * disputaria com a rolagem lateral; no celular a arrumação é pelo botão "Colunas".
 */
export default function AlcaColuna({
  coluna,
  rotulo,
  grade,
  aberto,
  onAberto,
  tom = "claro",
}: {
  coluna: string;
  rotulo: string;
  grade: GradeColunas;
  aberto: boolean;
  onAberto: (v: boolean) => void;
  tom?: "claro" | "escuro";
}) {
  const movel = grade.podeMover(coluna);
  /* Fixa = congelada/identidade, ou desenhada fora do registro de larguras. */
  const fixa = !movel;
  const cor = grade.corDe(coluna);
  /** O último gesto foi arraste: o `click` que o navegador dispara depois não pode abrir o menu. */
  const arrastou = useRef(false);

  function iniciar(e: React.PointerEvent<HTMLButtonElement>) {
    if (!movel || e.button !== 0 || e.pointerType === "touch") return;
    /* `preventDefault` também impede o Radix de abrir o menu no pointerdown — quem decide entre
       menu e arraste é o soltar. */
    e.preventDefault();
    e.stopPropagation();
    arrastou.current = false;
    const th = e.currentTarget.closest("th");
    const linha = th?.parentElement;
    if (!th || !linha) return;
    const rolavel = rolavelDe(th);
    const x0 = e.clientX;
    const y0 = e.clientY;
    let x = x0;
    let y = y0;
    let ativo = false;
    let alvo: { coluna: string; lado: "antes" | "depois"; x: number } | null = null;
    let fantasma: HTMLDivElement | null = null;
    let indicador: HTMLDivElement | null = null;
    let quadro = 0;

    const calcularAlvo = () => {
      let r: typeof alvo = null;
      for (const el of Array.from(linha.children) as HTMLElement[]) {
        const k = el.getAttribute(ATRIBUTO_COLUNA);
        if (!k || !grade.podeMover(k)) continue;
        const caixa = el.getBoundingClientRect();
        if (x < caixa.left + caixa.width / 2) {
          r = { coluna: k, lado: "antes", x: caixa.left };
          break;
        }
        r = { coluna: k, lado: "depois", x: caixa.right };
      }
      return r;
    };

    const pintar = () => {
      if (!fantasma || !indicador) return;
      fantasma.style.transform = `translate(${x + 14}px, ${y + 10}px)`;
      alvo = calcularAlvo();
      const area = (rolavel ?? th.closest("table") ?? th).getBoundingClientRect();
      if (!alvo) {
        indicador.style.display = "none";
        return;
      }
      indicador.style.display = "block";
      indicador.style.left = `${Math.min(Math.max(alvo.x, area.left), area.right) - 1}px`;
      indicador.style.top = `${area.top}px`;
      indicador.style.height = `${area.height}px`;
    };

    const rolar = () => {
      if (rolavel) {
        const caixa = rolavel.getBoundingClientRect();
        const passo =
          x < caixa.left + BORDA_ROLAGEM
            ? -Math.ceil((caixa.left + BORDA_ROLAGEM - x) / 4)
            : x > caixa.right - BORDA_ROLAGEM
              ? Math.ceil((x - (caixa.right - BORDA_ROLAGEM)) / 4)
              : 0;
        if (passo) rolavel.scrollLeft += passo;
      }
      pintar();
      quadro = requestAnimationFrame(rolar);
    };

    const comecar = () => {
      ativo = true;
      arrastou.current = true;
      document.body.style.cursor = "grabbing";
      document.body.style.userSelect = "none";
      th.style.opacity = "0.55";
      fantasma = document.createElement("div");
      fantasma.textContent = rotulo;
      fantasma.className =
        "pointer-events-none fixed left-0 top-0 z-[200] rounded-md bg-slate-900 px-2.5 py-1 text-xs font-medium text-white shadow-lg ring-1 ring-teal-400";
      indicador = document.createElement("div");
      indicador.className = "pointer-events-none fixed z-[200] w-0.5 rounded-full bg-teal-500 shadow-[0_0_0_2px_rgba(20,184,166,0.25)]";
      document.body.append(fantasma, indicador);
      quadro = requestAnimationFrame(rolar);
    };

    const encerrar = (aplicar: boolean) => {
      window.removeEventListener("pointermove", mover);
      window.removeEventListener("pointerup", soltar);
      window.removeEventListener("pointercancel", cancelar);
      window.removeEventListener("keydown", tecla);
      cancelAnimationFrame(quadro);
      fantasma?.remove();
      indicador?.remove();
      th.style.removeProperty("opacity");
      document.body.style.removeProperty("cursor");
      document.body.style.removeProperty("user-select");
      if (!ativo) {
        onAberto(true);
        return;
      }
      if (aplicar && alvo && alvo.coluna !== coluna) grade.mover(coluna, alvo.coluna, alvo.lado);
    };
    const mover = (ev: PointerEvent) => {
      x = ev.clientX;
      y = ev.clientY;
      if (!ativo && Math.hypot(x - x0, y - y0) < LIMIAR_ARRASTE) return;
      if (!ativo) comecar();
    };
    const soltar = () => encerrar(true);
    const cancelar = () => encerrar(false);
    const tecla = (ev: KeyboardEvent) => {
      if (ev.key === "Escape") encerrar(false);
    };
    window.addEventListener("pointermove", mover);
    window.addEventListener("pointerup", soltar);
    window.addEventListener("pointercancel", cancelar);
    window.addEventListener("keydown", tecla);
  }

  const escuro = tom === "escuro";

  return (
    <DropdownMenu open={aberto} onOpenChange={onAberto} modal={false}>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          aria-label={`Coluna ${rotulo}: arrastar para mover ou abrir opções`}
          title={movel ? "Arraste para mover · clique para opções" : "Opções da coluna"}
          onPointerDown={iniciar}
          onClick={(e) => {
            /* Clique de teclado (Enter/Espaço) chega aqui sem pointerdown; o do mouse já foi
               tratado no soltar. */
            if (e.detail === 0) return;
            e.preventDefault();
          }}
          className={cn(
            "absolute -left-2 top-1/2 z-10 hidden h-6 w-4 -translate-y-1/2 items-center justify-center rounded-sm sm:flex",
            "opacity-0 transition-opacity group-hover/cab:opacity-100 focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-400",
            aberto && "opacity-100",
            movel ? "cursor-grab active:cursor-grabbing" : "cursor-pointer",
            escuro ? "text-slate-500 hover:bg-slate-200 hover:text-slate-800" : "text-slate-400 hover:bg-slate-700 hover:text-white",
          )}
        >
          {movel ? <GripVertical className="h-3.5 w-3.5" /> : <Lock className="h-3 w-3" />}
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" sideOffset={6} className="w-60" onCloseAutoFocus={(e) => e.preventDefault()}>
        <DropdownMenuLabel className="truncate text-xs text-muted-foreground">{rotulo}</DropdownMenuLabel>
        <DropdownMenuLabel className="flex items-center gap-1.5 pb-1 pt-0 text-xs font-medium">
          <Paintbrush className="h-3.5 w-3.5" /> Destacar coluna
        </DropdownMenuLabel>
        <div className="flex items-center gap-1 px-2 pb-1.5">
          {CORES_DESTAQUE.map((c) => (
            <DropdownMenuItem
              key={c.id}
              onSelect={() => grade.destacar(coluna, cor === c.id ? null : c.id)}
              className="h-7 w-7 justify-center rounded-md p-0"
              aria-label={cor === c.id ? `Tirar destaque ${c.rotulo}` : `Destacar em ${c.rotulo}`}
              title={c.rotulo}
            >
              <span
                className={cn("flex h-5 w-5 items-center justify-center rounded-full ring-1 ring-black/10", cor === c.id && "ring-2 ring-slate-900 dark:ring-white")}
                style={{ backgroundColor: c.amostra }}
              >
                {cor === c.id && <Check className="h-3 w-3 text-slate-900" />}
              </span>
            </DropdownMenuItem>
          ))}
          {cor && (
            <DropdownMenuItem onSelect={() => grade.destacar(coluna, null)} className="ml-auto h-7 px-2 text-xs text-muted-foreground">
              Tirar
            </DropdownMenuItem>
          )}
        </div>
        <DropdownMenuSeparator />
        <DropdownMenuItem disabled={!movel || !grade.temVizinha(coluna, -1)} onSelect={() => grade.moverPasso(coluna, -1)} className="text-xs">
          <ArrowLeft className="h-3.5 w-3.5" /> Mover para a esquerda
        </DropdownMenuItem>
        <DropdownMenuItem disabled={!movel || !grade.temVizinha(coluna, 1)} onSelect={() => grade.moverPasso(coluna, 1)} className="text-xs">
          <ArrowRight className="h-3.5 w-3.5" /> Mover para a direita
        </DropdownMenuItem>
        <DropdownMenuItem disabled={fixa} onSelect={() => grade.ocultar(coluna)} className="text-xs">
          <EyeOff className="h-3.5 w-3.5" /> Ocultar coluna
        </DropdownMenuItem>
        {fixa && (
          <p className="px-2 pb-1.5 pt-1 text-[11px] leading-snug text-muted-foreground">
            Coluna fixa: identifica a linha, então não se move nem se oculta.
          </p>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
