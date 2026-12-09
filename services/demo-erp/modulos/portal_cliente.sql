SET NAMES utf8mb4;
-- ═══════════════════════════════════════════════════════════════════════════════════════════════
-- Módulo PORTAL DO CLIENTE — ERP sintético (banco demo_erp).
--
-- Espelha, em miniatura, o que as consultas do portal externo leem no ERP de verdade:
--   erp_portal_cliente_clientes  ≈ V_CLIEN  (cadastro: CNPJ, pagador, e-mail, endereço)
--   erp_portal_cliente_estab     ≈ ESTAB    (o emitente: OpenDesk Distribuidora Demo, SC e RS)
--   erp_portal_cliente_agentes   ≈ AGCOB    (agentes de cobrança: BB, Sicredi, BB c/ cessão a FIDC, Itaú)
--   erp_portal_cliente_titulos   ≈ CTREC    (títulos: a vencer, vencidos, pagos e sem boleto)
--   erp_portal_cliente_notas     ≈ NFSCB    (notas de saída: emitidas, cancelada, sem XML, ORC, em aberto)
--   erp_portal_cliente_nota_itens           (itens, com produtos de erp_produtos)
--   erp_portal_cliente_nf_xml    ≈ FS_NFXML (XML nfeProc fictício, homologação = SEM VALOR FISCAL)
--
-- Tudo fictício: CNPJs com raiz 9 e DV válido, endereços inventados, e-mails @opendesk.local.
-- Os dígitos verificadores são calculados aqui mesmo:
--   * chave de acesso da NF-e (44 dígitos, módulo 11);
--   * código de barras do boleto (44 dígitos, DV geral módulo 11 Febraban, fator de vencimento
--     na base nova de 22/02/2025 = 1000), com o campo livre de cada banco (BB convênio de 7
--     dígitos/carteira 17; Sicredi com DV do nosso número e do campo livre; Itaú carteira 109 com
--     os DACs módulo 10).
-- Datas relativas a CURDATE(): a demo parece sempre atual. Idempotente.
-- ═══════════════════════════════════════════════════════════════════════════════════════════════
USE demo_erp;
SET SESSION group_concat_max_len = 4194304;

DROP TABLE IF EXISTS erp_portal_cliente_nf_xml;
DROP TABLE IF EXISTS erp_portal_cliente_nota_itens;
DROP TABLE IF EXISTS erp_portal_cliente_titulos;
DROP TABLE IF EXISTS erp_portal_cliente_notas;
DROP TABLE IF EXISTS erp_portal_cliente_agentes;
DROP TABLE IF EXISTS erp_portal_cliente_estab;
DROP TABLE IF EXISTS erp_portal_cliente_clientes;

