/** Colour alone never says anything: an empty word is a mistake of the caller. */
export function requireWord(word: string, control: string): string {
  if (!word.trim()) throw new Error(`${control} needs a word`);
  return word;
}
