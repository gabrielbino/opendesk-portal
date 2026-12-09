import RulesModal, { RuleItem, RulesSection } from "@/components/RulesModal";

/** Regras da Classificação de Fornecedores (botão "Regras" do cabeçalho). */
export default function RegrasFornecedoresModal({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  return (
    <RulesModal
      open={open}
      onOpenChange={onOpenChange}
      title="Regras — Classificação de Fornecedores"
      description="Como cada produto ganha a categoria que o repasse dos contratos usa."
    >
      <RulesSection title="De onde vem a categoria do produto">
        <div className="space-y-2">
          <RuleItem
            label="1. Curadoria"
            value="vence tudo"
            description="Decisão gravada por uma pessoa sobre o produto. Não volta para a fila, a não ser que o NCM ou a classe tributária mudem no ERP."
          />
          <RuleItem
            label="2. Fornecedor"
            value="planilha ou tela"
            description="A categoria do fornecedor vale para todos os produtos dele. 'Não medicamento' deixa a subcategoria (alimento, higiene, correlato) com o NCM de cada produto."
          />
          <RuleItem
            label="3. Sugestão"
            value="NCM + classe tributária"
            description="Automática. Nunca troca a categoria sozinha: quando discorda do fornecedor, o produto fica com a do fornecedor e vai para a curadoria."
          />
          <RuleItem
            label="Chave"
            value="código do fabricante"
            description="É o código que o produto carrega no ERP. O cadastro de fornecedores tem várias razões sociais por empresa e o produto não aponta para nenhuma delas."
          />
        </div>
      </RulesSection>

      <RulesSection title="Categorias">
        <div className="space-y-2">
          <RuleItem label="Medicamento" value="+ tipo" description="O tipo (genérico, similar, referência, outros) vem da classe tributária, sem curadoria." />
          <RuleItem
            label="Genéricos e Similares"
            value="Outros = Sim"
            description="Genérico e similar entram; referência não. Os 'Outros' (liberados) entram por padrão, mas cada produto passa uma vez pela curadoria e a resposta fica gravada."
          />
          <RuleItem label="Alimento e suplemento · Higiene e beleza · Correlato" value="não medicamento" description="O contrato escolhe quais faixas incluem cada uma." />
        </div>
      </RulesSection>

      <RulesSection title="O que cai na curadoria">
        <div className="space-y-2">
          <RuleItem label="Fornecedor sem categoria" value="classifique o fornecedor" description="Resolvido de uma vez ao dar categoria a ele (ou decida produto a produto)." />
          <RuleItem label="Sugestão diverge" value="decidir" description="Ex.: fornecedor de medicamento com produto de NCM de suplemento." />
          <RuleItem label="Medicamento 'Outros'" value="confirmar" description="Entra ou não em Genéricos e Similares." />
          <RuleItem label="NCM mudou" value="revisar" description="A decisão foi tomada para outro NCM ou classe tributária." />
        </div>
      </RulesSection>

      <RulesSection title="Permissões e alerta">
        <div className="space-y-2">
          <RuleItem label="Ler" value="ver" description="Painel, histórico e exportações." />
          <RuleItem label="Criar" value="importar" description="Subir a planilha de categorias por fornecedor." />
          <RuleItem label="Editar" value="classificar" description="Categoria do fornecedor na tela, curadoria e configuração do alerta." />
          <RuleItem label="Excluir" value="tirar" description="Tirar a categoria de um fornecedor e desfazer decisões da curadoria." />
          <RuleItem
            label="Alerta WhatsApp"
            value="intervalo configurável"
            description="Enquanto houver pendência, avisa e repete no intervalo escolhido, dentro da janela. Quando zera, manda o 'resolvido' e para."
          />
        </div>
      </RulesSection>
    </RulesModal>
  );
}
