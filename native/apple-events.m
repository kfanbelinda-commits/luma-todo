#import <CoreGraphics/CoreGraphics.h>
#import <EventKit/EventKit.h>
#import <Foundation/Foundation.h>

static NSString *hexColor(CGColorRef cgColor) {
    if (!cgColor) return @"";
    CGColorSpaceRef srgb = CGColorSpaceCreateWithName(kCGColorSpaceSRGB);
    if (!srgb) return @"";
    CGColorRef converted = CGColorCreateCopyByMatchingToColorSpace(srgb, kCGRenderingIntentDefault, cgColor, NULL);
    CGColorSpaceRelease(srgb);
    if (!converted) return @"";
    const CGFloat *comps = CGColorGetComponents(converted);
    size_t count = CGColorGetNumberOfComponents(converted);
    NSString *result = @"";
    if (comps && count >= 3) {
        int r = (int)llround(fmin(1.0, fmax(0.0, comps[0])) * 255.0);
        int g = (int)llround(fmin(1.0, fmax(0.0, comps[1])) * 255.0);
        int b = (int)llround(fmin(1.0, fmax(0.0, comps[2])) * 255.0);
        result = [NSString stringWithFormat:@"#%02x%02x%02x", r, g, b];
    }
    CGColorRelease(converted);
    return result;
}

static NSDictionary *errorResult(NSString *message) { return @{@"error": message}; }

static NSDateFormatter *formatter(NSString *format, NSTimeZone *zone) {
    NSDateFormatter *result = [NSDateFormatter new];
    result.locale = [NSLocale localeWithLocaleIdentifier:@"en_US_POSIX"];
    result.calendar = [[NSCalendar alloc] initWithCalendarIdentifier:NSCalendarIdentifierGregorian];
    result.timeZone = zone ?: NSTimeZone.localTimeZone;
    result.dateFormat = format;
    return result;
}

static BOOL writable(EKCalendar *calendar) {
    return calendar && calendar.allowsContentModifications
        && calendar.type != EKCalendarTypeBirthday && !calendar.subscribed;
}

static NSDictionary *record(EKEvent *event) {
    // Luma displays timed events in the Mac's local time. All-day dates are floating days.
    NSTimeZone *zone = event.allDay ? event.timeZone : NSTimeZone.localTimeZone;
    NSDateFormatter *day = formatter(@"yyyy-MM-dd", zone);
    NSDateFormatter *clock = formatter(@"HH:mm", zone);
    NSDate *end = event.endDate;
    if (event.allDay && [end compare:event.startDate] == NSOrderedDescending)
        end = [end dateByAddingTimeInterval:-1]; // EventKit's all-day end is exclusive.
    return @{@"id": event.calendarItemIdentifier ?: @"", @"uid": event.calendarItemExternalIdentifier ?: @"",
        @"marker": event.URL.absoluteString ?: @"", @"title": event.title ?: @"", @"notes": event.notes ?: @"",
        @"dueDate": [day stringFromDate:event.startDate] ?: @"", @"endDate": [day stringFromDate:end] ?: @"",
        @"time": event.allDay ? @"" : [clock stringFromDate:event.startDate] ?: @"",
        @"endTime": event.allDay ? @"" : [clock stringFromDate:end] ?: @"",
        @"modified": @(event.lastModifiedDate.timeIntervalSince1970),
        @"calendarColor": hexColor(event.calendar.CGColor),
        @"unsupported": @(event.hasRecurrenceRules || event.isDetached || event.hasAttendees || event.organizer != nil),
        @"cancelled": @(event.status == EKEventStatusCanceled)};
}

static NSArray *inRange(EKEventStore *store, EKCalendar *calendar, NSDate *start, NSDate *end) {
    return [store eventsMatchingPredicate:[store predicateForEventsWithStartDate:start endDate:end calendars:@[calendar]]];
}

