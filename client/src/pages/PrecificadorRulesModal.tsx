import { Separator } from "@/components/ui/separator";
import RulesModal, { RuleItem, RulesSection } from "@/components/RulesModal";
import { ETAPAS, PC_FRETE_PADRAO, RETENCAO_DIAS, TIPO_ROTULO } from "@shared/precificador";

/**
 * Regras do painel **Formação de Preço** (Precificação · Cotação).
 *
 * Usa a casca padrão `RulesModal` — aberta pelo botão "Regras" do `PanelHeaderActions`.
 * As etapas e os valores vêm de `shared/precificador.ts` (fonte única): mudar a ordem/opcionalidade
 * das etapas ou o frete sugerido reflete aqui sozinho.
 */

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
};

export default function PrecificadorRulesModal({ open, onOpenChange }: Props) {
  return (
    <RulesModal
      open={open}
      onOpenChange={onOpenChange}
      title="Regras da Formação de Preço"
      description="As duas aplicações do painel, as etapas do fluxo, o que é obrigatório e o que fica registrado."
    >
      {/* O que o painel faz */}
      <RulesSection title="O que o painel faz">
        <p className="text-xs text-muted-foreground sm:text-sm">
          Duas aplicações no <strong>mesmo fluxo</strong>, escolhidas na primeira etapa. O registro
          nasce no clique em <strong>Começar</strong>, já gravando o usuário do portal, a data/hora e um
          número (id).
        </p>
        <div className="mt-3 space-y-2">
          <RuleItem
            label={TIPO_ROTULO.precificacao}
            value="regra tributária ou cliente"
            description="Formar o preço de venda dos produtos (uso interno)."
          />
          <RuleItem
            label={TIPO_ROTULO.cotacao}
            value="sempre cliente"
            description="Proposta de preço para um cliente específico — regra tributária fica indisponível."
          />
        </div>
      </RulesSection>

      <Separator />

      {/* Etapas */}
      <RulesSection title="Etapas do fluxo">
        <p className="mb-3 text-xs text-muted-foreground sm:text-sm">
          Uma pergunta por tela, com <strong>Voltar</strong> em todas. As marcadas como opcionais podem
          ser puladas.
        </p>
        <div className="space-y-2">
          {ETAPAS.map((e, i) => (
            <RuleItem
              key={e.id}
              label={`${i + 1}. ${e.titulo}`}
              value={e.opcional ? "opcional" : "obrigatória"}
              description={e.pergunta}
            />
          ))}
        </div>
      </RulesSection>

      <Separator />

      {/* Regras de preenchimento */}
      <RulesSection title="Regras de preenchimento">
        <div className="space-y-2">
          <RuleItem
            label="Região (SC/RS)"
            value="travada no registro"
            description="Vem da aba escolhida; trocar de aba com rascunho aberto pede confirmação para descartar."
          />
          <RuleItem
            label="Destino"
            value="um OU outro"
            description="Regra tributária ou cliente, nunca os dois — o servidor recusa a combinação inválida."
          />
          <RuleItem
            label="Contas correntes"
            value="sem repetir"
            description="Podem entrar várias, cada uma só uma vez; a verba de cada uma é valor OU percentual."
          />
          <RuleItem
            label="Investimento"
            value="só em cotação"
            description="É negociação com o cliente: o campo não aparece em precificação, e um valor enviado por outro caminho é descartado pelo servidor."
          />
          <RuleItem
            label="Frete"
            value={`${PC_FRETE_PADRAO}% sugerido`}
            description="Chega pré-preenchido nos parâmetros, mas é editável — e a etapa toda é opcional."
          />
          <RuleItem
            label="Investimento"
            value="valor OU percentual"
            description="Informe em reais ou em percentual — nunca os dois."
          />
        </div>
      </RulesSection>

      <Separator />

      {/* Produtos */}
      <RulesSection title="Produtos (itens)">
        <div className="space-y-2">
          <RuleItem
            label="Aplicação em massa"
            value="MC% · Markup · Verba R$ · Verba %"
            description="Preencha os campos desejados e aplique a todos os itens de uma vez; depois refine produto a produto."
          />
          <RuleItem
            label="Ajuste individual"
            value="sobrescreve o de massa"
            description="Editar a célula de um produto vale só para ele — use para tratar discrepâncias."
          />
          <RuleItem
            label="Cada produto"
            value="uma única vez"
            description="O mesmo produto não entra duas vezes no mesmo registro."
          />
        </div>
      </RulesSection>

      <Separator />

      {/* Observações */}
      <RulesSection title="Observações">
        <ul className="list-disc space-y-1.5 pl-4 text-[11px] text-muted-foreground sm:text-sm">
          <li>
            Ficam guardados no banco os <strong>últimos {RETENCAO_DIAS} dias</strong> de operação — o
            registro mais antigo sai automaticamente.
          </li>
          <li>
            Preço de venda, MC% e markup <strong>ainda não se recalculam entre si</strong>: as fórmulas
            estão em definição com o negócio.
          </li>
          <li>
            Enquanto uma consulta oficial não estiver publicada, a lista correspondente aparece com{" "}
            <strong>dados de exemplo</strong> (aviso em destaque no painel) — serve para validar o
            fluxo, não para decidir preço.
          </li>
        </ul>
      </RulesSection>
    </RulesModal>
  );
}
