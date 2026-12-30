/**
 * One Postgres client per MCP request.
 *
 * A Worker isolate is reused, and `pg` holds a TCP socket, so a client built
 * at module scope would be shared by unrelated callers and would grow stale
 * between requests. The handler factory runs once per request, so the client
 * lives exactly as long as the MCP exchange that uses it.
 *
 * The client is lazy: a request that never calls a sales tool (an auth
 * failure, a tool list, a health check) never opens a connection at all.
 */

import pg from "pg";

export type DatabaseRow = pg.QueryResultRow;

/** A failure the model can recover from, without seeing connection details. */
export class DatabaseUnavailableError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = "DatabaseUnavailableError";
  }
}

export class RequestDatabase {
  readonly #connectionString: string;
  readonly #dropPrivileges: boolean;
  #client: pg.Client | undefined;
  #closed = false;

  /**
   * @param dropPrivileges  When true (the default), the connection drops to
   *   `stockroom_connector` after connecting so RLS policies are enforced.
   *   Pass false for administrative work (migrations, test seeding) that
   *   needs the owner role.
   */
  constructor(connectionString: string, dropPrivileges = true) {
    this.#connectionString = connectionString;
    this.#dropPrivileges = dropPrivileges;
  }

  /** True when the Worker has a database URL at all. */
  get configured(): boolean {
    return this.#connectionString.trim().length > 0;
  }

  /**
   * Runs one parameterised query. Values are always passed separately, never
   * interpolated into the SQL, so caller-supplied text cannot change the
   * statement.
   */
  async query<T extends DatabaseRow = DatabaseRow>(
    text: string,
    values: readonly unknown[] = [],
  ): Promise<pg.QueryResult<T>> {
    const client = await this.#connect();
    return client.query<T>(text, values as unknown[]);
  }

  async #connect(): Promise<pg.Client> {
    if (this.#closed) {
      throw new DatabaseUnavailableError(
        "The database connection for this request has already closed.",
      );
    }

    if (this.#client !== undefined) return this.#client;

    if (!this.configured) {
      throw new DatabaseUnavailableError(
        "The business database is not configured for this server.",
      );
    }

    const client = new pg.Client({ connectionString: this.#connectionString });

    // A socket error can arrive after a query has settled. Logging the
    // message and code is enough to diagnose it; the connection string and
    // its credentials never reach the logs.
    client.on("error", (error: Error & { code?: string }) => {
      if (this.#closed) return;
      console.error("Business database connection error", { code: error.code });
    });

    this.#client = client;

    try {
      await client.connect();
    } catch (error) {
      this.#client = undefined;
      await client.end().catch(() => {});
      throw new DatabaseUnavailableError(
        "The business database could not be reached.",
        { cause: error },
      );
    }

    return client;
  }

  /**
   * Runs a callback inside a transaction with the tenant context set.
   *
   * Every business query goes through this so the RLS policies see the
   * right org_id. The setting is transaction-local (`true` = local), so it
   * vanishes when the transaction ends and cannot leak to another caller.
   */
  async forTenant<T>(orgId: string, fn: (db: RequestDatabase) => Promise<T>): Promise<T> {
    await this.query("BEGIN");
    try {
      if (this.#dropPrivileges) {
        // Role changes stay inside this transaction and cannot survive a
        // pooled connection being reused by another request.
        await this.query("SET LOCAL ROLE stockroom_connector");
      }
      await this.query("SELECT set_config('app.tenant_id', $1, true)", [orgId]);
      const result = await fn(this);
      await this.query("COMMIT");
      return result;
    } catch (error) {
      await this.query("ROLLBACK").catch(() => {});
      throw error;
    }
  }

  /** Idempotent, and never throws: closing must not mask a tool result. */
  async close(): Promise<void> {
    this.#closed = true;
    const client = this.#client;
    this.#client = undefined;
    if (client === undefined) return;
    try {
      // End any transaction left by an interrupted request before resetting
      // session state; RESET ROLE cannot run in an aborted transaction.
      await client.query("ROLLBACK").catch(() => {});
      // One round trip keeps pooler cleanup cheap while clearing both role
      // and session settings before this connection is returned.
      await client.query("RESET ROLE; RESET ALL").catch(() => {});
    } finally {
      await client.end().catch((error: unknown) => {
        const message = error instanceof Error ? error.message : String(error);
        console.error("Business database close failed", { message });
      });
    }
  }
}
