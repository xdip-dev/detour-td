/** Number formatting of one language. */
export function numberFormats(locale: string) {
  const decimal = new Intl.NumberFormat(locale);
  const percentage = new Intl.NumberFormat(locale, { style: 'percent' });
  const finePercentage = new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: 2 });
  return {
    number: (value: number) => decimal.format(value),
    /** At most two decimals. */
    rate: (value: number) => decimal.format(Math.round(value * 100) / 100),
    /** A fraction as a percentage: 0.5 reads 50%. */
    percent: (fraction: number) => percentage.format(fraction),
    /** A percentage with up to two decimals, for small shares: 0.0015 reads 0.15%. */
    finePercent: (fraction: number) => finePercentage.format(fraction),
  };
}

export function signed(value: number): string {
  return value > 0 ? `+${value}` : value < 0 ? `−${-value}` : '0';
}
