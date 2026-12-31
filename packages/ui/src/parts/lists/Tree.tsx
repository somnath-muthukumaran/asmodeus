import { type KeyboardEvent, useId, useState } from "react";
import type { Tone } from "../../chip/tone.ts";
import { cx } from "../../cx.ts";
import { Icon, type IconName } from "../../icon/Icon.tsx";
import hidden from "../../visually-hidden.module.css";
import { step, toggled, useRoving } from "./roving.ts";
import styles from "./Tree.module.css";

export type TreeNode = {
  id: string;
  label: string;
  icon?: IconName;
  /** The state of the entry, in a word. */
  word?: string;
  tone?: Tone;
  /** A second line, for example where a search found something. */
  note?: string;
  /** How many are inside, and how many of them need a look. */
  count?: { all: number; look?: number; said: string };
  /** Given, even empty, when the entry can hold others. */
  children?: TreeNode[];
};

export type TreeProps = {
  /** Read out as the name of the tree. */
  label: string;
  nodes: TreeNode[];
  /** The id of the entry that is shown now. */
  current?: string;
  onSelect: (id: string) => void;
  /** Ids of the open entries, when the caller holds them. */
  open?: string[];
  defaultOpen?: string[];
  onOpenChange?: (open: string[]) => void;
  /** Shown when there is no entry. */
  empty?: string;
};

type Seen = { node: TreeNode; parent: number; open: boolean };

/** The entries in sight, in the order they are drawn. */
function inSight(
  nodes: TreeNode[],
  open: Set<string>,
  parent = -1,
  seen: Seen[] = [],
) {
  for (const node of nodes) {
    const isOpen = !!node.children && open.has(node.id);
    const at = seen.push({ node, parent, open: isOpen }) - 1;
    if (isOpen) inSight(node.children ?? [], open, at, seen);
  }
  return seen;
}

export function Tree({
  label,
  nodes,
  current,
  onSelect,
  open,
  defaultOpen = [],
  onOpenChange,
  empty,
}: TreeProps) {
  const id = useId();
  const [own, setOwn] = useState(defaultOpen);
  const opened = new Set(open ?? own);
  const seen = inSight(nodes, opened);
  const ids = seen.map((s) => s.node.id);
  // The tab stop starts on the entry that is shown.
  const [stop, setStop] = useRoving(
    current !== undefined && ids.includes(current) ? [current, ...ids] : ids,
  );

  if (!nodes.length) return <p className={styles.empty}>{empty}</p>;

  const flip = (node: string) => {
    const next = toggled(open ?? own, node);
    setOwn(next);
    onOpenChange?.(next);
  };

  const press = (event: KeyboardEvent<HTMLElement>) => {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    const items = [
      ...event.currentTarget.querySelectorAll<HTMLElement>("[role=treeitem]"),
    ];
    const index = items.indexOf(event.target as HTMLElement);
    const at = seen[index];
    if (!at) return;
    let to = step(event.key, index, items.length);
    if (event.key === "ArrowRight") {
      if (at.node.children && !at.open) flip(at.node.id);
      else if (seen[index + 1]?.parent === index) to = index + 1;
    } else if (event.key === "ArrowLeft") {
      if (at.open) flip(at.node.id);
      else if (at.parent >= 0) to = at.parent;
    } else if (event.key === "Enter" || event.key === " ") {
      onSelect(at.node.id);
    } else if (to === undefined) return;
    event.preventDefault();
    if (to !== undefined) items[to]?.focus();
  };

  const draw = (list: TreeNode[]) =>
    list.map((node) => {
      const branch = node.children !== undefined;
      const isOpen = branch && opened.has(node.id);
      const name = `${id}-${node.id}`;
      return (
        <div
          key={node.id}
          role="treeitem"
          className={styles.item}
          aria-labelledby={name}
          aria-expanded={branch ? isOpen : undefined}
          aria-current={node.id === current ? "page" : undefined}
          tabIndex={node.id === stop ? 0 : -1}
          onFocus={(event) => {
            if (event.target === event.currentTarget) setStop(node.id);
          }}
        >
          {/* biome-ignore lint/a11y/noStaticElementInteractions: the keys are handled by the tree */}
          {/* biome-ignore lint/a11y/useKeyWithClickEvents: the keys are handled by the tree */}
          <div
            className={styles.row}
            onClick={(event) => {
              event.currentTarget.parentElement?.focus();
              onSelect(node.id);
            }}
          >
            <span
              className={styles.toggle}
              aria-hidden="true"
              data-toggle={branch || undefined}
              onClick={
                branch
                  ? (event) => {
                      event.stopPropagation();
                      flip(node.id);
                    }
                  : undefined
              }
            >
              {branch && (
                <Icon name="chevron" className={cx(!isOpen && styles.closed)} />
              )}
            </span>
            <span id={name} className={styles.name}>
              {node.icon && <Icon name={node.icon} />}
              <span className={styles.text}>
                <span className={styles.label} title={node.label}>
                  {node.label}
                </span>
                {node.note && (
                  <>
                    {" "}
                    <span className={styles.note}>{node.note}</span>
                  </>
                )}
              </span>{" "}
              {node.count && (
                <>
                  {!!node.count.look && (
                    <span
                      aria-hidden="true"
                      className={cx(styles.word, styles.warn)}
                    >
                      {node.count.look}
                    </span>
                  )}
                  <span aria-hidden="true" className={styles.count}>
                    {node.count.all}
                  </span>
                  <span className={hidden.hidden}>, {node.count.said}</span>
                </>
              )}
              {node.word && (
                <span
                  className={cx(styles.word, styles[node.tone ?? "neutral"])}
                >
                  {node.word}
                </span>
              )}
            </span>
          </div>
          {isOpen && (
            // biome-ignore lint/a11y/useSemanticElements: the group of a tree
            <div role="group" className={styles.group}>
              {draw(node.children ?? [])}
            </div>
          )}
        </div>
      );
    });

  return (
    <div
      role="tree"
      aria-label={label}
      className={styles.tree}
      onKeyDown={press}
    >
      {draw(nodes)}
    </div>
  );
}
