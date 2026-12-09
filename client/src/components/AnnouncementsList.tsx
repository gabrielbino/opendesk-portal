import { useState } from "react";
import { AlertCircle, AlertTriangle, CheckCircle, ChevronRight, Info, type LucideIcon } from "lucide-react";

import { cn } from "@/lib/utils";
import { trpc } from "@/lib/trpc";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

export type AnnouncementType = "info" | "warning" | "success" | "error";

/** Forma mínima de um comunicado consumida pela UI (desacoplada do schema do servidor). */
export interface AnnouncementLike {
  id?: number | string;
  title: string;
  content?: string | null;
  type: string;
  createdAt?: number | null;
  /**
   * O usuário DA SESSÃO já abriu este aviso? Ausente = tratado como lido.
   *
   * O padrão é "lido" de propósito: quem renderiza a lista sem saber de leitura (uma prévia, uma
   * tela administrativa) não deve herdar uma tela piscando.
   */
  lido?: boolean;
}

interface AnnouncementStyle {
  Icon: LucideIcon;
  icon: string; // cor do ícone
  borderL: string; // borda-esquerda de acento
  bg: string; // fundo sutil
  ring: string; // anel de FOCO (teclado) — na cor do tipo, nunca o `--ring` escuro da marca
  dot: string; // ponto pulsante de não lido
}

/**
 * Fonte ÚNICA de estilo por tipo de comunicado (ícone + cores). Use SEMPRE isto — não recrie o
 * switch de cores/ícone em cada painel. Consumido pela lista, pelo modal e por quem mais precisar.
 */
const STYLES: Record<AnnouncementType, AnnouncementStyle> = {
  info: { Icon: Info, icon: "text-blue-700", borderL: "border-l-blue-500", bg: "bg-blue-50", ring: "ring-blue-400/70", dot: "bg-blue-500" },
  warning: { Icon: AlertTriangle, icon: "text-amber-500", borderL: "border-l-amber-500", bg: "bg-amber-50", ring: "ring-amber-400/70", dot: "bg-amber-500" },
  success: { Icon: CheckCircle, icon: "text-emerald-700", borderL: "border-l-emerald-500", bg: "bg-emerald-50", ring: "ring-emerald-400/70", dot: "bg-emerald-500" },
  error: { Icon: AlertCircle, icon: "text-red-600", borderL: "border-l-red-500", bg: "bg-red-50", ring: "ring-red-400/70", dot: "bg-red-500" },
};

export function announcementStyle(type: string): AnnouncementStyle {
  return STYLES[type as AnnouncementType] ?? STYLES.info;
}

function formatarData(ms?: number | null): string | null {
  if (!ms) return null;
  return new Date(ms).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric" });
}

/** Modal que expande UM comunicado: mantém o acento de cor do tipo e mostra o conteúdo completo. */
function AnnouncementDialog({
  item,
  open,
  onOpenChange,
}: {
  item: AnnouncementLike | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const s = announcementStyle(item?.type ?? "info");
  const data = formatarData(item?.createdAt);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <div className={cn("flex items-start gap-3 rounded-lg border-l-4 p-3", s.borderL, s.bg)}>
            <s.Icon className={cn("mt-0.5 h-5 w-5 shrink-0", s.icon)} aria-hidden />
            <DialogTitle className="text-base leading-snug text-foreground">{item?.title}</DialogTitle>
          </div>
        </DialogHeader>
        <DialogDescription
          className={cn(
            "whitespace-pre-wrap text-sm leading-relaxed",
            item?.content ? "text-foreground" : "text-muted-foreground",
          )}
        >
          {item?.content || "Sem detalhes adicionais."}
        </DialogDescription>
        {data && <p className="text-xs text-muted-foreground">Publicado em {data}</p>}
      </DialogContent>
    </Dialog>
  );
}

/**
 * Lista de comunicados clicáveis — cada item abre em modal com o conteúdo completo (o resumo é
 * truncado em 2 linhas). Inclui empty state. Reutilizável (home, e onde mais precisar mostrar avisos).
 */
