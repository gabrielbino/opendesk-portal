SET NAMES utf8mb4;
-- ============================================================================
-- OpenDesk — dados de demonstração NO BANCO DO PORTAL para Layouts Integração e Pedidos por Layout.
--
-- Parte da tela não vem do ERP: o recebimento pelo FTP chega pelo coletor da VM
-- (POST /api/monitor-arquivos/ftp/exclusoes → indicadores_ftp_exclusao), e avisos, memória do
-- "reenvio" e o histórico dos Pedidos por Layout são tabelas do portal. Aqui elas são semeadas
-- sem mudar código:
--   monarq_destino                    2 destinos WhatsApp fictícios (só para os avisos terem a quem mandar)
--   indicadores_layout_visto          memória do layout em "reenvio solicitado" (ASSOCIAÇÃO ALFA)
--   indicadores_layout_recebimento    confirmação de recebimento ligada em 6 cards
--   indicadores_ftp_exclusao          exclusões do FTP dos últimos 14 dias + hoje (até agora)
--   indicadores_layout_aviso          1 aviso de atraso (30 min, recorrente)
--   indicadores_pedido_aviso          1 aviso de chegada de pedidos (job indicadores-aviso-recebimento)
--   indicadores_pedido_layout_hist    fotos de 30 em 30 min dos 13 dias anteriores (comparativo/sparkline)
--
-- ⚠️ Colunas TIMESTAMP: o portal conecta com timezone=Z, então grava/lê o horário UTC "de parede".
--    Por isso tudo aqui usa UTC_TIMESTAMP() (e SP = UTC − 3h), nunca NOW().
-- ⚠️ As exclusões do FTP são fotos: "recebido" só vale no dia (regra do portal). Rode de novo
--    uma vez por dia (é idempotente) para os cards voltarem a ficar verdes no dia seguinte.
-- Depende de services/demo-erp/seed.sql (lê demo_erp.erp_pedidos_layout) e de layouts.sql.
--   mysql.exe --default-character-set=utf8mb4 -h127.0.0.1 -P3307 -uroot -p < layouts.portal.sql
-- ============================================================================

USE opendesk;

SET @utc   := UTC_TIMESTAMP();
SET @sp    := @utc - INTERVAL 3 HOUR;          -- São Paulo (sem horário de verão)
SET @hoje  := DATE(@sp);

-- ─────────────── Destinos WhatsApp fictícios ───────────────
INSERT INTO monarq_destino (waContaId, tipo, identificador, nome, ativo, universal) VALUES
  ('monitor', 'contato', '5548999990101', 'Plantão Integrações (demo)', 1, 0),
  ('monitor', 'grupo',   'Integrações OpenDesk (demo)', 'Grupo Integrações (demo)', 1, 0)
ON DUPLICATE KEY UPDATE nome = VALUES(nome), ativo = 1;

SET @d1 := (SELECT id FROM monarq_destino WHERE waContaId = 'monitor' AND tipo = 'contato' AND identificador = '5548999990101');
SET @d2 := (SELECT id FROM monarq_destino WHERE waContaId = 'monitor' AND tipo = 'grupo' AND identificador = 'Integrações OpenDesk (demo)');

-- ─────────────── Reenvio solicitado: o portal "já viu" a ASSOCIAÇÃO ALFA exportando de hora em hora ───────────────
DELETE FROM indicadores_layout_visto WHERE chave = 'ASSOCIAÇÃO ALFA|D:\\erp\\assocalfa\\RS';
INSERT INTO indicadores_layout_visto (chave, ultimaEm, intervaloMin)
VALUES ('ASSOCIAÇÃO ALFA|D:\\erp\\assocalfa\\RS', (UNIX_TIMESTAMP() - 4 * 3600) * 1000, 60);

