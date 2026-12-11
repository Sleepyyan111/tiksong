// Portable regression check: cc -std=c11 AccentContrast.c -lm -o contrast && ./contrast
#include "../AccentContrast.h"
#include <stdio.h>
#include <stdlib.h>

static double textMin = 21, inkMin = 21, railMin = 21;
static unsigned cases;

static double contrast(unsigned a, unsigned b) {
  double x = TSLuminance(a), y = TSLuminance(b);
  return (fmax(x, y) + .05) / (fmin(x, y) + .05);
}

static void check(unsigned source, int light) {
  // Six backgrounds, card and bottom navigation, in ClassicStyle order.
  static const unsigned surfaces[2][8] = {
      {0x191a1d, 0, 0x221c18, 0x121d2b, 0x14241a, 0x241925, 0x28292e, 0x101114},
      {0xf8f8fa, 0xffffff, 0xfaf5ef, 0xf0f6fc, 0xf2f9f2, 0xfaf3fa, 0xe9eaee, 0xf1f1f4}};
  unsigned accent = TSReadableAccent(source, light);
  for (unsigned i = 0; i < 8; i++)
    textMin = fmin(textMin, contrast(accent, surfaces[light][i]));
  inkMin = fmin(inkMin, contrast(accent, TSAccentInkRGB(accent)));
  railMin = fmin(railMin, contrast(accent, light ? 0xbec1c9 : 0x484a50));
  if (textMin < 4.5 || inkMin < 4.5 || railMin < 3 ||
      (TSNeutral(source) && !TSNeutral(accent))) {
    fprintf(stderr, "Failed #%06x -> #%06x in %s mode (text %.2f, ink %.2f, rail %.2f)\n",
            source, accent, light ? "light" : "dark", textMin, inkMin, railMin);
    exit(1);
  }
  cases++;
}

int main(void) {
  static const unsigned presets[] = {0xfb5654, 0xf24483, 0xf6a322, 0x9bd348, 0x21baad,
                                     0x20abe5, 0xa580ef, 0x71dba9, 0xecc750, 0xdedede,
                                     0xe1e5eb, 0xadb8c6, 0xfff6f1, 0xf1f6ff};
  for (int light = 0; light <= 1; light++) {
    for (unsigned i = 0; i < 256; i++) check(i * 0x010101, light);
    for (unsigned i = 0; i < sizeof presets / sizeof *presets; i++) check(presets[i], light);
    for (unsigned r = 0; r < 256; r += 15)
      for (unsigned g = 0; g < 256; g += 15)
        for (unsigned b = 0; b < 256; b += 15)
          check((r << 16) | (g << 8) | b, light);
  }
  printf("%u cases passed. Minimum ratios: text %.2f, ink %.2f, progress %.2f.\n",
         cases, textMin, inkMin, railMin);
  return 0;
}
