export const format = new Intl.NumberFormat('fr-FR');

export function plural(count: number, word: string): string {
  return `${count} ${word}${count > 1 ? 's' : ''}`;
}

export function rate(value: number): string {
  return format.format(Math.round(value * 100) / 100);
}
