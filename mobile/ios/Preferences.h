#import "ClassicStyle.h"
typedef void (^TSPreferenceAction)(NSString *key, NSString *value);
UIStackView *TSPreferences(NSDictionary *model, UIColor *accent, CGFloat width,
                           TSPreferenceAction change);
UIStackView *TSMenu(NSArray<NSDictionary *> *rows, TSPreferenceAction select);
