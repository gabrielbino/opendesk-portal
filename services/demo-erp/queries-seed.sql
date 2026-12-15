-- Gerado por services/demo-erp/montar.mjs a partir de queries.json + modulos/*.queries.json — não edite à mão.
SET NAMES utf8mb4;
USE demo_erp;
CREATE TABLE IF NOT EXISTS qapi_queries (
  chave varchar(120) NOT NULL,
  descricao varchar(500) DEFAULT NULL,
  sql_text mediumtext NOT NULL,
  params_json json DEFAULT NULL,
  atualizado_em timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (chave)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
REPLACE INTO qapi_queries (chave, descricao, sql_text) VALUES
('calc_precificacao_pr', 'Precificador — cálculo PR (cod_rt 41), mesma forma do RS. Parâmetros: cod_produto (lista), comissao, extra, frete, txst_extra (frações).', 'SELECT s.codigo, s.vl_cmc, s.pc_icms, s.pc_redicms, s.pc_diferimento, s.pc_piscofins, s.prc_venda, s.prc_fabric17, s.vl_pmpf, s.pc_mva, s.pc_recbaseicmssst, s.pc_debicms, ROUND(s.P * s.ief, 2) AS vl_icms, ROUND(s.st, 2) AS vl_st, ROUND(CASE WHEN s.st > 0 THEN s.P + s.st ELSE s.P END, 2) AS vl_comst, CASE WHEN s.P <= 0 OR s.C <= 0 THEN 0 ELSE ROUND(s.P - s.P * (s.ief + s.pisfr + s.com + s.ext + s.fre) - s.st * (s.fre + s.txst) - s.C, 2) END AS vl_mc, CASE WHEN s.P <= 0 OR s.C <= 0 THEN 0 ELSE ROUND((s.P - s.P * (s.ief + s.pisfr + s.com + s.ext + s.fre) - s.st * (s.fre + s.txst) - s.C) / s.P * 100, 2) END AS mc, CASE WHEN s.P <= 0 OR s.C <= 0 THEN 0 ELSE ROUND((s.P - s.C) / s.C * 100, 2) END AS mkp, s.cod_cst, s.cod_rt, s.ct FROM ( SELECT b.*, GREATEST(0, CASE WHEN b.vl_pmpf > 0 THEN b.vl_pmpf * (1 - b.pc_recbaseicmssst / 100) * b.pc_debicms / 100 - b.nom * (1 - b.pc_redicms / 100) * b.P ELSE b.P * ((1 + b.pc_mva / 100) * (1 - b.pc_recbaseicmssst / 100) * b.nom - b.nom * (1 - b.pc_redicms / 100)) END) AS st FROM ( SELECT p.cod_produto AS codigo, pr.vl_cmc, r.pc_icms, r.pc_redicms, r.pc_diferimento, p.pc_piscofins, pr.prc_venda, pr.prc_fabric17, pr.vl_pmpf, r.pc_mva, r.pc_recbaseicmssst, r.pc_debicms, pr.prc_fabric17 AS P, pr.vl_cmc AS C, r.pc_icms / 100 AS nom, r.pc_icms / 100 * (1 - r.pc_redicms / 100) * (1 - r.pc_diferimento / 100) AS ief, (1 - r.pc_icms / 100 * (1 - r.pc_diferimento / 100)) * p.pc_piscofins / 100 AS pisfr, prm.com, prm.ext, prm.fre, prm.txst, p.cod_cst, r.cod_rt, p.cod_clatri AS ct FROM erp_precificador_produto p JOIN erp_precificador_preco pr ON pr.cod_produto = p.cod_produto AND pr.uf = ''PR'' JOIN erp_precificador_regra r ON r.uf = ''PR'' AND r.ct = p.cod_clatri CROSS JOIN (SELECT CAST(:comissao AS DECIMAL(12,6)) AS com, CAST(:extra AS DECIMAL(12,6)) AS ext, CAST(:frete AS DECIMAL(12,6)) AS fre, CAST(:txst_extra AS DECIMAL(12,6)) AS txst) prm WHERE p.cod_produto IN (:cod_produto) ) b ) s ORDER BY s.codigo'),
('calc_precificacao_rs', 'Precificador — cálculo RS (estabe 2, cod_rt 51): ICMS nominal, redução, diferimento, ST (PMPF/MVA), MC e markup. Parâmetros: cod_produto (lista), comissao, extra, frete, txst_extra (frações).', 'SELECT s.codigo, s.vl_cmc, s.pc_icms, s.pc_redicms, s.pc_diferimento, s.pc_piscofins, s.prc_venda, s.prc_fabric17, s.vl_pmpf, s.pc_mva, s.pc_recbaseicmssst, s.pc_debicms, ROUND(s.P * s.ief, 2) AS vl_icms, ROUND(s.st, 2) AS vl_st, ROUND(CASE WHEN s.st > 0 THEN s.P + s.st ELSE s.P END, 2) AS vl_comst, CASE WHEN s.P <= 0 OR s.C <= 0 THEN 0 ELSE ROUND(s.P - s.P * (s.ief + s.pisfr + s.com + s.ext + s.fre) - s.st * (s.fre + s.txst) - s.C, 2) END AS vl_mc, CASE WHEN s.P <= 0 OR s.C <= 0 THEN 0 ELSE ROUND((s.P - s.P * (s.ief + s.pisfr + s.com + s.ext + s.fre) - s.st * (s.fre + s.txst) - s.C) / s.P * 100, 2) END AS mc, CASE WHEN s.P <= 0 OR s.C <= 0 THEN 0 ELSE ROUND((s.P - s.C) / s.C * 100, 2) END AS mkp, s.cod_cst, s.cod_rt, s.ct FROM ( SELECT b.*, GREATEST(0, CASE WHEN b.vl_pmpf > 0 THEN b.vl_pmpf * (1 - b.pc_recbaseicmssst / 100) * b.pc_debicms / 100 - b.nom * (1 - b.pc_redicms / 100) * b.P ELSE b.P * ((1 + b.pc_mva / 100) * (1 - b.pc_recbaseicmssst / 100) * b.nom - b.nom * (1 - b.pc_redicms / 100)) END) AS st FROM ( SELECT p.cod_produto AS codigo, pr.vl_cmc, r.pc_icms, r.pc_redicms, r.pc_diferimento, p.pc_piscofins, pr.prc_venda, pr.prc_fabric17, pr.vl_pmpf, r.pc_mva, r.pc_recbaseicmssst, r.pc_debicms, pr.prc_fabric17 AS P, pr.vl_cmc AS C, r.pc_icms / 100 AS nom, r.pc_icms / 100 * (1 - r.pc_redicms / 100) * (1 - r.pc_diferimento / 100) AS ief, (1 - r.pc_icms / 100 * (1 - r.pc_diferimento / 100)) * p.pc_piscofins / 100 AS pisfr, prm.com, prm.ext, prm.fre, prm.txst, p.cod_cst, r.cod_rt, p.cod_clatri AS ct FROM erp_precificador_produto p JOIN erp_precificador_preco pr ON pr.cod_produto = p.cod_produto AND pr.uf = ''RS'' JOIN erp_precificador_regra r ON r.uf = ''RS'' AND r.ct = p.cod_clatri CROSS JOIN (SELECT CAST(:comissao AS DECIMAL(12,6)) AS com, CAST(:extra AS DECIMAL(12,6)) AS ext, CAST(:frete AS DECIMAL(12,6)) AS fre, CAST(:txst_extra AS DECIMAL(12,6)) AS txst) prm WHERE p.cod_produto IN (:cod_produto) ) b ) s ORDER BY s.codigo'),
('calc_precificacao_sc', 'Precificador — cálculo SC (estabe 1, cod_rt 200): custo, ICMS (efetivo quando há PIS/COFINS), PIS/COFINS, MC e markup. Parâmetros: cod_produto (lista), comissao, extra, frete (frações).', 'SELECT b.codigo, b.vl_cmc, CASE WHEN b.pc_piscofins > 0 THEN ROUND(b.pc_icms_nom - b.pc_icms_nom * b.pc_redicms / 100, 4) ELSE b.pc_icms_nom END AS pc_icms, b.pc_redicms, b.pc_piscofins, b.prc_venda, b.prc_fabric17, ROUND(b.P * b.ief, 2) AS vl_icms, CASE WHEN b.P <= 0 OR b.C <= 0 THEN 0 ELSE ROUND((b.P - b.P * b.ief - (b.P - b.P * b.ief) * b.pis - b.P * (b.com + b.ext + b.fre) - b.C) / b.P * 100, 2) END AS mc, CASE WHEN b.P <= 0 OR b.C <= 0 THEN 0 ELSE ROUND((b.P - b.C) / b.C * 100, 2) END AS mkp, b.cod_cst, b.cod_rt, b.ct FROM ( SELECT p.cod_produto AS codigo, pr.vl_cmc, r.pc_icms AS pc_icms_nom, r.pc_redicms, p.pc_piscofins, pr.prc_venda, pr.prc_fabric17, pr.prc_fabric17 AS P, pr.vl_cmc AS C, r.pc_icms / 100 * (1 - r.pc_redicms / 100) AS ief, p.pc_piscofins / 100 AS pis, prm.com, prm.ext, prm.fre, p.cod_cst, r.cod_rt, p.cod_clatri AS ct FROM erp_precificador_produto p JOIN erp_precificador_preco pr ON pr.cod_produto = p.cod_produto AND pr.uf = ''SC'' JOIN erp_precificador_regra r ON r.uf = ''SC'' AND r.ct = p.cod_clatri CROSS JOIN (SELECT CAST(:comissao AS DECIMAL(12,6)) AS com, CAST(:extra AS DECIMAL(12,6)) AS ext, CAST(:frete AS DECIMAL(12,6)) AS fre) prm WHERE p.cod_produto IN (:cod_produto) ) b ORDER BY b.codigo'),
('cliente_rs', 'Precificador — clientes de RS (Cnpj, Codigo, Razaosocial, cod_regiao, Cidade, Estado). Sem parâmetros.', 'SELECT cnpj AS Cnpj, codigo AS Codigo, razao_social AS Razaosocial, cod_regiao, cidade AS Cidade, uf AS Estado FROM erp_precificador_cliente WHERE uf = ''RS'' ORDER BY razao_social'),
('cliente_sc', 'Precificador — clientes de SC (Cnpj, Codigo, Razaosocial, cod_regiao, Cidade, Estado). Sem parâmetros.', 'SELECT cnpj AS Cnpj, codigo AS Codigo, razao_social AS Razaosocial, cod_regiao, cidade AS Cidade, uf AS Estado FROM erp_precificador_cliente WHERE uf = ''SC'' ORDER BY razao_social'),
('conta_corrente', 'Precificador — contas correntes (verbas) da região. Parâmetro: estado (SC|RS).', 'SELECT codigo, nome FROM erp_precificador_conta_corrente WHERE estado = :estado ORDER BY nome'),
('curva_prod_venda', 'Precificador — curva ABC de venda (últimos 60 dias, todos os estabelecimentos). Sem parâmetros.', 'SELECT t.Cod_Produto, t.qtde, t.PercentualAcumulado, CASE WHEN t.PercentualAcumulado <= 80 THEN ''A'' WHEN t.PercentualAcumulado <= 95 THEN ''B'' ELSE ''C'' END AS CurvaABC FROM ( SELECT v.cod_produto AS Cod_Produto, SUM(v.qtd) AS qtde, ROUND(100 * SUM(SUM(v.qtd)) OVER (ORDER BY SUM(v.qtd) DESC, v.cod_produto ROWS UNBOUNDED PRECEDING) / SUM(SUM(v.qtd)) OVER (), 2) AS PercentualAcumulado FROM ( SELECT cod_produto, qtd_venda AS qtd FROM erp_vendas WHERE data >= DATE_SUB(CURDATE(), INTERVAL 60 DAY) UNION ALL SELECT cod_produto, qtd_venda FROM erp_precificador_venda WHERE data >= DATE_SUB(CURDATE(), INTERVAL 60 DAY) ) v GROUP BY v.cod_produto HAVING SUM(v.qtd) > 0 ) t ORDER BY t.PercentualAcumulado'),
('dia_estoque_rs', 'Universo de produtos ativos — estabelecimento RS (cod_estabe=2).', 'SELECT codigo AS `Código`, fornecedor AS `Fornecedor`, fabricante AS `Fabricante`, nome AS `Nome Produto`, categoria AS `Categoria`, dias_estoque AS `Dias de Estoque (Unidades)`, qtd_estoque AS `Qtd em Estoque`, venda_media_mes AS `Qtd Venda Média Mês`, custo_medio_liquido AS `Custo Medio Liquido`, valor_estoque_custo AS `Valor Estoque Custo`, data_ultima_compra AS `Data Última Compra`, lote AS `Lote`, validade_lote AS `Validade Lote`, estoque_lote AS `Estoque Lote`, data_ultima_transferencia AS `Data Ultima Transferencia`, qtd_venda_mes_atual AS `Qtd Venda Mes Atual`, qtd_venda_mes_anterior AS `Qtd Venda Mes Anterior`, qtd_venda_2m_anterior AS `Qtd Venda 2 Meses Anterior`, qtd_projetado_mes_atual AS `Qtd Projetado Mes Atual`, preco_politica AS `Preço Politica` FROM erp_produtos WHERE cod_estabe = 2'),
('dia_estoque_sc', 'Universo de produtos ativos — estabelecimento SC (cod_estabe=1).', 'SELECT codigo AS `Código`, fornecedor AS `Fornecedor`, fabricante AS `Fabricante`, nome AS `Nome Produto`, categoria AS `Categoria`, dias_estoque AS `Dias de Estoque (Unidades)`, qtd_estoque AS `Qtd em Estoque`, venda_media_mes AS `Qtd Venda Média Mês`, custo_medio_liquido AS `Custo Medio Liquido`, valor_estoque_custo AS `Valor Estoque Custo`, data_ultima_compra AS `Data Última Compra`, lote AS `Lote`, validade_lote AS `Validade Lote`, estoque_lote AS `Estoque Lote`, data_ultima_transferencia AS `Data Ultima Transferencia`, qtd_venda_mes_atual AS `Qtd Venda Mes Atual`, qtd_venda_mes_anterior AS `Qtd Venda Mes Anterior`, qtd_venda_2m_anterior AS `Qtd Venda 2 Meses Anterior`, qtd_projetado_mes_atual AS `Qtd Projetado Mes Atual`, preco_politica AS `Preço Politica` FROM erp_produtos WHERE cod_estabe = 1'),
('estoque_disponivel_quarentena', 'Relatórios (1048) — estoque por empresa (SC/RS) × produto: qt_total/qt_disponivel/qt_quarentena e valores a custo médio (_cm) e a preço de venda (_vv). Sem parâmetros.', 'SELECT t.empresa, t.codigo, t.descricao, t.fantasia, t.Cod_EAN,
  t.qt_disponivel + t.qt_quarentena AS qt_total, t.qt_disponivel, t.qt_quarentena,
  t.vl_disp_cm + t.vl_quar_cm AS vl_total_cm, t.vl_disp_cm, t.vl_quar_cm,
  t.vl_disp_vv + t.vl_quar_vv AS vl_total_vv, t.vl_disp_vv, t.vl_quar_vv
FROM (
  SELECT IF(l.cod_estabe = 1, ''SC'', ''RS'') AS empresa, p.codigo, p.descricao, f.fantasia, p.cod_barra AS Cod_EAN,
    SUM(IF(z.quarentena = 0, l.qtd_saldo, 0)) AS qt_disponivel,
    SUM(IF(z.quarentena = 1, l.qtd_saldo, 0)) AS qt_quarentena,
    ROUND(SUM(IF(z.quarentena = 0, l.qtd_saldo, 0)) * p.custo_medio, 2) AS vl_disp_cm,
    ROUND(SUM(IF(z.quarentena = 1, l.qtd_saldo, 0)) * p.custo_medio, 2) AS vl_quar_cm,
    ROUND(SUM(IF(z.quarentena = 0, l.qtd_saldo, 0)) * p.preco_venda, 2) AS vl_disp_vv,
    ROUND(SUM(IF(z.quarentena = 1, l.qtd_saldo, 0)) * p.preco_venda, 2) AS vl_quar_vv
  FROM erp_relatorios_lotes l
  JOIN erp_relatorios_zonas z ON z.cod_estabe = l.cod_estabe AND z.cod_zon = l.cod_zon
  JOIN erp_relatorios_produtos p ON p.codigo = l.cod_produto
  JOIN erp_relatorios_fabricantes f ON f.codigo = p.cod_fabricante
  WHERE l.cod_estabe IN (1, 2)
  GROUP BY l.cod_estabe, p.codigo, p.descricao, f.fantasia, p.cod_barra, p.custo_medio, p.preco_venda
) t
WHERE t.qt_disponivel + t.qt_quarentena > 0
ORDER BY t.empresa, t.codigo'),
('fabricante', 'Relatórios (1034) — cadastro de fabricantes: codigo, Fantasia. Sem parâmetros.', 'SELECT f.codigo, f.fantasia AS Fantasia, f.razao_social AS Razao_Social
FROM erp_relatorios_fabricantes f
ORDER BY f.fantasia'),
('fornecedores_classificacao', 'Classificação de Fornecedores: produtos ativos com fabricante, fornecedor, categoria do ERP, NCM, classe tributária e venda de 90 dias (R$, SC + RS). Sem parâmetro.', 'SELECT p.codigo AS Cod_Produto, p.descricao AS Descricao, p.cod_fabricante AS Cod_Fabricante, f.fabricante AS Fabricante, f.fornecedor AS Fornecedor, p.categoria_erp AS Categoria_ERP, p.ncm AS NCM, p.cla_tri AS ClaTri, ROUND(COALESCE(SUM((s.venda_m1 + s.venda_m2 + s.venda_m3) * p.preco_fabrica), 0), 2) AS Venda_90d FROM erp_compras_produtos p JOIN erp_compras_fabricantes f ON f.cod_fabricante = p.cod_fabricante LEFT JOIN erp_compras_estoque s ON s.cod_produto = p.codigo WHERE p.ativo = 1 GROUP BY p.codigo, p.descricao, p.cod_fabricante, f.fabricante, f.fornecedor, p.categoria_erp, p.ncm, p.cla_tri ORDER BY p.codigo'),
('grupo_clientes_cnpj', 'Clientes de associativismo por CNPJ (1 grupo por cliente).', 'SELECT cnpj AS Cgc_Cpf, cod_grupo AS Cod_GrpCli, des_grupo AS Des_GrpCli FROM erp_grupo_clientes'),
('Layouts_integracao', 'Layouts de integração com última exportação e próximo acionamento (codigoQuery 1051, sem parâmetro). Horários calculados a cada leitura no relógio de São Paulo (UTC-3) a partir de erp_layouts_integracao (ver modulos/layouts.sql).', 'SELECT x.des_grupo AS Des_Grupo, x.qtd_min_interv_mov AS Qtd_MinIntervMov, x.ult AS Dat_UltExpCad, CASE WHEN x.modo IN (''reenvio'', ''zerado'', ''sem_agendamento'') THEN x.ult ELSE x.ult + INTERVAL x.qtd_min_interv_mov MINUTE END AS Dat_ProxAcionamento, x.des_dir_cad AS Des_DirCad, x.tip_priori AS Tip_Priori, x.des_ext_pad_ped AS Des_ExtPadPed FROM (SELECT l.des_grupo, l.des_dir_cad, l.des_ext_pad_ped, l.tip_priori, l.qtd_min_interv_mov, l.modo, CASE l.modo WHEN ''ciclo'' THEN CAST(''2026-01-01'' AS DATETIME) + INTERVAL 0 + (r.m - MOD(r.m - l.ancora_min, l.qtd_min_interv_mov)) MINUTE WHEN ''atrasado'' THEN r.a - INTERVAL 0 + (l.qtd_min_interv_mov + l.atraso_min) MINUTE WHEN ''reenvio'' THEN r.a - INTERVAL 0 + (60 + l.atraso_min) MINUTE WHEN ''sem_agendamento'' THEN r.a - INTERVAL 317 MINUTE WHEN ''zerado'' THEN CAST(''1900-01-01'' AS DATETIME) ELSE CAST(DATE(r.a) - INTERVAL 40 DAY AS DATETIME) + INTERVAL l.ancora_min MINUTE END AS ult FROM erp_layouts_integracao l CROSS JOIN (SELECT t.m, CAST(''2026-01-01'' AS DATETIME) + INTERVAL t.m MINUTE AS a FROM (SELECT TIMESTAMPDIFF(MINUTE, CAST(''2026-01-01'' AS DATETIME), UTC_TIMESTAMP() - INTERVAL 3 HOUR) AS m) t) r) x ORDER BY x.des_grupo, x.des_dir_cad'),
('mapa_compras_entradas', 'Mapa de Compras (1042): notas de compra de UM produto nos últimos 12 meses, da mais recente para a mais antiga. Parâmetros: cod_estabe, cod_produto.', 'SELECT e.dat_entrada AS Dat_Entrada, e.dat_emissao AS Dat_Emissao, e.nota, e.lote, e.quantidade, e.preco_unitario, e.desconto_perc, e.preco_fabrica FROM erp_compras_entradas e WHERE e.cod_estabe = :cod_estabe AND e.cod_produto = :cod_produto AND e.dat_entrada >= DATE_SUB(CURDATE(), INTERVAL 12 MONTH) ORDER BY e.dat_entrada DESC, e.id DESC'),
('mapa_compras_produtos', 'Mapa de Compras (1041): catálogo comprável do estabelecimento (sem bloqueio de compra, com EAN) com venda mês a mês, estoque, pedido, trânsito e o lote mais curto. Parâmetro: cod_estabe (1 = SC, 2 = RS).', 'SELECT p.codigo, p.ean, p.ref_fabricante, p.descricao, f.cod_fornecedor, f.fornecedor, f.fabricante, p.qtd_caixa, p.preco_fabrica, p.pmc, s.preco_ult_entrada, s.data_ult_entrada, s.estoque, s.qtd_pedido_compra, s.qtd_em_transito, s.venda_m6, s.venda_m5, s.venda_m4, s.venda_m3, s.venda_m2, s.venda_m1, s.venda_mes_atual, s.lote, s.validade_lote, s.estoque_lote FROM erp_compras_estoque s JOIN erp_compras_produtos p ON p.codigo = s.cod_produto JOIN erp_compras_fabricantes f ON f.cod_fabricante = p.cod_fabricante WHERE s.cod_estabe = :cod_estabe AND p.ativo = 1 AND p.bloqueado_compra = 0 AND p.ean <> '''' ORDER BY p.codigo'),
('pedidos_cortados', 'Comercial - pedidos de UM cliente com alguma rejeição (parcial/total), com todos os itens (codigoQuery 1043). Parâmetros: cnpj (14 dígitos), data_ini, data_fim (dd/mm/aaaa).', 'SELECT
  DATE_FORMAT(c.dia, ''%Y-%m-%d'') AS DATA_PEDIDO,
  CASE p.cod_estabe WHEN 1 THEN ''SC'' WHEN 2 THEN ''RS'' ELSE ''OUTRO'' END AS ESTADO,
  pe.cnpj AS CNPJ_CLIENTE,
  cl.razao_social AS RAZAO_SOCIAL,
  cl.grupo_cliente AS GRUPO_CLIENTE,
  pe.origem AS ORIGEM,
  pe.layout AS LAYOUT,
  pe.codigo_pedido_cliente AS CODIGO_PEDIDO_CLIENTE,
  pe.numero_desdobramento AS NUMERO_DESDOBRAMENTO,
  pe.numero_pedido_venda AS NUMERO_PEDIDO_VENDA,
  pe.motivo_rejeicao_pedido AS MOTIVO_REJEICAO_PEDIDO,
  i.cod_produto AS COD_PRODUTO,
  CONCAT(''789'', LPAD(p.codigo, 10, ''0'')) AS EAN,
  p.nome AS DESCRICAO,
  p.fabricante AS FABRICANTE,
  i.id_polcom AS ID_POLCOM,
  COALESCE(pol.cod_polcom, '''') AS POLITICA,
  i.qtd_solicitada AS QTD_SOLICITADA,
  i.qtd_atendida AS QTD_ATENDIDA,
  i.qtd_solicitada - i.qtd_atendida AS QTD_CORTADA,
  i.status_atendimento AS STATUS_ATENDIMENTO,
  i.motivo_rejeicao_item AS MOTIVO_REJEICAO_ITEM,
  ROUND(i.preco_bruto * (1 - i.desconto_perc / 100), 2) AS PRECO_UNITARIO,
  i.desconto_perc AS DESCONTO_PERC,
  ROUND(i.qtd_solicitada * ROUND(i.preco_bruto * (1 - i.desconto_perc / 100), 2), 2) AS VALOR_SOLICITADO,
  ROUND(i.qtd_atendida * ROUND(i.preco_bruto * (1 - i.desconto_perc / 100), 2), 2) AS VALOR_ATENDIDO,
  CASE WHEN i.qtd_faturada > 0 THEN pe.numero_nota END AS NUMERO_NOTA,
  i.qtd_faturada AS QTD_FATURADA
FROM erp_pescador_cortados_pedidos pe
JOIN erp_pescador_cortados_calendario c ON c.du = pe.du
JOIN erp_pescador_cortados_clientes cl ON cl.cnpj = pe.cnpj
JOIN erp_pescador_cortados_pedido_itens i ON i.pedido_id = pe.id
JOIN erp_produtos p ON p.codigo = i.cod_produto
LEFT JOIN erp_pescador_cortados_politicas pol ON pol.id_polcom = i.id_polcom
WHERE c.dia BETWEEN STR_TO_DATE(:data_ini, ''%d/%m/%Y'') AND STR_TO_DATE(:data_fim, ''%d/%m/%Y'')
  AND EXISTS (
    SELECT 1 FROM erp_pescador_cortados_pedidos pe2
    JOIN erp_pescador_cortados_pedido_itens i2 ON i2.pedido_id = pe2.id
    WHERE pe2.origem = pe.origem AND pe2.cnpj = pe.cnpj AND pe2.codigo_pedido_cliente = pe.codigo_pedido_cliente
      AND i2.status_atendimento <> ''APROVADO''
  )
  AND pe.cnpj = :cnpj
ORDER BY c.dia, pe.cnpj, pe.codigo_pedido_cliente, pe.numero_desdobramento, i.seq'),
('pedidos_cortados_periodo', 'Itens CORTADOS de todos os clientes no período (mesmas colunas da pedidos_cortados, sem filtro de CNPJ e só itens com corte). Parâmetros: data_ini, data_fim (dd/mm/aaaa). Fonte do detalhamento por motivo em Pedidos por Layout. No demo, o layout ALFA sai como REDE ALFA para casar com o resumo (qtd_pedido_cortado_layout).', 'SELECT
  DATE_FORMAT(c.dia, ''%Y-%m-%d'') AS DATA_PEDIDO,
  CASE p.cod_estabe WHEN 1 THEN ''SC'' WHEN 2 THEN ''RS'' ELSE ''OUTRO'' END AS ESTADO,
  pe.cnpj AS CNPJ_CLIENTE,
  cl.razao_social AS RAZAO_SOCIAL,
  cl.grupo_cliente AS GRUPO_CLIENTE,
  pe.origem AS ORIGEM,
  CASE pe.layout WHEN ''ALFA'' THEN ''REDE ALFA'' ELSE pe.layout END AS `LAYOUT`,
  pe.codigo_pedido_cliente AS CODIGO_PEDIDO_CLIENTE,
  pe.numero_desdobramento AS NUMERO_DESDOBRAMENTO,
  pe.numero_pedido_venda AS NUMERO_PEDIDO_VENDA,
  pe.motivo_rejeicao_pedido AS MOTIVO_REJEICAO_PEDIDO,
  i.cod_produto AS COD_PRODUTO,
  CONCAT(''789'', LPAD(p.codigo, 10, ''0'')) AS EAN,
  p.nome AS DESCRICAO,
  p.fabricante AS FABRICANTE,
  i.id_polcom AS ID_POLCOM,
  COALESCE(pol.cod_polcom, '''') AS POLITICA,
  i.qtd_solicitada AS QTD_SOLICITADA,
  i.qtd_atendida AS QTD_ATENDIDA,
  i.qtd_solicitada - i.qtd_atendida AS QTD_CORTADA,
  i.status_atendimento AS STATUS_ATENDIMENTO,
  i.motivo_rejeicao_item AS MOTIVO_REJEICAO_ITEM,
  ROUND(i.preco_bruto * (1 - i.desconto_perc / 100), 2) AS PRECO_UNITARIO,
  i.desconto_perc AS DESCONTO_PERC,
  ROUND(i.qtd_solicitada * ROUND(i.preco_bruto * (1 - i.desconto_perc / 100), 2), 2) AS VALOR_SOLICITADO,
  ROUND(i.qtd_atendida * ROUND(i.preco_bruto * (1 - i.desconto_perc / 100), 2), 2) AS VALOR_ATENDIDO,
  CASE WHEN i.qtd_faturada > 0 THEN pe.numero_nota END AS NUMERO_NOTA,
  i.qtd_faturada AS QTD_FATURADA
FROM erp_pescador_cortados_pedidos pe
JOIN erp_pescador_cortados_calendario c ON c.du = pe.du
JOIN erp_pescador_cortados_clientes cl ON cl.cnpj = pe.cnpj
JOIN erp_pescador_cortados_pedido_itens i ON i.pedido_id = pe.id
JOIN erp_produtos p ON p.codigo = i.cod_produto
LEFT JOIN erp_pescador_cortados_politicas pol ON pol.id_polcom = i.id_polcom
WHERE c.dia BETWEEN STR_TO_DATE(:data_ini, ''%d/%m/%Y'') AND STR_TO_DATE(:data_fim, ''%d/%m/%Y'')
  AND EXISTS (
    SELECT 1 FROM erp_pescador_cortados_pedidos pe2
    JOIN erp_pescador_cortados_pedido_itens i2 ON i2.pedido_id = pe2.id
    WHERE pe2.origem = pe.origem AND pe2.cnpj = pe.cnpj AND pe2.codigo_pedido_cliente = pe.codigo_pedido_cliente
      AND i2.status_atendimento <> ''APROVADO''
  )
  AND i.status_atendimento <> ''APROVADO''
ORDER BY c.dia, pe.cnpj, pe.codigo_pedido_cliente, pe.numero_desdobramento, i.seq'),
('pedidos_cortados_politica', 'Comercial - pedidos com corte de todos os clientes nas políticas pedidas (monitoramento). Parâmetros: idPolCom (lista), data_ini, data_fim (dd/mm/aaaa). Traz ID_POLCOM_PEDIDO.', 'SELECT
  DATE_FORMAT(c.dia, ''%Y-%m-%d'') AS DATA_PEDIDO,
  CASE p.cod_estabe WHEN 1 THEN ''SC'' WHEN 2 THEN ''RS'' ELSE ''OUTRO'' END AS ESTADO,
  pe.cnpj AS CNPJ_CLIENTE,
  cl.razao_social AS RAZAO_SOCIAL,
  cl.grupo_cliente AS GRUPO_CLIENTE,
  pe.origem AS ORIGEM,
  pe.layout AS LAYOUT,
  pe.codigo_pedido_cliente AS CODIGO_PEDIDO_CLIENTE,
  pe.numero_desdobramento AS NUMERO_DESDOBRAMENTO,
  pe.numero_pedido_venda AS NUMERO_PEDIDO_VENDA,
  pe.motivo_rejeicao_pedido AS MOTIVO_REJEICAO_PEDIDO,
  i.cod_produto AS COD_PRODUTO,
  CONCAT(''789'', LPAD(p.codigo, 10, ''0'')) AS EAN,
  p.nome AS DESCRICAO,
  p.fabricante AS FABRICANTE,
  i.id_polcom AS ID_POLCOM,
  pe.id_polcom AS ID_POLCOM_PEDIDO,
  COALESCE(pol.cod_polcom, '''') AS POLITICA,
  i.qtd_solicitada AS QTD_SOLICITADA,
  i.qtd_atendida AS QTD_ATENDIDA,
  i.qtd_solicitada - i.qtd_atendida AS QTD_CORTADA,
  i.status_atendimento AS STATUS_ATENDIMENTO,
  i.motivo_rejeicao_item AS MOTIVO_REJEICAO_ITEM,
  ROUND(i.preco_bruto * (1 - i.desconto_perc / 100), 2) AS PRECO_UNITARIO,
  i.desconto_perc AS DESCONTO_PERC,
  ROUND(i.qtd_solicitada * ROUND(i.preco_bruto * (1 - i.desconto_perc / 100), 2), 2) AS VALOR_SOLICITADO,
  ROUND(i.qtd_atendida * ROUND(i.preco_bruto * (1 - i.desconto_perc / 100), 2), 2) AS VALOR_ATENDIDO,
  CASE WHEN i.qtd_faturada > 0 THEN pe.numero_nota END AS NUMERO_NOTA,
  i.qtd_faturada AS QTD_FATURADA
FROM erp_pescador_cortados_pedidos pe
JOIN erp_pescador_cortados_calendario c ON c.du = pe.du
JOIN erp_pescador_cortados_clientes cl ON cl.cnpj = pe.cnpj
JOIN erp_pescador_cortados_pedido_itens i ON i.pedido_id = pe.id
JOIN erp_produtos p ON p.codigo = i.cod_produto
LEFT JOIN erp_pescador_cortados_politicas pol ON pol.id_polcom = i.id_polcom
WHERE c.dia BETWEEN STR_TO_DATE(:data_ini, ''%d/%m/%Y'') AND STR_TO_DATE(:data_fim, ''%d/%m/%Y'')
  AND EXISTS (
    SELECT 1 FROM erp_pescador_cortados_pedidos pe2
    JOIN erp_pescador_cortados_pedido_itens i2 ON i2.pedido_id = pe2.id
    WHERE pe2.origem = pe.origem AND pe2.cnpj = pe.cnpj AND pe2.codigo_pedido_cliente = pe.codigo_pedido_cliente
      AND i2.status_atendimento <> ''APROVADO''
  )
  AND EXISTS (
    SELECT 1 FROM erp_pescador_cortados_pedidos pe3
    JOIN erp_pescador_cortados_pedido_itens i3 ON i3.pedido_id = pe3.id
    WHERE pe3.origem = pe.origem AND pe3.cnpj = pe.cnpj AND pe3.codigo_pedido_cliente = pe.codigo_pedido_cliente
      AND (i3.id_polcom IN (:idPolCom) OR pe3.id_polcom IN (:idPolCom))
  )
ORDER BY c.dia, pe.cnpj, pe.codigo_pedido_cliente, pe.numero_desdobramento, i.seq'),
('pescador_historico', 'Pescador - itens das notas de venda faturadas da ALFA (estab. 1) com a política gravada na venda (codigoQuery 1047). Parâmetros: data_ini, data_fim (dd/mm/aaaa), idPolCom.', 'SELECT
  n.estabelecimento AS ESTABELECIMENTO,
  n.numero_nota AS NUMERO_NOTA,
  n.serie_nota AS SERIE_NOTA,
  n.seq_item AS SEQ_ITEM,
  DATE_FORMAT(c.dia, ''%Y-%m-%d'') AS DATA_EMISSAO,
  n.pedido_venda AS PEDIDO_VENDA,
  n.cnpj AS CNPJ_CLIENTE,
  n.codigo_pedido_cliente AS CODIGO_PEDIDO_CLIENTE,
  n.cod_produto AS COD_INTERNO,
  CONCAT(''789'', LPAD(p.codigo, 10, ''0'')) AS EAN,
  p.nome AS DESCRICAO,
  p.fabricante AS FABRICANTE,
  pol.cod_polcom AS POLITICA,
  n.id_polcom AS ID_POLCOM,
  n.embalagem AS EMBALAGEM,
  p.lote AS COD_LOTE,
  DATE_FORMAT(p.validade_lote, ''%Y-%m-%d'') AS LOTE_VENCIMENTO,
  n.qtd_faturada AS QTD_FATURADA,
  n.preco_bruto AS PRECO_BRUTO,
  n.desconto_perc AS DESCONTO_PERC,
  n.preco_liquido AS PRECO_LIQUIDO,
  n.valor_st_unitario AS VALOR_ST_UNITARIO,
  n.preco_liquido + n.valor_st_unitario AS PRECO_FINAL,
  ROUND((n.preco_liquido + n.valor_st_unitario) * n.qtd_faturada, 2) AS VALOR_TOTAL_ITEM,
  CASE WHEN n.prc_polcom IS NULL THEN NULL ELSE ROUND(n.prc_polcom * (1 - n.dsc_polcom / 100), 2) END AS PRECO_POLITICA_VENDA,
  n.dsc_polcom AS DESCONTO_POLITICA_PERC,
  ROUND(pp.preco_bruto * (1 - pp.desconto_perc / 100), 2) AS PRECO_POLITICA_HOJE
FROM erp_pescador_cortados_nota_itens n
JOIN erp_pescador_cortados_calendario c ON c.du = n.du
JOIN erp_pescador_cortados_clientes cl ON cl.cnpj = n.cnpj AND cl.rede = ''ALFA''
JOIN erp_produtos p ON p.codigo = n.cod_produto
LEFT JOIN erp_pescador_cortados_politicas pol ON pol.id_polcom = n.id_polcom
LEFT JOIN erp_pescador_cortados_politica_precos pp ON pp.id_polcom = n.id_polcom AND pp.cod_produto = n.cod_produto
WHERE n.estabelecimento = 1
  AND c.dia BETWEEN STR_TO_DATE(:data_ini, ''%d/%m/%Y'') AND STR_TO_DATE(:data_fim, ''%d/%m/%Y'')
  AND n.id_polcom IN (:idPolCom)
ORDER BY c.dia, n.numero_nota, n.seq_item'),
('pescador_pedidos', 'Pescador - pedidos eletrônicos da ALFA (layout 22, estab. 1) × itens, pela data de leitura (codigoQuery 1038). Parâmetros: data_ini, data_fim (dd/mm/aaaa), idPolCom.', 'SELECT
  DATE_FORMAT(c.dia, ''%Y-%m-%d'') AS DATA_PEDIDO,
  pe.cnpj AS CNPJ_CLIENTE,
  pe.codigo_pedido_cliente AS CODIGO_PEDIDO_CLIENTE,
  pe.numero_desdobramento AS NUMERO_DESDOBRAMENTO,
  pe.numero_pedido_venda AS NUMERO_PEDIDO_VENDA,
  tot.valor AS VALOR_TOTAL_PEDIDO,
  pe.motivo_rejeicao_pedido AS MOTIVO_REJEICAO_PEDIDO,
  i.cod_produto AS COD_INTERNO,
  CONCAT(''789'', LPAD(p.codigo, 10, ''0'')) AS EAN,
  p.nome AS DESCRICAO,
  p.fabricante AS FABRICANTE,
  pol.cod_polcom AS POLITICA,
  i.id_polcom AS ID_POLCOM,
  i.qtd_solicitada AS QTD_SOLICITADA,
  i.qtd_atendida AS QTD_ATENDIDA,
  i.status_atendimento AS STATUS_ATENDIMENTO,
  i.motivo_rejeicao_item AS MOTIVO_REJEICAO_ITEM,
  ROUND(i.preco_bruto * (1 - i.desconto_perc / 100), 2) AS PRECO_UNITARIO_PEDIDO,
  i.desconto_perc AS DESCONTO_PEDIDO_PERC,
  ROUND(i.qtd_solicitada * ROUND(i.preco_bruto * (1 - i.desconto_perc / 100), 2), 2) AS VALOR_TOTAL_ITEM_PEDIDO,
  ROUND(i.qtd_atendida * ROUND(i.preco_bruto * (1 - i.desconto_perc / 100), 2), 2) AS VALOR_ATENDIDO_ITEM,
  CASE WHEN i.qtd_faturada > 0 THEN pe.numero_nota END AS NUMERO_NOTA,
  i.qtd_faturada AS QTD_FATURADA
FROM erp_pescador_cortados_pedidos pe
JOIN erp_pescador_cortados_calendario c ON c.du = pe.du
JOIN erp_pescador_cortados_pedido_itens i ON i.pedido_id = pe.id
JOIN erp_produtos p ON p.codigo = i.cod_produto
LEFT JOIN erp_pescador_cortados_politicas pol ON pol.id_polcom = i.id_polcom
JOIN (
  SELECT pedido_id, ROUND(SUM(qtd_solicitada * ROUND(preco_bruto * (1 - desconto_perc / 100), 2)), 2) AS valor
  FROM erp_pescador_cortados_pedido_itens GROUP BY pedido_id
) tot ON tot.pedido_id = pe.id
WHERE pe.layout_cod = 22
  AND pe.origem = ''ELETRONICO''
  AND p.cod_estabe = 1
  AND c.dia BETWEEN STR_TO_DATE(:data_ini, ''%d/%m/%Y'') AND STR_TO_DATE(:data_fim, ''%d/%m/%Y'')
  AND (i.id_polcom IN (:idPolCom) OR (i.id_polcom = 0 AND pe.id_polcom IN (:idPolCom)))
ORDER BY c.dia, pe.codigo_pedido_cliente, pe.numero_desdobramento, i.seq'),
('pescador_triagem', 'Pescador - Triagem/MC da rede ALFA (estab. SC) por política (codigoQuery 15). Parâmetros: idPolCom, var* (frações) e varComissao (vazio = comissão de cada produto); janela D01..D15 = últimos 15 dias úteis (D01 = hoje).', 'SELECT
  CONCAT(''789'', LPAD(p.codigo, 10, ''0'')) AS `Cod_EAN`,
  pol.cod_polcom AS `cod_polcom`,
  pol.id_polcom AS `id_polcom`,
  ''SC'' AS `Estado_CliPag`,
  p.codigo AS `codigo`,
  p.nome AS `descricao`,
  p.fabricante AS `fantasia`,
  p.fornecedor AS `fornecedor`,
  p.qtd_estoque AS `Estoque_Disponivel`,
  CASE WHEN p.venda_media_mes >= 40 THEN ''A'' WHEN p.venda_media_mes >= 20 THEN ''B'' ELSE ''C'' END AS `Curva_ABC`,
  x.liquido AS `Preco Liquido`,
  ROUND(x.liquido * (1 + x.st / 100), 2) AS `Preco Final`,
  ROUND((x.liquido - p.custo_medio_liquido) / x.liquido * 100, 2) AS `Margem`,
  ROUND((x.liquido / p.custo_medio_liquido - 1) * 100, 2) AS `Markup`,
  NULL AS `ValorUltimaCompraComIPI`,
  ROUND(x.liquido * (1 - (x.icms + 1.65 + 7.60 + x.comissao + x.frete + x.invest + x.assoc + x.perdas + x.contratos) / 100) - p.custo_medio_liquido, 4) AS `MC`,
  ROUND((x.liquido * (1 - (x.icms + 1.65 + 7.60 + x.comissao + x.frete + x.invest + x.assoc + x.perdas + x.contratos) / 100) - p.custo_medio_liquido) / x.liquido, 6) AS `Perc_MC`,
  ROUND(p.venda_media_mes / NULLIF(p.qtd_estoque, 0), 4) AS `Giro_Estoque`,
  ROUND(p.custo_medio_liquido, 4) AS `Vlr_CustoMedio`,
  x.icms AS `Perc_ICMS_Aplicado`,
  1.65 AS `Perc_PIS_Aplicado`,
  7.60 AS `Perc_COFINS_Aplicado`,
  x.comissao AS `Perc_Comissao_Aplicada`,
  x.frete AS `Perc_Frete_Aplicado`,
  x.invest AS `Perc_Investimento_Empresa_Aplicado`,
  x.assoc AS `Perc_Associativismo_Aplicado`,
  x.perdas AS `Perc_Perdas_Vencidos_Aplicado`,
  x.contratos AS `Perc_Contratos_Aplicado`,
  0.00 AS `Perc_Repasse_Aplicado`,
  p.qtd_venda_mes_atual AS `Qtd_Vendida_Mes_Atual`,
  p.qtd_venda_mes_anterior AS `Qtd_Vendida_Mes_Anterior`,
  CASE WHEN COALESCE(v.rec, 0) = 0 AND COALESCE(v.ant, 0) = 0 THEN ''SEM VENDA''
       WHEN v.rec > v.ant THEN ''SUBIU VENDA''
       WHEN v.rec < v.ant THEN ''CAIU VENDA''
       ELSE ''ESTAVEL'' END AS `Caiu/ Subiu venda`,
  DATE_FORMAT(c.d00, ''%Y-%m-%d'') AS `Data_DU_01`,
  DATE_FORMAT(c.d01, ''%Y-%m-%d'') AS `Data_DU_02`,
  DATE_FORMAT(c.d02, ''%Y-%m-%d'') AS `Data_DU_03`,
  DATE_FORMAT(c.d03, ''%Y-%m-%d'') AS `Data_DU_04`,
  DATE_FORMAT(c.d04, ''%Y-%m-%d'') AS `Data_DU_05`,
  DATE_FORMAT(c.d05, ''%Y-%m-%d'') AS `Data_DU_06`,
  DATE_FORMAT(c.d06, ''%Y-%m-%d'') AS `Data_DU_07`,
  DATE_FORMAT(c.d07, ''%Y-%m-%d'') AS `Data_DU_08`,
  DATE_FORMAT(c.d08, ''%Y-%m-%d'') AS `Data_DU_09`,
  DATE_FORMAT(c.d09, ''%Y-%m-%d'') AS `Data_DU_10`,
  DATE_FORMAT(c.d10, ''%Y-%m-%d'') AS `Data_DU_11`,
  DATE_FORMAT(c.d11, ''%Y-%m-%d'') AS `Data_DU_12`,
  DATE_FORMAT(c.d12, ''%Y-%m-%d'') AS `Data_DU_13`,
  DATE_FORMAT(c.d13, ''%Y-%m-%d'') AS `Data_DU_14`,
  DATE_FORMAT(c.d14, ''%Y-%m-%d'') AS `Data_DU_15`,
  COALESCE(v.v00, 0) AS `Venda_DU_01`,
  COALESCE(v.v01, 0) AS `Venda_DU_02`,
  COALESCE(v.v02, 0) AS `Venda_DU_03`,
  COALESCE(v.v03, 0) AS `Venda_DU_04`,
  COALESCE(v.v04, 0) AS `Venda_DU_05`,
  COALESCE(v.v05, 0) AS `Venda_DU_06`,
  COALESCE(v.v06, 0) AS `Venda_DU_07`,
  COALESCE(v.v07, 0) AS `Venda_DU_08`,
  COALESCE(v.v08, 0) AS `Venda_DU_09`,
  COALESCE(v.v09, 0) AS `Venda_DU_10`,
  COALESCE(v.v10, 0) AS `Venda_DU_11`,
  COALESCE(v.v11, 0) AS `Venda_DU_12`,
  COALESCE(v.v12, 0) AS `Venda_DU_13`,
  COALESCE(v.v13, 0) AS `Venda_DU_14`,
  COALESCE(v.v14, 0) AS `Venda_DU_15`,
  p.lote AS `Cod_Lote_Venc_Proximo`,
  p.estoque_lote AS `Qtd_Lote_Venc_Proximo`,
  DATE_FORMAT(p.validade_lote, ''%Y-%m-%d'') AS `Data_Venc_Proximo`,
  CASE WHEN p.validade_lote IS NULL THEN NULL
       WHEN DATEDIFF(p.validade_lote, CURDATE()) < 90 THEN ''CRITICO''
       WHEN DATEDIFF(p.validade_lote, CURDATE()) < 180 THEN ''ATENCAO''
       ELSE ''OK'' END AS `Status_Validade_Lote_Proximo`,
  CASE WHEN p.categoria = ''Outros'' THEN ''CX C/12'' ELSE ''CX C/1'' END AS `Embalagem`
FROM erp_produtos p
JOIN erp_pescador_cortados_politica_precos pp ON pp.cod_produto = p.codigo AND pp.id_polcom IN (:idPolCom)
JOIN erp_pescador_cortados_politicas pol ON pol.id_polcom = pp.id_polcom
JOIN (
  SELECT pp2.id_polcom, pp2.cod_produto,
         ROUND(pp2.preco_bruto * (1 - pp2.desconto_perc / 100), 2) AS liquido,
         CASE WHEN p2.categoria = ''Outros'' THEN 17.00 ELSE 12.00 END AS icms,
         CASE WHEN p2.categoria = ''Outros'' THEN 8 ELSE 0 END AS st,
         ROUND(COALESCE(CAST(NULLIF(:varComissao, '''') AS DECIMAL(10,6)) * 100, 2 + 2 * MOD(p2.codigo, 3)), 4) AS comissao,
         ROUND(CAST(:varFrete AS DECIMAL(10,6)) * 100, 4) AS frete,
         ROUND(CAST(:varInvestEmp AS DECIMAL(10,6)) * 100, 4) AS invest,
         ROUND(CAST(:varAssociativismo AS DECIMAL(10,6)) * 100, 4) AS assoc,
         ROUND(CAST(:varPerdasVencidos AS DECIMAL(10,6)) * 100, 4) AS perdas,
         ROUND(CAST(:varContratos AS DECIMAL(10,6)) * 100, 4) AS contratos
  FROM erp_pescador_cortados_politica_precos pp2
  JOIN erp_produtos p2 ON p2.codigo = pp2.cod_produto
) x ON x.id_polcom = pp.id_polcom AND x.cod_produto = p.codigo
CROSS JOIN (
  SELECT MAX(CASE WHEN du = 0 THEN dia END) AS d00, MAX(CASE WHEN du = 1 THEN dia END) AS d01, MAX(CASE WHEN du = 2 THEN dia END) AS d02, MAX(CASE WHEN du = 3 THEN dia END) AS d03, MAX(CASE WHEN du = 4 THEN dia END) AS d04, MAX(CASE WHEN du = 5 THEN dia END) AS d05, MAX(CASE WHEN du = 6 THEN dia END) AS d06, MAX(CASE WHEN du = 7 THEN dia END) AS d07, MAX(CASE WHEN du = 8 THEN dia END) AS d08, MAX(CASE WHEN du = 9 THEN dia END) AS d09, MAX(CASE WHEN du = 10 THEN dia END) AS d10, MAX(CASE WHEN du = 11 THEN dia END) AS d11, MAX(CASE WHEN du = 12 THEN dia END) AS d12, MAX(CASE WHEN du = 13 THEN dia END) AS d13, MAX(CASE WHEN du = 14 THEN dia END) AS d14
  FROM erp_pescador_cortados_calendario
) c
LEFT JOIN (
  SELECT n.cod_produto, n.id_polcom,
         SUM(CASE WHEN n.du = 0 THEN n.qtd_faturada ELSE 0 END) AS v00,
         SUM(CASE WHEN n.du = 1 THEN n.qtd_faturada ELSE 0 END) AS v01,
         SUM(CASE WHEN n.du = 2 THEN n.qtd_faturada ELSE 0 END) AS v02,
         SUM(CASE WHEN n.du = 3 THEN n.qtd_faturada ELSE 0 END) AS v03,
         SUM(CASE WHEN n.du = 4 THEN n.qtd_faturada ELSE 0 END) AS v04,
         SUM(CASE WHEN n.du = 5 THEN n.qtd_faturada ELSE 0 END) AS v05,
         SUM(CASE WHEN n.du = 6 THEN n.qtd_faturada ELSE 0 END) AS v06,
         SUM(CASE WHEN n.du = 7 THEN n.qtd_faturada ELSE 0 END) AS v07,
         SUM(CASE WHEN n.du = 8 THEN n.qtd_faturada ELSE 0 END) AS v08,
         SUM(CASE WHEN n.du = 9 THEN n.qtd_faturada ELSE 0 END) AS v09,
         SUM(CASE WHEN n.du = 10 THEN n.qtd_faturada ELSE 0 END) AS v10,
         SUM(CASE WHEN n.du = 11 THEN n.qtd_faturada ELSE 0 END) AS v11,
         SUM(CASE WHEN n.du = 12 THEN n.qtd_faturada ELSE 0 END) AS v12,
         SUM(CASE WHEN n.du = 13 THEN n.qtd_faturada ELSE 0 END) AS v13,
         SUM(CASE WHEN n.du = 14 THEN n.qtd_faturada ELSE 0 END) AS v14,
         SUM(CASE WHEN n.du BETWEEN 1 AND 7 THEN n.qtd_faturada ELSE 0 END) AS rec,
         SUM(CASE WHEN n.du BETWEEN 8 AND 14 THEN n.qtd_faturada ELSE 0 END) AS ant
  FROM erp_pescador_cortados_nota_itens n
  JOIN erp_pescador_cortados_clientes cl ON cl.cnpj = n.cnpj AND cl.rede = ''ALFA''
  WHERE n.estabelecimento = 1
  GROUP BY n.cod_produto, n.id_polcom
) v ON v.cod_produto = p.codigo AND v.id_polcom = pp.id_polcom
WHERE p.cod_estabe = 1
ORDER BY p.venda_media_mes DESC, p.codigo'),
('politicas_comerciais', 'Comercial - políticas comerciais: ID_POLCOM, POLITICA, DESCRICAO.', 'SELECT id_polcom AS ID_POLCOM, cod_polcom AS POLITICA, descricao AS DESCRICAO
FROM erp_pescador_cortados_politicas
ORDER BY cod_polcom'),
('portal_cliente_boleto', 'Portal do Cliente: tudo o que o boleto em PDF imprime de UM título (parâmetros cnpj e cod_documento) — título, agente de cobrança, estabelecimento e pagador.', 'SELECT t.cod_documento AS Cod_Documento, t.tip_documento AS Tip_Documento, t.num_documento AS Num_Documento, t.par_documento AS Par_Documento, t.status AS Status, DATE_FORMAT(t.dat_emissao, ''%Y-%m-%d'') AS Dat_Emissao, DATE_FORMAT(t.dat_vencimento, ''%Y-%m-%d'') AS Dat_Vencimento, t.vlr_documento AS Vlr_Documento, t.per_juros AS Per_Juros, t.per_mulatrpag AS Per_MulAtrPag, t.cod_barra AS Cod_Barra, t.num_bloqueto AS Num_Bloqueto, t.dgv_bloqueto AS Dgv_Bloqueto, t.ser_nforigem AS Ser_NfOrigem, t.num_nforigem AS Num_NfOrigem, t.cod_pedido AS Cod_Pedido, t.cod_vendedor AS Cod_Vendedor, a.cod_banco AS Cod_Banco, a.agencia AS Cod_Agencia, a.conta AS Num_Conta, a.carteira AS Cod_Carteira, a.aceite AS Cod_Aceite, a.flg_cedente AS Flg_Cedente, a.des_cedente AS Des_Cedente, a.cgc_cedente AS Cgc_Cpf_Cedente, a.blq_msg1 AS Blq_Msg1, a.blq_obs1 AS Blq_Obs1, a.blq_obs2 AS Blq_Obs2, a.blq_obs3 AS Blq_Obs3, NULL AS Blq_Obs4, NULL AS Blq_Obs5, e.razao AS Estab_Razao, e.cnpj AS Estab_Cnpj, e.endereco AS Estab_Endereco, e.numero AS Estab_Numero, e.bairro AS Estab_Bairro, e.cidade AS Estab_Cidade, e.uf AS Estab_Uf, e.cep AS Estab_Cep, c.cod_cliente AS Cod_Cliente, c.razao_social AS Razao_Social, c.cnpj AS `CPF/CNPJ`, CONCAT(c.endereco, '', '', c.numero) AS Endereco, c.bairro AS Des_Bairro, c.cidade AS Des_Cidade, c.uf AS Cod_Estado, c.cep AS Cep FROM erp_portal_cliente_titulos t JOIN erp_portal_cliente_clientes c ON c.cod_cliente = t.cod_cliente JOIN erp_portal_cliente_agentes a ON a.cod_agente = t.cod_agente JOIN erp_portal_cliente_estab e ON e.cod_estabe = t.cod_estabe WHERE c.cnpj = :cnpj AND t.cod_documento = :cod_documento'),
('portal_cliente_cadastro', 'Portal do Cliente (1052): cadastro de UM cliente ATIVO pelo CNPJ (parâmetro cnpj, 14 dígitos). Colunas como as do cadastro de clientes.', 'SELECT c.cnpj AS `CPF/CNPJ`, c.cod_cliente AS Cod_Cliente, c.cod_clipag AS Cod_CliPag, c.email AS Email, c.cod_vendedor AS Cod_Vendedor, c.id_politica AS Id_Politica, c.razao_social AS Razao_Social, c.fantasia AS Fantasia, c.pessoa AS Pessoa FROM erp_portal_cliente_clientes c WHERE c.ativo = 1 AND c.cnpj = :cnpj'),
('portal_cliente_lojas_pagador', 'Portal do Cliente: lojas ATIVAS pagas por um cliente pagador (parâmetro cod_pagador = Cod_CliPag). Mesmas colunas da 1052.', 'SELECT c.cnpj AS `CPF/CNPJ`, c.cod_cliente AS Cod_Cliente, c.cod_clipag AS Cod_CliPag, c.email AS Email, c.cod_vendedor AS Cod_Vendedor, c.id_politica AS Id_Politica, c.razao_social AS Razao_Social, c.fantasia AS Fantasia, c.pessoa AS Pessoa FROM erp_portal_cliente_clientes c WHERE c.ativo = 1 AND c.cod_clipag = :cod_pagador ORDER BY c.cod_cliente'),
('portal_cliente_notas', 'Portal do Cliente (1054): notas de saída de UM cliente no período (parâmetros cnpj, data_ini e data_fim em dd/mm/aaaa), dizendo se há XML guardado. Só emitidas e canceladas que existiram (com XML).', 'SELECT n.cod_estabe AS Cod_Estabe, n.ser_nota AS Ser_Nota, n.num_nota AS Num_Nota, DATE_FORMAT(n.dat_emissao, ''%Y-%m-%d'') AS Dat_Emissao, n.vlr_total AS Vlr_TotalNota, n.status AS Status, n.chv_acesso AS Chv_Acesso, IF(x.chv_acesso IS NULL, 0, 1) AS Tem_Xml FROM erp_portal_cliente_notas n JOIN erp_portal_cliente_clientes c ON c.cod_cliente = n.cod_cliente LEFT JOIN erp_portal_cliente_nf_xml x ON x.chv_acesso = n.chv_acesso WHERE c.cnpj = :cnpj AND n.dat_emissao >= STR_TO_DATE(:data_ini, ''%d/%m/%Y'') AND n.dat_emissao < STR_TO_DATE(:data_fim, ''%d/%m/%Y'') + INTERVAL 1 DAY AND (n.status = ''F'' OR (n.status = ''C'' AND x.chv_acesso IS NOT NULL)) ORDER BY n.dat_emissao DESC, n.num_nota DESC'),
('portal_cliente_titulos', 'Portal do Cliente (1053): títulos de UM cliente pelo CNPJ — em aberto (a vencer e vencidos) + os quitados dos últimos 12 meses. O portal mostra só os a pagar.', 'SELECT t.cod_documento AS Cod_Documento, t.cod_estabe AS Cod_Estabe, t.num_documento AS Num_Documento, t.par_documento AS Par_Documento, t.status AS Status, DATE_FORMAT(t.dat_emissao, ''%Y-%m-%d'') AS Dat_Emissao, DATE_FORMAT(t.dat_vencimento, ''%Y-%m-%d'') AS Dat_Vencimento, t.vlr_documento AS Vlr_Documento, t.vlr_saldo AS Vlr_Saldo, t.cod_barra AS Cod_Barra, t.ser_nforigem AS Ser_NfOrigem, t.num_nforigem AS Num_NfOrigem FROM erp_portal_cliente_titulos t JOIN erp_portal_cliente_clientes c ON c.cod_cliente = t.cod_cliente WHERE c.cnpj = :cnpj AND (t.status = ''A'' OR t.dat_vencimento >= CURDATE() - INTERVAL 12 MONTH) ORDER BY t.dat_vencimento, t.cod_documento'),
('portal_cliente_xml', 'Portal do Cliente (1055): XML autorizado de UMA nota (parâmetros cnpj e chave de 44 dígitos) com a situação dela no ERP. Nota de outro CNPJ não devolve linha.', 'SELECT x.chv_acesso AS Chv_Nfe, x.xml AS Xml, n.status AS Status FROM erp_portal_cliente_nf_xml x JOIN erp_portal_cliente_notas n ON n.chv_acesso = x.chv_acesso JOIN erp_portal_cliente_clientes c ON c.cod_cliente = n.cod_cliente WHERE c.cnpj = :cnpj AND x.chv_acesso = :chave'),
('prod_precificacao', 'Precificador — catálogo de produtos (parâmetro cod_estabe: 1=SC, 2=RS; o estoque é do estabelecimento).', 'SELECT p.cod_produto AS Cod_Produto, p.descricao AS Descricao, p.tipo AS tipo, p.fornecedor AS Fornecedor, p.sub_linha AS SubLinha, p.cod_clatri AS Cod_ClaTri, COALESCE(e.qt_estoque, 0) AS qt_estoque, p.des_generica AS Des_Generica, p.des_comercial AS Des_Comercial, p.principio AS Principio, p.unidade_venda AS Unidade_Venda, p.caixa_fechada AS Caixa_Fechada, p.cod_barra AS Cod_Barra, p.dun14 AS Dun14, p.cod_ncm AS Cod_NCM, p.cod_cest AS Cod_CEST FROM erp_precificador_produto p LEFT JOIN erp_precificador_estoque e ON e.cod_produto = p.cod_produto AND e.cod_estabe = :cod_estabe ORDER BY p.descricao'),
('produto_erp', 'Relatórios (1064) — cadastro de produtos do ERP (uma linha por produto; Fabricante = código). Sem parâmetros.', 'SELECT p.codigo AS Cod_Produto, p.descricao AS Descricao, p.descricao AS Descricao_Item_1,
  p.des_comercial AS Des_Comercial, p.des_generica AS Des_Generica, p.principio AS Principio,
  p.cod_fabricante AS Fabricante, p.linha AS Linha, p.sublinha AS SubLinha, p.cod_barra AS Cod_Barra,
  IF(p.grupo = ''MED'' AND p.cod_barra IS NOT NULL, CONCAT(''1'', p.cod_barra), NULL) AS Dun14,
  p.cod_ncm AS Cod_NCM, p.cod_cest AS Cod_CEST, p.unidade_venda AS Unidade_Venda,
  p.caixa_fechada AS Caixa_Fechada, p.qtd_undven AS Qtd_UndVen, p.preco_venda AS Preco_Venda,
  p.abc_uni AS Sta_AbcUniVen, p.abc_val AS Sta_AbcValFat, p.controlado AS Controlado,
  p.ctrl_preco AS Ctrl_Preco, p.tipo AS Tipo, p.tip_lispis AS Tip_LisPis, p.cod_classif AS Cod_Classif,
  p.cod_clatri AS Cod_ClaTri, p.cod_orimer AS Cod_OriMer, p.cod_grpprc AS Cod_GrpPrc,
  ROUND(p.pf17 * 0.83 / (1 - 12 / 100), 2) AS Prc_Fabric12,
  ROUND(p.pf17 * 0.83 / (1 - 17 / 100), 2) AS Prc_Fabric17,
  ROUND(p.pf17 * 0.83 / (1 - 17.5 / 100), 2) AS Prc_Fabric175,
  ROUND(p.pf17 * 0.83 / (1 - 18 / 100), 2) AS Prc_Fabric18,
  ROUND(p.pf17 * 0.83 / (1 - 19 / 100), 2) AS Prc_Fabric19,
  ROUND(p.pf17 * 0.83 / (1 - 19.5 / 100), 2) AS Prc_Fabric195,
  ROUND(p.pf17 * 0.83 / (1 - 20 / 100), 2) AS Prc_Fabric20,
  ROUND(p.pf17 * 0.83 / (1 - 20.5 / 100), 2) AS Prc_Fabric205,
  ROUND(p.pf17 * 0.83 / (1 - 21 / 100), 2) AS Prc_Fabric21,
  ROUND(p.pf17 * 0.83 / (1 - 22 / 100), 2) AS Prc_Fabric22,
  ROUND(p.pf17 * 0.83 / (1 - 22.5 / 100), 2) AS Prc_Fabric225,
  ROUND(p.pf17 * 0.83 / (1 - 23 / 100), 2) AS Prc_Fabric23,
  ROUND(ROUND(p.pf17 * 0.83 / (1 - 12 / 100), 2) * 1.3375, 2) AS Prc_MaxCon12,
  ROUND(ROUND(p.pf17 * 0.83 / (1 - 17 / 100), 2) * 1.3375, 2) AS Prc_MaxCon17,
  ROUND(ROUND(p.pf17 * 0.83 / (1 - 17.5 / 100), 2) * 1.3375, 2) AS Prc_MaxCon175,
  ROUND(ROUND(p.pf17 * 0.83 / (1 - 18 / 100), 2) * 1.3375, 2) AS Prc_MaxCon18,
  ROUND(ROUND(p.pf17 * 0.83 / (1 - 19 / 100), 2) * 1.3375, 2) AS Prc_MaxCon19,
  ROUND(ROUND(p.pf17 * 0.83 / (1 - 19.5 / 100), 2) * 1.3375, 2) AS Prc_MaxCon195,
  ROUND(ROUND(p.pf17 * 0.83 / (1 - 20 / 100), 2) * 1.3375, 2) AS Prc_MaxCon20,
  ROUND(ROUND(p.pf17 * 0.83 / (1 - 20.5 / 100), 2) * 1.3375, 2) AS Prc_MaxCon205,
  ROUND(ROUND(p.pf17 * 0.83 / (1 - 21 / 100), 2) * 1.3375, 2) AS Prc_MaxCon21,
  ROUND(ROUND(p.pf17 * 0.83 / (1 - 22 / 100), 2) * 1.3375, 2) AS Prc_MaxCon22,
  ROUND(ROUND(p.pf17 * 0.83 / (1 - 22.5 / 100), 2) * 1.3375, 2) AS Prc_MaxCon225,
  ROUND(ROUND(p.pf17 * 0.83 / (1 - 23 / 100), 2) * 1.3375, 2) AS Prc_MaxCon23
FROM erp_relatorios_produtos p
ORDER BY p.codigo'),
('produto_farmacia_popular', 'Relatórios (1040) — produtos de classe tributária FCIA POP sem preço de referência da Farmácia Popular (0 ou nulo). Lista vazia = cadastro em dia. Sem parâmetros.', 'SELECT p.codigo AS `Cód. Produto`, p.cod_barra AS EAN, p.descricao AS Produto, f.fantasia AS Fabricante,
  p.cod_ncm AS NCM, p.cod_cest AS CEST,
  CASE p.cod_orimer WHEN ''0'' THEN ''Nacional'' WHEN ''1'' THEN ''Importado'' WHEN ''2'' THEN ''Importado''
       ELSE ''Não classificado'' END AS `Origem Estab1`,
  p.cod_clatri AS CT, c.des_clatri AS `Descrição CT`, p.prc_ref_fpb AS `Prç Ref. FCIA POP`
FROM erp_relatorios_produtos p
JOIN erp_relatorios_fabricantes f ON f.codigo = p.cod_fabricante
JOIN erp_relatorios_classes_trib c ON c.cod_clatri = p.cod_clatri
WHERE c.des_clatri = ''FCIA POP'' AND COALESCE(p.prc_ref_fpb, 0) = 0
ORDER BY p.descricao'),
('produtos_quarentena_erp', 'Relatórios (1062) — lotes de UMA zona do armazém de um estabelecimento. Parâmetros: cod_estab (1=SC, 2=RS), cod_rua (código da zona).', 'SELECT l.cod_produto AS Cod_Produt, p.descricao AS Descricao, f.fantasia AS Fantasia, l.cod_lote AS Cod_Lote,
  l.dat_vencim AS Dat_Vencim, l.loc_fis AS Loc_Fis, l.qtd_saldo AS Qtd_Saldo,
  p.caixa_fechada AS Qtd_EmbFec, FLOOR(l.qtd_saldo / p.caixa_fechada) AS Qtd_CxaFec
FROM erp_relatorios_lotes l
JOIN erp_relatorios_produtos p ON p.codigo = l.cod_produto
JOIN erp_relatorios_fabricantes f ON f.codigo = p.cod_fabricante
WHERE l.cod_estabe = :cod_estab AND l.cod_zon = :cod_rua
ORDER BY l.loc_fis, p.descricao, l.cod_lote'),
('qtd_pedido_cortado_layout', 'Pedidos CORTADOS do dia por rede/layout e estado.', 'SELECT layout AS `Layout`, estado AS Estado, SUM(qt_ped) AS Qt_Ped, SUM(vl_pedido) AS VALOR, MAX(dt_hora) AS DT_HORA FROM erp_pedidos_layout WHERE status = ''cortado'' GROUP BY layout, estado'),
('qtd_pedido_dia', 'TOTAL de pedidos do dia (todos os status) por rede/layout e estado.', 'SELECT layout AS `Layout`, estado AS Estado, SUM(qt_ped) AS Qt_Ped FROM erp_pedidos_layout GROUP BY layout, estado'),
('qtd_pedido_layout', 'Pedidos ACEITOS do dia agregados por rede/layout e estado.', 'SELECT layout AS `Layout`, estado, SUM(qt_ped) AS Qt_Ped, SUM(vl_pedido) AS Vl_pedido, MAX(dt_hora) AS DT_HORA FROM erp_pedidos_layout WHERE status = ''aceito'' GROUP BY layout, estado'),
('repasses_compras', 'Repasses: itens de nota de venda faturada de UM CNPJ, com 45 dias de folga para cada lado da emissão. Parâmetros: cnpj (14 dígitos), data_ini e data_fim (dd/mm/aaaa).', 'SELECT v.serie, v.nota, v.dat_emissao, v.cod_produto, p.descricao, p.cod_fabricante, v.politica, v.valor FROM erp_compras_notas_venda v JOIN erp_compras_produtos p ON p.codigo = v.cod_produto WHERE v.cnpj = REGEXP_REPLACE(:cnpj, ''[^0-9]'', '''') AND v.dat_emissao BETWEEN DATE_SUB(STR_TO_DATE(:data_ini, ''%d/%m/%Y''), INTERVAL 45 DAY) AND DATE_ADD(STR_TO_DATE(:data_fim, ''%d/%m/%Y''), INTERVAL 45 DAY) ORDER BY v.dat_emissao, v.nota, v.cod_produto'),
('repasses_devolucoes', 'Repasses: itens de nota de devolução de cliente de UM CNPJ, pela data de ENTRADA, com a nota de venda de origem quando houver. Parâmetros: cnpj, data_ini e data_fim (dd/mm/aaaa).', 'SELECT d.protocolo, d.nota, d.dat_entrada, d.cod_motivo, d.cod_produto, d.valor, d.serie_origem, d.nota_origem FROM erp_compras_devolucoes d WHERE d.cnpj = REGEXP_REPLACE(:cnpj, ''[^0-9]'', '''') AND d.dat_entrada BETWEEN STR_TO_DATE(:data_ini, ''%d/%m/%Y'') AND STR_TO_DATE(:data_fim, ''%d/%m/%Y'') ORDER BY d.dat_entrada, d.protocolo'),
('solicitante_rs', 'Precificador — solicitantes de RS (código 0 = a própria empresa). Sem parâmetros.', 'SELECT codigo AS Codigo, nome AS Solicitante FROM erp_precificador_solicitante WHERE uf = ''RS'' ORDER BY codigo'),
('solicitante_sc', 'Precificador — solicitantes de SC (código 0 = a própria empresa). Sem parâmetros.', 'SELECT codigo AS Codigo, nome AS Solicitante FROM erp_precificador_solicitante WHERE uf = ''SC'' ORDER BY codigo'),
('venda_por_dia', 'Movimentação de venda por dia (parâmetros: cod_estabe, lista_produtos CSV).', 'SELECT cod_estabe, cod_produto, descricao_produto, data, qtd_venda, quantidade_saida, quantidade_entrada FROM erp_vendas WHERE cod_estabe = :cod_estabe AND cod_produto IN (:lista_produtos) ORDER BY cod_produto, data'),
('vw_venda', 'Relatórios (1036) — venda linha a linha (nota × produto × lote). Parâmetros: cod_estabe (1=SC, 2=RS), data_ini e data_fim (DD/MM/YYYY), fabricante (CSV de códigos).', 'SELECT v.cod_pedido AS Cod_Pedido, p.cod_fabricante AS Cod_Fabricante, f.fantasia AS Nome_Fabricante,
  v.qtd AS Qtd_Produto, c.razao_social AS Razao_Social, c.cidade AS Cidade, c.estado AS Estado,
  c.cod_cliente AS Cod_Cliente, v.ser_nota AS Ser_Nota, v.cod_vendedor AS Cod_Vendedor, ve.nome AS Nome_Vendedor,
  v.num_nota AS Num_Nota, v.tipo AS Tipo, v.cod_estabe AS Cod_Estabe, v.dat_emissao AS Dat_Emissao,
  v.cod_produto AS Cod_Produto, c.cnpj AS CNPJ, p.descricao AS Descricao_Produto, v.cod_lote AS Cod_Lote,
  v.valor_liquido AS Valor_Liquido
FROM erp_relatorios_vendas v
JOIN erp_relatorios_produtos p ON p.codigo = v.cod_produto
JOIN erp_relatorios_fabricantes f ON f.codigo = p.cod_fabricante
JOIN erp_relatorios_clientes c ON c.cod_cliente = v.cod_cliente
JOIN erp_relatorios_vendedores ve ON ve.cod_vendedor = v.cod_vendedor
WHERE v.cod_estabe IN (:cod_estabe)
  AND v.dat_emissao BETWEEN STR_TO_DATE(:data_ini, ''%d/%m/%Y'') AND STR_TO_DATE(:data_fim, ''%d/%m/%Y'')
  AND p.cod_fabricante IN (:fabricante)
ORDER BY v.dat_emissao, v.num_nota, v.cod_produto'),
('zonas_armazem', 'Relatórios (1063) — zonas do armazém de TODOS os estabelecimentos (o portal recorta). Sem parâmetros. ⚠️ O portal hoje chama a 1063 só por codigoQuery, sem chave.', 'SELECT z.cod_estabe AS Cod_Estabe, z.cod_zon AS Cod_Zon, z.des_zon AS Des_Zon,
  z.num_rua_ini AS Num_RuaIni, z.num_rua_fim AS Num_RuaFim, z.cod_dep AS Cod_Dep
FROM erp_relatorios_zonas z
ORDER BY z.cod_estabe, z.cod_zon');
