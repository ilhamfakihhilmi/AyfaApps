package handler

import (
	"crypto/subtle"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/gin-gonic/gin"

	"ayfa-api/internal/middleware"
	"ayfa-api/internal/service"
)

// --- User-Scoped Notifications, Preferences & Device Tokens ---

func (h *APIHandler) ListNotifications(c *gin.Context) {
	u := middleware.CurrentUser(c)
	limit := 50
	if raw := strings.TrimSpace(c.Query("limit")); raw != "" {
		if v, err := strconv.Atoi(raw); err == nil && v > 0 && v <= 200 {
			limit = v
		}
	}
	items, unread, err := h.notif.ListUserNotifications(c.Request.Context(), u.UID, limit)
	if err != nil {
		Fail(c, http.StatusInternalServerError, "INTERNAL_ERROR", err.Error())
		return
	}
	OK(c, gin.H{
		"items":       items,
		"unreadCount": unread,
	})
}

func (h *APIHandler) MarkAllNotificationsRead(c *gin.Context) {
	u := middleware.CurrentUser(c)
	updated, err := h.notif.MarkAllRead(c.Request.Context(), u.UID)
	if err != nil {
		Fail(c, http.StatusInternalServerError, "INTERNAL_ERROR", err.Error())
		return
	}
	OK(c, gin.H{"updated": updated})
}

func (h *APIHandler) ActOnNotification(c *gin.Context) {
	u := middleware.CurrentUser(c)
	var req struct {
		Action        string `json:"action"`
		SnoozeMinutes int    `json:"snoozeMinutes"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		Fail(c, http.StatusBadRequest, "INVALID_INPUT", "Permintaan aksi notifikasi tidak valid")
		return
	}
	n, err := h.notif.ActOnNotification(c.Request.Context(), u.UID, c.Param("notifId"), req.Action, req.SnoozeMinutes, middleware.CurrentActor(c))
	if err != nil {
		Fail(c, http.StatusBadRequest, "ACTION_FAILED", err.Error())
		return
	}
	OK(c, n)
}

func (h *APIHandler) GetNotificationPrefs(c *gin.Context) {
	u := middleware.CurrentUser(c)
	prefs, err := h.notif.GetPreferences(c.Request.Context(), u.UID)
	if err != nil {
		Fail(c, http.StatusInternalServerError, "INTERNAL_ERROR", err.Error())
		return
	}
	OK(c, prefs)
}

func (h *APIHandler) UpdateNotificationPrefs(c *gin.Context) {
	u := middleware.CurrentUser(c)
	var req service.UpdateNotificationPrefsInput
	if err := c.ShouldBindJSON(&req); err != nil {
		Fail(c, http.StatusBadRequest, "INVALID_INPUT", "Data preferensi notifikasi tidak valid")
		return
	}
	prefs, err := h.notif.UpdatePreferences(c.Request.Context(), u.UID, req)
	if err != nil {
		Fail(c, http.StatusBadRequest, "UPDATE_FAILED", err.Error())
		return
	}
	OK(c, prefs)
}

func (h *APIHandler) ListMyDevices(c *gin.Context) {
	u := middleware.CurrentUser(c)
	items, err := h.notif.ListDeviceTokens(c.Request.Context(), u.UID)
	if err != nil {
		Fail(c, http.StatusInternalServerError, "INTERNAL_ERROR", err.Error())
		return
	}
	OK(c, items)
}

func (h *APIHandler) RegisterMyDevice(c *gin.Context) {
	u := middleware.CurrentUser(c)
	var req struct {
		DeviceID  string `json:"deviceId"`
		Token     string `json:"token"`
		Endpoint  string `json:"endpoint"`
		P256dh    string `json:"p256dh"`
		Auth      string `json:"auth"`
		Platform  string `json:"platform"`
		UserAgent string `json:"userAgent"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		Fail(c, http.StatusBadRequest, "INVALID_INPUT", "Data perangkat tidak valid")
		return
	}
	dt, err := h.notif.RegisterDeviceSubscription(c.Request.Context(), u.UID, req.DeviceID, req.Token, req.Endpoint, req.P256dh, req.Auth, req.Platform, req.UserAgent)
	if err != nil {
		Fail(c, http.StatusBadRequest, "CREATE_FAILED", err.Error())
		return
	}
	Created(c, dt)
}

func (h *APIHandler) TestMyDevicePush(c *gin.Context) {
	u := middleware.CurrentUser(c)
	var req struct {
		DelaySeconds int `json:"delaySeconds"`
	}
	_ = c.ShouldBindJSON(&req)
	sent, total, lastErr := h.notif.SendTestPushToUser(c.Request.Context(), u.UID, req.DelaySeconds)
	OK(c, gin.H{
		"sent":         sent,
		"totalWebPush": total,
		"lastError":    lastErr,
	})
}

