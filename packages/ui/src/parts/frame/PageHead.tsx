import type { ReactNode } from "react";
import { Button } from "../../button/Button.tsx";
import { Icon } from "../../icon/Icon.tsx";
import styles from "./PageHead.module.css";

export type PageHeadProps = {
  title: string;
  /** Beside the title, for example "12 items". */
  count?: string;
  /** The line below. */
  text?: string;
  /** `label` is the word on the button, `title` says more about where it goes. */
  back?: { onClick: () => void; label?: string; title?: string };
  /** The buttons at the right. */
  actions?: ReactNode;
};

export function PageHead({ title, count, text, back, actions }: PageHeadProps) {
  return (
    <header className={styles.head}>
      <div className={styles.words}>
        <div className={styles.line}>
          {back && (
            <Button
              className={styles.back}
              title={back.title}
              aria-label={back.title}
              onClick={back.onClick}
            >
              <Icon name="chevron" className={styles.chevron ?? ""} />
              {back.label ?? "Back"}
            </Button>
          )}
          {/* Takes the focus after a change of page. */}
          <h1 className={styles.title} tabIndex={-1}>
            {title}
          </h1>
          {count && <span className={styles.count}>{count}</span>}
        </div>
        {text && <p className={styles.text}>{text}</p>}
      </div>
      {actions && <div className={styles.actions}>{actions}</div>}
    </header>
  );
}
