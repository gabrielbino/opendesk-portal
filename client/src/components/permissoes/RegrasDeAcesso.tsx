import { Separator } from "@/components/ui/separator";
import RulesModal, { RuleItem, RulesSection } from "@/components/RulesModal";

/**
 * As regras de acesso do portal, em linguagem de quem administra.
 *
 * Uma modal só para as DUAS telas que mexem nisto (`/grupos-permissoes` e `/admin/usuarios`),
 * porque o modelo é um só — descrever "as regras dos grupos" separado de "as regras das
 * permissões" daria duas explicações da mesma coisa, que é exatamente como elas divergem.
 *
 * Abre pelo botão "Regras" do `PanelHeaderActions`, como nos painéis de estoque.
 *
 * Atenção ao manter: o que está escrito aqui é contrato com o operador. Quando uma regra do
 * servidor mudar, este texto muda no mesmo commit — foi o que faltou quando o grupo virou
 * referência viva e as modais de confirmação continuaram prometendo o comportamento antigo.
 */

interface RegrasDeAcessoProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export default function RegrasDeAcesso({ open, onOpenChange }: RegrasDeAcessoProps) {
  return (
    <RulesModal
      open={open}
      onOpenChange={onOpenChange}
      title="Como funcionam os acessos do portal"
      description="Regras de grupos, permissões individuais e o que cada gesto da tela provoca."
    >
      <RulesSection title="De onde vem o acesso de uma pessoa">
        <p className="mb-3 text-muted-foreground">
          O que alguém enxerga no portal é a <strong className="text-foreground">soma</strong> de
          duas coisas: o que o <strong className="text-foreground">grupo</strong> dela concede mais
          o que foi concedido <strong className="text-foreground">a ela</strong> em particular.
          Nunca é uma subtraindo a outra.
        </p>
        <div className="space-y-2">
          <RuleItem
            label="Grupo de acesso"
            value="vale na hora"
            description="É o caminho normal. Editar um grupo muda o acesso de todos que estão nele imediatamente, sem precisar mexer em ninguém um por um."
          />
          <RuleItem
            label="Acesso individual"
            value="soma ao grupo"
            description="Para a exceção: alguém do Comercial que também precisa de um painel de Compras. Fica só nessa pessoa e sobrevive a qualquer edição do grupo."
          />
          <RuleItem
            label="Administrador"
            value="vê tudo"
            description="O papel de admin passa por cima de grupo e de permissão individual. Por isso a modal de acessos nem aparece para quem é admin."
          />
        </div>
      </RulesSection>

      <Separator />

      <RulesSection title="Para TIRAR acesso, mexa no grupo">
        <p className="mb-3 text-muted-foreground">
          Como as duas fontes se somam, desmarcar na pessoa o que vem do grupo não tira nada — o
          grupo devolveria. Por isso esses itens aparecem{" "}
          <strong className="text-foreground">travados com cadeado</strong> na modal de acessos, em
          vez de oferecerem uma caixinha que não obedece.
        </p>
        <div className="space-y-2">
          <RuleItem
            label="Tirar de uma pessoa só"
            value="mover de grupo"
            description="Mude a pessoa para um grupo que não concede aquilo, ou tire-a do grupo. Os acessos individuais dela continuam."
          />
          <RuleItem
            label="Tirar de todo o grupo"
            value="editar o grupo"
            description="Desmarque o módulo no grupo. Todos que estão nele perdem na hora — inclusive quem já estava lá há meses."
          />
          <RuleItem
            label="Tirar o acesso inteiro"
            value="desabilitar a pessoa"
            description="Desabilitar tira do portal e some dos seletores, preservando o histórico dela. É o gesto do desligamento; excluir apaga o histórico junto."
          />
        </div>
      </RulesSection>

      <Separator />

      <RulesSection title="O grupo padrão">
        <p className="mb-3 text-muted-foreground">
          Quem se cadastra sozinho pelo portal, com e-mail do domínio, entra direto no grupo marcado
          como <strong className="text-foreground">Padrão</strong> — sem aprovação de ninguém.
        </p>
        <div className="space-y-2">
          <RuleItem
            label="Só um grupo pode ser padrão"
            value="marcar troca"
            description="Marcar um desmarca o anterior. A pergunta 'em que grupo cai quem se cadastra' tem uma resposta só."
          />
          <RuleItem
            label="Sem padrão marcado"
            value="entra sem nada"
            description="A conta é criada, a pessoa entra e o portal abre vazio até um admin conceder acesso. Os admins recebem aviso no sino quando isso acontece."
          />
          <RuleItem
            label="É decisão de segurança"
            value="revise o que ele abre"
            description="Tudo que o grupo padrão concede passa a valer para qualquer pessoa com caixa no domínio, sem revisão humana. Quanto mais ele abre, maior o alcance de um cadastro indevido."
          />
        </div>
      </RulesSection>

      <Separator />

      <RulesSection title="As quatro ações de cada módulo">
        <p className="mb-3 text-muted-foreground">
          Cada módulo é concedido por ação, não em bloco. A sigla ao lado do nome resume o que está
          ligado.
        </p>
        <div className="space-y-2">
          <RuleItem
            label="Visualizar"
            value="L"
            description="Abre o módulo. É a ação que decide se a pessoa VÊ o painel — as outras três só existem sobre ela."
          />
          <RuleItem label="Criar" value="C" description="Incluir registro novo dentro do módulo." />
          <RuleItem label="Editar" value="E" description="Alterar registro existente. Em vários módulos é também o que libera configurar o painel." />
          <RuleItem label="Excluir" value="X" description="Apagar registro. Costuma ser a única que se concede com parcimônia." />
        </div>
        <p className="mt-3 text-muted-foreground">
          Clicar no checkbox do <strong className="text-foreground">módulo</strong> liga as quatro
          de uma vez; clicando de novo, desliga todas. Um módulo com acesso parcial{" "}
          <strong className="text-foreground">desliga</strong> ao ser clicado — ele aparece marcado,
          e clicar em algo marcado desmarca.
        </p>
      </RulesSection>

      <Separator />

      <RulesSection title="Hubs e submódulos">
        <p className="text-muted-foreground">
          Os títulos em negrito (Suporte, Gestão de Negócios, Indicadores…) são apenas agrupamentos —
          não existem como permissão. Quem decide acesso é sempre a{" "}
          <strong className="text-foreground">folha</strong>. O checkbox do agrupamento é um atalho
          que marca ou desmarca todas as folhas dele, inclusive as escondidas pela busca, porque é o
          que o rótulo promete. O card do hub aparece no portal quando a pessoa tem{" "}
          <strong className="text-foreground">qualquer</strong> folha dentro dele.
        </p>
      </RulesSection>

      <Separator />

      <RulesSection title="O que cada gesto provoca">
        <div className="space-y-2">
          <RuleItem
            label="Editar um grupo"
            value="todos, na hora"
            description="Vale imediatamente para quem está nele. Não existe passo de sincronizar."
          />
          <RuleItem
            label="Mover alguém de grupo"
            value="troca o bloco"
            description="O que vinha do grupo antigo sai e entra o do novo. O que foi concedido individualmente a ela não é afetado."
          />
          <RuleItem
            label="Excluir um grupo"
            value="derruba o acesso"
            description="Quem estava nele perde tudo o que ele concedia, ficando só com o individual. Não dá para desfazer."
          />
          <RuleItem
            label="Criar usuário pelo admin"
            value="cai no padrão"
            description="Sem escolher grupo na modal de criação, a conta entra no grupo padrão — o mesmo de quem se cadastra sozinho."
          />
        </div>
      </RulesSection>
    </RulesModal>
  );
}
