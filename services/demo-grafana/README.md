# demo-grafana

Grafana **fictício** (com um "Zabbix" embutido) para a demonstração do OpenDesk. Responde só o que
`server/grafanaApi.ts` consome, para a tela **Administração → Monitoramento** e os modos TV
(`InfraestruturaPainelTV`, `InfraestruturaEstatisticasTV`) funcionarem sem o Grafana real.

| Rota | Uso no portal |
| --- | --- |
| `GET /api/dashboards/uid/1ZzEtkV7k` | definição do painel (links + serviços) |
| `POST /api/ds/query` | valores dos quadros e das antenas |
| `GET /api/datasources/uid/mPFSsARVz` | id do datasource Zabbix |
| `POST /api/datasources/uid/mPFSsARVz/resources/zabbix-api` | `host.get`, `item.get`, `history.get`, `trend.get` ("fora desde") |

Sem banco: os valores saem do relógio. O painel tem 2 links de operadoras inventadas, 8 serviços de
um servidor de ERP inventado e 6 antenas Wi-Fi (mais um host de "outro cliente" que o filtro do portal
tem de esconder). Situações:

- **Parados:** Agente de backup (desde 2h17 antes da subida) e antena COMPRAS (desde 26 h antes — o
  "fora desde" sai pelo `trend.get`).
- **Sem leitura:** Coletor de arquivos (parou de reportar 45 min antes da subida).
- **Atenção:** antena RS · ADM (SNMP fora) e RECEBIMENTO (perda de pacote alta).
- **Oscilando:** link Conecta Sul (cai 5 min a cada 47), antena ESTOQUE (3 min a cada 55) e o
  Integrador de pedidos ("Reiniciando" 3 min a cada 25).

Reiniciar o serviço reinicia a contagem das paradas longas.

## Rodar

```bash
cd services/demo-grafana
npm install
npm start            # porta 4100 (PORT=...)
```

Credenciais aceitas: `Authorization: Bearer demo-grafana-token` ou Basic `demo:demo`
(trocáveis por `DEMO_GRAFANA_TOKEN`, `DEMO_GRAFANA_USUARIO`, `DEMO_GRAFANA_SENHA`).

No `.env` do portal (e reiniciar o portal):

```
GRAFANA_URL=http://localhost:4100
GRAFANA_TOKEN=demo-grafana-token
```

## Histórico (estatísticas)

O histórico de falhas é gravado pelo job `POST /api/scheduled/infraestrutura-aviso` (2 em 2 min).
Para a modal/TV de estatísticas já abrir com 30 dias de dados, carregue no banco do portal:

```bash
mysql --default-character-set=utf8mb4 -h127.0.0.1 -P3307 -uroot -p < historico.portal.sql
```
