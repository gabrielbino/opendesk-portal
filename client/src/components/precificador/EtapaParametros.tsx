import NumericInput from "@/components/NumericInput";
import ValorPercentualInput from "./ValorPercentualInput";
import {
  PC_FRETE_PADRAO,
  PC_TXST_EXTRA_PADRAO,
  parametroAplicavel,
  type ParametrosValores,
  type TipoAplicacao,
  type Uf,
} from "@shared/precificador";

/**
 * Etapa 5 — **parâmetros**. Todos informados pelo operador:
 *   • comissão (%);
 *   • outras despesas (%) — o parâmetro `extra` da consulta de cálculo;
 *   • frete (%) — já chega sugerido em `PC_FRETE_PADRAO` (4%), editável;
 *   • investimento — valor R$ OU percentual (nunca os dois), **só em cotação**.
 *
 * Quais campos aparecem sai de `PARAMETROS_POR_TIPO` (shared) via `parametroAplicavel` — sem
 * `if (tipo === …)` espalhado aqui. O servidor descarta o que não se aplica de qualquer forma.
 *
 * Componente controlado; quem persiste é a página (mutation `salvarParametros`).
 */

/** Alias da forma compartilhada — o formulário não redefine os campos por conta própria. */
export type ParametrosForm = ParametrosValores;

export interface EtapaParametrosProps {
  value: ParametrosForm;
  onChange: (v: ParametrosForm) => void;
  /** Aplicação do registro: decide os campos exibidos. `null` (ainda não escolhida) mostra todos. */
  tipo: TipoAplicacao | null;
  /** Região do registro: a taxa extra sobre o ST só existe onde há ST (RS). */
  uf: Uf;
}

/** Campo de percentual simples (comissão/frete) com sufixo "%". */
function CampoPercentual({
  id,
  label,
  ajuda,
  value,
  onChange,
}: {
  id: string;
  label: string;
  ajuda?: string;
  value: number | null;
  onChange: (v: number | null) => void;
}) {
  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="text-sm font-medium text-foreground">
        {label}
      </label>
      <NumericInput
        id={id}
        value={value}
        onChange={onChange}
        min={0}
        max={100}
        sufixo="%"
        className="h-10"
      />
      {ajuda && <p className="text-xs text-muted-foreground">{ajuda}</p>}
    </div>
  );
}

export default function EtapaParametros({ value, onChange, tipo, uf }: EtapaParametrosProps) {
  const ctx = { tipo, uf };
  return (
    <div className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <CampoPercentual
          id="pc-comissao"
          label="Comissão"
          value={value.pcComissao}
          onChange={(pcComissao) => onChange({ ...value, pcComissao })}
        />
        {parametroAplicavel(ctx, "pcExtra") && (
          <CampoPercentual
            id="pc-extra"
            label="Outras despesas"
            ajuda="Entra na conta junto com comissão e frete."
            value={value.pcExtra}
            onChange={(pcExtra) => onChange({ ...value, pcExtra })}
          />
        )}
        <CampoPercentual
          id="pc-frete"
          label="Frete"
          ajuda={`Sugerido: ${PC_FRETE_PADRAO}%`}
          value={value.pcFrete}
          onChange={(pcFrete) => onChange({ ...value, pcFrete })}
        />
        {/* Só onde há ST (UFS_COM_ST): onde não há substituição tributária, o campo não aparece (PARAMETROS_SO_EM_UF). */}
        {parametroAplicavel(ctx, "pcTxStExtra") && (
          <CampoPercentual
            id="pc-txst-extra"
            label="Taxa extra sobre o ST"
            ajuda={`Sugerido: ${PC_TXST_EXTRA_PADRAO}%`}
            value={value.pcTxStExtra}
            onChange={(pcTxStExtra) => onChange({ ...value, pcTxStExtra })}
          />
        )}
      </div>

      {parametroAplicavel(ctx, "investimento") && (
        <div className="space-y-1.5">
          <span className="text-sm font-medium text-foreground">Investimento</span>
          <ValorPercentualInput
            value={value.investimento}
            onChange={(investimento) => onChange({ ...value, investimento })}
            ariaLabel="Investimento"
          />
          <p className="text-xs text-muted-foreground">
            Informe em reais <strong>ou</strong> em percentual — nunca os dois.
          </p>
        </div>
      )}
    </div>
  );
}
