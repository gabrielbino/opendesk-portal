import type { ComponentType, ReactNode } from "react";
import {
  AlertTriangle,
  Building2,
  CalendarRange,
  CheckCircle2,
  FileText,
  MapPin,
  Percent,
  Plus,
  ShieldCheck,
  Trash2,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import {
  cnpjValido,
  ehCnpjDaOpenDesk,
  ESTADOS,
  GRUPOS,
  MENSAGEM_CNPJ_INVALIDO,
  soDigitos,
  type Estado,
  type Grupo,
} from "@shared/repasses";
import type { Confianca, ExtracaoContrato } from "@shared/repassesExtracao";
import { ROTULO_ESTADO, type Contrato, type TaxaRepasse } from "./contratoTela";

/** Recuo horizontal das faixas da modal (o mesmo do cabeçalho e do rodapé). */
export const FAIXA = "px-4 sm:px-6";

type CampoLido = Exclude<keyof ExtracaoContrato, "temTexto" | "alertas">;

const TOM_DA_CONFIANCA: Record<Confianca, { classe: string; rotulo: string }> = {
  alta: { classe: "text-emerald-700 dark:text-emerald-400", rotulo: "Do PDF" },
  media: { classe: "text-amber-700 dark:text-amber-400", rotulo: "Do PDF — confira" },
  baixa: { classe: "text-amber-700 dark:text-amber-400", rotulo: "Palpite — confira" },
};

/**
 * De onde saiu o valor do campo: o trecho do PDF, com a confiança da leitura. Campo que o PDF não
 * trouxe diz isso — em branco sem explicação, a pessoa não sabe se a leitura falhou ou se falta
 * no contrato.
 */
function OrigemDoCampo({ leitura, campo }: { leitura: ExtracaoContrato | null; campo: CampoLido }) {
  if (!leitura?.temTexto) return null;
  const lido = leitura[campo];
  if (!lido) {
    return <p className="text-[10px] text-muted-foreground">Não encontrado no PDF — preencha à mão.</p>;
  }
  const tom = TOM_DA_CONFIANCA[lido.confianca];
  return (
    <p className={cn("flex items-start gap-1 text-[10px] leading-snug", tom.classe)} title={lido.trecho}>
      <FileText className="mt-px h-3 w-3 flex-shrink-0" />
      <span className="min-w-0 break-words">
        <span className="font-semibold">{tom.rotulo}:</span> “{lido.trecho}”
      </span>
    </p>
  );
}

/**
 * O CNPJ digitado confere? Aparece ENQUANTO se digita — antes, a recusa só vinha num toast ao
 * salvar, e quem tinha copiado o número do próprio contrato não entendia por que ele "não valia"
 * (o da SERENA tinha dígitos trocados no preâmbulo: o número não existe).
 */
function SituacaoDoCnpj({ cnpj }: { cnpj: string }) {
  const digitos = soDigitos(cnpj);
  if (digitos.length === 0) return null;
  if (digitos.length !== 14) {
    return <p className="text-[10px] text-muted-foreground">{digitos.length} de 14 dígitos</p>;
  }
  if (ehCnpjDaOpenDesk(cnpj)) {
    return (
      <p className="text-[10px] font-medium text-rose-700 dark:text-rose-400">
        Este é o CNPJ da OpenDesk — informe o do parceiro.
      </p>
    );
  }
  return cnpjValido(cnpj) ? (
    <p className="flex items-center gap-1 text-[10px] font-medium text-emerald-700 dark:text-emerald-400">
      <CheckCircle2 className="h-3 w-3" /> CNPJ válido
    </p>
  ) : (
    <p
      className="text-[10px] font-medium leading-snug text-rose-700 dark:text-rose-400"
      title="Os dígitos verificadores não conferem — nenhuma empresa pode ter este número. O erro costuma estar no próprio contrato (dígitos trocados)."
    >
      {MENSAGEM_CNPJ_INVALIDO}
    </p>
  );
}

/** Topo do formulário de cadastro/renovação: o que a leitura fez e o que merece atenção. */
export function AvisoDaLeitura({ leitura }: { leitura: ExtracaoContrato | null }) {
  const lido = leitura?.temTexto;
  const alertas = leitura?.alertas ?? [];
  return (
    <div className="space-y-2">
      <div
        className={cn(
          "flex items-start gap-3 rounded-lg border px-3 py-2.5 text-xs sm:px-4 sm:py-3",
          lido
            ? "border-sky-200 bg-sky-50 text-sky-900 dark:border-sky-900 dark:bg-sky-950/40 dark:text-sky-200"
            : "border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200",
        )}
      >
        <ShieldCheck className="mt-0.5 h-4 w-4 flex-shrink-0" />
        <div className="min-w-0">
          <p className="font-semibold">Confira antes de confirmar.</p>
          <p className="mt-0.5">
            {lido
              ? "Os campos foram pré-preenchidos lendo o PDF aqui mesmo, no portal — nada sai da empresa. Cada campo mostra de onde saiu."
              : "Preencha os campos conforme o contrato."}{" "}
            Os dados só entram na base depois que você confirmar.
          </p>
        </div>
      </div>
      {alertas.length > 0 && (
        <ul className="space-y-1.5 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2.5 text-xs text-amber-900 sm:px-4 sm:py-3 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
          {alertas.map((a) => (
            <li key={a} className="flex items-start gap-2">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 flex-shrink-0" />
              <span className="min-w-0 break-words">{a}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Título de seção da modal: faixa fina, ícone + rótulo em caixa alta (padrão do ItemDetalheModal). */
export function TituloDaSecao({
  icon: Icone,
  children,
  extra,
}: {
  icon: ComponentType<{ className?: string }>;
  children: ReactNode;
  extra?: ReactNode;
}) {
  return (
    <div className={cn("flex items-center gap-2 bg-muted/40 py-2", FAIXA)}>
      <Icone className="h-3.5 w-3.5 text-muted-foreground" />
      <h3 className="min-w-0 flex-1 truncate text-xs font-semibold uppercase tracking-wide text-muted-foreground">
        {children}
      </h3>
      {extra}
    </div>
  );
}

const Campo = ({ children, className }: { children: ReactNode; className?: string }) => (
  <div className={cn("min-w-0 space-y-1.5", className)}>{children}</div>
);

/**
 * Formulário do contrato — cadastro, edição e renovação. Seções em faixas (um quadro só, sem card
 * dentro da modal); cada campo lido do PDF mostra a origem enquanto se confere.
 *
 * `identidadeTravada` (edição): parceiro e CNPJ ficam só leitura — a identidade muda na renovação.
 */
export function ContratoFormFields({
  contrato,
  onChange,
  identidadeTravada = false,
}: {
  contrato: Contrato;
  onChange: <K extends keyof Contrato>(chave: K, valor: Contrato[K]) => void;
  identidadeTravada?: boolean;
}) {
  const leitura = contrato.leitura ?? null;
  const origem = (campo: CampoLido) => <OrigemDoCampo leitura={leitura} campo={campo} />;

  const mudarTaxa = (idx: number, patch: Partial<TaxaRepasse>) =>
    onChange(
      "taxasRepasse",
      contrato.taxasRepasse.map((t, i) => (i === idx ? { ...t, ...patch } : t)),
    );
  const mudarFilial = (idx: number, valor: string) =>
    onChange(
      "filiais",
      contrato.filiais.map((f, i) => (i === idx ? valor : f)),
    );

  return (
    <div className="divide-y divide-border">
      <section>
        <TituloDaSecao icon={Building2}>Parceiro</TituloDaSecao>
        <div className={cn("grid grid-cols-1 gap-3 py-3 sm:grid-cols-2", FAIXA)}>
          <Campo className="sm:col-span-2">
            <Label htmlFor="rep-parceiro">
              Razão social <span className="text-rose-600">*</span>
            </Label>
            <Input
              id="rep-parceiro"
              value={contrato.parceiro}
              onChange={(e) => onChange("parceiro", e.target.value)}
              disabled={identidadeTravada}
            />
            {origem("parceiro")}
          </Campo>
          <Campo>
            <Label htmlFor="rep-cnpj">
              CNPJ <span className="text-rose-600">*</span>
            </Label>
            <Input
              id="rep-cnpj"
              value={contrato.cnpj}
              onChange={(e) => onChange("cnpj", e.target.value)}
              className="font-mono"
              inputMode="numeric"
              placeholder="00.000.000/0000-00"
              disabled={identidadeTravada}
            />
            {!identidadeTravada && <SituacaoDoCnpj cnpj={contrato.cnpj} />}
            {origem("cnpj")}
          </Campo>
          <Campo>
            <Label htmlFor="rep-apelido">Apelido interno</Label>
            <Input
              id="rep-apelido"
              value={contrato.apelidoInterno ?? ""}
              onChange={(e) => onChange("apelidoInterno", e.target.value)}
              placeholder="ex.: BETA-RS-2026"
              className="font-mono"
            />
          </Campo>
          {identidadeTravada && (
            <p className="text-[11px] text-muted-foreground sm:col-span-2">
              Razão social e CNPJ mudam só em <strong>Atualizar</strong> (novo PDF), que registra o motivo
              no histórico. Se for outra empresa, cadastre um novo contrato.
            </p>
          )}
          <Campo>
            <Label htmlFor="rep-estado">Estado</Label>
            <Select value={contrato.estado} onValueChange={(v) => onChange("estado", v as Estado)}>
              <SelectTrigger id="rep-estado" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {ESTADOS.map((e) => (
                  <SelectItem key={e} value={e}>
                    {ROTULO_ESTADO[e]} ({e})
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {origem("estado")}
          </Campo>
          <Campo>
            <Label htmlFor="rep-grupo">Grupo</Label>
            <Select value={contrato.grupo} onValueChange={(v) => onChange("grupo", v as Grupo)}>
              <SelectTrigger id="rep-grupo" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {GRUPOS.map((g) => (
                  <SelectItem key={g} value={g}>
                    {g}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {origem("grupo")}
          </Campo>
        </div>
      </section>

      <section>
        <TituloDaSecao icon={CalendarRange}>Vigência e gatilho</TituloDaSecao>
        <div className={cn("grid grid-cols-1 gap-3 py-3 sm:grid-cols-3", FAIXA)}>
          <Campo>
            <Label htmlFor="rep-ini">
              Início <span className="text-rose-600">*</span>
            </Label>
            <Input
              id="rep-ini"
              type="date"
              value={contrato.vigenciaInicio}
              onChange={(e) => onChange("vigenciaInicio", e.target.value)}
            />
            {origem("vigenciaInicio")}
          </Campo>
          <Campo>
            <Label htmlFor="rep-fim">
              Fim <span className="text-rose-600">*</span>
            </Label>
            <Input
              id="rep-fim"
              type="date"
              value={contrato.vigenciaFim}
              onChange={(e) => onChange("vigenciaFim", e.target.value)}
            />
            {origem("vigenciaFim")}
          </Campo>
          <Campo>
            <Label htmlFor="rep-gatilho">Gatilho mensal (R$)</Label>
            <Input
              id="rep-gatilho"
              type="number"
              inputMode="decimal"
              min={0}
              step={500}
              value={contrato.gatilhoMensal}
              onChange={(e) => onChange("gatilhoMensal", Number(e.target.value))}
              className="tabular-nums"
            />
            {origem("gatilhoMensal")}
          </Campo>
          <p className="text-[11px] text-muted-foreground sm:col-span-3">
            A situação (Vigente · A vencer · Vencido) sai da vigência — para encerrar antes, ajuste a data
            de fim.
          </p>
        </div>
      </section>

      <section>
        <TituloDaSecao
          icon={Percent}
          extra={
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-7 gap-1 text-xs"
              onClick={() => onChange("taxasRepasse", [...contrato.taxasRepasse, { categoria: "", percentual: 0 }])}
            >
              <Plus className="h-3.5 w-3.5" />
              Taxa
            </Button>
          }
        >
          Taxas de repasse
        </TituloDaSecao>
        <div className={cn("space-y-2 py-3", FAIXA)}>
          {origem("taxas")}
          {contrato.taxasRepasse.length === 0 ? (
            <p className="rounded-lg border border-dashed border-border px-3 py-4 text-center text-xs text-muted-foreground">
              Nenhuma taxa — use <strong>+ Taxa</strong> para cada categoria ou faixa do contrato.
            </p>
          ) : (
            contrato.taxasRepasse.map((t, idx) => (
              /* Mobile: categoria em cima, percentual + remover embaixo. `sm:`: tudo numa linha. */
              <div key={idx} className="flex flex-col gap-2 sm:flex-row sm:items-center">
                <Input
                  aria-label={`Categoria da taxa ${idx + 1}`}
                  value={t.categoria}
                  onChange={(e) => mudarTaxa(idx, { categoria: e.target.value })}
                  placeholder="Ex.: Genéricos, Geolab, faixa de compra…"
                  className="min-w-0 flex-1 text-sm"
                />
                <div className="flex items-center gap-2">
                  <div className="relative w-full sm:w-24">
                    <Input
                      aria-label={`Percentual da taxa ${idx + 1}`}
                      type="number"
                      inputMode="decimal"
                      step={0.1}
                      min={0}
                      max={100}
                      value={t.percentual}
                      onChange={(e) => mudarTaxa(idx, { percentual: Number(e.target.value) })}
                      className="pr-7 text-sm tabular-nums"
                    />
                    <span className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-xs font-semibold text-muted-foreground">
                      %
                    </span>
                  </div>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="h-9 w-9 shrink-0 text-muted-foreground hover:text-rose-600"
                    aria-label={`Remover a taxa ${idx + 1}`}
                    onClick={() => onChange("taxasRepasse", contrato.taxasRepasse.filter((_, i) => i !== idx))}
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>
              </div>
            ))
          )}
        </div>
      </section>

      <section>
        <TituloDaSecao
          icon={MapPin}
          extra={
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-7 gap-1 text-xs"
              onClick={() => onChange("filiais", [...contrato.filiais, ""])}
            >
              <Plus className="h-3.5 w-3.5" />
              Filial
            </Button>
          }
        >
          Filiais beneficiadas
        </TituloDaSecao>
        <div className={cn("grid grid-cols-1 gap-2 py-3 sm:grid-cols-2", FAIXA)}>
          <div className="sm:col-span-2">{origem("filiais")}</div>
          {contrato.filiais.length === 0 ? (
            <p className="text-xs text-muted-foreground sm:col-span-2">Nenhuma filial cadastrada.</p>
          ) : (
            contrato.filiais.map((f, idx) => (
              <div key={idx} className="flex items-center gap-2">
                <Input
                  aria-label={`Filial ${idx + 1}`}
                  value={f}
                  onChange={(e) => mudarFilial(idx, e.target.value)}
                  placeholder={`Filial ${idx + 1}`}
                  className="min-w-0"
                />
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="h-9 w-9 shrink-0 text-muted-foreground hover:text-rose-600"
                  aria-label={`Remover a filial ${idx + 1}`}
                  onClick={() => onChange("filiais", contrato.filiais.filter((_, i) => i !== idx))}
                >
                  <Trash2 className="h-4 w-4" />
                </Button>
              </div>
            ))
          )}
        </div>
      </section>

      <section>
        <TituloDaSecao icon={FileText}>Observações internas</TituloDaSecao>
        <div className={cn("space-y-1.5 py-3", FAIXA)}>
          {origem("observacoes")}
          <Textarea
            aria-label="Observações internas"
            value={contrato.observacoes ?? ""}
            onChange={(e) => onChange("observacoes", e.target.value)}
            placeholder="Periodicidade do pagamento, base de cálculo, renegociação prevista…"
            rows={3}
          />
        </div>
      </section>
    </div>
  );
}
