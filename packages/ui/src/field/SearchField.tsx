import { useRef } from "react";
import { IconButton } from "../button/IconButton.tsx";
import { cx } from "../cx.ts";
import { Icon } from "../icon/Icon.tsx";
import styles from "./Field.module.css";
import { Field } from "./Field.tsx";
import search from "./SearchField.module.css";

export type SearchFieldProps = {
  /** Read out. It is not shown. */
  label: string;
  value: string;
  onValueChange: (value: string) => void;
  placeholder?: string;
  disabled?: boolean;
};

export function SearchField({
  label,
  value,
  onValueChange,
  placeholder = label,
  disabled,
}: SearchFieldProps) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <Field label={label} hideLabel>
      {(ids) => (
        <span className={cx(styles.box, search.search)}>
          <Icon name="search" />
          <input
            {...ids}
            ref={input}
            type="search"
            className={cx(styles.input, search.input)}
            value={value}
            placeholder={placeholder}
            disabled={disabled}
            onChange={(event) => onValueChange(event.target.value)}
          />
          {value && !disabled && (
            <IconButton
              icon="close"
              label="Clear search"
              onClick={() => {
                onValueChange("");
                input.current?.focus();
              }}
            />
          )}
        </span>
      )}
    </Field>
  );
}
