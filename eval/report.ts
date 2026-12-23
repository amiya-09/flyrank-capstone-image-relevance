// Turns scores into text for the terminal.
import type { Answer, Score } from "./scoring.js";

/** Of the posts that got a suggestion, how many had a right photo first. The README quotes this line. */
export function precisionLine({ right, wrong }: Pick<Score, "right" | "wrong">): string {
  const suggested = right + wrong;
  if (suggested === 0) return "Top-1 precision: none, because no photo was suggested";
  return `Top-1 precision: ${percent(right, suggested)} (${right} of ${suggested} first suggestions were right)`;
}

export function percent(part: number, whole: number): string {
  // 199 of 200 is not 100%.
  return `${part === whole ? 100 : Math.min(99, Math.round((part / whole) * 100))}%`;
}

/** Lines up the columns. Text goes to the left, numbers to the right. */
export function table(header: readonly string[], rows: readonly (readonly (string | number)[])[]): string {
  const widths = header.map((title, column) =>
    Math.max(title.length, ...rows.map((row) => String(row[column] ?? "").length)),
  );
  const line = (cells: readonly (string | number)[], alignLike: readonly (string | number)[]) =>
    cells
      .map((cell, column) => {
        const width = widths[column] ?? 0;
        return typeof alignLike[column] === "number" ? String(cell).padStart(width) : String(cell).padEnd(width);
      })
      .join("  ")
      .trimEnd();
  return [line(header, rows[0] ?? header), ...rows.map((row) => line(row, row))].join("\n");
}

export const OUTCOME_COLUMNS = ["right", "wrong", "rightly refused", "missed"] as const;

export function outcomeCells({ right, wrong, rightlyRefused, missed }: Score): number[] {
  return [right, wrong, rightlyRefused, missed];
}

/** The answers that cost points or earned none, so a person can see what went wrong. */
export function mistakes(answers: readonly Answer[]): string[] {
  return answers
    .filter(({ outcome }) => outcome === "wrong" || outcome === "missed")
    .map(({ run, post, outcome, given, correctImages }) => {
      const wanted = correctImages.length > 0 ? correctImages.join(", ") : "no confident match";
      return `${run}  ${post}  ${outcome.toUpperCase()}\n  got:    ${given}\n  wanted: ${wanted}`;
    });
}
