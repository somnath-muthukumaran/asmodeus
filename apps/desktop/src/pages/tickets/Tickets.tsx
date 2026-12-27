import { EmptyState, PageHead } from "@asmodeus/ui";
import { useParts } from "../../parts/context.ts";

export function Tickets() {
  const { back } = useParts();
  return (
    <>
      <PageHead title="Tickets" {...(back && { back })} />
      <EmptyState title="This page is not built yet." />
    </>
  );
}
