import { useEffect, useRef, useState, type ReactNode } from "react";
import { ArrowLeft } from "lucide-react";

import { RankingTVChip } from "@/components/RankingTV";
import { cn } from "@/lib/utils";

/**
 * **Tema dos painéis Modo TV** (out/2026) — fonte ÚNICA do visual de telão, no princípio
 * **calmo por padrão, cor só na exceção** (padrão de status page / central de monitoramento): com
 * tudo normal a tela é neutra e repousante; a única cor quente é a exceção, então ela não precisa
 * gritar. Nada pisca, exceto a BORDA do que está em alerta (pedido do negócio).
 *
 * Nasceu no Monitoramento (Administração) e foi extraído quando o 2º painel (Layouts Integração)
 * adotou o mesmo visual — painel TV novo usa estas peças em vez de copiar cores e animações.
 * Os painéis de ranking (Superestocados/Rupturas) ainda usam o `RankingTV` antigo.
 */

export type TemaTV = "escuro" | "claro";

/** Status genérico de um item no telão. Cada painel mapeia o seu domínio para estes quatro. */
export type StatusTV = "ok" | "atencao" | "falha" | "neutro";

export type TokensStatusTV = {
  /** Ponto de status. */
  ponto: string;
  /** Texto do status (Parado, Atrasada…). */
  texto: string;
  /** Card: borda + tinta de fundo. */
  card: string;
  /** Ícone do card. */
  icone: string;
  /** Barra de progresso (quando o painel tem). */
  barra: string;
  /** Círculo atrás do ícone (formato dos cards da tela, no Claro); vazio = sem círculo. */
  bolha: string;
};

export type TokensTV = {
  rotulo: string;
  pagina: string;
  superficie: string;
  forte: string;
  suave: string;
  fraco: string;
  /** Trilho da barra de progresso. */
  trilho: string;
  status: Record<StatusTV, TokensStatusTV>;
  geralOk: string;
  geralIncidente: string;
  geralVelho: string;
  /** Faixa de incidentes: mesma tinta do card em falha. */
  incidentes: string;
};

export const TEMAS_TV: Record<TemaTV, TokensTV> = {
  escuro: {
    rotulo: "Escuro",
    pagina: "bg-[#0F172A] text-slate-100",
    superficie: "border-white/[0.07] bg-[#152033]",
    forte: "text-slate-100",
    suave: "text-slate-400",
    fraco: "text-slate-500",
    trilho: "bg-white/[0.08]",
    status: {
      ok: {
        ponto: "bg-emerald-400",
        texto: "text-emerald-300",
        /* Contorno azul-aço da marca: o card ativo se distingue do fundo sem ganhar cor de status. */
        card: "border-[#60A4BE]/40 shadow-[0_0_0_1px_rgba(96,164,190,0.08)]",
        icone: "text-emerald-400/80",
        barra: "bg-emerald-400/80",
        bolha: "",
      },
      atencao: {
        ponto: "bg-amber-300",
        texto: "text-amber-200",
        card: "border-amber-300/30 bg-amber-300/[0.06]",
        icone: "text-amber-300",
        barra: "bg-amber-300",
        bolha: "",
      },
      falha: {
        ponto: "bg-rose-400",
        texto: "text-rose-300",
        card: "border-rose-400/40 bg-rose-500/[0.09]",
        icone: "text-rose-300",
        barra: "bg-rose-400",
        bolha: "",
      },
      neutro: {
        ponto: "bg-slate-500",
        texto: "text-slate-400",
        card: "border-dashed border-slate-500/50",
        icone: "text-slate-500",
        barra: "bg-slate-500",
        bolha: "",
      },
    },
    geralOk: "border-emerald-400/25 bg-emerald-400/10 text-emerald-200",
    geralIncidente: "border-rose-400/30 bg-rose-500/10 text-rose-200",
    geralVelho: "border-amber-300/30 bg-amber-300/10 text-amber-200",
    incidentes: "border-rose-400/40 border-l-rose-400 bg-rose-500/[0.09]",
  },
  /* Claro na paleta da MARCA (navy #304296 + azul-aço #60A4BE), em valores fixos: os tokens
     --brand do portal mudam no tema escuro dele, e o telão não pode depender disso. */
  claro: {
    rotulo: "Claro",
    pagina: "bg-white text-[#1B2550]",
    superficie: "border-[#304296]/20 shadow-[0_1px_3px_rgba(48,66,150,0.10)]",
    forte: "text-[#1B2550]",
    suave: "text-[#304296]/75",
    fraco: "text-slate-500",
    trilho: "bg-[#304296]/10",
    /* Formato dos cards da tela do portal (pedido do negócio): faixa colorida à esquerda, ícone num
       círculo, e o OK no azul-claro da marca em vez do verde. A exceção segue nas cores quentes. */
    status: {
      ok: {
        ponto: "bg-[#60A4BE]",
        texto: "text-[#304296]",
        card: "border-l-4 border-l-[#60A4BE] bg-[#60A4BE]/[0.10]",
        icone: "text-[#304296]",
        barra: "bg-[#60A4BE]",
        bolha: "bg-[#60A4BE]/20 p-[0.55vh]",
      },
      atencao: {
        ponto: "bg-amber-500",
        texto: "text-amber-700",
        card: "border-amber-200 border-l-4 border-l-amber-500 bg-amber-50",
        icone: "text-amber-600",
        barra: "bg-amber-500",
        bolha: "bg-amber-100 p-[0.55vh]",
      },
      falha: {
        ponto: "bg-rose-500",
        texto: "text-rose-700",
        card: "border-rose-200 border-l-4 border-l-rose-500 bg-rose-50",
        icone: "text-rose-600",
        barra: "bg-rose-500",
        bolha: "bg-rose-100 p-[0.55vh]",
      },
      neutro: {
        ponto: "bg-slate-400",
        texto: "text-slate-500",
        card: "border-dashed border-slate-300 border-l-4 border-l-slate-400 bg-slate-50",
        icone: "text-slate-500",
        barra: "bg-slate-400",
        bolha: "bg-slate-100 p-[0.55vh]",
      },
    },
    geralOk: "border-emerald-200 bg-emerald-50 text-emerald-800",
    geralIncidente: "border-rose-200 bg-rose-50 text-rose-800",
    geralVelho: "border-amber-200 bg-amber-50 text-amber-800",
    incidentes: "border-rose-200 border-l-rose-500 bg-rose-50 shadow-sm",
  },
};