-- ─────────────── Confirmação de recebimento pelo FTP (configuração por card) ───────────────
DELETE FROM indicadores_layout_recebimento WHERE layoutChave IN (
  'REDE ALFA|D:\\erp\\redealfa\\SC\\pre\\Bkp', 'REDE ALFA|D:\\erp\\redealfa\\RS\\pre\\Bkp',
  'DROGA SUL|D:\\erp\\drogasul\\Condicoes', 'BETA RS|D:\\erp\\beta\\RS',
  'TETA|D:\\erp\\teta\\pedidos', 'FARMA PONTE|D:\\erp\\farmaponte\\estoque');
INSERT INTO indicadores_layout_recebimento (layoutChave, origens, ativo, avisarWhatsApp, destinoIds, dias, criadoPorId) VALUES
  ('REDE ALFA|D:\\erp\\redealfa\\SC\\pre\\Bkp',
     JSON_ARRAY(JSON_OBJECT('usuario', 'OPENDESKDIST\\redealfa', 'pasta', '/redealfa/opendesk/pre')),
     1, 1, JSON_ARRAY(@d1), JSON_ARRAY(1,2,3,4,5), NULL),
  ('REDE ALFA|D:\\erp\\redealfa\\RS\\pre\\Bkp',
     JSON_ARRAY(JSON_OBJECT('usuario', 'OPENDESKDIST\\redealfa', 'pasta', '/redealfa/opendesk/rs')),
     1, 0, JSON_ARRAY(), NULL, NULL),
  ('DROGA SUL|D:\\erp\\drogasul\\Condicoes',
     JSON_ARRAY(JSON_OBJECT('usuario', 'OPENDESKDIST\\drogasul', 'pasta', '/drogasul/opendesksc')),
     1, 0, JSON_ARRAY(), NULL, NULL),
  ('BETA RS|D:\\erp\\beta\\RS',
     JSON_ARRAY(JSON_OBJECT('usuario', 'OPENDESKDIST\\betars', 'pasta', '/betars/listas'),
                JSON_OBJECT('usuario', 'OPENDESKDIST\\betars', 'pasta', '/betars/listas/bkp')),
     1, 0, JSON_ARRAY(), NULL, NULL),
  ('TETA|D:\\erp\\teta\\pedidos',
     JSON_ARRAY(JSON_OBJECT('usuario', 'OPENDESKDIST\\teta', 'pasta', '/teta/pedidos')),
     1, 0, JSON_ARRAY(), NULL, NULL),
  ('FARMA PONTE|D:\\erp\\farmaponte\\estoque',
     JSON_ARRAY(JSON_OBJECT('usuario', 'OPENDESKDIST\\farmaponte', 'pasta', '/farmaponte/estoque')),
     1, 0, JSON_ARRAY(), NULL, NULL);

-- ─────────────── Exclusões do FTP (o cliente baixa e apaga) ───────────────
-- Agenda em minutos do dia (SP). Hoje fica só o que já aconteceu; a DROGA SUL não buscou hoje
-- (card "aguardando") e o RS da REDE ALFA busca só às 23:50 (aguardando quase o dia todo).
DELETE FROM indicadores_ftp_exclusao WHERE usuario IN (
  'OPENDESKDIST\\redealfa', 'OPENDESKDIST\\drogasul', 'OPENDESKDIST\\betars',
  'OPENDESKDIST\\teta', 'OPENDESKDIST\\farmaponte', 'OPENDESKDIST\\coopdelta');

