-- =============================================================================
-- Vodacom Shop Demo — seed data
-- Representative markets and products for demo rehearsal paths.
--
-- Idempotent / full-reset: ON CONFLICT ... DO UPDATE SET restores every
-- canonical value even when a row was modified after the initial seed run.
-- Re-running this file is the complete reset procedure:
--
--   psql $DATABASE_URL -f db/seed.sql
--   # or via npm:
--   npm run db:seed
--
-- =============================================================================

-- -------------------------
-- Markets
-- -------------------------
INSERT INTO market_config
    (market_code, market_name, locale_code, currency_code, tax_label,
     mobile_money_enabled, card_payment_enabled, lite_mode_default)
VALUES
    ('ZA', 'South Africa', 'en-ZA', 'ZAR', 'VAT 15%', TRUE,  TRUE, FALSE),
    ('KE', 'Kenya',        'en-KE', 'KES', 'VAT 16%', TRUE,  TRUE, TRUE)
ON CONFLICT (market_code) DO UPDATE SET
    market_name          = EXCLUDED.market_name,
    locale_code          = EXCLUDED.locale_code,
    currency_code        = EXCLUDED.currency_code,
    tax_label            = EXCLUDED.tax_label,
    mobile_money_enabled = EXCLUDED.mobile_money_enabled,
    card_payment_enabled = EXCLUDED.card_payment_enabled,
    lite_mode_default    = EXCLUDED.lite_mode_default,
    updated_at           = NOW();

-- -------------------------
-- Products (South Africa) — devices visible on wireframe_product_listing
-- -------------------------
INSERT INTO product_cache
    (product_id, market_code, product_type, name,
     price_once_off, price_recurring, availability_status, metadata_json)
VALUES
    ('prod_device_iphone15_pro_256',    'ZA', 'DEVICE', 'iPhone 15 Pro 256GB',
     24999.00, 0.00, 'AVAILABLE',
     '{"badges":["5G","Trade-In Eligible"],"storage":"256GB"}'::jsonb),

    ('prod_device_samsung_s24_ultra',   'ZA', 'DEVICE', 'Samsung Galaxy S24 Ultra 256GB',
     22999.00, 0.00, 'AVAILABLE',
     '{"badges":["5G","Trade-In Eligible"],"storage":"256GB"}'::jsonb),

    ('prod_device_iphone15_128',        'ZA', 'DEVICE', 'iPhone 15 128GB',
     18999.00, 0.00, 'AVAILABLE',
     '{"badges":["5G","Trade-In Eligible"],"storage":"128GB"}'::jsonb),

    ('prod_device_iphone14_128',        'ZA', 'DEVICE', 'iPhone 14 128GB',
     15999.00, 0.00, 'AVAILABLE',
     '{"badges":["5G","Trade-In Eligible"],"storage":"128GB"}'::jsonb),

    ('prod_device_samsung_s24_256',     'ZA', 'DEVICE', 'Samsung Galaxy S24 256GB',
     16999.00, 0.00, 'AVAILABLE',
     '{"badges":["5G"],"storage":"256GB"}'::jsonb),

    ('prod_device_samsung_a54_128',     'ZA', 'DEVICE', 'Samsung Galaxy A54 128GB',
     8999.00,  0.00, 'AVAILABLE',
     '{"badges":["4G"],"storage":"128GB"}'::jsonb),

    ('plan_vodacom_red_5gb',            'ZA', 'PLAN',   'Vodacom Red 5GB',
     0.00,   299.00, 'AVAILABLE',
     '{"data":"5GB","callMinutes":"unlimited"}'::jsonb),

    ('plan_unlimited_20gb',             'ZA', 'PLAN',   'Unlimited 20GB',
     0.00,   799.00, 'AVAILABLE',
     '{"data":"20GB","callMinutes":"unlimited"}'::jsonb),

    ('plan_red_premium',                'ZA', 'PLAN',   'Red Premium',
     0.00,  1299.00, 'AVAILABLE',
     '{"data":"50GB","callMinutes":"unlimited","roaming":true}'::jsonb)

ON CONFLICT (product_id) DO UPDATE SET
    market_code         = EXCLUDED.market_code,
    product_type        = EXCLUDED.product_type,
    name                = EXCLUDED.name,
    price_once_off      = EXCLUDED.price_once_off,
    price_recurring     = EXCLUDED.price_recurring,
    availability_status = EXCLUDED.availability_status,
    metadata_json       = EXCLUDED.metadata_json,
    updated_at          = NOW();

-- -------------------------
-- Products (Kenya) — representative catalogue
-- -------------------------
INSERT INTO product_cache
    (product_id, market_code, product_type, name,
     price_once_off, price_recurring, availability_status, metadata_json)
VALUES
    ('prod_device_samsung_a54_ke',      'KE', 'DEVICE', 'Samsung Galaxy A54 128GB',
     54999.00, 0.00, 'AVAILABLE',
     '{"badges":["4G"],"storage":"128GB"}'::jsonb),

    ('plan_safaricom_basic_ke',         'KE', 'PLAN',   'Basic 5GB',
     0.00, 999.00, 'AVAILABLE',
     '{"data":"5GB","callMinutes":"200"}'::jsonb),

    ('sim_standard_ke',                 'KE', 'SIM',    'Standard SIM',
     0.00, 0.00, 'AVAILABLE',
     '{}'::jsonb)

ON CONFLICT (product_id) DO UPDATE SET
    market_code         = EXCLUDED.market_code,
    product_type        = EXCLUDED.product_type,
    name                = EXCLUDED.name,
    price_once_off      = EXCLUDED.price_once_off,
    price_recurring     = EXCLUDED.price_recurring,
    availability_status = EXCLUDED.availability_status,
    metadata_json       = EXCLUDED.metadata_json,
    updated_at          = NOW();
