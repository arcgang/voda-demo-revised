import { getPool } from "../db";

export interface ConsentEntry {
  purposeCode: string;
  granted: boolean;
}

export class ConsentService {
  async recordConsent(
    sessionId: string,
    purposes: ConsentEntry[],
    customerId?: string
  ): Promise<void> {
    const pool = getPool();
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      await client.query("SET LOCAL statement_timeout = '5s'");

      for (const entry of purposes) {
        await client.query(
          `INSERT INTO consent_record
             (consent_record_id, session_id, customer_id, purpose_code, granted, source_channel, recorded_at)
           VALUES (gen_random_uuid(), $1, $2, $3, $4, 'WEB', NOW())`,
          [sessionId, customerId ?? null, entry.purposeCode, entry.granted]
        );

        await client.query(
          `INSERT INTO audit_event
             (audit_event_id, session_id, event_type, event_category, actor_type, actor_id, payload_json, occurred_at)
           VALUES (gen_random_uuid(), $1, 'CONSENT_CAPTURED', 'COMPLIANCE', 'CUSTOMER', $2, $3, NOW())`,
          [
            sessionId,
            customerId ?? null,
            JSON.stringify({ purpose_code: entry.purposeCode, granted: entry.granted }),
          ]
        );
      }

      await client.query("COMMIT");
    } catch (err) {
      try { await client.query("ROLLBACK"); } catch { /* ignore secondary failure */ }
      throw err;
    } finally {
      client.release();
    }
  }
}
