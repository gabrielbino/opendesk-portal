import { useEffect, useRef } from "react";
import { toast } from "sonner";

import { contar } from "@/lib/plural";
import { trpc } from "@/lib/trpc";
import { formatarDataBrCurta } from "@shared/datas";

/** De quanto em quanto tempo a tela pergunta, enquanto a atualização roda. */
const INTERVALO_MS = 2000;

/**
 * O botão Atualizar do Pescador. O servidor roda a carga em SEGUNDO PLANO (`pescador.sync` volta na
 * hora) e a tela acompanha por `getAtualizacao`: pergunta a cada 2 s só enquanto ela roda, e ao
 * terminar recarrega as abas e diz o que entrou.
 *
 * O aviso sai na TRANSIÇÃO de "rodando" para "parado" vista por esta tela — nunca na primeira
 * leitura, que pode trazer o resultado de uma atualização de horas atrás. Quem abre a tela no meio
 * de uma atualização (de outra pessoa) vê o botão girando e recebe o mesmo aviso no fim. Um clique
 * com uma atualização em andamento junta-se a ela (o botão já está girando e desabilitado).
 */
export function useAtualizacao() {
  const utils = trpc.useUtils();
  const estado = trpc.pescador.getAtualizacao.useQuery(undefined, {
    refetchOnWindowFocus: false,
    refetchInterval: (q) => (q.state.data?.rodando ? INTERVALO_MS : false),
  });
  const rodando = estado.data?.rodando ?? false;
  const anterior = useRef<boolean | null>(null);

  useEffect(() => {
    const d = estado.data;
    if (!d) return;
    const estava = anterior.current;
    anterior.current = d.rodando;
    if (estava !== true || d.rodando) return;

    void Promise.all([
      utils.pescador.getPolitica.invalidate(),
      utils.pescador.getMeta.invalidate(),
      utils.pescador.getKpis.invalidate(),
      utils.pescador.getTriagem.invalidate(),
      utils.pescador.getTriagemFacets.invalidate(),
      utils.pescador.getComparativo7x7.invalidate(),
      utils.pescador.getPedidosOpcoes.invalidate(),
      utils.pescador.getPedidosResumo.invalidate(),
      utils.pescador.getPedidos.invalidate(),
      utils.pescador.getPedidosLinhas.invalidate(),
      utils.pescador.getHistorico.invalidate(),
      utils.pescador.getHistoricoSerie.invalidate(),
    ]);

    if (d.falha) {
      toast.error(`Falha ao atualizar: ${d.falha}`);
      return;
    }
    const r = d.resultado;
    if (!r) return;
    /* As partes são independentes: uma pode falhar e as outras terem atualizado. */
    const partes: string[] = [];
    if (r.triagem) partes.push(`Triagem com ${contar(r.triagem.triagem.gravadas, "item", "itens")}`);
    for (const p of r.pedidos?.resultados ?? []) {
      if (!("erro" in p)) {
        partes.push(`pedidos de ${formatarDataBrCurta(p.de)} a ${formatarDataBrCurta(p.ate)} (${contar(p.pedidos, "pedido", "pedidos")})`);
      }
    }
    for (const h of r.historico?.resultados ?? []) {
      if (!("erro" in h)) partes.push(`histórico de ${formatarDataBrCurta(h.de)} a ${formatarDataBrCurta(h.ate)} (${contar(h.itens, "item", "itens")})`);
    }
    if (partes.length) toast.success(`Atualizado: ${partes.join(" · ")}.`);
    for (const erro of r.erros) toast.error(`Falha ao atualizar — ${erro}`);
  }, [estado.data, utils]);

  const disparar = trpc.pescador.sync.useMutation({
    /* Sem aviso ao começar: o botão girando com "Atualizando…" já diz isso (decisão de out/2026, a
       faixa e o toast de início eram ruído). O aviso fica para o FIM, com o que entrou ou falhou. */
    onSuccess: () => void utils.pescador.getAtualizacao.invalidate(),
    onError: (e) => toast.error(`Falha ao atualizar: ${e.message}`),
  });

  /* Trocar de política grava a nova e dispara a mesma carga em segundo plano: o botão Atualizar
     gira até ela terminar, e o aviso do fim diz o que entrou. */
  const trocar = trpc.pescador.trocarPolitica.useMutation({
    onSuccess: () => {
      void utils.pescador.getAtualizacao.invalidate();
      void utils.pescador.getPolitica.invalidate();
    },
    onError: (e) => toast.error(`Não foi possível trocar de política: ${e.message}`),
  });

  return {
    atualizar: () => disparar.mutate(),
    /** Devolve a promessa — a confirmação fecha só quando o servidor aceitou a troca. */
    trocarPolitica: (idPolCom: number) => trocar.mutateAsync({ idPolCom }),
    atualizando: rodando || disparar.isPending || trocar.isPending,
  };
}
