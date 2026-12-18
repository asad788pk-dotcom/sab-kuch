-- Commission for every business at once (Dec 18): launch with 0% for all, switch commission on later
-- from Admin > Commission without code changes.
--
-- A plan with scope 'all' covers every business of every type. While it runs it comes before every other
-- rule (a business's own rule, the % on the business, type rules, city %, type default), so "0% for everyone
-- until 31 March" really is 0% for everyone. When it ends (its end date, "End now" or "Off"), the normal rules
-- apply again by themselves. A later rate is simply another plan with a later start date.
ALTER TABLE commission_plans DROP CONSTRAINT IF EXISTS commission_plans_scope_check;
ALTER TABLE commission_plans ADD CONSTRAINT commission_plans_scope_check CHECK (scope IN ('type', 'store', 'all'));
ALTER TABLE commission_plans DROP CONSTRAINT IF EXISTS commission_plan_target;
ALTER TABLE commission_plans ADD CONSTRAINT commission_plan_target CHECK (
       (scope = 'type'  AND vertical_id IS NOT NULL AND store_id IS NULL)
    OR (scope = 'store' AND store_id IS NOT NULL)
    OR (scope = 'all'   AND vertical_id IS NULL AND store_id IS NULL));
CREATE INDEX IF NOT EXISTS commission_plans_all_idx ON commission_plans (valid_from DESC) WHERE is_active AND scope = 'all';
