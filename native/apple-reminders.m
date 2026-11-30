#import <EventKit/EventKit.h>
#import <Foundation/Foundation.h>
#include <dispatch/dispatch.h>
#include <node_api.h>
#include <stdlib.h>
#include <string.h>

static NSDictionary *failure(NSString *text) {
    return @{@"error": text};
}

static NSString *authorization(void) {
    EKAuthorizationStatus status = [EKEventStore authorizationStatusForEntityType:EKEntityTypeReminder];
    if (status == EKAuthorizationStatusFullAccess) return @"granted";
    if (status == EKAuthorizationStatusNotDetermined) return @"prompt";
    return @"blocked";
}

static NSDictionary *listInfo(EKCalendar *list) {
    return @{@"id": list.calendarIdentifier ?: @"", @"name": list.title ?: @"",
             @"sourceId": list.source.sourceIdentifier ?: @"", @"source": list.source.title ?: @""};
}

static NSArray<EKCalendar *> *writableLists(EKEventStore *store) {
    NSMutableArray *lists = [NSMutableArray array];
    for (EKCalendar *list in [store calendarsForEntityType:EKEntityTypeReminder]) {
        if (list.source.sourceType == EKSourceTypeCalDAV && list.allowsContentModifications) {
            [lists addObject:list];
        }
    }
    return lists;
}

static EKCalendar *selectedList(EKEventStore *store, NSDictionary *selection) {
    for (EKCalendar *list in writableLists(store)) {
        NSDictionary *info = listInfo(list);
        if ([info[@"sourceId"] isEqual:selection[@"sourceId"]]
            && [info[@"id"] isEqual:selection[@"id"]]) return list;
    }
    return nil;
}

static NSString *dateKey(NSDateComponents *date) {
    if (!date || date.year < 1 || date.year > 9999 || date.month < 1 || date.month > 12
        || date.day < 1 || date.day > 31) return @"";
    return [NSString stringWithFormat:@"%04ld-%02ld-%02ld", (long)date.year, (long)date.month, (long)date.day];
}

static NSDictionary *snapshot(EKReminder *reminder) {
    NSDateComponents *due = reminder.dueDateComponents;
    NSString *day = dateKey(due);
    NSString *time = day.length && due.hour != NSDateComponentUndefined && due.minute != NSDateComponentUndefined
        ? [NSString stringWithFormat:@"%02ld:%02ld", (long)due.hour, (long)due.minute]
        : @"";
    NSCalendar *gregorian = [[NSCalendar alloc] initWithCalendarIdentifier:NSCalendarIdentifierGregorian];
    NSDateComponents *completed = reminder.completionDate
        ? [gregorian components:NSCalendarUnitYear | NSCalendarUnitMonth | NSCalendarUnitDay fromDate:reminder.completionDate]
        : nil;
    return @{@"id": reminder.calendarItemIdentifier ?: @"", @"externalId": reminder.calendarItemExternalIdentifier ?: @"",
             @"marker": reminder.URL.absoluteString ?: @"", @"title": reminder.title ?: @"",
             @"dueDate": day, @"time": time, @"completed": @(reminder.completed), @"completedDate": dateKey(completed),
             @"modified": @(reminder.lastModifiedDate.timeIntervalSince1970), @"recurring": @(reminder.hasRecurrenceRules)};
}

static NSDateComponents *dueComponents(NSDictionary *value, NSTimeZone *timeZone) {
    NSArray *parts = [value[@"dueDate"] componentsSeparatedByString:@"-"];
    if (parts.count != 3) return nil;
    NSDateComponents *due = [[NSDateComponents alloc] init];
    due.calendar = [[NSCalendar alloc] initWithCalendarIdentifier:NSCalendarIdentifierGregorian];
    due.year = [parts[0] integerValue];
    due.month = [parts[1] integerValue];
    due.day = [parts[2] integerValue];
    NSArray *time = [value[@"time"] componentsSeparatedByString:@":"];
    if (time.count == 2) {
        due.hour = [time[0] integerValue];
        due.minute = [time[1] integerValue];
        due.timeZone = timeZone;
    }
    return due;
}

