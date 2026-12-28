package service

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"log"
	"net/http"
	"strings"
	"time"

	"ayfa-api/internal/domain"
)

// ScheduledDispatch is the payload enqueued to Vercel Queues for exact-second delivery.
type ScheduledDispatch struct {
	Kind            string `json:"kind,omitempty"` // "" (child reminder) | "prayer"
	FamilyID        string `json:"familyId,omitempty"`
	ChildID         string `json:"childId,omitempty"`
	ReminderID      string `json:"reminderId,omitempty"`
	ExpectedVersion int64  `json:"expectedVersion,omitempty"`
	UID             string `json:"uid,omitempty"`
	PrayerKey       string `json:"prayerKey,omitempty"`
	PrayerKind      string `json:"prayerKind,omitempty"` // "before" | "exact"
	Date            string `json:"date,omitempty"`
	IdempotencyKey  string `json:"idempotencyKey"`
	TriggerAt       string `json:"triggerAt"`
}

// ReminderScheduler abstracts delayed wake-up scheduling for child reminders.
type ReminderScheduler interface {
	ScheduleReminder(ctx context.Context, task ScheduledDispatch) error
}

// HTTPQueueScheduler POSTs delayed dispatch jobs to the Vercel Queues enqueue endpoint.
type HTTPQueueScheduler struct {
	enqueueURL string
	taskSecret string
	client     *http.Client
}

func NewHTTPQueueScheduler(enqueueURL, taskSecret string) *HTTPQueueScheduler {
	enqueueURL = strings.TrimSpace(enqueueURL)
	taskSecret = strings.TrimSpace(taskSecret)
	if enqueueURL == "" || taskSecret == "" {
		return nil
	}
	return &HTTPQueueScheduler{
		enqueueURL: enqueueURL,
		taskSecret: taskSecret,
		client:     &http.Client{Timeout: 5 * time.Second},
	}
}

func (q *HTTPQueueScheduler) ScheduleReminder(ctx context.Context, task ScheduledDispatch) error {
	if q == nil {
		return nil
	}
	body, err := json.Marshal(task)
	if err != nil {
		return err
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, q.enqueueURL, bytes.NewReader(body))
	if err != nil {
		return err
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("X-Ayfa-Task-Secret", q.taskSecret)

	resp, err := q.client.Do(req)
	if err != nil {
		return err
	}
	defer func() { _ = resp.Body.Close() }()
	respBody, _ := io.ReadAll(io.LimitReader(resp.Body, 2048))
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return fmt.Errorf("scheduler enqueue failed (%d): %s", resp.StatusCode, strings.TrimSpace(string(respBody)))
	}
	return nil
}

func (s *NotificationService) SetScheduler(scheduler ReminderScheduler) {
	s.scheduler = scheduler
}

func (s *NotificationService) ScheduleCustomDispatch(ctx context.Context, task ScheduledDispatch) error {
	if s.scheduler == nil || strings.TrimSpace(task.TriggerAt) == "" {
		return nil
	}
	return s.scheduler.ScheduleReminder(ctx, task)
}

func (s *NotificationService) scheduleReminder(ctx context.Context, rem *domain.ChildReminder) {
	if s.scheduler == nil || rem == nil || !rem.Enabled || rem.DeletedAt != nil {
		return
	}
	eff := strings.TrimSpace(rem.SnoozedUntil)
	if eff == "" {
		eff = strings.TrimSpace(rem.NextTriggerAt)
	}
	if eff == "" {
		return
	}
	task := ScheduledDispatch{
		FamilyID:        rem.FamilyID,
		ChildID:         rem.ChildID,
		ReminderID:      rem.ID,
		ExpectedVersion: rem.ScheduleVersion,
		IdempotencyKey:  rem.ID + ":" + eff,
		TriggerAt:       eff,
	}
	// Run synchronously so Vercel Serverless does not freeze before enqueue completes.
	if err := s.scheduler.ScheduleReminder(ctx, task); err != nil {
		log.Printf("[scheduler] enqueue reminder=%s version=%d triggerAt=%s err=%v", rem.ID, rem.ScheduleVersion, eff, err)
	}
}
