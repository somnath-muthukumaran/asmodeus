// Stands for a runner that is killed while an app is running.
import { createApps } from "../run.ts";

const [, , data, toolchains, asked] = process.argv;
const apps = createApps({
  data: data as string,
  env: process.env,
  toolchains: (toolchains as string).split(":"),
});
await apps.open(JSON.parse(asked as string));
console.log("open");
setInterval(() => {}, 1000);
