import { createConnection } from 'mysql2/promise'

export interface RegistrySchemaReader {
  inspect(): Promise<{ table: string; column: string; type: string; nullable: string; key: string }[]>
}

export class MysqlRegistrySchema implements RegistrySchemaReader {
  async inspect() {
    const url = process.env.MYSQL_URL ?? process.env.DATABASE_URL
    const host = process.env.MYSQL_HOST ?? process.env.DB_HOST
    const user = process.env.MYSQL_USER ?? process.env.DB_USER
    const database = process.env.MYSQL_DATABASE ?? process.env.DB_NAME ?? process.env.DB_DATABASE
    if (!url && !(host && user && database)) throw new Error('unconfigured')
    const local = ['localhost','127.0.0.1','::1'].includes(url ? new URL(url).hostname : host!)
    const connection = await createConnection(url ? { uri:url, connectTimeout:5000, ssl:local ? undefined : { rejectUnauthorized:true } } : {
      host, user, database, port:Number(process.env.MYSQL_PORT ?? process.env.DB_PORT ?? 3306),
      password:process.env.MYSQL_PASSWORD ?? process.env.DB_PASSWORD, connectTimeout:5000,
      ssl:local ? undefined : { rejectUnauthorized:true },
    })
    try {
      await connection.query('START TRANSACTION READ ONLY')
      const [rows] = await connection.query<import('mysql2').RowDataPacket[]>(`
        SELECT TABLE_NAME AS \`table\`, COLUMN_NAME AS \`column\`, COLUMN_TYPE AS type,
               IS_NULLABLE AS nullable, COLUMN_KEY AS \`key\`
        FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE()
        ORDER BY TABLE_NAME, ORDINAL_POSITION
      `)
      return rows.map(row => ({ table:row.table, column:row.column, type:row.type, nullable:row.nullable, key:row.key }))
    } finally {
      await connection.rollback().finally(() => connection.end())
    }
  }
}
