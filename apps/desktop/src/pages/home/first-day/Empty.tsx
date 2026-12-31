// What stands on a page of the menu before there is something on it.
import { Button, EmptyState, PageHead } from "@asmodeus/ui";
import { useEffect } from "react";
import { usePrefs } from "../../../app/prefs.ts";
import { useParts } from "../../../parts/context.ts";
import styles from "../Home.module.css";

/** The one action of an empty page. Work begins with a sentence on Home. */
export function ToHome({ label = "Go to Home" }: { label?: string }) {
  const { go } = useParts();
  return <Button onClick={() => go("/?new")}>{label}</Button>;
}

function Page({
  name,
  title,
  text,
}: {
  name: string;
  title: string;
  text: string;
}) {
  const { back } = useParts();
  return (
    <>
      <PageHead title={name} {...(back && { back })} />
      <div className={styles.empty}>
        <EmptyState title={title} text={text} action={<ToHome />} />
      </div>
    </>
  );
}

export function Knowledge() {
  const { me } = useParts();
  const [prefs, save] = usePrefs(me.person.id);
  useEffect(() => {
    if (!prefs.knowledgeSeen) save({ knowledgeSeen: true });
  });
  return (
    <Page
      name="Knowledge"
      title="No pages yet"
      text="What agents read before they work stands here: pages about this app, its words and its rules. They grow with the work."
    />
  );
}

export function Arsenal() {
  return (
    <Page
      name="Arsenal"
      title="Every agent uses the base set-up"
      text="The agents of this organisation and the models they use stand here. Keep it as it is for the first ideas."
    />
  );
}
