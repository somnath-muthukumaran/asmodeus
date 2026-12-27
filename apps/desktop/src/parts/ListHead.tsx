import {
  IconButton,
  Menu,
  type MenuItem,
  NotSaved,
  PageHead,
  type PageHeadProps,
  SearchField,
  ViewSwitch,
} from "@asmodeus/ui";
import type { ReactNode } from "react";
import { useParts } from "./context.ts";
import styles from "./parts.module.css";
import type { Scope } from "./scope.ts";

export type ListHeadProps = Omit<PageHeadProps, "actions"> & {
  search?: {
    label: string;
    value: string;
    onValueChange: (value: string) => void;
  };
  /** The View menu. */
  view?: ReactNode;
  /** Left out on a list without owners. Working alone it does not show. */
  scope?: { value: Scope; onChange: (scope: Scope) => void };
  /** The main buttons of the page. */
  actions?: ReactNode;
  more?: MenuItem[];
  /** Set while a change did not arrive; sends it again. */
  onRetrySave?: (() => void) | undefined;
};

/** The head of a list: title, count, line below, and what narrows the list. */
export function ListHead({
  search,
  view,
  scope,
  actions,
  more,
  onRetrySave,
  ...head
}: ListHeadProps) {
  const { me, back } = useParts();
  return (
    <PageHead
      {...(back && { back })}
      {...head}
      actions={
        <>
          {onRetrySave && <NotSaved onRetry={onRetrySave} />}
          {search && (
            <span className={styles.search}>
              <SearchField {...search} />
            </span>
          )}
          {view}
          {scope && !me.alone && (
            <ViewSwitch
              label="Show"
              options={[
                { value: "mine", label: "Mine" },
                { value: "team", label: "Team" },
              ]}
              value={scope.value}
              onValueChange={(value) => scope.onChange(value as Scope)}
            />
          )}
          {actions}
          {more && more.length > 0 && (
            <Menu
              align="end"
              items={more}
              trigger={<IconButton icon="more" label="More actions" />}
            />
          )}
        </>
      }
    />
  );
}
