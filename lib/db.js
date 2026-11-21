import { createPool } from 'mysql2/promise'

let pool

export function database() {
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is required')
  if (pool) return pool
  pool = createPool({
    uri: process.env.DATABASE_URL,
    connectionLimit: 10,
    queueLimit: 1000,
    connectTimeout: 5000,
    dateStrings: true,
  })
  // Every connection works in UTC, whatever the database server's own time zone is. The app reads all date-times as
  // UTC (lib/date-format.js formatDateTime). TIMESTAMP columns filled by the database clock (bookings.created_at and
  // others with DEFAULT CURRENT_TIMESTAMP) come back in the session's zone, so on a server set to Thai time they read
  // 7 hours ahead; this happened on Production. Those values are stored as real moments, so existing rows read
  // correctly once the session is UTC. Attached once, when the pool is made; queued before any other query on each
  // new connection.
  pool.on('connection', connection => connection.query("SET time_zone = '+00:00'"))
  return pool
}

export async function transaction(work) {
  const connection = await database().getConnection()
  try {
    await connection.query('SET TRANSACTION ISOLATION LEVEL READ COMMITTED')
    await connection.beginTransaction()
    const result = await work(connection)
    await connection.commit()
    return result
  } catch (error) {
    await connection.rollback()
    throw error
  } finally {
    connection.release()
  }
}
