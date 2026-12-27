package service

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"sync"
	"testing"
	"time"

	"ayfa-api/internal/domain"
	"ayfa-api/internal/repository"
)

type recordingScheduler struct {
	mu    sync.Mutex
	tasks []ScheduledDispatch
}

func (r *recordingScheduler) ScheduleReminder(_ context.Context, task ScheduledDispatch) error {
	r.mu.Lock()
	defer r.mu.Unlock()
	r.tasks = append(r.tasks, task)
	return nil
}

func (r *recordingScheduler) list() []ScheduledDispatch {
	r.mu.Lock()
	defer r.mu.Unlock()
	out := make([]ScheduledDispatch, len(r.tasks))
	copy(out, r.tasks)
	return out
}

func TestHTTPQueueSchedulerPayloadAndHeader(t *testing.T) {
	var gotSecret string
	var gotTask ScheduledDispatch
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, req *http.Request) {
		gotSecret = req.Header.Get("X-Ayfa-Task-Secret")
		if req.Method != http.MethodPost {
			t.Errorf("expected POST, got %s", req.Method)
		}
		if err := json.NewDecoder(req.Body).Decode(&gotTask); err != nil {
			t.Errorf("decode error: %v", err)
		}
		w.WriteHeader(http.StatusOK)
		_, _ = w.Write([]byte(`{"ok":true}`))
	}))
	defer srv.Close()

	sched := NewHTTPQueueScheduler(srv.URL, "secret-123")
	if sched == nil {
		t.Fatal("expected non-nil scheduler")
	}
	want := ScheduledDispatch{
		FamilyID:        "fam-1",
		ChildID:         "ch-1",
		ReminderID:      "rem-1",
		ExpectedVersion: 2,
		IdempotencyKey:  "rem-1:2026-12-28T10:00:00Z",
		TriggerAt:       "2026-12-28T10:00:00Z",
	}
	if err := sched.ScheduleReminder(context.Background(), want); err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if gotSecret != "secret-123" {
		t.Fatalf("expected secret-123, got %q", gotSecret)
	}
	if gotTask != want {
		t.Fatalf("expected task %+v, got %+v", want, gotTask)
	}
}

func TestReminderLifecycleSchedulesQueueTasks(t *testing.T) {
	ctx := context.Background()
	store := repository.NewMemoryStore("", true)
	sched := &recordingScheduler{}
	svc := NewNotificationService(store, nil)
	svc.SetScheduler(sched)

	famID := "fam-ayfa-demo"
	actor := &domain.Member{UID: "uid-fakih", DisplayName: "Fakih", Role: "suami"}
	ch := &domain.Child{ID: "ch-sched", Name: "Yasmine", Mode: "baby"}
	if err := store.SaveChild(ctx, famID, ch, actor, "create"); err != nil {
		t.Fatalf("save child failed: %v", err)
	}

	// 1. Create interval reminder -> schedules v1
	rem, err := svc.CreateReminder(ctx, famID, ch.ID, ReminderInput{
		Kind:            "diaper",
		Title:           "Ganti Popok",
		ScheduleMode:    "interval",
		IntervalMinutes: 60,
		RecipientScope:  "both",
	}, actor)
	if err != nil {
		t.Fatalf("create reminder failed: %v", err)
	}
	if got := len(sched.list()); got != 1 || sched.list()[0].ExpectedVersion != 1 {
		t.Fatalf("expected 1 scheduled task v1 after create, got %+v", sched.list())
	}

	// 2. Update interval -> recomputes NextTriggerAt and bumps version to 2
	oldTrigger := rem.NextTriggerAt
	updated, err := svc.UpdateReminder(ctx, famID, ch.ID, rem.ID, ReminderInput{
		Kind:            "diaper",
		Title:           "Ganti Popok",
		ScheduleMode:    "interval",
		IntervalMinutes: 5,
		RecipientScope:  "both",
	}, actor)
	if err != nil {
		t.Fatalf("update reminder failed: %v", err)
	}
	if updated.NextTriggerAt == oldTrigger {
		t.Fatalf("expected NextTriggerAt recomputed on interval change")
	}
	tasks := sched.list()
	if len(tasks) != 2 || tasks[1].ExpectedVersion != 2 || tasks[1].TriggerAt != updated.NextTriggerAt {
		t.Fatalf("expected v2 task with updated triggerAt, got %+v", tasks)
	}

	// 3. Snooze -> schedules v3 with snoozedUntil
	snoozed, err := svc.ActOnReminder(ctx, famID, ch.ID, rem.ID, "snooze", 15, actor)
	if err != nil {
		t.Fatalf("snooze failed: %v", err)
	}
	tasks = sched.list()
	if len(tasks) != 3 || tasks[2].ExpectedVersion != 3 || tasks[2].TriggerAt != snoozed.SnoozedUntil {
		t.Fatalf("expected v3 snooze task, got %+v", tasks)
	}

	// 4. Done -> schedules v4 with new NextTriggerAt
	doneRem, err := svc.ActOnReminder(ctx, famID, ch.ID, rem.ID, "done", 0, actor)
	if err != nil {
		t.Fatalf("done failed: %v", err)
	}
	tasks = sched.list()
	if len(tasks) != 4 || tasks[3].ExpectedVersion != 4 || tasks[3].TriggerAt != doneRem.NextTriggerAt {
		t.Fatalf("expected v4 done task, got %+v", tasks)
	}

	// 5. Partner activity auto-reschedule -> schedules v5
	svc.NotifyPartnerActivity(ctx, famID, ch, &domain.ChildActivity{
		ID:        "act-1",
		Kind:      "diaper",
		StartedAt: time.Now().Format(time.RFC3339),
	}, actor)
	tasks = sched.list()
	if len(tasks) != 5 || tasks[4].ExpectedVersion != 5 {
		t.Fatalf("expected v5 auto-rescheduled task after diaper activity, got %+v", tasks)
	}

	// 6. Fixed-times reminder advances next slot on DispatchSingleReminder
	now := time.Now()
	dueAt := now.Add(-5 * time.Second).Format(time.RFC3339)
	medRem, err := svc.CreateReminder(ctx, famID, ch.ID, ReminderInput{
		Kind:           "medicine",
		Title:          "Vitamin D",
		ScheduleMode:   "fixed_times",
		FixedTimes:     []string{"08:00", "20:00"},
		NextTriggerAt:  dueAt,
		RecipientScope: "both",
		Important:      true,
	}, actor)
	if err != nil {
		t.Fatalf("create med reminder failed: %v", err)
	}
	beforeCount := len(sched.list())
	if _, err := svc.DispatchSingleReminder(ctx, famID, ch.ID, medRem.ID, medRem.ScheduleVersion, medRem.ID+":"+dueAt, now); err != nil {
		t.Fatalf("dispatch med failed: %v", err)
	}
	afterMed, _ := store.GetChildReminder(ctx, famID, ch.ID, medRem.ID)
	if afterMed.NextTriggerAt == dueAt {
		t.Fatalf("expected fixed_times nextTriggerAt advanced past %s", dueAt)
	}
	tasks = sched.list()
	if len(tasks) != beforeCount+1 || tasks[len(tasks)-1].TriggerAt != afterMed.NextTriggerAt {
		t.Fatalf("expected next fixed_times slot scheduled, got %+v", tasks[beforeCount:])
	}
}
