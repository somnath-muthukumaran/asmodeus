// Makes the folder of a new product: with the starter for web apps, or nearly
// empty for the agents. Only code, no model. The first commit stays here.
import {
  cp,
  lstat,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  realpath,
  rename,
  rm,
  writeFile,
} from "node:fs/promises";
import { homedir } from "node:os";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { ProductToMake } from "@asmodeus/contracts";
import type { Computer } from "../computer.ts";
import { missingFor } from "./needs.ts";
import { Problem } from "./read.ts";
import { beginGit } from "./save.ts";

const starter = fileURLToPath(new URL("../../starters/web", import.meta.url));

/** A name for packages, from the name of the product. */
const packageName = (name: string) =>
  name
    .normalize("NFKD")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60) || "product";

/** The name inside lines of Markdown, where it must not begin anything. */
const inText = (words: string) =>
  words.replace(/\s+/g, " ").replace(/[\\`*_[\]<>#|]/g, "\\$&");

async function copyStarter(folder: string, { name, about }: ProductToMake) {
  await cp(starter, folder, {
    recursive: true,
    // What somebody left there while trying it out.
    filter: (path) =>
      !["node_modules", ".next", "next-env.d.ts"].includes(basename(path)),
  });
  const change = async (path: string, to: (text: string) => string) => {
    const at = join(folder, path);
    await writeFile(at, to(await readFile(at, "utf8")));
  };
  const own = packageName(name);
  for (const path of ["package.json", "package-lock.json"])
    await change(path, (text) => text.replaceAll('"new-product"', `"${own}"`));
  await change("lib/product.ts", (text) =>
    text.replace('"New product"', () => JSON.stringify(name)),
  );
  await change("README.md", (text) =>
    text.replace(
      "# New product",
      () => `# ${inText(name)}\n\n${inText(about)}`,
    ),
  );
}

const exists = (path: string) => lstat(path).catch(() => undefined);

/** Gives the folder. Nothing is there when it fails. */
export async function makeProduct(
  from: string,
  product: ProductToMake,
  options: { computer: Computer; env: NodeJS.ProcessEnv; home?: string },
): Promise<string> {
  const { computer, env } = options;
  const home = options.home ?? env.HOME ?? homedir();
  const place = from.trim().replace(/^~\//, `${home}/`).replace(/\/+$/, "");
  if (!place.startsWith("/") || place === home)
    throw new Problem("Name a new folder, such as ~/code/shop.");
  // It may have changed since the suggestion.
  const missing = await missingFor(product, computer, env);
  if (missing.length)
    throw new Problem(
      `${missing.map((one) => one.name).join(" and ")} is not on this computer. ${
        missing
          .flatMap((one) =>
            one.command ? [`Install it with: ${one.command}`] : [],
          )
          .join(" ") || "Start it, then try again."
      }`,
    );
  const there = await exists(place);
  if (there && !there.isDirectory())
    throw new Problem("There is a file with this name. Choose another folder.");
  // The Finder leaves one in each folder that it showed.
  const left = there ? await readdir(place) : [];
  if (left.some((name) => name !== ".DS_Store"))
    throw new Problem(
      "There is something in this folder already. Choose another one, or connect it as code that you have.",
    );
  const above = dirname(place);
  try {
    await mkdir(above, { recursive: true });
  } catch {
    throw new Problem("The folder cannot be made there. Choose another one.");
  }
  for (let up = await realpath(above); up !== "/"; up = dirname(up))
    if (await exists(join(up, ".git")))
      throw new Problem(
        `This folder would be a part of the repository in “${up}”. Choose another one.`,
      );
  const made = await mkdtemp(join(above, `.${basename(place)}-`)).catch(() => {
    throw new Problem("The folder cannot be made there. Choose another one.");
  });
  try {
    const folder = join(made, "product");
    await mkdir(folder);
    if (product.starter) await copyStarter(folder, product);
    else
      await writeFile(
        join(folder, "README.md"),
        `# ${inText(product.name)}\n\n${inText(product.about)}\n`,
      );
    await beginGit(folder);
    if (left.length) await rm(join(place, ".DS_Store"), { force: true });
    // In one step, so that half a product is never there.
    await rename(folder, place);
  } finally {
    await rm(made, { recursive: true, force: true });
  }
  return place;
}
