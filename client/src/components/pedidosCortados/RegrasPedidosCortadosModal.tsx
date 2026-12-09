import RulesModal, { RuleItem, RulesSection } from "@/components/RulesModal";
import { DIAS_PARA_TRAS, ROTULO_STATUS, SEM_MOTIVO } from "@shared/pedidosCortados";

/** As regras dos Pedidos Cortados, lidas das MESMAS constantes que a tela usa. */
export default function RegrasPedidosCortadosModal({ open, onOpenChange }: { open: boolean; onOpenChange: (v: boolean) => void }) {
  return (
    <RulesModal
      open={open}
      onOpenChange={onOpenChange}
      title="Regras dos Pedidos Cortados"
      description="O que aparece no painel, o que cada status significa e de onde vêm os números."
    >
      <RulesSection title="O que aparece">
        <RuleItem
          label="Só pedidos com corte"
          value="parcial ou total"
          description="Pedido 100% atendido não aparece. Pedido com qualquer item cortado aparece INTEIRO, com os itens atendidos também — para dar o tamanho do que o cliente pediu."
        />
        <RuleItem
          label="Origens"
          value="eletrônico + CFV"
          description="Pedido eletrônico (arquivo do cliente: OL, site, redes) e pedido de vendedor no CFV (layout ARTNEW)."
        />
        <RuleItem
          label="Período"
          value={`hoje + ${DIAS_PARA_TRAS} dias para trás`}
          description="O painel é para o caso de agora: a busca vai do dia vigente até a mesma data da semana passada. Pedido eletrônico entra pela data em que o ERP leu o arquivo; o CFV, pela data do pedido."
        />
        <RuleItem
          label="Desdobramento"
          value="pedido completo"
          description="Quando o ERP divide o pedido do cliente em mais de um pedido de venda, os desdobramentos aparecem juntos, dentro do mesmo pedido, cada um com o seu nº de venda e nota fiscal."
        />
      </RulesSection>

      <RulesSection title="Status">
        <RuleItem label={ROTULO_STATUS["REJEITADO TOTAL"]} value="nada atendido" description="Nenhuma unidade foi atendida (no item, ou em todos os itens do pedido)." />
        <RuleItem label={ROTULO_STATUS.PARCIAL} value="atendido em parte" description="Parte das unidades foi atendida — ou, no pedido, uns itens sim e outros não." />
        <RuleItem label={ROTULO_STATUS.APROVADO} value="tudo atendido" description="Só aparece em item, dentro de um pedido que teve corte em outro item." />
      </RulesSection>

      <RulesSection title="Números">
        <RuleItem
          label="Motivo"
          value="do item ou do pedido"
          description={`O motivo gravado no item. Quando o pedido inteiro foi recusado (ex.: valor mínimo), o ERP deixa o item sem motivo e o painel mostra o do pedido. Item cortado sem motivo nenhum aparece como "${SEM_MOTIVO}".`}
        />
        <RuleItem label="Preço" value="líquido" description="Preço unitário com o desconto do pedido já aplicado." />
        <RuleItem label="Valor cortado" value="solicitado − atendido" description="O que o cliente pediu e não recebeu, ao preço líquido." />
        <RuleItem label="Atendimento" value="% do valor" description="Valor atendido ÷ valor solicitado, somando todos os pedidos da tela." />
      </RulesSection>

      <RulesSection title="Monitoramento por política">
        <RuleItem
          label="O que avisa"
          value="pedido cortado"
          description="Pedido de uma das políticas escolhidas que teve corte do tipo marcado (total, parcial ou os dois). Pedido com mais de uma política entra se qualquer uma for monitorada."
        />
        <RuleItem
          label="Quando"
          value="a cada 5 min, na janela"
          description="O servidor olha os cortes do dia nos dias e no horário escolhidos, mesmo sem ninguém com o portal aberto. Ao abrir a janela, avisa o que foi cortado no dia e ainda não tinha sido avisado."
        />
        <RuleItem
          label="Uma vez por pedido"
          value="a partir do salvar"
          description="Cada pedido é avisado uma vez só. Os cortes de hoje que já existiam quando o monitoramento foi criado, mudou de política ou tipo, ou foi religado, não são avisados — evita uma rajada com o dia inteiro."
        />
        <RuleItem
          label="Em tela"
          value="até fechar"
          description="O alerta aparece em qualquer tela do portal para as pessoas escolhidas, com os pedidos e o botão Abrir. Fechar marca como visto (em qualquer aparelho); um corte novo volta a avisar."
        />
        <RuleItem
          label="WhatsApp"
          value="1 mensagem por verificação"
          description="Uma mensagem só, listando os pedidos novos daquela verificação — não uma por pedido, para não bloquear o número."
        />
        <RuleItem label="Quem configura" value="Editar no painel" description="O botão Monitoramento aparece para quem tem a permissão de editar Pedidos Cortados." />
      </RulesSection>

      <RulesSection title="Exportar">
        <p className="text-xs text-muted-foreground sm:text-sm">
          A planilha leva o que a tela mostra (com os filtros aplicados): a aba <strong>Pedidos</strong>, uma linha por
          desdobramento, e a aba <strong>Itens</strong>, em que cada linha repete os dados do pedido — quem recebe consegue
          filtrar no Excel sem precisar do portal.
        </p>
      </RulesSection>
    </RulesModal>
  );
}
