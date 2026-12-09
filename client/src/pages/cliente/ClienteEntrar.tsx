import { useEffect, useState } from "react";
import { Redirect, useLocation } from "wouter";
import { toast } from "sonner";
import { ArrowLeft, ArrowRight, Building2, Lock, Mail, ShieldCheck, User } from "lucide-react";

import LoadingSpinner from "@/components/LoadingSpinner";
import ContasDemo from "@/components/ContasDemo";
import CampoAcesso, { BotaoAcesso } from "@/components/cliente/CampoAcesso";
import ContatoWhatsApp from "@/components/cliente/ContatoWhatsApp";
import MolduraAcessoCliente from "@/components/cliente/MolduraAcessoCliente";
import { trpcCliente } from "@/lib/trpcCliente";
import { CODIGO_DIGITOS, VALIDADE_MIN } from "@shared/cadastroVerificacao";
import { mascaraCnpj } from "@shared/cnpj";
import { cnpjDigitado, MENSAGEM_NEUTRA_CLIENTE, TELAS_CLIENTE } from "@shared/portalCliente";
import { SENHA_MIN, problemaNaSenha } from "@shared/senha";
import { campanhaDaAba, guardarOrigemDaUrl, origemGuardada, visitanteDoAparelho } from "./origemCampanha";

type Modo = "entrar" | "identificar" | "codigo" | "criar" | "esqueci";

const TITULO: Record<Modo, string> = {
  entrar: "Entrar no Portal do Cliente",
  identificar: "Primeiro acesso",
  codigo: "Confirme o código",
  criar: "Crie seu acesso",
  esqueci: "Esqueci a senha",
};

/**
 * Entrada do PORTAL DO CLIENTE.
 *
 * O primeiro acesso pede CNPJ + e-mail só para IDENTIFICAR o cliente pagador — os dois são
 * públicos. Quem prova o vínculo é o código enviado ao e-mail do cadastro dele, e a resposta ao
 * pedido é sempre a mesma frase neutra, exista o cliente ou não (docs/portal-externo.md).
 *
 * Por `/primeiro-acesso` (o QR do folheto da nota fiscal) a tela já abre no "Primeiro acesso", e a
 * origem da campanha (`?o=`) fica guardada para ir junto na criação da conta. A mesma origem
 * alimenta o medidor de campanhas: a leitura ao abrir e o pedido de código.
 */
