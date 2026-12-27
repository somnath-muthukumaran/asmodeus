import {
  Avatar,
  Beside,
  BesideBlock,
  BesideRow,
  Button,
  Link,
  NotSaved,
} from "@asmodeus/ui";
import { useState } from "react";
import { useParts } from "./context.ts";
import { Time } from "./time.tsx";

export type AsidePerson = { id: string; name: string; role: string };
export type AsideEvent = { id: string; what: string; who: string; at: string };
export type AsideLink = {
  id: string;
  title: string;
  href: string;
  note?: string;
};

const first = 5;
const more = 10;

/** People, history and links beside a page. A block left out is not shown. */
export function Aside({
  label = "Details",
  people,
  history,
  links,
  onRetrySave,
}: {
  label?: string;
  people?: AsidePerson[];
  history?: AsideEvent[];
  links?: AsideLink[];
  onRetrySave?: (() => void) | undefined;
}) {
  const { me } = useParts();
  const [count, setCount] = useState(first);
  const newest = history?.toSorted(
    (a, b) => Date.parse(b.at) - Date.parse(a.at),
  );

  return (
    <Beside label={label}>
      {onRetrySave && <NotSaved onRetry={onRetrySave} />}
      {people && !me.alone && (
        <BesideBlock
          heading="People"
          empty={people.length ? undefined : "No people yet."}
        >
          {people.map((person) => (
            <BesideRow
              key={person.id}
              start={
                <span aria-hidden="true">
                  <Avatar name={person.name} />
                </span>
              }
              title={person.name}
              end={person.role}
            />
          ))}
        </BesideBlock>
      )}
      {newest && (
        <BesideBlock
          heading="Recent"
          empty={newest.length ? undefined : "Nothing has happened yet."}
          foot={
            newest.length > count && (
              <Button variant="quiet" onClick={() => setCount(count + more)}>
                Show more
              </Button>
            )
          }
        >
          {newest.slice(0, count).map((event) => (
            <BesideRow
              key={event.id}
              title={event.what}
              note={
                <>
                  {event.who} · <Time at={event.at} />
                </>
              }
            />
          ))}
        </BesideBlock>
      )}
      {links && (
        <BesideBlock
          heading="Linked"
          empty={links.length ? undefined : "Nothing is linked."}
        >
          {links.map((link) => (
            <BesideRow
              key={link.id}
              title={<Link href={link.href}>{link.title}</Link>}
              note={link.note}
            />
          ))}
        </BesideBlock>
      )}
    </Beside>
  );
}