static void applyFields(EKReminder *reminder, NSDictionary *value) {
    NSDictionary *before = snapshot(reminder);
    if (![before[@"title"] isEqual:value[@"title"]]) reminder.title = value[@"title"];
    if (![before[@"dueDate"] isEqual:value[@"dueDate"]] || ![before[@"time"] isEqual:value[@"time"]]) {
        reminder.dueDateComponents = dueComponents(value, reminder.dueDateComponents.timeZone);
    }
    if (![before[@"completed"] isEqual:value[@"completed"]]) {
        reminder.completed = [value[@"completed"] boolValue];
        if (reminder.completed && value[@"completedDate"]) {
            NSDateComponents *day = dueComponents(@{@"dueDate": value[@"completedDate"], @"time": @"12:00"}, nil);
            NSDate *completed = day ? [day.calendar dateFromComponents:day] : nil;
            if (completed) reminder.completionDate = completed;
        }
    }
}

static NSArray *writeChanges(EKEventStore *store, EKCalendar *list, NSArray<EKReminder *> *reminders, NSArray *changes) {
    NSMutableDictionary *byId = [NSMutableDictionary dictionary];
    NSMutableDictionary *byMarker = [NSMutableDictionary dictionary];
    for (EKReminder *reminder in reminders) {
        if (reminder.calendarItemIdentifier.length) byId[reminder.calendarItemIdentifier] = reminder;
        NSString *marker = reminder.URL.absoluteString;
        if (marker.length) byMarker[marker] = byMarker[marker] ? NSNull.null : reminder;
    }
    NSMutableArray *results = [NSMutableArray array];
    for (NSDictionary *change in changes) {
        NSString *kind = change[@"kind"];
        if ([kind isEqual:@"create"]) {
            NSString *marker = change[@"marker"];
            if (![marker hasPrefix:@"x-luma-todo://task/"]) {
                [results addObject:failure(@"Apple 提醒标识无效")];
                continue;
            }
            id existing = byMarker[marker];
            if (existing) {
                [results addObject:existing == NSNull.null
                    ? failure(@"提醒事项列表内存在重复的 Luma 标识")
                    : @{@"item": snapshot(existing)}];
                continue;
            }
            EKReminder *created = [EKReminder reminderWithEventStore:store];
            created.calendar = list;
            created.URL = [NSURL URLWithString:marker];
            applyFields(created, change[@"value"]);
            NSError *error = nil;
            if ([store saveReminder:created commit:YES error:&error]) {
                byMarker[marker] = created;
                [results addObject:@{@"item": snapshot(created)}];
            } else {
                [results addObject:failure(@"Apple 未保存提醒事项")];
            }
            continue;
        }
        EKReminder *reminder = byId[change[@"id"]];
        if (!reminder || reminder.hasRecurrenceRules || ![snapshot(reminder) isEqual:change[@"expected"]]) {
            [results addObject:failure(@"提醒事项已变化，请重新同步")];
            continue;
        }
        NSError *error = nil;
        if ([kind isEqual:@"delete"]) {
            [results addObject:[store removeReminder:reminder commit:YES error:&error]
                ? @{@"removed": @YES} : failure(@"Apple 未删除提醒事项")];
        } else if ([kind isEqual:@"update"]) {
            applyFields(reminder, change[@"value"]);
            [results addObject:[store saveReminder:reminder commit:YES error:&error]
                ? @{@"item": snapshot(reminder)} : failure(@"Apple 未保存提醒事项")];
        } else {
            [results addObject:failure(@"未知的提醒事项操作")];
        }
    }
    return results;
}

extern NSDictionary *exchangeCalendarEvent(NSDictionary *command);

static NSDictionary *exchange(NSDictionary *command) {
    if ([command[@"action"] hasPrefix:@"events-"]) return exchangeCalendarEvent(command);
    NSString *action = command[@"action"];
    NSString *access = authorization();
    if ([action isEqual:@"status"]) return @{@"authorization": access};

    EKEventStore *store = [[EKEventStore alloc] init];
    if ([action isEqual:@"authorize"] && [access isEqual:@"prompt"]) {
        dispatch_semaphore_t done = dispatch_semaphore_create(0);
        [store requestFullAccessToRemindersWithCompletion:^(BOOL granted, NSError *error) {
            dispatch_semaphore_signal(done);
        }];
        if (dispatch_semaphore_wait(done, dispatch_time(DISPATCH_TIME_NOW, 120 * NSEC_PER_SEC))) {
            return failure(@"等待提醒事项授权超时");
        }
        access = authorization();
        [store reset];
    }
    if ([action isEqual:@"authorize"] || [action isEqual:@"lists"]) {
        NSMutableArray *lists = [NSMutableArray array];
        if ([access isEqual:@"granted"]) {
            for (EKCalendar *list in writableLists(store)) [lists addObject:listInfo(list)];
        }
        return @{@"authorization": access, @"lists": lists};
    }
    if (![access isEqual:@"granted"]) return failure(@"请在系统设置中授权 Luma Todo 访问提醒事项");

    EKCalendar *list = selectedList(store, command[@"list"]);
    if (!list) return failure(@"找不到所选的 iCloud 提醒事项列表");
    NSPredicate *predicate = [store predicateForRemindersInCalendars:@[list]];
    dispatch_semaphore_t done = dispatch_semaphore_create(0);
    __block NSArray<EKReminder *> *reminders = nil;
    [store fetchRemindersMatchingPredicate:predicate completion:^(NSArray<EKReminder *> *items) {
        reminders = items;
        dispatch_semaphore_signal(done);
    }];
    if (dispatch_semaphore_wait(done, dispatch_time(DISPATCH_TIME_NOW, 30 * NSEC_PER_SEC)) || !reminders) {
        return failure(@"Apple 未返回提醒事项列表，请稍后重试");
    }

    if ([action isEqual:@"read"]) {
        NSMutableArray *items = [NSMutableArray arrayWithCapacity:reminders.count];
        for (EKReminder *reminder in reminders) [items addObject:snapshot(reminder)];
        return @{@"list": listInfo(list), @"items": items};
    }
    if ([action isEqual:@"write"]) {
        return @{@"results": writeChanges(store, list, reminders, command[@"changes"])};
    }
    return failure(@"未知的提醒事项操作");
}

