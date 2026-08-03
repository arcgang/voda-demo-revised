import { getPool } from "../db";

export interface MarketContext {
  marketCode: string;
  currency: string;
  locale: string;
  taxLabel: string;
  enabledPaymentMethods: string[];
  liteModeDefault: boolean;
}

interface MarketConfigRow {
  market_code: string;
  currency_code: string;
  locale_code: string;
  tax_label: string;
  mobile_money_enabled: boolean;
  card_payment_enabled: boolean;
  lite_mode_default: boolean;
}

// Market codes must be 1–8 uppercase alphanumeric characters.
const MARKET_CODE_RE = /^[A-Z0-9]{1,8}$/;

export class MarketContextService {
  async resolveMarket(marketCode: string): Promise<MarketContext> {
    if (!MARKET_CODE_RE.test(marketCode)) {
      throw new Error(
        `VAL-01: marketCode '${marketCode}' is not a valid market code (1–8 uppercase alphanumeric characters)`
      );
    }

    const pool = getPool();
    const result = await pool.query<MarketConfigRow>(
      `SELECT market_code, currency_code, locale_code, tax_label,
              mobile_money_enabled, card_payment_enabled, lite_mode_default
       FROM market_config
       WHERE market_code = $1`,
      [marketCode]
    );

    if (result.rows.length === 0) {
      throw new Error(
        `VAL-01: market code '${marketCode}' not found in market_config`
      );
    }

    const row = result.rows[0];

    const enabledPaymentMethods: string[] = [];
    if (row.card_payment_enabled) enabledPaymentMethods.push("CARD_TOKEN");
    if (row.mobile_money_enabled) enabledPaymentMethods.push("MOBILE_MONEY");

    return {
      marketCode: row.market_code,
      currency: row.currency_code,
      locale: row.locale_code,
      taxLabel: row.tax_label,
      enabledPaymentMethods,
      liteModeDefault: row.lite_mode_default,
    };
  }
}
