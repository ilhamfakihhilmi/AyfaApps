package service

import (
	"context"
	"crypto/rand"
	"crypto/subtle"
	"encoding/hex"
	"errors"
	"fmt"
	"sort"
	"strconv"
	"strings"
	"time"

	"firebase.google.com/go/v4/messaging"
	"github.com/google/uuid"

	"ayfa-api/internal/domain"
	"ayfa-api/internal/reference"
	"ayfa-api/internal/repository"
)

// NotificationCategories lists every toggleable notification type in Si Kecil.
var NotificationCategories = []string{
	"partner_activity",
	"active_timer",
	"breastfeed",
	"pumping",
	"diaper",
	"medicine",
	"custom",
	"immunization",
	"checkup",
	"growth",
	"asip_expiry",
	"supply_low",
	"child_budget",
	"milestone",
	"monthly_age",
	"daily_summary",
	"tx_capture",
	"prayer",
}

// FCMPusher abstracts push notification delivery so tests can inject a mock pusher.
type FCMPusher interface {
	Send(ctx context.Context, token, title, body string, data map[string]string) (unregistered bool, err error)
}

type FirebaseFCMPusher struct {
	client *messaging.Client
}

func NewFirebaseFCMPusher(client *messaging.Client) *FirebaseFCMPusher {
	if client == nil {
		return nil
	}
	return &FirebaseFCMPusher{client: client}
}

func (p *FirebaseFCMPusher) Send(ctx context.Context, token, title, body string, data map[string]string) (bool, error) {
	if p == nil || p.client == nil || strings.TrimSpace(token) == "" {
		return false, nil
	}
	msg := &messaging.Message{
		Token: token,
		Notification: &messaging.Notification{
			Title: title,
			Body:  body,
		},
		Data: data,
		Webpush: &messaging.WebpushConfig{
			Notification: &messaging.WebpushNotification{
				Title: title,
				Body:  body,
				Icon:  "/icons/icon-192.png",
			},
		},
	}
	_, err := p.client.Send(ctx, msg)
	if err != nil {
		if messaging.IsUnregistered(err) || messaging.IsInvalidArgument(err) {
			return true, err
		}
		return false, err
	}
	return false, nil
}

type NotificationService struct {
	store          repository.Store
	pusher         FCMPusher
	webPush        WebPushSender
	scheduler      ReminderScheduler
	prayerSweeper  func(ctx context.Context, now time.Time) int
	vapidPublicKey string
}

func (s *NotificationService) SetPrayerSweeper(fn func(ctx context.Context, now time.Time) int) {
	s.prayerSweeper = fn
}

func NewNotificationService(store repository.Store, pusher FCMPusher) *NotificationService {
	return &NotificationService{store: store, pusher: pusher}
}

func DefaultNotificationPreferences() *domain.NotificationPreferences {
	cats := make(map[string]bool, len(NotificationCategories))
	for _, k := range NotificationCategories {
		cats[k] = true
	}
	return &domain.NotificationPreferences{
		Enabled:            true,
		Categories:         cats,
		QuietHoursEnabled:  false,
		QuietStart:         "22:00",
		QuietEnd:           "06:00",
		Timezone:           "Asia/Jakarta",
		LockScreenSafeText: true,
		CoalesceWindowSec:  120,
		UpdatedAt:          time.Now(),
	}
}

func jakartaLoc(tz string) *time.Location {
	if strings.TrimSpace(tz) != "" {
		if loc, err := time.LoadLocation(tz); err == nil {
			return loc
		}
	}
	if loc, err := time.LoadLocation("Asia/Jakarta"); err == nil {
		return loc
	}
	return time.FixedZone("WIB", 7*3600)
}

func parseHHMMMinutes(hhmm string) (int, bool) {
	parts := strings.Split(strings.TrimSpace(hhmm), ":")
	if len(parts) != 2 {
		return 0, false
	}
	h, err1 := strconv.Atoi(parts[0])
	m, err2 := strconv.Atoi(parts[1])
	if err1 != nil || err2 != nil || h < 0 || h > 23 || m < 0 || m > 59 {
		return 0, false
	}
	return h*60 + m, true
}

// IsInQuietHours evaluates whether `now` falls inside user's configured quiet window (supports overnight wrap).
func IsInQuietHours(now time.Time, prefs *domain.NotificationPreferences) bool {
	if prefs == nil || !prefs.QuietHoursEnabled {
		return false
	}
	start, ok1 := parseHHMMMinutes(prefs.QuietStart)
	end, ok2 := parseHHMMMinutes(prefs.QuietEnd)
	if !ok1 || !ok2 || start == end {
		return false
	}
	local := now.In(jakartaLoc(prefs.Timezone))
	cur := local.Hour()*60 + local.Minute()
	if start < end {
		return cur >= start && cur < end
	}
	// Overnight wrap, e.g., 22:00 -> 06:00
	return cur >= start || cur < end
}

func categoryEnabled(prefs *domain.NotificationPreferences, category string) bool {
	if prefs == nil {
		return true
	}
	if !prefs.Enabled {
		return false
	}
	if prefs.Categories == nil {
		return true
	}
	val, ok := prefs.Categories[category]
	if !ok {
		return true
	}
	return val
}

func (s *NotificationService) GetPreferences(ctx context.Context, uid string) (*domain.NotificationPreferences, error) {
	prefs, err := s.store.GetNotificationPrefs(ctx, uid)
	if err != nil {
		return DefaultNotificationPreferences(), nil
	}
	def := DefaultNotificationPreferences()
	if prefs.Categories == nil {
		prefs.Categories = def.Categories
	} else {
		for k, v := range def.Categories {
			if _, exists := prefs.Categories[k]; !exists {
				prefs.Categories[k] = v
			}
		}
	}
	if prefs.QuietStart == "" {
		prefs.QuietStart = def.QuietStart
	}
	if prefs.QuietEnd == "" {
		prefs.QuietEnd = def.QuietEnd
	}
	if prefs.Timezone == "" {
		prefs.Timezone = def.Timezone
	}
	if prefs.CoalesceWindowSec <= 0 {
		prefs.CoalesceWindowSec = def.CoalesceWindowSec
	}
	return prefs, nil
}

type UpdateNotificationPrefsInput struct {
	Enabled            *bool           `json:"enabled"`
	Categories         map[string]bool `json:"categories"`
	QuietHoursEnabled  *bool           `json:"quietHoursEnabled"`
	QuietStart         *string         `json:"quietStart"`
	QuietEnd           *string         `json:"quietEnd"`
	Timezone           *string         `json:"timezone"`
	LockScreenSafeText *bool           `json:"lockScreenSafeText"`
	CoalesceWindowSec  *int            `json:"coalesceWindowSec"`
}

func (s *NotificationService) UpdatePreferences(ctx context.Context, uid string, in UpdateNotificationPrefsInput) (*domain.NotificationPreferences, error) {
	prefs, _ := s.GetPreferences(ctx, uid)
	if in.Enabled != nil {
		prefs.Enabled = *in.Enabled
	}
	if in.Categories != nil {
		for k, v := range in.Categories {
			prefs.Categories[k] = v
		}
	}
	if in.QuietHoursEnabled != nil {
		prefs.QuietHoursEnabled = *in.QuietHoursEnabled
	}
	if in.QuietStart != nil {
		if _, ok := parseHHMMMinutes(*in.QuietStart); !ok {
			return nil, errors.New("format jam mulai tenang harus HH:MM")
		}
		prefs.QuietStart = strings.TrimSpace(*in.QuietStart)
	}
	if in.QuietEnd != nil {
		if _, ok := parseHHMMMinutes(*in.QuietEnd); !ok {
			return nil, errors.New("format jam selesai tenang harus HH:MM")
		}
		prefs.QuietEnd = strings.TrimSpace(*in.QuietEnd)
	}
	if in.Timezone != nil && strings.TrimSpace(*in.Timezone) != "" {
		prefs.Timezone = strings.TrimSpace(*in.Timezone)
	}
	if in.LockScreenSafeText != nil {
		prefs.LockScreenSafeText = *in.LockScreenSafeText
	}
	if in.CoalesceWindowSec != nil && *in.CoalesceWindowSec >= 0 && *in.CoalesceWindowSec <= 900 {
		prefs.CoalesceWindowSec = *in.CoalesceWindowSec
	}
	prefs.UpdatedAt = time.Now()
	if err := s.store.SaveNotificationPrefs(ctx, uid, prefs); err != nil {
		return nil, err
	}
	return prefs, nil
}

