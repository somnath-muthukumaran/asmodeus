import { Button } from "../../button/Button.tsx";
import styles from "./CodeBlock.module.css";

export type CodeBlockProps = {
  code: string;
  /** The file name above the code. */
  file?: string;
  /** Names the block for screen readers when there is no file name. */
  label?: string;
  lineNumbers?: boolean;
  /** Shows the copy button. */
  onCopy?: (code: string) => void;
  copied?: boolean;
  copyLabel?: string;
  copiedLabel?: string;
};

export function CodeBlock({
  code,
  file,
  label = "Code",
  lineNumbers,
  onCopy,
  copied,
  copyLabel = "Copy",
  copiedLabel = "Copied",
}: CodeBlockProps) {
  return (
    <div className={styles.block}>
      {(file || onCopy) && (
        <div className={styles.head}>
          <span className={styles.file} title={file}>
            {file}
          </span>
          {onCopy && (
            <Button variant="quiet" onClick={() => onCopy(code)}>
              <span role="status">{copied ? copiedLabel : copyLabel}</span>
            </Button>
          )}
        </div>
      )}
      <section aria-label={file ?? label}>
        {/* biome-ignore lint/a11y/noNoninteractiveTabindex: scrolls with the keyboard */}
        <pre className={styles.code} tabIndex={0}>
          <code>
            {lineNumbers
              ? code
                  .replace(/\n$/, "")
                  .split("\n")
                  .map((line, at) => (
                    <span key={at} className={styles.line}>
                      <span className={styles.number} aria-hidden="true">
                        {at + 1}
                      </span>
                      {`${line}\n`}
                    </span>
                  ))
              : code}
          </code>
        </pre>
      </section>
    </div>
  );
}
