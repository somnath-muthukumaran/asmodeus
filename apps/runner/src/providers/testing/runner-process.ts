// A runner of its own, for the test that kills it: starts a run with a long
// command and says which processes it has.
import { join } from "node:path";
import { below } from "../processes.ts";
import { startRun } from "../run.ts";
import { createWorld, modelOf, pidFrom } from "./harness.ts";

const world = await createWorld("pretend");
const place = await world.newPlace();
world.model.script = "sleep 60 & echo $! > child.pid; sleep 60";
await startRun(world.around, {
  tool: "claude",
  model: modelOf("claude"),
  size: "small",
  ...place,
  text: "take long",
});
await pidFrom(join(place.folder, "child.pid"));
process.stdout.write(`${JSON.stringify(below([process.pid]))}\n`);