func (s *NotificationService) RegisterDeviceToken(ctx context.Context, uid, deviceID, token, platform, userAgent string) (*domain.DeviceToken, error) {
	return s.RegisterDeviceSubscription(ctx, uid, deviceID, token, "", "", "", platform, userAgent)
}

func (s *NotificationService) RegisterDeviceSubscription(ctx context.Context, uid, deviceID, token, endpoint, p256dh, auth, platform, userAgent string) (*domain.DeviceToken, error) {
	deviceID = strings.TrimSpace(deviceID)
	token = strings.TrimSpace(token)
	endpoint = strings.TrimSpace(endpoint)
	p256dh = strings.TrimSpace(p256dh)
	auth = strings.TrimSpace(auth)
	hasSub := endpoint != "" && p256dh != "" && auth != ""
	if token == "" && !hasSub {
		return nil, errors.New("token atau langganan Web Push perangkat wajib diisi")
	}
	if deviceID == "" {
		deviceID = "dev-" + uuid.NewString()[:8]
	}
	if token == "" && hasSub {
		token = "webpush:" + deviceID
	}
	platform = strings.TrimSpace(platform)
	if platform != "web" && platform != "ios_pwa" && platform != "android_pwa" {
		platform = "web"
	}
	now := time.Now()
	dt := &domain.DeviceToken{
		DeviceID:  deviceID,
		Token:     token,
		Endpoint:  endpoint,
		P256dh:    p256dh,
		Auth:      auth,
		Platform:  platform,
		UserAgent: strings.TrimSpace(userAgent),
		CreatedAt: now,
		UpdatedAt: now,
	}
	if err := s.store.SaveDeviceToken(ctx, uid, dt); err != nil {
		return nil, err
	}
	return dt, nil
}

func (s *NotificationService) ListDeviceTokens(ctx context.Context, uid string) ([]domain.DeviceToken, error) {
	return s.store.ListDeviceTokens(ctx, uid)
}

func (s *NotificationService) DeleteDeviceToken(ctx context.Context, uid, deviceID string) error {
	return s.store.DeleteDeviceToken(ctx, uid, deviceID)
}

func (s *NotificationService) GetOrRotateCaptureToken(ctx context.Context, uid string, rotate bool) (string, error) {
	prefs, _ := s.GetPreferences(ctx, uid)
	if !rotate && strings.TrimSpace(prefs.CaptureToken) != "" {
		return prefs.CaptureToken, nil
	}
	buf := make([]byte, 16)
	if _, err := rand.Read(buf); err != nil {
		return "", err
	}
	tok := hex.EncodeToString(buf)
	prefs.CaptureToken = tok
	prefs.UpdatedAt = time.Now()
	if err := s.store.SaveNotificationPrefs(ctx, uid, prefs); err != nil {
		return "", err
	}
	return tok, nil
}

func (s *NotificationService) VerifyCaptureToken(ctx context.Context, uid, provided string) bool {
	provided = strings.TrimSpace(provided)
	if uid == "" || provided == "" {
		return false
	}
	prefs, err := s.store.GetNotificationPrefs(ctx, uid)
	if err != nil || strings.TrimSpace(prefs.CaptureToken) == "" {
		return false
	}
	return subtle.ConstantTimeCompare([]byte(prefs.CaptureToken), []byte(provided)) == 1
}

// SendTxCapturePush sends a lock-screen-safe push notification that routes to the in-app tx confirmation sheet.
func (s *NotificationService) SendTxCapturePush(ctx context.Context, uid string, n *domain.InAppNotification, now time.Time) {
	prefs, _ := s.GetPreferences(ctx, uid)
	if !categoryEnabled(prefs, "tx_capture") {
		return
	}
	if IsInQuietHours(now, prefs) && !n.Important {
		return
	}
	pushTitle, pushBody := n.SafeLockTitle, n.SafeLockBody
	if !prefs.LockScreenSafeText {
		pushTitle, pushBody = n.Title, n.Body
	}
	s.sendPushToUser(ctx, uid, pushTitle, pushBody, map[string]string{
		"notifId":  n.ID,
		"openPath": "/?txNotif=" + n.ID,
		"category": "tx_capture",
	})
}

// --- Reminders CRUD & Scheduling ---

var validReminderKinds = map[string]bool{
	"breastfeed":   true,
	"pumping":      true,
	"diaper":       true,
	"medicine":     true,
	"custom":       true,
	"immunization": true,
	"checkup":      true,
	"growth":       true,
}

func nextFixedTimeTrigger(now time.Time, fixedTimes []string, tz string) string {
	loc := jakartaLoc(tz)
	localNow := now.In(loc)
	parsed := make([]int, 0, len(fixedTimes))
	for _, ft := range fixedTimes {
		if mins, ok := parseHHMMMinutes(ft); ok {
			parsed = append(parsed, mins)
		}
	}
	if len(parsed) == 0 {
		return ""
	}
	sort.Ints(parsed)
	curMins := localNow.Hour()*60 + localNow.Minute()
	for _, m := range parsed {
		if m > curMins {
			t := time.Date(localNow.Year(), localNow.Month(), localNow.Day(), m/60, m%60, 0, 0, loc)
			return t.Format(time.RFC3339)
		}
	}
	// Wrap to first slot tomorrow
	first := parsed[0]
	tom := localNow.AddDate(0, 0, 1)
	t := time.Date(tom.Year(), tom.Month(), tom.Day(), first/60, first%60, 0, 0, loc)
	return t.Format(time.RFC3339)
}

func normalizeFixedTimes(raw []string) []string {
	seen := make(map[string]bool)
	out := make([]string, 0, len(raw))
	for _, item := range raw {
		s := strings.TrimSpace(item)
		if _, ok := parseHHMMMinutes(s); ok && !seen[s] {
			seen[s] = true
			out = append(out, s)
		}
	}
	sort.Strings(out)
	return out
}

type ReminderInput struct {
	Kind            string   `json:"kind"`
	Title           string   `json:"title"`
	Notes           string   `json:"notes"`
	ScheduleMode    string   `json:"scheduleMode"` // interval | fixed_times | one_time
	IntervalMinutes int      `json:"intervalMinutes"`
	FixedTimes      []string `json:"fixedTimes"`
	NextTriggerAt   string   `json:"nextTriggerAt"`
	RecipientScope  string   `json:"recipientScope"` // self | partner | both
	Important       bool     `json:"important"`
	Enabled         *bool    `json:"enabled"`
}

func defaultTitleForKind(kind string) string {
	switch kind {
	case "breastfeed":
		return "Pengingat Menyusu"
	case "pumping":
		return "Pengingat Pumping"
	case "diaper":
		return "Pengingat Ganti Popok"
	case "medicine":
		return "Jadwal Obat / Vitamin"
	case "immunization":
		return "Pengingat Imunisasi"
	case "checkup":
		return "Pengingat Kontrol"
	case "growth":
		return "Timbang & Ukur Bulanan"
	default:
		return "Pengingat Si Kecil"
	}
}

func (s *NotificationService) ListReminders(ctx context.Context, familyID, childID string) ([]domain.ChildReminder, error) {
	return s.store.ListChildReminders(ctx, familyID, childID, false)
}

