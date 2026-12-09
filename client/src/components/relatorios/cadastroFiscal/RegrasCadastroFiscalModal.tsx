import RulesModal, { RuleItem, RulesSection } from "@/components/RulesModal";
import { MAX_PRODUTOS_NA_MENSAGEM } from "@shared/cadastroFiscal";

/** Regras do painel Cadastro Fiscal - Produto (aberta pelo botão "Regras" do header). */
export default function RegrasCadastroFiscalModal({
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
      title="Regras — Cadastro Fiscal - Produto"
      description="Como o painel identifica os produtos com cadastro fiscal inconsistente e como funciona o alerta por WhatsApp."
    >
      <RulesSection title="O que entra na lista">
        <div className="space-y-2">
          <RuleItem
            label="Classe tributária"
            value="contém FCIA POP"
            description="Produtos cuja classe tributária (CT) do estabelecimento 1 (SC) tem 'FCIA POP' na descrição."
          />
          <RuleItem
            label="Preço de referência"
            value="zero ou vazio"
            description="O 'Prç Ref. FCIA POP' do cadastro do produto não foi preenchido. Corrigido o preço no ERP, o produto sai da lista na próxima atualização."
          />
          <RuleItem
            label="Fonte"
            value="consulta 1040"
            description="Consulta produto_farmacia_popular da API do ERP, ao vivo. Lista vazia = cadastro em dia."
          />
          <RuleItem
            label="Atualização da tela"
            value="a cada 15 min"
            description="A lista se atualiza sozinha a cada 15 minutos, mesmo com a aba em segundo plano. O botão Atualizar busca na hora."
          />
        </div>
      </RulesSection>

      <RulesSection title="Alerta por WhatsApp">
        <div className="space-y-2">
          <RuleItem
            label="Quando"
            value="de hora em hora"
            description="Nos dias e horas configurados (padrão: segunda a sexta, das 08h às 18h, a das 18h incluída), horário de Brasília."
          />
          <RuleItem
            label="Só com problema"
            value="lista vazia = silêncio"
            description="Se a consulta não trouxer produto, nenhuma mensagem é enviada."
          />
          <RuleItem
            label="Mensagem"
            value={`contagem + até ${MAX_PRODUTOS_NA_MENSAGEM}`}
            description={`Traz quantos produtos estão pendentes e lista os ${MAX_PRODUTOS_NA_MENSAGEM} primeiros (código – nome), com o link para este painel.`}
          />
          <RuleItem
            label="Quem configura"
            value="permissão Editar"
            description="Ligar/desligar, escolher os contatos e a agenda exigem a permissão Editar neste painel."
          />
        </div>
      </RulesSection>
    </RulesModal>
  );
}
