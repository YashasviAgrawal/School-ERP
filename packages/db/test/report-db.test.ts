import { describe, expect, it } from "vitest";
import { createReportDb } from "../src/report";
import { connect, reportUrl } from "./helpers";

describe("the report connection", () => {
  it("lives through the server closing an idle connection", async () => {
    const lost: string[] = [];
    const report = createReportDb(reportUrl(), { max: 1, onError: (e) => lost.push(e.message) });
    try {
      const [{ pid }] = await report.query<{ pid: number }>("select pg_backend_pid() as pid");

      // what a database restart or failover does to the idle connection
      const other = await connect(reportUrl());
      await other.query("select pg_terminate_backend($1)", [pid]);
      await other.end();
      await new Promise((r) => setTimeout(r, 200));

      expect(lost.length).toBe(1);
      const [again] = await report.query<{ pid: number }>("select pg_backend_pid() as pid");
      expect(again.pid).not.toBe(pid);
    } finally {
      await report.end();
    }
  });
});
