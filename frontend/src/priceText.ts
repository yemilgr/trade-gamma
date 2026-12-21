/** A price as the page writes it: four decimals under 1, else two. */
export const priceText = (price: number) => price.toFixed(price < 1 ? 4 : 2)
