import { type ViewGroup, ViewMenu } from "@asmodeus/ui";
import { useTechnical } from "./technical.tsx";
import type { View } from "./view.ts";

/** The View menu of a list. `items` are what the search left, for the counts. */
export function ViewOptions<T>({
  view,
  items = [],
}: {
  view: View<T>;
  items?: T[];
}) {
  const [technical, setTechnical] = useTechnical();
  const { groups, orders, filters, chosen } = view;

  const one = (
    heading: string,
    options: { value: string; label: string }[] | undefined,
    value: string | undefined,
    onValueChange: (value: string) => void,
  ): ViewGroup[] =>
    options
      ? [{ kind: "one", heading, options, value: value ?? "", onValueChange }]
      : [];

  const current = [
    groups?.find((g) => g.value === view.group)?.label,
    view.set > 0 && `${view.set} ${view.set === 1 ? "filter" : "filters"}`,
  ]
    .filter(Boolean)
    .join(", ");

  return (
    <ViewMenu
      {...(current && { current })}
      groups={[
        ...one("Group by", groups, view.group, view.setGroup),
        ...one("Order", orders, view.order, view.setOrder),
        ...filters.map(
          (filter): ViewGroup => ({
            kind: "onOff",
            heading: filter.label,
            options: filter.options.map((option) => ({
              label: option.label,
              checked: !!chosen[filter.key]?.includes(option.value),
              count: view.count(items, filter, option.value),
              onCheckedChange: (on) =>
                view.toggle(filter.key, option.value, on),
            })),
          }),
        ),
      ]}
      onClear={view.set > 0 ? view.clearFilters : undefined}
      toggle={{
        label: "Technical details",
        note: "remembered for you",
        checked: technical,
        onCheckedChange: setTechnical,
      }}
    />
  );
}
