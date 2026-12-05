import { AsyncLocalStorage } from "node:async_hooks";

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const validIds = (values) => [...new Set((Array.isArray(values) ? values : []).filter((value) => typeof value === "string" && uuid.test(value)))];

function nestedClient(client, savepoint) {
  let released = false;
  return {
    async query(statement, values) {
      if (released) throw new Error("TRANSACTION_CLIENT_RELEASED");
      if (typeof statement === "string") {
        const command = statement.trim().replace(/;$/, "").toUpperCase();
        if (command === "BEGIN" || command === "START TRANSACTION") return client.query(`SAVEPOINT ${savepoint}`);
        if (command === "COMMIT") return client.query(`RELEASE SAVEPOINT ${savepoint}`);
        if (command === "ROLLBACK") {
          await client.query(`ROLLBACK TO SAVEPOINT ${savepoint}`);
          return client.query(`RELEASE SAVEPOINT ${savepoint}`);
        }
      }
      return client.query(statement, values);
    },
    release() { released = true; }
  };
}

/**
 * Propagates trusted principal context through one transaction and one checked-out
 * PostgreSQL connection. Repository-local transactions become savepoints so they
 * cannot accidentally commit the request transaction or leak identity to the pool.
 */
export function createDatabaseContext(pool) {
  if (!pool || typeof pool.query !== "function" || typeof pool.connect !== "function") {
    throw new TypeError("A PostgreSQL pool is required.");
  }
  const storage = new AsyncLocalStorage();
  let savepointSequence = 0;

  async function run(principal, operation) {
    if (!principal || typeof operation !== "function") throw new TypeError("A verified principal and operation are required.");
    if (storage.getStore()) return operation();
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const actorType = principal.type === "STAFF" ? "STAFF" : principal.type === "STUDENT" ? "STUDENT" : "SERVICE";
      const actorId = actorType === "STAFF" ? principal.staffId : actorType === "STUDENT" ? principal.studentId : null;
      if (actorType !== "SERVICE" && (typeof actorId !== "string" || !uuid.test(actorId))) {
        throw Object.assign(new Error("INVALID_AUTHENTICATED_PRINCIPAL"), { code: "INVALID_AUTHENTICATED_PRINCIPAL" });
      }
      const assignments = actorType === "STAFF" && Array.isArray(principal.assignments) ? principal.assignments : [];
      const colleges = validIds(assignments.map((assignment) => assignment?.collegeId));
      const departments = validIds(assignments.map((assignment) => assignment?.departmentId));
      const globalAccess = assignments.some((assignment) => assignment?.collegeId == null && assignment?.departmentId == null);
      await client.query(
        "SELECT set_config('app.actor_type', $1, true), set_config('app.actor_id', $2, true), set_config('app.staff_college_ids', $3, true), set_config('app.staff_department_ids', $4, true), set_config('app.staff_global_access', $5, true)",
        [actorType, actorId ?? "", JSON.stringify(colleges), JSON.stringify(departments), globalAccess ? "true" : "false"]
      );
      const result = await storage.run({ client, principal }, operation);
      await client.query("COMMIT");
      return result;
    } catch (error) {
      try { await client.query("ROLLBACK"); } catch { /* preserve original failure */ }
      throw error;
    } finally {
      client.release();
    }
  }

  const contextualPool = {
    query(statement, values) {
      const context = storage.getStore();
      return context ? context.client.query(statement, values) : pool.query(statement, values);
    },
    async connect() {
      const context = storage.getStore();
      if (!context) return pool.connect();
      const savepoint = `elrazi_nested_${++savepointSequence}`;
      await context.client.query(`SAVEPOINT ${savepoint}`);
      return nestedClient(context.client, savepoint);
    },
    get totalCount() { return pool.totalCount; },
    get idleCount() { return pool.idleCount; },
    get waitingCount() { return pool.waitingCount; }
  };

  return Object.freeze({ pool: contextualPool, run });
}
