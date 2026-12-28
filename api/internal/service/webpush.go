package service

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log"
	"net/http"
	"strings"
	"time"

	webpush "github.com/SherClockHolmes/webpush-go"

	"ayfa-api/internal/domain"
)

type WebPushConfig struct {
	PublicKey  string
	PrivateKey string
	Subject    string
}

type WebPushSender interface {
	SendWebPush(ctx context.Context, dt domain.DeviceToken, title, body string, data map[string]string) (stale bool, err error)
}

type StandardWebPushSender struct {
	cfg WebPushConfig
}

func NewStandardWebPushSender(cfg WebPushConfig) *StandardWebPushSender {
	cfg.PublicKey = strings.TrimSpace(cfg.PublicKey)
	cfg.PrivateKey = strings.TrimSpace(cfg.PrivateKey)
	cfg.Subject = strings.TrimSpace(cfg.Subject)
	if cfg.PublicKey == "" || cfg.PrivateKey == "" {
		return nil
	}
	if cfg.Subject == "" {
		cfg.Subject = "mailto:noreply@ayfa.app"
	}
	return &StandardWebPushSender{cfg: cfg}
}

func (p *StandardWebPushSender) SendWebPush(ctx context.Context, dt domain.DeviceToken, title, body string, data map[string]string) (bool, error) {
	if p == nil {
		return false, nil
	}
	if strings.TrimSpace(dt.Endpoint) == "" || strings.TrimSpace(dt.P256dh) == "" || strings.TrimSpace(dt.Auth) == "" {
		return false, errors.New("langganan web push tidak lengkap")
	}
	payloadBytes, err := json.Marshal(map[string]any{
		"title": title,
		"body":  body,
		"data":  data,
	})
	if err != nil {
		return false, err
	}
	sub := &webpush.Subscription{
		Endpoint: dt.Endpoint,
		Keys: webpush.Keys{
			P256dh: dt.P256dh,
			Auth:   dt.Auth,
		},
	}
	client := &http.Client{Timeout: 12 * time.Second}
	resp, err := webpush.SendNotificationWithContext(ctx, payloadBytes, sub, &webpush.Options{
		Subscriber:      p.cfg.Subject,
		VAPIDPublicKey:  p.cfg.PublicKey,
		VAPIDPrivateKey: p.cfg.PrivateKey,
		TTL:             3600,
		Urgency:         webpush.UrgencyHigh,
		HTTPClient:      client,
	})
	if err != nil {
		return false, err
	}
	defer func() { _ = resp.Body.Close() }()
	_, _ = io.Copy(io.Discard, io.LimitReader(resp.Body, 4096))
	if resp.StatusCode == http.StatusNotFound || resp.StatusCode == http.StatusGone {
		return true, fmt.Errorf("web push subscription expired (%d)", resp.StatusCode)
	}
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return false, fmt.Errorf("web push status %d", resp.StatusCode)
	}
	return false, nil
}

func (s *NotificationService) SetWebPushConfig(cfg WebPushConfig) {
	s.vapidPublicKey = strings.TrimSpace(cfg.PublicKey)
	if sender := NewStandardWebPushSender(cfg); sender != nil {
		s.webPush = sender
	}
}

func (s *NotificationService) SetWebPushSender(sender WebPushSender) {
	s.webPush = sender
}

func (s *NotificationService) VAPIDPublicKey() string {
	return s.vapidPublicKey
}

func (s *NotificationService) HasWebPush() bool {
	return s.webPush != nil && s.vapidPublicKey != ""
}

func (s *NotificationService) SendTestPushToUser(ctx context.Context, uid string, delaySeconds int) (sent int, totalWebPush int, lastErr string) {
	if delaySeconds < 0 {
		delaySeconds = 0
	}
	if delaySeconds > 10 {
		delaySeconds = 10
	}
	if delaySeconds > 0 {
		timer := time.NewTimer(time.Duration(delaySeconds) * time.Second)
		select {
		case <-ctx.Done():
			timer.Stop()
			return 0, 0, "dibatalkan"
		case <-timer.C:
		}
	}
	tokens, err := s.store.ListDeviceTokens(ctx, uid)
	if err != nil {
		return 0, 0, err.Error()
	}
	if s.webPush == nil {
		return 0, 0, "Web Push server belum dikonfigurasi (VAPID key kosong)."
	}
	data := map[string]string{
		"openPath":  "/si-kecil?openNotif=1",
		"actions":   "done,snooze",
		"important": "true",
		"category":  "test_background",
		"notifId":   fmt.Sprintf("test-%d", time.Now().Unix()),
	}
	for _, dt := range tokens {
		if dt.Endpoint == "" || dt.P256dh == "" || dt.Auth == "" {
			continue
		}
		totalWebPush++
		stale, sendErr := s.webPush.SendWebPush(ctx, dt,
			"AyFa • Tes Push Latar Belakang",
			"Berhasil! Notifikasi AyFa bisa masuk walau aplikasi ditutup.",
			data,
		)
		if stale {
			_ = s.store.DeleteDeviceToken(ctx, uid, dt.DeviceID)
		}
		if sendErr != nil {
			lastErr = sendErr.Error()
			log.Printf("[webpush] test push uid=%s device=%s err=%v", uid, dt.DeviceID, sendErr)
			continue
		}
		sent++
	}
	return sent, totalWebPush, lastErr
}

func (s *NotificationService) SweepAllDueAlerts(ctx context.Context, now time.Time) (familiesChecked int, notificationsCreated int, err error) {
	famIDs, err := s.store.ListAllFamilyIDs(ctx)
	if err != nil {
		return 0, 0, err
	}
	for _, famID := range famIDs {
		familiesChecked++
		created, evErr := s.EvaluateFamilyAlerts(ctx, famID, now)
		if evErr != nil {
			log.Printf("[sweep] evaluate family=%s err=%v", famID, evErr)
			continue
		}
		notificationsCreated += created
	}
	if s.prayerSweeper != nil {
		notificationsCreated += s.prayerSweeper(ctx, now)
	}
	return familiesChecked, notificationsCreated, nil
}
