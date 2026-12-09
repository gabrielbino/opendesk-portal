import type { ReactNode } from "react";
import RulesModal, { RuleItem, RulesSection } from "@/components/RulesModal";
import { COLUNAS_CUSTO } from "@shared/importacaoCustos";
import {
  CURVAS,
  CURVA_PRAZO_LIMITE,
  FAIXAS_SEMAFORO,
  LINEAR_DIAS_ATE_LIMITE,
  LINEAR_TAXA_REDUCAO,
  MESES_DA_MEDIA,
  PRAZO_LIMITE_HB,
  SHARE_FINAL_CURVA,
  TAXAS_CURVA,
  coberturaDias,
  faltaParaCobrir,
  sugestaoDeCompra,
} from "@shared/mapaCompras";
import { SeloEstado } from "./TabelaMapaUnificado";

const pc = (n: number) => `${Math.round(n * 100)}%`;
const int = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 0 });
const dec = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 2 });
const brl = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });

/**
 * Uma fórmula como se confere de cabeça: o nome do que se calcula à esquerda, a conta à direita.
 * Local desta modal — o `RuleItem` padrão põe o valor num selo curto, que não comporta uma conta.
 */
function Formula({ passos }: { passos: { nome: string; conta: ReactNode }[] }) {
  return (
    <dl className="divide-y rounded-md border border-border bg-muted/30 text-[11px] sm:text-xs">
      {passos.map((p) => (
        <div key={p.nome} className="grid grid-cols-1 gap-0.5 px-3 py-2 sm:grid-cols-[9rem_minmax(0,1fr)] sm:gap-3">
          <dt className="font-medium text-foreground">{p.nome}</dt>
          <dd className="text-muted-foreground">{p.conta}</dd>
        </div>
      ))}
    </dl>
  );
}

/** Seção da modal com espaço entre os blocos (o `RulesSection` não espaça os filhos). */
function Secao({ title, children }: { title: string; children: ReactNode }) {
  return (
    <RulesSection title={title}>
      <div className="space-y-2">{children}</div>
    </RulesSection>
  );
}

/**
 * Exemplo resolvido — calculado pelas MESMAS funções da tela, então a explicação não tem como
 * divergir da conta. Os números são de um produto real do mapa (GP TADALAFILA 5MG, out/2026).
 */
const EXEMPLO = { media: 691, estoque: 316, pedido: 0, transito: 0, dias: 30, caixa: 90, custo: 3.99 };
const ex = (() => {
  const disponivel = EXEMPLO.estoque + EXEMPLO.pedido + EXEMPLO.transito;
  const necessidade = (EXEMPLO.media / 30) * EXEMPLO.dias;
  const falta = faltaParaCobrir(EXEMPLO.media, EXEMPLO.dias, disponivel);
  const sugestao = sugestaoDeCompra(EXEMPLO.media, EXEMPLO.dias, disponivel, EXEMPLO.caixa);
  return {
    disponivel,
    necessidade,
    falta,
    caixas: falta / EXEMPLO.caixa,
    sugestao,
    total: sugestao * EXEMPLO.custo,
    vendaDia: EXEMPLO.media / 30,
    coberturaAtual: coberturaDias(disponivel, EXEMPLO.media) ?? 0,
    coberturaComPedido: coberturaDias(disponivel + sugestao, EXEMPLO.media) ?? 0,
  };
})();