export default function ClienteEntrar() {
  const [local, setLocation] = useLocation();
  const utils = trpcCliente.useUtils();
  const eu = trpcCliente.sessao.eu.useQuery();

  /* Lida uma vez, ao abrir: é ela que diz se a página veio pelo link/QR de uma campanha. */
  const [origemDaUrl] = useState(guardarOrigemDaUrl);
  const [modo, setModo] = useState<Modo>(() =>
    local === TELAS_CLIENTE.primeiroAcesso ? "identificar" : "entrar",
  );

  /* Medidor de campanhas: conta a leitura do QR. Sem retorno nem erro na tela — o servidor descarta
     o que não couber, e o mesmo aparelho conta uma vez só (inclusive no duplo efeito do dev). */
  const { mutate: registrarLeitura } = trpcCliente.acesso.registrarLeitura.useMutation();
  useEffect(() => {
    if (origemDaUrl) registrarLeitura({ origem: origemDaUrl, visitante: visitanteDoAparelho() });
  }, [origemDaUrl, registrarLeitura]);
  const [email, setEmail] = useState("");
  const [senha, setSenha] = useState("");
  const [cnpj, setCnpj] = useState("");
  const [codigo, setCodigo] = useState("");
  const [nome, setNome] = useState("");
  const [confirmacao, setConfirmacao] = useState("");

  const entrouNoPortal = async () => {
    await utils.sessao.eu.invalidate();
    setLocation("/");
  };

  const contasDemo = trpcCliente.sessao.demo.useQuery(undefined, { staleTime: Infinity });

  const entrar = trpcCliente.sessao.entrar.useMutation({
    onSuccess: entrouNoPortal,
    onError: (e) => toast.error(e.message),
  });
  const pedirCodigo = trpcCliente.acesso.pedirCodigo.useMutation({
    onSuccess: () => {
      setCodigo("");
      setModo("codigo");
    },
    onError: (e) => toast.error(e.message),
  });
  const confirmarCodigo = trpcCliente.acesso.confirmarCodigo.useMutation({
    onSuccess: async (r) => {
      if (r.status === "criar-conta") setModo("criar");
      else {
        toast.success("Cliente ligado à sua conta.");
        await entrouNoPortal();
      }
    },
    onError: (e) => toast.error(e.message),
  });
  const criarConta = trpcCliente.acesso.criarConta.useMutation({
    onSuccess: async () => {
      toast.success("Acesso criado! Bem-vindo ao Portal do Cliente.");
      await entrouNoPortal();
    },
    onError: (e) => toast.error(e.message),
  });
  const pedirSenha = trpcCliente.senha.pedir.useMutation({
    onSuccess: (r) => {
      toast.success(r.message);
      setModo("entrar");
    },
    onError: (e) => toast.error(e.message),
  });

  if (eu.isLoading) return <LoadingSpinner fullScreen size="lg" text="Carregando..." />;
  if (eu.data) return <Redirect to="/" />;

  const cnpjOk = cnpjDigitado(cnpj) !== null;
  const problemaSenha = modo === "criar" && senha ? problemaNaSenha(senha) : null;
  const senhasDiferentes = modo === "criar" && confirmacao.length > 0 && senha !== confirmacao;

  const ir = (proximo: Modo) => {
    setSenha("");
    setConfirmacao("");
    setModo(proximo);
  };

  const enviar = (e: React.FormEvent) => {
    e.preventDefault();
    if (modo === "entrar") entrar.mutate({ email, senha });
    else if (modo === "identificar") pedirCodigo.mutate({ cnpj, email, ...campanhaDaAba() });
    else if (modo === "codigo") confirmarCodigo.mutate({ cnpj, email, codigo });
    else if (modo === "criar") {
      if (problemaSenha || senhasDiferentes) return;
      criarConta.mutate({ cnpj, email, codigo, nome, senha, origem: origemGuardada() });
    } else pedirSenha.mutate({ email });
  };

  return (
    <MolduraAcessoCliente>
      <div className="mb-8">
        <h2 className="text-2xl font-bold text-brand">{TITULO[modo]}</h2>
        <p className="text-muted-foreground text-sm mt-1 break-words">
          {modo === "entrar" && "Use o e-mail e a senha que você criou no primeiro acesso."}
          {modo === "identificar" &&
            "Informe o CNPJ do cliente pagador (quem recebe as cobranças, normalmente a matriz) e o e-mail que está no cadastro dele com a OpenDesk. Vamos mandar um código para esse e-mail."}
          {modo === "codigo" && (
            <>
              {MENSAGEM_NEUTRA_CLIENTE} Não recebeu?{" "}
              <ContatoWhatsApp motivo="codigo-nao-recebido" contexto={{ cnpj }} />
            </>
          )}
          {modo === "criar" && "Código conferido. Agora escolha como você vai entrar daqui para frente."}
          {modo === "esqueci" && "Informe o e-mail da sua conta e enviaremos um link para criar uma nova senha."}
        </p>
      </div>

      {modo === "entrar" && (
        <ContasDemo
          contas={contasDemo.data}
          entrando={entrar.isPending}
          onEntrar={(c) => {
            setEmail(c.email);
            setSenha(c.senha);
            entrar.mutate({ email: c.email, senha: c.senha });
          }}
        />
      )}

      <form onSubmit={enviar} className="space-y-4">
        {modo === "identificar" && (
          <CampoAcesso
            rotulo="CNPJ do cliente pagador"
            icone={Building2}
            inputMode="numeric"
            autoFocus
            placeholder="00.000.000/0000-00"
            value={cnpj}
            onChange={(e) => setCnpj(mascaraCnpj(e.target.value))}
            dica={cnpj.replace(/\D/g, "").length === 14 && !cnpjOk ? "Este CNPJ não é válido." : null}
            erro
            required
          />
        )}

        {(modo === "entrar" || modo === "identificar" || modo === "esqueci") && (
          <CampoAcesso
            rotulo="E-mail"
            icone={Mail}
            type="email"
            autoComplete="email"
            autoFocus={modo !== "identificar"}
            placeholder="seu@email.com.br"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
          />
        )}

        {modo === "entrar" && (
          <CampoAcesso
            rotulo="Senha"
            icone={Lock}
            senha
            autoComplete="current-password"
            placeholder="••••••••••"
            value={senha}
            onChange={(e) => setSenha(e.target.value)}
            required
          />
        )}

        {modo === "codigo" && (
          <CampoAcesso
            rotulo="Código"
            icone={ShieldCheck}
            type="text"
            inputMode="numeric"
            autoComplete="one-time-code"
            autoFocus
            placeholder={"0".repeat(CODIGO_DIGITOS)}
            value={codigo}
            onChange={(e) => setCodigo(e.target.value.replace(/\D/g, "").slice(0, CODIGO_DIGITOS))}
            dica={`O código vale por ${VALIDADE_MIN} minutos.`}
            className="text-center text-lg font-semibold tracking-[0.4em] tabular-nums placeholder:font-normal"
            required
          />
        )}

        {modo === "criar" && (
          <>
            <CampoAcesso
              rotulo="Seu nome"
              icone={User}
              autoComplete="name"
              autoFocus
              placeholder="Como devemos chamar você"
              value={nome}
              onChange={(e) => setNome(e.target.value)}
              required
            />
            <CampoAcesso
              rotulo="Senha"
              icone={Lock}
              senha
              autoComplete="new-password"
              placeholder="••••••••••"
              value={senha}
              onChange={(e) => setSenha(e.target.value)}
              dica={problemaSenha ?? `Pelo menos ${SENHA_MIN} caracteres, sem sequências óbvias.`}
              erro={!!problemaSenha}
              required
            />
            <CampoAcesso
              rotulo="Repita a senha"
              icone={Lock}
              senha
              autoComplete="new-password"
              placeholder="••••••••••"
              value={confirmacao}
              onChange={(e) => setConfirmacao(e.target.value)}
              dica={senhasDiferentes ? "As senhas não são iguais." : null}
              erro
              required
            />
          </>
        )}

        <BotaoAcesso
          carregando={
            entrar.isPending ||
            pedirCodigo.isPending ||
            confirmarCodigo.isPending ||
            criarConta.isPending ||
            pedirSenha.isPending
          }
          textoCarregando="Aguarde..."
          disabled={
            (modo === "identificar" && !cnpjOk) ||
            (modo === "codigo" && codigo.length !== CODIGO_DIGITOS) ||
            (modo === "criar" && (!!problemaSenha || senhasDiferentes))
          }
        >
          {
            { entrar: "Entrar", identificar: "Enviar código", codigo: "Confirmar", criar: "Criar acesso", esqueci: "Enviar link" }[
              modo
            ]
          }
          <ArrowRight size={15} />
        </BotaoAcesso>
      </form>

      <div className="mt-6 space-y-3 text-center text-sm">
        {modo === "entrar" && (
          <>
            <button type="button" onClick={() => ir("esqueci")} className="text-primary font-medium hover:underline">
              Esqueci a senha
            </button>
            <p className="text-muted-foreground">
              Primeira vez aqui?{" "}
              <button type="button" onClick={() => ir("identificar")} className="text-primary font-medium hover:underline">
                Fazer o primeiro acesso
              </button>
            </p>
            <p className="text-xs text-muted-foreground">
              Todas as lojas pagas pelo seu CNPJ aparecem depois de entrar.
            </p>
          </>
        )}

        {modo === "codigo" && (
          <button
            type="button"
            onClick={() => pedirCodigo.mutate({ cnpj, email, ...campanhaDaAba() })}
            disabled={pedirCodigo.isPending}
            className="text-primary font-medium hover:underline disabled:opacity-60"
          >
            Enviar outro código
          </button>
        )}

        {modo !== "entrar" && (
          <button
            type="button"
            onClick={() => ir("entrar")}
            className="mx-auto flex items-center gap-1.5 text-muted-foreground hover:text-foreground"
          >
            <ArrowLeft size={14} />
            Voltar para entrar
          </button>
        )}
      </div>
    </MolduraAcessoCliente>
  );
}
