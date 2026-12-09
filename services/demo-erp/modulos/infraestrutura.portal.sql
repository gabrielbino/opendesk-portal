SET NAMES utf8mb4;
-- ============================================================================
-- OpenDesk — histórico de DEMONSTRAÇÃO do Monitoramento (Administração → Monitoramento →
-- Estatísticas e o Modo TV de estatísticas), no banco do PORTAL.
--
-- O histórico real é gravado pelo job /api/scheduled/infraestrutura-aviso (2 em 2 min) a partir do
-- Grafana; na demo ele começaria vazio. Aqui entram 30 dias de falhas JÁ ENCERRADAS dos itens do
-- painel fictício de services/demo-grafana (as chaves são as que o portal monta:
-- `m:<host>|<item>|<nome>` e `a:<host>`). Nada termina depois da meia-noite de hoje (SP): as paradas
-- atuais são o job que abre, com o início lido do "Zabbix" da demo.
--
-- Instantes em ms calculados só com UNIX_TIMESTAMP() (independe do fuso do servidor MySQL).
-- Idempotente: apaga antes os incidentes ENCERRADOS destas chaves que terminaram antes de hoje.
--   mysql.exe --default-character-set=utf8mb4 -h127.0.0.1 -P3307 -uroot -p < historico.portal.sql
-- ============================================================================

USE opendesk;

SET @agora := UNIX_TIMESTAMP();
SET @hoje0 := FLOOR((@agora - 10800) / 86400) * 86400 + 10800;   -- 00:00 de hoje em SP (UTC-3), epoch s

DROP TEMPORARY TABLE IF EXISTS tmp_demo_infra_cat;
CREATE TEMPORARY TABLE tmp_demo_infra_cat (
  cod VARCHAR(12) PRIMARY KEY,
  chave VARCHAR(400), nome VARCHAR(200), onde VARCHAR(200), grupo VARCHAR(120),
  tipo VARCHAR(16), situacao VARCHAR(16), texto VARCHAR(80)
) DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_unicode_ci;

INSERT INTO tmp_demo_infra_cat VALUES
 ('link1',  'm:OPENDESK-FW-MATRIZ|Link Litoral Fibra - status|SC - LINK 1 - LITORAL FIBRA 500 MB', 'SC - LINK 1 - LITORAL FIBRA 500 MB', 'OPENDESK-FW-MATRIZ', 'Links de Internet', 'link', 'falha', 'DOWN'),
 ('link2',  'm:OPENDESK-FW-MATRIZ|Link Conecta Sul - status|SC - LINK 2 - CONECTA SUL 300 MB',     'SC - LINK 2 - CONECTA SUL 300 MB',   'OPENDESK-FW-MATRIZ', 'Links de Internet', 'link', 'falha', 'DOWN'),
 ('erp',    'm:OPENDESK-SRV-ERP-DEMO|ERP Aplicação (erpapp.exe)|ERP Aplicação',                   'ERP Aplicação',         'OPENDESK-SRV-ERP-DEMO', 'Servidor ERP — OPENDESK-SRV-ERP-DEMO', 'servico', 'falha', 'Parado'),
 ('banco',  'm:OPENDESK-SRV-ERP-DEMO|Banco de dados (dbserver.exe)|Banco de dados',               'Banco de dados',        'OPENDESK-SRV-ERP-DEMO', 'Servidor ERP — OPENDESK-SRV-ERP-DEMO', 'servico', 'falha', 'Parado'),
 ('ftp',    'm:OPENDESK-SRV-ERP-DEMO|Servidor FTP (ftpsvc)|Servidor FTP',                         'Servidor FTP',          'OPENDESK-SRV-ERP-DEMO', 'Servidor ERP — OPENDESK-SRV-ERP-DEMO', 'servico', 'falha', 'Parado'),
 ('backup', 'm:OPENDESK-SRV-ERP-DEMO|Agente de backup (BackupAgent.exe)|Agente de backup',        'Agente de backup',      'OPENDESK-SRV-ERP-DEMO', 'Servidor ERP — OPENDESK-SRV-ERP-DEMO', 'servico', 'falha', 'Parado'),
 ('relay',  'm:OPENDESK-SRV-ERP-DEMO|Relay de e-mail (SmtpRelay.exe)|Relay de e-mail',            'Relay de e-mail',       'OPENDESK-SRV-ERP-DEMO', 'Servidor ERP — OPENDESK-SRV-ERP-DEMO', 'servico', 'falha', 'OFFLINE'),
 ('coletor','m:OPENDESK-SRV-ERP-DEMO|/Coletor de arquivos.*status/|Coletor de arquivos',          'Coletor de arquivos',   'OPENDESK-SRV-ERP-DEMO', 'Servidor ERP — OPENDESK-SRV-ERP-DEMO', 'servico', 'sem_dados', 'Sem leitura'),
 ('apadm',  'a:OPENDESK-SC-WIFI-AP-ADM',       'Antena SC · ADM',      'OPENDESK-SC-WIFI-AP-ADM',       'Antenas Wi-Fi', 'antena', 'falha', 'Fora do ar'),
 ('apest',  'a:OPENDESK-SC-WIFI-AP-ESTOQUE',   'Antena SC · ESTOQUE',  'OPENDESK-SC-WIFI-AP-ESTOQUE',   'Antenas Wi-Fi', 'antena', 'falha', 'Fora do ar'),
 ('aprec',  'a:OPENDESK-AP-RECEBIMENTO',       'Antena RECEBIMENTO',   'OPENDESK-AP-RECEBIMENTO',       'Antenas Wi-Fi', 'antena', 'falha', 'Fora do ar'),
 ('apcomp', 'a:OPENDESK-AP-COMPRAS',           'Antena COMPRAS',       'OPENDESK-AP-COMPRAS',           'Antenas Wi-Fi', 'antena', 'falha', 'Fora do ar');

