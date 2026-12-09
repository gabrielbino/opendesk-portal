import { useState } from "react";
import { MessageSquare, MessagesSquare, Star, TrendingUp } from "lucide-react";
import { format } from "date-fns";
import { ptBR } from "date-fns/locale";

import { trpc } from "@/lib/trpc";
import { cn } from "@/lib/utils";
import { contar } from "@/lib/plural";
import KpiGrid from "@/components/KpiGrid";
import KpiCard from "@/components/templates/KpiCard";
import DistribuicaoBarras from "@/components/DistribuicaoBarras";
import IntervaloDataFilter from "@/components/IntervaloDataFilter";
import { DataTablePagination } from "@/components/DataTablePagination";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { UserAvatarById } from "@/components/UserAvatar";
import type { IntervaloData } from "@shared/suporteFiltros";

/**
 * **Avaliações do chat de suporte** — o que os usuários acharam do atendimento por chat.
 *
 * Existiam a modal de 5 estrelas, o endpoint de envio e a tabela; faltava a tela. Somado ao bug do
 * encerramento (a modal nunca abria — ver `shared/chatFila.ts`), a funcionalidade estava duplamente
 * morta: não coletava e não mostrava.
 *
 * ⚠️ É **irmã, não igual**, das "Avaliações Gerenciais" ao lado: aquelas avaliam o **chamado**, com
 * identificação por setor; estas avaliam a **conversa**, e o eixo natural é o atendente. Por isso
 * vivem na mesma aba, em blocos separados, em vez de misturadas num número só que não responderia
 * nem a uma pergunta nem à outra.
 *
 * ⚠️ **Sem o nome de quem avaliou** (o servidor nem envia): sigilo do avaliador é o que sustenta a
 * sinceridade da nota — mesma regra da aba de chamados.
 */

const PAGE_SIZE = 20;

/** Estrelas cheias/vazias de uma nota. Só leitura — a entrada é na modal do atendimento. */
function Estrelas({ nota, className }: { nota: number; className?: string }) {
  return (
    <span className={cn("flex items-center gap-0.5", className)} aria-label={`Nota ${nota} de 5`}>
      {[1, 2, 3, 4, 5].map((i) => (
        <Star
          key={i}
          aria-hidden
          className={cn(
            "h-3.5 w-3.5",
            i <= nota ? "fill-amber-400 text-amber-500" : "text-muted-foreground/40",
          )}
        />
      ))}
    </span>
  );
}

