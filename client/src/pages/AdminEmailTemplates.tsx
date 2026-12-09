import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import {
  ChevronRight,
  KeyRound,
  Mail,
  MailCheck,
  RotateCcw,
  Save,
  Send,
  ShieldAlert,
  Trash2,
  Upload,
} from "lucide-react";

import { trpc } from "@/lib/trpc";
import { arquivoParaDataUri } from "@/lib/imagem";
import { useConfirmacao } from "@/hooks/useConfirmacao";
import SubmodulePage from "@/components/templates/SubmodulePage";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import {
  MODELO_PRIMEIRO_ACESSO_CLIENTE,
  MODELO_RECUPERACAO_SENHA,
  MODELO_RECUPERACAO_SENHA_CLIENTE,
  MODELO_SENHA_ALTERADA,
  MODELO_SENHA_ALTERADA_CLIENTE,
  MODELO_VERIFICACAO_CADASTRO,
  VARIAVEIS_EMAIL,
  acharModelo,
  camposDoModelo,
  ehFundoEscuro,
  montarMensagem,
  validarConfig,
  type ConfigEmail,
  type VariavelEmail,
} from "@shared/emailTemplates";

/**
 * Administração → Modelos de E-mail.
 *
 * **Lista → editor**, não abas. As abas não escalavam: com três modelos os rótulos já saíam
 * truncados ("Verificação d…", "Aviso de sen…"), e cada modelo novo espremeria mais. A lista mostra
 * nome, descrição e estado por inteiro, cabe em qualquer quantidade e é o padrão que ferramentas de
 * e-mail transacional usam.
 *
 * A prévia é montada pela MESMA `montarMensagem` que o servidor usa para enviar. Desenhar o
 * e-mail aqui por outro caminho faria a prévia virar uma promessa que ninguém verifica.
 *
 * A única diferença entre prévia e envio é de onde vem a marca: aqui um caminho público que o
 * navegador busca; lá, a imagem embutida na mensagem (`cid:`), porque o Outlook bloqueia imagem
 * externa por padrão.
 */

/** Assinaturas servidas pelo portal, para a prévia. */
const LOGO_CLARO = "/logo-opendesk-dashboard.svg";
const LOGO_ESCURO = "/logo-opendesk.svg";

/** Teto do data URI da marca — mesma régua do servidor (`TEXT` do MySQL guarda 64 KB). */
const MAX_LOGO = 60_000;

const CARD = "rounded-xl border border-border bg-card p-4 sm:p-5";

/** Ícone por modelo. Registro local: é decisão de TELA, não regra de negócio. */
const ICONE_DO_MODELO: Record<string, typeof Mail> = {
  [MODELO_VERIFICACAO_CADASTRO]: MailCheck,
  [MODELO_RECUPERACAO_SENHA]: KeyRound,
  [MODELO_SENHA_ALTERADA]: ShieldAlert,
  [MODELO_PRIMEIRO_ACESSO_CLIENTE]: MailCheck,
  [MODELO_RECUPERACAO_SENHA_CLIENTE]: KeyRound,
  [MODELO_SENHA_ALTERADA_CLIENTE]: ShieldAlert,
};

