import { useEffect, useState } from "react";
import { useLocation } from "wouter";
import { toast } from "sonner";
import { Ban, Building2, CheckCircle2, Megaphone, Search, UsersRound, X } from "lucide-react";

import { DataTablePagination } from "@/components/DataTablePagination";
import PanelHeader from "@/components/PanelHeader";
import PainelCampanhas from "@/components/contasCliente/PainelCampanhas";
import SegmentedTabs from "@/components/SegmentedTabs";
import { PAGE_CONTAINER } from "@/components/pageContainer";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { useConfirmacao } from "@/hooks/useConfirmacao";
import { useDebouncedValue } from "@/hooks/useDebouncedValue";
import { contar } from "@/lib/plural";
import { trpc } from "@/lib/trpc";
import { cn } from "@/lib/utils";
import { formatarCnpj } from "@shared/cnpj";
import { formatarDataHoraBr } from "@shared/datas";
import { nomeDaLoja, rotuloDaOrigem } from "@shared/portalCliente";

const POR_PAGINA = 20;

type Situacao = "todas" | "ativas" | "desabilitadas";
type Aba = "contas" | "campanhas";

/**
 * Administração → Contas de clientes (Portal do Cliente).
 *
 * Duas abas: **Contas** (a lista) e **Campanhas** (o medidor das campanhas de divulgação — quem
 * leu o QR, pediu o código e criou a conta; `components/contasCliente/PainelCampanhas.tsx`).
 *
 * Só ver e desabilitar/reabilitar. Não há "criar conta" nem "ligar cliente" aqui de propósito: o
 * acesso a um cliente pagador só nasce do código enviado ao e-mail do cadastro dele, e uma liberação
 * manual seria uma porta que não passa por essa prova. E-mail errado no cadastro se corrige no ERP.
 */
