#import <UIKit/UIKit.h>

CGFloat TSStaffRowHeight(NSString *kind, BOOL last);
void TSUpdateStaffAccent(UITableViewCell *cell, UIColor *accent);
void TSFillStaffRow(UITableViewCell *cell, NSDictionary *row, BOOL last, UIColor *accent,
                    UIImageView *photo, UITextField *username,
                    void (^submit)(NSDictionary *control, NSString *value));