INSERT IGNORE INTO indicadores_ftp_exclusao (ocorridoEm, usuario, pasta, arquivo, recebidoEm)
WITH RECURSIVE
  dias (d) AS (SELECT 0 UNION ALL SELECT d + 1 FROM dias WHERE d < 14),
  horas (h) AS (SELECT 0 UNION ALL SELECT h + 1 FROM horas WHERE h < 23),
  agenda (usuario, pasta, minuto, prefixo, arquivos, pula_hoje) AS (
              SELECT 'OPENDESKDIST\\redealfa', '/redealfa/opendesk/pre', 502, 'ErpSC_', 3, 0     -- 08:22, 3 ZIPs
    UNION ALL SELECT 'OPENDESKDIST\\redealfa', '/redealfa/opendesk/rs', 1430, 'ErpRS_', 1, 0     -- 23:50
    UNION ALL SELECT 'OPENDESKDIST\\drogasul', '/drogasul/opendesksc', 570, 'Condicoes_', 1, 1   -- 09:30, hoje não
    UNION ALL SELECT 'OPENDESKDIST\\betars', '/betars/listas', 465, 'ListaRS_', 2, 0             -- 07:45
    UNION ALL SELECT 'OPENDESKDIST\\farmaponte', '/farmaponte/estoque', 400, 'Estoque_', 1, 0    -- 06:40
    UNION ALL SELECT 'OPENDESKDIST\\farmaponte', '/farmaponte/estoque', 1115, 'Estoque_', 1, 0   -- 18:35
    UNION ALL SELECT 'OPENDESKDIST\\coopdelta', '/coopdelta/lista', 615, 'Lista_', 1, 0          -- 10:15 (sem card ligado: só sugestão)
    UNION ALL SELECT 'OPENDESKDIST\\teta', '/teta/pedidos', h * 60 + 12, 'Pedidos_', 1, 0 FROM horas  -- de hora em hora, :12
  ),
  arq (n) AS (SELECT 1 UNION ALL SELECT n + 1 FROM arq WHERE n < 3),
  linhas AS (
    SELECT CAST(@hoje - INTERVAL dias.d DAY AS DATETIME) + INTERVAL agenda.minuto MINUTE + INTERVAL 0 + (arq.n - 1) * 7 SECOND AS sp,
           agenda.usuario, agenda.pasta, agenda.prefixo, arq.n, dias.d, agenda.pula_hoje
    FROM dias CROSS JOIN agenda JOIN arq ON arq.n <= agenda.arquivos
  )
SELECT sp + INTERVAL 3 HOUR, usuario, pasta,
       CONCAT(prefixo, DATE_FORMAT(sp, '%Y_%m_%d'), IF(n > 1, CONCAT('_', n), ''),
              IF(prefixo = 'Pedidos_', CONCAT('_', LPAD(HOUR(sp), 2, '0')), ''),
              IF(prefixo IN ('ErpSC_', 'ErpRS_'), '.zip', '.txt')),
       sp + INTERVAL 3 HOUR + INTERVAL 40 SECOND
FROM linhas
WHERE sp + INTERVAL 3 HOUR <= @utc
  AND NOT (d = 0 AND pula_hoje = 1)
  AND NOT (prefixo = 'Pedidos_' AND d > 0 AND HOUR(sp) NOT BETWEEN 7 AND 20);

-- ─────────────── Aviso de ATRASO por WhatsApp (job layouts-integracao-aviso) ───────────────
DELETE e FROM indicadores_layout_aviso_envio e
  JOIN indicadores_layout_aviso a ON a.id = e.avisoId
 WHERE a.nome IN ('Plantão integrações (demo)', 'Redes críticas fora do horário (demo)');
DELETE FROM indicadores_layout_aviso WHERE nome IN ('Plantão integrações (demo)', 'Redes críticas fora do horário (demo)');
INSERT INTO indicadores_layout_aviso (nome, ativo, layoutChaves, limiteMin, recorrente, repetirMin, destinoIds, dias, criadoPorId) VALUES
  ('Plantão integrações (demo)', 1,
     JSON_ARRAY('ASSOCIADOS RS|D:\\erp\\associados\\RS', 'ETA RS|D:\\erp\\eta\\RS',
                'REDE ALFA|D:\\erp\\redealfa\\SC\\pre\\Bkp', 'REDE ALFA|D:\\erp\\redealfa\\RS\\pre\\Bkp',
                'ASSOCIAÇÃO ALFA|D:\\erp\\assocalfa\\RS', 'DROGARIA VIDA PLENA|D:\\erp\\vidaplena\\precos'),
     30, 1, 60, JSON_ARRAY(@d1, @d2), NULL, NULL),
  ('Redes críticas fora do horário (demo)', 0,
     JSON_ARRAY('ASSOCIADOS RS|D:\\erp\\associados\\RS', 'REDE ALFA|D:\\erp\\redealfa\\SC\\pre\\Bkp'),
     120, 0, 60, JSON_ARRAY(@d1), JSON_ARRAY(0, 6), NULL);

