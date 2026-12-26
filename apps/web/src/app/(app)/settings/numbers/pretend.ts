import { examplePhone } from '@opencall/contracts';

/** Any number works with the simulator: one that looks like those of the country. */
export const pretendNumber = (country = 'FR') =>
  examplePhone(country).slice(0, -5) + String(Math.floor(Math.random() * 1e5)).padStart(5, '0');
