package service

import (
	"context"
	"errors"
	"strings"
	"testing"
	"time"

	"ayfa-api/internal/domain"
	"ayfa-api/internal/repository"
)

type sentWebPushCall struct {
	DeviceID string
	Title    string
	Body     string
	Data     map[string]string
}

type mockWebPushSender struct {
	calls []sentWebPushCall
	stale map[string]bool
}

func (m *mockWebPushSender) SendWebPush(_ context.Context, dt domain.DeviceToken, title, body string, data map[string]string) (bool, error) {
	m.calls = append(m.calls, sentWebPushCall{
		DeviceID: dt.DeviceID,
		Title:    title,
		Body:     body,
		Data:     data,
	})
	if m.stale[dt.DeviceID] {
		return true, errors.New("410 gone")
	}
	return false, nil
}

func TestWebPushSubscriptionSweepAndStaleCleanup(t *testing.T) {
	ctx := context.Background()
	store := repository.NewMemoryStore("", true)
	notif := NewNotificationService(store, nil)
	mock := &mockWebPushSender{stale: map[string]bool{"dev-stale": true}}
	notif.SetWebPushSender(mock)
	notif.vapidPublicKey = "test-vapid-pub"

	// Register 1 valid + 1 stale Web Push subscription + 1 legacy stub (must be skipped)
	_, err := notif.RegisterDeviceSubscription(ctx, "uid-fakih", "dev-ok", "", "https://push.example/ok", "p256-ok", "auth-ok", "android_pwa", "Chrome")
	if err != nil {
		t.Fatalf("register ok: %v", err)
	}
	_, _ = notif.RegisterDeviceSubscription(ctx, "uid-fakih", "dev-stale", "", "https://push.example/stale", "p256-s", "auth-s", "android_pwa", "Chrome")
	_, _ = notif.RegisterDeviceToken(ctx, "uid-fakih", "dev-stub", "web-push-dev-stub-123", "android_pwa", "Chrome")

	// Create a child + due reminder for fam-ayfa-demo
	child := &domain.Child{ID: "ch-wp-1", Name: "Yasmine", Mode: "baby"}
	actor := &domain.Member{UID: "uid-fakih", DisplayName: "Fakih", Role: "Suami"}
	_ = store.SaveChild(ctx, "fam-ayfa-demo", child, actor, "create")
	rem := &domain.ChildReminder{
		ID:              "rem-wp-1",
		ChildID:         child.ID,
		Kind:            "diaper",
		Title:           "Ganti Popok",
		Notes:           "Pakai salep",
		ScheduleMode:    "one_time",
		NextTriggerAt:   time.Now().Add(-1 * time.Minute).UTC().Format(time.RFC3339),
		RecipientScope:  "self",
		Enabled:         true,
		Important:       true,
		ScheduleVersion: 1,
		CreatedBy:       "uid-fakih",
	}
	_ = store.SaveChildReminder(ctx, "fam-ayfa-demo", child.ID, rem, actor, "create")

	// SweepAllDueAlerts must trigger Web Push for dev-ok & dev-stale (and auto-delete dev-stale, skipping dev-stub)
	fams, created, err := notif.SweepAllDueAlerts(ctx, time.Now())
	if err != nil {
		t.Fatalf("sweep: %v", err)
	}
	if fams < 1 || created < 1 {
		t.Fatalf("expected >=1 family checked and >=1 notif created, got fams=%d created=%d", fams, created)
	}
	diaperCalls := 0
	for _, c := range mock.calls {
		if c.DeviceID == "dev-stub" {
			t.Fatalf("stub token must NEVER be pushed: %+v", c)
		}
		if c.Data["category"] == "diaper" {
			diaperCalls++
			if !strings.Contains(c.Title, "Ganti Popok") || c.Body != "Pakai salep" {
				t.Fatalf("unexpected diaper push content: %+v", c)
			}
		}
	}
	if diaperCalls != 2 {
		t.Fatalf("expected 2 real diaper Web Push calls (ok + stale), got %d: %+v", diaperCalls, mock.calls)
	}
	remaining, _ := store.ListDeviceTokens(ctx, "uid-fakih")
	for _, dt := range remaining {
		if dt.DeviceID == "dev-stale" {
			t.Fatalf("expected dev-stale to be auto-deleted after 410 gone")
		}
	}

	// TestMyDevicePush (0s delay in unit test)
	sent, total, lastErr := notif.SendTestPushToUser(ctx, "uid-fakih", 0)
	if sent != 1 || total != 1 || lastErr != "" {
		t.Fatalf("expected test push sent=1 total=1 err='', got sent=%d total=%d err=%q", sent, total, lastErr)
	}
}
