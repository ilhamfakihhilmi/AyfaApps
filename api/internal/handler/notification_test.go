package handler

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"

	"ayfa-api/internal/config"
	"ayfa-api/internal/domain"
	"ayfa-api/internal/repository"
	"ayfa-api/internal/service"
)

type mockFCMPushCall struct {
	Token string
	Title string
	Body  string
	Data  map[string]string
}

type mockFCMPusher struct {
	mu                sync.Mutex
	calls             []mockFCMPushCall
	unregisteredToken string
}

func (m *mockFCMPusher) Send(_ context.Context, token, title, body string, data map[string]string) (bool, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	m.calls = append(m.calls, mockFCMPushCall{Token: token, Title: title, Body: body, Data: data})
	if m.unregisteredToken != "" && token == m.unregisteredToken {
		return true, nil
	}
	return false, nil
}

func (m *mockFCMPusher) last() mockFCMPushCall {
	m.mu.Lock()
	defer m.mu.Unlock()
	return m.calls[len(m.calls)-1]
}

func TestSiKecilNotificationsAndReminders(t *testing.T) {
	sum := sha256.Sum256([]byte("test-key-32-bytes-long-for-aes256"))
	cfg := &config.Config{
		AppMode:              "dev",
		CORSOrigin:           "http://localhost:5173",
		EncryptionKey:        sum[:],
		PrivateSessionSecret: "test-session-secret",
		CloudTasksSecret:     "test-task-secret-xyz",
	}
	store := repository.NewMemoryStore("", true)
	pusher := &mockFCMPusher{unregisteredToken: "stale-fcm-token"}
	r := BuildRouterWithMessaging(cfg, store, nil, pusher)

	fakihTok := "dev:uid-fakih"
	intanTok := "dev:uid-intan"
	famID := "fam-ayfa-demo"

	// 0. Reference endpoint includes official CDC/IDAI ASIP storage data
	wRef := doJSON(r, "GET", "/api/v1/reference/si-kecil", "", "", nil)
	if wRef.Code != http.StatusOK || !strings.Contains(wRef.Body.String(), `"asipStorage"`) || !strings.Contains(wRef.Body.String(), "CDC") {
		t.Fatalf("expected asipStorage reference with CDC source, got %d %s", wRef.Code, wRef.Body.String()[:min(len(wRef.Body.String()), 300)])
	}

	// 1. Create baby child
	wChild := doJSON(r, "POST", "/api/v1/families/"+famID+"/children", fakihTok, "", map[string]any{
		"name":      "Alya",
		"mode":      "baby",
		"gender":    "P",
		"birthDate": time.Now().AddDate(0, -3, 0).Format("2006-01-02"),
	})
	if wChild.Code != http.StatusCreated {
		t.Fatalf("create child failed: %d %s", wChild.Code, wChild.Body.String())
	}
	var chRes struct {
		Data domain.Child `json:"data"`
	}
	_ = json.Unmarshal(wChild.Body.Bytes(), &chRes)
	childID := chRes.Data.ID

	// Register FCM tokens for Intan (one valid, one stale)
	_ = doJSON(r, "POST", "/api/v1/me/devices", intanTok, "", map[string]any{
		"deviceId": "intan-ok", "token": "valid-fcm-token", "platform": "android_pwa",
	})
	_ = doJSON(r, "POST", "/api/v1/me/devices", intanTok, "", map[string]any{
		"deviceId": "intan-stale", "token": "stale-fcm-token", "platform": "web",
	})

	// 2. Partner activity + coalescing + never notify actor + non-sensitive lock screen + stale token deletion
	for i := 0; i < 3; i++ {
		kind := []string{"breastfeed", "diaper", "pumping"}[i]
		payload := map[string]any{"kind": kind, "side": "left", "diaperType": "wet", "amountMl": 80}
		wAct := doJSON(r, "POST", "/api/v1/families/"+famID+"/children/"+childID+"/activities", fakihTok, "", payload)
		if wAct.Code != http.StatusCreated {
			t.Fatalf("create activity %s failed: %d %s", kind, wAct.Code, wAct.Body.String())
		}
	}

	// Fakih (actor) must NOT receive partner_activity notification
	wFakihNotif := doJSON(r, "GET", "/api/v1/notifications", fakihTok, "", nil)
	var fakihList struct {
		Data struct {
			Items       []domain.InAppNotification `json:"items"`
			UnreadCount int                        `json:"unreadCount"`
		} `json:"data"`
	}
	_ = json.Unmarshal(wFakihNotif.Body.Bytes(), &fakihList)
	if len(fakihList.Data.Items) != 0 {
		t.Fatalf("actor should not receive own activity notification, got %d", len(fakihList.Data.Items))
	}

	// Intan should have 1 coalesced unread notification with eventCount == 3
	wIntanNotif := doJSON(r, "GET", "/api/v1/notifications", intanTok, "", nil)
	var intanList struct {
		Data struct {
			Items       []domain.InAppNotification `json:"items"`
			UnreadCount int                        `json:"unreadCount"`
		} `json:"data"`
	}
	_ = json.Unmarshal(wIntanNotif.Body.Bytes(), &intanList)
	if len(intanList.Data.Items) != 1 || intanList.Data.Items[0].EventCount != 3 {
		t.Fatalf("expected 1 coalesced notification with eventCount=3, got count=%d body=%s", len(intanList.Data.Items), wIntanNotif.Body.String())
	}
	// Lock-screen push must use safe generic text (never child name or medical detail)
	lastPush := pusher.last()
	if strings.Contains(lastPush.Body, "Alya") || strings.Contains(lastPush.Body, "pipis") || strings.Contains(lastPush.Body, "80 ml") {
		t.Fatalf("lock-screen push leaked sensitive detail: %+v", lastPush)
	}
	// Stale FCM token should have been deleted automatically
	devs, _ := store.ListDeviceTokens(context.Background(), "uid-intan")
	if len(devs) != 1 || devs[0].DeviceID != "intan-ok" {
		t.Fatalf("expected stale token deleted and only intan-ok remaining, got %+v", devs)
	}

	// 3. Auto-reschedule diaper reminder & cancel partner pending notification on activity log
	pastTrigger := time.Now().Add(-5 * time.Minute).Format(time.RFC3339)
	wRem := doJSON(r, "POST", "/api/v1/families/"+famID+"/children/"+childID+"/reminders", fakihTok, "", map[string]any{
		"kind":            "diaper",
		"title":           "Ganti Popok",
		"scheduleMode":    "interval",
		"intervalMinutes": 180,
		"nextTriggerAt":   pastTrigger,
		"recipientScope":  "both",
	})
	if wRem.Code != http.StatusCreated {
		t.Fatalf("create diaper reminder failed: %d %s", wRem.Code, wRem.Body.String())
	}
	var remRes struct {
		Data domain.ChildReminder `json:"data"`
	}
	_ = json.Unmarshal(wRem.Body.Bytes(), &remRes)
	diaperRem := remRes.Data
	if !diaperRem.AutoReschedule {
		t.Fatalf("expected diaper reminder autoReschedule=true")
	}

	// Internal dispatch auth check: missing/wrong secret -> 401
	wUnauth := doJSON(r, "POST", "/api/v1/internal/notifications/dispatch", "", "", map[string]any{
		"familyId": famID, "childId": childID, "reminderId": diaperRem.ID,
	})
	if wUnauth.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401 for missing task secret, got %d", wUnauth.Code)
	}

	// Helper for internal dispatch with secret header
	dispatch := func(payload map[string]any) *httptest.ResponseRecorder {
		b, _ := json.Marshal(payload)
		req := httptest.NewRequest("POST", "/api/v1/internal/notifications/dispatch", bytes.NewReader(b))
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("X-Ayfa-Task-Secret", "test-task-secret-xyz")
		w := httptest.NewRecorder()
		r.ServeHTTP(w, req)
		return w
	}

	// Dispatch due diaper reminder
	wDisp1 := dispatch(map[string]any{
		"familyId": famID, "childId": childID, "reminderId": diaperRem.ID,
		"expectedVersion": diaperRem.ScheduleVersion, "idempotencyKey": "k-1",
	})
	if wDisp1.Code != http.StatusOK || !strings.Contains(wDisp1.Body.String(), `"sent":2`) {
		t.Fatalf("expected sent=2 for both parents, got %d %s", wDisp1.Code, wDisp1.Body.String())
	}
	// Duplicate dispatch with same idempotencyKey -> skipped duplicate
	wDispDup := dispatch(map[string]any{
		"familyId": famID, "childId": childID, "reminderId": diaperRem.ID,
		"expectedVersion": diaperRem.ScheduleVersion, "idempotencyKey": "k-1",
	})
	if !strings.Contains(wDispDup.Body.String(), `"skipped":"duplicate"`) {
		t.Fatalf("expected skipped=duplicate, got %s", wDispDup.Body.String())
	}

	// Confirm dispatched reminder notification carries specific title & kind (no ambiguous generic text)
	intanNotifsBefore, _ := store.ListNotifications(context.Background(), "uid-intan", 50)
	var foundSpecific bool
	for _, n := range intanNotifsBefore {
		if n.ReminderID == diaperRem.ID {
			if strings.Contains(n.SafeLockBody, "Ada pengingat terjadwal") {
				t.Fatalf("unexpected ambiguous safeLockBody: %q", n.SafeLockBody)
			}
			if !strings.Contains(n.SafeLockTitle, diaperRem.Title) && !strings.Contains(n.Title, diaperRem.Title) {
				t.Fatalf("expected reminder title %q in notification, got title=%q safe=%q", diaperRem.Title, n.Title, n.SafeLockTitle)
			}
			foundSpecific = true
		}
	}
	if !foundSpecific {
		t.Fatalf("expected dispatched diaper reminder notification in Intan inbox")
	}

	// Fakih logs diaper -> reminder shifts forward, version increments, Intan's pending reminder notif cancelled
	_ = doJSON(r, "POST", "/api/v1/families/"+famID+"/children/"+childID+"/activities", fakihTok, "", map[string]any{
		"kind": "diaper", "diaperType": "dirty",
	})
	updatedDiaperRem, _ := store.GetChildReminder(context.Background(), famID, childID, diaperRem.ID)
	if updatedDiaperRem.ScheduleVersion <= diaperRem.ScheduleVersion {
		t.Fatalf("expected scheduleVersion bumped after diaper log")
	}
	// Stale version task must be skipped
	wDispStale := dispatch(map[string]any{
		"familyId": famID, "childId": childID, "reminderId": diaperRem.ID,
		"expectedVersion": diaperRem.ScheduleVersion, "idempotencyKey": "k-stale",
	})
	if !strings.Contains(wDispStale.Body.String(), `"skipped":"stale_version"`) {
		t.Fatalf("expected skipped=stale_version, got %s", wDispStale.Body.String())
	}
	// Confirm Intan's reminder notification is cancelled
	intanNotifsAfter, _ := store.ListNotifications(context.Background(), "uid-intan", 50)
	foundCancelled := false
	for _, n := range intanNotifsAfter {
		if n.ReminderID == diaperRem.ID && n.Status == "cancelled" {
			foundCancelled = true
		}
	}
	if !foundCancelled {
		t.Fatalf("expected Intan's pending diaper reminder notification cancelled when Fakih logged it")
	}

	// 4. Medicine reminder MUST NEVER auto-reschedule
	wMedRem := doJSON(r, "POST", "/api/v1/families/"+famID+"/children/"+childID+"/reminders", fakihTok, "", map[string]any{
		"kind":           "medicine",
		"title":          "Vitamin D",
		"scheduleMode":   "fixed_times",
		"fixedTimes":     []string{"08:00", "20:00"},
		"recipientScope": "self",
		"important":      true,
	})
	var medRes struct {
		Data domain.ChildReminder `json:"data"`
	}
	_ = json.Unmarshal(wMedRem.Body.Bytes(), &medRes)
	if medRes.Data.AutoReschedule {
		t.Fatalf("medicine reminder must have autoReschedule=false")
	}
	origMedNext := medRes.Data.NextTriggerAt
	_ = doJSON(r, "POST", "/api/v1/families/"+famID+"/children/"+childID+"/activities", fakihTok, "", map[string]any{
		"kind": "medicine", "medicineName": "Vitamin D",
	})
	afterMedRem, _ := store.GetChildReminder(context.Background(), famID, childID, medRes.Data.ID)
	if afterMedRem.NextTriggerAt != origMedNext {
		t.Fatalf("medicine nextTriggerAt must NOT shift automatically: before=%s after=%s", origMedNext, afterMedRem.NextTriggerAt)
	}

	// 5. Quiet hours: normal reminder skipped, important reminder bypasses quiet hours
	_ = doJSON(r, "PUT", "/api/v1/me/notification-prefs", fakihTok, "", map[string]any{
		"quietHoursEnabled": true, "quietStart": "00:00", "quietEnd": "23:59",
	})
	if !service.IsInQuietHours(time.Now(), &domain.NotificationPreferences{QuietHoursEnabled: true, QuietStart: "00:00", QuietEnd: "23:59", Timezone: "Asia/Jakarta"}) {
		t.Fatalf("expected IsInQuietHours true")
	}
	wDispQuietNormal := dispatch(map[string]any{
		"familyId": famID, "childId": childID, "reminderId": diaperRem.ID,
		"expectedVersion": updatedDiaperRem.ScheduleVersion, "idempotencyKey": "k-quiet-n",
	})
	// Intan is NOT in quiet hours so sent=1 (Fakih skipped!)
	if !strings.Contains(wDispQuietNormal.Body.String(), `"sent":1`) {
		t.Fatalf("expected Fakih skipped during quiet hours (only Intan sent=1), got %s", wDispQuietNormal.Body.String())
	}
	wDispQuietImportant := dispatch(map[string]any{
		"familyId": famID, "childId": childID, "reminderId": medRes.Data.ID,
		"expectedVersion": afterMedRem.ScheduleVersion, "idempotencyKey": "k-quiet-i",
	})
	if !strings.Contains(wDispQuietImportant.Body.String(), `"sent":1`) {
		t.Fatalf("expected important medicine reminder to bypass quiet hours for self (sent=1), got %s", wDispQuietImportant.Body.String())
	}

	// 6. Snooze & Done actions
	wSnooze := doJSON(r, "POST", "/api/v1/families/"+famID+"/children/"+childID+"/reminders/"+medRes.Data.ID+"/action", fakihTok, "", map[string]any{
		"action": "snooze", "snoozeMinutes": 15,
	})
	if wSnooze.Code != http.StatusOK || !strings.Contains(wSnooze.Body.String(), `"snoozedUntil"`) {
		t.Fatalf("expected snoozedUntil set, got %d %s", wSnooze.Code, wSnooze.Body.String())
	}
	wDone := doJSON(r, "POST", "/api/v1/families/"+famID+"/children/"+childID+"/reminders/"+medRes.Data.ID+"/action", fakihTok, "", map[string]any{
		"action": "done",
	})
	if wDone.Code != http.StatusOK || !strings.Contains(wDone.Body.String(), `"lastCompletedBy":"uid-fakih"`) {
		t.Fatalf("expected lastCompletedBy uid-fakih, got %d %s", wDone.Code, wDone.Body.String())
	}

	// 7. Smart Alerts: ASIP near CDC/IDAI limit + low supply + add_to_shopping + upcoming immunization H-1
	_ = doJSON(r, "POST", "/api/v1/families/"+famID+"/children/"+childID+"/milk-stock", fakihTok, "", map[string]any{
		"pumpedAt": time.Now().Add(-210 * time.Minute).Format(time.RFC3339), // 3.5h ago at suhu_ruang (max 4h, warn 1h)
		"volumeMl": 120,
		"storage":  "suhu_ruang",
	})
	_ = doJSON(r, "POST", "/api/v1/families/"+famID+"/children/"+childID+"/supplies", fakihTok, "", map[string]any{
		"name": "Popok M", "category": "popok", "quantity": 1, "unit": "pack", "lowThreshold": 2,
	})
	_ = doJSON(r, "POST", "/api/v1/families/"+famID+"/children/"+childID+"/immunizations", fakihTok, "", map[string]any{
		"vaccineName": "PCV-2", "dueDate": time.Now().AddDate(0, 0, 1).Format("2006-01-02"), "status": "pending",
	})

	wEval := doJSON(r, "POST", "/api/v1/families/"+famID+"/notifications/evaluate", fakihTok, "", nil)
	if wEval.Code != http.StatusOK {
		t.Fatalf("evaluate alerts failed: %d %s", wEval.Code, wEval.Body.String())
	}
	intanAll, _ := store.ListNotifications(context.Background(), "uid-intan", 100)
	var hasAsip, hasImm bool
	var supplyNotifID string
	for _, n := range intanAll {
		if n.Category == "asip_expiry" {
			hasAsip = true
		}
		if n.Category == "immunization" {
			hasImm = true
		}
		if n.Category == "supply_low" && n.ActionType == "add_to_shopping" {
			supplyNotifID = n.ID
		}
	}
	if !hasAsip || !hasImm || supplyNotifID == "" {
		t.Fatalf("expected asip_expiry (%v), immunization (%v), and supply_low (%q)", hasAsip, hasImm, supplyNotifID)
	}
	// Trigger add_to_shopping action on low supply notification
	wShopAct := doJSON(r, "POST", "/api/v1/notifications/"+supplyNotifID+"/action", intanTok, "", map[string]any{
		"action": "add_to_shopping",
	})
	if wShopAct.Code != http.StatusOK {
		t.Fatalf("add_to_shopping action failed: %d %s", wShopAct.Code, wShopAct.Body.String())
	}
	shopItems, _ := store.ListShoppingItems(context.Background(), famID, false)
	foundSupply := false
	for _, it := range shopItems {
		if strings.Contains(it.Name, "Popok M") {
			foundSupply = true
		}
	}
	if !foundSupply {
		t.Fatalf("expected Popok M added to shopping list, got %+v", shopItems)
	}

	// 8. Live partner timers + daily summary "Last *" fields
	wTimerStart := doJSON(r, "POST", "/api/v1/families/"+famID+"/children/"+childID+"/timers/start", fakihTok, "", map[string]any{
		"kind": "breastfeed", "side": "right",
	})
	if wTimerStart.Code != http.StatusOK || !strings.Contains(wTimerStart.Body.String(), `"activeTimers"`) {
		t.Fatalf("expected activeTimers started, got %d %s", wTimerStart.Code, wTimerStart.Body.String())
	}
	wTimerStop := doJSON(r, "POST", "/api/v1/families/"+famID+"/children/"+childID+"/timers/stop", fakihTok, "", map[string]any{
		"kind": "breastfeed",
	})
	if wTimerStop.Code != http.StatusOK {
		t.Fatalf("expected timer stop 200, got %d", wTimerStop.Code)
	}
	today := time.Now().Format("2006-01-02")
	wSum := doJSON(r, "GET", "/api/v1/families/"+famID+"/children/"+childID+"/daily-summary?date="+today, fakihTok, "", nil)
	if !strings.Contains(wSum.Body.String(), `"lastBreastfeedAt"`) || !strings.Contains(wSum.Body.String(), `"lastDiaperAt"`) || !strings.Contains(wSum.Body.String(), `"pumpingCount":1`) {
		t.Fatalf("expected summary with lastBreastfeedAt, lastDiaperAt, pumpingCount=1, got %s", wSum.Body.String())
	}
}