func (s *NotificationService) CreateReminder(ctx context.Context, familyID, childID string, in ReminderInput, actor *domain.Member) (*domain.ChildReminder, error) {
	if _, err := s.store.GetChild(ctx, familyID, childID); err != nil {
		return nil, err
	}
	kind := strings.ToLower(strings.TrimSpace(in.Kind))
	if !validReminderKinds[kind] {
		kind = "custom"
	}
	title := strings.TrimSpace(in.Title)
	if title == "" {
		title = defaultTitleForKind(kind)
	}
	scope := strings.ToLower(strings.TrimSpace(in.RecipientScope))
	if scope != "self" && scope != "partner" && scope != "both" {
		scope = "both"
	}
	mode := strings.ToLower(strings.TrimSpace(in.ScheduleMode))
	fixedTimes := normalizeFixedTimes(in.FixedTimes)
	if mode != "interval" && mode != "fixed_times" && mode != "one_time" {
		if len(fixedTimes) > 0 || kind == "medicine" {
			mode = "fixed_times"
		} else if in.IntervalMinutes > 0 || kind == "breastfeed" || kind == "pumping" || kind == "diaper" {
			mode = "interval"
		} else {
			mode = "one_time"
		}
	}
	interval := in.IntervalMinutes
	if mode == "interval" && interval <= 0 {
		interval = 180 // default 3 hours
	}
	// Rule: Medicine schedule is NEVER shifted automatically!
	autoReschedule := false
	if (kind == "breastfeed" || kind == "pumping" || kind == "diaper") && mode == "interval" {
		autoReschedule = true
	}

	now := time.Now()
	nextTrigger := strings.TrimSpace(in.NextTriggerAt)
	if nextTrigger == "" {
		switch mode {
		case "interval":
			nextTrigger = now.Add(time.Duration(interval) * time.Minute).Format(time.RFC3339)
		case "fixed_times":
			nextTrigger = nextFixedTimeTrigger(now, fixedTimes, "Asia/Jakarta")
		}
	}
	enabled := true
	if in.Enabled != nil {
		enabled = *in.Enabled
	}

	rem := &domain.ChildReminder{
		ID:              "rem-" + uuid.NewString()[:8],
		FamilyID:        familyID,
		ChildID:         childID,
		Kind:            kind,
		Title:           title,
		Notes:           strings.TrimSpace(in.Notes),
		ScheduleMode:    mode,
		IntervalMinutes: interval,
		FixedTimes:      fixedTimes,
		NextTriggerAt:   nextTrigger,
		RecipientScope:  scope,
		OwnerUID:        actor.UID,
		Important:       in.Important,
		Enabled:         enabled,
		AutoReschedule:  autoReschedule,
		ScheduleVersion: 1,
		CreatedBy:       actor.UID,
		CreatedByName:   actor.DisplayName,
		CreatedAt:       now,
		UpdatedAt:       now,
	}
	if err := s.store.SaveChildReminder(ctx, familyID, childID, rem, actor, "create"); err != nil {
		return nil, err
	}
	s.scheduleReminder(ctx, rem)
	return rem, nil
}

func (s *NotificationService) UpdateReminder(ctx context.Context, familyID, childID, reminderID string, in ReminderInput, actor *domain.Member) (*domain.ChildReminder, error) {
	rem, err := s.store.GetChildReminder(ctx, familyID, childID, reminderID)
	if err != nil {
		return nil, err
	}
	prevEnabled := rem.Enabled
	prevInterval := rem.IntervalMinutes
	if strings.TrimSpace(in.Kind) != "" && validReminderKinds[strings.ToLower(strings.TrimSpace(in.Kind))] {
		rem.Kind = strings.ToLower(strings.TrimSpace(in.Kind))
	}
	if strings.TrimSpace(in.Title) != "" {
		rem.Title = strings.TrimSpace(in.Title)
	}
	rem.Notes = strings.TrimSpace(in.Notes)
	if in.RecipientScope == "self" || in.RecipientScope == "partner" || in.RecipientScope == "both" {
		rem.RecipientScope = in.RecipientScope
	}
	if in.ScheduleMode == "interval" || in.ScheduleMode == "fixed_times" || in.ScheduleMode == "one_time" {
		rem.ScheduleMode = in.ScheduleMode
	}
	if in.IntervalMinutes > 0 {
		rem.IntervalMinutes = in.IntervalMinutes
	}
	if in.FixedTimes != nil {
		rem.FixedTimes = normalizeFixedTimes(in.FixedTimes)
	}
	if strings.TrimSpace(in.NextTriggerAt) != "" {
		rem.NextTriggerAt = strings.TrimSpace(in.NextTriggerAt)
	} else if rem.ScheduleMode == "fixed_times" && len(rem.FixedTimes) > 0 {
		rem.NextTriggerAt = nextFixedTimeTrigger(time.Now(), rem.FixedTimes, "Asia/Jakarta")
	} else if rem.ScheduleMode == "interval" && rem.IntervalMinutes > 0 && (rem.IntervalMinutes != prevInterval || (!prevEnabled && (in.Enabled == nil || *in.Enabled)) || rem.NextTriggerAt == "") {
		rem.NextTriggerAt = time.Now().Add(time.Duration(rem.IntervalMinutes) * time.Minute).Format(time.RFC3339)
	}
	rem.Important = in.Important
	if in.Enabled != nil {
		rem.Enabled = *in.Enabled
	}
	// Medicine schedules NEVER auto-reschedule.
	if rem.Kind == "medicine" {
		rem.AutoReschedule = false
	} else {
		rem.AutoReschedule = (rem.Kind == "breastfeed" || rem.Kind == "pumping" || rem.Kind == "diaper") && rem.ScheduleMode == "interval"
	}
	rem.SnoozedUntil = ""
	rem.ScheduleVersion++
	rem.UpdatedAt = time.Now()
	if err := s.store.SaveChildReminder(ctx, familyID, childID, rem, actor, "update"); err != nil {
		return nil, err
	}
	s.scheduleReminder(ctx, rem)
	return rem, nil
}

func (s *NotificationService) DeleteReminder(ctx context.Context, familyID, childID, reminderID string, actor *domain.Member) error {
	rem, err := s.store.GetChildReminder(ctx, familyID, childID, reminderID)
	if err != nil {
		return err
	}
	now := time.Now()
	rem.DeletedAt = &now
	rem.Enabled = false
	rem.ScheduleVersion++
	rem.UpdatedAt = now
	if err := s.store.SaveChildReminder(ctx, familyID, childID, rem, actor, "delete"); err != nil {
		return err
	}
	s.cancelPendingReminderNotifications(ctx, familyID, reminderID, "")
	return nil
}

func (s *NotificationService) resolveRecipientUIDs(ctx context.Context, familyID string, rem *domain.ChildReminder) []string {
	members, err := s.store.ListMembers(ctx, familyID)
	if err != nil {
		return nil
	}
	owner := rem.OwnerUID
	if owner == "" {
		owner = rem.CreatedBy
	}
	out := make([]string, 0, len(members))
	for _, m := range members {
		switch rem.RecipientScope {
		case "self":
			if m.UID == owner {
				out = append(out, m.UID)
			}
		case "partner":
			if m.UID != owner {
				out = append(out, m.UID)
			}
		default: // both
			out = append(out, m.UID)
		}
	}
	return out
}

func (s *NotificationService) sendPushToUser(ctx context.Context, uid, title, body string, data map[string]string) {
	if s.pusher == nil && s.webPush == nil {
		return
	}
	tokens, err := s.store.ListDeviceTokens(ctx, uid)
	if err != nil || len(tokens) == 0 {
		return
	}
	for _, dt := range tokens {
		if dt.Endpoint != "" && dt.P256dh != "" && dt.Auth != "" && s.webPush != nil {
			stale, sendErr := s.webPush.SendWebPush(ctx, dt, title, body, data)
			if stale {
				_ = s.store.DeleteDeviceToken(ctx, uid, dt.DeviceID)
			}
			_ = sendErr
			continue
		}
		if s.pusher != nil && dt.Token != "" && !strings.HasPrefix(dt.Token, "web-push-") && !strings.HasPrefix(dt.Token, "webpush:") {
			unregistered, sendErr := s.pusher.Send(ctx, dt.Token, title, body, data)
			if unregistered {
				_ = s.store.DeleteDeviceToken(ctx, uid, dt.DeviceID)
			}
			_ = sendErr
		}
	}
}

