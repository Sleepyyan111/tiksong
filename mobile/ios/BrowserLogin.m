#import "BrowserLogin.h"
#import <arpa/inet.h>
#import <poll.h>
#import <sys/socket.h>
#import <unistd.h>

@interface BrowserLogin ()
@property(atomic) BOOL cancelled;
@property(nonatomic, copy) NSString *attempt;
@property(nonatomic, copy) NSString *host;
@property(nonatomic, strong) NSData *landing;
@end

static BOOL writeData(int fd, NSData *data) {
    const uint8_t *bytes = data.bytes;
    for (NSUInteger sent = 0; sent < data.length;) {
        ssize_t count = send(fd, bytes + sent, data.length - sent, 0);
        if (count < 1) return NO;
        sent += count;
    }
    return YES;
}

static void respond(int fd, NSString *status, NSData *body) {
    NSString *head = [NSString stringWithFormat:@"HTTP/1.1 %@\r\nContent-Type: text/html; charset=utf-8\r\n"
        "Cache-Control: no-store\r\nReferrer-Policy: no-referrer\r\nX-Frame-Options: DENY\r\n"
        "Content-Security-Policy: default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'\r\n"
        "Connection: close\r\nContent-Length: %lu\r\n\r\n", status, (unsigned long)body.length];
    if (writeData(fd, [head dataUsingEncoding:NSASCIIStringEncoding])) writeData(fd, body);
}

@implementation BrowserLogin
- (NSURL *)startWithCompletion:(void (^)(NSData *session))completion {
    int listener = socket(AF_INET, SOCK_STREAM, 0);
    if (listener < 0) return nil;
    struct sockaddr_in addr = {.sin_len = sizeof(addr), .sin_family = AF_INET, .sin_addr.s_addr = htonl(INADDR_LOOPBACK)};
    socklen_t len = sizeof(addr);
    if (bind(listener, (struct sockaddr *)&addr, len) || listen(listener, 4) || getsockname(listener, (struct sockaddr *)&addr, &len)) {
        close(listener); return nil;
    }
    self.host = [NSString stringWithFormat:@"127.0.0.1:%u", ntohs(addr.sin_port)];
    self.attempt = NSUUID.UUID.UUIDString;
    self.landing = [NSData dataWithContentsOfURL:[[NSBundle mainBundle] URLForResource:@"auth-return" withExtension:@"html"]];
    NSString *callback = [NSString stringWithFormat:@"http://%@/iframe-oauth/callback?attempt=%@", self.host, self.attempt];
    NSURLComponents *url = [NSURLComponents componentsWithString:@"https://tiksong.lovable.app/~oauth/initiate"];
    url.queryItems = @[[NSURLQueryItem queryItemWithName:@"provider" value:@"google"],
                       [NSURLQueryItem queryItemWithName:@"state" value:self.attempt],
                       [NSURLQueryItem queryItemWithName:@"redirect_uri" value:callback]];
    dispatch_async(dispatch_get_global_queue(QOS_CLASS_USER_INITIATED, 0), ^{
        NSTimeInterval deadline = NSProcessInfo.processInfo.systemUptime + 300;
        NSData *session = nil;
        while (!self.cancelled && !session && NSProcessInfo.processInfo.systemUptime < deadline) {
            @autoreleasepool {
                struct pollfd descriptor = {listener, POLLIN, 0};
                if (poll(&descriptor, 1, 350) < 1) continue;
                int client = accept(listener, NULL, NULL);
                if (client < 0) break;
                int quiet = 1;
                struct timeval timeout = {2, 0};
                setsockopt(client, SOL_SOCKET, SO_NOSIGPIPE, &quiet, sizeof(quiet));
                setsockopt(client, SOL_SOCKET, SO_RCVTIMEO, &timeout, sizeof(timeout));
                setsockopt(client, SOL_SOCKET, SO_SNDTIMEO, &timeout, sizeof(timeout));
                session = [self handle:client];
                close(client);
            }
        }
        close(listener);
        dispatch_async(dispatch_get_main_queue(), ^{ if (!self.cancelled) completion(session); });
    });
    return url.URL;
}
- (void)cancel { self.cancelled = YES; }
- (NSData *)handle:(int)fd {
    NSMutableData *request = [NSMutableData data];
    NSData *delimiter = [@"\r\n\r\n" dataUsingEncoding:NSASCIIStringEncoding];
    NSRange end = NSMakeRange(NSNotFound, 0);
    uint8_t buffer[4096];
    while (end.location == NSNotFound && request.length < 16384) {
        ssize_t count = recv(fd, buffer, sizeof(buffer), 0);
        if (count <= 0) return nil;
        [request appendBytes:buffer length:count];
        end = [request rangeOfData:delimiter options:0 range:NSMakeRange(0, request.length)];
    }
    if (end.location == NSNotFound) return nil;
    NSString *headers = [[NSString alloc] initWithData:[request subdataWithRange:NSMakeRange(0, end.location)] encoding:NSASCIIStringEncoding];
    NSArray *lines = [headers componentsSeparatedByString:@"\r\n"];
    NSArray *requestLine = [lines.firstObject componentsSeparatedByString:@" "];
    if (requestLine.count != 3 || ![requestLine[1] hasPrefix:@"/"]) return nil;
    NSMutableDictionary *fields = [NSMutableDictionary dictionary];
    for (NSString *line in lines) {
        NSRange colon = [line rangeOfString:@":"];
        if (colon.location != NSNotFound)
            fields[[line substringToIndex:colon.location].lowercaseString] = [[line substringFromIndex:NSMaxRange(colon)]
                stringByTrimmingCharactersInSet:NSCharacterSet.whitespaceCharacterSet];
    }
    NSURLComponents *target = [NSURLComponents componentsWithString:requestLine[1]];
    NSString *attempt = nil;
    for (NSURLQueryItem *item in target.queryItems) if ([item.name isEqualToString:@"attempt"]) attempt = item.value;
    if (![fields[@"host"] isEqual:self.host] || ![self.attempt isEqual:attempt]) { respond(fd, @"404 Not Found", nil); return nil; }
    if ([requestLine[0] isEqual:@"GET"] && [target.path isEqual:@"/iframe-oauth/callback"]) { respond(fd, @"200 OK", self.landing); return nil; }
    if (![requestLine[0] isEqual:@"POST"] || ![target.path isEqual:@"/complete"] ||
        ![fields[@"origin"] isEqual:[@"http://" stringByAppendingString:self.host]] || ![fields[@"content-type"] isEqual:@"application/json"]) {
        respond(fd, @"403 Forbidden", nil); return nil;
    }
    NSInteger size = [fields[@"content-length"] integerValue];
    if (size <= 0 || size > 32768) return nil;
    NSUInteger offset = NSMaxRange(end);
    while (request.length < offset + size) {
        ssize_t count = recv(fd, buffer, MIN(sizeof(buffer), offset + size - request.length), 0);
        if (count <= 0) return nil;
        [request appendBytes:buffer length:count];
    }
    NSData *body = [request subdataWithRange:NSMakeRange(offset, size)];
    id json = [NSJSONSerialization JSONObjectWithData:body options:0 error:nil];
    if (![json isKindOfClass:NSDictionary.class]) return nil;
    for (NSString *key in @[@"access_token", @"refresh_token"])
        if (![json[key] isKindOfClass:NSString.class] || ![json[key] length]) return nil;
    NSData *session = [NSJSONSerialization dataWithJSONObject:@{@"access_token":json[@"access_token"], @"refresh_token":json[@"refresh_token"]} options:0 error:nil];
    respond(fd, @"200 OK", nil);
    return session;
}
@end