-- ─── Estabelecimentos (o emitente) ───────────────────────────────────────────
CREATE TABLE erp_portal_cliente_estab (
  cod_estabe INT PRIMARY KEY,
  razao VARCHAR(120) NOT NULL,
  fantasia VARCHAR(120) NOT NULL,
  cnpj CHAR(14) NOT NULL,
  ie VARCHAR(20) NOT NULL,
  endereco VARCHAR(120) NOT NULL,
  numero VARCHAR(10) NOT NULL,
  complemento VARCHAR(60) NOT NULL,
  bairro VARCHAR(60) NOT NULL,
  cidade VARCHAR(60) NOT NULL,
  cod_mun INT NOT NULL,
  uf CHAR(2) NOT NULL,
  cuf CHAR(2) NOT NULL,
  cep CHAR(8) NOT NULL,
  fone VARCHAR(11) NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

INSERT INTO erp_portal_cliente_estab VALUES
 (1, 'OpenDesk Distribuidora Demo Ltda', 'OpenDesk Distribuidora Demo', '91234567000188', '259999990',
  'Rua das Acácias Demo', '1000', 'Galpão 2', 'Distrito Industrial Demo', 'São José', 4216602, 'SC', '42', '88100000', '48999990100'),
 (2, 'OpenDesk Distribuidora Demo Ltda', 'OpenDesk Distribuidora Demo', '91234567000269', '0969999990',
  'Avenida dos Ipês Demo', '500', 'Pavilhão B', 'Polo Logístico Demo', 'Canoas', 4304606, 'RS', '43', '92000000', '48999990200');

-- ─── Cadastro de clientes (V_CLIEN) ──────────────────────────────────────────
-- Grupo "Bem Estar": pagador 50101 paga a si e a duas filiais (+ uma filial INATIVA, que a view
-- não traz). É o grupo da conta de demonstração cliente@opendesk.local.
-- "Vida Plena" (RS) e "Saúde Total" (SC) são outros pagadores — servem para conferir o isolamento.
CREATE TABLE erp_portal_cliente_clientes (
  cod_cliente INT PRIMARY KEY,
  cod_clipag INT NOT NULL,
  cnpj CHAR(14) NOT NULL,
  pessoa CHAR(1) NOT NULL,
  razao_social VARCHAR(120) NOT NULL,
  fantasia VARCHAR(120) NOT NULL,
  email VARCHAR(255) NULL,
  cod_vendedor INT NULL,
  id_politica INT NULL,
  ie VARCHAR(20) NOT NULL,
  num_alvara VARCHAR(20) NULL,
  endereco VARCHAR(120) NOT NULL,
  numero VARCHAR(10) NOT NULL,
  bairro VARCHAR(60) NOT NULL,
  cidade VARCHAR(60) NOT NULL,
  cod_mun INT NOT NULL,
  uf CHAR(2) NOT NULL,
  cep CHAR(8) NOT NULL,
  fone VARCHAR(11) NOT NULL,
  cod_estabe INT NOT NULL,
  ativo TINYINT(1) NOT NULL DEFAULT 1,
  KEY (cnpj),
  KEY (cod_clipag)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

INSERT INTO erp_portal_cliente_clientes VALUES
 (50101, 50101, '92345678000124', 'J', 'Farmácia Bem Estar Ltda', 'Farmácia Bem Estar', 'cliente@opendesk.local',
  12, 3, '259999101', 'AL-0101/2026', 'Rua das Flores Demo', '120', 'Centro', 'Florianópolis', 4205407, 'SC', '88010000', '48999990111', 1, 1),
 (50102, 50101, '92345678000205', 'J', 'Farmácia Bem Estar Ltda', 'Farmácia Bem Estar - Centro', 'centro.bemestar@opendesk.local',
  12, 3, '259999102', 'AL-0102/2026', 'Avenida Beira-Mar Demo', '455', 'Centro', 'Florianópolis', 4205407, 'SC', '88015000', '48999990112', 1, 1),
 (50103, 50101, '92345678000396', 'J', 'Farmácia Bem Estar Ltda', 'Farmácia Bem Estar - Trindade', 'trindade.bemestar@opendesk.local',
  12, 3, '259999103', 'AL-0103/2026', 'Rua dos Ipês Demo', '88', 'Trindade', 'Florianópolis', 4205407, 'SC', '88036000', '48999990113', 1, 1),
 (50104, 50101, '92345678000477', 'J', 'Farmácia Bem Estar Ltda', 'Farmácia Bem Estar - Lagoa (encerrada)', 'lagoa.bemestar@opendesk.local',
  12, 3, '259999104', NULL, 'Rua das Gaivotas Demo', '15', 'Lagoa', 'Florianópolis', 4205407, 'SC', '88062000', '48999990114', 1, 0),
 (50201, 50201, '93456789000170', 'J', 'Drogaria Vida Plena Ltda', 'Drogaria Vida Plena', 'vidaplena@opendesk.local',
  21, 5, '0969999201', 'AL-0201/2026', 'Rua dos Andradas Demo', '700', 'Centro Histórico', 'Porto Alegre', 4314902, 'RS', '90020000', '48999990121', 2, 1),
 (50202, 50201, '93456789000251', 'J', 'Drogaria Vida Plena Ltda', 'Drogaria Vida Plena - Canoas', 'canoas.vidaplena@opendesk.local',
  21, 5, '0969999202', 'AL-0202/2026', 'Avenida Guilherme Demo', '1500', 'Centro', 'Canoas', 4304606, 'RS', '92010000', '48999990122', 2, 1),
 (50301, 50301, '94567812000167', 'J', 'Farmácia Saúde Total Ltda', 'Farmácia Saúde Total', 'saudetotal@opendesk.local',
  14, 2, '259999301', 'AL-0301/2026', 'Rua Coronel Demo', '33', 'Kobrasol', 'São José', 4216602, 'SC', '88102000', '48999990131', 1, 1);

-- ─── Agentes de cobrança (AGCOB) ─────────────────────────────────────────────
CREATE TABLE erp_portal_cliente_agentes (
  cod_agente INT PRIMARY KEY,
  cod_banco INT NOT NULL,
  agencia VARCHAR(10) NOT NULL,
  conta VARCHAR(15) NOT NULL,
  carteira VARCHAR(5) NOT NULL,
  convenio VARCHAR(7) NULL,          -- BB: convênio de 7 dígitos
  cooperativa CHAR(4) NULL,          -- Sicredi
  posto CHAR(2) NULL,                -- Sicredi
  cod_beneficiario CHAR(5) NULL,     -- Sicredi
  aceite CHAR(1) NOT NULL,
  flg_cedente TINYINT(1) NOT NULL,
  des_cedente VARCHAR(120) NULL,
  cgc_cedente CHAR(14) NULL,
  blq_msg1 VARCHAR(120) NOT NULL,
  blq_obs1 VARCHAR(120) NULL,
  blq_obs2 VARCHAR(120) NULL,
  blq_obs3 VARCHAR(120) NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

INSERT INTO erp_portal_cliente_agentes VALUES
 (1, 1,   '3401-2', '45678-9', '17',  '2987654', NULL, NULL, NULL, 'N', 0, NULL, NULL,
  'PAGÁVEL EM QUALQUER BANCO ATÉ O VENCIMENTO', 'NÃO RECEBER APÓS 30 DIAS DO VENCIMENTO', 'BOLETO DE DEMONSTRAÇÃO - DADOS FICTÍCIOS', NULL),
 (2, 748, '0716',   '12345-6', '1',   NULL, '0716', '08', '12345', 'N', 0, NULL, NULL,
  'PAGÁVEL PREFERENCIALMENTE NAS COOPERATIVAS SICREDI', 'NÃO RECEBER APÓS 30 DIAS DO VENCIMENTO', 'BOLETO DE DEMONSTRAÇÃO - DADOS FICTÍCIOS', NULL),
 (3, 1,   '3401-2', '78901-3', '17',  '3123456', NULL, NULL, NULL, 'N', 1, 'FIDC RECEBÍVEIS DEMO', '91827364000103',
  'PAGÁVEL EM QUALQUER BANCO ATÉ O VENCIMENTO', 'TÍTULO CEDIDO AO FIDC RECEBÍVEIS DEMO', 'BOLETO DE DEMONSTRAÇÃO - DADOS FICTÍCIOS', NULL),
 (4, 341, '0457',   '23456-7', '109', NULL, NULL, NULL, NULL, 'N', 0, NULL, NULL,
  'ATÉ O VENCIMENTO PAGUE PREFERENCIALMENTE NO ITAÚ', 'BOLETO DE DEMONSTRAÇÃO - DADOS FICTÍCIOS', NULL, NULL);

-- ─── Notas fiscais de saída (NFSCB) ──────────────────────────────────────────
CREATE TABLE erp_portal_cliente_notas (
  id INT AUTO_INCREMENT PRIMARY KEY,
  cod_estabe INT NOT NULL,
  ser_nota VARCHAR(3) NOT NULL,
  num_nota INT NOT NULL,
  cod_cliente INT NOT NULL,
  dat_emissao DATETIME NOT NULL,
  vlr_produtos DECIMAL(14,2) NOT NULL DEFAULT 0,
  vlr_icms DECIMAL(14,2) NOT NULL DEFAULT 0,
  vlr_total DECIMAL(14,2) NOT NULL DEFAULT 0,
  qtd_volumes INT NOT NULL DEFAULT 0,
  status CHAR(1) NOT NULL,             -- F fechada · C cancelada · A em aberto
  tem_xml TINYINT(1) NOT NULL,         -- usado só na geração; a consulta lê o FS_NFXML
  cod_pedido INT NOT NULL,
  cnf CHAR(8) NULL,
  chave_base CHAR(43) NULL,
  chv_acesso CHAR(44) NULL,
  num_protocolo CHAR(15) NULL,
  UNIQUE KEY (cod_estabe, ser_nota, num_nota),
  KEY (cod_cliente, dat_emissao),
  KEY (chv_acesso)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Uma nota a cada `passo` dias por loja, nos últimos ~11 meses.
INSERT INTO erp_portal_cliente_notas (cod_estabe, ser_nota, num_nota, cod_cliente, dat_emissao, status, tem_xml, cod_pedido)
WITH RECURSIVE k(n) AS (SELECT 0 UNION ALL SELECT n + 1 FROM k WHERE n < 80),
lojas AS (
  SELECT 50101 AS cod_cliente, 6 AS passo, 1 AS desloc UNION ALL
  SELECT 50102, 8, 3 UNION ALL
  SELECT 50103, 9, 2 UNION ALL
  SELECT 50104, 15, 200 UNION ALL
  SELECT 50201, 10, 4 UNION ALL
  SELECT 50202, 14, 6 UNION ALL
  SELECT 50301, 12, 5
),
base AS (
  SELECT c.cod_cliente, c.cod_estabe, k.n,
         CAST(CURDATE() - INTERVAL 0 + (l.desloc + k.n * l.passo) DAY AS DATETIME)
           + INTERVAL 0 + (8 + MOD(k.n * 5 + c.cod_cliente, 10)) HOUR
           + INTERVAL MOD(k.n * 17 + c.cod_cliente, 60) MINUTE AS dt
  FROM lojas l
  JOIN erp_portal_cliente_clientes c ON c.cod_cliente = l.cod_cliente
  JOIN k ON l.desloc + k.n * l.passo <= 330
)
SELECT cod_estabe, '1',
       IF(cod_estabe = 1, 48000, 21000) + ROW_NUMBER() OVER (PARTITION BY cod_estabe ORDER BY dt, cod_cliente),
       cod_cliente, dt,
       CASE WHEN cod_cliente = 50101 AND n = 2 THEN 'C' ELSE 'F' END,          -- cancelada depois de autorizada
       CASE WHEN cod_cliente = 50102 AND n = 1 THEN 0 ELSE 1 END,              -- emitida, mas sem XML guardado
       0
FROM base;

-- Os casos que o portal NÃO deve mostrar: cancelada nunca autorizada (série ORC, sem XML) e
-- documento em aberto (série XXX, sem chave).
INSERT INTO erp_portal_cliente_notas (cod_estabe, ser_nota, num_nota, cod_cliente, dat_emissao, status, tem_xml, cod_pedido) VALUES
 (1, 'ORC', 900001, 50101, CAST(CURDATE() - INTERVAL 20 DAY AS DATETIME) + INTERVAL 10 HOUR, 'C', 0, 0),
 (1, 'XXX', 990001, 50101, CAST(CURDATE() - INTERVAL 9 DAY AS DATETIME) + INTERVAL 15 HOUR, 'A', 0, 0);

UPDATE erp_portal_cliente_notas SET cod_pedido = 9100000 + num_nota WHERE cod_pedido = 0;

-- ─── Itens (produtos de erp_produtos, do mesmo estabelecimento) ─────────────
CREATE TABLE erp_portal_cliente_nota_itens (
  nota_id INT NOT NULL,
  item INT NOT NULL,
  cod_produto INT NOT NULL,
  descricao VARCHAR(160) NOT NULL,
  ncm CHAR(8) NOT NULL,
  quantidade INT NOT NULL,
  vlr_unitario DECIMAL(12,4) NOT NULL,
  vlr_total DECIMAL(14,2) NOT NULL,
  vlr_icms DECIMAL(14,2) NOT NULL,
  lote VARCHAR(30) NOT NULL,
  validade DATE NOT NULL,
  vlr_pmc DECIMAL(12,2) NOT NULL,
  PRIMARY KEY (nota_id, item)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

INSERT INTO erp_portal_cliente_nota_itens
WITH RECURSIVE i(n) AS (SELECT 1 UNION ALL SELECT n + 1 FROM i WHERE n < 5),
prod AS (
  SELECT p.*, ROW_NUMBER() OVER (PARTITION BY p.cod_estabe ORDER BY p.codigo) AS rn,
         COUNT(*) OVER (PARTITION BY p.cod_estabe) AS qt
  FROM erp_produtos p
),
qt AS (SELECT cod_estabe, MAX(qt) AS qt FROM prod GROUP BY cod_estabe),
itens AS (
  SELECT nt.id AS nota_id, i.n AS item, nt.cod_estabe,
         1 + MOD(nt.num_nota * 7 + i.n * 11, q.qt) AS rn,
         3 + MOD(nt.num_nota * 3 + i.n * 7, 22) AS quantidade
  FROM erp_portal_cliente_notas nt
  JOIN qt q ON q.cod_estabe = nt.cod_estabe
  JOIN i ON i.n <= 2 + MOD(nt.num_nota, 4)
)
SELECT it.nota_id, it.item, p.codigo, p.nome,
       IF(p.categoria = 'Outros', '33049990', '30049099'),
       it.quantidade,
       ROUND(p.custo_medio_liquido * 1.25, 2),
       ROUND(it.quantidade * ROUND(p.custo_medio_liquido * 1.25, 2), 2),
       ROUND(ROUND(it.quantidade * ROUND(p.custo_medio_liquido * 1.25, 2), 2) * 0.17, 2),
       COALESCE(p.lote, CONCAT('L', p.codigo)),
       COALESCE(p.validade_lote, CURDATE() + INTERVAL 540 DAY),
       ROUND(p.custo_medio_liquido * 1.25 * 1.38, 2)
FROM itens it
JOIN prod p ON p.cod_estabe = it.cod_estabe AND p.rn = it.rn;

UPDATE erp_portal_cliente_notas nt
JOIN (SELECT nota_id, SUM(vlr_total) AS vp, SUM(vlr_icms) AS vi, SUM(quantidade) AS q
      FROM erp_portal_cliente_nota_itens GROUP BY nota_id) s ON s.nota_id = nt.id
SET nt.vlr_produtos = s.vp, nt.vlr_icms = s.vi, nt.vlr_total = s.vp, nt.qtd_volumes = GREATEST(1, CEIL(s.q / 24));

-- ─── Chave de acesso (44 dígitos, DV módulo 11 com pesos 2..9) ──────────────
UPDATE erp_portal_cliente_notas nt
JOIN erp_portal_cliente_estab e ON e.cod_estabe = nt.cod_estabe
SET nt.cnf = LPAD(MOD(nt.num_nota * 7919 + 12345, 100000000), 8, '0'),
    nt.chave_base = CONCAT(e.cuf, DATE_FORMAT(nt.dat_emissao, '%y%m'), e.cnpj, '55', LPAD(nt.ser_nota, 3, '0'),
                           LPAD(nt.num_nota, 9, '0'), '1', LPAD(MOD(nt.num_nota * 7919 + 12345, 100000000), 8, '0'))
WHERE nt.ser_nota = '1';

UPDATE erp_portal_cliente_notas nt
JOIN (
  WITH RECURSIVE pos(k) AS (SELECT 1 UNION ALL SELECT k + 1 FROM pos WHERE k < 43)
  SELECT x.id, SUM(CAST(SUBSTRING(x.chave_base, 44 - pos.k, 1) AS UNSIGNED) * (2 + MOD(pos.k - 1, 8))) AS soma
  FROM erp_portal_cliente_notas x JOIN pos
  WHERE x.chave_base IS NOT NULL
  GROUP BY x.id
) s ON s.id = nt.id
SET nt.chv_acesso = CONCAT(nt.chave_base, IF(MOD(s.soma, 11) < 2, 0, 11 - MOD(s.soma, 11))),
    nt.num_protocolo = CONCAT(LEFT(nt.chave_base, 2), '2', DATE_FORMAT(nt.dat_emissao, '%y'), LPAD(MOD(nt.num_nota * 104729, 10000000000), 10, '0'));

-- ─── Títulos (CTREC): 1 a 3 parcelas por nota emitida ───────────────────────
CREATE TABLE erp_portal_cliente_titulos (
  cod_documento INT PRIMARY KEY,
  cod_estabe INT NOT NULL,
  cod_cliente INT NOT NULL,
  tip_documento VARCHAR(3) NOT NULL,
  num_documento VARCHAR(15) NOT NULL,
  par_documento VARCHAR(3) NOT NULL,
  status CHAR(1) NOT NULL,              -- A em aberto (vencido = A com vencimento passado) · Q quitado
  dat_emissao DATE NOT NULL,
  dat_vencimento DATE NOT NULL,
  dat_pagamento DATE NULL,
  vlr_documento DECIMAL(14,2) NOT NULL,
  vlr_saldo DECIMAL(14,2) NOT NULL,
  per_juros DECIMAL(6,3) NOT NULL,       -- % ao dia
  per_mulatrpag DECIMAL(6,3) NOT NULL,   -- % de multa
  cod_agente INT NOT NULL,
  num_bloqueto VARCHAR(20) NULL,
  dgv_bloqueto VARCHAR(2) NULL,
  cod_barra CHAR(44) NULL,
  ser_nforigem VARCHAR(3) NOT NULL,
  num_nforigem INT NOT NULL,
  cod_pedido INT NOT NULL,
  cod_vendedor INT NULL,
  -- apoio à geração dos dígitos (o ERP não tem): bases sem o DV
  nn_base VARCHAR(30) NULL,
  livre_base VARCHAR(30) NULL,
  campo_livre CHAR(25) NULL,
  barra_base CHAR(43) NULL,
  registrado TINYINT(1) NOT NULL DEFAULT 1,
  KEY (cod_cliente, status),
  KEY (num_nforigem)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

INSERT INTO erp_portal_cliente_titulos
  (cod_documento, cod_estabe, cod_cliente, tip_documento, num_documento, par_documento, status,
   dat_emissao, dat_vencimento, dat_pagamento, vlr_documento, vlr_saldo, per_juros, per_mulatrpag,
   cod_agente, ser_nforigem, num_nforigem, cod_pedido, cod_vendedor, registrado)
WITH RECURSIVE p(n) AS (SELECT 1 UNION ALL SELECT n + 1 FROM p WHERE n < 3),
parc AS (
  SELECT nt.*, c.cod_vendedor, p.n AS par, 1 + MOD(nt.num_nota, 3) AS qtd_par,
         DATE(nt.dat_emissao) + INTERVAL 0 + (14 + 14 * p.n) DAY AS venc,
         ROUND(nt.vlr_total / (1 + MOD(nt.num_nota, 3)), 2) AS vlr_par
  FROM erp_portal_cliente_notas nt
  JOIN erp_portal_cliente_clientes c ON c.cod_cliente = nt.cod_cliente
  JOIN p ON p.n <= 1 + MOD(nt.num_nota, 3)
  WHERE nt.status = 'F' AND nt.ser_nota = '1'
),
sit AS (
  SELECT parc.*,
         CASE
           WHEN venc >= CURDATE() THEN 'A'
           WHEN venc >= CURDATE() - INTERVAL 40 DAY AND MOD(num_nota + par, 4) = 0 THEN 'A'
           ELSE 'Q'
         END AS st,
         IF(vlr_par * qtd_par <> vlr_total AND par = 1, vlr_total - vlr_par * (qtd_par - 1), vlr_par) AS vlr
  FROM parc
)
SELECT 7100000 + ROW_NUMBER() OVER (ORDER BY dat_emissao, num_nota, par),
       cod_estabe, cod_cliente, 'DP', CAST(num_nota AS CHAR), CAST(par AS CHAR), st,
       DATE(dat_emissao), venc,
       IF(st = 'Q', venc - INTERVAL MOD(num_nota + par, 3) DAY, NULL),
       vlr, IF(st = 'A', vlr, 0), 0.330, 2.000,
       CASE MOD(num_nota, 10) WHEN 6 THEN 2 WHEN 7 THEN 2 WHEN 8 THEN 3 WHEN 9 THEN 4 ELSE 1 END,
       ser_nota, num_nota, cod_pedido, cod_vendedor,
       -- títulos de notas dos últimos 2 dias ainda não foram registrados no banco (sem boleto)
       IF(st = 'A' AND DATE(dat_emissao) >= CURDATE() - INTERVAL 2 DAY, 0, 1)
FROM sit;

-- Bases de cada banco ------------------------------------------------------------------------
-- BB (convênio 7 dígitos, carteira 17): campo livre = 000000 + nosso número (convênio + 10) + carteira.
UPDATE erp_portal_cliente_titulos t JOIN erp_portal_cliente_agentes a ON a.cod_agente = t.cod_agente
SET t.num_bloqueto = CONCAT(a.convenio, LPAD(t.cod_documento, 10, '0')),
    t.dgv_bloqueto = '',
    t.campo_livre = CONCAT('000000', a.convenio, LPAD(t.cod_documento, 10, '0'), a.carteira)
WHERE a.cod_banco = 1;

-- Sicredi: nosso número = AA + byte 2 + sequencial(5) + DV (mód. 11 sobre coop+posto+benef+AA+byte+seq).
UPDATE erp_portal_cliente_titulos t JOIN erp_portal_cliente_agentes a ON a.cod_agente = t.cod_agente
SET t.nn_base = CONCAT(a.cooperativa, a.posto, a.cod_beneficiario, DATE_FORMAT(t.dat_emissao, '%y'), '2', LPAD(MOD(t.cod_documento, 100000), 5, '0'))
WHERE a.cod_banco = 748;

UPDATE erp_portal_cliente_titulos t
JOIN (
  WITH RECURSIVE pos(k) AS (SELECT 1 UNION ALL SELECT k + 1 FROM pos WHERE k < 30)
  SELECT x.cod_documento,
         SUM(CAST(SUBSTRING(x.nn_base, CHAR_LENGTH(x.nn_base) - pos.k + 1, 1) AS UNSIGNED) * (2 + MOD(pos.k - 1, 8))) AS soma
  FROM erp_portal_cliente_titulos x JOIN pos ON pos.k <= CHAR_LENGTH(x.nn_base)
  WHERE x.nn_base IS NOT NULL
  GROUP BY x.cod_documento
) s ON s.cod_documento = t.cod_documento
JOIN erp_portal_cliente_agentes a ON a.cod_agente = t.cod_agente
SET t.num_bloqueto = CONCAT(RIGHT(t.nn_base, 8), IF(11 - MOD(s.soma, 11) > 9, 0, 11 - MOD(s.soma, 11))),
    t.dgv_bloqueto = '';

-- Campo livre Sicredi: tipo 1 · carteira 1 · nosso número(9) · coop(4) · posto(2) · benef(5) · 1 · 0 · DV.
UPDATE erp_portal_cliente_titulos t JOIN erp_portal_cliente_agentes a ON a.cod_agente = t.cod_agente
SET t.livre_base = CONCAT('11', t.num_bloqueto, a.cooperativa, a.posto, a.cod_beneficiario, '10')
WHERE a.cod_banco = 748;

UPDATE erp_portal_cliente_titulos t
JOIN (
  WITH RECURSIVE pos(k) AS (SELECT 1 UNION ALL SELECT k + 1 FROM pos WHERE k < 30)
  SELECT x.cod_documento,
         SUM(CAST(SUBSTRING(x.livre_base, CHAR_LENGTH(x.livre_base) - pos.k + 1, 1) AS UNSIGNED) * (2 + MOD(pos.k - 1, 8))) AS soma
  FROM erp_portal_cliente_titulos x JOIN pos ON pos.k <= CHAR_LENGTH(x.livre_base)
  WHERE x.livre_base IS NOT NULL
  GROUP BY x.cod_documento
) s ON s.cod_documento = t.cod_documento
SET t.campo_livre = CONCAT(t.livre_base, IF(11 - MOD(s.soma, 11) > 9, 0, 11 - MOD(s.soma, 11)));

-- Itaú (carteira 109): carteira · nosso número(8) · DAC · agência(4) · conta(5) · DAC · 000. DACs módulo 10.
UPDATE erp_portal_cliente_titulos t JOIN erp_portal_cliente_agentes a ON a.cod_agente = t.cod_agente
SET t.num_bloqueto = LPAD(MOD(t.cod_documento, 100000000), 8, '0'),
    t.nn_base = CONCAT(a.agencia, LEFT(a.conta, 5), a.carteira, LPAD(MOD(t.cod_documento, 100000000), 8, '0'))
WHERE a.cod_banco = 341;

UPDATE erp_portal_cliente_titulos t
JOIN (
  WITH RECURSIVE pos(k) AS (SELECT 1 UNION ALL SELECT k + 1 FROM pos WHERE k < 30)
  SELECT x.cod_documento,
         SUM(IF(CAST(SUBSTRING(x.nn_base, CHAR_LENGTH(x.nn_base) - pos.k + 1, 1) AS UNSIGNED) * IF(MOD(pos.k, 2) = 1, 2, 1) > 9,
                CAST(SUBSTRING(x.nn_base, CHAR_LENGTH(x.nn_base) - pos.k + 1, 1) AS UNSIGNED) * IF(MOD(pos.k, 2) = 1, 2, 1) - 9,
                CAST(SUBSTRING(x.nn_base, CHAR_LENGTH(x.nn_base) - pos.k + 1, 1) AS UNSIGNED) * IF(MOD(pos.k, 2) = 1, 2, 1))) AS soma
  FROM erp_portal_cliente_titulos x JOIN pos ON pos.k <= CHAR_LENGTH(x.nn_base)
  JOIN erp_portal_cliente_agentes a2 ON a2.cod_agente = x.cod_agente AND a2.cod_banco = 341
  GROUP BY x.cod_documento
) s ON s.cod_documento = t.cod_documento
SET t.dgv_bloqueto = MOD(10 - MOD(s.soma, 10), 10);

-- DAC agência/conta (módulo 10 sobre agência + conta): mesma conta para todos os títulos do agente.
UPDATE erp_portal_cliente_titulos t JOIN erp_portal_cliente_agentes a ON a.cod_agente = t.cod_agente
JOIN (
  WITH RECURSIVE pos(k) AS (SELECT 1 UNION ALL SELECT k + 1 FROM pos WHERE k < 9)
  SELECT a3.cod_agente,
         SUM(IF(CAST(SUBSTRING(CONCAT(a3.agencia, LEFT(a3.conta, 5)), 10 - pos.k, 1) AS UNSIGNED) * IF(MOD(pos.k, 2) = 1, 2, 1) > 9,
                CAST(SUBSTRING(CONCAT(a3.agencia, LEFT(a3.conta, 5)), 10 - pos.k, 1) AS UNSIGNED) * IF(MOD(pos.k, 2) = 1, 2, 1) - 9,
                CAST(SUBSTRING(CONCAT(a3.agencia, LEFT(a3.conta, 5)), 10 - pos.k, 1) AS UNSIGNED) * IF(MOD(pos.k, 2) = 1, 2, 1))) AS soma
  FROM erp_portal_cliente_agentes a3 JOIN pos
  WHERE a3.cod_banco = 341
  GROUP BY a3.cod_agente
) s ON s.cod_agente = a.cod_agente
SET t.campo_livre = CONCAT(a.carteira, t.num_bloqueto, t.dgv_bloqueto, a.agencia, LEFT(a.conta, 5), MOD(10 - MOD(s.soma, 10), 10), '000')
WHERE a.cod_banco = 341;

-- Código de barras: banco(3) · moeda 9 · DV · fator(4) · valor(10) · campo livre(25) -----------------
-- Fator na base nova: 22/02/2025 = 1000.
UPDATE erp_portal_cliente_titulos t JOIN erp_portal_cliente_agentes a ON a.cod_agente = t.cod_agente
SET t.barra_base = CONCAT(LPAD(a.cod_banco, 3, '0'), '9',
                          LPAD(DATEDIFF(t.dat_vencimento, '2025-02-22') + 1000, 4, '0'),
                          LPAD(ROUND(t.vlr_documento * 100), 10, '0'),
                          t.campo_livre)
WHERE t.registrado = 1;

UPDATE erp_portal_cliente_titulos t
JOIN (
  WITH RECURSIVE pos(k) AS (SELECT 1 UNION ALL SELECT k + 1 FROM pos WHERE k < 43)
  SELECT x.cod_documento,
         SUM(CAST(SUBSTRING(x.barra_base, 44 - pos.k, 1) AS UNSIGNED) * (2 + MOD(pos.k - 1, 8))) AS soma
  FROM erp_portal_cliente_titulos x JOIN pos
  WHERE x.barra_base IS NOT NULL
  GROUP BY x.cod_documento
) s ON s.cod_documento = t.cod_documento
SET t.cod_barra = CONCAT(LEFT(t.barra_base, 4),
                         IF(11 - MOD(s.soma, 11) IN (0, 10, 11), 1, 11 - MOD(s.soma, 11)),
                         SUBSTRING(t.barra_base, 5));

-- Sem registro no banco: sem nosso número nem código de barras.
UPDATE erp_portal_cliente_titulos SET num_bloqueto = NULL, dgv_bloqueto = NULL, campo_livre = NULL WHERE registrado = 0;

-- ─── XML autorizado (FS_NFXML) ───────────────────────────────────────────────
CREATE TABLE erp_portal_cliente_nf_xml (
  chv_acesso CHAR(44) PRIMARY KEY,
  xml MEDIUMTEXT NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

INSERT INTO erp_portal_cliente_nf_xml (chv_acesso, xml)
SELECT nt.chv_acesso,
  CONCAT(
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<nfeProc xmlns="http://www.portalfiscal.inf.br/nfe" versao="4.00">',
    '<NFe xmlns="http://www.portalfiscal.inf.br/nfe">',
    '<infNFe Id="NFe', nt.chv_acesso, '" versao="4.00">',
    '<ide><cUF>', e.cuf, '</cUF><cNF>', nt.cnf, '</cNF><natOp>VENDA DE MERCADORIA ADQUIRIDA DE TERCEIROS</natOp>',
    '<mod>55</mod><serie>', nt.ser_nota, '</serie><nNF>', nt.num_nota, '</nNF>',
    '<dhEmi>', DATE_FORMAT(nt.dat_emissao, '%Y-%m-%dT%H:%i:%s'), '-03:00</dhEmi>',
    '<dhSaiEnt>', DATE_FORMAT(nt.dat_emissao + INTERVAL 1 HOUR, '%Y-%m-%dT%H:%i:%s'), '-03:00</dhSaiEnt>',
    '<tpNF>1</tpNF><idDest>1</idDest><cMunFG>', e.cod_mun, '</cMunFG><tpImp>1</tpImp><tpEmis>1</tpEmis>',
    '<cDV>', RIGHT(nt.chv_acesso, 1), '</cDV><tpAmb>2</tpAmb><finNFe>1</finNFe><indFinal>0</indFinal>',
    '<indPres>9</indPres><procEmi>0</procEmi><verProc>OpenDesk Demo 1.0</verProc></ide>',
    '<emit><CNPJ>', e.cnpj, '</CNPJ><xNome>', e.razao, '</xNome><xFant>', e.fantasia, '</xFant>',
    '<enderEmit><xLgr>', e.endereco, '</xLgr><nro>', e.numero, '</nro><xCpl>', e.complemento, '</xCpl>',
    '<xBairro>', e.bairro, '</xBairro><cMun>', e.cod_mun, '</cMun><xMun>', e.cidade, '</xMun><UF>', e.uf, '</UF>',
    '<CEP>', e.cep, '</CEP><cPais>1058</cPais><xPais>BRASIL</xPais><fone>', e.fone, '</fone></enderEmit>',
    '<IE>', e.ie, '</IE><CRT>3</CRT></emit>',
    '<dest><CNPJ>', c.cnpj, '</CNPJ><xNome>', c.razao_social, '</xNome>',
    '<enderDest><xLgr>', c.endereco, '</xLgr><nro>', c.numero, '</nro><xBairro>', c.bairro, '</xBairro>',
    '<cMun>', c.cod_mun, '</cMun><xMun>', c.cidade, '</xMun><UF>', c.uf, '</UF><CEP>', c.cep, '</CEP>',
    '<cPais>1058</cPais><xPais>BRASIL</xPais><fone>', c.fone, '</fone></enderDest>',
    '<indIEDest>1</indIEDest><IE>', c.ie, '</IE><email>', COALESCE(c.email, ''), '</email></dest>',
    itens.det,
    '<total><ICMSTot><vBC>', nt.vlr_produtos, '</vBC><vICMS>', nt.vlr_icms, '</vICMS><vICMSDeson>0.00</vICMSDeson>',
    '<vFCP>0.00</vFCP><vBCST>0.00</vBCST><vST>0.00</vST><vFCPST>0.00</vFCPST><vFCPSTRet>0.00</vFCPSTRet>',
    '<vProd>', nt.vlr_produtos, '</vProd><vFrete>0.00</vFrete><vSeg>0.00</vSeg><vDesc>0.00</vDesc><vII>0.00</vII>',
    '<vIPI>0.00</vIPI><vIPIDevol>0.00</vIPIDevol><vPIS>0.00</vPIS><vCOFINS>0.00</vCOFINS><vOutro>0.00</vOutro>',
    '<vNF>', nt.vlr_total, '</vNF></ICMSTot></total>',
    '<transp><modFrete>0</modFrete><transporta><CNPJ>', e.cnpj, '</CNPJ><xNome>', e.razao, ' (frota própria)</xNome>',
    '<IE>', e.ie, '</IE><xEnder>', e.endereco, ', ', e.numero, '</xEnder><xMun>', e.cidade, '</xMun><UF>', e.uf, '</UF></transporta>',
    '<vol><qVol>', nt.qtd_volumes, '</qVol><esp>VOLUMES</esp><marca>OPENDESK</marca>',
    '<pesoL>', FORMAT(nt.qtd_volumes * 4.2, 3, 'en_US'), '</pesoL><pesoB>', FORMAT(nt.qtd_volumes * 4.6, 3, 'en_US'), '</pesoB></vol></transp>',
    COALESCE(CONCAT('<cobr><fat><nFat>', nt.num_nota, '</nFat><vOrig>', nt.vlr_total, '</vOrig><vDesc>0.00</vDesc><vLiq>', nt.vlr_total, '</vLiq></fat>', dups.dup, '</cobr>'), ''),
    '<pag><detPag><indPag>1</indPag><tPag>15</tPag><vPag>', nt.vlr_total, '</vPag></detPag></pag>',
    '<infAdic><infCpl>DOCUMENTO EMITIDO EM AMBIENTE DE DEMONSTRAÇÃO - SEM VALOR FISCAL;DADOS FICTÍCIOS GERADOS PARA PORTFÓLIO;',
    'PEDIDO DE VENDA ', nt.cod_pedido, '</infCpl>',
    '<obsCont xCampo="COD_CLIENTE"><xTexto>', c.cod_cliente, '</xTexto></obsCont>',
    IF(c.num_alvara IS NULL, '', CONCAT('<obsCont xCampo="NUM_ALVARA"><xTexto>', c.num_alvara, '</xTexto></obsCont>')),
    '<obsCont xCampo="COMERCIAL"><xTexto>VENDEDOR ', LPAD(c.cod_vendedor, 5, '0'), '</xTexto></obsCont>',
    '<obsCont xCampo="ROTA"><xTexto>', IF(e.uf = 'SC', 'GRANDE FLORIANÓPOLIS', 'REGIÃO METROPOLITANA POA'), '</xTexto></obsCont>',
    '<obsCont xCampo="PED.VENDA"><xTexto>', nt.cod_pedido, '</xTexto></obsCont>',
    '</infAdic></infNFe></NFe>',
    '<protNFe versao="4.00"><infProt><tpAmb>2</tpAmb><verAplic>DEMO-1.0</verAplic><chNFe>', nt.chv_acesso, '</chNFe>',
    '<dhRecbto>', DATE_FORMAT(nt.dat_emissao + INTERVAL 2 MINUTE, '%Y-%m-%dT%H:%i:%s'), '-03:00</dhRecbto>',
    '<nProt>', nt.num_protocolo, '</nProt><digVal>T3BlbkRlc2tEZW1vU2VtVmFsb3I=</digVal>',
    '<cStat>100</cStat><xMotivo>Autorizado o uso da NF-e</xMotivo></infProt></protNFe>',
    '</nfeProc>'
  )
FROM erp_portal_cliente_notas nt
JOIN erp_portal_cliente_estab e ON e.cod_estabe = nt.cod_estabe
JOIN erp_portal_cliente_clientes c ON c.cod_cliente = nt.cod_cliente
JOIN (
  SELECT ni.nota_id,
    GROUP_CONCAT(CONCAT(
      '<det nItem="', ni.item, '"><prod><cProd>', ni.cod_produto, '</cProd><cEAN>SEM GTIN</cEAN><xProd>', ni.descricao, '</xProd>',
      '<NCM>', ni.ncm, '</NCM><CFOP>5102</CFOP><uCom>UN</uCom><qCom>', ni.quantidade, '.0000</qCom>',
      '<vUnCom>', ni.vlr_unitario, '</vUnCom><vProd>', ni.vlr_total, '</vProd><cEANTrib>SEM GTIN</cEANTrib>',
      '<uTrib>UN</uTrib><qTrib>', ni.quantidade, '.0000</qTrib><vUnTrib>', ni.vlr_unitario, '</vUnTrib><indTot>1</indTot>',
      '<rastro><nLote>', ni.lote, '</nLote><qLote>', ni.quantidade, '.000</qLote>',
      '<dFab>', DATE_FORMAT(ni.validade - INTERVAL 2 YEAR, '%Y-%m-%d'), '</dFab><dVal>', DATE_FORMAT(ni.validade, '%Y-%m-%d'), '</dVal></rastro>',
      '<med><cProdANVISA>1', LPAD(ni.cod_produto, 12, '0'), '</cProdANVISA><vPMC>', ni.vlr_pmc, '</vPMC></med></prod>',
      '<imposto><ICMS><ICMS00><orig>0</orig><CST>00</CST><modBC>3</modBC><vBC>', ni.vlr_total, '</vBC>',
      '<pICMS>17.00</pICMS><vICMS>', ni.vlr_icms, '</vICMS></ICMS00></ICMS>',
      '<PIS><PISNT><CST>04</CST></PISNT></PIS><COFINS><COFINSNT><CST>04</CST></COFINSNT></COFINS></imposto></det>'
    ) ORDER BY ni.item SEPARATOR '') AS det
  FROM erp_portal_cliente_nota_itens ni
  GROUP BY ni.nota_id
) itens ON itens.nota_id = nt.id
LEFT JOIN (
  SELECT t.num_nforigem, t.cod_estabe,
    GROUP_CONCAT(CONCAT('<dup><nDup>', LPAD(t.par_documento, 3, '0'), '</nDup><dVenc>', DATE_FORMAT(t.dat_vencimento, '%Y-%m-%d'),
                        '</dVenc><vDup>', t.vlr_documento, '</vDup></dup>') ORDER BY t.par_documento SEPARATOR '') AS dup
  FROM erp_portal_cliente_titulos t
  GROUP BY t.num_nforigem, t.cod_estabe
) dups ON dups.num_nforigem = nt.num_nota AND dups.cod_estabe = nt.cod_estabe
WHERE nt.chv_acesso IS NOT NULL AND nt.tem_xml = 1;

-- Resumo
SELECT 'clientes' AS tabela, COUNT(*) AS linhas FROM erp_portal_cliente_clientes
UNION ALL SELECT 'notas', COUNT(*) FROM erp_portal_cliente_notas
UNION ALL SELECT 'itens', COUNT(*) FROM erp_portal_cliente_nota_itens
UNION ALL SELECT 'titulos', COUNT(*) FROM erp_portal_cliente_titulos
UNION ALL SELECT 'xml', COUNT(*) FROM erp_portal_cliente_nf_xml;
