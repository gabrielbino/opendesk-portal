import { ChevronDown, Layers } from "lucide-react";

import { ACAO_GHOST } from "@/components/PanelHeaderActions";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useConfirmacao } from "@/hooks/useConfirmacao";
import type { PoliticaPescador } from "@shared/pescadorPoliticas";

/**
 * Seletor da política em análise, no cabeçalho do Pescador — só para quem EDITA (quem só lê vê a
 * política no subtítulo). Uma política por vez: trocar SUBSTITUI os dados da anterior nas três abas,
 * e por isso passa por confirmação. Enquanto uma carga roda, fica desabilitado (o botão Atualizar ao
 * lado está girando).
 */
export default function PoliticaSeletor({
  ativa,
  opcoes,
  ocupado,
  onTrocar,
}: {
  ativa: PoliticaPescador;
  opcoes: readonly PoliticaPescador[];
  ocupado: boolean;
  onTrocar: (id: number) => Promise<unknown>;
}) {
  const confirmacao = useConfirmacao();

  const escolher = (valor: string) => {
    const nova = opcoes.find((p) => String(p.id) === valor);
    if (!nova || nova.id === ativa.id) return;
    confirmacao.confirmar({
      title: `Analisar a política ${nova.rotulo}?`,
      description: `O painel passa a mostrar só a ${nova.nome} (${nova.id}). Triagem, Pedidos e Histórico da ${ativa.rotulo} serão substituídos — vale para todos que usam o Pescador. A carga leva cerca de 30 segundos.`,
      confirmLabel: "Trocar e atualizar",
      onConfirm: () => onTrocar(nova.id),
    });
  };

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className={ACAO_GHOST}
            disabled={ocupado}
            title={ocupado ? "Aguarde a atualização terminar para trocar de política" : "Trocar a política em análise"}
          >
            <Layers className="mr-1 h-4 w-4" />
            <span className="text-xs">{ativa.rotulo}</span>
            <ChevronDown className="ml-0.5 h-3.5 w-3.5 opacity-60" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-64">
          <DropdownMenuLabel className="text-xs font-medium text-muted-foreground">Política em análise</DropdownMenuLabel>
          <DropdownMenuSeparator />
          <DropdownMenuRadioGroup value={String(ativa.id)} onValueChange={escolher}>
            {opcoes.map((p) => (
              <DropdownMenuRadioItem key={p.id} value={String(p.id)} className="flex-col items-start gap-0">
                <span className="text-sm">{p.rotulo}</span>
                <span className="text-[11px] text-muted-foreground">
                  {p.nome} · {p.id}
                </span>
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
        </DropdownMenuContent>
      </DropdownMenu>
      {confirmacao.dialogo}
    </>
  );
}
