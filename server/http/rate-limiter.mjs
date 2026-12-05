const policies = Object.freeze({
  "attempt-start": { limit: 5, windowSeconds: 60 },
  "attempt-answer": { limit: 120, windowSeconds: 60 },
  "attempt-submit": { limit: 5, windowSeconds: 60 },
  "attempt-grade": { limit: 20, windowSeconds: 60 },
  "question-create": { limit: 30, windowSeconds: 60 },
  "question-update": { limit: 60, windowSeconds: 60 },
  "question-submit": { limit: 30, windowSeconds: 60 },
  "question-approve": { limit: 30, windowSeconds: 60 },
  "question-retire": { limit: 20, windowSeconds: 60 },
  "exam-create": { limit: 10, windowSeconds: 60 },
  "exam-activate": { limit: 10, windowSeconds: 60 },
  "identity-decision": { limit: 30, windowSeconds: 60 },
  "admin-results": { limit: 60, windowSeconds: 60 },
  "question-list": { limit: 120, windowSeconds: 60 },
  profile: { limit: 60, windowSeconds: 60 },
  examinations: { limit: 60, windowSeconds: 60 }
});

export function createRateLimiter(pool, { cleanupEvery = 1000 } = {}) {
  if (!pool || typeof pool.query !== "function") throw new TypeError("A PostgreSQL pool is required.");
  let calls = 0;
  return {
    async consume({ principal, routeKey }) {
      const actorType = principal?.type;
      const actorId = actorType === "STUDENT" ? principal.studentId : actorType === "STAFF" ? principal.staffId : null;
      if (!["STUDENT", "STAFF"].includes(actorType) || typeof actorId !== "string" ||
          !/^[0-9a-f-]{36}$/i.test(actorId)) {
        throw Object.assign(new Error("RATE_LIMIT_PRINCIPAL_INVALID"), { code: "RATE_LIMIT_PRINCIPAL_INVALID" });
      }
      const policy = policies[routeKey] ?? { limit: 60, windowSeconds: 60 };
      const result = await pool.query(`
        INSERT INTO api_rate_limit_buckets
          (actor_type, actor_id, route_key, window_start, hit_count, expires_at)
        VALUES (
          $1, $2, $3,
          to_timestamp(floor(extract(epoch FROM now()) / $4) * $4),
          1,
          to_timestamp(floor(extract(epoch FROM now()) / $4) * $4) + ($4 * interval '1 second')
        )
        ON CONFLICT (actor_type, actor_id, route_key, window_start)
        DO UPDATE SET hit_count = api_rate_limit_buckets.hit_count + 1
        RETURNING hit_count, expires_at
      `, [actorType, actorId, routeKey, policy.windowSeconds]);
      const row = result.rows?.[0];
      if (!row) throw Object.assign(new Error("RATE_LIMIT_STORAGE_UNAVAILABLE"), { code: "RATE_LIMIT_STORAGE_UNAVAILABLE" });
      calls += 1;
      if (calls % cleanupEvery === 0) {
        void pool.query("DELETE FROM api_rate_limit_buckets WHERE expires_at < now()").catch(() => undefined);
      }
      const retryAfterSeconds = Math.max(1, Math.ceil((new Date(row.expires_at).getTime() - Date.now()) / 1000));
      return { allowed: Number(row.hit_count) <= policy.limit, limit: policy.limit, remaining: Math.max(0, policy.limit - Number(row.hit_count)), retryAfterSeconds };
    }
  };
}
