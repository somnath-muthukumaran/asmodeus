// Moves a run to another model or coding tool of the person who has it.
import type {
  CommandAnswer,
  HandOffChoices,
  HandOffModel,
  RunRow,
} from "@asmodeus/contracts";
import { Button, Menu } from "@asmodeus/ui";
import { useLoaded, useSession } from "../../../lib/session.ts";
import { useParts } from "../../../parts/context.ts";
import { useTechnical } from "../../../parts/technical.tsx";
import { modelName, providerName } from "../rows.ts";

function noteOf(one: HandOffModel, now: HandOffChoices["now"]) {
  if (one.provider === now?.provider && one.model === now.model)
    return "It works with this now";
  if (one.usedUp) return "Its plan is used up at the moment";
  return one.smaller ? "Smaller than this work was planned with" : undefined;
}

export function HandOff({
  run,
  name,
  checkpoint,
  reload,
}: {
  run: RunRow;
  name: string;
  checkpoint: number | undefined;
  reload: () => void;
}) {
  const { ask, done } = useParts();
  const { outbox } = useSession();
  const [technical] = useTechnical();
  const nameOf = (one: HandOffModel) =>
    `${providerName(one.provider)} · ${modelName(one.model, technical)}`;
  const { data, error } = useLoaded<HandOffChoices>(
    `/jobs/${run.jobId}/hand-off`,
    ["job", "person", "organisation"],
  );
  const choices = data?.models ?? [];
  const now = data?.now;
  const stays = (one: HandOffModel) =>
    !!data?.keepsConversation && one.provider === now?.provider;

  const choose = (one: HandOffModel) => {
    const same = stays(one);
    const after = same
      ? "It goes on after the step in progress. The files, the briefing and the whole conversation move along."
      : `${data?.keepsConversation ? "It goes on after the step in progress." : checkpoint ? `It goes on from checkpoint ${checkpoint}.` : "It goes on from the files as they are."} The files, the briefing and a summary with the open steps move along. The conversation itself stays behind.`;
    ask({
      title: `Hand ${name} to ${nameOf(one)}?`,
      text: `${after} ${providerName(one.provider)} works with your own sign-in.${
        one.smaller ? " This model is smaller, and may need more tries." : ""
      }`,
      confirmLabel: "Hand off",
      run: async () => {
        await outbox.command<CommandAnswer>(
          "/commands/hand-off",
          {
            jobId: run.jobId,
            choice: { provider: one.provider, model: one.model },
          },
          `Handing ${name} to ${nameOf(one)}`,
        );
        reload();
        done(
          `${name} goes to ${nameOf(one)}${data?.keepsConversation ? " after the step in progress" : ""}.`,
        );
      },
    });
  };

  if (!data || choices.length === 0) {
    return (
      <Button
        disabled
        title={
          error ??
          (data
            ? "No other model is ready on your computer."
            : "Looking for the models on your computer.")
        }
      >
        Hand off
      </Button>
    );
  }
  const sorted = [...choices].sort(
    (a, b) => Number(stays(b)) - Number(stays(a)),
  );
  return (
    <Menu
      trigger={<Button>Hand off</Button>}
      items={sorted.map((one) => {
        const note = noteOf(one, now);
        const isNow = one.provider === now?.provider && one.model === now.model;
        return {
          label: nameOf(one),
          group: stays(one)
            ? "Same provider. The conversation goes along"
            : data.keepsConversation
              ? "Another provider. It starts from a summary"
              : "It starts from a summary",
          ...(note && { note }),
          disabled: isNow || !!one.usedUp,
          onSelect: () => choose(one),
        };
      })}
    />
  );
}
