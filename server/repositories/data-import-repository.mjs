/** Persist only application-encrypted import payloads. */
export function createDataImportRepository(pool) {
  if (!pool || typeof pool.connect !== "function") {
    throw new TypeError("A PostgreSQL pool with connect() is required.");
  }
  const fail = (code) => Object.assign(new Error(code), { code });
  return {
    async createBatch({ entityType, sourceFilename, sourceSha256, mappingVersion, createdBy,
      mappingConfig, validation, records }) {
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        const status = validation.invalidRows === 0 ? "VALIDATED" : "STAGED";
        const inserted = await client.query(`
          INSERT INTO data_import_batches
            (entity_type, source_filename, source_sha256, mapping_version, status,
             total_rows, valid_rows, invalid_rows, created_by, mapping_config, validation_summary,
             validated_at)
          VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb,$11::jsonb,
                  CASE WHEN $5 = 'VALIDATED' THEN now() ELSE NULL END)
          RETURNING id, entity_type, status, total_rows, valid_rows, invalid_rows, created_at
        `, [
          entityType, sourceFilename, sourceSha256, mappingVersion, status,
          validation.totalRows, validation.validRows, validation.invalidRows,
          createdBy, JSON.stringify(mappingConfig),
          JSON.stringify({ totalRows: validation.totalRows, validRows: validation.validRows,
            invalidRows: validation.invalidRows })
        ]);
        const batch = inserted.rows[0];
        for (const record of records) {
          await client.query(`
            INSERT INTO data_import_records
              (batch_id, row_number, payload_ciphertext, encryption_nonce,
               encryption_key_version, payload_fingerprint, status, field_errors)
            VALUES ($1,$2,$3,$4,$5,$6,$7,$8::jsonb)
          `, [
            batch.id, record.rowNumber, record.payloadCiphertext, record.encryptionNonce,
            record.encryptionKeyVersion, record.payloadFingerprint, record.status,
            JSON.stringify(record.fieldErrors)
          ]);
        }
        await client.query(`
          INSERT INTO data_import_events (batch_id, actor_staff_id, event_type, metadata)
          VALUES ($1,$2,'CREATED',$3::jsonb)
        `, [batch.id, createdBy, JSON.stringify({
          entityType, totalRows: validation.totalRows,
          validRows: validation.validRows, invalidRows: validation.invalidRows
        })]);
        await client.query("COMMIT");
        return batch;
      } catch (error) {
        await client.query("ROLLBACK");
        if (error?.code === "23505") throw fail("IMPORT_SOURCE_ALREADY_STAGED");
        throw error;
      } finally {
        client.release();
      }
    }
  };
}