/** As regras do Mapa de Compras, lidas das MESMAS constantes e funções que fazem a conta. */
export default function RegrasMapaComprasModal({ open, onOpenChange }: { open: boolean; onOpenChange: (v: boolean) => void }) {
  return (
    <RulesModal
      open={open}
      onOpenChange={onOpenChange}
      title="Regras do Mapa de Compras"
      description="Como a sugestão de compra é calculada, produto a produto, a partir da venda, do estoque e do que já está a caminho."
    >
      <Secao title="Sugestão de compra, passo a passo">
        <Formula
          passos={[
            {
              nome: "1. Média mensal",
              conta: `(mês −${MESES_DA_MEDIA} + … + mês −1) ÷ ${MESES_DA_MEDIA}, arredondada para baixo. Mês sem venda conta como zero; o mês atual e o −6 aparecem na tela, mas não entram.`,
            },
            { nome: "2. Disponível", conta: "estoque + pedido de compra em aberto + trânsito (o que já está a caminho conta como se já estivesse aqui)." },
            { nome: "3. Dias de ressuprimento", conta: "pelo prazo e pelo tipo do pedido (ver abaixo), ou o valor digitado nos parâmetros." },
            { nome: "4. Necessidade", conta: "média ÷ 30 × dias de ressuprimento — a venda esperada no período a cobrir." },
            { nome: "5. Falta", conta: "necessidade − disponível. Se der zero ou menos, não há o que pedir." },
            { nome: "6. Sugestão", conta: "a falta arredondada para BAIXO em caixas fechadas: ⌊falta ÷ caixa⌋ × caixa. Falta menor que uma caixa não vira pedido." },
            { nome: "7. R$ total", conta: "quantidade do pedido × custo." },
            { nome: "Cobertura", conta: "disponível ÷ (média ÷ 30), em dias — antes do pedido (Cob. at.) e somando a quantidade do pedido (Cob. c/ ped.)." },
          ]}
        />
        <div className="rounded-md border border-dashed border-border px-3 py-2.5 text-[11px] leading-relaxed text-muted-foreground sm:text-xs">
          <p className="mb-1 font-medium text-foreground">Exemplo (GP TADALAFILA 5MG)</p>
          <p>
            Média {int.format(EXEMPLO.media)} · estoque {int.format(EXEMPLO.estoque)}, sem pedido nem trânsito → disponível{" "}
            {int.format(ex.disponivel)} · {EXEMPLO.dias} dias de ressuprimento · caixa de {EXEMPLO.caixa}.
          </p>
          <p>
            Necessidade {int.format(EXEMPLO.media)} ÷ 30 × {EXEMPLO.dias} = <strong>{int.format(ex.necessidade)}</strong> · falta{" "}
            {int.format(ex.necessidade)} − {int.format(ex.disponivel)} = <strong>{int.format(ex.falta)}</strong> · {int.format(ex.falta)} ÷{" "}
            {EXEMPLO.caixa} = {dec.format(ex.caixas)} caixas → <strong>{int.format(ex.sugestao / EXEMPLO.caixa)} caixas = {int.format(ex.sugestao)} un</strong>.
          </p>
          <p>
            A {brl.format(EXEMPLO.custo)} → {brl.format(ex.total)}. Cobertura: hoje {int.format(Math.round(ex.coberturaAtual))} dias (
            {int.format(ex.disponivel)} ÷ {dec.format(ex.vendaDia)} por dia); com o pedido, {int.format(Math.round(ex.coberturaComPedido))} dias.
          </p>
        </div>
      </Secao>

      <Secao title="O que já vem e o que se edita">
        <RuleItem
          label="Pedido e trânsito"
          value="o que já vem"
          description="Trânsito é a nota que o fornecedor já emitiu e ainda não chegou. Pedido é o pedido de compra em aberto menos esse trânsito (o pedido em aberto do ERP já inclui o faturado)."
        />
        <RuleItem
          label="Quantidade do pedido"
          value="editável"
          description={`Começa na sugestão (o número cinza no campo). O que você digitar vale no lugar dela — inclusive zero e fora do múltiplo da caixa, que fica destacado em âmbar. Apagar o campo volta para a sugestão. "Zerar sugestões" leva a 0 todos os produtos da tela que têm quantidade, para montar o pedido do zero; "Voltar às sugestões" desfaz.`}
        />
        <RuleItem
          label="Custo"
          value="último preço de entrada · editável"
          description={`Preço unitário da última nota de compra do produto no estabelecimento. Pode ser digitado na célula ou importado em lote ("Importar custos": colunas ${COLUNAS_CUSTO.chave} e ${COLUNAS_CUSTO.custo}). Apagar a célula volta ao último preço de entrada.`}
        />
        <RuleItem
          label="Linha alterada"
          value="fundo teal + filete"
          description="Linha com quantidade ou custo digitado fica destacada, para não se perder no meio das sugestões. Linha que só tem a sugestão no pedido fica verde-clara."
        />
        <RuleItem
          label="Validade"
          value="lote mais curto"
          description="A data do lote que vence primeiro entre os que têm saldo disponível para venda no estabelecimento — a mesma regra dos painéis de estoque. Passe o mouse para ver o lote, a quantidade com essa validade e quantos dias faltam. Só o lote já vencido fica em vermelho."
        />
      </Secao>

      <Secao title="Curva ABCD">
        <p className="text-xs text-muted-foreground sm:text-sm">
          Calculada <strong>dentro dos fornecedores escolhidos</strong> (e dos fabricantes marcados) — com mais de um
          fornecedor, eles formam uma curva só, como na planilha ao marcar vários na segmentação. Os produtos são ordenados
          pela média e classificados pelo percentual acumulado — A até {pc(SHARE_FINAL_CURVA.A)}, B até{" "}
          {pc(SHARE_FINAL_CURVA.B)}, C até {pc(SHARE_FINAL_CURVA.C)}, D o restante. O 1º produto é sempre A, o 2º no máximo
          B e o 3º no máximo C.
        </p>
      </Secao>

      <Secao title="Dias de ressuprimento">
        <RuleItem
          label="Linear"
          value="um valor para todos"
          description={`Prazo até ${PRAZO_LIMITE_HB} dias → ${LINEAR_DIAS_ATE_LIMITE} dias; acima disso, o prazo menos ${pc(LINEAR_TAXA_REDUCAO)}. Pode ser digitado.`}
        />
        <RuleItem
          label="Por curva"
          value="um valor por curva"
          description={`Prazo até ${CURVA_PRAZO_LIMITE} dias → aumenta pela taxa da curva; acima, reduz. ${CURVAS.map(
            (c) => `${c}: +${pc(TAXAS_CURVA[c].aumento)} / −${pc(TAXAS_CURVA[c].reducao)}`,
          ).join(" · ")}. Cada curva pode ser digitada.`}
        />
      </Secao>

      <Secao title="Semáforo de dias de estoque">
        <Formula
          passos={[
            { nome: "Dias de estoque", conta: "Σ (disponível × custo) ÷ Σ (média × custo) × 30 — a custo, do fornecedor inteiro, antes e depois do pedido." },
            { nome: "Tipo do pedido", conta: `prazo até ${PRAZO_LIMITE_HB} dias é HB (higiene e beleza); acima, FARMA.` },
          ]}
        />
        {(["FARMA", "HB"] as const).map((t) => {
          const f = FAIXAS_SEMAFORO[t];
          return (
            <RuleItem
              key={t}
              label={t}
              value={`verde ${f.verde}–${f.maximo} dias`}
              description={`Amarelo de ${f.amarelo} a ${f.verde}; vermelho abaixo de ${f.amarelo} ou acima de ${f.maximo} (estoque demais também é alerta).`}
            />
          );
        })}
      </Secao>

      <Secao title="Visão Unificada (SC + RS)">
        <p className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground sm:text-sm">
          Cada produto aparece em duas linhas, uma por estado: <SeloEstado regiao="SC" /> e <SeloEstado regiao="RS" />.
          Cadastro, caixa e os números do conjunto ocupam as duas.
        </p>
        <Formula
          passos={[
            {
              nome: "Cada estado",
              conta: "calcula do seu jeito, como na aba dele — sua média, sua curva (um produto pode ser B em SC e C no RS) e sua sugestão. Os números do Unificado sempre fecham com as abas SC e RS.",
            },
            { nome: "Disp. SC+RS", conta: "disponível de SC + disponível do RS." },
            { nome: "Cob. SC+RS", conta: "Disp. SC+RS ÷ ((média SC + média RS) ÷ 30), em dias — a cobertura se o estoque dos dois atendesse os dois." },
            {
              nome: "Pedir por um estado",
              conta: "⌊(falta SC + falta RS) ÷ caixa⌋ × caixa no estado que compra; o outro fica zero. As faltas são somadas antes de arredondar, para não perder a caixa que as duas completam juntas. A sobra de um estado não abate a falta do outro.",
            },
            { nome: "Parâmetros", conta: "prazo, tipo e dias valem para os dois estados — mudar no Unificado também muda nas abas SC e RS." },
            { nome: "Quantidade e custo", conta: "são os mesmos das abas: digitar no Unificado grava na aba do estado, e vice-versa." },
            {
              nome: "Exportação",
              conta: "uma aba de importação do ERP por estado e por fornecedor (cada uma vira um pedido no ERP), o pedido dos dois e o mapa com as duas linhas.",
            },
          ]}
        />
      </Secao>

      <Secao title="Diferenças para a planilha antiga">
        <ul className="list-disc space-y-1.5 pl-4 text-[11px] text-muted-foreground sm:text-sm">
          <li>A média conta os meses zerados (a planilha os ignorava e inflava a média de quem vende pouco).</li>
          <li>O trânsito de SC aparece separado do pedido (na planilha de SC ele lia zero sempre).</li>
          <li>Custo gerencial e preço CAN saíram: o custo é o último preço de entrada, ou o digitado/importado no painel.</li>
          <li>A cobertura conta o pedido em aberto além do estoque e do trânsito, nas abas e no Unificado.</li>
        </ul>
      </Secao>
    </RulesModal>
  );
}