export default function AdminEmailTemplates() {
  const confirmacao = useConfirmacao();
  const utils = trpc.useUtils();

  /** `null` = lista; preenchido = editor daquele modelo. */
  const [modeloId, setModeloId] = useState<string | null>(null);
  const modelo = modeloId ? acharModelo(modeloId) : undefined;

  const lista = trpc.emailTemplates.listar.useQuery();

  const { data, isLoading } = trpc.emailTemplates.obter.useQuery(
    { modeloId: modeloId ?? "" },
    { enabled: Boolean(modeloId) },
  );

  const [config, setConfig] = useState<ConfigEmail | null>(null);
  const [logo, setLogo] = useState<string | null>(null);
  const arquivoRef = useRef<HTMLInputElement>(null);

  /* Recarrega o formulário quando o modelo (ou o que veio do servidor) muda. */
  useEffect(() => {
    if (data) {
      setConfig(data.config);
      setLogo(data.logoDataUri);
    }
  }, [data]);

  const aoSalvarOuRestaurar = () => {
    utils.emailTemplates.obter.invalidate();
    utils.emailTemplates.listar.invalidate();
  };

  const salvar = trpc.emailTemplates.salvar.useMutation({
    onSuccess: () => {
      toast.success("Modelo salvo.");
      aoSalvarOuRestaurar();
    },
    onError: (e) => toast.error(e.message),
  });

  const enviarTeste = trpc.emailTemplates.enviarTeste.useMutation({
    onSuccess: (r) => toast.success(`Teste enviado para ${r.destino}.`),
    onError: (e) => toast.error(e.message),
  });

  const restaurar = trpc.emailTemplates.restaurarPadrao.useMutation({
    onSuccess: () => {
      toast.success("Modelo restaurado para o padrão.");
      aoSalvarOuRestaurar();
    },
    onError: (e) => toast.error(e.message),
  });

  const erros = useMemo(
    () => (modelo && config ? validarConfig(modelo, config) : []),
    [modelo, config],
  );

  /* A prévia usa os exemplos do modelo — `{{codigo}}` cru na tela não deixa avaliar o resultado. */
  const previa = useMemo(() => {
    if (!config || !data || !modelo) return null;
    const logoSrc = config.mostrarLogo
      ? (logo ?? (ehFundoEscuro(config.corCabecalho) ? LOGO_ESCURO : LOGO_CLARO))
      : undefined;
    return montarMensagem(config, data.exemplos, modelo.destaque, { logoSrc });
  }, [config, data, logo, modelo]);

  const alterar = <K extends keyof ConfigEmail>(chave: K, valor: ConfigEmail[K]) =>
    setConfig((c) => (c ? { ...c, [chave]: valor } : c));

  async function escolherLogo(file: File) {
    try {
      const uri = await arquivoParaDataUri(file, {
        largura: 600,
        ajuste: "conter",
        formato: "image/png",
      });
      if (uri.length > MAX_LOGO) {
        toast.error("A imagem ficou grande demais mesmo reduzida. Use uma versão mais simples.");
        return;
      }
      setLogo(uri);
    } catch {
      toast.error("Não foi possível ler a imagem.");
    } finally {
      if (arquivoRef.current) arquivoRef.current.value = "";
    }
  }

  const voltarParaLista = () => {
    setModeloId(null);
    setConfig(null);
    setLogo(null);
  };

  const podeSalvar = Boolean(config) && erros.length === 0;
  const editando = Boolean(modeloId);

  return (
    <SubmodulePage
      title={editando && modelo ? modelo.nome : "Modelos de E-mail"}
      subtitle={
        editando && modelo
          ? modelo.descricao
          : "Conteúdo e aparência das mensagens que o portal envia"
      }
      icon={<Mail size={20} />}
      iconGradient="from-sky-500 to-blue-600"
      backPath="/admin"
      backLabel={editando ? "Modelos" : "Administração"}
      /* No editor o "Voltar" devolve à lista — as duas vistas moram na mesma rota. */
      onBack={editando ? voltarParaLista : undefined}
      headerActions={
        editando ? (
          <div className="flex flex-wrap items-center gap-2">
            <Button
              size="sm"
              variant="ghost"
              disabled={!config || enviarTeste.isPending || erros.length > 0}
              onClick={() => config && modeloId && enviarTeste.mutate({ modeloId, config })}
            >
              <Send className="h-4 w-4 mr-1" />
              Enviar teste
            </Button>
            <Button
              size="sm"
              variant="ghost"
              disabled={restaurar.isPending || data?.padrao}
              onClick={() =>
                confirmacao.confirmar({
                  title: "Restaurar o padrão?",
                  description:
                    "Todo o texto e a aparência personalizados deste modelo serão descartados.",
                  confirmLabel: "Restaurar",
                  destructive: true,
                  onConfirm: () => restaurar.mutateAsync({ modeloId: modeloId! }),
                })
              }
            >
              <RotateCcw className="h-4 w-4 mr-1" />
              Restaurar padrão
            </Button>
            <Button
              size="sm"
              disabled={!podeSalvar || salvar.isPending}
              onClick={() =>
                config && modeloId && salvar.mutate({ modeloId, config, logoDataUri: logo })
              }
            >
              <Save className="h-4 w-4 mr-1" />
              Salvar
            </Button>
          </div>
        ) : undefined
      }
    >
      {confirmacao.dialogo}

      {!editando ? (
        /* ── Lista ── */
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {lista.isLoading
            ? Array.from({ length: 3 }, (_, i) => (
                <Skeleton key={i} className="h-36 w-full rounded-xl" />
              ))
            : (lista.data ?? []).map((m) => {
                const Icone = ICONE_DO_MODELO[m.id] ?? Mail;
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setModeloId(m.id)}
                    className={cn(
                      CARD,
                      "group text-left transition-all hover:border-sky-300 hover:shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500/50 dark:hover:border-sky-800",
                    )}
                  >
                    <div className="flex items-start gap-3">
                      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-sky-500 to-blue-600 text-white">
                        <Icone size={17} />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-start justify-between gap-2">
                          <p className="font-medium leading-tight">{m.nome}</p>
                          <ChevronRight
                            size={16}
                            className="mt-0.5 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5"
                          />
                        </div>
                        <p className="mt-1 text-sm text-muted-foreground leading-snug">
                          {m.descricao}
                        </p>
                      </div>
                    </div>

                    <div className="mt-3 flex items-center gap-2 border-t border-border pt-3">
                      <span
                        className={cn(
                          "rounded-md border px-1.5 py-0.5 text-xs",
                          m.padrao
                            ? "border-border bg-muted text-muted-foreground"
                            : "border-sky-200 bg-sky-50 text-sky-700 dark:border-sky-900/50 dark:bg-sky-950/30 dark:text-sky-400",
                        )}
                      >
                        {m.padrao ? "Padrão de fábrica" : "Personalizado"}
                      </span>
                      {!m.padrao && m.atualizadoPor && (
                        <span className="truncate text-xs text-muted-foreground">
                          por {m.atualizadoPor}
                        </span>
                      )}
                    </div>
                  </button>
                );
              })}
        </div>
      ) : isLoading || !config || !modelo ? (
        <div className="grid gap-4 lg:grid-cols-2">
          <Skeleton className="h-96 w-full rounded-xl" />
          <Skeleton className="h-96 w-full rounded-xl" />
        </div>
      ) : (
        /* ── Editor ── */
        <div className="grid gap-4 lg:grid-cols-2">
          <div className="space-y-4">
            <div className={CARD}>
              <p className="text-sm font-medium">Variáveis deste modelo</p>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {modelo.variaveis.map((v) => (
                  <VariavelChip
                    key={v}
                    variavel={v}
                    obrigatoria={modelo.obrigatorias.includes(v)}
                  />
                ))}
              </div>
              <p className="mt-2 text-xs text-muted-foreground">
                Escreva a variável entre chaves duplas para inseri-la no texto.
              </p>
            </div>

            {/* Campos vêm do REGISTRO: campo novo é uma linha no shared, não um bloco aqui.
                E só os que este modelo usa — "texto do botão" não aparece em modelo sem botão. */}
            <div className={cn(CARD, "space-y-4")}>
              {camposDoModelo(modelo.destaque).map((campo) => (
                <div key={campo.chave}>
                  {campo.tipo === "booleano" ? (
                    <div className="flex items-center justify-between gap-3">
                      <Label className="text-sm font-medium">{campo.rotulo}</Label>
                      <Switch
                        checked={Boolean(config[campo.chave])}
                        onCheckedChange={(v) => alterar(campo.chave, v as never)}
                      />
                    </div>
                  ) : (
                    <>
                      <Label className="text-sm font-medium">{campo.rotulo}</Label>
                      {campo.tipo === "cor" ? (
                        <div className="mt-1.5 flex items-center gap-2">
                          <input
                            type="color"
                            aria-label={campo.rotulo}
                            value={String(config[campo.chave])}
                            onChange={(e) => alterar(campo.chave, e.target.value as never)}
                            className="h-9 w-14 cursor-pointer rounded-md border border-border bg-card p-1"
                          />
                          <Input
                            value={String(config[campo.chave])}
                            onChange={(e) => alterar(campo.chave, e.target.value as never)}
                            className="w-32 font-mono text-sm"
                          />
                        </div>
                      ) : campo.tipo === "paragrafo" ? (
                        <Textarea
                          className="mt-1.5 min-h-[72px]"
                          value={String(config[campo.chave])}
                          onChange={(e) => alterar(campo.chave, e.target.value as never)}
                        />
                      ) : (
                        <Input
                          className="mt-1.5"
                          value={String(config[campo.chave])}
                          onChange={(e) => alterar(campo.chave, e.target.value as never)}
                        />
                      )}
                    </>
                  )}
                  {campo.ajuda && (
                    <p className="mt-1 text-xs text-muted-foreground">{campo.ajuda}</p>
                  )}
                </div>
              ))}
            </div>

            {config.mostrarLogo && (
              <div className={CARD}>
                <Label className="text-sm font-medium">Marca</Label>
                <p className="mt-1 text-xs text-muted-foreground">
                  Sem imagem própria, o e-mail usa a assinatura oficial — a clara ou a escura,
                  conforme a cor do cabeçalho.
                </p>
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <input
                    ref={arquivoRef}
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) void escolherLogo(f);
                    }}
                  />
                  <Button size="sm" variant="outline" onClick={() => arquivoRef.current?.click()}>
                    <Upload className="h-4 w-4 mr-1" />
                    {logo ? "Trocar imagem" : "Usar imagem própria"}
                  </Button>
                  {logo && (
                    <Button size="sm" variant="ghost" onClick={() => setLogo(null)}>
                      <Trash2 className="h-4 w-4 mr-1" />
                      Voltar à oficial
                    </Button>
                  )}
                </div>
              </div>
            )}

            {erros.length > 0 && (
              <div className="rounded-xl border border-red-200 bg-red-50 p-4 dark:border-red-900/50 dark:bg-red-950/30">
                <p className="text-sm font-medium text-red-700 dark:text-red-400">
                  Corrija antes de salvar:
                </p>
                <ul className="mt-1.5 list-disc space-y-1 pl-5 text-sm text-red-700 dark:text-red-400">
                  {erros.map((e, i) => (
                    <li key={i}>{e.mensagem}</li>
                  ))}
                </ul>
              </div>
            )}
          </div>

          {/* ── Prévia ── */}
          <div className="space-y-3 lg:sticky lg:top-4 lg:self-start">
            <div className="rounded-xl border border-border bg-card overflow-hidden">
              <div className="border-b border-border px-4 py-2.5">
                <p className="text-xs text-muted-foreground">Assunto</p>
                <p className="text-sm font-medium break-words">{previa?.assunto}</p>
              </div>
              {/*
                `iframe` com `srcDoc`, e não uma `div`: o HTML do e-mail traz `<body>` e estilos
                próprios, que dentro da página herdariam (e bagunçariam) o CSS do portal. O quadro
                isolado é o que faz a prévia valer como prévia.
              */}
              <iframe
                title="Prévia do e-mail"
                srcDoc={previa?.html ?? ""}
                sandbox=""
                className="h-[560px] w-full border-0 bg-white"
              />
            </div>
            <p className="text-xs text-muted-foreground">
              {data?.padrao
                ? "Este modelo está no padrão de fábrica."
                : data?.atualizadoPor
                  ? `Personalizado por ${data.atualizadoPor}.`
                  : "Personalizado."}
              {modelo.destaque === "botao" &&
                " No Outlook o botão é desenhado por VML — o arredondamento pode diferir levemente do que a prévia mostra."}
            </p>
          </div>
        </div>
      )}
    </SubmodulePage>
  );
}

function VariavelChip({
  variavel,
  obrigatoria,
}: {
  variavel: VariavelEmail;
  obrigatoria: boolean;
}) {
  return (
    <span
      title={VARIAVEIS_EMAIL[variavel].rotulo}
      className={cn(
        "rounded-md border px-1.5 py-0.5 font-mono text-xs",
        obrigatoria
          ? "border-amber-300 bg-amber-50 text-amber-700 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-400"
          : "border-border bg-muted text-muted-foreground",
      )}
    >
      {`{{${variavel}}}`}
      {obrigatoria && " *"}
    </span>
  );
}
