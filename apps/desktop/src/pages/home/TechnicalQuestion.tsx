// Asked once: whether to show file names, commands and exact numbers.
import { Button } from "@asmodeus/ui";
import { useState } from "react";
import { useParts } from "../../parts/context.ts";
import { useTechnical } from "../../parts/technical.tsx";
import styles from "./Home.module.css";

const keyOf = (person: string) => `asmodeus.asked.technical.${person}`;

function wasAsked(person: string) {
  try {
    return localStorage.getItem(keyOf(person)) !== null;
  } catch {
    return false;
  }
}

export function TechnicalQuestion({ onAnswer }: { onAnswer: () => void }) {
  const person = useParts().me.person.id;
  const [technical, setTechnical] = useTechnical();
  const [asked, setAsked] = useState(() => wasAsked(person));
  if (asked || technical) return null;

  const answer = (show: boolean) => {
    try {
      localStorage.setItem(keyOf(person), "yes");
    } catch {
      // Then it is asked again the next time.
    }
    setTechnical(show);
    setAsked(true);
    onAnswer();
  };

  return (
    <section className={styles.question} aria-label="Technical details">
      <div className={styles.words}>
        <h2>Show technical details?</h2>
        <p>
          File names, commands and exact numbers. You can change it under View
          on every screen.
        </p>
      </div>
      <Button onClick={() => answer(false)}>Keep it plain</Button>
      <Button onClick={() => answer(true)}>Show them</Button>
    </section>
  );
}
