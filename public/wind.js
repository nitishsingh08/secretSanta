/**
 * Shared winter wind field so swaying trees, wind-driven snowfall,
 * and breaking snow chunks from the frozen card respond to the same gusts.
 */
export function getWindFactor(tSec) {
  return 0.45 + 0.4 * Math.sin(tSec * 0.9) + 0.15 * Math.sin(tSec * 2.3);
}

export function getWindVelocityAt(x, y, tSec) {
  const baseGust = getWindFactor(tSec);
  const gustWave = Math.sin(tSec * 0.68 - x * 0.0022 + y * 0.0012) * 0.48;
  const microEddy = Math.sin(tSec * 2.35 + y * 0.015 + x * 0.006) * 0.28;
  const liftEddy = Math.cos(tSec * 1.65 - x * 0.005 + y * 0.008) * 0.24;

  return {
    gust: baseGust,
    // Predominantly left-to-right breeze with natural gust surges
    wx: 0.85 + baseGust * 2.15 + gustWave * 0.95 + microEddy,
    // Subtle vertical air currents during gusts
    wy: liftEddy * (0.25 + Math.max(0, baseGust) * 0.4),
  };
}
