// @ts-check
// T3 de V&V: acesso ao banco de testes E2E só para PREPARAR o cenário (fixture).
// Os testes em si usam apenas o navegador e HTTP, como um usuário faria.
import { Client } from 'pg';

const connect = async () => {
  const client = new Client({
    host: process.env.DATABASE_HOST,
    port: Number(process.env.DATABASE_PORT),
    user: process.env.DATABASE_USERNAME,
    password: process.env.DATABASE_PASSWORD,
    database: `${process.env.DATABASE_NAME}_test`
  });
  await client.connect();
  return client;
};

/** Remove pedidos de licença e licenças, para a jornada começar sempre do mesmo estado. */
export async function resetLeaveRequests() {
  const client = await connect();
  try {
    await client.query('DELETE FROM "notification" WHERE "leaveRequestId" IS NOT NULL');
    await client.query('DELETE FROM "leave"');
    await client.query('DELETE FROM "leave_request"');
  } finally {
    await client.end();
  }
}
