import { Card } from "./Card.tsx";
import { Facts } from "./Facts.tsx";
import type { Ctx } from "./types.ts";

/** The kinds that need no more than their facts. */
export function Plain({ ctx }: { ctx: Ctx }) {
  return <Card ctx={ctx} body={{ show: <Facts ctx={ctx} /> }} />;
}
