/**
 * The bell curve behind the win chances (FAN-250): the share of it below a
 * point. Hart's rational approximation as published by West (2005), off by
 * under 1e-14, so no error here can reorder two players.
 */

const TOP = [
  0.0352624965998911, 0.700383064443688, 6.37396220353165, 33.912866078383, 112.079291497871,
  221.213596169931, 220.206867912376,
];
const BOTTOM = [
  0.0883883476483184, 1.75566716318264, 16.064177579207, 86.7807322029461, 296.564248779674,
  637.333633378831, 793.826512519948, 440.413735824752,
];

/** Past this the fraction above loses accuracy and a continued fraction takes over. */
const FAR_OUT = 7.07106781186547;

const ROOT_TWO_PI = Math.sqrt(2 * Math.PI);

/** A polynomial, its highest power first. */
function polynomial(coefficients: readonly number[], x: number): number {
  return coefficients.reduce((sum, coefficient) => sum * x + coefficient, 0);
}

/** The share of the curve beyond a point at or above 0. */
function upperTail(x: number): number {
  const height = Math.exp(-(x * x) / 2);
  if (x < FAR_OUT) {
    return (height * polynomial(TOP, x)) / polynomial(BOTTOM, x);
  }
  const fraction = x + 1 / (x + 2 / (x + 3 / (x + 4 / (x + 0.65))));
  return height / (fraction * ROOT_TWO_PI);
}

/** The share of a standard normal curve at or below `x`: 0.5 at 0, 0.841 at 1. */
export function normalShare(x: number): number {
  return x > 0 ? 1 - upperTail(x) : upperTail(-x);
}
