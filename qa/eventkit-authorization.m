// Exercise the native authorization path against scripted OS responses, without touching TCC or user calendars.
#import <EventKit/EventKit.h>
#import "../native/apple-events.m"
#import <assert.h>


static EKAuthorizationStatus state;
static BOOL callbackResult;
static NSError *callbackError;
static int requests, lists;

@interface CalendarAccessDouble : NSObject
@end
@implementation CalendarAccessDouble
+ (EKAuthorizationStatus)authorizationStatusForEntityType:(EKEntityType)kind {
    assert(kind == EKEntityTypeEvent);
    return state;
}
- (void)requestFullAccessToEventsWithCompletion:(EKEventStoreRequestAccessCompletionHandler)reply {
    requests++;
    reply(callbackResult, callbackError);
}
- (NSArray *)calendarsForEntityType:(EKEntityType)kind {
    assert(kind == EKEntityTypeEvent);
    lists++;
    return @[];
}
@end

static NSDictionary *exercise(NSString *action) {
    return exchangeWithStore(@{@"action":action}, CalendarAccessDouble.class);
}

int main(void) {
    @autoreleasepool {
        state = EKAuthorizationStatusDenied;
        NSDictionary *passive = exercise(@"events-status");
        assert(![passive[@"granted"] boolValue] && [passive[@"authorization"] isEqual:@"denied"] && !requests && !lists);
        callbackResult = YES;
        NSDictionary *allowed = exercise(@"events-authorize");
        assert([allowed[@"granted"] boolValue] && requests == 1 && lists == 1);
        state = EKAuthorizationStatusFullAccess;
        assert([exercise(@"events-status")[@"granted"] boolValue] && requests == 1);
        callbackResult = NO;
        assert(![exercise(@"events-authorize")[@"granted"] boolValue] && requests == 2);
        state = EKAuthorizationStatusWriteOnly;
        callbackError = [NSError errorWithDomain:@"EKErrorDomain" code:29 userInfo:nil];
        NSString *error = exercise(@"events-authorize")[@"error"];
        assert([error containsString:@"EKErrorDomain 29"] && [error containsString:@"writeOnly"]);
        state = EKAuthorizationStatusRestricted;
        assert([exercise(@"events-list")[@"error"] containsString:@"restricted"] && requests == 3);
    }
    return 0;
}
