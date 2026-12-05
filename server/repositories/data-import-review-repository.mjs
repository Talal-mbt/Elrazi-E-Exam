/** Transactional import review with separation of duties and row-level locking. */
export function createDataImportReviewRepository(pool) {
  if (!pool || typeof pool.connect !== "function") throw new TypeError("A PostgreSQL pool is required.");
  const fail = (code) => Object.assign(new Error(code), { code });

  async function decide({ batchId, reviewerId, note, approve }) {
    if (typeof batchId !== "string" || !/^[0-9a-f-]{36}$/i.test(batchId)) throw fail("INVALID_IMPORT_BATCH_ID");
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const selected = await client.query(
        "SELECT id, status, total_rows, valid_rows, invalid_rows, created_by FROM data_import_batches WHERE id = $1 FOR UPDATE",
        [batchId]
      );
      const batch = selected.rows?.[0];
      if (!batch) throw fail("IMPORT_BATCH_NOT_FOUND");
      if (batch.created_by === reviewerId) throw fail("IMPORT_SELF_APPROVAL_NOT_ALLOWED");
      if (approve) {
        if (batch.status !== "VALIDATED" || Number(batch.invalid_rows) !== 0 ||
            Number(batch.total_rows) !== Number(batch.valid_rows)) throw fail("IMPORT_BATCH_NOT_APPROVABLE");
        const updated = await client.query(
          "UPDATE data_import_batches SET status='APPROVED', approved_by=$2, approved_at=now(), review_note=$3 WHERE id=$1 RETURNING id,status,approved_by,approved_at,total_rows,valid_rows,invalid_rows",
          [batchId, reviewerId, note]
        );
        await client.query(
          "INSERT INTO data_import_events (batch_id,actor_staff_id,event_type,metadata) VALUES ($1,$2,'APPROVED',$3::jsonb)",
          [batchId, reviewerId, JSON.stringify({ totalRows: batch.total_rows, validRows: batch.valid_rows })]
        );
        await client.query("COMMIT");
        return updated.rows[0];
      }
      if (!["STAGED", "VALIDATED"].includes(batch.status)) throw fail("IMPORT_BATCH_NOT_REJECTABLE");
      const updated = await client.query(
        "UPDATE data_import_batches SET status='REJECTED', review_note=$2 WHERE id=$1 RETURNING id,status,total_rows,valid_rows,invalid_rows",
        [batchId, note]
      );
      await client.query(
        "INSERT INTO data_import_events (batch_id,actor_staff_id,event_type,metadata) VALUES ($1,$2,'REJECTED',$3::jsonb)",
        [batchId, reviewerId, JSON.stringify({ reason: note })]
      );
      await client.query("COMMIT");
      return updated.rows[0];
    } catch (error) {
      try { await client.query("ROLLBACK"); } catch {}
      throw error;
    } finally {
      client.release();
    }
  }

  return {
    approveBatch(input) { return decide({ ...input, approve: true }); },
    rejectBatch(input) { return decide({ ...input, approve: false }); }
  };
}
