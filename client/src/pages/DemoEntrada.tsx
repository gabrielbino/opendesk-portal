import { useAuth } from "@/_core/hooks/useAuth";
import { trpc } from "@/lib/trpc";
import { ArrowRight, Database, Lock } from "lucide-react";
import { useEffect } from "react";
import { Redirect, useLocation, useSearch } from "wouter";
import { toast } from "sonner";
import LoadingSpinner from "@/components/LoadingSpinner";
import { Button } from "@/components/ui/button";
import { CONTA_DEMO_PORTAL } from "@shared/demo";

/**
 * Porta de entrada da demonstração para PROSPECTS (diretores e gestores de distribuidoras).
 *
 * O link que vai na abordagem é `/demo`: a pessoa entende em uma tela o que vai ver e, com um clique,
 * entra como o visitante público já na tela que importa. A tela de login continua sendo a do portal
 * (equipes internas) e não muda.
 *
 * `?tela=` escolhe onde cair; só valores desta lista valem, para o link não virar redirecionamento
 * aberto. Fora do DEMO_MODE não há conta pública, e a página manda para o login.
 */
const TELAS: Record<string, string> = {
  "visao-do-dono": "/visao-do-dono",
  rupturas: "/rupturas",
  superestocados: "/superestocados",
  validades: "/validades-curtas",
  "pedidos-cortados": "/comercial/pedidos-cortados",
  "mapa-compras": "/mapa-compras",
};
const TELA_PADRAO = "/visao-do-dono";

const DESTAQUES = [
  "Visão do Dono: quanto dinheiro está parado ou em risco hoje",
  "Rupturas por marca e por comprador",
  "Superestocados e validades curtas em valor de custo",
  "Pedidos cortados, com o motivo de cada corte",
];

export default function DemoEntrada() {
  const { isAuthenticated, loading } = useAuth();
  const [, setLocation] = useLocation();
  const busca = useSearch();
  const utils = trpc.useUtils();

  const destino = TELAS[new URLSearchParams(busca).get("tela") ?? ""] ?? TELA_PADRAO;

  const contas = trpc.auth.demo.useQuery(undefined, { staleTime: Infinity });
  const visitante = contas.data?.find((c) => c.email === CONTA_DEMO_PORTAL.email) ?? null;

  const entrar = trpc.auth.login.useMutation({
    onSuccess: async () => {
      await utils.auth.me.invalidate();
      setLocation(destino);
    },
    onError: (e) => toast.error(e.message),
  });

  useEffect(() => {
    if (isAuthenticated && !loading) setLocation(destino);
  }, [isAuthenticated, loading, destino, setLocation]);

  /* O título padrão do index.html fala de chamados; na aba do prospect, o que importa é isto. */
  useEffect(() => {
    const anterior = document.title;
    document.title = "Demonstração OpenDesk para distribuidoras";
    return () => {
      document.title = anterior;
    };
  }, []);

  const botaoEntrar = (className?: string) => (
    <Button
      size="lg"
      className={className}
      disabled={entrar.isPending || !visitante}
      onClick={() => visitante && entrar.mutate({ email: visitante.email, password: visitante.senha })}
    >
      {entrar.isPending ? "Entrando..." : "Ver a demonstração"}
      {!entrar.isPending && <ArrowRight size={18} className="ml-2" />}
    </Button>
  );

  if (loading || contas.isLoading) {
    return <LoadingSpinner fullScreen size="lg" text="Preparando a demonstração..." />;
  }
  /* Instância sem DEMO_MODE (produção de verdade): não existe visitante público. */
  if (!visitante) return <Redirect to="/login" />;

  return (
    <div className="min-h-screen w-full bg-[var(--background)] lg:flex">
      {/* Painel da marca: em telas grandes à esquerda; no celular vira o topo da página. */}
      <section className="relative flex flex-col justify-between gap-10 overflow-hidden bg-gradient-to-br from-brand-dark via-brand via-65% to-brand-light px-6 py-10 sm:px-10 lg:w-1/2 lg:p-14">
        <div className="pointer-events-none absolute inset-0">
          <div className="absolute -top-20 -left-20 h-80 w-80 rounded-full bg-white/10" />
          <div className="absolute -bottom-16 left-1/4 h-96 w-96 rounded-full bg-white/10" />
        </div>

        <img src="/logo-opendesk.svg" alt="OpenDesk" className="relative h-10 w-auto self-start object-contain xl:h-12" />

        <div className="relative space-y-6">
          <h1 className="font-bold leading-tight text-white" style={{ fontSize: "clamp(1.9rem, 3.4vw, 2.9rem)" }}>
            Onde está o dinheiro parado da sua distribuidora?
          </h1>
          <p className="max-w-md text-base leading-relaxed text-white/75">
            Uma distribuidora fictícia, com estoque, validades, rupturas e pedidos cortados somados numa tela só,
            atualizada a partir do ERP.
          </p>
          {/* No celular o cartão da direita fica abaixo da dobra: o botão sobe para cá. */}
          {botaoEntrar("h-12 w-full bg-white text-base text-brand hover:bg-white/90 lg:hidden")}
          <ul className="space-y-3">
            {DESTAQUES.map((d) => (
              <li key={d} className="flex items-start gap-3">
                <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-brand-light" />
                <span className="text-sm text-white/85">{d}</span>
              </li>
            ))}
          </ul>
        </div>

        <p className="relative text-xs text-white/55">
          Dados fictícios, restaurados todo dia. Nada do que você clicar altera a base.
        </p>
      </section>

      <section className="flex flex-1 items-center justify-center px-4 py-10 sm:px-8">
        <div className="w-full max-w-md space-y-6 rounded-2xl border border-border bg-surface-raised p-6 shadow-sm sm:p-8">
          <div>
            <h2 className="text-2xl font-bold text-brand">Demonstração OpenDesk</h2>
            <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
              Você entra como visitante, só leitura, direto no painel. Sem cadastro e sem senha.
            </p>
          </div>

          {botaoEntrar("h-12 w-full text-base")}

          <div className="space-y-3 border-t border-border pt-5 text-sm text-muted-foreground">
            <p className="flex items-start gap-2.5">
              <Database size={16} className="mt-0.5 shrink-0 text-brand" />
              <span>
                Com os seus dados, o mesmo painel lê o ERP da empresa (Winthor, Protheus, Sankhya, SAP Business One,
                Omie e outros) só para consulta, sem mexer nele.
              </span>
            </p>
            <p className="flex items-start gap-2.5">
              <Lock size={16} className="mt-0.5 shrink-0 text-brand" />
              <span>Cada empresa vê só os próprios dados, com usuários e permissões por área.</span>
            </p>
          </div>

          <p className="text-center text-xs text-muted-foreground">
            Já tem acesso?{" "}
            <a href="/login" className="font-medium text-brand hover:underline">
              Entrar no portal
            </a>
          </p>
        </div>
      </section>
    </div>
  );
}
