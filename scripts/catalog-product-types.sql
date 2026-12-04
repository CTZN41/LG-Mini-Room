-- category remains the stable family for room placements, device behavior and label lookup.
CREATE VIEW IF NOT EXISTS catalog_product_types AS
SELECT p.*,
       CASE
         WHEN p.category <> '세탁기' THEN p.category
         WHEN g.photo_subject = '워시타워 전체' THEN '워시타워'
         WHEN g.photo_subject = '워시콤보' THEN '워시콤보'
         -- New reviewed submissions can have a generic '단품' appearance group.
         WHEN g.photo_subject IN ('단품', '판매 상품') AND
              (instr(replace(p.product_name, ' ', ''), '워시타워') > 0 OR
               instr(replace(lower(p.product_name), ' ', ''), 'washtower') > 0) THEN '워시타워'
         WHEN g.photo_subject IN ('단품', '판매 상품') AND
              (instr(replace(p.product_name, ' ', ''), '워시콤보') > 0 OR
               instr(replace(lower(p.product_name), ' ', ''), 'washcombo') > 0) THEN '워시콤보'
         ELSE '세탁기'
       END AS product_type
FROM products p LEFT JOIN appearance_groups g USING (group_id);
