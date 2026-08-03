-- =============================================================================
-- Vodacom Shop Demo — teardown / reset script
-- Drops all 15 LLD tables in reverse dependency order.
-- Safe to re-run against an already-dropped schema (DROP TABLE IF EXISTS).
-- =============================================================================

-- Drop tables that depend on others first (leaves before roots).
DROP TABLE IF EXISTS audit_event          CASCADE;
DROP TABLE IF EXISTS consent_record       CASCADE;
DROP TABLE IF EXISTS activation_status    CASCADE;
DROP TABLE IF EXISTS order_item           CASCADE;
DROP TABLE IF EXISTS shop_order           CASCADE;
DROP TABLE IF EXISTS payment_attempt      CASCADE;
DROP TABLE IF EXISTS verification_case    CASCADE;
DROP TABLE IF EXISTS trade_in_quote       CASCADE;
DROP TABLE IF EXISTS finance_quote        CASCADE;
DROP TABLE IF EXISTS eligibility_result   CASCADE;
DROP TABLE IF EXISTS cart_item            CASCADE;
DROP TABLE IF EXISTS cart                 CASCADE;
DROP TABLE IF EXISTS customer_session     CASCADE;
DROP TABLE IF EXISTS product_cache        CASCADE;
DROP TABLE IF EXISTS market_config        CASCADE;