/** Tema da querystring (`?cores=claro`); qualquer outro valor, inclusive os antigos, é o escuro. */
export function lerTemaTV(search: string): TemaTV {
  return new URLSearchParams(search).get("cores") === "claro" ? "claro" : "escuro";
}

/** Tamanho que cabe no telão e encolhe no celular (mesma ideia do RankingTV). */
export const fs = (vh: number, vw: number, min: number, max: number) =>
  `clamp(${min}px, min(${vh}vh, ${vw}vw), ${max}px)`;

/**
 * Movimento — só o necessário e devagar; `prefers-reduced-motion` desliga tudo.
 * - `tv-sinal` / `tv-pacote`: ícones vivos (antena acendendo, pacote atravessando o link);
 * - `tv-respira`: ponto de incidente (3 s, sem piscar);
 * - `tv-borda`: só a BORDA do que está em alerta pisca (pedido do negócio) — o fundo segue calmo.
 */
const ESTILO_ANIMACOES = `
@keyframes tv-sinal { 0%, 100% { opacity: 0.18 } 25%, 55% { opacity: 1 } }
@keyframes tv-pacote {
  0% { transform: translateX(0); opacity: 0 }
  15%, 85% { opacity: 1 }
  100% { transform: translateX(22px); opacity: 0 }
}
@keyframes tv-respira { 0%, 100% { opacity: 1 } 50% { opacity: 0.35 } }
@keyframes tv-borda { 0%, 100% { border-color: rgb(244 63 94 / 0.95) } 50% { border-color: rgb(244 63 94 / 0.2) } }
@keyframes tv-borda-laranja { 0%, 100% { border-color: rgb(249 115 22 / 0.95) } 50% { border-color: rgb(249 115 22 / 0.25) } }
@keyframes tv-borda-verde { 0%, 100% { border-color: rgb(16 185 129 / 0.95) } 50% { border-color: rgb(16 185 129 / 0.25) } }
@keyframes tv-pulso { 0%, 100% { opacity: 1 } 50% { opacity: 0.45 } }
.tv-sinal { animation: tv-sinal 2.4s ease-in-out infinite; }
.tv-pacote { animation: tv-pacote 1.8s ease-in-out infinite; }
.tv-respira { animation: tv-respira 3s ease-in-out infinite; }
.tv-borda { animation: tv-borda 1.6s ease-in-out infinite; }
.tv-borda-laranja { animation: tv-borda-laranja 2s ease-in-out infinite; }
.tv-borda-verde { animation: tv-borda-verde 2s ease-in-out infinite; }
.tv-pulso { animation: tv-pulso 2s ease-in-out infinite; }
@media (prefers-reduced-motion: reduce) {
  .tv-sinal, .tv-pacote, .tv-respira, .tv-borda, .tv-borda-laranja, .tv-borda-verde, .tv-pulso { animation: none; opacity: 1; }
}
`;