typedef struct {
    napi_async_work work;
    napi_deferred deferred;
    char *input;
    char *output;
} Request;

static void execute(napi_env env, void *data) {
    Request *request = data;
    @autoreleasepool {
        NSDictionary *result = nil;
        @try {
            NSData *input = [NSData dataWithBytes:request->input length:strlen(request->input)];
            id command = [NSJSONSerialization JSONObjectWithData:input options:0 error:NULL];
            result = [command isKindOfClass:NSDictionary.class] ? exchange(command) : failure(@"提醒事项参数无效");
        } @catch (NSException *exception) {
            result = failure(@"Apple 无法处理该提醒事项操作");
        }
        NSData *encoded = [NSJSONSerialization dataWithJSONObject:result options:0 error:NULL];
        NSString *output = [[NSString alloc] initWithData:encoded encoding:NSUTF8StringEncoding];
        request->output = output ? strdup(output.UTF8String) : NULL;
    }
}

static void complete(napi_env env, napi_status status, void *data) {
    Request *request = data;
    napi_value result;
    if (status == napi_ok && request->output) {
        napi_create_string_utf8(env, request->output, NAPI_AUTO_LENGTH, &result);
        napi_resolve_deferred(env, request->deferred, result);
    } else {
        napi_create_string_utf8(env, "Apple Reminders request failed", NAPI_AUTO_LENGTH, &result);
        napi_create_error(env, NULL, result, &result);
        napi_reject_deferred(env, request->deferred, result);
    }
    napi_delete_async_work(env, request->work);
    free(request->input);
    free(request->output);
    free(request);
}

static napi_value request(napi_env env, napi_callback_info info) {
    size_t count = 1;
    size_t length;
    napi_value arg, name, promise;
    napi_get_cb_info(env, info, &count, &arg, NULL, NULL);
    if (count != 1 || napi_get_value_string_utf8(env, arg, NULL, 0, &length) != napi_ok) {
        napi_throw_type_error(env, NULL, "Expected an Apple Reminders JSON request");
        return NULL;
    }
    Request *pending = calloc(1, sizeof(Request));
    if (pending) pending->input = malloc(length + 1);
    if (!pending || !pending->input) {
        free(pending);
        napi_throw_error(env, NULL, "Unable to allocate an Apple Reminders request");
        return NULL;
    }
    napi_get_value_string_utf8(env, arg, pending->input, length + 1, NULL);
    napi_create_string_utf8(env, "Apple Reminders", NAPI_AUTO_LENGTH, &name);
    napi_create_promise(env, &pending->deferred, &promise);
    napi_status status = napi_create_async_work(env, NULL, name, execute, complete, pending, &pending->work);
    if (status == napi_ok) status = napi_queue_async_work(env, pending->work);
    if (status != napi_ok) {
        if (pending->work) napi_delete_async_work(env, pending->work);
        free(pending->input);
        free(pending);
        napi_throw_error(env, NULL, "Unable to queue an Apple Reminders request");
        return NULL;
    }
    return promise;
}

NAPI_MODULE_INIT() {
    napi_value method;
    napi_create_function(env, "exchange", NAPI_AUTO_LENGTH, request, NULL, &method);
    napi_set_named_property(env, exports, "exchange", method);
    return exports;
}