export default function AdminContasCliente() {
  const [, setLocation] = useLocation();
  const confirmacao = useConfirmacao();
  const utils = trpc.useUtils();

  const [busca, setBusca] = useState("");
  const [situacao, setSituacao] = useState<Situacao>("todas");
  const [pagina, setPagina] = useState(1);
  const buscaEstavel = useDebouncedValue(busca.trim(), 250);

  useEffect(() => setPagina(1), [buscaEstavel, situacao]);

  const [aba, setAba] = useState<Aba>("contas");

  const lista = trpc.contasCliente.listar.useQuery(
    { busca: buscaEstavel, situacao, pagina, porPagina: POR_PAGINA },
    { placeholderData: (anterior) => anterior, enabled: aba === "contas" },
  );

  const desabilitar = trpc.contasCliente.desabilitar.useMutation({
    onSuccess: () => {
      toast.success("Conta desabilitada. As sessões abertas foram encerradas.");
      void utils.contasCliente.listar.invalidate();
    },
    onError: (e) => toast.error(e.message),
  });
  const reabilitar = trpc.contasCliente.reabilitar.useMutation({
    onSuccess: () => {
      toast.success("Conta reabilitada.");
      void utils.contasCliente.listar.invalidate();
    },
    onError: (e) => toast.error(e.message),
  });

  type Conta = NonNullable<typeof lista.data>["itens"][number];

  const pedirDesabilitar = (c: Conta) =>
    confirmacao.confirmar({
      title: `Desabilitar ${c.nome}?`,
      description: `${c.email} deixa de entrar no Portal do Cliente na hora — as sessões abertas são encerradas. Os clientes continuam ligados à conta, e reabilitar devolve o acesso.`,
      confirmLabel: "Desabilitar",
      destructive: true,
      onConfirm: () => desabilitar.mutateAsync({ id: c.id }),
    });

  const pedirReabilitar = (c: Conta) =>
    confirmacao.confirmar({
      title: `Reabilitar ${c.nome}?`,
      description: `${c.email} volta a entrar no Portal do Cliente com a senha que já tinha. Clientes cujo e-mail mudou no cadastro seguem suspensos até um novo primeiro acesso.`,
      confirmLabel: "Reabilitar",
      onConfirm: () => reabilitar.mutateAsync({ id: c.id }),
    });

  const acao = (c: Conta) =>
    c.ativo ? (
      <Button variant="outline" size="sm" onClick={() => pedirDesabilitar(c)}>
        <Ban className="h-4 w-4" />
        Desabilitar
      </Button>
    ) : (
      <Button variant="outline" size="sm" onClick={() => pedirReabilitar(c)}>
        <CheckCircle2 className="h-4 w-4" />
        Reabilitar
      </Button>
    );

  const pagadores = (c: Conta) =>
    c.pagadores.length === 0 ? (
      <span className="text-xs text-muted-foreground">Nenhum cliente ligado</span>
    ) : (
      <ul className="space-y-1.5">
        {c.pagadores.map((p) => (
          <li key={p.cnpj} className="min-w-0 text-sm">
            <div className="flex min-w-0 items-center gap-2">
              <Building2 className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
              <span className="truncate" title={p.razaoSocial}>
                {nomeDaLoja(p)}
              </span>
              {p.situacao === "suspenso" && (
                <span className="shrink-0 rounded-full bg-amber-100 px-2 py-0.5 text-[11px] text-amber-800 dark:bg-amber-950/50 dark:text-amber-300">
                  suspenso
                </span>
              )}
            </div>
            <p className="pl-5.5 text-xs text-muted-foreground tabular-nums">
              {formatarCnpj(p.cnpj)} · {contar(p.lojas, "loja", "lojas")}
            </p>
          </li>
        ))}
      </ul>
    );

  const selo = (ativo: boolean) => (
    <span
      className={cn(
        "rounded-full px-2 py-0.5 text-[11px] font-medium",
        ativo
          ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300"
          : "bg-muted text-muted-foreground",
      )}
    >
      {ativo ? "Ativa" : "Desabilitada"}
    </span>
  );

  const origem = (c: Conta) => (c.origem ? rotuloDaOrigem(c.origem) : "—");

  const itens = lista.data?.itens ?? [];
  const total = lista.data?.total ?? 0;

  return (
    <div className="min-h-screen w-full bg-[var(--background)]">
      <div className={cn(PAGE_CONTAINER, "space-y-4")}>
        <PanelHeader
          onBack={() => setLocation("/admin")}
          backLabel="Admin"
          icon={UsersRound}
          title="Contas de clientes"
          subtitle="Quem acessa o Portal do Cliente"
          color="violet"
          tabs={[
            { value: "contas", label: "Contas", icon: <UsersRound size={14} /> },
            { value: "campanhas", label: "Campanhas", icon: <Megaphone size={14} /> },
          ]}
          activeTab={aba}
          onTabChange={(v) => setAba(v as Aba)}
          tabsClassName="sm:max-w-sm"
        />

        {aba === "campanhas" ? (
          <PainelCampanhas />
        ) : (
          <>
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
              <div className="relative flex-1">
                <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
                <Input
                  placeholder="Buscar por nome, e-mail, loja ou CNPJ…"
                  value={busca}
                  onChange={(e) => setBusca(e.target.value)}
                  className="h-10 pl-9 sm:h-9"
                />
                {busca && (
                  <button
                    onClick={() => setBusca("")}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                    aria-label="Limpar busca"
                  >
                    <X size={14} />
                  </button>
                )}
              </div>
              <SegmentedTabs
                value={situacao}
                onValueChange={(v) => setSituacao(v as Situacao)}
                options={[
                  { value: "todas", label: "Todas" },
                  { value: "ativas", label: "Ativas" },
                  { value: "desabilitadas", label: "Desabilitadas" },
                ]}
                className="sm:w-auto"
              />
            </div>

            {lista.data && <p className="text-xs text-muted-foreground">{contar(total, "conta", "contas")}</p>}

            {lista.isLoading ? (
              <div className="space-y-2">
                {Array.from({ length: 4 }, (_, i) => (
                  <Skeleton key={i} className="h-16 w-full rounded-xl" />
                ))}
              </div>
            ) : itens.length === 0 ? (
              <div className="rounded-xl border border-dashed border-border p-8 text-center text-sm text-muted-foreground">
                {buscaEstavel || situacao !== "todas"
                  ? "Nenhuma conta com esse filtro."
                  : "Nenhum cliente fez o primeiro acesso ao portal ainda."}
              </div>
            ) : (
              <div className="overflow-hidden rounded-xl border border-border bg-card">
                <div className="hidden overflow-x-auto lg:block">
                  <table className="w-full min-w-[900px]">
                    <thead>
                      <tr className="border-b border-border bg-muted/30">
                        {["Conta", "Cliente pagador", "Origem", "Criada em", "Último acesso", ""].map((t, i) => (
                          <th
                            key={i}
                            className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wider text-muted-foreground"
                          >
                            {t}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {itens.map((c) => (
                        <tr key={c.id} className={cn("align-top transition-colors hover:bg-accent/40", !c.ativo && "opacity-60")}>
                          <td className="px-4 py-3">
                            <div className="flex items-center gap-2">
                              <p className="truncate text-sm font-medium">{c.nome}</p>
                              {selo(c.ativo)}
                            </div>
                            <p className="truncate text-xs text-muted-foreground">{c.email}</p>
                          </td>
                          <td className="max-w-[28rem] px-4 py-3">{pagadores(c)}</td>
                          <td className="px-4 py-3 text-xs text-muted-foreground">{origem(c)}</td>
                          <td className="px-4 py-3 text-xs text-muted-foreground tabular-nums">{formatarDataHoraBr(c.criadoEm)}</td>
                          <td className="px-4 py-3 text-xs text-muted-foreground tabular-nums">
                            {c.ultimoAcessoEm ? formatarDataHoraBr(c.ultimoAcessoEm) : "—"}
                          </td>
                          <td className="px-4 py-3 text-right">{acao(c)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <div className="divide-y divide-border lg:hidden">
                  {itens.map((c) => (
                    <div key={c.id} className={cn("space-y-3 p-4", !c.ativo && "opacity-60")}>
                      <div className="flex items-start gap-3">
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <p className="truncate font-medium">{c.nome}</p>
                            {selo(c.ativo)}
                          </div>
                          <p className="truncate text-xs text-muted-foreground">{c.email}</p>
                        </div>
                      </div>
                      {pagadores(c)}
                      <p className="text-[11px] text-muted-foreground">
                        Último acesso: {c.ultimoAcessoEm ? formatarDataHoraBr(c.ultimoAcessoEm) : "—"}
                        {c.origem && <> · Origem: {rotuloDaOrigem(c.origem)}</>}
                      </p>
                      {acao(c)}
                    </div>
                  ))}
                </div>

                <DataTablePagination
                  page={pagina}
                  pageSize={POR_PAGINA}
                  total={total}
                  onPageChange={setPagina}
                  itemLabel="contas"
                />
              </div>
            )}
          </>
        )}
      </div>
      {confirmacao.dialogo}
    </div>
  );
}
