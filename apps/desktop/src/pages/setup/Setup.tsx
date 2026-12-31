// The way from nothing to an app that works.
import { Button, Icon, Logo, Steps } from "@asmodeus/ui";
import { useEffect, useRef } from "react";
import { useParts } from "../../parts/context.ts";
import { Organisation } from "./Organisation.tsx";
import { People } from "./People.tsx";
import { Providers } from "./Providers.tsx";
import styles from "./Setup.module.css";
import { Start } from "./Start.tsx";
import { Summary } from "./Summary.tsx";
import { peopleStep, useStep } from "./steps.ts";
import { steps } from "./words.ts";

export function Setup() {
  const { me, go, back } = useParts();
  const [step, open, joined] = useStep(me);
  const content = useRef<HTMLDivElement>(null);

  const leave = () => {
    open();
    go("/", true);
  };

  // The heading of a new step takes the focus, but not that of the first one.
  const shown = useRef(step);
  useEffect(() => {
    if (shown.current === step) return;
    shown.current = step;
    content.current?.querySelector<HTMLElement>("h1")?.focus();
  }, [step]);

  return (
    <div className={styles.page}>
      <header className={styles.top}>
        <Logo label="Asmodeus" className={styles.logo ?? ""} />
        <Button variant="quiet" onClick={leave}>
          Skip to the app
          <Icon name="chevron" className={styles.on ?? ""} />
        </Button>
      </header>
      {!joined && (
        <div className={styles.way}>
          <Button
            className={styles.back}
            onClick={() => (step ? open(step - 1) : (back?.onClick ?? leave)())}
          >
            <Icon name="chevron" className={styles.before ?? ""} />
            Back
          </Button>
          <Steps label="Setup steps" steps={steps} current={step} />
        </div>
      )}
      <div ref={content} className={styles.content}>
        {step === 0 && <Organisation onDone={() => open(1)} />}
        {step === 1 && (
          <Providers
            joined={joined}
            onDone={() => open(joined ? peopleStep + 1 : 2)}
          />
        )}
        {(step === 2 || step === 3) && (
          <Start
            step={step}
            onCode={() => {
              // Coming back from there leads to the step about the code.
              open(3);
              go("/new-app");
            }}
            onNew={() => {
              open(3);
              go("/new-product");
            }}
            onPeople={() => open(peopleStep)}
          />
        )}
        {step === peopleStep && <People onDone={() => open(peopleStep + 1)} />}
        {step > peopleStep && <Summary joined={joined} onDone={leave} />}
      </div>
    </div>
  );
}
