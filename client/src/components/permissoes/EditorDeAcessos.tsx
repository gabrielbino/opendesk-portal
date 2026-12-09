import React, { useState } from "react";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { ChevronDown, ChevronRight, Edit, Eye, Lock, PlusCircle, Search, Trash, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { casaBusca } from "@/lib/texto";
import { ACTIONS, PERMISSION_TREE, type ModulePermissions, type PermissionNode } from "@shared/permissions";
import {
  alternarAcao,
  alternarHub,
  alternarModulo,
  estadoDoHub,
  siglasDeAcoes,
  temAlgumaAcao,
  type AcessosPorModulo,
} from "@shared/gruposPermissao";

/**
 * Escolha de acessos sobre a PERMISSION_TREE — a MESMA árvore de checkbox no formulário de grupo e
 * na modal de permissões de um usuário.
 *
 * Existe porque eram duas implementações paralelas da mesma tela, e elas tinham divergido: a do
 * usuário desenhava as 4 ações de TODOS os 22 módulos sempre abertas (88 checkbox de rolagem, com
 * "Visualizar" truncado em "Visualiz"), enquanto a do grupo colapsava o módulo numa linha. Quem
 * concede permissão passa pelas duas e via duas interfaces diferentes para a mesma decisão.
 *
 * Regras de manipulação em `shared/gruposPermissao.ts` (puras e testadas); aqui só a pintura.
 *
 * Atenção: a busca filtra FOLHAS. O checkbox do hub continua alcançando todas as folhas dele,
 * inclusive as escondidas pelo filtro — é o que o rótulo promete, e recortá-lo pelo que está
 * visível faria o mesmo gesto significar coisas diferentes conforme o que estivesse digitado.
 */

const ACOES: { chave: keyof ModulePermissions; rotulo: string; Icone: typeof Eye }[] = [
  { chave: ACTIONS.READ, rotulo: "Visualizar", Icone: Eye },
  { chave: ACTIONS.CREATE, rotulo: "Criar", Icone: PlusCircle },
  { chave: ACTIONS.UPDATE, rotulo: "Editar", Icone: Edit },
  { chave: ACTIONS.DELETE, rotulo: "Excluir", Icone: Trash },
];

interface EditorDeAcessosProps {
  valor: AcessosPorModulo;
  aoMudar: (novo: AcessosPorModulo) => void;
  /** Prefixo dos `id`/`htmlFor`. Duas instâncias montadas juntas não podem repetir id. */
  prefixoId: string;
  /** Some com a busca quando a lista já é curta. Padrão: aparece. */
  comBusca?: boolean;
  /**
   * Acessos que a pessoa já tem por OUTRA via e que não se editam aqui — na modal de um usuário,
   * o que vem do grupo dele.
   *
   * Eles aparecem marcados e TRAVADOS, com o rótulo em `rotuloDaBase`. Sem isso a modal ofereceria
   * uma caixinha que não obedece: a permissão efetiva é a união com o grupo, então desmarcar não
   * tira nada e o estado volta sozinho na próxima abertura.
   */
  base?: AcessosPorModulo;
  /** Como se chama a origem do `base` (ex.: o nome do grupo), para explicar o cadeado. */
  rotuloDaBase?: string;
}

export default function EditorDeAcessos({
  valor,
  aoMudar,
  prefixoId,
  comBusca = true,
  base,
  rotuloDaBase,
}: EditorDeAcessosProps) {
  const [busca, setBusca] = useState("");
  const [abertos, setAbertos] = useState<Record<string, boolean>>({});

  const alternarAberto = (module: string) =>
    setAbertos((a) => ({ ...a, [module]: !a[module] }));

  const renderNos = (nos: PermissionNode[], nivel: number): React.ReactNode[] => {
    const saida: React.ReactNode[] = [];

    for (const no of nos) {
      /* ── Hub: só agrupa, com checkbox tri-estado sobre as folhas ── */
      if (!no.module) {
        const filhos = renderNos(no.children ?? [], nivel + 1);
        /* Nenhuma folha sobreviveu ao filtro: o hub some junto, senão a lista filtrada vira uma
           sequência de títulos sobre o vazio. */
        if (filhos.length === 0) continue;

        const estado = estadoDoHub(valor, no);
        saida.push(
          <div key={`hub-${no.label}`} className={cn("space-y-1", nivel > 0 && "ml-3 sm:ml-4")}>
            <div className="flex items-center gap-2 px-1 py-1.5">
              <Checkbox
                id={`${prefixoId}-hub-${no.label}`}
                checked={estado === "all" ? true : estado === "some" ? "indeterminate" : false}
                onCheckedChange={() => aoMudar(alternarHub(valor, no, base))}
              />
              <Label
                htmlFor={`${prefixoId}-hub-${no.label}`}
                className="min-w-0 flex-1 cursor-pointer truncate text-sm font-semibold text-foreground"
              >
                {no.label}
              </Label>
              <span className="hidden shrink-0 text-[10px] text-muted-foreground sm:inline">
                marca todos
              </span>
            </div>
            {filhos}
          </div>,
        );
        continue;
      }

      /* ── Folha: o gate real, com as 4 ações ── */
      if (!casaBusca(no.label, busca)) continue;

      const module = no.module;
      const perms = valor[module] ?? { create: false, read: false, update: false, delete: false };
      const daBase = base?.[module];
      const ligado = temAlgumaAcao(perms);
      /* Todas as ações ligadas vêm da base? Então nem o checkbox do módulo tem o que fazer. */
      const travadoInteiro =
        !!daBase &&
        ACOES.every(({ chave }) => !perms[chave] || daBase[chave]) &&
        temAlgumaAcao(daBase);
      /* Buscar ABRE o que sobrou: filtrar para depois ter de clicar em cada linha seria filtrar
         pela metade. */
      const aberto = abertos[module] || (!!busca.trim() && ligado);
      const quantas = Object.values(perms).filter(Boolean).length;

      saida.push(
        <div key={module} className={cn(nivel > 0 && "ml-3 sm:ml-4")}>
          <div
            className={cn(
              "rounded-lg border transition-colors",
              ligado ? "border-primary/30 bg-primary/5" : "border-border/60",
            )}
          >
            <div className="flex items-center gap-2 px-2 py-2 sm:px-3">
              <Checkbox
                id={`${prefixoId}-mod-${module}`}
                checked={ligado}
                disabled={travadoInteiro}
                onCheckedChange={() => aoMudar(alternarModulo(valor, module, base))}
              />
              {/*
                O rótulo alterna o MÓDULO (é o `htmlFor` do checkbox), e quem abre as ações é o
                botão do chevron. Antes a linha inteira era um `role="button"` que abria, com o
                checkbox dentro parando a propagação — clicar no nome fazia coisas diferentes
                conforme o pixel exato.
              */}
              <Label
                htmlFor={`${prefixoId}-mod-${module}`}
                className="min-w-0 flex-1 cursor-pointer truncate text-sm font-medium text-foreground"
              >
                {no.label}
              </Label>
              {ligado && (
                <span className="shrink-0 rounded bg-primary/10 px-1.5 py-0.5 font-mono text-[10px] font-semibold tracking-wider text-primary">
                  {siglasDeAcoes(perms)}
                </span>
              )}
              {travadoInteiro && rotuloDaBase && (
                <span
                  title={`Vem do grupo ${rotuloDaBase}. Para tirar, edite o grupo ou mova a pessoa.`}
                  className="hidden shrink-0 items-center gap-1 rounded bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground sm:inline-flex"
                >
                  <Lock size={9} />
                  grupo
                </span>
              )}
              <button
                type="button"
                onClick={() => alternarAberto(module)}
                aria-expanded={aberto}
                aria-label={`${aberto ? "Fechar" : "Abrir"} as ações de ${no.label}`}
                className="shrink-0 rounded-md p-1.5 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
              >
                {aberto ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
              </button>
            </div>

            {aberto && (
              <div className="grid grid-cols-2 gap-1 px-2 pb-2 sm:grid-cols-4 sm:px-3">
                {ACOES.map(({ chave, rotulo, Icone }) => {
                  const vemDaBase = !!daBase?.[chave];
                  return (
                  <label
                    key={chave}
                    htmlFor={`${prefixoId}-${module}-${chave}`}
                    title={
                      vemDaBase && rotuloDaBase
                        ? `Vem do grupo ${rotuloDaBase}. Para tirar, edite o grupo ou mova a pessoa.`
                        : undefined
                    }
                    className={cn(
                      "flex min-w-0 items-center gap-1.5 rounded-md px-2 py-2 text-xs transition-colors sm:py-1.5",
                      vemDaBase
                        ? "cursor-default bg-muted/70 font-medium text-muted-foreground"
                        : perms[chave]
                          ? "cursor-pointer bg-primary/10 font-medium text-primary"
                          : "cursor-pointer text-muted-foreground hover:bg-muted/60",
                    )}
                  >
                    <Checkbox
                      id={`${prefixoId}-${module}-${chave}`}
                      checked={perms[chave]}
                      disabled={vemDaBase}
                      onCheckedChange={() => aoMudar(alternarAcao(valor, module, chave, base))}
                      className="h-3.5 w-3.5 shrink-0"
                    />
                    <Icone size={12} className="shrink-0" />
                    {/* `truncate` no texto e não no <label>: sem isto "Visualizar" virava
                        "Visualiz" numa coluna de 2 no celular. */}
                    <span className="truncate">{rotulo}</span>
                    {vemDaBase && <Lock size={9} className="shrink-0 opacity-70" />}
                  </label>
                  );
                })}
              </div>
            )}
          </div>
          {quantas > 0 && quantas < 4 && !aberto && (
            <p className="px-3 pt-1 text-[10px] text-muted-foreground">
              acesso parcial — abra para ver
            </p>
          )}
        </div>,
      );
    }

    return saida;
  };

  const linhas = renderNos(PERMISSION_TREE, 0);

  return (
    <div className="space-y-2">
      {comBusca && (
        <div className="relative">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
            placeholder="Buscar módulo…"
            className="h-9 pl-8 text-sm"
          />
          {busca && (
            <button
              type="button"
              onClick={() => setBusca("")}
              aria-label="Limpar busca"
              className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
            >
              <X size={14} />
            </button>
          )}
        </div>
      )}

      <div className="space-y-1.5 rounded-lg border border-border bg-muted/20 p-2 sm:p-3">
        {linhas.length > 0 ? (
          linhas
        ) : (
          <p className="py-6 text-center text-sm text-muted-foreground">
            Nenhum módulo com esse nome.
          </p>
        )}
      </div>
    </div>
  );
}
