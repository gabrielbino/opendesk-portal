import { useMemo, useState } from "react";
import { useLocation } from "wouter";
import * as XLSX from "xlsx";
import { toast } from "sonner";
import {
  Users2,
  Upload,
  Download,
  FileSpreadsheet,
  ChevronsUpDown,
  CheckCircle2,
  UserPlus,
  UserMinus,
  RefreshCw,
  FileDown,
  Building2,
  AlertTriangle,
} from "lucide-react";

import { contar, plural } from "@/lib/plural";
import { trpc } from "@/lib/trpc";
import { cn } from "@/lib/utils";
import { PAGE_CONTAINER } from "@/components/pageContainer";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import { Checkbox } from "@/components/ui/checkbox";
import KpiGrid from "@/components/KpiGrid";
import KpiCard from "@/components/templates/KpiCard";
import PanelHeader from "@/components/PanelHeader";
import { DataTablePagination } from "@/components/DataTablePagination";
import { DATA_TABLE_SHELL, DATA_TABLE_EL, DATA_TABLE_HEAD_ROW } from "@/components/dataTable";
import type { ItemReconc } from "@shared/associativismo";
import { formatarCnpj } from "@shared/cnpj";

type Balde = "cadastrar" | "remover" | "sem" | "ja" | "invalidos";
const PAGE_SIZE = 25;

const grupoLabel = (cod: number | null, desc: string | null) =>
  cod == null ? "—" : `${desc || "(sem descrição)"} · ${cod}`;

const TITULO_BALDE: Record<Balde, string> = {
  cadastrar: "A cadastrar no grupo",
  remover: "A remover do grupo",
  sem: "Sem cadastro no ERP",
  ja: "Já no grupo",
  invalidos: "CNPJs inválidos",
};

/** Planilha com a 1ª coluna (CNPJ) como TEXTO — preserva o zero à esquerda ao abrir no Excel. */
function folha(aoa: (string | number)[][], larguras: number[]) {
  const ws = XLSX.utils.aoa_to_sheet(aoa);
  ws["!cols"] = larguras.map((wch) => ({ wch }));
  ws["!autofilter"] = {
    ref: XLSX.utils.encode_range({ s: { c: 0, r: 0 }, e: { c: larguras.length - 1, r: aoa.length - 1 } }),
  };
  for (let r = 1; r < aoa.length; r++) {
    const ref = XLSX.utils.encode_cell({ c: 0, r });
    if (ws[ref]) {
      ws[ref]!.t = "s";
      ws[ref]!.z = "@";
    }
  }
  return ws;
}

