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
     '{}'::jsonb),

    ('esim_za',                 'ZA', 'ESIM',      'eSIM',
     0.00,     0.00,  'AVAILABLE',
     '{"onboardingRequired":true}'::jsonb),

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
     '{}'::jsonb)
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
     '{}'::jsonb)
ON CONFLICT (product_id) DO NOTHING;

-- =============================================================================
-- Demo order: ORD-3001 (device + plan, payment confirmed, no eSIM)
-- Fixed UUIDs allow repeatable demo rehearsal without guessing IDs.
-- =============================================================================

INSERT INTO customer_session
    (session_id, customer_id, is_authenticated, market_code, expires_at)
VALUES
    ('d0000000-0000-0000-0000-000000003001',
     'cust_demo_3001', TRUE, 'ZA',
     '2099-12-31T23:59:59Z')
ON CONFLICT (session_id) DO NOTHING;

INSERT INTO cart
    (cart_id, session_id, market_code, status, currency_code,
     once_off_subtotal, recurring_subtotal, tax_amount, credit_amount, payable_now)
VALUES
    ('e0000000-0000-0000-0000-000000003001',
     'd0000000-0000-0000-0000-000000003001',
     'ZA', 'CHECKED_OUT', 'ZAR',
     18999.00, 799.00, 2478.13, 0.00, 21477.13)
ON CONFLICT (cart_id) DO NOTHING;

INSERT INTO shop_order
    (order_id, cart_id, session_id, customer_id, market_code,
     external_order_reference, order_status, payment_status,
     verification_status, activation_status, total_amount, currency_code)
VALUES
    ('f0000000-0000-0000-0000-000000003001',
     'e0000000-0000-0000-0000-000000003001',
     'd0000000-0000-0000-0000-000000003001',
     'cust_demo_3001', 'ZA',
     'ORD-3001',
     'PAYMENT_CONFIRMED', 'SUCCESS',
     'PENDING_REVIEW', NULL,
     21477.13, 'ZAR')
ON CONFLICT (order_id) DO NOTHING;

INSERT INTO order_item
    (order_item_id, order_id, line_type, product_id, display_name,
     quantity, once_off_amount, recurring_amount)
VALUES
    ('a1000000-0000-0000-0000-000000003001',
     'f0000000-0000-0000-0000-000000003001',
     'DEVICE', 'prod_device_iphone15', 'iPhone 15',
     1, 18999.00, 0.00),
    ('a2000000-0000-0000-0000-000000003001',
     'f0000000-0000-0000-0000-000000003001',
     'PLAN', 'plan_unlimited_20gb', 'Unlimited 20GB',
     1, 0.00, 799.00)
ON CONFLICT (order_item_id) DO NOTHING;

INSERT INTO activation_status
    (activation_status_id, order_id, activation_state,
     esim_reference, esim_qr_payload, milestone_payload_json)
VALUES
    ('b1000000-0000-0000-0000-000000003001',
     'f0000000-0000-0000-0000-000000003001',
     'READY_FOR_ACTIVATION',
     NULL, NULL,
     '[{"milestone":"PAYMENT_CONFIRMED","status":"SUCCESS"}]'::jsonb)
ON CONFLICT (activation_status_id) DO NOTHING;

-- =============================================================================
-- Demo order: ORD-3002 (eSIM, ESIM_ISSUED)
-- =============================================================================

INSERT INTO customer_session
    (session_id, customer_id, is_authenticated, market_code, expires_at)
VALUES
    ('d0000000-0000-0000-0000-000000003002',
     'cust_demo_3002', TRUE, 'ZA',
     '2099-12-31T23:59:59Z')
ON CONFLICT (session_id) DO NOTHING;

INSERT INTO cart
    (cart_id, session_id, market_code, status, currency_code,
     once_off_subtotal, recurring_subtotal, tax_amount, credit_amount, payable_now)
VALUES
    ('e0000000-0000-0000-0000-000000003002',
     'd0000000-0000-0000-0000-000000003002',
     'ZA', 'CHECKED_OUT', 'ZAR',
     0.00, 0.00, 0.00, 0.00, 0.00)
ON CONFLICT (cart_id) DO NOTHING;

INSERT INTO shop_order
    (order_id, cart_id, session_id, customer_id, market_code,
     external_order_reference, order_status, payment_status,
     verification_status, activation_status, total_amount, currency_code)
VALUES
    ('f0000000-0000-0000-0000-000000003002',
     'e0000000-0000-0000-0000-000000003002',
     'd0000000-0000-0000-0000-000000003002',
     'cust_demo_3002', 'ZA',
     'ORD-3002',
     'COMPLETED', 'SUCCESS',
     'COMPLETED', 'ESIM_ISSUED',
     0.00, 'ZAR')
ON CONFLICT (order_id) DO NOTHING;

INSERT INTO order_item
    (order_item_id, order_id, line_type, product_id, display_name,
     quantity, once_off_amount, recurring_amount)
VALUES
    ('a1000000-0000-0000-0000-000000003002',
     'f0000000-0000-0000-0000-000000003002',
     'ESIM', 'esim_za', 'eSIM',
     1, 0.00, 0.00)
ON CONFLICT (order_item_id) DO NOTHING;

INSERT INTO activation_status
    (activation_status_id, order_id, activation_state,
     esim_reference, esim_qr_payload, milestone_payload_json)
VALUES
    ('b1000000-0000-0000-0000-000000003002',
     'f0000000-0000-0000-0000-000000003002',
     'ESIM_ISSUED',
     'esim_ref_demo_3002',
     'LPA:1$smdp.example.com$DEMO_ESIM_CODE_3002',
     '[{"milestone":"ESIM_ISSUED","status":"SUCCESS"}]'::jsonb)
ON CONFLICT (activation_status_id) DO NOTHING;