/** Classe da borda grossa piscante do card/faixa em alerta. */
export const BORDA_ALERTA_TV = "tv-borda border-4 border-solid";

/** Destaque de PRIORIDADE (não de falha): borda laranja grossa pulsando, mais lenta que a do alerta. */
export const BORDA_PRIORIDADE_TV = "tv-borda-laranja border-4 border-solid";

/** Item CONCLUÍDO (ex.: arquivo já recebido pelo cliente): borda verde grossa pulsando, no ritmo da laranja. */
export const BORDA_RECEBIDO_TV = "tv-borda-verde border-4 border-solid";

/** Barra de tempo do item prioritário: laranja pulsando, no mesmo ritmo da borda. */
export const BARRA_PRIORIDADE_TV = "tv-pulso bg-orange-500";

const DERIVA: Array<[number, number]> = [
  [0, 0],
  [2, 1],
  [1, -2],
  [-2, 1],
  [-1, -1],
];

/**
 * Casca da página: tema, animações e a **deriva** anti-marcação de tela (a página inteira desliza
 * poucos pixels a cada 4 min — TV ligada 24 h).
 */
export function PaginaTV({ t, children }: { t: TokensTV; children: ReactNode }) {
  const [deriva, setDeriva] = useState(0);
  useEffect(() => {
    const id = setInterval(() => setDeriva((d) => (d + 1) % DERIVA.length), 4 * 60_000);
    return () => clearInterval(id);
  }, []);
  const [dx, dy] = DERIVA[deriva];
  return (
    <div className={cn("h-dvh w-full overflow-hidden", t.pagina)}>
      <style>{ESTILO_ANIMACOES}</style>
      <div
        className="flex h-full flex-col transition-transform duration-[3000ms]"
        style={{ transform: `translate(${dx}px, ${dy}px)` }}
      >
        {children}
      </div>
    </div>
  );
}

/**
 * Barra de controles do topo que SOME após 6 s sem mouse/teclado (comportamento do RankingTV),
 * com "Sair do modo TV", os controles próprios do painel e a escolha do tema. Sempre escura: é
 * sobreposição passageira, não conteúdo.
 *
 * `embedded` = painel dentro do player do Monitor TV: a barra não é desenhada (o player tem a
 * sua, e o "Sair" daqui tiraria a TV da playlist) — igual ao `embedded` do RankingTV.
 */
export function BarraControlesTV({
  onSair,
  tema,
  onTema,
  embedded = false,
  children,
}: {
  onSair: () => void;
  tema: TemaTV;
  onTema: (t: TemaTV) => void;
  embedded?: boolean;
  children?: ReactNode;
}) {
  if (embedded) return null;
  return (
    <BarraVisivel onSair={onSair} tema={tema} onTema={onTema}>
      {children}
    </BarraVisivel>
  );
}

function BarraVisivel({
  onSair,
  tema,
  onTema,
  children,
}: {
  onSair: () => void;
  tema: TemaTV;
  onTema: (t: TemaTV) => void;
  children?: ReactNode;
}) {
  const [visivel, setVisivel] = useState(true);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    const acordar = () => {
      setVisivel(true);
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => setVisivel(false), 6000);
    };
    acordar();
    window.addEventListener("mousemove", acordar);
    window.addEventListener("keydown", acordar);
    return () => {
      window.removeEventListener("mousemove", acordar);
      window.removeEventListener("keydown", acordar);
      if (timer.current) clearTimeout(timer.current);
    };
  }, []);
  return (
    <div
      className={cn(
        "fixed inset-x-0 top-0 z-20 flex flex-wrap items-center justify-between gap-3 bg-slate-900/90 px-4 py-2 backdrop-blur transition-opacity duration-500 sm:px-8",
        visivel ? "opacity-100" : "pointer-events-none opacity-0",
      )}
    >
      <button
        onClick={onSair}
        className="flex items-center gap-1.5 rounded-lg px-2 py-1 text-sm text-slate-300 hover:bg-slate-800"
      >
        <ArrowLeft className="h-4 w-4" /> Sair do modo TV
      </button>
      <div className="flex flex-wrap items-center gap-2">
        {children && (
          <>
            {children}
            <span className="mx-1 h-4 w-px bg-slate-700" />
          </>
        )}
        {(Object.keys(TEMAS_TV) as TemaTV[]).map((c) => (
          <RankingTVChip key={c} ativo={tema === c} onClick={() => onTema(c)}>
            {TEMAS_TV[c].rotulo}
          </RankingTVChip>
        ))}
      </div>
    </div>
  );
}

