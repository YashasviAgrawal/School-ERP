import { randomUUID } from "node:crypto";
import { Client } from "pg";
import { appUrl, backupUrl, ownerUrl, reportUrl } from "../scripts/urls";

export { appUrl, backupUrl, ownerUrl, reportUrl };

export async function connect(url: string) {
  const c = new Client({ connectionString: url });
  await c.connect();
  return c;
}

/** Two throwaway schools (created as the owner, removed afterwards). */
export async function twoSchools() {
  const owner = await connect(ownerUrl());
  const tag = randomUUID().slice(0, 8).toUpperCase();
  const make = async (name: string) => {
    const id = randomUUID();
    await owner.query("insert into schools (id, code, slug, name, updated_at) values ($1, $2, $3, $4, now())", [
      id,
      `T${name}${tag}`,
      `t-${name.toLowerCase()}-${tag.toLowerCase()}`,
      `Test ${name} ${tag}`,
    ]);
    return id;
  };
  const a = await make("A");
  const b = await make("B");
  return {
    a,
    b,
    async cleanup() {
      await owner.query("delete from schools where id = any($1)", [[a, b]]);
      await owner.end();
    },
  };
}