func (s *NotificationService) cancelPendingReminderNotifications(ctx context.Context, familyID, reminderID, excludeUID string) {
	if reminderID == "" {
		return
	}
	members, err := s.store.ListMembers(ctx, familyID)
	if err != nil {
		return
	}
	now := time.Now()
	for _, m := range members {
		if excludeUID != "" && m.UID == excludeUID {
			continue
		}
		notifs, err := s.store.ListNotifications(ctx, m.UID, 100)
		if err != nil {
			continue
		}
		for i := range notifs {
			n := notifs[i]
			if n.ReminderID == reminderID && (n.Status == "unread" || n.Status == "read" || n.Status == "snoozed") {
				n.Status = "cancelled"
				n.ActedAt = &now
				n.UpdatedAt = now
				_ = s.store.SaveNotification(ctx, m.UID, &n)
			}
		}
	}
}

func (s *NotificationService) ActOnReminder(ctx context.Context, familyID, childID, reminderID, action string, snoozeMinutes int, actor *domain.Member) (*domain.ChildReminder, error) {
	rem, err := s.store.GetChildReminder(ctx, familyID, childID, reminderID)
	if err != nil {
		return nil, err
	}
	now := time.Now()
	switch strings.ToLower(strings.TrimSpace(action)) {
	case "done":
		rem.LastCompletedAt = now.Format(time.RFC3339)
		rem.LastCompletedBy = actor.UID
		rem.LastCompletedByName = actor.DisplayName
		rem.SnoozedUntil = ""
		switch rem.ScheduleMode {
		case "interval":
			if rem.IntervalMinutes > 0 {
				rem.NextTriggerAt = now.Add(time.Duration(rem.IntervalMinutes) * time.Minute).Format(time.RFC3339)
			}
		case "fixed_times":
			if len(rem.FixedTimes) > 0 {
				rem.NextTriggerAt = nextFixedTimeTrigger(now, rem.FixedTimes, "Asia/Jakarta")
			}
		case "one_time":
			rem.Enabled = false
		}
		rem.ScheduleVersion++
		rem.UpdatedAt = now
		if err := s.store.SaveChildReminder(ctx, familyID, childID, rem, actor, "update"); err != nil {
			return nil, err
		}
		s.scheduleReminder(ctx, rem)
		// Mark actor's notifications done & cancel partner's pending reminder notifications
		if actor.UID != "" {
			if notifs, err := s.store.ListNotifications(ctx, actor.UID, 100); err == nil {
				for i := range notifs {
					n := notifs[i]
					if n.ReminderID == reminderID && (n.Status == "unread" || n.Status == "read" || n.Status == "snoozed") {
						n.Status = "done"
						n.ReadAt = &now
						n.ActedAt = &now
						n.UpdatedAt = now
						_ = s.store.SaveNotification(ctx, actor.UID, &n)
					}
				}
			}
		}
		s.cancelPendingReminderNotifications(ctx, familyID, reminderID, actor.UID)
	case "snooze":
		if snoozeMinutes <= 0 {
			snoozeMinutes = 15
		}
		rem.SnoozedUntil = now.Add(time.Duration(snoozeMinutes) * time.Minute).Format(time.RFC3339)
		rem.ScheduleVersion++
		rem.UpdatedAt = now
		if err := s.store.SaveChildReminder(ctx, familyID, childID, rem, actor, "update"); err != nil {
			return nil, err
		}
		s.scheduleReminder(ctx, rem)
		if actor.UID != "" {
			if notifs, err := s.store.ListNotifications(ctx, actor.UID, 100); err == nil {
				for i := range notifs {
					n := notifs[i]
					if n.ReminderID == reminderID && (n.Status == "unread" || n.Status == "read") {
						n.Status = "snoozed"
						n.ActedAt = &now
						n.UpdatedAt = now
						_ = s.store.SaveNotification(ctx, actor.UID, &n)
					}
				}
			}
		}
	default:
		return nil, errors.New("aksi tidak dikenali (gunakan 'done' atau 'snooze')")
	}
	return rem, nil
}

func (s *NotificationService) ListUserNotifications(ctx context.Context, uid string, limit int) (items []domain.InAppNotification, unread int, err error) {
	items, err = s.store.ListNotifications(ctx, uid, limit)
	if err != nil {
		return make([]domain.InAppNotification, 0), 0, err
	}
	for _, n := range items {
		if n.Status == "unread" {
			unread++
		}
	}
	return items, unread, nil
}

func (s *NotificationService) MarkAllRead(ctx context.Context, uid string) (int, error) {
	items, err := s.store.ListNotifications(ctx, uid, 200)
	if err != nil {
		return 0, err
	}
	now := time.Now()
	count := 0
	for i := range items {
		n := items[i]
		if n.Status == "unread" {
			n.Status = "read"
			n.ReadAt = &now
			n.UpdatedAt = now
			if err := s.store.SaveNotification(ctx, uid, &n); err == nil {
				count++
			}
		}
	}
	return count, nil
}

func (s *NotificationService) ActOnNotification(ctx context.Context, uid, notifID, action string, snoozeMinutes int, actor *domain.Member) (*domain.InAppNotification, error) {
	n, err := s.store.GetNotification(ctx, uid, notifID)
	if err != nil {
		return nil, err
	}
	now := time.Now()
	switch strings.ToLower(strings.TrimSpace(action)) {
	case "read":
		if n.Status == "unread" {
			n.Status = "read"
		}
		n.ReadAt = &now
		n.UpdatedAt = now
		if err := s.store.SaveNotification(ctx, uid, n); err != nil {
			return nil, err
		}
	case "done":
		n.Status = "done"
		n.ReadAt = &now
		n.ActedAt = &now
		n.UpdatedAt = now
		if err := s.store.SaveNotification(ctx, uid, n); err != nil {
			return nil, err
		}
		if n.ReminderID != "" && n.FamilyID != "" && n.ChildID != "" {
			_, _ = s.ActOnReminder(ctx, n.FamilyID, n.ChildID, n.ReminderID, "done", 0, actor)
		}
	case "snooze":
		if snoozeMinutes <= 0 {
			snoozeMinutes = 15
		}
		n.Status = "snoozed"
		n.ReadAt = &now
		n.ActedAt = &now
		n.UpdatedAt = now
		if err := s.store.SaveNotification(ctx, uid, n); err != nil {
			return nil, err
		}
		if n.ReminderID != "" && n.FamilyID != "" && n.ChildID != "" {
			_, _ = s.ActOnReminder(ctx, n.FamilyID, n.ChildID, n.ReminderID, "snooze", snoozeMinutes, actor)
		}
	case "add_to_shopping":
		if n.FamilyID != "" && n.ChildID != "" {
			supID := n.ActionPayload["supplyId"]
			ch, chErr := s.store.GetChild(ctx, n.FamilyID, n.ChildID)
			if chErr == nil && supID != "" {
				for _, sup := range ch.Supplies {
					if sup.ID == supID {
						qty := fmt.Sprintf("%d %s", sup.LowThreshold+1, sup.Unit)
						item := &domain.ShoppingItem{
							ID:        "shp-" + uuid.NewString()[:8],
							Name:      fmt.Sprintf("%s (%s)", sup.Name, ch.Name),
							Quantity:  qty,
							Category:  "Si Kecil",
							Checked:   false,
							CreatedAt: now,
						}
						_ = s.store.SaveShoppingItem(ctx, n.FamilyID, item, actor, "create")
						break
					}
				}
			}
		}
		n.Status = "done"
		n.ReadAt = &now
		n.ActedAt = &now
		n.UpdatedAt = now
		if err := s.store.SaveNotification(ctx, uid, n); err != nil {
			return nil, err
		}
	case "dismiss":
		n.Status = "cancelled"
		n.ReadAt = &now
		n.ActedAt = &now
		n.UpdatedAt = now
		if err := s.store.SaveNotification(ctx, uid, n); err != nil {
			return nil, err
		}
	default:
		return nil, errors.New("aksi notifikasi tidak valid")
	}
	return n, nil
}

