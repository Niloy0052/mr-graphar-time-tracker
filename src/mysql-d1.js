import mysql from "mysql2/promise";

export function createMysqlD1(env = process.env) {
  const required = ["MYSQL_HOST", "MYSQL_DATABASE", "MYSQL_USER", "MYSQL_PASSWORD"];
  const missing = required.filter((key) => !env[key]);
  if (missing.length) throw new Error(`Missing database settings: ${missing.join(", ")}`);

  const pool = mysql.createPool({
    host: env.MYSQL_HOST,
    port: Number(env.MYSQL_PORT || 3306),
    database: env.MYSQL_DATABASE,
    user: env.MYSQL_USER,
    password: env.MYSQL_PASSWORD,
    waitForConnections: true,
    connectionLimit: Number(env.MYSQL_CONNECTION_LIMIT || 5),
    queueLimit: 0,
    charset: "utf8mb4",
    timezone: "Z",
    dateStrings: true,
    ssl: String(env.MYSQL_SSL || "").toLowerCase() === "true" ? {} : undefined,
  });

  return new MysqlD1Database(pool);
}

class MysqlD1Database {
  constructor(pool) { this.pool = pool; }

  prepare(sql) { return new MysqlD1Statement(this.pool, sql); }

  async batch(statements) {
    if (!statements.length) return [];
    const connection = await this.pool.getConnection();
    try {
      await connection.beginTransaction();
      const results = [];
      for (const statement of statements) results.push(await statement.execute(connection));
      await connection.commit();
      return results;
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
  }

  async close() { await this.pool.end(); }
}

class MysqlD1Statement {
  constructor(executor, sql, values = []) {
    this.executor = executor;
    this.sql = normalizeSql(sql);
    this.values = values;
  }

  bind(...values) { return new MysqlD1Statement(this.executor, this.sql, values); }

  async execute(executor = this.executor) {
    const [result] = await executor.execute(this.sql, this.values);
    if (Array.isArray(result)) return { results: result, success: true, meta: {} };
    return {
      success: true,
      meta: {
        changes: Number(result.affectedRows || 0),
        last_row_id: Number(result.insertId || 0),
      },
    };
  }

  async first() {
    const [rows] = await this.executor.execute(this.sql, this.values);
    return Array.isArray(rows) ? rows[0] || null : null;
  }

  async all() {
    const [rows] = await this.executor.execute(this.sql, this.values);
    return { results: Array.isArray(rows) ? rows : [], success: true, meta: {} };
  }

  async run() { return this.execute(); }
}

export function normalizeSql(value) {
  let sql = String(value).trim();
  sql = sql.replace(
    /ON CONFLICT\(date, member_id\) DO UPDATE SET data_json = excluded\.data_json, updated_at = excluded\.updated_at/gi,
    "ON DUPLICATE KEY UPDATE data_json = VALUES(data_json), updated_at = VALUES(updated_at)",
  );
  sql = sql.replace(
    /ON CONFLICT\(date\) DO UPDATE SET name = excluded\.name, day_type = excluded\.day_type,\s*start_time = excluded\.start_time, end_time = excluded\.end_time, check_in_cutoff = excluded\.check_in_cutoff,\s*created_by = excluded\.created_by, created_at = excluded\.created_at/gi,
    "ON DUPLICATE KEY UPDATE name = VALUES(name), day_type = VALUES(day_type), start_time = VALUES(start_time), end_time = VALUES(end_time), check_in_cutoff = VALUES(check_in_cutoff), created_by = VALUES(created_by), created_at = VALUES(created_at)",
  );
  sql = sql.replace(/datetime\(\?, '-45 seconds'\)/gi, "DATE_FORMAT(DATE_SUB(?, INTERVAL 45 SECOND), '%Y-%m-%dT%H:%i:%s.000Z')");
  sql = sql.replace(/datetime\(recorded_at\) < datetime\('now', '-180 days'\)/gi, "recorded_at < DATE_FORMAT(DATE_SUB(UTC_TIMESTAMP(), INTERVAL 180 DAY), '%Y-%m-%dT%H:%i:%s.000Z')");
  sql = sql.replace(/datetime\(requested_at\) < datetime\('now', '-7 days'\)/gi, "requested_at < DATE_FORMAT(DATE_SUB(UTC_TIMESTAMP(), INTERVAL 7 DAY), '%Y-%m-%dT%H:%i:%s.000Z')");
  sql = sql.replace(/datetime\(requested_at\) < datetime\('now', '-30 days'\)/gi, "requested_at < DATE_FORMAT(DATE_SUB(UTC_TIMESTAMP(), INTERVAL 30 DAY), '%Y-%m-%dT%H:%i:%s.000Z')");
  sql = sql.replace(/datetime\(due_at\) < datetime\('now'\)/gi, "due_at < DATE_FORMAT(UTC_TIMESTAMP(), '%Y-%m-%dT%H:%i:%s.000Z')");
  sql = sql.replace(/resolved_at = datetime\('now'\)/gi, "resolved_at = DATE_FORMAT(UTC_TIMESTAMP(), '%Y-%m-%dT%H:%i:%s.000Z')");
  return sql;
}