func (h *APIHandler) InternalSweepDueNotifications(c *gin.Context) {
	secret := h.cloudTasksSecret
	provided := strings.TrimSpace(c.GetHeader("X-Ayfa-Task-Secret"))
	if provided == "" {
		authHdr := c.GetHeader("Authorization")
		if strings.HasPrefix(strings.ToLower(authHdr), "bearer ") {
			provided = strings.TrimSpace(authHdr[7:])
		}
	}
	if secret == "" || provided == "" || subtle.ConstantTimeCompare([]byte(secret), []byte(provided)) != 1 {
		Fail(c, http.StatusUnauthorized, "UNAUTHORIZED", "Task secret tidak valid")
		return
	}
	familiesChecked, created, err := h.notif.SweepAllDueAlerts(c.Request.Context(), time.Now())
	if err != nil {
		Fail(c, http.StatusInternalServerError, "SWEEP_FAILED", err.Error())
		return
	}
	OK(c, gin.H{"familiesChecked": familiesChecked, "created": created})
}

func (h *APIHandler) IngestSweepFamilyReminders(c *gin.Context) {
	uid := strings.TrimSpace(c.Query("uid"))
	token := strings.TrimSpace(c.Query("token"))
	if token == "" {
		token = strings.TrimSpace(c.GetHeader("X-Ayfa-Capture-Token"))
	}
	if !h.notif.VerifyCaptureToken(c.Request.Context(), uid, token) {
		Fail(c, http.StatusUnauthorized, "UNAUTHORIZED", "Token sweep tidak valid")
		return
	}
	u, err := h.store.GetUser(c.Request.Context(), uid)
	if err != nil || u.FamilyID == "" {
		Fail(c, http.StatusNotFound, "NOT_FOUND", "Ruang keluarga tidak ditemukan")
		return
	}
	created, err := h.notif.EvaluateFamilyAlerts(c.Request.Context(), u.FamilyID, time.Now())
	if err != nil {
		Fail(c, http.StatusInternalServerError, "SWEEP_FAILED", err.Error())
		return
	}
	OK(c, gin.H{"created": created, "familyId": u.FamilyID})
}

func (h *APIHandler) DeleteMyDevice(c *gin.Context) {
	u := middleware.CurrentUser(c)
	if err := h.notif.DeleteDeviceToken(c.Request.Context(), u.UID, c.Param("deviceId")); err != nil {
		Fail(c, http.StatusInternalServerError, "DELETE_FAILED", err.Error())
		return
	}
	OK(c, gin.H{"deleted": true})
}

// --- Family/Child-Scoped Reminders, Timers & Alert Evaluation ---

func (h *APIHandler) ListChildReminders(c *gin.Context) {
	items, err := h.notif.ListReminders(c.Request.Context(), c.Param("familyId"), c.Param("childId"))
	if err != nil {
		Fail(c, http.StatusInternalServerError, "INTERNAL_ERROR", err.Error())
		return
	}
	OK(c, items)
}

func (h *APIHandler) CreateChildReminder(c *gin.Context) {
	var req service.ReminderInput
	if err := c.ShouldBindJSON(&req); err != nil {
		Fail(c, http.StatusBadRequest, "INVALID_INPUT", "Data pengingat tidak valid")
		return
	}
	rem, err := h.notif.CreateReminder(c.Request.Context(), c.Param("familyId"), c.Param("childId"), req, middleware.CurrentActor(c))
	if err != nil {
		Fail(c, http.StatusBadRequest, "CREATE_FAILED", err.Error())
		return
	}
	Created(c, rem)
}

func (h *APIHandler) UpdateChildReminder(c *gin.Context) {
	var req service.ReminderInput
	if err := c.ShouldBindJSON(&req); err != nil {
		Fail(c, http.StatusBadRequest, "INVALID_INPUT", "Data pengingat tidak valid")
		return
	}
	rem, err := h.notif.UpdateReminder(c.Request.Context(), c.Param("familyId"), c.Param("childId"), c.Param("reminderId"), req, middleware.CurrentActor(c))
	if err != nil {
		Fail(c, http.StatusBadRequest, "UPDATE_FAILED", err.Error())
		return
	}
	OK(c, rem)
}

func (h *APIHandler) DeleteChildReminder(c *gin.Context) {
	if err := h.notif.DeleteReminder(c.Request.Context(), c.Param("familyId"), c.Param("childId"), c.Param("reminderId"), middleware.CurrentActor(c)); err != nil {
		Fail(c, http.StatusNotFound, "NOT_FOUND", err.Error())
		return
	}
	OK(c, gin.H{"deleted": true})
}