// --- Realtime Partner Activity, Coalescing & Auto-Reschedule ---

func activityHumanLabel(act *domain.ChildActivity) string {
	switch act.Kind {
	case "breastfeed":
		side := "Kiri"
		if act.Side == "right" {
			side = "Kanan"
		} else if act.Side == "both" {
			side = "Kiri & Kanan"
		}
		return fmt.Sprintf("menyusu (%s)", side)
	case "pumping":
		if act.AmountMl > 0 {
			return fmt.Sprintf("pumping %d ml", act.AmountMl)
		}
		return "pumping"
	case "diaper":
		dt := "pipis"
		if act.DiaperType == "dirty" {
			dt = "BAB"
		} else if act.DiaperType == "both" {
			dt = "pipis & BAB"
		}
		return fmt.Sprintf("ganti popok (%s)", dt)
	case "sleep":
		return "tidur"
	case "medicine":
		if act.MedicineName != "" {
			return fmt.Sprintf("obat/vitamin (%s)", act.MedicineName)
		}
		return "obat/vitamin"
	case "asip":
		return fmt.Sprintf("ASIP %d ml", act.AmountMl)
	case "formula":
		return fmt.Sprintf("sufor %d ml", act.AmountMl)
	default:
		return act.Kind
	}
}

func (s *NotificationService) NotifyPartnerActivity(ctx context.Context, familyID string, ch *domain.Child, act *domain.ChildActivity, actor *domain.Member) {
	if act == nil || actor == nil {
		return
	}
	now := time.Now()
	actTime := now
	if parsed, err := time.Parse(time.RFC3339, act.StartedAt); err == nil {
		actTime = parsed
	}

	// Rule: Auto-reschedule breastfeed/pumping/diaper reminders and cancel partner pending notifications.
	// Medicine schedules are NEVER shifted automatically!
	if act.Kind == "breastfeed" || act.Kind == "pumping" || act.Kind == "diaper" {
		if rems, err := s.store.ListChildReminders(ctx, familyID, ch.ID, false); err == nil {
			for i := range rems {
				r := rems[i]
				if r.Enabled && r.Kind == act.Kind && r.AutoReschedule && r.IntervalMinutes > 0 {
					r.NextTriggerAt = actTime.Add(time.Duration(r.IntervalMinutes) * time.Minute).Format(time.RFC3339)
					r.SnoozedUntil = ""
					r.LastCompletedAt = actTime.Format(time.RFC3339)
					r.LastCompletedBy = actor.UID
					r.LastCompletedByName = actor.DisplayName
					r.ScheduleVersion++
					r.UpdatedAt = now
					_ = s.store.SaveChildReminder(ctx, familyID, ch.ID, &r, actor, "update")
					s.scheduleReminder(ctx, &r)
					s.cancelPendingReminderNotifications(ctx, familyID, r.ID, "")
				}
			}
		}
	}

	// Only notify partner for key activities
	if act.Kind != "breastfeed" && act.Kind != "pumping" && act.Kind != "diaper" && act.Kind != "sleep" && act.Kind != "medicine" {
		return
	}

	members, err := s.store.ListMembers(ctx, familyID)
	if err != nil {
		return
	}
	clockStr := actTime.In(jakartaLoc("Asia/Jakarta")).Format("15:04")
	summaryItem := fmt.Sprintf("%s %s", clockStr, activityHumanLabel(act))
	coalesceKey := fmt.Sprintf("partner_activity:%s:%s:%s", familyID, ch.ID, actor.UID)
	safeTitle := "AyFa • Si Kecil"
	safeBody := "Ada catatan baru dari pasangan di ruang keluarga."

	for _, m := range members {
		// NEVER notify the person who logged the activity
		if m.UID == actor.UID {
			continue
		}
		prefs, _ := s.GetPreferences(ctx, m.UID)
		if !categoryEnabled(prefs, "partner_activity") {
			continue
		}

		// Coalescing rapid consecutive activities to avoid spamming partner
		window := time.Duration(prefs.CoalesceWindowSec) * time.Second
		if window <= 0 {
			window = 120 * time.Second
		}
		existingList, _ := s.store.ListNotifications(ctx, m.UID, 30)
		var merged *domain.InAppNotification
		for i := range existingList {
			cand := existingList[i]
			if cand.CoalesceKey == coalesceKey && cand.Status == "unread" && now.Sub(cand.UpdatedAt) <= window {
				cp := cand
				merged = &cp
				break
			}
		}

		if merged != nil {
			merged.EventCount++
			merged.EventSummaries = append(merged.EventSummaries, summaryItem)
			merged.Title = fmt.Sprintf("%s mencatat %d aktivitas", actor.DisplayName, merged.EventCount)
			merged.Body = strings.Join(merged.EventSummaries, " • ")
			merged.UpdatedAt = now
			_ = s.store.SaveNotification(ctx, m.UID, merged)
			// Skip duplicate push on merged burst
			continue
		}

		n := &domain.InAppNotification{
			ID:             "ntf-" + uuid.NewString()[:8],
			UID:            m.UID,
			FamilyID:       familyID,
			ChildID:        ch.ID,
			Category:       "partner_activity",
			Title:          fmt.Sprintf("%s mencatat %s", actor.DisplayName, activityHumanLabel(act)),
			Body:           fmt.Sprintf("%s • %s pukul %s", ch.Name, activityHumanLabel(act), clockStr),
			SafeLockTitle:  safeTitle,
			SafeLockBody:   safeBody,
			ActorUID:       actor.UID,
			ActorName:      actor.DisplayName,
			Important:      false,
			ActionType:     "none",
			Status:         "unread",
			CoalesceKey:    coalesceKey,
			EventCount:     1,
			EventSummaries: []string{summaryItem},
			CreatedAt:      now,
			UpdatedAt:      now,
		}
		_ = s.store.SaveNotification(ctx, m.UID, n)

		if !IsInQuietHours(now, prefs) {
			pushTitle, pushBody := safeTitle, safeBody
			if !prefs.LockScreenSafeText {
				pushTitle, pushBody = n.Title, n.Body
			}
			s.sendPushToUser(ctx, m.UID, pushTitle, pushBody, map[string]string{
				"notifId":  n.ID,
				"familyId": familyID,
				"childId":  ch.ID,
				"category": "partner_activity",
			})
		}
	}
}

