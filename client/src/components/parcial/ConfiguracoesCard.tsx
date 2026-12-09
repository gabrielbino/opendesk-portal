import { useEffect, useMemo, useState } from "react";
import { BarChart3, Clock, Contact, Eye, Save, Search, UsersRound } from "lucide-react";
import { toast } from "sonner";

import { trpc } from "@/lib/trpc";
import { Input } from "@/components/ui/input";
import { contar } from "@/lib/plural";
import SecaoRecolhivel from "@/components/SecaoRecolhivel";
import BarraSalvarPendente from "@/components/BarraSalvarPendente";
import ToggleChip from "@/components/ToggleChip";
import { HORAS_SELECIONAVEIS, fmtHora, fmtHoraMin, type EnvioData } from "@/components/parcial/types";

/** Ordena rótulos com os SELECIONADOS no topo (padrão do projeto), depois alfabético pt-BR. */
function selecionadosPrimeiro(itens: string[], selecionado: (v: string) => boolean): string[] {
  return [...itens].sort((a, b) => {
    const sa = selecionado(a);
    const sb = selecionado(b);
    if (sa !== sb) return sa ? -1 : 1;
    return a.localeCompare(b, "pt-BR");
  });
}

const chaveEstado = (v: {
  horaInicio: number;
  horaFim: number;
  horariosPadrao: number[];
  gerentesVisiveis: string[];
  mediaBaseTodos: boolean;
  rcasOcultos: string[];
}) =>
  JSON.stringify({
    hi: v.horaInicio,
    hf: v.horaFim,
    hp: [...v.horariosPadrao].sort((a, b) => a - b),
    gv: [...v.gerentesVisiveis].sort(),
    mb: v.mediaBaseTodos,
    ro: [...v.rcasOcultos].sort(),
  });

