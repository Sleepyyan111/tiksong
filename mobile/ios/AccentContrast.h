#pragma once
#include <math.h>

static inline double TSLinearChannel(unsigned byte) {
  double value = byte / 255.0;
  return value <= .04045 ? value / 12.92 : pow((value + .055) / 1.055, 2.4);
}

static inline double TSLuminance(unsigned rgb) {
  return .2126 * TSLinearChannel((rgb >> 16) & 255) +
         .7152 * TSLinearChannel((rgb >> 8) & 255) + .0722 * TSLinearChannel(rgb & 255);
}

static inline int TSNeutral(unsigned rgb) {
  unsigned r = rgb >> 16, g = (rgb >> 8) & 255, b = rgb & 255;
  return fmax(r, fmax(g, b)) - fmin(r, fmin(g, b)) <= 22;
}

static inline unsigned TSReadableAccent(unsigned rgb, int light) {
  unsigned r = rgb >> 16, g = (rgb >> 8) & 255, b = rgb & 255;
  if (TSNeutral(rgb)) {
    // Keep the cover's tonal variation within a silver or graphite range.
    double tone = (.2126 * r + .7152 * g + .0722 * b) / 255;
    unsigned level = (unsigned)lround(light ? 36 + 28 * tone : 188 + 56 * tone);
    return ((level - 2) << 16) | (level << 8) | (level + 4);
  }
  // Reserve enough contrast for text on tinted panels and for thin progress
  // bars on their unfilled tracks. Only shift colors outside that range.
  unsigned result = rgb;
  for (unsigned step = 1; step <= 32; step++) {
    double luminance = TSLuminance(result);
    if (light ? luminance <= .105 : luminance >= .35) break;
    unsigned base = light ? 0 : 255 * step;
    unsigned weight = 32 - step;
    result = (((r * weight + base) / 32) << 16) |
             (((g * weight + base) / 32) << 8) | ((b * weight + base) / 32);
  }
  return result;
}

static inline unsigned TSAccentInkRGB(unsigned rgb) {
  return TSLuminance(rgb) > .20 ? 0x111216 : 0xffffff;
}
