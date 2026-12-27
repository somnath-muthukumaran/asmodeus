// Search, grouping, order and filters of a list. They live in the address, so
// that Back brings them back. What an address says and no list knows is ignored.
import { useParts } from "./context.ts";

export type Option = { value: string; label: string };

export type Filter<T> = {
  key: string;
  label: string;
  options: Option[];
  match: (item: T, value: string) => boolean;
};

export type ViewSpec<T> = {
  /** The first one counts until another is chosen. */
  groups?: Option[];
  orders?: Option[];
  filters?: Filter<T>[];
};

export function useView<T>({ groups, orders, filters = [] }: ViewSpec<T>) {
  const { address, go } = useParts();
  const [path = "", query = ""] = address.split("?", 2);
  const params = new URLSearchParams(query);

  const one = (name: string, options: Option[] | undefined) =>
    (options?.find((o) => o.value === params.get(name)) ?? options?.[0])?.value;
  const chosen: Record<string, string[]> = Object.fromEntries(
    filters.map((f) => [
      f.key,
      params
        .getAll(`f.${f.key}`)
        .filter((value) => f.options.some((o) => o.value === value)),
    ]),
  );

  // Starts from the address as it is now, so that two changes do not undo
  // each other. Back does not step through them.
  const change = (edit: (next: URLSearchParams) => void) => {
    const next = new URLSearchParams(location.search);
    edit(next);
    const text = next.toString();
    go(text ? `${path}?${text}` : path, true);
  };
  const setOne = (name: string, value: string, options: Option[] | undefined) =>
    change((next) => {
      if (value && value !== options?.[0]?.value) next.set(name, value);
      else next.delete(name);
    });
  const withoutFilters = (next: URLSearchParams) => {
    for (const f of filters) next.delete(`f.${f.key}`);
  };

  /** Inside one filter any value, between filters all of them. */
  const passes = (item: T, except?: string) =>
    filters.every(
      (f) =>
        f.key === except ||
        !chosen[f.key]?.length ||
        chosen[f.key]?.some((value) => f.match(item, value)),
    );

  return {
    groups,
    orders,
    filters,
    chosen,
    group: one("group", groups),
    order: one("order", orders),
    search: params.get("q") ?? "",
    set: Object.values(chosen).reduce((sum, values) => sum + values.length, 0),
    passes,
    /** How many it would show, given what is chosen in the other filters. */
    count: (items: T[], filter: Filter<T>, value: string) =>
      items.filter(
        (item) => passes(item, filter.key) && filter.match(item, value),
      ).length,
    setGroup: (value: string) => setOne("group", value, groups),
    setOrder: (value: string) => setOne("order", value, orders),
    setSearch: (value: string) => setOne("q", value, undefined),
    toggle: (key: string, value: string, on: boolean) =>
      change((next) => {
        const name = `f.${key}`;
        const rest = next.getAll(name).filter((v) => v !== value);
        next.delete(name);
        for (const v of on ? [...rest, value] : rest) next.append(name, v);
      }),
    clearFilters: () => change(withoutFilters),
    /** Search and filters at once. */
    clear: () =>
      change((next) => {
        next.delete("q");
        withoutFilters(next);
      }),
  };
}

export type View<T> = ReturnType<typeof useView<T>>;
