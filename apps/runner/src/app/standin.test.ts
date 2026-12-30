import { describe, expect, it } from "vitest";
import { givePorts } from "../sandbox/ports.ts";
import { answerFrom, startStandIn, valueFor } from "./standin.ts";

const document = {
  openapi: "3.1.0",
  servers: [{ url: "https://billing.example.com/v1" }],
  paths: {
    "/invoices/{id}": {
      get: {
        responses: {
          404: {},
          200: {
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/Invoice" },
              },
            },
          },
        },
      },
      delete: { responses: { 204: {} } },
    },
    "/invoices/latest": {
      get: {
        responses: {
          200: { content: { "application/json": { example: { id: "last" } } } },
        },
      },
    },
  },
  components: {
    schemas: {
      Invoice: {
        type: "object",
        properties: {
          id: { type: "string", format: "uuid" },
          total: { type: "integer", minimum: 5 },
          state: { enum: ["open", "paid"] },
          paid: { type: "boolean" },
          // It holds itself.
          copies: {
            type: "array",
            items: { $ref: "#/components/schemas/Invoice" },
          },
        },
      },
    },
  },
};

describe("a stand-in for a service", () => {
  it("answers with what the description says", () => {
    const answer = answerFrom(document, "GET", "/invoices/7?x=1");
    expect(answer).toMatchObject({ status: 200, type: "application/json" });
    expect(JSON.parse(answer.body)).toMatchObject({
      id: "00000000-0000-4000-8000-000000000001",
      total: 5,
      state: "open",
      paid: true,
      copies: [{ total: 5 }],
    });
  });

  it("takes the fixed address first, with and without the start of the server", () => {
    for (const path of ["/invoices/latest", "/v1/invoices/latest/"])
      expect(answerFrom(document, "GET", path).body).toBe('{"id":"last"}');
  });

  it("does not make up what is not described", () => {
    expect(answerFrom(document, "GET", "/orders").status).toBe(404);
    expect(answerFrom(document, "POST", "/invoices/7").status).toBe(405);
    expect(answerFrom(document, "DELETE", "/invoices/7")).toMatchObject({
      status: 204,
      body: "",
    });
    expect(answerFrom({}, "GET", "/__proto__").status).toBe(404);
    expect(valueFor({}, { $ref: "other.yaml#/A" })).toBeNull();
  });

  it("reads the older kind of description", () => {
    const old = {
      swagger: "2.0",
      basePath: "/api",
      paths: {
        "/a": {
          get: {
            responses: { 200: { schema: { type: "array", items: {} } } },
          },
        },
      },
    };
    expect(answerFrom(old, "GET", "/api/a").body).toBe("[null]");
  });

  it("listens until it is closed", async () => {
    const ports = await givePorts();
    const port = ports.ports[0] as number;
    const one = await startStandIn(document, port);
    try {
      const answer = await fetch(`http://localhost:${port}/invoices/latest`);
      expect(await answer.json()).toEqual({ id: "last" });
    } finally {
      await one.close();
      ports.giveBack();
    }
    await expect(fetch(`http://localhost:${port}/`)).rejects.toThrow();
  });
});
