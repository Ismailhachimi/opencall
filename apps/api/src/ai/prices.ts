import type { TextPrice } from '@opencall/contracts';

export interface Usage {
  /** Sent, and neither written to the provider's cache nor read from it. */
  input: number;
  cacheWrite: number;
  cacheRead: number;
  output: number;
}

/** In millionths of a dollar, rounded up. */
export function cost(price: TextPrice, usage: Usage): number {
  const { input, cacheWrite, cacheRead, output } = usage;
  const times = price.long && input + cacheWrite + cacheRead > price.long.over ? price.long.times : 1;
  return Math.ceil(
    times *
      (input * price.input +
        cacheWrite * (price.cacheWrite ?? price.input) +
        cacheRead * (price.cacheRead ?? price.input) +
        output * price.output),
  );
}

/** Estimated high on purpose: French text is about 2.5 characters per token. */
export const roughTokens = (text: string) => Math.ceil(text.length / 2);
