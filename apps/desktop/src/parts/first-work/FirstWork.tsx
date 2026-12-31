// Before the first agent begins in an app, a person sees which tool and model
// will work and what it may cost, and says yes. The server gives out nothing
// before that; here the person is asked at the moment they start something.
import {
  type AgreeFirstWork,
  type FirstWork,
  type ModelSize,
  may,
} from "@asmodeus/contracts";
import { Button, Dialog, PageState, PickMenu } from "@asmodeus/ui";
import { useCallback, useEffect, useState } from "react";
import { ApiError } from "../../app/api.ts";
import { whoCan } from "../../app/words.ts";
import { useLoaded, useSession } from "../../lib/session.ts";
import { modelName, providerName } from "../../pages/running/rows.ts";
import { useStep } from "../../pages/setup/steps.ts";
import { useApps } from "../apps.ts";
import { plain } from "../asking.tsx";
import { useParts } from "../context.ts";
import { dollars } from "../decision/money.ts";
import { useTechnical } from "../technical.tsx";
import styles from "./FirstWork.module.css";

type Asked = {
  appId: string;
  first: FirstWork;
  answer: (yes: boolean) => void;
};

/** What the server says to a question that came before the yes. */
export const sayYesFirst = "Say yes first to what will work in this app.";

/**
 * `ready` is awaited before anything that starts work in an app or asks a model
 * something. It says no when the person wants to wait. Who may not say yes is
 * not held up; `show` lets them see what would work. `dialog` has to be
 * rendered.
 */
export function useFirstWork() {
  const { me } = useParts();
  const { api, connection } = useSession();
  const [asked, setAsked] = useState<Asked>();
  const starts = may(me, "start", "on");
  // What waits for the connection is sent later, and waits at the server.
  const offline = connection.wait !== undefined;

  const ready = useCallback(
    async (
      appId: string | undefined,
      { show = false } = {},
    ): Promise<boolean> => {
      if (!appId || offline || (!starts && !show)) return true;
      let first: FirstWork;
      try {
        first = await api.request<FirstWork>(`/apps/${appId}/first-work`);
      } catch {
        return true;
      }
      if (!first?.needed) return true;
      return new Promise((answer) => setAsked({ appId, first, answer }));
    },
    [api, starts, offline],
  );

  return {
    ready,
    dialog: asked && (
      <Ask
        {...asked}
        onEnd={(yes) => {
          setAsked(undefined);
          asked.answer(yes);
        }}
      />
    ),
  };
}

/** The line under an item whose work waits only for this yes. */
export function WaitsForYes({
  appId,
  name,
  onYes,
}: {
  appId: string;
  /** Of the app, when several are on the page. */
  name?: string | undefined;
  onYes?: () => void;
}) {
  const { me } = useParts();
  const { data, reload } = useLoaded<FirstWork>(`/apps/${appId}/first-work`, [
    "app",
  ]);
  const first = useFirstWork();
  if (!data?.needed) return null;
  return (
    <>
      <PageState
        kind="view_only"
        title={`Waits for your yes to tool and model${name ? ` in ${name}` : ""}`}
        text="No agent begins before that."
        action={
          <Button
            onClick={() =>
              void first.ready(appId, { show: true }).then((yes) => {
                if (!yes) return;
                reload();
                onYes?.();
              })
            }
          >
            {may(me, "start", "on")
              ? "Look and say yes"
              : "See what would work"}
          </Button>
        }
      />
      {first.dialog}
    </>
  );
}

const sizes: { size: ModelSize; label: string }[] = [
  { size: "small", label: "Small work" },
  { size: "standard", label: "Normal work" },
  { size: "strong", label: "Hard work" },
];

export type Picked = Partial<
  Record<ModelSize, { provider: string; model: string }>
>;

export const named = (first: FirstWork): Picked =>
  Object.fromEntries(
    first.work.map(({ size, provider, model }) => [size, { provider, model }]),
  );

const keyOf = (choice: { provider: string; model: string }) =>
  `${choice.provider}\n${choice.model}`;

const wordOf = (
  { provider, model }: { provider: string; model: string },
  technical: boolean,
) => `${providerName(provider)} · ${modelName(model, technical)}`;

/** Another tool that also reads the hardest work of the one that writes it. */
export const readerOf = (tools: FirstWork["tools"], picked: Picked) =>
  tools.find((tool) => tool.provider === picked.strong?.provider)?.reader;

/** What works on small, normal and hard work, to look at or to choose. */
export function Models({
  tools,
  picked,
  onPick,
}: {
  tools: FirstWork["tools"];
  picked: Picked;
  /** Left out for who may only look. */
  onPick?: (picked: Picked) => void;
}) {
  const [technical] = useTechnical();
  const options = tools.flatMap(({ provider, models }) =>
    models.map((model) => ({
      value: keyOf({ provider, model }),
      label: wordOf({ provider, model }, technical),
    })),
  );
  const reader = readerOf(tools, picked);
  return (
    <>
      {sizes.map(({ size, label }) => {
        const chosen = picked[size];
        const now = chosen && wordOf(chosen, technical);
        return (
          <div key={size} className={styles.row}>
            <span>{label}</span>
            {!onPick ? (
              <span>{now ?? "Nothing yet"}</span>
            ) : (
              <PickMenu
                title={`Tool and model for ${label.toLowerCase()}`}
                options={options}
                value={chosen && keyOf(chosen)}
                onPick={(value) => {
                  const [provider = "", model = ""] = value.split("\n");
                  onPick({ ...picked, [size]: { provider, model } });
                }}
                trigger={
                  <Button aria-label={`${label}: ${now ?? "choose"}`}>
                    {now ?? "Choose"}
                  </Button>
                }
              />
            )}
          </div>
        );
      })}
      {reader && (
        <p>
          Hard work is also read by {providerName(reader.provider)} with{" "}
          {modelName(reader.model, technical)}.
        </p>
      )}
    </>
  );
}