func (h *APIHandler) ActOnChildReminder(c *gin.Context) {
	var req struct {
		Action        string `json:"action"`
		SnoozeMinutes int    `json:"snoozeMinutes"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		Fail(c, http.StatusBadRequest, "INVALID_INPUT", "Permintaan aksi pengingat tidak valid")
		return
	}
	rem, err := h.notif.ActOnReminder(c.Request.Context(), c.Param("familyId"), c.Param("childId"), c.Param("reminderId"), req.Action, req.SnoozeMinutes, middleware.CurrentActor(c))
	if err != nil {
		Fail(c, http.StatusBadRequest, "ACTION_FAILED", err.Error())
		return
	}
	OK(c, rem)
}

func (h *APIHandler) StartChildTimer(c *gin.Context) {
	var req struct {
		Kind      string `json:"kind"`
		Side      string `json:"side"`
		StartedAt string `json:"startedAt"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		Fail(c, http.StatusBadRequest, "INVALID_INPUT", "Data timer tidak valid")
		return
	}
	ch, err := h.child.StartChildTimer(c.Request.Context(), c.Param("familyId"), c.Param("childId"), req.Kind, req.Side, req.StartedAt, middleware.CurrentActor(c))
	if err != nil {
		Fail(c, http.StatusBadRequest, "TIMER_FAILED", err.Error())
		return
	}
	OK(c, ch)
}

func (h *APIHandler) StopChildTimer(c *gin.Context) {
	var req struct {
		Kind string `json:"kind"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		Fail(c, http.StatusBadRequest, "INVALID_INPUT", "Data timer tidak valid")
		return
	}
	ch, err := h.child.StopChildTimer(c.Request.Context(), c.Param("familyId"), c.Param("childId"), req.Kind, middleware.CurrentActor(c))
	if err != nil {
		Fail(c, http.StatusBadRequest, "TIMER_FAILED", err.Error())
		return
	}
	OK(c, ch)
}

func (h *APIHandler) EvaluateFamilyAlerts(c *gin.Context) {
	count, err := h.notif.EvaluateFamilyAlerts(c.Request.Context(), c.Param("familyId"), time.Now())
	if err != nil {
		Fail(c, http.StatusInternalServerError, "INTERNAL_ERROR", err.Error())
		return
	}
	OK(c, gin.H{"created": count})
}

// --- Internal Authenticated Endpoint (Cloud Tasks) ---

func (h *APIHandler) InternalDispatchNotification(c *gin.Context) {
	secret := h.cloudTasksSecret
	provided := strings.TrimSpace(c.GetHeader("X-Ayfa-Task-Secret"))
	if secret == "" || provided == "" || subtle.ConstantTimeCompare([]byte(secret), []byte(provided)) != 1 {
		Fail(c, http.StatusUnauthorized, "UNAUTHORIZED", "Task secret tidak valid")
		return
	}
	var req struct {
		Kind            string `json:"kind"`
		FamilyID        string `json:"familyId"`
		ChildID         string `json:"childId"`
		ReminderID      string `json:"reminderId"`
		ExpectedVersion int64  `json:"expectedVersion"`
		UID             string `json:"uid"`
		PrayerKey       string `json:"prayerKey"`
		PrayerKind      string `json:"prayerKind"`
		Date            string `json:"date"`
		IdempotencyKey  string `json:"idempotencyKey"`
		EvaluateAll     bool   `json:"evaluateAll"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		Fail(c, http.StatusBadRequest, "INVALID_INPUT", "Payload dispatch tidak valid")
		return
	}
	now := time.Now()
	if req.Kind == "prayer" {
		if req.UID == "" || req.PrayerKey == "" || req.PrayerKind == "" || req.Date == "" {
			Fail(c, http.StatusBadRequest, "INVALID_INPUT", "uid, prayerKey, prayerKind, dan date wajib diisi")
			return
		}
		if h.ibadah == nil {
			Fail(c, http.StatusServiceUnavailable, "SERVICE_UNAVAILABLE", "Layanan ibadah belum tersedia")
			return
		}
		sent, err := h.ibadah.DispatchScheduledPrayerNotification(c.Request.Context(), req.UID, req.Date, req.PrayerKey, req.PrayerKind, now)
		if err != nil {
			Fail(c, http.StatusInternalServerError, "DISPATCH_FAILED", err.Error())
			return
		}
		OK(c, gin.H{"sent": sent})
		return
	}
	if req.EvaluateAll && req.FamilyID != "" {
		created, err := h.notif.EvaluateFamilyAlerts(c.Request.Context(), req.FamilyID, now)
		if err != nil {
			Fail(c, http.StatusInternalServerError, "DISPATCH_FAILED", err.Error())
			return
		}
		OK(c, gin.H{"created": created})
		return
	}
	if req.FamilyID == "" || req.ChildID == "" || req.ReminderID == "" {
		Fail(c, http.StatusBadRequest, "INVALID_INPUT", "familyId, childId, dan reminderId wajib diisi")
		return
	}
	res, err := h.notif.DispatchSingleReminder(c.Request.Context(), req.FamilyID, req.ChildID, req.ReminderID, req.ExpectedVersion, req.IdempotencyKey, now)
	if err != nil {
		Fail(c, http.StatusNotFound, "NOT_FOUND", err.Error())
		return
	}
	OK(c, res)
}