export function PontoTV({
  classe,
  respira,
  tamanho,
}: {
  classe: string;
  respira?: boolean;
  tamanho?: string;
}) {
  const t = tamanho ?? fs(1, 1.2, 8, 18);
  return (
    <span
      className={cn("inline-block shrink-0 rounded-full", classe, respira && "tv-respira")}
      style={{ width: t, height: t }}
    />
  );
}

/** Selo de status geral no idioma de status page (ou "dados desatualizados", que tem prioridade). */
export function StatusGeralTV({
  t,
  incidentes,
  textoOk,
  textoIncidente,
  desatualizadoHa,
}: {
  t: TokensTV;
  incidentes: number;
  textoOk: string;
  textoIncidente: string;
  /** Texto da duração ("5 min") quando o dado está velho; `null` = em dia. */
  desatualizadoHa: string | null;
}) {
  const classe = desatualizadoHa ? t.geralVelho : incidentes ? t.geralIncidente : t.geralOk;
  return (
    <span
      className={cn(
        "inline-flex items-center gap-[0.6vw] rounded-full border px-[1.1vw] py-[0.6vh] font-medium",
        classe,
      )}
      style={{ fontSize: fs(1.7, 2.1, 12, 32) }}
    >
      <PontoTV
        classe={
          desatualizadoHa ? "bg-amber-300" : incidentes ? t.status.falha.ponto : t.status.ok.ponto
        }
        respira={!desatualizadoHa && incidentes > 0}
      />
      {desatualizadoHa
        ? `Dados desatualizados há ${desatualizadoHa}`
        : incidentes
          ? textoIncidente
          : textoOk}
    </span>
  );
}

/** Título do cabeçalho: sobrelinha (módulo) + título + subtítulo. */
export function TituloTV({
  t,
  sobre,
  titulo,
  sub,
}: {
  t: TokensTV;
  sobre: string;
  titulo: string;
  sub?: string;
}) {
  return (
    <div className="min-w-0">
      <p
        className={cn("font-semibold uppercase tracking-[0.18em]", t.fraco)}
        style={{ fontSize: fs(1.3, 1.6, 10, 22) }}
      >
        {sobre}
      </p>
      <h1
        className={cn("font-semibold leading-tight", t.forte)}
        style={{ fontSize: fs(3, 3.6, 20, 56) }}
      >
        {titulo}
      </h1>
      {sub && (
        <p className={t.suave} style={{ fontSize: fs(1.5, 1.9, 11, 28) }}>
          {sub}
        </p>
      )}
    </div>
  );
}

export type LinhaIncidenteTV = {
  chave: string;
  nome: string;
  /** Contexto discreto (host, pasta…), escondido no celular. */
  detalhe?: string;
  /** Destaque na cor do alerta (Parado, Atrasada…). */
  texto: string;
  /** À direita: "desde 28/10 14:30 · 2 h". */
  quando: string;
};

/**
 * Faixa dos incidentes em aberto — só existe quando há algo. Mesma tinta do card em falha e a
 * BORDA grossa piscando (pedido do negócio); a ordem é do painel (o mais urgente primeiro).
 */
export function PainelIncidentesTV({
  t,
  titulo,
  linhas,
  max = 4,
}: {
  t: TokensTV;
  titulo: string;
  linhas: LinhaIncidenteTV[];
  max?: number;
}) {
  const s = t.status.falha;
  return (
    <section
      className={cn(
        "tv-borda shrink-0 rounded-xl border-4 border-l-8 px-[1.2vw] py-[1vh]",
        t.incidentes,
      )}
    >
      <p
        className={cn("mb-[0.6vh] font-semibold uppercase tracking-[0.12em]", s.texto)}
        style={{ fontSize: fs(1.4, 1.8, 11, 26) }}
      >
        {titulo}
      </p>
      <ul className="space-y-[0.4vh]" style={{ fontSize: fs(1.8, 2.2, 12, 34) }}>
        {linhas.slice(0, max).map((l) => (
          <li key={l.chave} className="flex min-w-0 items-center gap-[0.8vw]">
            <PontoTV classe={s.ponto} respira />
            <span className={cn("min-w-0 truncate font-medium", t.forte)}>{l.nome}</span>
            {l.detalhe && (
              <span className={cn("hidden shrink-0 sm:inline", t.fraco)}>{l.detalhe}</span>
            )}
            <span className={cn("shrink-0 font-semibold", s.texto)}>{l.texto}</span>
            <span className={cn("ml-auto shrink-0 tabular-nums", t.suave)}>{l.quando}</span>
          </li>
        ))}
      </ul>
      {linhas.length > max && (
        <p className={cn("mt-[0.4vh]", t.fraco)} style={{ fontSize: fs(1.4, 1.8, 11, 26) }}>
          e mais {linhas.length - max}
        </p>
      )}
    </section>
  );
}
