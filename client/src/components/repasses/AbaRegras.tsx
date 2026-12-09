import {
  AlertTriangle,
  Building2,
  CalendarRange,
  Layers,
  Link2,
  NotebookText,
  Target,
  Wallet,
} from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { contar } from "@/lib/plural";
import { trpc } from "@/lib/trpc";
import { cn } from "@/lib/utils";
import { formatarCnpj } from "@shared/cnpj";
import { formatarDataHoraBr } from "@shared/datas";
import { descreverCruzamento, descreverFaixa, descreverSeletor } from "@shared/repassesRegras";
import { FAIXA, TituloDaSecao } from "./ContratoFormFields";
import NotaContrato, { Linha, temConteudo } from "./NotaContrato";
import { formatarBRL, formatarPercentual } from "./contratoTela";

const ROTULO_PERIODO = { mensal: "mensal", trimestral: "trimestral" } as const;

/**
 * Aba "Regras" do detalhe do contrato: as regras ESTRUTURADAS (shared/repassesRegras.ts), cada parte
 * com o trecho do contrato de onde saiu e os selos AMBÍGUO e NÃO CONFORME. Só leitura — a regra é o
 * que a apuração vai usar, e quem a lê precisa ver de onde cada número veio.
 */
export default function AbaRegras({ contratoId }: { contratoId: number }) {
  const regras = trpc.repasses.getRegras.useQuery({ contratoId });

  if (regras.isLoading) {
    return (
      <div className={cn("space-y-2 py-4", FAIXA)}>
        {Array.from({ length: 4 }, (_, i) => (
          <Skeleton key={i} className="h-16 w-full" />
        ))}
      </div>
    );
  }
  if (regras.error) {
    return <p className={cn("py-4 text-xs text-rose-700", FAIXA)}>Não foi possível carregar as regras: {regras.error.message}</p>;
  }
  if (!regras.data) {
    return (
      <p className={cn("py-6 text-center text-xs text-muted-foreground", FAIXA)}>
        Este contrato ainda não tem regras estruturadas. As taxas em texto ficam na aba Condições.
      </p>
    );
  }

  const r = regras.data;
  const d = r.documento;
  const faixaUnica = d.faixas.length === 1;
  const conflitos = r.cruzamentos.filter((c) => !c.aceito);
  const aceitos = r.cruzamentos.filter((c) => c.aceito);

  return (
    <>
      <div className={cn("flex flex-wrap items-center gap-2 py-3", FAIXA)}>
        {r.revisao === "conferida" ? (
          <Badge className="bg-emerald-100 text-emerald-800 hover:bg-emerald-100 dark:bg-emerald-950/50 dark:text-emerald-300">
            Conferida{r.conferidaPorNome ? ` por ${r.conferidaPorNome}` : ""}
          </Badge>
        ) : (
          <Badge variant="outline" className="border-amber-300 text-amber-800 dark:border-amber-800 dark:text-amber-300">
            A revisar
          </Badge>
        )}
        {r.selos.ambiguos > 0 && (
          <Badge className="bg-amber-100 text-amber-900 hover:bg-amber-100 dark:bg-amber-950/50 dark:text-amber-200">
            {contar(r.selos.ambiguos, "ponto ambíguo", "pontos ambíguos")}
          </Badge>
        )}
        {r.selos.respondidas > 0 && (
          <Badge className="bg-emerald-100 text-emerald-900 hover:bg-emerald-100 dark:bg-emerald-950/50 dark:text-emerald-200">
            {contar(r.selos.respondidas, "dúvida respondida", "dúvidas respondidas")}
          </Badge>
        )}
        {r.selos.naoConformes > 0 && (
          <Badge className="bg-rose-100 text-rose-900 hover:bg-rose-100 dark:bg-rose-950/50 dark:text-rose-200">
            {contar(r.selos.naoConformes, "ajuste não conforme", "ajustes não conformes")}
          </Badge>
        )}
        <p className="w-full text-[11px] text-muted-foreground sm:ml-auto sm:w-auto">
          {d.fonte.leitura === "imagem" ? "Lido da imagem do PDF (escaneado)" : "Lido do texto do PDF"} ·{" "}
          {r.atualizadoPorNome ?? "—"} · {formatarDataHoraBr(r.atualizadoEm)}
        </p>
      </div>

      {(conflitos.length > 0 || r.cnpjsInvalidos.length > 0) && (
        <div className={cn("space-y-1 bg-rose-50/70 py-3 text-xs text-rose-900 dark:bg-rose-950/30 dark:text-rose-200", FAIXA)}>
          {conflitos.map((c) => (
            <p key={`${c.cnpj}-${c.contratoId}`} className="flex gap-1.5">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span>
                <span className="font-mono">{c.cnpj}</span> — {descreverCruzamento(c)}
              </span>
            </p>
          ))}
          {r.cnpjsInvalidos.map((c) => (
            <p key={c} className="flex gap-1.5">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span>
                <span className="font-mono">{formatarCnpj(c)}</span> não fecha o dígito verificador.
              </span>
            </p>
          ))}
        </div>
      )}

      <section>
        <TituloDaSecao icon={Building2}>Escopo — CNPJs que contam</TituloDaSecao>
        <div className={cn("space-y-2 py-3", FAIXA)}>
          {d.escopo.cnpjs.length === 0 ? (
            <p className="text-sm text-muted-foreground">Nenhum CNPJ: o contrato não traz a lista.</p>
          ) : (
            <ul className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
              {d.escopo.cnpjs.map((c) => (
                <li key={c.cnpj} className="min-w-0 rounded-md bg-muted/40 px-3 py-2 text-sm">
                  <span className="font-mono tabular-nums">{formatarCnpj(c.cnpj)}</span>
                  {c.nome && <span className="block truncate text-xs text-muted-foreground" title={c.nome}>{c.nome}</span>}
                </li>
              ))}
            </ul>
          )}
          {aceitos.map((c) => (
            <Linha key={`${c.cnpj}-${c.contratoId}`} icone={<Link2 className="h-3 w-3" />} classe="text-sky-900 dark:text-sky-200">
              <span className="font-mono">{c.cnpj}</span> — {descreverCruzamento(c)}
            </Linha>
          ))}
          <NotaContrato nota={d.escopo.nota} />
        </div>
      </section>

      {temConteudo(d.vigencia.nota) && (
        <section>
          <TituloDaSecao icon={CalendarRange}>Vigência</TituloDaSecao>
          <div className={cn("py-3", FAIXA)}>
            <NotaContrato nota={d.vigencia.nota} />
          </div>
        </section>
      )}

      <section>
        <TituloDaSecao icon={Target}>Meta</TituloDaSecao>
        <div className={cn("space-y-2 py-3", FAIXA)}>
          <ul className="list-disc space-y-1 pl-4 text-sm text-foreground">
            <li>Todas as compras faturadas dos CNPJs do escopo, de qualquer categoria.</li>
            <li>Devoluções: {d.meta.descontaDevolucao ? "descontadas da meta e da base do repasse" : "não descontadas"}.</li>
            {d.meta.minimos.length === 0 ? (
              <li>Sem compra mínima.</li>
            ) : (
              d.meta.minimos.map((m) => (
                <li key={m.periodo}>
                  Compra mínima {ROTULO_PERIODO[m.periodo]}: <strong className="tabular-nums">{formatarBRL(m.valor)}</strong>
                </li>
              ))
            )}
          </ul>
          <NotaContrato nota={d.meta.nota} />
          <NotaContrato nota={d.meta.notaDevolucao} rotulo="Devoluções" />
        </div>
      </section>

      <section>
        <TituloDaSecao icon={Layers}>{faixaUnica ? "Linhas de repasse" : "Faixas e linhas de repasse"}</TituloDaSecao>
        <div className={cn("space-y-3 py-3", FAIXA)}>
          {!faixaUnica && (
            <ol className="flex flex-wrap gap-1.5 text-xs">
              {d.faixas.map((f, i) => (
                <li key={i} className="rounded-md border border-border px-2 py-1">
                  <span className="font-semibold">Faixa {i + 1}</span> · {descreverFaixa(f)}
                </li>
              ))}
            </ol>
          )}
          {faixaUnica && d.faixas[0].apartirDe > 0 && (
            <p className="text-sm text-foreground">Repasse para compras {descreverFaixa(d.faixas[0])}.</p>
          )}
          <NotaContrato nota={d.faixasNota} />
          {d.linhas.length === 0 ? (
            <p className="text-sm text-muted-foreground">Nenhuma linha de repasse.</p>
          ) : (
            <ol className="space-y-2">
              {d.linhas.map((l, i) => (
                <li key={i} className="rounded-lg border border-border p-3">
                  <div className="flex flex-wrap items-start gap-2">
                    <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-muted text-[10px] font-bold">
                      {i + 1}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="break-words text-sm font-semibold text-foreground">{l.rotulo}</p>
                      <p className="break-words text-xs text-muted-foreground">{descreverSeletor(l.seletor)}</p>
                    </div>
                    <div className="flex flex-wrap gap-1">
                      {l.percentuais.map((p, f) => (
                        <span
                          key={f}
                          className="rounded-md bg-sky-50 px-2 py-0.5 font-mono text-xs font-semibold tabular-nums text-sky-900 dark:bg-sky-950/40 dark:text-sky-200"
                          title={faixaUnica ? undefined : `Faixa ${f + 1}`}
                        >
                          {faixaUnica ? "" : `F${f + 1} `}
                          {p == null ? "—" : formatarPercentual(p)}
                        </span>
                      ))}
                    </div>
                  </div>
                  {(l.tetoBasePctMeta != null || l.pagoPor === "industria") && (
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {l.tetoBasePctMeta != null && (
                        <Badge variant="outline" className="text-[10px]">
                          Base limitada a {formatarPercentual(l.tetoBasePctMeta)} das compras totais
                        </Badge>
                      )}
                      {l.pagoPor === "industria" && (
                        <Badge variant="outline" className="text-[10px]">
                          Pago pela indústria
                        </Badge>
                      )}
                    </div>
                  )}
                  <div className="mt-2">
                    <NotaContrato nota={l.nota} />
                  </div>
                </li>
              ))}
            </ol>
          )}
          <p className="text-[11px] text-muted-foreground">
            Cada produto cai na <strong>primeira</strong> linha que o aceita, nesta ordem. O que não cai em nenhuma conta para
            a meta e não gera repasse.
          </p>
        </div>
      </section>

      <section>
        <TituloDaSecao icon={Wallet}>Condições e pagamento</TituloDaSecao>
        <div className={cn("space-y-2 py-3", FAIXA)}>
          <ul className="list-disc space-y-1 pl-4 text-sm text-foreground">
            <li>
              {d.condicoes.semDebitosPendentes
                ? "Sem débitos pendentes na data do pagamento — havendo, o repasse fica suspenso."
                : "O contrato não exige ausência de débitos pendentes."}
            </li>
            <li>
              Apuração {ROTULO_PERIODO[d.pagamento.apuracao]} · pagamento {ROTULO_PERIODO[d.pagamento.periodicidade]}.
            </li>
          </ul>
          <NotaContrato nota={d.condicoes.nota} rotulo="Condições" />
          <NotaContrato nota={d.pagamento.nota} rotulo="Pagamento" />
        </div>
      </section>

      {d.observacoes.length > 0 && (
        <section>
          <TituloDaSecao icon={NotebookText}>Observações do contrato</TituloDaSecao>
          <ul className={cn("space-y-2 py-3", FAIXA)}>
            {d.observacoes.map((o, i) => (
              <li key={i} className="space-y-1.5">
                <p className="break-words text-sm text-foreground">{o.texto}</p>
                <NotaContrato nota={o.nota} />
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}
