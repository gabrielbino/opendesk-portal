import RulesModal, { RuleItem } from "@/components/RulesModal";
import { Separator } from "@/components/ui/separator";
import { DIAS_A_VENCER, SITUACOES } from "@shared/repasses";
import { SituacaoBadge } from "./SituacaoBadge";

const EXPLICA_SITUACAO = {
  Vigente: `O fim da vigência está a mais de ${DIAS_A_VENCER} dias.`,
  "A vencer": `Faltam ${DIAS_A_VENCER} dias ou menos para o fim — hora de renegociar. O dia do fim ainda vale.`,
  Vencido: "Passou do fim da vigência (a partir do dia seguinte). Renove com Atualizar e o PDF novo.",
} as const;

/** Regras do painel de Repasses — a versão operacional do docs/repasses-handoff.md. */
export default function RepassesRulesModal({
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
      title="Regras do painel de Repasses"
      description="Como a situação é calculada, como as regras do contrato viram repasse, a apuração, a leitura do PDF, o CNPJ e a exclusão."
    >
      <section>
        <h3 className="mb-2 font-semibold text-foreground">Situação do contrato</h3>
        <p className="mb-3 text-xs text-muted-foreground sm:text-sm">
          Para encerrar um contrato antes, ajuste a data de fim.
        </p>
        <div className="space-y-2">
          {SITUACOES.map((s) => (
            <div key={s} className="flex flex-col gap-1.5 rounded-md border border-border bg-muted/30 px-3 py-2.5 sm:flex-row sm:items-center sm:gap-3">
              <span className="shrink-0">
                <SituacaoBadge situacao={s} />
              </span>
              <p className="text-[11px] leading-relaxed text-muted-foreground sm:text-xs">{EXPLICA_SITUACAO[s]}</p>
            </div>
          ))}
        </div>
      </section>

      <Separator />

      <section>
        <h3 className="mb-2 font-semibold text-foreground">Regras do contrato (aba Regras)</h3>
        <p className="mb-3 text-xs text-muted-foreground sm:text-sm">
          A regra segue o contrato <strong>ao pé da letra</strong>: cada parte mostra o trecho de onde saiu. A apuração do
          repasse é feita nesta ordem:
        </p>
        <ol className="mb-3 list-decimal space-y-1.5 pl-4 text-[11px] text-muted-foreground sm:text-sm">
          <li>
            <strong>Escopo</strong>: entram só as compras dos CNPJs listados no contrato. CNPJ que é titular de um
            contrato e loja de outro vale nos dois (aviso em azul). Os outros cruzamentos com contrato de vigência
            cruzada aparecem em vermelho: loja dos dois (a compra seria paga duas vezes) ou titular dos dois (contrato
            cadastrado em duplicidade).
          </li>
          <li>
            <strong>Meta</strong>: todas as compras faturadas do escopo, de qualquer categoria. A devolução é descontada
            da meta e da base quando o contrato manda.
          </li>
          <li>
            <strong>Compra mínima</strong>: não atingida, o repasse do período é zero. Mínimo mensal num contrato
            trimestral vale para cada mês.
          </li>
          <li>
            <strong>Faixa</strong>: vale a maior faixa que a meta alcança, e o percentual dela vale para a base inteira
            (não só para o que passou do limite). "Acima de R$ X" não inclui X; "a partir de R$ X" inclui.
          </li>
          <li>
            <strong>Linhas</strong>: cada produto cai na <strong>primeira</strong> linha que o aceita, na ordem do
            contrato (por isso "OL Teuto" vem antes de "Demais OLs"). O que não cai em nenhuma linha conta para a meta e
            não gera repasse.
          </li>
          <li>
            <strong>Repasse</strong> = percentual da faixa × base de cada linha. Linha "pago pela indústria" é apurada,
            mas não soma no total da OpenDesk.
          </li>
          <li>
            <strong>Débitos pendentes</strong>: se o contrato exige e há débito na data do pagamento, o repasse fica
            suspenso.
          </li>
        </ol>
        <div className="space-y-2">
          <RuleItem
            label="OL"
            value="negociação à parte"
            description="Produto comprado em política OL só recebe por linha que nomeia OL. Todos os contratos tratam OL separado."
          />
          <RuleItem
            label="Categorias"
            value="Classificação de Fornecedores"
            description="Genéricos e Similares (inclui os medicamentos “Outros”, como decidido na curadoria) · Referência · Alimentos · Higiene e beleza · Correlatos. “Não medicamentos” = as três últimas."
          />
          <RuleItem
            label="Fabricantes citados"
            value="por código"
            description="Ecofitus (10, e a marca MOVA, 538525) e Maxinutri (176), pelo código de fabricante do ERP."
          />
          <RuleItem
            label="Teto"
            value="sobre a base"
            description="Ex.: Serena — a compra de OL que entra na base vai até 10% das compras totais."
          />
          <RuleItem
            label="Apuração × pagamento"
            value="podem diferir"
            description="Ex.: Farmalan apura por mês (gatilho mensal) e paga por trimestre."
          />
        </div>
        <h4 className="mb-2 mt-4 text-sm font-semibold text-foreground">Selos</h4>
        <div className="space-y-2">
          <RuleItem label="A revisar" value="transcrição" description="As regras vieram da leitura do PDF e ainda não foram conferidas pelo Trade." />
          <RuleItem label="Conferida" value="pelo Trade" description="Alguém comparou a regra com o PDF e confirmou." />
          <RuleItem
            label="Ambíguo"
            value="o texto não decide"
            description="O contrato deixa dúvida. A regra mostra a pergunta e a leitura que a conta usa até a resposta."
          />
          <RuleItem
            label="Respondida"
            value="decisão registrada"
            description="A dúvida foi respondida pelo negócio. A regra segue a resposta, e a pergunta continua à vista com quem respondeu e quando."
          />
          <RuleItem
            label="Não conforme"
            value="ajuste fora do texto"
            description="Alguém mudou a regra contra o que o contrato diz. Fica registrado com o motivo, quem e quando."
          />
        </div>
      </section>

      <Separator />

      <section>
        <h3 className="mb-2 font-semibold text-foreground">Apuração (aba Apuração)</h3>
        <p className="mb-3 text-xs text-muted-foreground sm:text-sm">
          Apurar busca no ERP as compras e as devoluções dos CNPJs do escopo, classifica cada produto pela Classificação
          de Fornecedores e aplica a regra do contrato. O resultado fica <strong>gravado</strong> com a memória de cálculo
          e a regra usada naquele dia.
        </p>
        <div className="space-y-2">
          <RuleItem
            label="Período"
            value="mês da vigência"
            description="O mês de calendário, recortado pela vigência. Contrato de apuração trimestral junta três meses a partir do início da vigência."
          />
          <RuleItem
            label="Compra"
            value="mês da emissão"
            description="Entra no mês em que a nota foi emitida (“compras faturadas”). Dúvida A23 em aberto: emissão ou pedido."
          />
          <RuleItem
            label="Devolução"
            value="mês da entrada"
            description="Toda devolução desconta, de qualquer motivo, no mês em que entrou. A compra do dia 30 que volta no dia 1º abate no mês seguinte — nenhuma fica de fora e nenhum mês pago é reaberto."
          />
          <RuleItem
            label="Linha da devolução"
            value="a da venda de origem"
            description="Devolução de produto comprado em OL abate o OL. A política vem da nota de origem; sem ela, da última compra do produto pela loja até o dia da devolução."
          />
          <RuleItem
            label="Reapurar"
            value="grava outra"
            description="Cada apuração fica no histórico do período; a mais recente é a que vale."
          />
          <RuleItem
            label="Fechar período"
            value="definitivo"
            description="Só depois do último dia. Período fechado não é reapurado: devolução lançada depois abate no próximo período aberto, e a memória diz de onde ela veio."
          />
          <RuleItem
            label="Débitos pendentes"
            value="não verificado"
            description="O portal ainda não consulta os títulos do cliente: a memória diz “não verificado”. Confira antes de pagar."
          />
        </div>
      </section>

      <Separator />

      <section>
        <h3 className="mb-2 font-semibold text-foreground">Leitura do PDF</h3>
        <p className="mb-3 text-xs text-muted-foreground sm:text-sm">
          Ao enviar o PDF, o portal lê o texto e pré-preenche os campos. Nada é gravado até a confirmação.
        </p>
        <div className="space-y-2">
          <RuleItem label="Verde — Do PDF" value="confiável" description="Saiu do trecho padrão do contrato; o trecho aparece sob o campo." />
          <RuleItem label="Âmbar — Confira" value="aproximado" description="Deduzido (ex.: 1ª faixa da escala como gatilho, grupo pelo nome do arquivo)." />
          <RuleItem label="Não encontrado" value="preencha" description="O PDF não trouxe o campo — filiais em anexo de imagem, por exemplo." />
          <RuleItem label="PDF escaneado" value="à mão" description="Imagem não tem texto para ler; os campos ficam para preencher." />
        </div>
        <p className="mt-3 text-[11px] text-muted-foreground sm:text-xs">
          Divergências no próprio PDF aparecem como aviso no topo do formulário.
        </p>
      </section>

      <Separator />

      <section>
        <h3 className="mb-2 font-semibold text-foreground">CNPJ</h3>
        <p className="mb-3 text-xs text-muted-foreground sm:text-sm">
          Os dois últimos dígitos do CNPJ são calculados a partir dos outros 12 (regra da Receita). Se a conta
          não fecha, nenhuma empresa pode ter aquele número e o contrato <strong>não é salvo</strong>.
        </p>
        <div className="space-y-2">
          <RuleItem
            label="CNPJ inválido"
            value="bloqueia"
            description="Validar o cadastro do cliente. O erro costuma estar no próprio contrato."
          />
          <RuleItem
            label="Correção pelo anexo"
            value="automática"
            description="Se o anexo traz a mesma razão social com um CNPJ que confere, a leitura usa esse e avisa."
          />
          <RuleItem label="CNPJ da OpenDesk" value="recusado" description="A OpenDesk é sempre a outra parte do contrato." />
        </div>
      </section>

      <Separator />

      <section>
        <h3 className="mb-2 font-semibold text-foreground">Exclusão</h3>
        <div className="space-y-2">
          <RuleItem
            label="Quem não é admin"
            value="pede"
            description="Informa o motivo; o contrato sai do painel e os administradores são avisados no sino. Nada é apagado até a decisão."
          />
          <RuleItem
            label="Administrador"
            value="decide"
            description="No filtro “Exclusão pendente”: Restaurar (o contrato volta) ou Confirmar. Quem pediu é avisado."
          />
          <RuleItem
            label="Exclusão confirmada"
            value="sem volta"
            description="PDF, taxas e filiais são apagados. Fica só o registro com o histórico e a foto dos dados."
          />
        </div>
      </section>

      <Separator />

      <section>
        <h3 className="mb-2 font-semibold text-foreground">Histórico e validação</h3>
        <ul className="list-disc space-y-1.5 pl-4 text-[11px] text-muted-foreground sm:text-sm">
          <li>Toda alteração (cadastro, edição, atualização com PDF, exclusão) entra no histórico com quem, quando e como estava antes.</li>
          <li>Razão social e CNPJ mudam só em <strong>Atualizar</strong> (novo PDF), que exige o motivo.</li>
          <li>O PDF só abre para quem tem acesso ao módulo — o link não funciona fora do portal.</li>
        </ul>
      </section>
    </RulesModal>
  );
}