function Ask({
  appId,
  first: before,
  onEnd,
}: {
  appId: string;
  first: FirstWork;
  onEnd: (yes: boolean) => void;
}) {
  const { me, go } = useParts();
  const { api } = useSession();
  const { appOf } = useApps();
  const [technical] = useTechnical();
  const [, openStep] = useStep(me);
  const [first, setFirst] = useState(before);
  const [picked, setPicked] = useState(() => named(before));
  const [busy, setBusy] = useState(false);
  const [refused, setRefused] = useState<string>();
  const [pricing, setPricing] = useState(false);

  // Nothing is chosen by pressing Enter at once.
  const notNow = useCallback((button: HTMLButtonElement | null) => {
    if (button) setTimeout(() => button.focus());
  }, []);

  const word = (choice: { provider: string; model: string }) =>
    wordOf(choice, technical);

  const same = (size: ModelSize) => {
    const chosen = picked[size];
    const server = first.work.find((one) => one.size === size);
    return !!chosen && !!server && keyOf(chosen) === keyOf(server);
  };
  const unchanged = sizes.every(({ size }) => same(size) || !picked[size]);
  // Another choice has another price, and maybe no known one.
  useEffect(() => {
    if (unchanged) {
      setPricing(false);
      return;
    }
    let latest = true;
    setPricing(true);
    const query = new URLSearchParams(
      sizes.flatMap(({ size }) => {
        const chosen = picked[size];
        return chosen ? [[size, `${chosen.provider}/${chosen.model}`]] : [];
      }),
    );
    api
      .request<FirstWork>(`/apps/${appId}/first-work?${query}`)
      .then(
        (now) => latest && setFirst(now),
        () => undefined,
      )
      .finally(() => latest && setPricing(false));
    return () => {
      latest = false;
    };
  }, [picked]);

  const reader = readerOf(first.tools, picked);
  const unknown = [
    ...new Set(
      [
        ...first.work.filter((one) => !one.priceKnown && same(one.size)),
        ...(reader && !reader.priceKnown ? [reader] : []),
      ].map(word),
    ),
  ];
  const { quickFix } = first;
  const amount = () => {
    if (!may(me, "costs", "view")) return undefined;
    if (unknown.length) return `Price not known for ${unknown.join(" and ")}.`;
    if (!unchanged) {
      return pricing
        ? "Working out what a quick fix costs with this choice."
        : "What a quick fix costs with this choice could not be worked out.";
    }
    if (!quickFix || !(quickFix.high > 0)) return "Price not known.";
    return `A quick fix will probably cost ${dollars(quickFix.low)} to ${dollars(quickFix.high)}.`;
  };
  const price = amount();

  const complete = sizes.every(({ size }) => picked[size]);
  const starts = may(me, "start", "on");
  const yes = async () => {
    setBusy(true);
    setRefused(undefined);
    try {
      await api.request(`/apps/${appId}/first-work`, {
        method: "POST",
        body: {
          models: picked,
          ...(reader && {
            reader: { provider: reader.provider, model: reader.model },
          }),
        } satisfies AgreeFirstWork,
      });
      onEnd(true);
      return;
    } catch (reason) {
      setRefused(plain(reason));
      // Something else would work now: show it and ask again.
      if (reason instanceof ApiError && reason.code === "out_of_date") {
        try {
          const now = await api.request<FirstWork>(`/apps/${appId}/first-work`);
          setFirst(now);
          setPicked(named(now));
        } catch {
          // The reason above stays.
        }
      }
    }
    setBusy(false);
  };

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onEnd(false);
      }}
      title={`Before agents begin in ${appOf(appId)?.name ?? "this app"}`}
      footer={
        <>
          <Button ref={notNow} onClick={() => onEnd(false)}>
            {starts ? "Not now" : "Close"}
          </Button>
          {!starts ? null : first.waits ? (
            <Button
              variant="main"
              onClick={() => {
                // Setup opens at the step of the coding tools.
                openStep(1);
                onEnd(false);
                go("/setup");
              }}
            >
              Open Setup
            </Button>
          ) : (
            <Button
              variant="main"
              busy={busy}
              disabled={!complete || pricing}
              onClick={() => void yes()}
            >
              Yes, begin
            </Button>
          )}
        </>
      }
    >
      <div className={styles.body}>
        {first.waits ? (
          <p>{first.waits}</p>
        ) : (
          <>
            <Models
              tools={first.tools}
              picked={picked}
              {...(starts && { onPick: setPicked })}
            />
            {price && <p>{price}</p>}
            {!starts && <p>{whoCan(me.access, "start", "on")} can say yes.</p>}
          </>
        )}
        <p className={styles.note}>
          Your code goes to the company behind the tool you choose.
        </p>
        {refused && (
          <p role="alert" className={styles.error}>
            {refused}
          </p>
        )}
      </div>
    </Dialog>
  );
}
