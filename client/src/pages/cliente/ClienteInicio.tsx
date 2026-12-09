import { useEffect, useMemo, useRef, useState } from "react";
import { Redirect } from "wouter";
import { toast } from "sonner";
import {
  AlertTriangle,
  CalendarClock,
  ChevronDown,
  FileCode2,
  KeyRound,
  LogOut,
  Plus,
  Receipt,
  Store,
  Wallet,
} from "lucide-react";

import KpiGrid from "@/components/KpiGrid";
import LoadingSpinner from "@/components/LoadingSpinner";
import { PAGE_CONTAINER } from "@/components/pageContainer";
import SegmentedTabs from "@/components/SegmentedTabs";
import KpiCard from "@/components/templates/KpiCard";
import BannerPortal from "@/components/cliente/BannerPortal";
import ContatoWhatsApp from "@/components/cliente/ContatoWhatsApp";
import PainelBoletos from "@/components/cliente/PainelBoletos";
import PainelNotas from "@/components/cliente/PainelNotas";
import SeletorDeLoja, { type LojaDaConta } from "@/components/cliente/SeletorDeLoja";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { contar } from "@/lib/plural";
import { trpcCliente } from "@/lib/trpcCliente";
import { cn } from "@/lib/utils";
import { formatarCnpj } from "@shared/cnpj";
import { formatarDataBr, hojeSP } from "@shared/datas";
import { SUSPENSAO, TELAS_CLIENTE, nomeDaLoja, type MotivoSuspensao } from "@shared/portalCliente";
import { JANELA_NOTAS_DIAS, periodoDasNotas, type SituacaoAPagar } from "@shared/portalClienteFinanceiro";
import { INTERVALO_VAZIO } from "@shared/suporteFiltros";
import { caminhoCliente } from "./basePortal";
import AdicionarPagadorDialog from "./AdicionarPagadorDialog";
import AlterarSenhaDialog from "./AlterarSenhaDialog";

const BRL = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });

/** Painéis da loja que já existem — abas abaixo dos indicadores. */
const PAINEIS = [
  { value: "boletos", label: "Boletos", icon: Receipt },
  { value: "notas", label: "Notas fiscais", icon: FileCode2 },
] as const;
type Painel = (typeof PAINEIS)[number]["value"];

/** Loja escolhida, lembrada por pessoa neste navegador. Só conveniência: o servidor confere sempre. */
function chaveLoja(email: string) {
  return `cliente:${email}:loja`;
}
function lerLojaLembrada(email: string): string | null {
  try {
    return localStorage.getItem(chaveLoja(email));
  } catch {
    return null;
  }
}
function lembrarLoja(email: string, cnpj: string) {
  try {
    localStorage.setItem(chaveLoja(email), cnpj);
  } catch {
    /* navegador sem armazenamento: só não lembra */
  }
}

function mesmoConjunto<T>(a: Set<T>, b: T[]): boolean {
  return a.size === b.length && b.every((v) => a.has(v));
}

/**
 * Página inicial do PORTAL DO CLIENTE. A conta é de um CLIENTE PAGADOR e vê todas as lojas que ele
 * paga, uma por vez. A loja em foco e a troca de loja ficam no TOPO fixo (`SeletorDeLoja`), à vista
 * em qualquer rolagem. De cima para baixo: o banner do e-commerce, quanto deve e o que vence
 * (indicadores que levam direto ao boleto) e os documentos com filtro.
 */
