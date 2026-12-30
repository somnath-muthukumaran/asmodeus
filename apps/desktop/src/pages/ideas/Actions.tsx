// What can be done with a new idea. What a person may not do is not shown.
import { type Idea, may } from "@asmodeus/contracts";
import { Button, Icon } from "@asmodeus/ui";
import { useParts } from "../../parts/context.ts";
import { type Commands, startName } from "./commands.tsx";
import styles from "./Ideas.module.css";

export function Want({
  idea,
  commands,
  small,
}: {
  idea: Idea;
  commands: Commands;
  /** On a card, where there is little room. */
  small?: boolean;
}) {
  const { me } = useParts();
  const wants = idea.wantedByIds.includes(me.person.id);
  const words = `Want this too, ${idea.wantedByIds.length} so far`;
  return (
    <Button
      aria-pressed={wants}
      aria-label={`${words}: ${idea.title}`}
      title={words}
      className={small ? styles.small : undefined}
      busy={commands.busy === idea.id}
      onClick={() => commands.want(idea, !wants)}
    >
      <Icon name="send" />
      {idea.wantedByIds.length}
    </Button>
  );
}

/** Decline and start, for those who may start ideas. */
export function Actions({
  idea,
  commands,
  small,
}: {
  idea: Idea;
  commands: Commands;
  /** On a card, where it is not the main thing either. */
  small?: boolean;
}) {
  const { me } = useParts();
  if (idea.state !== "new" || !may(me, "start", "on")) return null;
  return (
    <span className={styles.acts}>
      <Button
        variant="danger"
        className={small ? styles.small : undefined}
        aria-label={`Decline ${idea.title}`}
        onClick={() => commands.decline(idea)}
      >
        Decline
      </Button>
      <Button
        variant={small ? "normal" : "main"}
        className={small ? styles.small : undefined}
        aria-label={`${startName(idea)}: ${idea.title}`}
        busy={commands.busy === idea.id}
        onClick={() => commands.start(idea)}
      >
        {startName(idea)}
      </Button>
    </span>
  );
}
