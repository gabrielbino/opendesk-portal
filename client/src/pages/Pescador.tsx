import { useState } from "react";
import { useLocation } from "wouter";
import { Fish, History, Package, ShoppingCart } from "lucide-react";

import SegmentedTabs from "@/components/SegmentedTabs";
import PanelHeader from "@/components/PanelHeader";
import PanelHeaderActions from "@/components/PanelHeaderActions";
import { PAGE_CONTAINER } from "@/components/pageContainer";
import HistoricoTab from "@/components/pescador/historico/HistoricoTab";
import PedidosTab from "@/components/pescador/pedidos/PedidosTab";
import TriagemTab from "@/components/pescador/TriagemTab";
import ProdutoDialog, { type ProdutoSelecionado } from "@/components/pescador/ProdutoDialog";
import PoliticaSeletor from "@/components/pescador/PoliticaSeletor";
import { useAtualizacao } from "@/components/pescador/useAtualizacao";
import { useAuth } from "@/_core/hooks/useAuth";
import { trpc } from "@/lib/trpc";
import { cn } from "@/lib/utils";
import { ACTIONS, MODULES, hasPermission } from "@shared/permissions";
import PescadorRulesModal from "./PescadorRulesModal";

type TabKey = "triagem" | "pedidos" | "historico";

const ROTULO_PARTE = { triagem: "Triagem", pedidos: "Pedidos", historico: "Histórico" } as const;

/**
 * Pescador — página. Aqui ficam só o cabeçalho, as abas e as modais; cada aba mora em
 * `components/pescador/` (a de Pedidos em `components/pescador/pedidos/`), com os próprios filtros.
 */
export default function Pescador() {
  const [, setLocation] = useLocation();
  const { user } = useAuth();
  const podeAtualizar = hasPermission(user, MODULES.PESCADOR, ACTIONS.UPDATE);

  const [activeTab, setActiveTab] = useState<TabKey>("triagem");
  const [rulesOpen, setRulesOpen] = useState(false);
  /* Produto aberto na modal + a lista em que ele está (a página da tabela, na ordem exibida), para o
     Anterior/Próximo. Aberto pela aba Pedidos, a lista é só ele. */
  const [aberto, setAberto] = useState<{ lista: ProdutoSelecionado[]; indice: number } | null>(null);
  const abrirUm = (p: ProdutoSelecionado) => setAberto({ lista: [p], indice: 0 });

  const metaQuery = trpc.pescador.getMeta.useQuery(undefined, { refetchOnWindowFocus: false });
  const meta = metaQuery.data;

  /* Atualização sob demanda (mesma rotina dos agendamentos), em segundo plano. */
  const atualizacao = useAtualizacao();

  /* Uma política por vez. Se uma parte terminou a carga com OUTRA política (a troca falhou nela),
     a tela diz qual — dado de uma política nunca passa pelo da outra em silêncio. */
  const politica = trpc.pescador.getPolitica.useQuery(undefined, { refetchOnWindowFocus: false }).data;
  const ativa = politica?.ativa;
  const partesDeOutraPolitica = politica && !atualizacao.atualizando
    ? (Object.entries(ROTULO_PARTE) as Array<[keyof typeof ROTULO_PARTE, string]>)
        .filter(([parte]) => {
          const c = politica.carregada[parte];
          return c != null && c !== String(politica.ativa.id);
        })
        .map(([, rotulo]) => rotulo)
    : [];

  return (
    <div className="min-h-screen bg-slate-50">
      <div className={cn(PAGE_CONTAINER, "space-y-4")}>
        <PanelHeader
          onBack={() => setLocation("/negocios")}
          icon={Fish}
          title="Pescador"
          subtitle={
            meta
              ? `${meta.cliente} · ${meta.estabelecimento}${ativa ? ` · ${ativa.rotulo}` : ""} · ${meta.janela ?? "—"}`
              : "Painel comercial"
          }
          color="blue"
          actions={
            <PanelHeaderActions
              ultimaAtualizacaoMs={meta?.geradoEm ? new Date(meta.geradoEm).getTime() : null}
              onAtualizar={podeAtualizar ? atualizacao.atualizar : undefined}
              atualizando={atualizacao.atualizando}
              onRegras={() => setRulesOpen(true)}
            >
              {podeAtualizar && politica && (
                <PoliticaSeletor
                  ativa={politica.ativa}
                  opcoes={politica.opcoes}
                  ocupado={atualizacao.atualizando}
                  onTrocar={atualizacao.trocarPolitica}
                />
              )}
            </PanelHeaderActions>
          }
        />

        {partesDeOutraPolitica.length > 0 && ativa && (
          <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
            {partesDeOutraPolitica.join(", ")} ainda não {partesDeOutraPolitica.length > 1 ? "são" : "é"} da {ativa.rotulo}: a
            última carga falhou nessa parte. {podeAtualizar ? "Clique em Atualizar para tentar de novo." : ""}
          </p>
        )}

        <SegmentedTabs
          value={activeTab}
          onValueChange={(v) => setActiveTab(v as TabKey)}
          options={[
            { value: "triagem", label: "Triagem", icon: <Package /> },
            { value: "pedidos", label: "Pedidos", icon: <ShoppingCart /> },
            { value: "historico", label: "Histórico", icon: <History /> },
          ]}
        />

        {activeTab === "triagem" && (
          <TriagemTab onAbrirProduto={(lista, indice) => setAberto({ lista, indice })} />
        )}

        {activeTab === "pedidos" && <PedidosTab onAbrirProduto={abrirUm} />}

        {activeTab === "historico" && <HistoricoTab onAbrirProduto={abrirUm} />}
      </div>

      <PescadorRulesModal open={rulesOpen} onOpenChange={setRulesOpen} />
      <ProdutoDialog
        produto={aberto ? aberto.lista[aberto.indice] ?? null : null}
        open={aberto !== null}
        onOpenChange={(open) => {
          if (!open) setAberto(null);
        }}
        onAnterior={aberto && aberto.indice > 0 ? () => setAberto({ ...aberto, indice: aberto.indice - 1 }) : undefined}
        onProximo={
          aberto && aberto.indice < aberto.lista.length - 1
            ? () => setAberto({ ...aberto, indice: aberto.indice + 1 })
            : undefined
        }
        posicao={aberto ? { indice: aberto.indice + 1, total: aberto.lista.length } : undefined}
      />
    </div>
  );
}