export default function ClienteInicio() {
  const utils = trpcCliente.useUtils();
  const eu = trpcCliente.sessao.eu.useQuery();
  const [cnpjEscolhido, setCnpjEscolhido] = useState<string | null>(null);
  const [adicionarAberto, setAdicionarAberto] = useState(false);
  const [senhaAberta, setSenhaAberta] = useState(false);
  const [painel, setPainel] = useState<Painel>("boletos");
  /* Vazio = todas (o portal só traz título a pagar, então "todas" já é o que o cliente veio resolver). */
  const [situacoesBoleto, setSituacoesBoleto] = useState<Set<SituacaoAPagar>>(new Set());
  const paineisRef = useRef<HTMLElement>(null);

  const sair = trpcCliente.sessao.sair.useMutation({
    onSuccess: () => {
      utils.invalidate();
      window.location.href = caminhoCliente(TELAS_CLIENTE.entrar);
    },
  });

  const pagadores = eu.data?.pagadores ?? [];
  const pagadoresAtivos = useMemo(() => pagadores.filter((p) => p.situacao === "ativo"), [pagadores]);
  const suspensos = useMemo(() => pagadores.filter((p) => p.situacao !== "ativo"), [pagadores]);
  const ativas = useMemo<LojaDaConta[]>(
    () => pagadoresAtivos.flatMap((p) => p.lojas.map((l) => ({ ...l, pagador: p }))),
    [pagadoresAtivos],
  );

  /* Escolha inicial: a lembrada, se ainda for ativa; senão a primeira ativa. */
  useEffect(() => {
    if (!eu.data || cnpjEscolhido) return;
    const lembrada = lerLojaLembrada(eu.data.email);
    const inicial = ativas.find((l) => l.cnpj === lembrada) ?? ativas[0];
    if (inicial) setCnpjEscolhido(inicial.cnpj);
  }, [eu.data, ativas, cnpjEscolhido]);

  const lojaAtual = ativas.find((l) => l.cnpj === cnpjEscolhido) ?? null;
  const cnpj = lojaAtual?.cnpj ?? "";

  /* As MESMAS consultas dos painéis (mesma chave): os indicadores não custam busca a mais. */
  const titulos = trpcCliente.financeiro.titulos.useQuery({ cnpj }, { enabled: !!lojaAtual, staleTime: 60_000 });
  /* A janela inteira — o mesmo período do painel de notas com o filtro vazio (mesma chave de consulta). */
  const periodoNotas = useMemo(() => periodoDasNotas(INTERVALO_VAZIO, hojeSP()), []);
  const notas = trpcCliente.financeiro.notas.useQuery(
    { cnpj, ...periodoNotas },
    { enabled: !!lojaAtual, staleTime: 60_000 },
  );

  const indicadores = useMemo(() => {
    /* O servidor só devolve título a pagar (vencidos inclusos). */
    const aPagar = titulos.data ?? [];
    const vencidos = aPagar.filter((t) => t.situacao === "vencido");
    const proximo = aPagar
      .filter((t) => t.situacao === "aberto" && t.vencimento)
      .sort((a, b) => a.vencimento!.localeCompare(b.vencimento!))[0];
    const listaNotas = notas.data ?? [];
    return {
      totalAPagar: aPagar.reduce((s, t) => s + t.saldo, 0),
      qtdAPagar: aPagar.length,
      qtdVencidos: vencidos.length,
      totalVencidos: vencidos.reduce((s, t) => s + t.saldo, 0),
      proximo,
      qtdNotas: listaNotas.length,
      notasComDocumentos: listaNotas.filter((n) => n.documentosDisponiveis).length,
    };
  }, [titulos.data, notas.data]);

  if (eu.isLoading) return <LoadingSpinner fullScreen size="lg" text="Carregando..." />;
  if (!eu.data) return <Redirect to="/entrar" />;

  const escolher = (novo: string) => {
    setCnpjEscolhido(novo);
    lembrarLoja(eu.data!.email, novo);
    setSituacoesBoleto(new Set());
  };

  /** KPI → abre o painel certo, já filtrado, e rola até ele. */
  const irPara = (destino: Painel, situacoes?: SituacaoAPagar[]) => {
    setPainel(destino);
    if (situacoes) setSituacoesBoleto(new Set(situacoes));
    requestAnimationFrame(() => paineisRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }));
  };

  const primeiroNome = eu.data.nome.trim().split(/\s+/)[0] ?? "";
  const carregandoIndicadores = titulos.isLoading || notas.isLoading;
  const emBoletos = painel === "boletos";

  return (
    <div className="min-h-screen bg-[var(--background)]">
      <header className="sticky top-0 z-30 border-b border-border bg-surface-raised/95 backdrop-blur supports-[backdrop-filter]:bg-surface-raised/80">
        <div className={cn(PAGE_CONTAINER, "flex flex-wrap items-center gap-x-3 gap-y-2 py-2.5")}>
          <img src="/logo-opendesk-dashboard.svg" alt="OPENDESK" className="h-8 w-auto shrink-0 object-contain" />
          <span className="hidden border-l border-border pl-3 text-sm font-semibold text-brand sm:inline">
            Portal do Cliente
          </span>

          {/* Loja em foco: no celular desce para a 2ª linha, inteira; do `sm` em diante fica ao lado do título. */}
          {lojaAtual && (
            <SeletorDeLoja
              lojas={ativas}
              atual={lojaAtual}
              onEscolher={escolher}
              onAdicionarPagador={() => setAdicionarAberto(true)}
              className="order-last basis-full sm:order-none sm:ml-2 sm:max-w-sm sm:basis-auto sm:flex-1 lg:max-w-md"
            />
          )}

          <div className="ml-auto flex min-w-0 items-center gap-2">
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="sm" className="min-w-0 gap-2">
                  <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-primary/10 text-xs font-semibold text-primary">
                    {primeiroNome.slice(0, 1).toUpperCase()}
                  </span>
                  <span className="hidden max-w-[12rem] truncate sm:inline">{eu.data.nome}</span>
                  <ChevronDown className="h-3.5 w-3.5 shrink-0 opacity-60" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-64">
                <DropdownMenuLabel className="font-normal">
                  <span className="block truncate font-medium">{eu.data.nome}</span>
                  <span className="block truncate text-xs text-muted-foreground">{eu.data.email}</span>
                </DropdownMenuLabel>
                <DropdownMenuSeparator />
                <DropdownMenuItem onSelect={() => setAdicionarAberto(true)}>
                  <Plus className="h-4 w-4" />
                  Adicionar cliente pagador
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={() => setSenhaAberta(true)}>
                  <KeyRound className="h-4 w-4" />
                  Alterar senha
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={() => sair.mutate()}>
                  <LogOut className="h-4 w-4" />
                  Sair
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>
      </header>

      <main className={cn(PAGE_CONTAINER, "space-y-6")}>
        <h1 className="sr-only">Portal do Cliente{lojaAtual ? ` — ${nomeDaLoja(lojaAtual)}` : ""}</h1>
        <BannerPortal />

        {suspensos.length > 0 && (
          <section className="space-y-2">
            {suspensos.map((p) => {
              const suspensao = SUSPENSAO[(p.motivoSuspensao ?? "sem-cadastro") as MotivoSuspensao];
              return (
                <div
                  key={p.id}
                  className="flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm dark:border-amber-900 dark:bg-amber-950/30"
                >
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
                  <div className="min-w-0">
                    <p className="font-medium break-words">
                      {nomeDaLoja(p)} <span className="font-normal text-muted-foreground tabular-nums">· {formatarCnpj(p.cnpj)}</span>
                    </p>
                    <p className="text-muted-foreground">
                      {suspensao.texto}
                      {suspensao.contato && (
                        <>
                          {" "}
                          <ContatoWhatsApp motivo={suspensao.contato} contexto={{ cnpj: p.cnpj, loja: nomeDaLoja(p) }} />
                        </>
                      )}
                    </p>
                  </div>
                </div>
              );
            })}
          </section>
        )}

        {lojaAtual ? (
          <>
            {/* Indicadores: cada um abre o painel certo, já filtrado. */}
            <KpiGrid cols={4}>
              <KpiCard
                title="A pagar"
                value={BRL.format(indicadores.totalAPagar)}
                icon={<Wallet className="h-4 w-4" />}
                sublabel={contar(indicadores.qtdAPagar, "título em aberto", "títulos em aberto")}
                loading={carregandoIndicadores}
                onClick={() => irPara("boletos", [])}
                active={emBoletos && situacoesBoleto.size === 0}
              />
              <KpiCard
                title="Vencidos"
                value={indicadores.qtdVencidos}
                icon={<AlertTriangle className="h-4 w-4" />}
                sublabel={indicadores.qtdVencidos > 0 ? BRL.format(indicadores.totalVencidos) : "Nada vencido"}
                tone={indicadores.qtdVencidos > 0 ? "danger" : "success"}
                pulse={indicadores.qtdVencidos > 0}
                loading={carregandoIndicadores}
                onClick={() => irPara("boletos", ["vencido"])}
                active={emBoletos && mesmoConjunto(situacoesBoleto, ["vencido"])}
              />
              <KpiCard
                title="Próximo vencimento"
                value={indicadores.proximo ? formatarDataBr(indicadores.proximo.vencimento) : "—"}
                icon={<CalendarClock className="h-4 w-4" />}
                sublabel={indicadores.proximo ? BRL.format(indicadores.proximo.saldo) : "Nenhum título a vencer"}
                loading={carregandoIndicadores}
                onClick={() => irPara("boletos", ["aberto"])}
                active={emBoletos && mesmoConjunto(situacoesBoleto, ["aberto"])}
              />
              <KpiCard
                title={`Notas fiscais · ${JANELA_NOTAS_DIAS} dias`}
                value={indicadores.qtdNotas}
                icon={<FileCode2 className="h-4 w-4" />}
                sublabel={`DANFE e XML em ${indicadores.notasComDocumentos}`}
                loading={carregandoIndicadores}
                onClick={() => irPara("notas")}
                active={painel === "notas"}
              />
            </KpiGrid>

            <section ref={paineisRef} className="scroll-mt-20 space-y-3">
              <SegmentedTabs
                value={painel}
                onValueChange={(v) => setPainel(v as Painel)}
                options={PAINEIS.map(({ value, label, icon: Icone }) => ({
                  value,
                  label,
                  icon: <Icone className="h-4 w-4" />,
                }))}
              />
              {/* `key` pela loja: trocar de loja remonta o painel, sem filtro/página da loja anterior. */}
              {painel === "boletos" ? (
                <PainelBoletos
                  key={lojaAtual.cnpj}
                  cnpj={lojaAtual.cnpj}
                  loja={nomeDaLoja(lojaAtual)}
                  situacoes={situacoesBoleto}
                  onSituacoesChange={setSituacoesBoleto}
                />
              ) : (
                <PainelNotas key={lojaAtual.cnpj} cnpj={lojaAtual.cnpj} loja={nomeDaLoja(lojaAtual)} />
              )}
            </section>
          </>
        ) : (
          <section className="rounded-2xl border border-dashed border-border p-8 text-center">
            <Store className="mx-auto h-8 w-8 text-muted-foreground" />
            <p className="mt-2 font-medium">Nenhuma loja ativa na sua conta.</p>
            <p className="mt-1 text-sm text-muted-foreground">
              Adicione um cliente pagador com o CNPJ e o e-mail que estão no cadastro dele com a OpenDesk.
            </p>
            <Button className="mt-4" onClick={() => setAdicionarAberto(true)}>
              <Plus className="h-4 w-4" />
              Adicionar cliente pagador
            </Button>
          </section>
        )}
      </main>

      <AdicionarPagadorDialog
        open={adicionarAberto}
        onOpenChange={setAdicionarAberto}
        onAdicionado={async (novo) => {
          await utils.sessao.eu.invalidate();
          escolher(novo);
          toast.success("Cliente adicionado à sua conta.");
        }}
      />
      <AlterarSenhaDialog open={senhaAberta} onOpenChange={setSenhaAberta} />
    </div>
  );
}
