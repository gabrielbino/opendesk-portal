import RulesModal, { RuleItem, RulesSection } from "@/components/RulesModal";
import {
  STATUS_AGUARDA_SOLICITANTE,
  STATUS_AGUARDANDO_ATENDIMENTO,
  STATUS_EM_ANDAMENTO,
  STATUS_RESOLVIDOS,
} from "@shared/suporteIndicadores";

/** Lista de status para leitura ("Em Andamento · Pendente Cliente · …"). */
const listar = (status: readonly string[]) => status.join(" · ");

/**
 * Regras dos Indicadores do Suporte — o que cada número conta e como as comparações são feitas.
 *
 * As listas de status saem das MESMAS constantes que os agregados usam (`@shared/suporteIndicadores`):
 * se uma etapa ganhar ou perder status, a modal acompanha sozinha, e a explicação não diverge do
 * número. As seções da visão geral só aparecem para quem a enxerga — explicar um painel que a
 * pessoa não tem seria ruído.
 */
export default function RegrasIndicadoresSuporteModal({
  open,
  onOpenChange,
  podeVerGeral,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  podeVerGeral: boolean;
}) {
  return (
    <RulesModal
      open={open}
      onOpenChange={onOpenChange}
      title="Regras dos Indicadores"
      description="O que cada indicador conta, de onde vêm as comparações e como interagir com o painel."
    >
      <RulesSection title="A regra que vale para tudo">
        <div className="space-y-2">
          <RuleItem
            label="Período"
            value="pela data de abertura"
            description="Todo número do painel fala dos chamados ABERTOS no período escolhido: quantos entraram, onde estão agora, em quanto tempo saíram e que nota receberam. Um chamado de junho resolvido ontem não entra num filtro de 7 dias."
          />
          <RuleItem
            label="Setor"
            value="de quem abriu"
            description="O setor do chamado é o do cadastro de quem o abriu, gravado na abertura e não editável. O “Por setor” mostra quem pede suporte, não para onde o chamado foi. Setor errado se corrige no cadastro da pessoa."
          />
          <RuleItem
            label="Backlog inteiro"
            value="“Todo o histórico”"
            description="Para ver tudo que segue sem resolução, de qualquer época, escolha “Todo o histórico” no período."
          />
          <RuleItem
            label="Período anterior"
            value="mesmo tamanho, logo antes"
            description="As comparações usam o intervalo do mesmo tamanho imediatamente antes do escolhido (30 dias → os 30 dias anteriores). Sem data inicial não há tamanho, então não há comparação."
          />
        </div>
      </RulesSection>

      {podeVerGeral && (
        <RulesSection title="As etapas — Visão geral">
          <p className="mb-2 text-xs text-muted-foreground sm:text-sm">
            Os três cartões depois de Entradas dividem as entradas pelo status de agora, sem
            sobrar nem repetir: <strong>aguardando + em andamento + já resolvidos = entradas</strong>.
          </p>
          <div className="space-y-2">
            <RuleItem
              label="Entradas"
              value="abertos no período"
              description="Tudo que chegou no período, qualquer que seja o status hoje."
            />
            <RuleItem
              label="Aguardando atendimento"
              value={listar(STATUS_AGUARDANDO_ATENDIMENTO)}
              description="Ninguém do suporte assumiu ainda. É a fila da triagem — o cartão fica âmbar enquanto houver algum."
            />
            <RuleItem
              label="Em andamento"
              value="saiu de Novos, sem resolução"
              description={`O suporte já está atuando: ${listar(STATUS_EM_ANDAMENTO)}. As esperas por terceiro (cliente, análise, ERP) entram aqui porque o chamado já tem dono.`}
            />
            <RuleItem
              label="Já resolvidos"
              value={listar(STATUS_RESOLVIDOS)}
              description="Saiu das mãos do suporte. “Aguardando Validação” já conta como resolvido: o atendimento terminou e falta só o aceite de quem abriu. Se o chamado for reaberto, volta para a etapa em que estiver."
            />
          </div>
        </RulesSection>
      )}

      <RulesSection title="As comparações (setinhas)">
        <div className="space-y-2">
          {podeVerGeral && (
            <RuleItem
              label="Entradas"
              value="variação %"
              description="Quantos chamados entraram a mais ou a menos que no período anterior. Cair aparece em verde: menos demanda chegando."
            />
          )}
          <RuleItem
            label="Já resolvidos"
            value="pontos percentuais"
            description="Compara a TAXA de resolução (resolvidos ÷ entradas), não a quantidade — que só acompanharia o volume: entrou metade, resolve-se metade, sem queda nenhuma. Ex.: 89% hoje contra 95% antes = −6 p.p."
          />
          <RuleItem
            label="Na mesma idade"
            value="comparação justa"
            description="O período anterior é olhado com o mesmo tempo que o atual teve até agora — conta só o que ele já tinha resolvido naquela altura. Sem isso o passado sempre pareceria melhor, só por ter tido um período inteiro a mais para resolver."
          />
          <RuleItem
            label="“sem base ainda”"
            value="sem comparação"
            description="Aparece quando não há período anterior (sem data inicial) ou quando ele não teve nenhum chamado. Melhor que inventar 0%."
          />
        </div>
      </RulesSection>

      <RulesSection title="Tempos e nota">
        <div className="space-y-2">
          {podeVerGeral && (
            <RuleItem
              label="1ª resposta"
              value="abertura → sair de Novos"
              description="Quanto o solicitante espera até alguém assumir. Considera os chamados do período que já saíram de Novos. Não abre lista ao clicar: a população dele não é a de nenhum outro cartão."
            />
          )}
          <RuleItem
            label="Tempo de resolução"
            value="mediana · média"
            description="Da abertura até a resolução, entre os chamados do período já resolvidos. A mediana fica em destaque porque um chamado esquecido por semanas puxa a média e não a mediana — média muito acima da mediana indica poucos chamados arrastados."
          />
          <RuleItem
            label="Tempo corrido"
            value="inclui noite e fim de semana"
            description="Os tempos não descontam fora do expediente: um chamado aberto na sexta à tarde e resolvido na segunda conta o fim de semana inteiro."
          />
          <RuleItem
            label="Nota"
            value="dos chamados do período"
            description="Média das avaliações dos chamados abertos no período — por isso pode diferir da aba Avaliações, que filtra pela DATA DA AVALIAÇÃO. Quem avaliou continua sigiloso. Chamado aberto para si mesmo não é avaliado."
          />
        </div>
      </RulesSection>

      {podeVerGeral && (
        <RulesSection title="Atendentes">
          <div className="space-y-2">
            <RuleItem
              label="Quem aparece"
              value="só usuários ativos"
              description="Atendentes com chamado do período na fila, resolvido ou avaliado. Usuário desabilitado sai da tabela e do filtro, mas os chamados dele seguem nos totais — por isso a soma da tabela pode ficar abaixo dos cartões."
            />
            <RuleItem
              label="Na fila"
              value="sem resolução"
              description="Chamados do período atribuídos ao atendente que ainda não foram resolvidos (aguardando + em andamento)."
            />
            <RuleItem
              label="Atendentes ativos"
              value="linhas da tabela"
              description="Quantos atendentes aparecem na tabela abaixo, pela mesma regra."
            />
          </div>
        </RulesSection>
      )}

      {podeVerGeral && (
        <RulesSection title="Como interagir">
          <div className="space-y-2">
            <RuleItem
              label="Clique no cartão"
              value="lista os chamados"
              description="Abre a lista dos chamados que formam aquele número, com os filtros em vigor. O painel não muda."
            />
            <RuleItem
              label="Clique na barra ou no atendente"
              value="filtra o painel inteiro"
              description="Clicar numa barra (status, categoria, prioridade, setor) ou na linha de um atendente liga o filtro e todos os números passam a falar só daquele recorte. Clique de novo para desligar."
            />
            <RuleItem
              label="Filtros combinados"
              value="OU dentro · E entre"
              description="Dois valores no mesmo filtro somam (Novos OU Em Andamento); filtros diferentes se cruzam (Técnico E Novos). “Não atribuído” e “Sem setor” isolam os chamados sem responsável ou sem setor."
            />
            <RuleItem
              label="Categoria"
              value="corrigível por admin"
              description="O admin pode corrigir a categoria na tela do chamado. A troca fica no histórico do chamado e passa a valer nos indicadores e na aba Avaliações."
            />
          </div>
        </RulesSection>
      )}

      <RulesSection title="Meu desempenho">
        <div className="space-y-2">
          <RuleItem
            label="Meu atendimento"
            value="só para quem atende"
            description="Aparece para quem já recebeu algum chamado: a sua fila, o que você resolveu, seus tempos e a sua nota. No período sem chamados, aparece zerado."
          />
          <RuleItem
            label="Meus chamados"
            value="o que você abriu"
            description="Os chamados que você abriu no período e onde eles estão."
          />
          <RuleItem
            label="Aguardam você"
            value={listar(STATUS_AGUARDA_SOLICITANTE)}
            description="Chamados parados esperando a sua resposta ou o seu aceite. Destravar depende de você — por isso o cartão pisca."
          />
        </div>
      </RulesSection>
    </RulesModal>
  );
}
