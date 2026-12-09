import { useState } from "react";
import { useLocation } from "wouter";
import { ShoppingCart } from "lucide-react";
import PanelHeader from "@/components/PanelHeader";
import PanelHeaderActions from "@/components/PanelHeaderActions";
import SegmentedTabs from "@/components/SegmentedTabs";
import PainelEstado from "@/components/mapaCompras/PainelEstado";
import PainelUnificado from "@/components/mapaCompras/PainelUnificado";
import EntradasModal from "@/components/mapaCompras/EntradasModal";
import RegrasMapaComprasModal from "@/components/mapaCompras/RegrasMapaComprasModal";
import { gravarRascunho, lerRascunho, type Rascunho } from "@/components/mapaCompras/rascunho";
import { PAGE_CONTAINER } from "@/components/pageContainer";
import { trpc } from "@/lib/trpc";
import { cn } from "@/lib/utils";
import { toast } from "sonner";
import {
  REGIOES_MAPA,
  VISOES_MAPA,
  type PorRegiao,
  type ProdutoMapa,
  type RegiaoMapa,
  type VisaoMapa,
} from "@shared/mapaCompras";

const ROTULO_VISAO: Record<VisaoMapa, string> = { SC: "SC", RS: "RS", UN: "Unificado" };

/** O que a modal de entradas mostra: o produto de um estado e, no Unificado, o dos dois. */
interface EntradasAbertas {
  regiao: RegiaoMapa;
  porEstado: Partial<PorRegiao<ProdutoMapa>>;
}

export default function MapaCompras() {
  const [, setLocation] = useLocation();
  const [visao, setVisao] = useState<VisaoMapa>("SC");
  /* Os três rascunhos carregados juntos: o Unificado lê e grava os de SC e RS. */
  const [rascunhos, setRascunhos] = useState<Record<VisaoMapa, Rascunho>>(
    () => Object.fromEntries(VISOES_MAPA.map((v) => [v, lerRascunho(v)])) as Record<VisaoMapa, Rascunho>,
  );
  const [entradas, setEntradas] = useState<EntradasAbertas | null>(null);
  const [regrasAbertas, setRegrasAbertas] = useState(false);

  function alterar(v: VisaoMapa, parcial: Partial<Rascunho> | ((atual: Rascunho) => Partial<Rascunho>)) {
    setRascunhos((todos) => {
      const novo = { ...todos[v], ...(typeof parcial === "function" ? parcial(todos[v]) : parcial) };
      gravarRascunho(v, novo);
      return { ...todos, [v]: novo };
    });
  }

  /* As regiões que a aba usa: o Unificado depende dos dois catálogos. */
  const regioes: RegiaoMapa[] = visao === "UN" ? REGIOES_MAPA : [visao];
  const utils = trpc.useUtils();
  const fornSC = trpc.mapaCompras.fornecedores.useQuery({ regiao: "SC" }, { staleTime: 5 * 60_000, enabled: regioes.includes("SC") });
  const fornRS = trpc.mapaCompras.fornecedores.useQuery({ regiao: "RS" }, { staleTime: 5 * 60_000, enabled: regioes.includes("RS") });
  /* No Unificado o selo mostra o catálogo MAIS ANTIGO dos dois — é o que limita o quão fresco está o mapa. */
  const datas = [regioes.includes("SC") ? fornSC.data?.atualizadoEm : undefined, regioes.includes("RS") ? fornRS.data?.atualizadoEm : undefined]
    .filter((d): d is number => d != null);
  const atualizadoEm = datas.length === regioes.length ? Math.min(...datas) : null;

  const atualizar = trpc.mapaCompras.atualizar.useMutation({ onError: (e) => toast.error(e.message) });
  async function atualizarCatalogos() {
    await Promise.all(regioes.map((regiao) => atualizar.mutateAsync({ regiao })));
    await Promise.all([utils.mapaCompras.fornecedores.invalidate(), utils.mapaCompras.produtos.invalidate()]);
  }

  const produtoDaModal = entradas ? entradas.porEstado[entradas.regiao] ?? null : null;

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-background">
      <div className={cn(PAGE_CONTAINER, "space-y-4")}>
        <PanelHeader
          onBack={() => setLocation("/negocios")}
          backLabel="Gestão de Negócios"
          icon={ShoppingCart}
          title="Mapa de Compras"
          subtitle="Sugestão de pedido por fornecedor"
          color="lime"
          actions={
            <PanelHeaderActions
              ultimaAtualizacaoMs={atualizadoEm}
              onAtualizar={() => void atualizarCatalogos()}
              atualizando={atualizar.isPending}
              onRegras={() => setRegrasAbertas(true)}
            />
          }
        />
        <RegrasMapaComprasModal open={regrasAbertas} onOpenChange={setRegrasAbertas} />
        <EntradasModal
          regiao={entradas?.regiao ?? "SC"}
          produto={produtoDaModal}
          onOpenChange={(v) => !v && setEntradas(null)}
          porEstado={entradas?.porEstado}
          onTrocarEstado={(regiao) => setEntradas((e) => (e ? { ...e, regiao } : e))}
        />

        <SegmentedTabs
          value={visao}
          onValueChange={(v) => setVisao(v as VisaoMapa)}
          options={VISOES_MAPA.map((v) => ({ value: v, label: ROTULO_VISAO[v] }))}
        />

        {visao === "UN" ? (
          <PainelUnificado
            rascunhos={rascunhos}
            alterar={alterar}
            onAbrirProduto={(u, regiao) =>
              setEntradas({ regiao, porEstado: Object.fromEntries(REGIOES_MAPA.map((r) => [r, u.regioes[r]?.produto])) })
            }
          />
        ) : (
          <PainelEstado
            /* A chave remonta o painel ao trocar de estado: busca e filtros não vazam de SC para RS. */
            key={visao}
            regiao={visao}
            rascunho={rascunhos[visao]}
            alterar={(parcial) => alterar(visao, parcial)}
            onAbrirProduto={(produto) => setEntradas({ regiao: visao, porEstado: { [visao]: produto } })}
          />
        )}
      </div>
    </div>
  );
}
