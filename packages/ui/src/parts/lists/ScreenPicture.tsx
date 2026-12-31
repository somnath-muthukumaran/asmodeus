import { cx } from "../../cx.ts";
import styles from "./ScreenPicture.module.css";

export type ScreenPictureProps = {
  /** Where the drawn screen is served. */
  address?: string | undefined;
  /** Shown on the empty sheet when it is not drawn. */
  empty?: string | undefined;
};

/**
 * A drawn screen, small. It is a page of its own in a closed frame: it runs
 * nothing, and it cannot be clicked or reached with the keyboard.
 */
export function ScreenPicture({ address, empty }: ScreenPictureProps) {
  return (
    <span className={styles.sheet} aria-hidden="true">
      {address ? (
        <iframe
          title="Screen"
          src={address}
          sandbox=""
          loading="lazy"
          referrerPolicy="no-referrer"
          tabIndex={-1}
          className={styles.frame}
        />
      ) : (
        empty && <span className={styles.nothing}>{empty}</span>
      )}
    </span>
  );
}

export type ScreenPicturesPicture = {
  id: string;
  name: string;
  address?: string | undefined;
  /** How far it is, in words and as a colour. */
  state: { tone: "good" | "warn" | "bad" | "quiet"; word: string };
};

export type ScreenPicturesProps = {
  /** Read out as the name of the list. */
  label: string;
  pictures: ScreenPicturesPicture[];
  /** Shown in the place of a picture that is not there. */
  empty?: string;
  onOpen: (id: string) => void;
};

/** The screens of a card, two beside each other. */
export function ScreenPictures({
  label,
  pictures,
  empty,
  onOpen,
}: ScreenPicturesProps) {
  return (
    <ul className={styles.pictures} aria-label={label}>
      {pictures.map(({ id, name, address, state }) => (
        <li key={id}>
          <button
            type="button"
            className={styles.open}
            title={`${name} · ${state.word}`}
            aria-label={`Open ${name}. ${state.word}`}
            onClick={() => onOpen(id)}
          >
            <ScreenPicture address={address} empty={empty} />
            <span className={styles.line}>
              <span
                className={cx(styles.dot, styles[state.tone])}
                aria-hidden="true"
              />
              <span className={styles.name}>{name}</span>
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}
