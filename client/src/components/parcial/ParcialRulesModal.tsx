import RulesModal, { RuleItem, RulesSection } from "@/components/RulesModal";
import { Separator } from "@/components/ui/separator";

/**
 * Regras do Envio de Parcial — responde as dúvidas do usuário sobre de onde vêm os dados, como as
 * médias/RCAs são apuradas (as decisões de negócio da consulta do ERP) e o que cada ação do bot faz.
 * Segue o padrão de modal de Regras do projeto (`RulesModal` + `RulesSection`/`RuleItem`).
 * Abre pelo botão "Regras" do header — não crie botão avulso.
 */
export default function ParcialRulesModal({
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
      title="Regras do Envio de Parcial"
      description="De onde vêm os dados, como médias e RCAs são apurados, horários de envio e o que cada ação do bot faz."
    >
      <RulesSection title="Como funciona">
        <p className="text-xs leading-relaxed text-muted-foreground sm:text-sm">
          Este painel controla um <strong>bot</strong> que roda num servidor da OpenDesk. É o bot que
          consulta o ERP, calcula as médias, gera a imagem do "Panorama de Pedidos Sem ST" e a
          envia no WhatsApp para os grupos e contatos configurados. O portal mostra o estado, as imagens de
          prévia, o log, as configurações e os comandos (pausar, enviar, atualizar) para o bot. Há um
          envio por <strong>região</strong> (abas SC e RS).
        </p>
      </RulesSection>

      <Separator />

      <RulesSection title="Médias e quais RCAs aparecem">
        <div className="space-y-2">
          <RuleItem
            label="Média diária de Venda"
            value="faturamento ÷ dias com venda"
            description="Soma o faturamento líquido dos últimos 5 dias úteis e divide pelo nº de dias em que REALMENTE houve venda (não por 5 fixo). O valor vem do ERP, faturado por nota."
          />
          <RuleItem
            label="Quais RCAs aparecem no recorte"
            value="só quem vendeu na janela"
            description="A lista por área traz apenas RCAs que (1) tiveram nota nos últimos 10 dias E (2) faturaram nos 5 dias da conta. Um RCA cadastrado e ativo que NÃO vendeu na janela não aparece — a média é por faturamento."
          />
          <RuleItem
            label="SC × RS"
            value="gerências diferentes"
            description="No SC, só as gerências GVSC CAPITAL, GVSC OESTE, GVSC NORTE e GV KEY ACCOUNT entram; no RS, todas entram. Um RCA numa gerência fora dessa lista não aparece no SC. Para incluir uma gerência nova no SC é preciso ajustar a consulta."
          />
          <RuleItem
            label="GV KEY ACCOUNT (Key Account)"
            value="SC + RS juntos"
            description="O recorte dessa gerência une os RCAs de SC e RS numa imagem só, cada RCA com a média do seu estado. No painel completo de cada região, porém, só entram os RCAs 'da casa' daquela região."
          />
        </div>
      </RulesSection>

      <Separator />

      <RulesSection title="O que você escolhe nas Configurações">
        <div className="space-y-2">
          <RuleItem
            label="Base da Média: Todos os vendedores"
            value="= planilha"
            description="O recorte lista todos os vendedores da área que a consulta retornou; quem não vendeu aparece como 'R$ -'/-100%. Bate com a planilha."
          />
          <RuleItem
            label="Base da Média: Só com pedido"
            value="enxuto"
            description="Lista e soma apenas os RCAs com pedido no momento da consulta."
          />
          <RuleItem
            label="Gerências no painel completo"
            value="só as marcadas"
            description="Só as gerências marcadas aparecem no painel completo (o que vai para os grupos). Gerência nova entra DESMARCADA — marque para exibir."
          />
          <RuleItem
            label="RCAs por área (recorte)"
            value="esconder tira da conta"
            description="Desmarcar um RCA no recorte o remove da imagem E da Média/Total daquela área — NÃO é só visual. Use para tirar RCAs que não deveriam contar na área."
          />
        </div>
      </RulesSection>

      <Separator />

      <RulesSection title="Horários de envio (dias úteis)">
        <div className="space-y-2">
          <RuleItem
            label="Demais dias do mês"
            value="horários fixos"
            description="Envia só nos horários marcados (ex.: 11h, 13h, 15h, 17h, 19h)."
          />
          <RuleItem
            label="Último dia útil do mês"
            value="de hora em hora"
            description="Nesse dia envia de hora em hora, da hora de início à de fim configuradas."
          />
        </div>
        <p className="mt-2 text-[11px] text-muted-foreground sm:text-xs">
          Nunca envia em fim de semana. "Próximo envio" no topo mostra o próximo disparo calculado.
        </p>
      </RulesSection>

      <Separator />

      <RulesSection title="Atualizar (manual e automático)">
        <div className="space-y-2">
          <RuleItem
            label="Botão Atualizar"
            value="recalcula SEM enviar"
            description="Pede ao bot para recalcular as médias/RCAs e gerar as imagens da base AGORA, sem mandar no WhatsApp. Serve para destravar dados defasados fora dos horários de envio. Mostra 'Atualizando...' até o bot republicar."
          />
          <RuleItem
            label="Atualização automática"
            value="a cada 30 min"
            description="Nos dias úteis, das 07h às 20h, o portal manda o bot recalcular da base sozinho (sem enviar), para os dados ficarem frescos entre um envio e outro."
          />
          <RuleItem
            label='"Dados de HH:mm"'
            value="frescor"
            description="O horário no topo é quando o bot gerou pela última vez as imagens/médias/RCAs desta região. O pontinho verde indica que o bot está online."
          />
        </div>
      </RulesSection>

      <Separator />

      <RulesSection title="Ações do bot">
        <div className="space-y-2">
          <RuleItem
            label="Enviar agora"
            value="envia já"
            description="Dispara o envio imediato para TODOS os destinos habilitados daquela região (manda no WhatsApp)."
          />
          <RuleItem
            label="Pausar / Iniciar"
            value="por região"
            description="Pausa (ou retoma) os envios automáticos daquela região. Com o envio pausado, o bot não dispara nos horários."
          />
          <RuleItem
            label="Habilitado"
            value="liga/desliga"
            description="Interruptor da região inteira: desligado, aquele envio não é processado nem agendado."
          />
          <RuleItem
            label="Conectar WhatsApp"
            value="QR"
            description="Abre o QR Code para parear a conta do bot. Escaneie com o WhatsApp do número do bot quando ele estiver aguardando pareamento."
          />
          <RuleItem
            label="Reconectar WhatsApp"
            value="~10s"
            description="Reinicia só a conexão do WhatsApp (mantém a sessão, sem novo QR), no mesmo processo — não recarrega o código nem troca a versão. Use quando o WhatsApp travar/cair mas o bot seguir online."
          />
          <RuleItem
            label="Reiniciar processo"
            value="~1 min"
            description="Encerra o processo do bot; o serviço sobe de novo em até ~1 minuto, recarregando o código (versão) atualizado. Use depois de publicar código novo ou para um reset completo."
          />
          <RuleItem
            label="Desconectar WhatsApp"
            value="logout + novo QR"
            description="Faz logout da conta conectada (o dispositivo some do celular) e o bot para de enviar até parear de novo — um novo QR aparece aqui. Use para trocar o número/conta."
          />
        </div>
        <p className="mt-2 text-[11px] text-muted-foreground sm:text-xs">
          Com o bot <strong>offline</strong>, as ações e configurações ficam salvas e são aplicadas assim que
          ele voltar a se conectar.
        </p>
      </RulesSection>

      <Separator />

      <RulesSection title="Destinatários">
        <p className="text-xs leading-relaxed text-muted-foreground sm:text-sm">
          <strong>Grupos</strong> recebem o painel completo (todas as gerências visíveis).
          <strong> Contatos particulares</strong> podem receber o <strong>recorte por área</strong> (só as
          gerências escolhidas, empilhadas numa imagem). Cadastre uma vez em "Contatos &amp; grupos" e vincule
          a cada região com o filtro desejado. O botão ✈ de cada destino <strong>envia só para ele</strong>
          (teste), sem mexer nos demais.
        </p>
      </RulesSection>
    </RulesModal>
  );
}