export default function ComercialAssociativismo() {
  const [, setLocation] = useLocation();
  const [codGrupos, setCodGrupos] = useState<number[]>([]);
  const [comboOpen, setComboOpen] = useState(false);
  const [cnpjs, setCnpjs] = useState<string[]>([]);
  const [fileName, setFileName] = useState<string | null>(null);
  const [balde, setBalde] = useState<Balde>("cadastrar");
  const [page, setPage] = useState(1);

  const gruposQuery = trpc.associativismo.listarGrupos.useQuery(undefined, { staleTime: 60_000 });
  const reconc = trpc.associativismo.reconciliar.useMutation();
  const resultado = reconc.data ?? null;

  const grupos = gruposQuery.data ?? [];
  const selSet = useMemo(() => new Set(codGrupos), [codGrupos]);
  const gruposSel = grupos.filter((g) => selSet.has(g.cod));
  const gruposRest = grupos.filter((g) => !selSet.has(g.cod));
  const clientesNoEscopo = gruposSel.reduce((a, g) => a + g.qtd, 0);

  function toggleGrupo(cod: number) {
    setCodGrupos((prev) => (prev.includes(cod) ? prev.filter((c) => c !== cod) : [...prev, cod]));
    reconc.reset();
  }

  async function onArquivo(file: File | undefined | null) {
    if (!file) return;
    try {
      const buf = await file.arrayBuffer();
      const wb = XLSX.read(buf, { type: "array" });
      const ws = wb.Sheets[wb.SheetNames[0]!];
      const linhas = XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1, blankrows: false, raw: false });
      /* Vai TUDO que tiver dígito: quem decide se é CNPJ (completando zero perdido) ou inválido é a
         regra do servidor (`shared/associativismo.ts`). Cortar aqui por tamanho escondia da tela o
         CNPJ que o Excel encurtou. O cabeçalho "CNPJ" não tem dígito e fica de fora. */
      const lista: string[] = [];
      for (const l of linhas) {
        const c = Array.isArray(l) ? l[0] : undefined;
        if (c == null) continue;
        const dig = String(c).replace(/\D/g, "");
        if (dig) lista.push(dig);
      }
      if (lista.length === 0) {
        toast.error("Nenhum CNPJ encontrado na 1ª coluna da planilha.");
        return;
      }
      setCnpjs(lista);
      setFileName(file.name);
      reconc.reset();
      toast.success(
        `${contar(lista.length, "CNPJ", "CNPJs")} ${plural(lista.length, "lido", "lidos")} de "${file.name}".`,
      );
    } catch {
      toast.error("Não consegui ler a planilha. Use .xlsx ou .csv com os CNPJs na 1ª coluna.");
    }
  }

  function baixarModelo() {
    const ws = XLSX.utils.aoa_to_sheet([["CNPJ"], ["09768039000209"]]);
    ws["!cols"] = [{ wch: 22 }];
    for (const ref of ["A1", "A2"]) if (ws[ref]) { ws[ref]!.t = "s"; ws[ref]!.z = "@"; }
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "CNPJs");
    XLSX.writeFile(wb, "modelo-associativismo.xlsx");
  }

  function irPara(b: Balde) {
    setBalde(b);
    setPage(1);
  }

  function conferir() {
    if (codGrupos.length === 0) return toast.error("Selecione ao menos um grupo.");
    if (cnpjs.length === 0) return toast.error("Envie a planilha de CNPJs.");
    setPage(1);
    setBalde("cadastrar");
    reconc.mutate({ codGrupos, cnpjs });
  }

  /*
    Um arquivo, uma aba por destinatário: "Ações no grupo" (mover/remover, para quem cuida do
    associativismo) e "Cadastrar no ERP" (cliente novo, para quem cadastra cliente) — cada um filtra
    só o que é seu. "CNPJs inválidos" vai junto quando houver, para alguém corrigir a planilha.
    A coluna "Na planilha" mostra como o CNPJ veio quando o portal completou os zeros à esquerda.
  */
  function exportarAcoes() {
    if (!resultado) return;
    const naPlanilha = (i: ItemReconc) => i.corrigidoDe ?? "";
    const acoes: (string | number)[][] = [["CNPJ", "Ação", "Cód. grupo atual", "Grupo atual", "Na planilha"]];
    for (const i of resultado.aCadastrar)
      acoes.push([i.cnpj, "CADASTRAR NO GRUPO", i.grupoAtualCod ?? "", i.grupoAtualDesc ?? "", naPlanilha(i)]);
    for (const i of resultado.aRemover)
      acoes.push([i.cnpj, "REMOVER DO GRUPO", i.grupoAtualCod ?? "", i.grupoAtualDesc ?? "", ""]);
    const cadastro: (string | number)[][] = [["CNPJ", "Ação", "Na planilha"]];
    for (const i of resultado.semCadastro) cadastro.push([i.cnpj, "CADASTRAR NO ERP", naPlanilha(i)]);
    const invalidos: (string | number)[][] = [["Valor na planilha", "Situação"]];
    for (const v of resultado.invalidos) invalidos.push([v, "CNPJ INVÁLIDO — conferir a planilha"]);

    if (acoes.length === 1 && cadastro.length === 1 && invalidos.length === 1) {
      return toast.info("Sem ações a exportar (nada a cadastrar, remover ou revisar).");
    }
    const wb = XLSX.utils.book_new();
    if (acoes.length > 1) XLSX.utils.book_append_sheet(wb, folha(acoes, [22, 20, 16, 30, 18]), "Ações no grupo");
    if (cadastro.length > 1) XLSX.utils.book_append_sheet(wb, folha(cadastro, [22, 18, 18]), "Cadastrar no ERP");
    if (invalidos.length > 1) XLSX.utils.book_append_sheet(wb, folha(invalidos, [22, 36]), "CNPJs inválidos");
    const nomeBase =
      resultado.grupos.length === 1
        ? resultado.grupos[0]!.desc || String(resultado.grupos[0]!.cod)
        : `${resultado.grupos.length}-grupos`;
    XLSX.writeFile(wb, `acoes-associativismo-${nomeBase.replace(/[^\w-]+/g, "_")}.xlsx`);
  }

  const lista: ItemReconc[] = useMemo(() => {
    if (!resultado) return [];
    switch (balde) {
      case "cadastrar":
        return resultado.aCadastrar;
      case "remover":
        return resultado.aRemover;
      case "sem":
        return resultado.semCadastro;
      case "ja":
        return resultado.jaNoGrupo;
      case "invalidos":
        /* Inválido não é CNPJ: vira item só para reaproveitar a mesma tabela e paginação. */
        return resultado.invalidos.map((v) => ({ cnpj: v, grupoAtualCod: null, grupoAtualDesc: null }));
    }
  }, [resultado, balde]);
  const listaPagina = useMemo(() => lista.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE), [lista, page]);

  const podeConferir = codGrupos.length > 0 && cnpjs.length > 0 && !reconc.isPending;

  const renderGrupoItem = (g: (typeof grupos)[number]) => (
    <CommandItem key={g.cod} value={`${g.desc} ${g.cod}`} onSelect={() => toggleGrupo(g.cod)}>
      <Checkbox checked={selSet.has(g.cod)} className="pointer-events-none mr-2" />
      <span className="min-w-0 flex-1 truncate">{g.desc}</span>
      <span className="ml-2 shrink-0 text-xs tabular-nums text-muted-foreground">{g.qtd}</span>
    </CommandItem>
  );

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-background">
      <div className={cn(PAGE_CONTAINER, "space-y-4")}>
        {/* Header */}
        <PanelHeader
          onBack={() => setLocation("/comercial")}
          icon={Users2}
          title="Associativismo"
          subtitle="Conciliação de CNPJs por grupo"
        />

        {/* Passo 1: grupo + planilha */}
        <div className="grid gap-4 rounded-xl border border-border bg-card p-4 sm:p-5 lg:grid-cols-2">
          {/* Grupo alvo */}
          <div className="space-y-1.5">
            <label className="text-sm font-medium text-foreground">1. Grupos de associativismo</label>
            <Popover open={comboOpen} onOpenChange={setComboOpen}>
              <PopoverTrigger asChild>
                <Button
                  variant="outline"
                  role="combobox"
                  aria-expanded={comboOpen}
                  className="w-full justify-between font-normal"
                  disabled={gruposQuery.isLoading}
                >
                  <span className="truncate">
                    {gruposQuery.isLoading
                      ? "Carregando grupos…"
                      : codGrupos.length === 0
                        ? "Selecione os grupos…"
                        : codGrupos.length === 1
                          ? gruposSel[0]?.desc ?? "1 grupo"
                          : `${codGrupos.length} grupos selecionados`}
                  </span>
                  <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
                </Button>
              </PopoverTrigger>
              {/* Tailwind v4: `w-(--var)`; com colchetes a classe não é gerada (cai no w-72). */}
              <PopoverContent className="w-(--radix-popover-trigger-width) max-w-[calc(100vw-2rem)] p-0" align="start">
                <Command>
                  <CommandInput placeholder="Buscar grupo…" />
                  <CommandList>
                    <CommandEmpty>Nenhum grupo encontrado.</CommandEmpty>
                    {gruposSel.length > 0 && (
                      <CommandGroup heading={`Selecionados (${gruposSel.length})`}>
                        {gruposSel.map(renderGrupoItem)}
                      </CommandGroup>
                    )}
                    <CommandGroup heading={gruposSel.length > 0 ? "Outros grupos" : undefined}>
                      {gruposRest.map(renderGrupoItem)}
                    </CommandGroup>
                  </CommandList>
                </Command>
                {codGrupos.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setCodGrupos([]);
                      reconc.reset();
                    }}
                    className="w-full border-t border-border px-3 py-2 text-left text-[11px] text-muted-foreground hover:text-foreground"
                  >
                    Limpar ({codGrupos.length})
                  </button>
                )}
              </PopoverContent>
            </Popover>
            <p className="text-[11px] text-muted-foreground">
              {codGrupos.length > 0
                ? `${contar(clientesNoEscopo, "cliente", "clientes")} hoje ` +
                  `${plural(codGrupos.length, "no grupo selecionado", "nos grupos selecionados")}.`
                : "A planilha define quem DEVE estar nos grupos selecionados."}
            </p>
          </div>

          {/* Planilha */}
          <div className="space-y-1.5">
            <label className="text-sm font-medium text-foreground">2. Planilha de CNPJs</label>
            <div className="flex flex-wrap items-center gap-2">
              <label
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-dashed border-border bg-background px-3 py-2 text-sm hover:bg-accent/40"
              >
                <Upload className="h-4 w-4 text-muted-foreground" />
                {fileName ? "Trocar planilha" : "Enviar planilha"}
                <input
                  type="file"
                  accept=".xlsx,.xls,.csv"
                  className="hidden"
                  onChange={(e) => onArquivo(e.target.files?.[0])}
                />
              </label>
              <Button type="button" variant="ghost" size="sm" onClick={baixarModelo} className="text-muted-foreground">
                <Download className="mr-1 h-4 w-4" /> Baixar modelo
              </Button>
            </div>
            {fileName ? (
              <p className="inline-flex items-center gap-1.5 text-[11px] text-emerald-600">
                <FileSpreadsheet className="h-3.5 w-3.5" /> {fileName} · {contar(cnpjs.length, "CNPJ", "CNPJs")}
              </p>
            ) : (
              <p className="text-[11px] text-muted-foreground">1 coluna “CNPJ” (com ou sem máscara). .xlsx ou .csv.</p>
            )}
          </div>

          <div className="lg:col-span-2">
            <Button onClick={conferir} disabled={!podeConferir} className="w-full sm:w-auto">
              {reconc.isPending ? (
                <>
                  <RefreshCw className="mr-1.5 h-4 w-4 animate-spin" /> Conferindo…
                </>
              ) : (
                <>Conferir</>
              )}
            </Button>
          </div>
        </div>

        {reconc.isError && (
          <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-4 text-sm text-red-700">
            Falha ao conferir: {reconc.error.message}
          </div>
        )}

        {/* Resultado */}
        {resultado && (
          <>
            {/* Os cartões abrem a aba do balde — o número e a lista que ele resume ficam a um clique. */}
            <KpiGrid cols={4}>
              <KpiCard
                title="Já no grupo"
                value={resultado.jaNoGrupo.length}
                icon={<CheckCircle2 />}
                iconColor="text-emerald-600"
                sublabel="nenhuma ação"
                onClick={() => irPara("ja")}
                active={balde === "ja"}
              />
              <KpiCard
                title="A cadastrar"
                value={resultado.aCadastrar.length}
                icon={<UserPlus />}
                iconColor="text-indigo-600"
                valueClassName={resultado.aCadastrar.length > 0 ? "text-indigo-600" : undefined}
                sublabel="têm cadastro; mover para o grupo"
                onClick={() => irPara("cadastrar")}
                active={balde === "cadastrar"}
              />
              <KpiCard
                title="A remover"
                value={resultado.aRemover.length}
                icon={<UserMinus />}
                iconColor="text-rose-600"
                valueClassName={resultado.aRemover.length > 0 ? "text-rose-600" : undefined}
                sublabel="estão no grupo, fora da planilha"
                onClick={() => irPara("remover")}
                active={balde === "remover"}
              />
              <KpiCard
                title="Sem cadastro no ERP"
                value={resultado.semCadastro.length}
                icon={<Building2 />}
                iconColor="text-amber-600"
                tone={resultado.semCadastro.length > 0 ? "warning" : "default"}
                sublabel="cadastrar o cliente antes de pôr no grupo"
                onClick={() => irPara("sem")}
                active={balde === "sem"}
              />
            </KpiGrid>

            <div className="rounded-xl border border-border bg-card p-4 sm:p-5">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <h2
                    className="truncate text-sm font-semibold text-foreground"
                    title={resultado.grupos.map((g) => g.desc || g.cod).join(", ")}
                  >
                    Resultado ·{" "}
                    {resultado.grupos.length === 1
                      ? resultado.grupos[0]!.desc || resultado.grupos[0]!.cod
                      : `${resultado.grupos.length} grupos`}
                  </h2>
                  <p className="text-[11px] text-muted-foreground">
                    {contar(resultado.totalPlanilha, "CNPJ", "CNPJs")} na planilha
                    {resultado.corrigidos > 0 && (
                      <span className="text-amber-700 dark:text-amber-400">
                        {" · "}
                        {contar(resultado.corrigidos, "CNPJ", "CNPJs")} com zero à esquerda completado
                      </span>
                    )}
                    {/* Inválidos não têm cartão (não são uma ação): a contagem é o acesso à lista. */}
                    {resultado.invalidos.length > 0 && (
                      <>
                        {" · "}
                        <button
                          type="button"
                          onClick={() => irPara("invalidos")}
                          className={cn(
                            "text-rose-600 underline-offset-2 hover:underline",
                            balde === "invalidos" && "font-semibold underline",
                          )}
                        >
                          {contar(resultado.invalidos.length, "valor inválido", "valores inválidos")}
                        </button>
                      </>
                    )}
                  </p>
                </div>
                <Button size="sm" variant="outline" onClick={exportarAcoes}>
                  <FileDown className="mr-1.5 h-4 w-4" /> Gerar Excel de ações
                </Button>
              </div>

              {/* Sem abas: os cartões de KPI acima são a navegação (clicar abre a lista do balde), e
                  este título diz qual lista está aberta. Abas repetiriam os mesmos 4 números. */}
              <div className="flex flex-wrap items-baseline gap-x-2 border-t border-border pt-3">
                <h3 className="text-sm font-semibold text-foreground">{TITULO_BALDE[balde]}</h3>
                <span className="text-[11px] tabular-nums text-muted-foreground">
                  {contar(lista.length, balde === "invalidos" ? "valor" : "CNPJ", balde === "invalidos" ? "valores" : "CNPJs")}
                </span>
              </div>

              {balde === "invalidos" && lista.length > 0 && (
                <p className="mt-2 flex items-start gap-1.5 text-[11px] text-rose-600">
                  <AlertTriangle className="mt-px h-3.5 w-3.5 shrink-0" />
                  Estes valores não formam um CNPJ (o dígito verificador não fecha, nem completando zeros à
                  esquerda). Confira a planilha — não entram em nenhum outro balde.
                </p>
              )}

              {lista.length === 0 ? (
                <p className="py-8 text-center text-sm text-muted-foreground">Nada neste balde.</p>
              ) : (
                <>
                  <div className={cn(DATA_TABLE_SHELL, "mt-3 max-h-[60vh]")}>
                    <table className={DATA_TABLE_EL}>
                      <thead>
                        <tr className={DATA_TABLE_HEAD_ROW}>
                          <th className="px-3 py-2 text-left">{balde === "invalidos" ? "Valor na planilha" : "CNPJ"}</th>
                          {balde !== "invalidos" && (
                            <th className="px-3 py-2 text-left">
                              {balde === "cadastrar"
                                ? "Sai do grupo (atual)"
                                : balde === "sem"
                                  ? "Ação"
                                  : "Grupo atual"}
                            </th>
                          )}
                        </tr>
                      </thead>
                      <tbody>
                        {listaPagina.map((i, idx) => (
                          <tr
                            key={i.cnpj}
                            className={cn(idx % 2 === 1 && "bg-slate-50 dark:bg-slate-900/40")}
                          >
                            <td className="px-3 py-2 font-mono tabular-nums text-foreground">
                              <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                                {balde === "invalidos" ? i.cnpj : formatarCnpj(i.cnpj)}
                                {/* Destaque do que o portal EDITOU: o operador precisa saber que a
                                    planilha dele tinha outro valor nesta linha. */}
                                {i.corrigidoDe && (
                                  <span
                                    className="rounded bg-amber-100 px-1.5 py-0.5 font-sans text-[10px] font-medium text-amber-800 dark:bg-amber-950/50 dark:text-amber-300"
                                    title={`Na planilha: ${i.corrigidoDe}. O portal completou os zeros à esquerda que o Excel tirou.`}
                                  >
                                    corrigido · era {i.corrigidoDe}
                                  </span>
                                )}
                              </span>
                            </td>
                            {balde !== "invalidos" && (
                              <td className="px-3 py-2 text-muted-foreground">
                                {balde === "sem" ? "Cadastrar no ERP" : grupoLabel(i.grupoAtualCod, i.grupoAtualDesc)}
                              </td>
                            )}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  {lista.length > PAGE_SIZE && (
                    <div className="mt-3">
                      <DataTablePagination
                        page={page}
                        pageSize={PAGE_SIZE}
                        total={lista.length}
                        onPageChange={setPage}
                        itemLabel="CNPJs"
                      />
                    </div>
                  )}
                </>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