func (s *NotificationService) NotifyPartnerTimer(ctx context.Context, familyID string, ch *domain.Child, timer domain.ChildActiveTimer, actor *domain.Member) {
	if actor == nil {
		return
	}
	members, err := s.store.ListMembers(ctx, familyID)
	if err != nil {
		return
	}
	now := time.Now()
	clockStr := now.In(jakartaLoc("Asia/Jakarta")).Format("15:04")
	label := "timer tidur"
	if timer.Kind == "breastfeed" {
		side := "Kiri"
		if timer.Side == "right" {
			side = "Kanan"
		}
		label = fmt.Sprintf("timer menyusu (%s)", side)
	}
	safeTitle := "AyFa • Si Kecil"
	safeBody := "Pasangan memulai timer aktivitas di ruang keluarga."
	for _, m := range members {
		if m.UID == actor.UID {
			continue
		}
		prefs, _ := s.GetPreferences(ctx, m.UID)
		if !categoryEnabled(prefs, "active_timer") {
			continue
		}
		n := &domain.InAppNotification{
			ID:            "ntf-" + uuid.NewString()[:8],
			UID:           m.UID,
			FamilyID:      familyID,
			ChildID:       ch.ID,
			Category:      "active_timer",
			Title:         fmt.Sprintf("%s memulai %s", actor.DisplayName, label),
			Body:          fmt.Sprintf("%s • mulai pukul %s", ch.Name, clockStr),
			SafeLockTitle: safeTitle,
			SafeLockBody:  safeBody,
			ActorUID:      actor.UID,
			ActorName:     actor.DisplayName,
			Status:        "unread",
			EventCount:    1,
			CreatedAt:     now,
			UpdatedAt:     now,
		}
		_ = s.store.SaveNotification(ctx, m.UID, n)
		if !IsInQuietHours(now, prefs) {
			pushTitle, pushBody := safeTitle, safeBody
			if !prefs.LockScreenSafeText {
				pushTitle, pushBody = n.Title, n.Body
			}
			s.sendPushToUser(ctx, m.UID, pushTitle, pushBody, map[string]string{
				"notifId":  n.ID,
				"familyId": familyID,
				"childId":  ch.ID,
				"category": "active_timer",
			})
		}
	}
}

// --- Cloud Tasks / Scheduled Dispatch & Smart Alerts Evaluation ---

type DispatchResult struct {
	Sent    int    `json:"sent"`
	Skipped string `json:"skipped,omitempty"`
}

func reminderKindLabel(kind string) string {
	switch kind {
	case "breastfeed":
		return "Menyusu"
	case "pumping":
		return "Pumping"
	case "diaper":
		return "Ganti Popok"
	case "medicine":
		return "Obat / Vitamin"
	case "immunization":
		return "Imunisasi"
	case "checkup":
		return "Kontrol"
	case "growth":
		return "Timbang & Ukur"
	default:
		return "Pengingat"
	}
}

func (s *NotificationService) DispatchSingleReminder(ctx context.Context, familyID, childID, reminderID string, expectedVersion int64, idempotencyKey string, now time.Time) (*DispatchResult, error) {
	rem, err := s.store.GetChildReminder(ctx, familyID, childID, reminderID)
	if err != nil {
		return nil, err
	}
	if !rem.Enabled || rem.DeletedAt != nil {
		return &DispatchResult{Skipped: "disabled"}, nil
	}
	if expectedVersion > 0 && rem.ScheduleVersion != expectedVersion {
		return &DispatchResult{Skipped: "stale_version"}, nil
	}
	if idempotencyKey != "" && rem.LastDispatchedKey == idempotencyKey {
		return &DispatchResult{Skipped: "duplicate"}, nil
	}
	ch, _ := s.store.GetChild(ctx, familyID, childID)
	childName := "Si Kecil"
	if ch != nil && ch.Name != "" {
		childName = ch.Name
	}

	kindLabel := reminderKindLabel(rem.Kind)
	cleanTitle := strings.TrimSpace(rem.Title)
	if cleanTitle == "" {
		cleanTitle = kindLabel
	}
	titleWithKind := cleanTitle
	if rem.Kind != "custom" && !strings.Contains(strings.ToLower(cleanTitle), strings.ToLower(kindLabel)) {
		titleWithKind = fmt.Sprintf("%s (%s)", cleanTitle, kindLabel)
	}
	displayTitle := fmt.Sprintf("%s • %s", titleWithKind, childName)
	displayBody := firstNonEmpty(rem.Notes, fmt.Sprintf("Waktunya %s — ketuk Sudah atau Tunda 15 menit.", kindLabel))

	// Safe lock-screen text still identifies the reminder clearly (hiding child name & sensitive drug notes).
	safeTitle := fmt.Sprintf("AyFa • %s", titleWithKind)
	safeBody := displayBody
	if rem.Kind == "medicine" {
		safeBody = "Waktunya jadwal obat/vitamin — ketuk untuk melihat detail."
	}

	recipients := s.resolveRecipientUIDs(ctx, familyID, rem)
	sent := 0
	for _, uid := range recipients {
		prefs, _ := s.GetPreferences(ctx, uid)
		if !categoryEnabled(prefs, rem.Kind) {
			continue
		}
		if IsInQuietHours(now, prefs) && !rem.Important {
			continue
		}
		n := &domain.InAppNotification{
			ID:            "ntf-" + uuid.NewString()[:8],
			UID:           uid,
			FamilyID:      familyID,
			ChildID:       childID,
			ReminderID:    rem.ID,
			Category:      rem.Kind,
			Title:         displayTitle,
			Body:          displayBody,
			SafeLockTitle: safeTitle,
			SafeLockBody:  safeBody,
			Important:     rem.Important,
			ActionType:    "reminder_confirm",
			ActionPayload: map[string]string{
				"reminderId": rem.ID,
				"childId":    childID,
			},
			Status:     "unread",
			DedupeKey:  idempotencyKey,
			EventCount: 1,
			CreatedAt:  now,
			UpdatedAt:  now,
		}
		_ = s.store.SaveNotification(ctx, uid, n)
		pushTitle, pushBody := safeTitle, safeBody
		if !prefs.LockScreenSafeText {
			pushTitle, pushBody = n.Title, n.Body
		}
		s.sendPushToUser(ctx, uid, pushTitle, pushBody, map[string]string{
			"notifId":    n.ID,
			"reminderId": rem.ID,
			"familyId":   familyID,
			"childId":    childID,
			"actions":    "done,snooze",
			"important":  strconv.FormatBool(rem.Important),
			"category":   rem.Kind,
		})
		sent++
	}
	if idempotencyKey != "" {
		rem.LastDispatchedKey = idempotencyKey
		rem.UpdatedAt = now
		_ = s.store.SaveChildReminder(ctx, familyID, childID, rem, &domain.Member{UID: "system", DisplayName: "Sistem"}, "update")
	}
	if rem.ScheduleMode == "fixed_times" && len(rem.FixedTimes) > 0 && rem.SnoozedUntil == "" {
		if t, err := time.Parse(time.RFC3339, rem.NextTriggerAt); err == nil && !t.After(now.Add(30*time.Second)) {
			rem.NextTriggerAt = nextFixedTimeTrigger(now, rem.FixedTimes, "Asia/Jakarta")
			rem.UpdatedAt = now
			_ = s.store.SaveChildReminder(ctx, familyID, childID, rem, &domain.Member{UID: "system", DisplayName: "Sistem"}, "update")
			s.scheduleReminder(ctx, rem)
		}
	}
	return &DispatchResult{Sent: sent}, nil
}

func firstNonEmpty(a, b string) string {
	if strings.TrimSpace(a) != "" {
		return strings.TrimSpace(a)
	}
	return b
}

type evalAlertContext struct {
	members    []domain.Member
	prefs      map[string]*domain.NotificationPreferences
	dedupeSets map[string]map[string]bool
}

func (s *NotificationService) loadEvalAlertContext(ctx context.Context, familyID string) *evalAlertContext {
	ec := &evalAlertContext{
		prefs:      make(map[string]*domain.NotificationPreferences),
		dedupeSets: make(map[string]map[string]bool),
	}
	members, err := s.store.ListMembers(ctx, familyID)
	if err != nil {
		return ec
	}
	ec.members = members
	for _, m := range members {
		p, _ := s.GetPreferences(ctx, m.UID)
		ec.prefs[m.UID] = p
		set := make(map[string]bool)
		if existing, err := s.store.ListNotifications(ctx, m.UID, 60); err == nil {
			for _, ex := range existing {
				if ex.DedupeKey != "" {
					set[ex.DedupeKey] = true
				}
			}
		}
		ec.dedupeSets[m.UID] = set
	}
	return ec
}

