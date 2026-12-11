#import "../NativeLibrary.h"

@interface NativeLibrary (RowTests)
- (void)render:(NSDictionary *)model;
- (void)buildHeader;
@end

// UIKit can lay out its old visible cells inside either of these synchronous calls.
// Inject the callback at those precise points instead of relying on keyboard timing.
@interface ProbeView : UIView
@property(nonatomic, copy) void (^duringEndEditing)(void);
@end
@implementation ProbeView
- (BOOL)endEditing:(BOOL)force {
  if (self.duringEndEditing) self.duringEndEditing();
  return [super endEditing:force];
}
@end
@interface ProbeLibrary : NativeLibrary
@property(nonatomic, copy) void (^duringHeader)(void);
@property(nonatomic) NSInteger actions;
@end
@implementation ProbeLibrary
- (void)loadView { self.view = [ProbeView new]; }
- (void)buildHeader {
  if (self.duringHeader) self.duringHeader();
  [super buildHeader];
}
- (void)act:(NSString *)action value:(NSString *)value { self.actions++; }
@end

static void check(BOOL condition, NSString *message) {
  if (!condition) [NSException raise:@"RowTestFailure" format:@"%@", message];
}
static NSDictionary *screen(NSString *page, NSUInteger count) {
  NSMutableArray *rows = [NSMutableArray array];
  for (NSUInteger i = 0; i < count; i++) {
    NSString *name = [NSString stringWithFormat:@"%@ %lu", page, (unsigned long)i];
    [rows addObject:@{@"title":name, @"kind":@"section", @"action":@"test"}];
  }
  return @{@"page":page, @"tab":@"library", @"title":page, @"owner":@"fixture",
           @"preferences":@{@"theme":@"dark"}, @"rows":[rows copy], @"search":@YES};
}
static void exercise(ProbeLibrary *library) {
  [UIView setAnimationsEnabled:NO];
  UITableView *table = [library valueForKey:@"table"];
  ProbeView *view = (ProbeView *)library.view;
  NSIndexPath *sixth = [NSIndexPath indexPathForRow:5 inSection:0];
  [library render:screen(@"search", 6)];
  [table layoutIfNeeded];
  void (^checkOldCell)(void) = ^{
    check([table.dataSource tableView:table numberOfRowsInSection:0] == 6, @"Early row count change");
    UITableViewCell *cell = [table.dataSource tableView:table cellForRowAtIndexPath:sixth];
    UILabel *label = (UILabel *)cell.contentView.subviews.firstObject;
    check([label isKindOfClass:UILabel.class] && [label.text isEqual:@"search 5"], @"Lost outgoing cell");
    check([table.delegate tableView:table heightForRowAtIndexPath:sixth] == 53, @"Lost outgoing height");
  };
  __block BOOL dismissed = NO, rebuilt = NO;
  view.duringEndEditing = ^{ dismissed = YES; checkOldCell(); };
  library.duringHeader = ^{ rebuilt = YES; checkOldCell(); };
  [library render:screen(@"import", 5)];
  view.duringEndEditing = nil;
  library.duringHeader = nil;
  check(dismissed && rebuilt && [table numberOfRowsInSection:0] == 5, @"Missing table transition");
  for (NSIndexPath *late in @[sixth, [NSIndexPath indexPathForRow:0 inSection:1]]) {
    UITableViewCell *empty = [table.dataSource tableView:table cellForRowAtIndexPath:late];
    check(empty && !empty.userInteractionEnabled, @"Late cell exposed a control");
    [table.delegate tableView:table didSelectRowAtIndexPath:late];
  }
  check(!library.actions, @"Late selection ran an action");
  [library render:screen(@"import", 0)];
  check([table numberOfRowsInSection:0] == 0, @"Same-screen filter did not clear the table");
  [library render:screen(@"import", 8)];
  check([table numberOfRowsInSection:0] == 8, @"Same-screen filter did not restore rows");
  for (NSNumber *count in @[@5, @8, @3]) {
    NSMutableDictionary *m = [screen(@"dashboard", count.unsignedIntegerValue) mutableCopy];
    m[@"staffPreviewTarget"] = @"fixture";
    [library render:[m copy]];
    check([table numberOfRowsInSection:0] == count.integerValue, @"Staff batch count mismatch");
  }
}

@interface RowTestApp : UIResponder <UIApplicationDelegate>
@property(nonatomic, strong) UIWindow *window;
@end
@implementation RowTestApp
- (BOOL)application:(UIApplication *)application didFinishLaunchingWithOptions:(NSDictionary *)opts {
  self.window = [[UIWindow alloc] initWithFrame:UIScreen.mainScreen.bounds];
  ProbeLibrary *library = [ProbeLibrary new];
  self.window.rootViewController = library;
  [self.window makeKeyAndVisible];
  dispatch_async(dispatch_get_main_queue(), ^{
    NSString *result = @"PASS";
    @try { exercise(library); }
    @catch (NSException *exception) { result = exception.description; }
    NSString *path = [NSHomeDirectory() stringByAppendingPathComponent:@"Documents/result.txt"];
    [result writeToFile:path atomically:YES encoding:NSUTF8StringEncoding error:nil];
  });
  return YES;
}
@end
int main(int argc, char **argv) {
  @autoreleasepool { return UIApplicationMain(argc, argv, nil, NSStringFromClass(RowTestApp.class)); }
}