-- ─────────────── Aviso de RECEBIMENTO de pedidos (job indicadores-aviso-recebimento) ───────────────
DELETE FROM indicadores_pedido_aviso WHERE nome = 'Chegada de pedidos — redes principais (demo)';
INSERT INTO indicadores_pedido_aviso (nome, ativo, silencioMin, layouts, destinoIds, dias)
VALUES ('Chegada de pedidos — redes principais (demo)', 1, 3,
        JSON_ARRAY('REDE ALFA', 'BETA RS', 'ETA RS'), JSON_ARRAY(@d2), JSON_ARRAY(1,2,3,4,5));

-- ─────────────── Histórico dos Pedidos por Layout: 13 dias anteriores, de 30 em 30 min ───────────────
-- Base = o total do dia de hoje em demo_erp.erp_pedidos_layout, com um fator por dia (0,75–1,25)
-- e uma curva acumulada (os pedidos chegam entre 07:30 e 17:30). Hoje NÃO é mexido: é o job
-- indicadores-pedidos-layout-snapshot que grava.
INSERT INTO indicadores_pedido_layout_hist
  (dia, hhmm, estado, layout, qtdPedidos, valorPedido, qtdCortados, valorCortados, qtdTotal, capturadoEm)
WITH RECURSIVE
  dias (d) AS (SELECT 1 UNION ALL SELECT d + 1 FROM dias WHERE d < 13),
  slots (m) AS (SELECT 480 UNION ALL SELECT m + 30 FROM slots WHERE m < 1320),
  base AS (
    SELECT estado, layout,
           SUM(IF(status = 'aceito', qt_ped, 0)) AS qa, SUM(IF(status = 'aceito', vl_pedido, 0)) AS va,
           SUM(IF(status = 'cortado', qt_ped, 0)) AS qc, SUM(IF(status = 'cortado', vl_pedido, 0)) AS vc
    FROM demo_erp.erp_pedidos_layout
    WHERE estado IN ('SC', 'RS')
    GROUP BY estado, layout
  ),
  calc AS (
    SELECT DATE_FORMAT(@hoje - INTERVAL dias.d DAY, '%Y-%m-%d') AS dia,
           CONCAT(LPAD(FLOOR(slots.m / 60), 2, '0'), CHAR(58), LPAD(MOD(slots.m, 60), 2, '0')) AS hhmm,
           CAST(@hoje - INTERVAL dias.d DAY AS DATETIME) + INTERVAL slots.m MINUTE + INTERVAL 3 HOUR AS capturado,
           base.estado, base.layout,
           (0.75 + MOD(dias.d * 7 + CHAR_LENGTH(base.layout), 6) / 10)
             * LEAST(1, GREATEST(0.05, (slots.m - 450) / 600)) AS f,
           base.qa, base.va, base.qc, base.vc
    FROM dias CROSS JOIN slots CROSS JOIN base
  )
SELECT dia, hhmm, estado, layout,
       ROUND(qa * f), IF(ROUND(qa * f) = 0, 0, ROUND(va * f, 2)), ROUND(qc * f), IF(ROUND(qc * f) = 0, 0, ROUND(vc * f, 2)),
       ROUND(qa * f) + ROUND(qc * f), capturado
FROM calc
ON DUPLICATE KEY UPDATE
  qtdPedidos = VALUES(qtdPedidos), valorPedido = VALUES(valorPedido),
  qtdCortados = VALUES(qtdCortados), valorCortados = VALUES(valorCortados),
  qtdTotal = VALUES(qtdTotal), capturadoEm = VALUES(capturadoEm);
