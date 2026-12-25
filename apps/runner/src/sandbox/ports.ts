// Each run gets a few fixed ports for the servers of its tests, and no other.
import { createServer } from "node:net";

const first = 47400;
const last = 47899;
export const portsForRun = 5;
const taken = new Set<number>();

const isFree = (port: number) =>
  new Promise<boolean>((done) => {
    const server = createServer();
    server.once("error", () => done(false));
    server.listen(port, "127.0.0.1", () => server.close(() => done(true)));
  });

export async function givePorts(count = portsForRun) {
  const ports: number[] = [];
  for (let port = first; port <= last && ports.length < count; port++) {
    if (taken.has(port)) continue;
    taken.add(port);
    if (await isFree(port)) ports.push(port);
    else taken.delete(port);
  }
  const giveBack = () => {
    for (const port of ports) taken.delete(port);
  };
  if (ports.length < count) {
    giveBack();
    throw new Error("There are no free ports for tests on this computer.");
  }
  return { ports, giveBack };
}