export default function AvaliacoesChat() {
  const [intervalo, setIntervalo] = useState<IntervaloData>({ de: null, ate: null });
  /* Recorte do histórico. O bloco por atendente abre o histórico já filtrado — é o caminho natural
     de "esta média está baixa, quero ler o que disseram". */
  const [atendente, setAtendente] = useState<{ id: number; nome: string } | null>(null);
  const [soComentario, setSoComentario] = useState(false);
  const [page, setPage] = useState(1);

  const resumo = trpc.chatRatings.resumo.useQuery({ intervalo }, { staleTime: 60_000 });
  const historico = trpc.chatRatings.listar.useQuery(
    {
      intervalo,
      operatorId: atendente?.id ?? null,
      soComentario,
      page,
      pageSize: PAGE_SIZE,
    },
    { staleTime: 60_000 },
  );

  const dados = resumo.data;
  const total = dados?.total ?? 0;
  const media = dados?.media ?? null;
  /* "Satisfeitos" = notas 4 e 5, a mesma definição da aba de chamados — dois painéis de avaliação
     na mesma tela com réguas diferentes seria pior que não ter o número. */
  const satisfeitos = dados
    ? dados.distribuicao.filter((d) => d.nota >= 4).reduce((s, d) => s + d.total, 0)
    : 0;

  /** Troca o recorte e volta à primeira página — filtrar e continuar na página 7 mostra vazio. */
  function filtrarPor(novo: { id: number; nome: string } | null) {
    setAtendente((atual) => (atual?.id === novo?.id ? null : novo));
    setPage(1);
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-lg font-bold text-foreground sm:text-xl">Avaliações do chat</h2>
          <p className="mt-0.5 text-sm text-muted-foreground">
            Nota dada pelo solicitante ao encerrar o atendimento por chat
          </p>
        </div>
        <IntervaloDataFilter
          valor={intervalo}
          onChange={(v) => {
            setIntervalo(v);
            setPage(1);
          }}
          label="Período"
          triggerClassName="w-full sm:w-[210px]"
          align="end"
        />
      </div>

      {resumo.isLoading ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {[...Array(3)].map((_, i) => (
            <Skeleton key={i} className="h-24 rounded-xl" />
          ))}
        </div>
      ) : (
        <KpiGrid cols={3}>
          <KpiCard
            title="Nota média"
            /* `null` (e não 0) quando não há avaliação: zero leria como "péssimo". */
            value={media == null ? "—" : media.toFixed(1)}
            unit={media == null ? undefined : "/ 5"}
            icon={<Star size={18} />}
            iconColor="text-amber-500"
            sublabel={total > 0 ? contar(total, "avaliação", "avaliações") : "Sem avaliações"}
          />
          <KpiCard
            title="Satisfeitos"
            value={total > 0 ? `${Math.round((satisfeitos / total) * 100)}%` : "—"}
            icon={<TrendingUp size={18} />}
            iconColor="text-emerald-600"
            sublabel="Notas 4 e 5 estrelas"
          />
          <KpiCard
            title="Com comentário"
            value={dados?.porAtendente.reduce((s, a) => s + a.comentarios, 0) ?? 0}
            icon={<MessageSquare size={18} />}
            iconColor="text-blue-600"
            sublabel="Onde está o porquê da nota"
          />
        </KpiGrid>
      )}

      <div className="grid gap-4 lg:grid-cols-2">
        <DistribuicaoBarras
          titulo="Distribuição das notas"
          substantivo={["avaliação", "avaliações"]}
          /* `ordenar={false}`: a ordem 5→1 é a informação (é uma escala), não o ranking. */
          ordenar={false}
          vazio="Nenhuma avaliação no período."
          fatias={[...(dados?.distribuicao ?? [])].reverse().map((d) => ({
            rotulo: `${d.nota} ${d.nota === 1 ? "estrela" : "estrelas"}`,
            qtd: d.total,
            cor: d.nota >= 4 ? "bg-emerald-500" : d.nota === 3 ? "bg-amber-500" : "bg-red-500",
          }))}
        />

        {/* Nota por atendente — o eixo que o chat tem e o chamado não */}
        <div className="rounded-xl border border-border bg-card p-4 sm:p-5">
          <h3 className="mb-4 text-sm font-semibold text-muted-foreground">Nota por atendente</h3>
          {resumo.isLoading ? (
            <div className="space-y-2">
              {[...Array(3)].map((_, i) => (
                <Skeleton key={i} className="h-10 w-full" />
              ))}
            </div>
          ) : (dados?.porAtendente.length ?? 0) === 0 ? (
            <p className="py-4 text-center text-sm text-muted-foreground">
              Nenhuma avaliação no período.
            </p>
          ) : (
            <ul className="divide-y divide-border">
              {dados!.porAtendente.map((a) => (
                <li key={a.operatorId} className="flex items-center gap-3 py-2.5">
                  <UserAvatarById
                    userId={a.operatorId}
                    name={a.operatorName}
                    className="h-8 w-8 shrink-0"
                  />
                  <span className="min-w-0 flex-1 truncate text-sm" title={a.operatorName}>
                    {a.operatorName}
                  </span>
                  <span className="shrink-0 text-sm font-semibold tabular-nums">
                    {a.media == null ? "—" : a.media.toFixed(1)}
                  </span>
                  {/* A contagem é BOTÃO: abre o histórico já recortado neste atendente. */}
                  <Button
                    variant={atendente?.id === a.operatorId ? "default" : "ghost"}
                    size="sm"
                    className="h-7 shrink-0 px-2 text-xs"
                    onClick={() => filtrarPor({ id: a.operatorId, nome: a.operatorName })}
                  >
                    {contar(a.total, "avaliação", "avaliações")}
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      {/* Histórico */}
      <div className="rounded-xl border border-border bg-card p-4 sm:p-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-muted-foreground">
            Histórico
            {atendente && <span className="text-foreground"> · {atendente.nome}</span>}
          </h3>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant={soComentario ? "default" : "outline"}
              size="sm"
              className="h-8 text-xs"
              onClick={() => {
                setSoComentario((v) => !v);
                setPage(1);
              }}
            >
              <MessagesSquare className="mr-1.5 h-3.5 w-3.5" />
              Só com comentário
            </Button>
            {atendente && (
              <Button variant="ghost" size="sm" className="h-8 text-xs" onClick={() => filtrarPor(null)}>
                Limpar atendente
              </Button>
            )}
          </div>
        </div>

        {historico.isLoading ? (
          <div className="space-y-2">
            {[...Array(4)].map((_, i) => (
              <Skeleton key={i} className="h-14 w-full" />
            ))}
          </div>
        ) : (historico.data?.itens.length ?? 0) === 0 ? (
          <p className="py-6 text-center text-sm text-muted-foreground">
            Nenhuma avaliação com esses filtros.
          </p>
        ) : (
          <ul className="divide-y divide-border">
            {historico.data!.itens.map((a) => (
              <li key={a.id} className="py-3">
                {/* Empilha no mobile: nota, nome e data na mesma linha em 375px espremeria os três. */}
                <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex min-w-0 items-center gap-2">
                    <Estrelas nota={a.rating} />
                    <span className="min-w-0 truncate text-sm font-medium" title={a.operatorName}>
                      {a.operatorName}
                    </span>
                  </div>
                  <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
                    {format(new Date(a.createdAt), "dd/MM/yyyy 'às' HH:mm", { locale: ptBR })}
                  </span>
                </div>
                {a.comment?.trim() && (
                  <p className="mt-1.5 whitespace-pre-wrap break-words text-sm text-muted-foreground">
                    "{a.comment.trim()}"
                  </p>
                )}
              </li>
            ))}
          </ul>
        )}

        {(historico.data?.total ?? 0) > PAGE_SIZE && (
          <DataTablePagination
            className="mt-3"
            page={page}
            pageSize={PAGE_SIZE}
            total={historico.data!.total}
            onPageChange={setPage}
            itemLabel="avaliações"
          />
        )}
      </div>
    </div>
  );
}
