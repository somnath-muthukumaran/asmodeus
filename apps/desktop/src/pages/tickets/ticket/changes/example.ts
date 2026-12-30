// A made-up change of one ticket, for the tests of the tab.
import type {
  ChangedFile,
  ChangesOfJob,
  Checkpoint,
  TicketChanges,
} from "@asmodeus/contracts";

export const changed = (
  path: string,
  part: Partial<ChangedFile> = {},
): ChangedFile => ({
  path,
  how: "changed",
  added: 2,
  deleted: 1,
  generated: false,
  binary: false,
  ...part,
});

export const point = (
  jobId: string,
  number: number,
  files: ChangedFile[],
): Checkpoint => ({
  id: `${jobId}-c${number}`,
  jobId,
  number,
  at: "2026-03-09T10:00:00Z",
  repositoryId: "repo1",
  commit: "0f9a1b2c3d",
  files,
});

export const job = (
  jobId: string,
  files: ChangedFile[],
  part: Partial<ChangesOfJob> = {},
): ChangesOfJob => ({
  jobId,
  repositoryId: "repo1",
  taskNumber: "GA-1-BE.T1",
  part: "BE",
  state: "finished",
  done: ["Refunds remember what was paid back."],
  checkpoints: [point(jobId, 1, files)],
  ...part,
});

export const nothingSaid = {
  comments: [],
  ruleChanges: [],
  newPackages: [],
  notChecked: [],
  mayRemark: false,
  mayChangeRules: false,
};

export const example = (): TicketChanges => ({
  ...nothingSaid,
  state: "writing",
  summary: {
    lines: ["Support can refund part of a payment."],
    at: "2026-03-09T10:00:00Z",
    outOfDate: true,
  },
  findings: [
    {
      id: "f1",
      finding: {
        text: "Two refunds in service.ts could both pass `amount > rest`.",
        place: "src/refunds/service.ts:2",
        howToSee: "Run src/refunds/twice.sh",
        blocks: true,
      },
      path: "src/refunds/service.ts",
      line: 2,
    },
    {
      id: "f2",
      finding: { text: "The currency may be wrong.", blocks: false },
    },
  ],
  jobs: [
    job(
      "j1",
      [
        changed("db/migrations/0042_refunds.sql", { how: "added" }),
        changed("src/refunds/service.ts"),
      ],
      { done: ["The table in 0042_refunds.sql is new."] },
    ),
    job("j2", [changed("web/api.gen.ts", { generated: true })], {
      repositoryId: "repo2",
      taskNumber: "GA-1-FE.T2",
      part: "FE",
      state: "working",
      checkpoints: [
        point("j2", 1, [changed("web/api.gen.ts", { generated: true })]),
        point("j2", 2, [changed("web/api.gen.ts", { generated: true })]),
      ],
      done: ["The form asks for the amount."],
    }),
  ],
  protected: [
    {
      repositoryId: "repo1",
      path: "db/migrations/0042_refunds.sql",
      mayApprove: ["lead", "admin"],
    },
  ],
});

export const patch = `@@ -1,3 +1,4 @@
 first
-second old
+second new
+<img src=x onerror=alert(1)>
 third
@@ -20,1 +21,1 @@
-left ‮ right
+left right
`;