func (s *NotificationService) notifyFamilyDedupedCached(ctx context.Context, ec *evalAlertContext, familyID, childID, category, title, body, dedupeKey, actionType string, payload map[string]string, important bool, now time.Time) int {
	if ec == nil {
		return s.notifyFamilyDeduped(ctx, familyID, childID, category, title, body, dedupeKey, actionType, payload, important, now)
	}
	safeTitle := "AyFa • Si Kecil"
	safeBody := "Ada pengingat baru untuk keluarga di AyFa."
	sent := 0
	for _, m := range ec.members {
		prefs := ec.prefs[m.UID]
		if !categoryEnabled(prefs, category) {
			continue
		}
		if dedupeKey != "" && ec.dedupeSets[m.UID][dedupeKey] {
			continue
		}
		n := &domain.InAppNotification{
			ID:            "ntf-" + uuid.NewString()[:8],
			UID:           m.UID,
			FamilyID:      familyID,
			ChildID:       childID,
			Category:      category,
			Title:         title,
			Body:          body,
			SafeLockTitle: safeTitle,
			SafeLockBody:  safeBody,
			Important:     important,
			ActionType:    actionType,
			ActionPayload: payload,
			Status:        "unread",
			DedupeKey:     dedupeKey,
			EventCount:    1,
			CreatedAt:     now,
			UpdatedAt:     now,
		}
		_ = s.store.SaveNotification(ctx, m.UID, n)
		if dedupeKey != "" {
			if ec.dedupeSets[m.UID] == nil {
				ec.dedupeSets[m.UID] = make(map[string]bool)
			}
			ec.dedupeSets[m.UID][dedupeKey] = true
		}
		if !IsInQuietHours(now, prefs) || important {
			pushTitle, pushBody := safeTitle, safeBody
			if !prefs.LockScreenSafeText {
				pushTitle, pushBody = n.Title, n.Body
			}
			s.sendPushToUser(ctx, m.UID, pushTitle, pushBody, map[string]string{
				"notifId":  n.ID,
				"familyId": familyID,
				"childId":  childID,
				"category": category,
			})
		}
		sent++
	}
	return sent
}

func (s *NotificationService) notifyFamilyDeduped(ctx context.Context, familyID, childID, category, title, body, dedupeKey, actionType string, payload map[string]string, important bool, now time.Time) int {
	members, err := s.store.ListMembers(ctx, familyID)
	if err != nil {
		return 0
	}
	safeTitle := "AyFa • Si Kecil"
	safeBody := "Ada pengingat baru untuk keluarga di AyFa."
	sent := 0
	for _, m := range members {
		prefs, _ := s.GetPreferences(ctx, m.UID)
		if !categoryEnabled(prefs, category) {
			continue
		}
		existing, _ := s.store.ListNotifications(ctx, m.UID, 150)
		dup := false
		for _, ex := range existing {
			if ex.DedupeKey == dedupeKey && dedupeKey != "" {
				dup = true
				break
			}
		}
		if dup {
			continue
		}
		n := &domain.InAppNotification{
			ID:            "ntf-" + uuid.NewString()[:8],
			UID:           m.UID,
			FamilyID:      familyID,
			ChildID:       childID,
			Category:      category,
			Title:         title,
			Body:          body,
			SafeLockTitle: safeTitle,
			SafeLockBody:  safeBody,
			Important:     important,
			ActionType:    actionType,
			ActionPayload: payload,
			Status:        "unread",
			DedupeKey:     dedupeKey,
			EventCount:    1,
			CreatedAt:     now,
			UpdatedAt:     now,
		}
		_ = s.store.SaveNotification(ctx, m.UID, n)
		if !IsInQuietHours(now, prefs) || important {
			pushTitle, pushBody := safeTitle, safeBody
			if !prefs.LockScreenSafeText {
				pushTitle, pushBody = n.Title, n.Body
			}
			s.sendPushToUser(ctx, m.UID, pushTitle, pushBody, map[string]string{
				"notifId":  n.ID,
				"familyId": familyID,
				"childId":  childID,
				"category": category,
			})
		}
		sent++
	}
	return sent
}

func isChildBudgetCategory(cat string) bool {
	lc := strings.ToLower(cat)
	keywords := []string{"anak", "si kecil", "bayi", "popok", "susu", "persalinan", "mpasi", "imunisasi", "dokter anak"}
	for _, kw := range keywords {
		if strings.Contains(lc, kw) {
			return true
		}
	}
	return false
}

// ComputeASIPRemainingHours computes hours remaining until official CDC/IDAI limit for a milk stock batch.
func ComputeASIPRemainingHours(batch domain.MilkStockBatch, now time.Time) (remainingHours float64, warnBeforeHours int, idealLabel string, hasLimit bool) {
	lim, ok := reference.FindASIPStorageLimit(batch.Storage)
	if !ok {
		return 0, 0, "", false
	}
	pumpedStr := strings.TrimSpace(batch.PumpedAt)
	var pumpedAt time.Time
	var err error
	loc := jakartaLoc("Asia/Jakarta")
	if t, e := time.Parse(time.RFC3339, pumpedStr); e == nil {
		pumpedAt = t
	} else if t, e := time.ParseInLocation("2006-01-02T15:04", pumpedStr, loc); e == nil {
		pumpedAt = t
	} else if t, e := time.ParseInLocation("2006-01-02", pumpedStr, loc); e == nil {
		pumpedAt = t
	} else {
		err = e
	}
	if err != nil {
		return 0, 0, lim.IdealLabel, false
	}
	expiresAt := pumpedAt.Add(time.Duration(lim.MaxHours) * time.Hour)
	return expiresAt.Sub(now).Hours(), lim.WarnBeforeHours, lim.IdealLabel, true
}

