const BASE_THEMES = ["classic-light", "classic-dark", "xp-light", "xp-dark", "vista", "vista-dark", "gold", "silver"];

/** Each theme can also be saved as "legacy-<theme>", its look before the redesign. */
export function isDisplayTheme(value: unknown): value is string {
  return typeof value === "string" && BASE_THEMES.includes(value.replace(/^legacy-/, ""));
}

/** The theme without its legacy marker, for MaxOS, which has a single look for each. */
export function baseDisplayTheme(value: unknown): string | null {
  return isDisplayTheme(value) ? value.replace(/^legacy-/, "") : null;
}
