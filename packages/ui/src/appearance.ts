export type Appearance = {
  theme: "light" | "dark" | "system";
  textSize: "small" | "default" | "large";
  density: "comfortable" | "compact";
  /** When false, motion is still reduced if the computer asks for it. */
  reducedMotion: boolean;
};

export function applyAppearance(
  { theme, textSize, density, reducedMotion }: Appearance,
  root: HTMLElement = document.documentElement,
): void {
  root.dataset.theme = theme;
  root.dataset.textSize = textSize;
  root.dataset.density = density;
  if (reducedMotion) root.dataset.motion = "reduced";
  else delete root.dataset.motion;
}
