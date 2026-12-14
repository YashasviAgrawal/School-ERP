import { randomUUID } from "node:crypto";
import { Client } from "pg";

export const ownerUrl = () => process.env.DATABASE_OWNER_URL ?? "postgresql://erp_owner:erp_owner_dev@localhost:5432/erp";

/** Two throwaway schools and a platform user, made as the owner and removed afterwards. */
export async function fixtures() {
  const owner = new Client({ connectionString: ownerUrl() });
  await owner.connect();
  const tag = randomUUID().slice(0, 8);
  const school = async (n: string) => {
    const id = randomUUID();
    await owner.query("insert into schools (id, code, slug, name, updated_at) values ($1, $2, $3, $4, now())", [id, `T${n}${tag}`.toUpperCase(), `t-${n}-${tag}`, `Test ${n}`]);
    return id;
  };
  const a = await school("a");
  const b = await school("b");
  const platformUser = randomUUID();
  await owner.query("insert into platform_users (id, email, name, password_hash, updated_at) values ($1, $2, 'Test Support', 'x', now())", [platformUser, `support-${tag}@test.local`]);
  return {
    a,
    b,
    platformUser,
    async cleanup() {
      await owner.query("delete from schools where id = any($1)", [[a, b]]);
      await owner.query("delete from platform_users where id = $1", [platformUser]);
      await owner.end();
    },
  };
}
