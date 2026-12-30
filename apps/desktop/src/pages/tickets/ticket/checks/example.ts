// Made-up checks of one ticket, for the tests of the tab.
import type {
  CheckState,
  CheckWithProof,
  TicketChecks,
} from "@asmodeus/contracts";

const at = "2026-03-09T10:00:00Z";

export const check = (
  n: number,
  state: CheckState,
  part: Partial<CheckWithProof> = {},
): CheckWithProof => ({
  check: {
    id: `c${n}`,
    revision: 1,
    createdAt: at,
    updatedAt: at,
    number: `AC${n}`,
    ticketId: "t1",
    text: `Jar ${n} is sealed`,
    point: n,
    state,
  },
  from: {
    type: "requirements",
    documentId: "d2",
    version: 2,
    itemKind: "idea",
    itemId: "i7",
  },
  tests: [],
  proof: [],
  ...part,
});

export const example = (): TicketChecks => ({
  commits: [{ repositoryId: "repo1", commit: "0f9a1b2c3d" }],
  running: false,
  mayRunAgain: true,
  mayCheckByHand: true,
  byHandRoles: ["lead", "qa"],
  checks: [
    check(1, "passed", {
      tests: ["tests/jars/seal.spec.ts"],
      proof: [
        {
          from: "tests",
          outcome: "passed",
          at,
          log: "<script>alert(1)</script> 3 jars ‮sealed",
          note: "All passed in seal.spec.ts",
          pictures: [{ id: "j1.1", name: "shots/jar.png" }],
        },
        {
          from: "agent",
          outcome: "failed",
          at: "2026-03-08T10:00:00Z",
          note: "tests/jars/seal.spec.ts did not run.",
          pictures: [],
        },
      ],
    }),
    check(2, "failing", { tests: ["tests/jars/lid.spec.ts"] }),
    check(3, "written", { tests: ["tests/jars/label.spec.ts"] }),
    check(4, "not_written", { whyNoTest: "A person has to smell it." }),
    check(5, "passed_by_hand", {
      proof: [
        {
          from: "person",
          outcome: "passed",
          at,
          personId: "p1",
          note: "I opened <b>three</b> jars.",
          pictures: [],
        },
      ],
    }),
  ],
});
