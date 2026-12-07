#pragma once
#include <math.h>

// Leave room for title, scrubber, transport and volume on shorter iPhones.
static inline double TSPlayerCoverSide(double width, double height) {
  double available = fmin(width - 56, fmin(height * .42, height - 310));
  return fmax(80, fmin(360, available));
}
static inline double TSSwipeAngle(double x, double width) {
  return fmax(-1, fmin(1, x / fmax(1, width))) * .085;
}
static inline int TSSkipDirection(double x, double velocity, double width) {
  if (fabs(x) >= fmax(32, width * .22) ||
      (fabs(x) >= 16 && fabs(velocity) > 550 && x * velocity > 0))
    return x < 0 ? 1 : -1;
  return 0;
}
