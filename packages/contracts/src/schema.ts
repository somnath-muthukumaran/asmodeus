// Test helper: validates values against the schemas in openapi.yaml.
import { readFileSync } from "node:fs";
import { Ajv } from "ajv";
import { parse } from "yaml";

const api = parse(
  readFileSync(new URL("../openapi.yaml", import.meta.url), "utf8"),
);

const ajv = new Ajv({ strict: false, validateFormats: false });
ajv.addSchema({ components: api.components }, "api");

export function validator(name: string) {
  const validate = ajv.getSchema(`api#/components/schemas/${name}`);
  if (!validate) throw new Error(`No schema ${name}`);
  return validate;
}