static NSString *accessName(EKAuthorizationStatus status) {
    switch (status) {
        case EKAuthorizationStatusNotDetermined: return @"notDetermined";
        case EKAuthorizationStatusRestricted: return @"restricted";
        case EKAuthorizationStatusDenied: return @"denied";
        case EKAuthorizationStatusWriteOnly: return @"writeOnly";
        case EKAuthorizationStatusFullAccess: return @"fullAccess";
        default: return [NSString stringWithFormat:@"unknown(%ld)", (long)status];
    }
}

static NSDictionary *exchangeWithStore(NSDictionary *cmd, Class storeClass) {
    NSString *action = cmd[@"action"];
    EKAuthorizationStatus access = [storeClass authorizationStatusForEntityType:EKEntityTypeEvent];
    EKEventStore *store = [storeClass new];
    BOOL fullAccess = access == EKAuthorizationStatusFullAccess;
    if ([action isEqual:@"events-authorize"]) {
        // Explicit user request. EventKit decides whether a prompt is needed.
        dispatch_semaphore_t wait = dispatch_semaphore_create(0);
        __block BOOL allowed = NO;
        __block NSError *requestError = nil;
        [store requestFullAccessToEventsWithCompletion:^(BOOL granted, NSError *error) {
            allowed = granted;
            requestError = error;
            dispatch_semaphore_signal(wait);
        }];
        if (dispatch_semaphore_wait(wait, dispatch_time(DISPATCH_TIME_NOW, 120 * NSEC_PER_SEC)))
            return errorResult(@"等待日历授权超时");
        access = [storeClass authorizationStatusForEntityType:EKEntityTypeEvent];
        if (requestError) {
            return errorResult([NSString stringWithFormat:@"日历授权失败（%@ %ld，%@）：%@",
                requestError.domain, (long)requestError.code, accessName(access), requestError.localizedDescription]);
        }
        fullAccess = allowed;
    }
    if ([action isEqual:@"events-authorize"] || [action isEqual:@"events-status"]) {
        NSMutableArray *calendars = [NSMutableArray array];
        if (fullAccess) {
            for (EKCalendar *c in [store calendarsForEntityType:EKEntityTypeEvent]) {
                if (writable(c)) [calendars addObject:@{@"id":c.calendarIdentifier, @"name":c.title ?: @"", @"source":c.source.title ?: @"", @"color":hexColor(c.CGColor)}];
            }
        }
        return @{@"granted":@(fullAccess), @"authorization":accessName(access), @"calendars":calendars};
    }
    if (!fullAccess) return errorResult([NSString stringWithFormat:@"请在系统设置 → 隐私与安全性 → 日历中允许完全访问（%@）", accessName(access)]);
    EKCalendar *calendar = [store calendarWithIdentifier:cmd[@"calendarId"]];
    if (!writable(calendar) || !(calendar.allowedEntityTypes & EKEntityMaskEvent)) return errorResult(@"所选日历不可用或只读，请重新选择");
    if ([action isEqual:@"events-list"]) {
        // EventKit limits range queries to four years. Linked items beyond the window are fetched by ID.
        NSDate *today = NSDate.date;
        NSCalendar *cal = NSCalendar.currentCalendar;
        NSDate *start = [cal dateByAddingUnit:NSCalendarUnitYear value:-1 toDate:today options:0];
        NSDate *end = [cal dateByAddingUnit:NSCalendarUnitYear value:2 toDate:today options:0];
        NSMutableArray *items = [NSMutableArray array];
        for (EKEvent *event in inRange(store, calendar, start, end)) [items addObject:record(event)];
        return @{@"items":items};
    }
    EKCalendarItem *item = [cmd[@"id"] length] ? [store calendarItemWithIdentifier:cmd[@"id"]] : nil;
    if (![item isKindOfClass:EKEvent.class] || ![item.calendar.calendarIdentifier isEqual:calendar.calendarIdentifier]) item = nil;
    if (!item && [cmd[@"uid"] length]) {
        for (EKCalendarItem *candidate in [store calendarItemsWithExternalIdentifier:cmd[@"uid"]]) {
            if ([candidate isKindOfClass:EKEvent.class] && [candidate.calendar.calendarIdentifier isEqual:calendar.calendarIdentifier]) {
                if (item) return errorResult(@"日历中有相同标识的多个日程，已停止读写");
                item = candidate;
            }
        }
    }
    EKEvent *event = (EKEvent *)item;
    if ([action isEqual:@"events-get"]) return @{@"item":event ? record(event) : NSNull.null};
    NSDictionary *expected = cmd[@"expected"];
    if (expected && (!event || ![record(event) isEqual:expected])) return @{@"changed":@YES};
    if (event && (!expected || [record(event)[@"unsupported"] boolValue])) return @{@"changed":@YES};
    NSError *error = nil;
    if ([action isEqual:@"events-remove"]) {
        if (!expected || !event) return errorResult(@"缺少要删除的日程版本");
        return [store removeEvent:event span:EKSpanThisEvent commit:YES error:&error] ? @{} : errorResult(error.localizedDescription ?: @"删除日程失败");
    }
    if (![action isEqual:@"events-put"]) return errorResult(@"未知的系统日历操作");
    NSDictionary *v = cmd[@"value"];
    BOOL allDay = ![v[@"time"] length];
    NSTimeZone *zone = allDay && event.allDay ? event.timeZone : NSTimeZone.localTimeZone;
    NSDateFormatter *stamp = formatter(@"yyyy-MM-dd HH:mm", zone);
    NSDate *start = [stamp dateFromString:[NSString stringWithFormat:@"%@ %@", v[@"dueDate"], allDay ? @"00:00" : v[@"time"]]];
    NSDate *end = [stamp dateFromString:[NSString stringWithFormat:@"%@ %@", v[@"endDate"], allDay ? @"00:00" : v[@"endTime"]]];
    if (!start || !end || [end compare:start] == NSOrderedAscending) return errorResult(@"日程起止时间无效");
    if (allDay) {
        NSCalendar *gregorian = [stamp.calendar copy];
        gregorian.timeZone = stamp.timeZone;
        end = [gregorian dateByAddingUnit:NSCalendarUnitDay value:1 toDate:end options:0];
    }
    if (!event) {
        NSString *marker = cmd[@"marker"];
        if (![marker hasPrefix:@"x-luma-todo://event/"]) return errorResult(@"缺少 Luma 日程标识");
        for (EKEvent *existing in inRange(store, calendar, [start dateByAddingTimeInterval:-86400], [start dateByAddingTimeInterval:86400])) {
            if ([existing.URL.absoluteString isEqual:marker]) return @{@"item":record(existing)};
        }
        event = [EKEvent eventWithEventStore:store];
        event.calendar = calendar;
        event.URL = [NSURL URLWithString:marker];
    }
    if (!expected || ![expected[@"title"] isEqual:v[@"title"]]) event.title = v[@"title"];
    if (!expected || ![expected[@"notes"] isEqual:v[@"notes"]]) event.notes = v[@"notes"];
    if (!expected || ![expected[@"dueDate"] isEqual:v[@"dueDate"]] || ![expected[@"time"] isEqual:v[@"time"]]
        || ![expected[@"endDate"] isEqual:v[@"endDate"]] || ![expected[@"endTime"] isEqual:v[@"endTime"]]) {
        event.allDay = allDay;
        event.startDate = start;
        event.endDate = end;
    }
    if (![store saveEvent:event span:EKSpanThisEvent commit:YES error:&error]) return errorResult(error.localizedDescription ?: @"保存日程失败");
    return @{@"item":record(event)};
}

NSDictionary *exchangeCalendarEvent(NSDictionary *cmd) {
    return exchangeWithStore(cmd, EKEventStore.class);
}
