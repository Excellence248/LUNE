/**
 * How a subscription payment divides: Lune's fee, rounded to the cent the same way the database rounds it
 * (halves go up), and what is left for the creator. Pure, so it can be tested without a database.
 */
export const splitPrice = (priceUsdc: number, feePercent: number) => {
  const cents = Math.round(priceUsdc * 100);
  const fee = Math.round((cents * feePercent) / 100);
  return { feeUsdc: fee / 100, creatorUsdc: (cents - fee) / 100 };
};
