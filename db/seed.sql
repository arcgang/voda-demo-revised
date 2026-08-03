-- =============================================================================
-- Vodacom Shop Demo — seed data
-- Representative markets and products for demo rehearsal paths.
-- Idempotent: ON CONFLICT DO NOTHING guards prevent duplicate-key errors on
-- re-runs against an already-seeded database.
-- =============================================================================

-- -------------------------
-- Markets
-- -------------------------
INSERT INTO market_config
    (market_code, market_name, locale_code, currency_code, tax_label,
     mobile_money_enabled, card_payment_enabled, lite_mode_default)
VALUES
    ('ZA', 'South Africa',  'en-ZA', 'ZAR', 'VAT',  FALSE, TRUE,  FALSE),
    ('TZ', 'Tanzania',      'sw-TZ', 'TZS', 'VAT',  TRUE,  TRUE,  TRUE),
    ('MZ', 'Mozambique',    'pt-MZ', 'MZN', 'IVA',  TRUE,  TRUE,  TRUE)
ON CONFLICT (market_code) DO NOTHING;

-- -------------------------
-- Products (South Africa)
-- -------------------------
INSERT INTO product_cache
    (product_id, market_code, product_type, name,
     price_once_off, price_recurring, availability_status, metadata_json)
VALUES
    ('prod_device_iphone15',    'ZA', 'DEVICE',    'iPhone 15',
     18999.00, 0.00,  'AVAILABLE',
     '{"badges":["5G","Trade-In Eligible"],"storage":"128GB"}'::jsonb),

    ('prod_device_samsung_s24', 'ZA', 'DEVICE',    'Samsung Galaxy S24',
     15999.00, 0.00,  'AVAILABLE',
     '{"badges":["5G"],"storage":"256GB"}'::jsonb),

    ('plan_unlimited_20gb',     'ZA', 'PLAN',      'Unlimited 20GB',
     0.00,     799.00, 'AVAILABLE',
     '{"data":"20GB","callMinutes":"unlimited"}'::jsonb),

    ('plan_red_premium',        'ZA', 'PLAN',      'Red Premium',
     0.00,     1299.00,'AVAILABLE',
     '{"data":"50GB","callMinutes":"unlimited","roaming":true}'::jsonb),

    ('bundle_weekend_max',      'ZA', 'BUNDLES',   'Weekend Max Bundle',
     199.00,   0.00,  'AVAILABLE',
     '{"dataBonus":"10GB","validity":"weekend"}'::jsonb),

    ('sim_standard_za',         'ZA', 'SIM',       'Standard SIM',
     0.00,     0.00,  'AVAILABLE',
     '{"activationImplications":["kyc_required","delivery_required"],"compatiblePlanIds":["plan_unlimited_20gb","plan_red_premium"]}'::jsonb),

    ('esim_za',                 'ZA', 'ESIM',      'eSIM',
     0.00,     0.00,  'AVAILABLE',
     '{"onboardingRequired":true,"activationImplications":["kyc_required","esim_only"],"compatiblePlanIds":["plan_unlimited_20gb","plan_red_premium"]}'::jsonb),

    ('acc_case_iphone15',       'ZA', 'ACCESSORY', 'iPhone 15 Clear Case',
     299.00,   0.00,  'AVAILABLE',
     '{"compatibleWith":["prod_device_iphone15"]}'::jsonb)
ON CONFLICT (product_id) DO NOTHING;

-- -------------------------
-- Products (Tanzania)
-- -------------------------
INSERT INTO product_cache
    (product_id, market_code, product_type, name,
     price_once_off, price_recurring, availability_status, metadata_json)
VALUES
    ('prod_device_iphone15_tz', 'TZ', 'DEVICE', 'iPhone 15',
     45000000.00, 0.00, 'AVAILABLE',
     '{"badges":["5G"]}'::jsonb),

    ('plan_basic_tz',           'TZ', 'PLAN',   'Basic Plan',
     0.00, 15000.00, 'AVAILABLE',
     '{"data":"5GB","callMinutes":"200"}'::jsonb),

    ('sim_standard_tz',         'TZ', 'SIM',    'Standard SIM',
     0.00, 0.00, 'AVAILABLE',
     '{"activationImplications":["kyc_required","delivery_required"],"compatiblePlanIds":["plan_basic_tz"]}'::jsonb)
ON CONFLICT (product_id) DO NOTHING;

-- -------------------------
-- Products (Mozambique)
-- -------------------------
INSERT INTO product_cache
    (product_id, market_code, product_type, name,
     price_once_off, price_recurring, availability_status, metadata_json)
VALUES
    ('prod_device_samsung_mz',  'MZ', 'DEVICE', 'Samsung Galaxy A55',
     32000.00, 0.00, 'AVAILABLE',
     '{"badges":["4G"]}'::jsonb),

    ('plan_basic_mz',           'MZ', 'PLAN',   'Basic Plan',
     0.00, 450.00, 'AVAILABLE',
     '{"data":"3GB","callMinutes":"100"}'::jsonb),

    ('sim_standard_mz',         'MZ', 'SIM',    'Standard SIM',
     0.00, 0.00, 'AVAILABLE',
     '{"activationImplications":["kyc_required","delivery_required"],"compatiblePlanIds":["plan_basic_mz"]}'::jsonb)
ON CONFLICT (product_id) DO NOTHING;