func (s *NotificationService) EvaluateFamilyAlerts(ctx context.Context, familyID string, now time.Time) (int, error) {
	loc := jakartaLoc("Asia/Jakarta")
	localNow := now.In(loc)
	today := localNow.Format("2006-01-02")
	plus1 := localNow.AddDate(0, 0, 1).Format("2006-01-02")
	plus7 := localNow.AddDate(0, 0, 7).Format("2006-01-02")
	monthKey := localNow.Format("2006-01")
	totalCreated := 0

	children, err := s.store.ListChildren(ctx, familyID, false)
	if err != nil {
		return 0, err
	}
	ec := s.loadEvalAlertContext(ctx, familyID)

	for _, ch := range children {
		// 1. Due reminders
		if rems, err := s.store.ListChildReminders(ctx, familyID, ch.ID, false); err == nil {
			for _, rem := range rems {
				if !rem.Enabled {
					continue
				}
				eff := rem.NextTriggerAt
				if rem.SnoozedUntil != "" {
					eff = rem.SnoozedUntil
				}
				if eff == "" {
					continue
				}
				if t, err := time.Parse(time.RFC3339, eff); err == nil && !t.After(now) {
					res, err := s.DispatchSingleReminder(ctx, familyID, ch.ID, rem.ID, rem.ScheduleVersion, rem.ID+":"+eff, now)
					if err == nil && res != nil {
						totalCreated += res.Sent
					}
				}
			}
		}

		// 2. Immunizations (H-7, H-1, H-0)
		if imms, err := s.store.ListImmunizations(ctx, familyID, ch.ID, false); err == nil {
			for _, im := range imms {
				if im.Status != "pending" || im.DueDate == "" {
					continue
				}
				var label string
				switch im.DueDate {
				case today:
					label = "Hari Ini"
				case plus1:
					label = "Besok (H-1)"
				case plus7:
					label = "7 Hari Lagi (H-7)"
				}
				if label != "" {
					dk := fmt.Sprintf("imm:%s:%s", im.ID, im.DueDate+"-"+label)
					totalCreated += s.notifyFamilyDedupedCached(ctx, ec, familyID, ch.ID, "immunization",
						fmt.Sprintf("Imunisasi %s • %s", label, ch.Name),
						fmt.Sprintf("%s %s dijadwalkan %s.", im.VaccineName, im.DoseLabel, im.DueDate),
						dk, "none", nil, label == "Hari Ini", now)
				}
			}
		}

		// 3. Pregnancy visits & pediatric follow-ups (H-1, H-0)
		if visits, err := s.store.ListPregnancyVisits(ctx, familyID, ch.ID, false); err == nil {
			for _, v := range visits {
				if v.NextVisitDate == today || v.NextVisitDate == plus1 {
					label := "Besok (H-1)"
					if v.NextVisitDate == today {
						label = "Hari Ini"
					}
					dk := fmt.Sprintf("visit:%s:%s", v.ID, v.NextVisitDate+"-"+label)
					totalCreated += s.notifyFamilyDedupedCached(ctx, ec, familyID, ch.ID, "checkup",
						fmt.Sprintf("Kontrol Kehamilan %s", label),
						fmt.Sprintf("Jadwal kontrol %s (%s) untuk %s.", v.ProviderName, v.Clinic, ch.Name),
						dk, "none", nil, label == "Hari Ini", now)
				}
			}
		}
		if hrs, err := s.store.ListChildHealthRecords(ctx, familyID, ch.ID, false); err == nil {
			for _, hr := range hrs {
				if hr.FollowUpDate == today || hr.FollowUpDate == plus1 {
					label := "Besok (H-1)"
					if hr.FollowUpDate == today {
						label = "Hari Ini"
					}
					dk := fmt.Sprintf("followup:%s:%s", hr.ID, hr.FollowUpDate+"-"+label)
					totalCreated += s.notifyFamilyDedupedCached(ctx, ec, familyID, ch.ID, "checkup",
						fmt.Sprintf("Kontrol Dokter Anak %s", label),
						fmt.Sprintf("Kunjungan lanjutan %s (%s).", hr.Title, hr.ProviderName),
						dk, "none", nil, label == "Hari Ini", now)
				}
			}
		}

		// 4. Monthly weigh & measure reminder (baby mode)
		if ch.Mode == "baby" {
			growth, _ := s.store.ListGrowthRecords(ctx, familyID, ch.ID, false)
			needsMeasure := len(growth) == 0
			if len(growth) > 0 {
				latest := growth[len(growth)-1]
				if lt, err := time.Parse("2006-01-02", latest.MeasuredAt); err == nil {
					if localNow.Sub(lt).Hours() >= 30*24 {
						needsMeasure = true
					}
				}
			}
			if needsMeasure {
				dk := fmt.Sprintf("growth:%s:%s", ch.ID, monthKey)
				totalCreated += s.notifyFamilyDedupedCached(ctx, ec, familyID, ch.ID, "growth",
					fmt.Sprintf("Waktunya Timbang & Ukur • %s", ch.Name),
					"Catat berat, tinggi, dan lingkar kepala bulan ini agar kurva WHO tetap terpantau.",
					dk, "none", nil, false, now)
			}
		}

		// 5. ASIP batches approaching/past official CDC/IDAI limit
		if batches, err := s.store.ListMilkStock(ctx, familyID, ch.ID, false); err == nil {
			for _, b := range batches {
				if b.Status != "available" || b.RemainingMl <= 0 {
					continue
				}
				remHrs, warnHrs, _, ok := ComputeASIPRemainingHours(b, now)
				if !ok {
					continue
				}
				if remHrs <= float64(warnHrs) {
					statusMsg := fmt.Sprintf("Stok ASIP %d ml (%s) mendekati batas simpan resmi CDC/IDAI. Gunakan terlebih dahulu (FIFO).", b.RemainingMl, b.Storage)
					if remHrs <= 0 {
						statusMsg = fmt.Sprintf("Stok ASIP %d ml (%s) telah melewati batas simpan resmi CDC/IDAI. Periksa sebelum digunakan.", b.RemainingMl, b.Storage)
					}
					dk := fmt.Sprintf("asip:%s:%s", b.ID, today)
					totalCreated += s.notifyFamilyDedupedCached(ctx, ec, familyID, ch.ID, "asip_expiry",
						fmt.Sprintf("Batas Simpan ASIP • %s", ch.Name),
						statusMsg, dk, "none", nil, remHrs <= 0, now)
				}
			}
		}

		// 6. Low child supplies (popok/susu/perlengkapan) with add_to_shopping action
		for _, sup := range ch.Supplies {
			if sup.Quantity <= sup.LowThreshold {
				dk := fmt.Sprintf("supply:%s:%s:%s", ch.ID, sup.ID, today)
				totalCreated += s.notifyFamilyDedupedCached(ctx, ec, familyID, ch.ID, "supply_low",
					fmt.Sprintf("Stok Menipis: %s", sup.Name),
					fmt.Sprintf("Sisa %d %s untuk %s. Tambahkan ke daftar belanja?", sup.Quantity, sup.Unit, ch.Name),
					dk, "add_to_shopping", map[string]string{
						"childId":  ch.ID,
						"supplyId": sup.ID,
					}, false, now)
			}
		}

		// 7. Monthly age milestone ("ulang bulan")
		if ch.Mode == "baby" && len(ch.BirthDate) >= 10 {
			if bt, err := time.Parse("2006-01-02", ch.BirthDate[:10]); err == nil {
				months := (localNow.Year()-bt.Year())*12 + int(localNow.Month()-bt.Month())
				if months > 0 && localNow.Day() == bt.Day() {
					dk := fmt.Sprintf("monthly_age:%s:%d", ch.ID, months)
					totalCreated += s.notifyFamilyDedupedCached(ctx, ec, familyID, ch.ID, "monthly_age",
						fmt.Sprintf("Selamat %d Bulan, %s!", months, ch.Name),
						"Yuk abadikan momen tumbuh kembang hari ini di album Si Kecil.",
						dk, "none", nil, false, now)
				}
			}
		}

		// 8. Daily summary (after 20:00 local time if there were activities today)
		if localNow.Hour() >= 20 {
			if acts, err := s.store.ListChildActivities(ctx, familyID, ch.ID, false); err == nil {
				countToday := 0
				for _, a := range acts {
					if strings.HasPrefix(a.StartedAt, today) {
						countToday++
					}
				}
				if countToday > 0 {
					dk := fmt.Sprintf("daily_summary:%s:%s", ch.ID, today)
					totalCreated += s.notifyFamilyDedupedCached(ctx, ec, familyID, ch.ID, "daily_summary",
						fmt.Sprintf("Ringkasan Harian • %s", ch.Name),
						fmt.Sprintf("Hari ini tercatat %d aktivitas Si Kecil. Lihat ringkasan di tab Harian.", countToday),
						dk, "none", nil, false, now)
				}
			}
		}
	}

	// 9. Child budget almost exceeded (>= 80%)
	if budgets, err := s.store.ListBudgets(ctx, familyID, false); err == nil {
		txs, _ := s.store.ListTransactions(ctx, familyID, false)
		spentByCat := make(map[string]int64)
		for _, tx := range txs {
			if tx.Type == "expense" && strings.HasPrefix(tx.Date, monthKey) {
				spentByCat[strings.ToLower(tx.Category)] += tx.AmountIDR
			}
		}
		for _, b := range budgets {
			if b.Month != monthKey || b.LimitAmount <= 0 || !isChildBudgetCategory(b.Category) {
				continue
			}
			spent := spentByCat[strings.ToLower(b.Category)]
			if spent*100 >= b.LimitAmount*80 {
				pct := int(spent * 100 / b.LimitAmount)
				dk := fmt.Sprintf("child_budget:%s:%s:%s", b.ID, monthKey, func() string {
					if pct >= 100 {
						return "100"
					}
					return "80"
				}())
				totalCreated += s.notifyFamilyDedupedCached(ctx, ec, familyID, "", "child_budget",
					fmt.Sprintf("Budget %s %d%% Terpakai", b.Category, pct),
					fmt.Sprintf("Pengeluaran bulan %s sudah mencapai %d%% dari batas Rp %d.", monthKey, pct, b.LimitAmount),
					dk, "none", nil, pct >= 100, now)
			}
		}
	}

	return totalCreated, nil
}
