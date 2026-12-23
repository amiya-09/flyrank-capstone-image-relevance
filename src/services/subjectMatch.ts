// Decides whether two names mean the same thing: the subject a person typed in for a post, and what the
// AI saw in a photo. It only compares words. The lists of words are settings (config/subjectNames.ts).

export interface SubjectNames {
  /** Each group holds names for one and the same thing. */
  sameThing: readonly (readonly string[])[];
  /** A thing, with the kinds of it that a longer name does not give away: a corgi is a dog. */
  kinds: Readonly<Record<string, readonly string[]>>;
  /** Names that end in the name of something they are not, such as "prairie dog". */
  lookalikes: readonly string[];
  /** Words after a name that do not change what it is, such as "puppy" or "pack". */
  extraWords: readonly string[];
  people: {
    /** A label that starts with one of these is about a person. */
    words: readonly string[];
    /** What the label or the caption has to say before a person counts as, for example, a cyclist. */
    doing: Readonly<Record<string, RegExp>>;
  };
}

export interface SeenInPhoto {
  subject: string;
  caption: string;
}

export type SubjectMatcher = (expected: string, seen: SeenInPhoto) => boolean;

const IRREGULAR_PLURALS: Record<string, string> = {
  wolves: "wolf",
  mice: "mouse",
  geese: "goose",
  people: "person",
  men: "man",
  women: "woman",
  children: "child",
};

/** Two spellings of one name become the same text: "The Grey Wolves" and "gray wolf". */
export function normalizeName(name: string): string {
  const words = name
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()
    .replace(/^(a|an|the) /, "")
    .replace(/\bgrey\b/g, "gray")
    .split(" ");
  const last = words.pop() ?? "";
  return [...words, singular(last)].join(" ");
}

function singular(word: string): string {
  const irregular = IRREGULAR_PLURALS[word];
  if (irregular) return irregular;
  if (/[^aeiou]ies$/.test(word)) return word.replace(/ies$/, "y");
  if (/(sh|ch|x|ss)es$/.test(word)) return word.slice(0, -2);
  // Some Latin names lose a letter here too. That does no harm, because every name goes through this.
  if (/[^s]s$/.test(word)) return word.slice(0, -1);
  return word;
}

/** "gray wolf" is a "wolf", because the last words say what a thing is. "wolf dog" is not. */
function endsInName(longer: string, name: string): boolean {
  return longer === name || longer.endsWith(` ${name}`);
}

export function createSubjectMatcher(names: SubjectNames): SubjectMatcher {
  const groups = names.sameThing.map((group) => group.map(normalizeName));
  const kinds = new Map(Object.entries(names.kinds).map(([name, list]) => [normalizeName(name), list.map(normalizeName)]));
  const lookalikes = names.lookalikes.map(normalizeName);
  const extraWords = new Set(names.extraWords.map(normalizeName));
  const personWords = new Set(names.people.words.map(normalizeName));
  const doing = new Map(Object.entries(names.people.doing).map(([name, words]) => [normalizeName(name), words]));

  const otherNamesOf = (name: string) => [name, ...groups.filter((group) => group.includes(name)).flat()];

  /** "mule deer buck" is also a "mule deer". */
  const formsOf = (label: string): string[] => {
    const words = label.split(" ");
    const isExtra = words.length > 1 && extraWords.has(words.at(-1) ?? "");
    return isExtra ? [label, ...formsOf(words.slice(0, -1).join(" "))] : [label];
  };

  const isA = (label: string, name: string) =>
    endsInName(label, name) &&
    // A red panda is no panda, but it is a red panda.
    !lookalikes.some((lookalike) => lookalike !== name && endsInName(lookalike, name) && endsInName(label, lookalike));

  return (expected, seen) => {
    const wanted = otherNamesOf(normalizeName(expected)).filter(Boolean);
    const label = normalizeName(seen.subject);
    const accepted = wanted.flatMap((name) => [name, ...(kinds.get(name) ?? [])]);
    if (formsOf(label).some((form) => accepted.some((name) => isA(form, name)))) return true;

    const isPerson = personWords.has(label.split(" ")[0] ?? "");
    return isPerson && wanted.some((name) => [seen.subject, seen.caption].some((text) => doing.get(name)?.test(text)));
  };
}
