import { useMemo, useState } from "react";
import { Plus, Trash2, Wallet } from "lucide-react";

import { Button } from "@/components/ui/button";
import SearchCombobox, { type SearchComboboxOption } from "@/components/SearchCombobox";
import ValorPercentualInput from "./ValorPercentualInput";
import type { ValorOuPercentual } from "@shared/precificador";

/**
 * Etapa 3 — **contas correntes** da precificação.
 *
 * O operador adiciona quantas quiser, **uma de cada** (a conta já escolhida sai do dropdown; a PK
 * composta no banco é a garantia final), e para cada uma informa o valor OU o percentual de verba.
 *
 * Componente controlado: quem persiste é a página (mutation `salvarContas`).
 */

export interface ContaEscolhida {
  cdContaCorrente: number;
  descricao: string;
  verba: ValorOuPercentual | null;
}

export interface EtapaContasProps {
  opcoes: SearchComboboxOption[];
  loading?: boolean;
  contas: ContaEscolhida[];
  onChange: (contas: ContaEscolhida[]) => void;
}

export default function EtapaContas({ opcoes, loading, contas, onChange }: EtapaContasProps) {
  const [aAdicionar, setAAdicionar] = useState<number | null>(null);

  const jaEscolhidas = useMemo(() => new Set(contas.map((c) => c.cdContaCorrente)), [contas]);
  const disponiveis = useMemo(
    () => opcoes.filter((o) => !jaEscolhidas.has(o.value)),
    [opcoes, jaEscolhidas],
  );

  function adicionar(cod: number, opcao: SearchComboboxOption) {
    if (jaEscolhidas.has(cod)) return;
    onChange([...contas, { cdContaCorrente: cod, descricao: opcao.label, verba: null }]);
    setAAdicionar(null);
  }

  function remover(cod: number) {
    onChange(contas.filter((c) => c.cdContaCorrente !== cod));
  }

  function definirVerba(cod: number, verba: ValorOuPercentual | null) {
    onChange(contas.map((c) => (c.cdContaCorrente === cod ? { ...c, verba } : c)));
  }

  return (
    <div className="space-y-4">
      <div className="space-y-1.5">
        <SearchCombobox
          options={disponiveis}
          value={aAdicionar}
          onChange={adicionar}
          loading={loading}
          disabled={disponiveis.length === 0 && !loading}
          icon={<Wallet className="h-4 w-4 shrink-0 text-muted-foreground" />}
          placeholder={
            disponiveis.length === 0 && !loading
              ? "Todas as contas já foram adicionadas"
              : "Buscar conta corrente por código ou nome…"
          }
          searchPlaceholder="Buscar conta corrente…"
          emptyLabel="Nenhuma conta corrente encontrada."
        />
        <p className="text-xs text-muted-foreground">
          Adicione quantas quiser — cada conta corrente só pode entrar uma vez.
        </p>
      </div>

      {contas.length === 0 ? (
        <div className="rounded-lg border border-dashed border-border px-4 py-6 text-center">
          <Plus className="mx-auto mb-1.5 h-5 w-5 text-muted-foreground" />
          <p className="text-sm text-muted-foreground">Nenhuma conta corrente adicionada ainda.</p>
        </div>
      ) : (
        <ul className="space-y-2">
          {contas.map((c) => (
            <li
              key={c.cdContaCorrente}
              className="rounded-lg border border-border bg-background p-3 sm:p-3.5"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-foreground" title={c.descricao}>
                    {c.descricao}
                  </p>
                  <p className="text-xs tabular-nums text-muted-foreground">
                    Código {c.cdContaCorrente}
                  </p>
                </div>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={`Remover ${c.descricao}`}
                  onClick={() => remover(c.cdContaCorrente)}
                  className="h-8 w-8 shrink-0 text-muted-foreground hover:text-red-600"
                >
                  <Trash2 className="h-4 w-4" />
                </Button>
              </div>
              <ValorPercentualInput
                value={c.verba}
                onChange={(v) => definirVerba(c.cdContaCorrente, v)}
                ariaLabel={`Verba da conta ${c.descricao}`}
                className="mt-2.5"
              />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
