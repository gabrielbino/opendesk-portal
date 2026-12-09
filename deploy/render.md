# Demo pública grátis, sem cartão — TiDB Cloud (banco) + Render (app) + GitHub Actions (rotina)

URL de demonstração para recrutadores, de graça e sem cartão de crédito.

```
internet ─▶ Render: opendesk-portal (HTTPS *.onrender.com, DEMO_MODE=true)
                     ├─▶ Render: opendesk-query-api ─▶ TiDB: demo_erp
                     ├─▶ Render: opendesk-demo-grafana (Grafana fictício do Monitoramento)
                     └────────────────────────────────▶ TiDB: opendesk
GitHub Actions: demo-reset (03:00, recarrega a base) · demo-keepwarm (horário comercial)
```

**O que esperar do plano free:** cada serviço do Render "dorme" após ~15 min sem acesso e acorda em
30–60 s. O workflow `demo-keepwarm` deixa portal e query-api acordados de segunda a sexta, 08h–20h
(Brasília) — fora disso o 1º acesso é lento. O banco (TiDB) fica sempre ligado.

**Quem visita:** a tela de login mostra a conta **Visitante (somente leitura)** com botão de entrar
(`demo@opendesk.local` / `demo123`) e, em `/cliente`, a conta do Portal do Cliente
(`cliente@opendesk.local` / `cliente123`). Essas contas não conseguem trocar senha, nome nem foto, e a
base inteira volta ao estado inicial todo dia às 03:00.

---

## Fase A — Banco (TiDB Cloud)
1. Crie conta em **tidbcloud.com** (login com GitHub ou Google, **sem cartão**).
2. Crie um cluster do plano gratuito (Starter/Serverless) numa região próxima.
3. Em **Connect**, gere a **senha** e copie a connection string (host `…tidbcloud.com`, porta `4000`).
   O TLS é exigido e o código liga sozinho para hosts `tidbcloud.com`.
4. **Popular o banco** — da sua máquina, na pasta do projeto (com `pnpm install` já feito). A senha
   fica só no seu terminal. Escolha uma senha forte para o admin:
   ```bash
   DATABASE_URL="mysql://USUARIO:SENHA@HOST:4000/test" ADMIN_PASSWORD="uma-senha-forte" \
     node scripts/bootstrap-remote.mjs
   ```
   Cria `opendesk` (149 tabelas + pessoas, chamados, projetos, inventário…) e `demo_erp` (ERP
   sintético + 42 consultas nomeadas) e imprime a contagem no fim.

> Guarde três URLs, trocando só o banco no fim: `…@HOST:4000/opendesk`, `…@HOST:4000/demo_erp` e
> `…@HOST:4000/test` (esta última é a do reset diário).

## Fase B — App (Render)
1. Crie conta em **render.com** (login com GitHub, **sem cartão** no plano free).
2. **New → Blueprint** → conecte o repositório `opendesk-portal` e escolha a branch que tem este
   arquivo. O Render lê o `render.yaml` e propõe **3 serviços**: `opendesk-query-api`,
   `opendesk-demo-grafana` e `opendesk-portal`.
3. Gere um token para os jobs agendados (guarde — ele vai no Render e no GitHub):
   ```bash
   node -e "console.log(require('crypto').randomBytes(24).toString('hex'))"
   ```
4. Preencha as variáveis marcadas (as senhas internas o Render gera sozinho):

   | Serviço | Variável | Valor |
   |---|---|---|
   | query-api | `TARGET_DB_URL` | `mysql://USUARIO:SENHA@HOST:4000/demo_erp` |
   | portal | `DATABASE_URL` | `mysql://USUARIO:SENHA@HOST:4000/opendesk` |
   | portal | `CRON_SHARED_TOKEN` | o token do passo 3 |
   | portal | `ERP_API_URL` | URL pública do `opendesk-query-api` (ex.: `https://opendesk-query-api.onrender.com`) |
   | portal | `GRAFANA_URL` | URL pública do `opendesk-demo-grafana` |
   | portal | `PUBLIC_BASE_URL` | URL pública do `opendesk-portal` |

   > As URLs públicas só existem depois de criar os serviços: aplique, copie-as do painel, preencha e
   > faça **Manual Deploy** do portal.
5. **Apply** → o Render builda as três imagens e sobe. Acompanhe os logs do portal.

## Fase C — Rotina (GitHub Actions)
1. No GitHub: **Settings → Secrets and variables → Actions → New repository secret**:

   | Secret | Valor |
   |---|---|
   | `DEMO_DATABASE_URL` | `mysql://USUARIO:SENHA@HOST:4000/test` |
   | `DEMO_ADMIN_PASSWORD` | a mesma senha forte do admin da Fase A |
   | `DEMO_PORTAL_URL` | URL pública do portal (sem barra no fim) |
   | `DEMO_QUERY_API_URL` | URL pública da query-api (sem barra no fim) |
   | `DEMO_CRON_TOKEN` | o token do passo B.3 |
2. **Actions → demo-reset → Run workflow** uma vez: recarrega a base e dispara os syncs (Rupturas,
   Superestocados, Validades, Pescador, Indicadores, Layouts, Monitoramento). Daí em diante ele roda
   sozinho às 03:00.
3. ⚠️ O GitHub **desliga workflows agendados** de repositório público depois de 60 dias sem commits.
   Se a demo parar de se renovar, reative em **Actions** (ou faça qualquer commit).

## Fase D — Conferir
- Portal: abrir a URL → cartão "Demonstração com dados fictícios" → **Entrar**. Navegar por Suporte
  (Indicadores), Gestão de Negócios (Formação de Preço, Pescador, Mapa de Compras), Indicadores e
  Relatórios.
- Portal do Cliente: `/cliente` → **Entrar** → títulos, boleto em PDF, notas, DANFE e XML.
- Admin (`admin@opendesk.local` + a senha forte): Administração → Monitoramento mostra o Grafana
  fictício.

## Solução de problemas
| Sintoma | Causa provável |
|---|---|
| query-api "failed" no boot | `TARGET_DB_URL` errada — confira host, senha e o banco `demo_erp` no fim. |
| Login entra e volta para a tela | `JWT_SECRET`/`VITE_APP_ID` ausentes (o blueprint define os dois) ou `PUBLIC_BASE_URL` errada. |
| Painéis vazios | O `demo-reset` ainda não rodou — dispare à mão (Fase C.2). |
| Monitoramento "não configurado" | `GRAFANA_URL` vazia no portal ou o serviço do Grafana fictício dormindo (abra a tela de novo). |
| `demo-reset` falha no bootstrap | Veja o passo no log do Actions: mensagem do TiDB = incompatibilidade de SQL (me mostre). |
| Portal lento no 1º acesso | Cold start do plano free (fora do horário do keep-warm). |