DELETE i FROM infraestrutura_incidente i
  JOIN tmp_demo_infra_cat c ON c.chave = i.chave
 WHERE i.fimEm IS NOT NULL AND i.fimEm < @hoje0 * 1000;

-- (cod, dias atrás, minuto do dia em SP, duração em minutos)
INSERT INTO infraestrutura_incidente (chave, nome, onde, grupo, tipo, situacao, texto, inicioEm, fimEm)
WITH RECURSIVE
  dias (d) AS (SELECT 1 UNION ALL SELECT d + 1 FROM dias WHERE d < 30),
  eventos (cod, d, m, dur) AS (
    -- link instável: 3 quedas curtas por dia
              SELECT 'link2', d, 540 + MOD(d * 37, 240), 5 FROM dias
    UNION ALL SELECT 'link2', d, 840 + MOD(d * 53, 180), 4 + MOD(d, 6) FROM dias
    UNION ALL SELECT 'link2', d, 1200 + MOD(d * 11, 90), 5 FROM dias
    -- antena do estoque: 2 quedas de 3 min por dia
    UNION ALL SELECT 'apest', d, 480 + MOD(d * 29, 300), 3 FROM dias
    UNION ALL SELECT 'apest', d, 900 + MOD(d * 41, 240), 3 FROM dias
    -- casos esparsos
    UNION ALL SELECT 'link1',    4,  610,  35 UNION ALL SELECT 'link1',   17,  845, 130
    UNION ALL SELECT 'backup',   2,  120, 185 UNION ALL SELECT 'backup',   9,   60, 300
    UNION ALL SELECT 'backup',  16, 1000,  75 UNION ALL SELECT 'backup',  23, 1200, 210
    UNION ALL SELECT 'banco',   12,  480,  12
    UNION ALL SELECT 'erp',      6,  700,   8 UNION ALL SELECT 'erp',     21,  900,   9
    UNION ALL SELECT 'ftp',     14, 1300,  18
    UNION ALL SELECT 'relay',   10,  500,  45
    UNION ALL SELECT 'coletor',  3,  300,  25 UNION ALL SELECT 'coletor', 11, 1380,  55
    UNION ALL SELECT 'coletor', 26,  200,  90
    UNION ALL SELECT 'apcomp',   5,  400,  95 UNION ALL SELECT 'apcomp',  13,  600, 240
    UNION ALL SELECT 'apcomp',  19,   30, 600 UNION ALL SELECT 'apcomp',  27,  700,  50
    UNION ALL SELECT 'apcomp',  29,  100, 380
    UNION ALL SELECT 'aprec',    8,  640,  20 UNION ALL SELECT 'aprec',   24,  780,  22
    UNION ALL SELECT 'apadm',   15, 1100, 125
  )
SELECT c.chave, c.nome, c.onde, c.grupo, c.tipo, c.situacao, c.texto,
       (@hoje0 - e.d * 86400 + e.m * 60) * 1000,
       (@hoje0 - e.d * 86400 + (e.m + e.dur) * 60) * 1000
FROM eventos e JOIN tmp_demo_infra_cat c ON c.cod = e.cod
WHERE e.m + e.dur < 1440;

-- Início do histórico = 30 dias atrás (base da disponibilidade); preserva um início mais antigo.
INSERT INTO infraestrutura_coleta (id, inicioEm, ultimaEm)
VALUES (1, (@hoje0 - 30 * 86400) * 1000, @agora * 1000)
ON DUPLICATE KEY UPDATE inicioEm = LEAST(inicioEm, VALUES(inicioEm)), ultimaEm = GREATEST(ultimaEm, VALUES(ultimaEm));

DROP TEMPORARY TABLE IF EXISTS tmp_demo_infra_cat;
