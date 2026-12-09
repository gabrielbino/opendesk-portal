SET NAMES utf8mb4;
-- ============================================================================
-- OpenDesk — demo-erp, módulo LAYOUTS DE INTEGRAÇÃO (Indicadores → Layouts Integração + TV).
--
-- Fonte da tela: consulta nomeada "Layouts_integracao" (codigoQuery 1051 no ERP real), que o
-- portal lê em server/erpQueries.ts → fetchLayoutsIntegracao e interpreta em
-- shared/layoutsIntegracao.ts (colunas Des_Grupo, Qtd_MinIntervMov, Dat_UltExpCad,
-- Dat_ProxAcionamento, Des_DirCad, Tip_Priori, Des_ExtPadPed).
--
-- A tabela guarda só o CADASTRO de cada layout e o "modo" da demonstração; os horários são
-- calculados pela consulta a cada leitura (layouts.queries.json), relativos ao relógio de
-- São Paulo (UTC-3, sem horário de verão), então a tela parece sempre atual:
--   ciclo           → última = acionamento mais recente da grade (âncora + k × intervalo);
--                     a barra anda sozinha e o card passa por "em risco" perto do próximo.
--   atrasado        → última = agora − (intervalo + atraso_min): atrasada há atraso_min, sempre.
--   sem_agendamento → intervalo 0 (cinza).
--   reenvio         → intervalo VAZIO (o "zerar" do ERP); a tela só mostra se o portal já viu o
--                     layout exportando (linha em opendesk.indicadores_layout_visto —
--                     ver layouts.portal.sql). Atraso contado de lá.
--   zerado          → data zero do SQL Server (1900-01-01): nunca visto → fica FORA da tela.
--   abandonado      → próximo acionamento há 40 dias: fica FORA (regra dos 7 dias do portal).
--
-- Nomes, pastas e redes são FICTÍCIOS (as redes repetem as de erp_pedidos_layout, de seed.sql).
-- Idempotente. Rodar:
--   mysql.exe --default-character-set=utf8mb4 -h127.0.0.1 -P3307 -uroot -p < layouts.sql
-- ============================================================================

USE demo_erp;

DROP TABLE IF EXISTS erp_layouts_integracao;
CREATE TABLE erp_layouts_integracao (
  id INT AUTO_INCREMENT PRIMARY KEY,
  des_grupo VARCHAR(80) NOT NULL,
  des_dir_cad VARCHAR(200) NOT NULL,
  des_ext_pad_ped VARCHAR(8) NULL,
  tip_priori VARCHAR(20) NOT NULL,
  qtd_min_interv_mov INT NULL,            -- NULL = "zerado" para reenvio da lista
  modo VARCHAR(16) NOT NULL,              -- ciclo | atrasado | sem_agendamento | reenvio | zerado | abandonado
  ancora_min INT NOT NULL DEFAULT 0,      -- minuto do dia (SP) em que a grade do ciclo começa
  atraso_min INT NOT NULL DEFAULT 0       -- atrasado/reenvio: minutos além do próximo acionamento
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT INTO erp_layouts_integracao
  (des_grupo, des_dir_cad, des_ext_pad_ped, tip_priori, qtd_min_interv_mov, modo, ancora_min, atraso_min) VALUES
 -- Diários de madrugada (com confirmação de recebimento pelo FTP em layouts.portal.sql)
 ('REDE ALFA',            'D:\\erp\\redealfa\\SC\\pre\\Bkp',      'TXT', '5-CRITICA', 1440, 'ciclo',            229,   0),  -- 03:49
 ('REDE ALFA',            'D:\\erp\\redealfa\\RS\\pre\\Bkp',      'TXT', '5-CRITICA', 1440, 'ciclo',            241,   0),  -- 04:01 (nome repetido, pasta diferente)
 ('DROGA SUL',            'D:\\erp\\drogasul\\Condicoes',         'PED', '3-ALTA',    1440, 'ciclo',            243,   0),  -- 04:03
 ('BETA RS',              'D:\\erp\\beta\\RS',                    'TXT', '3-ALTA',    1440, 'ciclo',            310,   0),  -- 05:10
 -- Grades ao longo do dia
 ('FARMA PONTE',          'D:\\erp\\farmaponte\\estoque',         'TXT', '2-NORMAL',   720, 'ciclo',            360,   0),
 ('BETA SC',              'D:\\erp\\beta\\SC',                    'TXT', '2-NORMAL',    60, 'ciclo',              5,   0),
 ('TETA',                 'D:\\erp\\teta\\pedidos',               'TXT', '3-ALTA',      60, 'ciclo',              5,   0),
 ('ETA SC',               'D:\\erp\\eta\\SC',                     'PED', '2-NORMAL',    30, 'ciclo',             12,   0),
 ('FARMÁCIA BEM ESTAR',   'D:\\erp\\bemestar\\precos',            NULL,  '2-NORMAL',   120, 'ciclo',             47,   0),
 ('DROGARIA VIDA PLENA',  'D:\\erp\\vidaplena\\estoque',          'TXT', '1-BAIXA',    240, 'ciclo',             90,   0),
 ('COOP DELTA',           'D:\\erp\\coopdelta\\lista',            'PED', '3-ALTA',     180, 'ciclo',             20,   0),
 ('GRUPO GAMA SAÚDE',     'D:\\erp\\gama\\condicoes',             NULL,  '2-NORMAL',   360, 'ciclo',            125,   0),
 ('REDE FARMA LITORAL',   'D:\\erp\\farmalitoral',                'TXT', '2-NORMAL',    45, 'ciclo',              3,   0),
 -- Atrasados (vermelho; o aviso de 30 min em layouts.portal.sql pega ETA RS e ASSOCIADOS RS)
 ('ASSOCIADOS RS',        'D:\\erp\\associados\\RS',              'TXT', '5-CRITICA', 1440, 'atrasado',           0, 135),
 ('ETA RS',               'D:\\erp\\eta\\RS',                     'PED', '2-NORMAL',    30, 'atrasado',           0,  41),
 ('DROGARIA VIDA PLENA',  'D:\\erp\\vidaplena\\precos',           'TXT', '2-NORMAL',    15, 'atrasado',           0,   7),
 -- Reenvio solicitado (intervalo apagado no ERP; o portal lembra 60 min — layouts.portal.sql)
 ('ASSOCIAÇÃO ALFA',      'D:\\erp\\assocalfa\\RS',               'TXT', '4-URGENTE',  NULL, 'reenvio',            0,  90),
 -- Sem agendamento (cinza), fora do compartilhamento D:\erp (o card copia o caminho como veio)
 ('LISTA PROMOCIONAL',    'C:\\ExportaWeb\\promo',                NULL,  '1-BAIXA',      0, 'sem_agendamento',    0,   0),
 -- Ficam FORA da tela (regras do portal): zerado nunca visto e cadastro abandonado
 ('REDE ÔMEGA',           'D:\\erp\\omega',                       'TXT', '2-NORMAL',    60, 'zerado',             0,   0),
 ('LABORATÓRIO KAPPA',    'D:\\erp\\kappa',                       'TXT', '2-NORMAL',  1440, 'abandonado',       180,   0);