export default function AnnouncementsList({ items, limit = 6 }: { items: AnnouncementLike[]; limit?: number }) {
  const [selecionado, setSelecionado] = useState<AnnouncementLike | null>(null);
  /**
   * Avisos abertos AGORA, nesta tela.
   *
   * O pulso precisa parar no clique, não quando o servidor responder: sem este registro local, o
   * aviso seguiria piscando durante a ida e volta da mutation + refetch — e é bem no momento em
   * que o usuário está lendo o conteúdo na modal.
   */
  const [lidosAgora, setLidosAgora] = useState<Set<number>>(() => new Set());
  const utils = trpc.useUtils();
  const marcarLido = trpc.announcements.marcarLido.useMutation({
    /* Invalida para a leitura valer na próxima visita (e nos outros pontos que listam avisos).
       Falhar aqui não tem tratamento: o pior caso é o aviso voltar a pulsar amanhã. */
    onSuccess: () => utils.announcements.list.invalidate(),
  });

  const abrir = (item: AnnouncementLike) => {
    setSelecionado(item);
    if (typeof item.id === "number" && item.lido === false && !lidosAgora.has(item.id)) {
      setLidosAgora((atuais) => new Set(atuais).add(item.id as number));
      marcarLido.mutate({ id: item.id });
    }
  };

  if (items.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center gap-2 px-4 py-10 text-center">
        <Info size={22} className="text-muted-foreground/40" aria-hidden />
        <p className="text-sm font-medium text-foreground">Nenhum aviso no momento</p>
        <p className="text-xs text-muted-foreground">Novos comunicados aparecerão aqui.</p>
      </div>
    );
  }

  return (
    <>
      <ul className="divide-y divide-border">
        {items.slice(0, limit).map((a, idx) => {
          const s = announcementStyle(a.type);
          /* `lido` ausente = lido: quem lista sem saber de leitura não herda uma tela piscando. */
          const naoLido = a.lido === false && !(typeof a.id === "number" && lidosAgora.has(a.id));
          return (
            <li key={a.id ?? idx}>
              <button
                type="button"
                onClick={() => abrir(a)}
                title={naoLido ? "Aviso novo — clique para ler" : "Ver aviso completo"}
                className={cn(
                  /*
                    ⚠️ O anel de foco usa a cor DO TIPO, não `ring-ring`.
                    `--ring` é o índigo escuro da marca (oklch 0.415) e, a 2px por dentro de uma
                    linha clara, lê como um **contorno preto** em volta do aviso — que ainda ficava
                    preso ali depois de fechar a modal, porque o navegador devolve o foco ao botão
                    que a abriu. Com a cor do próprio aviso o foco continua visível para quem navega
                    pelo teclado (não dá para simplesmente apagar) sem parecer defeito.
                  */
                  "flex w-full items-start gap-3 border-l-2 px-4 py-3 text-left transition-[filter] hover:brightness-95 focus:outline-none focus-visible:ring-2 focus-visible:ring-inset",
                  s.borderL,
                  s.bg,
                  s.ring,
                )}
              >
                <s.Icon className={cn("mt-0.5 h-3.5 w-3.5 shrink-0", s.icon)} aria-hidden />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium text-foreground">{a.title}</p>
                  {a.content && <p className="mt-0.5 line-clamp-2 text-xs text-muted-foreground">{a.content}</p>}
                </div>
                {/*
                  Pulso de "não lido": o PONTO pulsa, com um halo que se expande — o idioma de
                  notificação que todo mundo já reconhece.

                  ⚠️ A primeira versão pulsava um anel em volta da linha inteira; além de pesado,
                  ele empilhava com o anel de foco e virava contorno duplo. O ponto diz qual item é
                  novo (o anel não dizia, numa lista toda não lida), sobrevive ao corte do título e
                  some no primeiro clique. `motion-reduce` respeita quem pediu menos animação.
                */}
                {naoLido && (
                  <span
                    className="relative mt-1.5 flex h-2 w-2 shrink-0"
                    aria-label="Não lido"
                    title="Aviso novo"
                  >
                    <span
                      aria-hidden
                      className={cn(
                        "absolute inline-flex h-full w-full animate-ping rounded-full opacity-75 motion-reduce:hidden",
                        s.dot,
                      )}
                    />
                    <span aria-hidden className={cn("relative inline-flex h-2 w-2 rounded-full", s.dot)} />
                  </span>
                )}
                <ChevronRight className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground/40" aria-hidden />
              </button>
            </li>
          );
        })}
      </ul>
      <AnnouncementDialog item={selecionado} open={selecionado !== null} onOpenChange={(o) => !o && setSelecionado(null)} />
    </>
  );
}