export default function ConfiguracoesCard({
  envio,
  utils,
}: {
  envio: EnvioData;
  utils: ReturnType<typeof trpc.useUtils>;
}) {
  const envioId = envio.id;

  // Gerências ofertadas = publicadas nas médias do bot ∪ as já marcadas visíveis.
  const gerentesDisponiveis = useMemo(
    () =>
      Array.from(
        new Set([
          ...Object.keys((envio.medias as Record<string, number>) ?? {}),
          ...(((envio.gerentesVisiveis as string[] | null) ?? []) as string[]),
        ]),
      ),
    [envio.medias, envio.gerentesVisiveis],
  );

  // Baseline (o que está salvo) — mesmo default do seed, p/ o dirty não acusar mudança na carga.
  const baseline = useMemo(
    () => ({
      horaInicio: envio.horaInicio ?? 7,
      horaFim: envio.horaFim ?? 19,
      horariosPadrao: (envio.horariosPadrao as number[]) ?? [11, 13, 15, 17, 19, 20],
      gerentesVisiveis: (envio.gerentesVisiveis as string[] | null) ?? gerentesDisponiveis,
      mediaBaseTodos: (envio.mediaBaseTodos as boolean | undefined) ?? true,
      rcasOcultos: (envio.rcasOcultos as string[]) ?? [],
    }),
    [envio.horaInicio, envio.horaFim, envio.horariosPadrao, envio.gerentesVisiveis, envio.mediaBaseTodos, envio.rcasOcultos, gerentesDisponiveis],
  );

  const [horaInicio, setHoraInicio] = useState(baseline.horaInicio);
  const [horaFim, setHoraFim] = useState(baseline.horaFim);
  const [horariosPadrao, setHorariosPadrao] = useState<number[]>(baseline.horariosPadrao);
  const [gerentesVisiveis, setGerentesVisiveis] = useState<string[]>(baseline.gerentesVisiveis);
  const [mediaBaseTodos, setMediaBaseTodos] = useState<boolean>(baseline.mediaBaseTodos);
  const [rcasOcultos, setRcasOcultos] = useState<string[]>(baseline.rcasOcultos);
  const [rcaBusca, setRcaBusca] = useState("");
  const [salvoEm, setSalvoEm] = useState<string | null>(null);

  const rcasPorGerencia = (envio.mediasGerenteRca as Record<string, Record<string, number>>) ?? {};

  // Reseed quando o envio muda (troca de aba) ou quando o salvo muda.
  useEffect(() => {
    setHoraInicio(baseline.horaInicio);
    setHoraFim(baseline.horaFim);
    setHorariosPadrao(baseline.horariosPadrao);
    setGerentesVisiveis(baseline.gerentesVisiveis);
    setMediaBaseTodos(baseline.mediaBaseTodos);
    setRcasOcultos(baseline.rcasOcultos);
  }, [envio.id, baseline]);

  const atual = { horaInicio, horaFim, horariosPadrao, gerentesVisiveis, mediaBaseTodos, rcasOcultos };
  const dirty = chaveEstado(atual) !== chaveEstado(baseline);

  const salvar = trpc.parcial.salvarConfig.useMutation({
    onSuccess: (r) => {
      toast.success(r.msg);
      setSalvoEm(fmtHoraMin(new Date()));
      utils.parcial.listEnvios.invalidate();
    },
    onError: (e) => toast.error(e.message),
  });

  function descartar() {
    setHoraInicio(baseline.horaInicio);
    setHoraFim(baseline.horaFim);
    setHorariosPadrao(baseline.horariosPadrao);
    setGerentesVisiveis(baseline.gerentesVisiveis);
    setMediaBaseTodos(baseline.mediaBaseTodos);
    setRcasOcultos(baseline.rcasOcultos);
  }

  function toggleHora(h: number) {
    setHorariosPadrao((prev) => (prev.includes(h) ? prev.filter((x) => x !== h) : [...prev, h].sort((a, b) => a - b)));
  }
  function toggleGerenteVisivel(g: string) {
    setGerentesVisiveis((prev) => (prev.includes(g) ? prev.filter((x) => x !== g) : [...prev, g]));
  }
  function toggleRcaVisivel(rca: string) {
    setRcasOcultos((prev) => (prev.includes(rca) ? prev.filter((x) => x !== rca) : [...prev, rca]));
  }
  function definirRcasArea(rcas: string[], mostrar: boolean) {
    setRcasOcultos((prev) => {
      const set = new Set(prev);
      for (const rca of rcas) {
        if (mostrar) set.delete(rca);
        else set.add(rca);
      }
      return Array.from(set);
    });
  }

  const gerentesOrdenados = selecionadosPrimeiro(gerentesDisponiveis, (g) => gerentesVisiveis.includes(g));
  const totalRcas = Object.values(rcasPorGerencia).reduce((a, g) => a + Object.keys(g).length, 0);
  const rcasVisiveis = totalRcas - new Set(rcasOcultos).size;
  const nGerencias = Object.keys(rcasPorGerencia).length;

  return (
    <div className="rounded-xl border border-border bg-card">
      <div className="flex items-center gap-2 border-b border-border px-4 py-3">
        <Save size={18} className="text-muted-foreground" />
        <h3 className="text-base font-semibold text-foreground">Configurações</h3>
      </div>

      <div className="space-y-3 p-3 sm:p-4">
        {/* ── Horários ── */}
        <SecaoRecolhivel
          icon={<Clock />}
          title="Horários de envio"
          resumo={`${contar(horariosPadrao.length, "horário", "horários")} · último dia útil ${fmtHora(horaInicio)}–${fmtHora(horaFim)}`}
        >
          <div className="space-y-4">
            <div>
              <div className="flex items-center justify-between gap-2">
                <label className="text-xs font-medium text-muted-foreground">Dias úteis (seg–sex) — horários fixos</label>
                <div className="flex gap-1">
                  <button type="button" onClick={() => setHorariosPadrao([...HORAS_SELECIONAVEIS])} className="rounded px-1.5 py-0.5 text-[10px] font-medium text-primary hover:bg-primary/10">
                    Todos
                  </button>
                  <button type="button" onClick={() => setHorariosPadrao([])} className="rounded px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground hover:bg-muted">
                    Nenhum
                  </button>
                </div>
              </div>
              <div className="flex flex-wrap gap-1.5 mt-1.5">
                {HORAS_SELECIONAVEIS.map((h) => (
                  <ToggleChip key={h} active={horariosPadrao.includes(h)} onClick={() => toggleHora(h)}>
                    {fmtHora(h)}
                  </ToggleChip>
                ))}
              </div>
              <p className="text-[11px] text-muted-foreground mt-1.5">
                {horariosPadrao.length
                  ? `Envia às ${[...horariosPadrao].sort((a, b) => a - b).map(fmtHora).join(", ")}.`
                  : "Nenhum horário selecionado — não enviará nos dias normais."}
              </p>
            </div>

            <div className="rounded-lg border border-dashed border-border p-3">
              <label className="text-xs font-medium text-muted-foreground">Último dia útil do mês — de hora em hora</label>
              <div className="grid grid-cols-2 gap-3 sm:max-w-xs mt-1.5">
                <div>
                  <span className="text-[11px] text-muted-foreground">Início</span>
                  <Input type="number" min={0} max={23} value={horaInicio} onChange={(e) => setHoraInicio(Number(e.target.value))} />
                </div>
                <div>
                  <span className="text-[11px] text-muted-foreground">Fim</span>
                  <Input type="number" min={0} max={23} value={horaFim} onChange={(e) => setHoraFim(Number(e.target.value))} />
                </div>
              </div>
              <p className="text-[11px] text-muted-foreground mt-1.5">
                No último dia útil: envia de hora em hora das {fmtHora(horaInicio)} às {fmtHora(horaFim)}.
              </p>
            </div>
          </div>
        </SecaoRecolhivel>

        {/* ── Gerências no painel completo ── */}
        {gerentesDisponiveis.length > 0 && (
          <SecaoRecolhivel
            icon={<UsersRound />}
            title="Gerências no painel completo"
            resumo={`${gerentesDisponiveis.filter((g) => gerentesVisiveis.includes(g)).length} de ${gerentesDisponiveis.length} visíveis`}
          >
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <p className="text-[11px] text-muted-foreground">
                  Só as marcadas aparecem no painel completo. Gerência nova entra <span className="font-semibold">desmarcada</span>.
                </p>
                <div className="flex shrink-0 gap-1">
                  <button type="button" onClick={() => setGerentesVisiveis([...gerentesDisponiveis])} className="rounded px-1.5 py-0.5 text-[10px] font-medium text-primary hover:bg-primary/10">
                    Marcar todas
                  </button>
                  <button type="button" onClick={() => setGerentesVisiveis([])} className="rounded px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground hover:bg-muted">
                    Nenhuma
                  </button>
                </div>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {gerentesOrdenados.map((g) => {
                  const visivel = gerentesVisiveis.includes(g);
                  return (
                    <ToggleChip
                      key={g}
                      active={visivel}
                      onClick={() => toggleGerenteVisivel(g)}
                      variant="exclude"
                      title={visivel ? "Visível no painel — clique para ocultar" : "Oculta — clique para exibir"}
                    >
                      {g}
                    </ToggleChip>
                  );
                })}
              </div>
            </div>
          </SecaoRecolhivel>
        )}

        {/* ── Base da média ── */}
        <SecaoRecolhivel
          icon={<BarChart3 />}
          title="Base da Média diária de Venda"
          resumo={mediaBaseTodos ? "Todos os vendedores" : "Só com pedido"}
        >
          <div className="space-y-2">
            <p className="text-[11px] text-muted-foreground">
              Como somar a Média diária de Venda nas imagens. <span className="font-semibold">Todos os vendedores</span> bate com a
              planilha (o recorte lista todos; sem pedido = "R$ -"/-100%).
            </p>
            <div className="inline-flex overflow-hidden rounded-md border border-border">
              <button type="button" onClick={() => setMediaBaseTodos(true)} className={`px-3 py-1.5 text-xs font-medium transition-colors ${mediaBaseTodos ? "bg-primary text-primary-foreground" : "bg-muted/40 text-muted-foreground hover:bg-muted"}`}>
                Todos os vendedores
              </button>
              <button type="button" onClick={() => setMediaBaseTodos(false)} className={`border-l border-border px-3 py-1.5 text-xs font-medium transition-colors ${!mediaBaseTodos ? "bg-primary text-primary-foreground" : "bg-muted/40 text-muted-foreground hover:bg-muted"}`}>
                Só com pedido
              </button>
            </div>
          </div>
        </SecaoRecolhivel>

        {/* ── RCAs por área ── */}
        <SecaoRecolhivel
          icon={<Contact />}
          title="RCAs por área (recorte)"
          resumo={nGerencias === 0 ? "aguardando 1º envio" : `${rcasVisiveis} de ${totalRcas} · ${contar(nGerencias, "gerência", "gerências")}`}
        >
          <div className="space-y-3">
            {nGerencias === 0 ? (
              <p className="rounded-md border border-dashed border-border bg-muted/20 p-3 text-center text-[11px] italic text-muted-foreground">
                Os RCAs aparecem aqui após o primeiro envio (ou Atualizar) do bot.
              </p>
            ) : (
              <>
                <div className="relative">
                  <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground" />
                  <Input value={rcaBusca} onChange={(e) => setRcaBusca(e.target.value)} placeholder="Buscar RCA, sigla ou área…" className="h-8 pl-8 text-xs" />
                </div>
                <div className="space-y-2">
                  {Object.keys(rcasPorGerencia)
                    .sort((a, b) => a.localeCompare(b, "pt-BR"))
                    .map((area) => {
                      const q = rcaBusca.trim().toLowerCase();
                      const areaMatch = area.toLowerCase().includes(q);
                      const todosRcas = Object.keys(rcasPorGerencia[area] ?? {});
                      const filtrados = q === "" || areaMatch ? todosRcas : todosRcas.filter((r) => r.toLowerCase().includes(q));
                      if (filtrados.length === 0) return null;
                      const ordenados = selecionadosPrimeiro(filtrados, (r) => !rcasOcultos.includes(r));
                      const visiveis = todosRcas.filter((r) => !rcasOcultos.includes(r)).length;
                      return (
                        <div key={area} className="space-y-1.5 rounded-md border border-border bg-muted/10 p-2">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[11px] font-semibold text-foreground">
                              {area} <span className="font-normal tabular-nums text-muted-foreground">· {visiveis}/{todosRcas.length}</span>
                            </span>
                            <div className="flex shrink-0 gap-1">
                              <button type="button" onClick={() => definirRcasArea(todosRcas, true)} className="rounded px-1.5 py-0.5 text-[10px] font-medium text-primary hover:bg-primary/10">
                                Todos
                              </button>
                              <button type="button" onClick={() => definirRcasArea(todosRcas, false)} className="rounded px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground hover:bg-muted">
                                Nenhum
                              </button>
                            </div>
                          </div>
                          <div className="flex flex-wrap gap-1.5">
                            {ordenados.map((rca) => (
                              <ToggleChip
                                key={rca}
                                active={!rcasOcultos.includes(rca)}
                                onClick={() => toggleRcaVisivel(rca)}
                                variant="exclude"
                                size="sm"
                                title={!rcasOcultos.includes(rca) ? "No recorte — clique para esconder" : "Escondido — clique para incluir"}
                              >
                                {rca}
                              </ToggleChip>
                            ))}
                          </div>
                        </div>
                      );
                    })}
                </div>
              </>
            )}
          </div>
        </SecaoRecolhivel>

        <BarraSalvarPendente
          dirty={dirty}
          salvando={salvar.isPending}
          ultimaSalva={salvoEm}
          onDescartar={descartar}
          onSalvar={() => salvar.mutate({ envioId, horaInicio, horaFim, horariosPadrao, gerentesVisiveis, mediaBaseTodos, rcasOcultos })}
        />
      </div>
    </div>
  );
}
