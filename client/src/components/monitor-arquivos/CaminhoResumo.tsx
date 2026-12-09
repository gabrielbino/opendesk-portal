import type { ReactNode } from "react";

import { contar } from "@/lib/plural";
import { trpc } from "@/lib/trpc";
import { descreverAgenda, formatarHoraMinuto } from "@shared/agenda";
import type { ConfigRow, ListaRow } from "./types";

/**
 * Configuração de UMA integração em modo LEITURA (modal de detalhe, antes do "Editar").
 *
 * Texto, não formulário travado: input desabilitado parece tela quebrada, ocupa o dobro da altura e
 * corta o caminho da pasta, que é justamente o que o operador quer ler e copiar. Mostra só o que a
 * integração USA — sem pasta de pedidos o bloco de pedidos não aparece, e sem lista o de listas.
 */
export default function CaminhoResumo({ config }: { config: ConfigRow }) {
  const destinosQuery = trpc.monitorArquivos.listDestinos.useQuery();
  const vinculosQuery = trpc.monitorArquivos.getVinculos.useQuery({ configId: config.id });
  const vinculados = new Set((vinculosQuery.data ?? []).map((v) => v.destinoId));
  const destinos = (destinosQuery.data ?? []).filter((d) => vinculados.has(d.id) || d.universal);
  /* Mesma consulta (e mesmo cache) do bloco "Listas de hoje" da modal: não custa uma ida a mais. */
  const listas = trpc.monitorArquivos.getListas.useQuery({ configId: config.id }).data ?? [];

  const agenda = descreverAgenda({
    diasSemana: config.diasSemana ?? [],
    horaInicio: config.horaInicio,
    horaFim: config.horaFim,
  });

  return (
    <div className="space-y-5">
      {config.observacoes && (
        <p className="whitespace-pre-wrap break-words text-sm text-foreground">{config.observacoes}</p>
      )}

      <Bloco titulo="Monitoramento">
        <Linha rotulo="Situação">{config.ativo ? "Ativa" : "Desligada — não monitora nem alerta"}</Linha>
        <Linha rotulo="Quando">{agenda}</Linha>
        <Linha rotulo="Varredura">a cada {config.intervaloVarreduraSeg} s</Linha>
      </Bloco>

      {config.caminho && (
        <Bloco titulo="Pedidos">
          <Linha rotulo="Pasta">
            <span className="break-all font-mono text-[13px]">{config.caminho}</span>
          </Linha>
          <Linha rotulo="Extensões">
            <span className="font-mono text-[13px]">
              {config.extensoesPendente.join(", ")} → {config.extensaoLida}
            </span>
          </Linha>
          <Linha rotulo="Prazos">
            travado após {config.slaLeituraMin} min sem leitura · amarelo após {config.gapSemPedidoMin} min
            sem pedido
          </Linha>
        </Bloco>
      )}

      {listas.length > 0 && (
        <Bloco titulo={listas.length > 1 ? `Listas (${listas.length})` : "Lista"}>
          <div className="space-y-4">
            {listas.map((l) => (
              <ListaResumo key={l.id} lista={l} />
            ))}
          </div>
        </Bloco>
      )}

      <Bloco titulo="Alertas no WhatsApp">
        <Linha rotulo="Destinos">
          {destinos.length === 0 ? (
            <span className="text-muted-foreground">Nenhum</span>
          ) : (
            <span className="flex flex-wrap gap-1.5">
              {destinos.map((d) => (
                <span
                  key={d.id}
                  className="inline-flex max-w-full items-center gap-1 rounded-md bg-muted px-2 py-0.5 text-xs"
                  title={d.universal ? "Universal — recebe de todas as integrações" : undefined}
                >
                  <span className="truncate">{d.nome}</span>
                  {d.universal && <span className="text-indigo-600 dark:text-indigo-300">· universal</span>}
                </span>
              ))}
            </span>
          )}
        </Linha>
        <Linha rotulo="Repetição">a cada {config.realertaMin} min enquanto o problema continuar</Linha>
      </Bloco>
    </div>
  );
}

function Bloco({ titulo, children }: { titulo: string; children: ReactNode }) {
  return (
    <section className="space-y-2">
      <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{titulo}</h3>
      <div className="space-y-2">{children}</div>
    </section>
  );
}

/** Rótulo em cima no celular, coluna fixa à esquerda a partir do `sm` — nada de linha estourando. */
function Linha({ rotulo, children }: { rotulo: string; children: ReactNode }) {
  return (
    <dl className="grid grid-cols-1 gap-0.5 sm:grid-cols-[7rem_1fr] sm:gap-3">
      <dt className="text-xs text-muted-foreground sm:pt-0.5">{rotulo}</dt>
      <dd className="min-w-0 text-sm text-foreground">{children}</dd>
    </dl>
  );
}

/** Como o coletor reconhece o arquivo da lista, em uma frase. */
function descreverArquivo(l: ListaRow): string {
  if (l.modoIdentificacao === "nome") return `${l.nomeArquivo ?? "—"} (nome exato)`;
  const exts = l.extensoes.join(", ") || "—";
  return `${contar(l.quantidadeEsperada, "arquivo", "arquivos")} ${exts}`;
}

/**
 * Configuração de cada lista — o "como está cadastrada". O status do dia (gerada/aguardando) fica
 * no bloco "Listas de hoje", no topo da modal; aqui não se repete.
 */
function ListaResumo({ lista }: { lista: ListaRow }) {
  return (
    <div className="space-y-2">
      <p className="flex flex-wrap items-center gap-x-2 text-sm font-medium text-foreground">
        <span className="min-w-0 break-words">{lista.rotulo}</span>
        {!lista.ativo && <span className="text-xs font-normal text-muted-foreground">· desligada</span>}
      </p>
      <Linha rotulo="Pasta">
        <span className="break-all font-mono text-[13px]">{lista.caminho}</span>
      </Linha>
      <Linha rotulo="Arquivo">
        <span className={lista.modoIdentificacao === "nome" ? "break-all font-mono text-[13px]" : undefined}>
          {descreverArquivo(lista)}
        </span>
      </Linha>
      <Linha rotulo="Prazo">gerada até {formatarHoraMinuto(lista.horaAlvo, lista.minutoAlvo)}</Linha>
    </div>
  );
}
